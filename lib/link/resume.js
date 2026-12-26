import {join} from 'node:path'
import {lstat,readFile} from 'node:fs/promises'
import {createHash,webcrypto,X509Certificate} from 'node:crypto'
import * as pki from 'pkijs'
import {checkProfile,sha} from '../p4/pki.js'
import {compareEntries,fileDigest,sameRelease} from '../hap/archive.js'
import {listInputs} from '../hap/worker.js'
import {signerFor} from './delivery.js'

const engine=new pki.CryptoEngine({name:'HapLink',crypto:webcrypto,subtle:webcrypto.subtle})
const requireValue=ok=>{if(!ok)throw Error('resume-format')}
const hash=b=>createHash('sha256').update(b).digest()
const prefix=(marker,n)=>{const b=Buffer.alloc(5);b[0]=marker;b.writeUInt32LE(n,1);return b}
export async function copies(base,target){
  const names=(await listInputs(base)).filter(x=>x.startsWith(target.bundle+'-')&&
    /^[0-9a-f]{8}-signed\.hap$/.test(x.slice(target.bundle.length+1)))
  if(!Number.isSafeInteger(target.code))return names.slice(0,20)
  const options=[]
  for(const name of names.slice(0,20)){
    const path=join(base,'HAP-Lab',name)
    const info=await lstat(path).catch(()=>null)
    if(info?.isFile()&&await sameRelease(path,target).catch(()=>false))options.push({name,when:info.mtimeMs})
  }
  return options.sort((a,b)=>b.when-a.when).map(o=>o.name)
}

// 仅支持本工具生成的 V3、ECDSA-SHA256 副本。独立复核 CMS、应用摘要、授权文件、
// 叶证书和原件条目。系统最终决定发行链信任及安装资格。
export async function verifyCopy(bytes,target){
  let end=bytes.length-22
  for(;end>=Math.max(0,bytes.length-65557);end--){
    if(bytes.readUInt32LE(end)===0x06054b50&&end+22+bytes.readUInt16LE(end+20)===bytes.length)break
  }
  requireValue(end>=32&&bytes.readUInt32LE(end)===0x06054b50)
  const cd=bytes.readUInt32LE(end+16)
  requireValue(cd>32&&cd<end&&bytes.subarray(cd-20,cd-4).toString()==='<hap sign block>'&&
    bytes.readUInt32LE(cd-4)===3&&bytes.readUInt32LE(cd-32)===3)
  const size=Number(bytes.readBigUInt64LE(cd-28))
  const begin=cd-size
  requireValue(begin>0&&size>68&&size<32*1024*1024)
  const values=new Map(),optional=[]
  let cursor=begin+36
  for(let i=0;i<3;i++){
    const pos=begin+i*12
    const type=bytes.readUInt32LE(pos),n=bytes.readUInt32LE(pos+4),start=begin+bytes.readUInt32LE(pos+8)
    requireValue([0x20000000,0x20000002,0x20000003].includes(type)&&!values.has(type)&&
      start===cursor&&n>0&&start+n<=cd-32)
    const value=bytes.subarray(start,start+n)
    values.set(type,value)
    if(type!==0x20000000)optional.push(value)
    cursor+=n
  }
  requireValue(cursor===cd-32)
  const profile=values.get(0x20000002),code=values.get(0x20000003),cms=values.get(0x20000000)
  requireValue(profile.length<=131072&&cms.length<=524288&&code.length>12&&code.readUInt32LE(0)===0x30000001)
  const ci=pki.ContentInfo.fromBER(cms)
  requireValue(ci.contentType==='1.2.840.113549.1.7.2')
  const sd=new pki.SignedData({schema:ci.content})
  requireValue(sd.signerInfos.length===1&&await sd.verify({signer:0,checkChain:false},engine))
  const sid=sd.signerInfos[0].sid
  const certs=sd.certificates.filter(c=>c.serialNumber?.isEqual(sid.serialNumber)&&c.issuer.isEqual(sid.issuer))
  requireValue(certs.length===1)
  const leaf=new X509Certificate(Buffer.from(certs[0].toSchema().toBER(false)))
  requireValue(!leaf.ca&&Date.parse(leaf.validFrom)<=Date.now()&&Date.parse(leaf.validTo)>Date.now())
  const data=Buffer.from(sd.encapContentInfo.eContent.getValue())
  requireValue(data.length===52&&data.readUInt32LE(0)===2&&data.readUInt32LE(4)===1&&data.readUInt32LE(8)===40&&
    data.readUInt32LE(12)===0x201&&data.readUInt32LE(16)===32)
  const eocd=Buffer.from(bytes.subarray(end))
  eocd.writeUInt32LE(begin,16)
  const pieces=[]
  for(const part of [bytes.subarray(0,begin),bytes.subarray(cd,end),eocd]){
    for(let at=0;at<part.length;at+=1048576){
      const slice=part.subarray(at,at+1048576)
      pieces.push(hash(Buffer.concat([prefix(0xa5,slice.length),slice])))
    }
  }
  requireValue(data.subarray(20).equals(hash(Buffer.concat([prefix(0x5a,pieces.length),...pieces,...optional]))))
  await checkProfile(profile,leaf,null,target)
  return {begin,leaf,profile:Buffer.from(profile)}
}

export async function resumeCopy(base,target,name,signal){
  if(!(await copies(base,target)).includes(name))throw Error('hap-path')
  const root=join(base,'HAP-Lab'),out=join(root,name),original=join(root,target.name)
  const stat=await lstat(out)
  requireValue(stat.isFile()&&stat.size>64&&stat.size<=256*1024*1024)
  if(await fileDigest(original)!==target.sha256)throw Error('hap-changed')
  const bytes=await readFile(out)
  const digest=sha(bytes)
  let checked
  try{checked=await verifyCopy(bytes,target)}catch(e){
    if(/^profile-/.test(e.message))throw e
    throw Error('resume-format')
  }
  const {begin,leaf,profile}=checked
  signal.throwIfAborted()
  await compareEntries(original,out,begin,signal)
  if(await fileDigest(out)!==digest||await fileDigest(original)!==target.sha256)throw Error('hap-changed')
  return {row:{output:name,bytes:bytes.length,sha256:digest,certificate:sha(leaf.raw),profile:sha(profile)},
    leaf,profile,appIdHash:signerFor(target.bundle,leaf),input:target.sha256}
}
