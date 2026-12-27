// 兼容用户自有 AMCL 官方版的公开调试身份。仅用于当前华为团队已有的
// 调试证书。不会访问第三方工具的安装目录、账号或个人密钥，不自动新建证书。
import { open,lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { createPrivateKey,createPublicKey,webcrypto } from 'node:crypto'
import { CertificationRequest,CryptoEngine } from 'pkijs'
import { id } from '../p4/cloud.js'
import { publicCandidate } from '../p4/inspect.js'
import { sha,app,checkCert } from '../p4/pki.js'
import { signerFor } from './delivery.js'
import { download,resolveRelease } from './source.js'

const official='https://github.com/LZZLHY/amcl/releases/tag/v1.0.9'
const packageDigest='641369dc719a4202ea4feb8b94518c6e2ff734284af4ac8795b166b0be46aed1'
const entryDigest='1fae441f5c0997ce347c87284ab5c2310a9860721b058dc793d6540a41dd0988'
const entryName='resources/rawfile/sideload/public-signing-templates.json'
const supported=new Set(['HoKit','小白调试助手'])

// 检查时只查看当前团队授权下载的证书公开部分。先按目标应用的装机身份过滤，
// 多条同公钥证书采用有效期较长的一条。结果只保存在本机会话，页面仅展示来源名。
export async function compatibility(cloud,rows,target,before,signal,read=publicCandidate){
  const matches=[]
  for(const row of rows.filter(r=>String(r?.certType)==='1').slice(0,12)){
    signal.throwIfAborted()
    try{
      const valid=await read(cloud,row)
      if(!supported.has(valid.source))continue
      const expected=signerFor(target.bundle,valid.leaf)
      if(before&&before.appIdHash!==expected)continue
      matches.push({source:valid.source,certId:id(row.id),fingerprint:valid.fingerprint,
        expected,expires:Date.parse(valid.leaf.validTo)})
    }catch(e){if(signal.aborted||['expired','identity','permission','cancelled'].includes(e.message))throw e}
  }
  return matches.sort((a,b)=>b.expires-a.expires)[0]||null
}

// 只读本项目固定发布物的约定资源，同时验证完整 HAP、资源路径和独立资源摘要。
// 输入不能由网页、聊天、第三方仓库或本机任意路径指定。
async function catalog(base,signal,report){
  let path=join(base,'HAP-Lab','HapLink-'+packageDigest+'.hap')
  const file=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!file){
    report('compat-download')
    const releases=await resolveRelease(official,signal)
    const item=releases.find(a=>a.sha256===packageDigest)
    if(!item)throw Error('compat-package')
    const result=await download(base,item,signal,report)
    if(result.bundle!==app)throw Error('compat-package')
    path=join(base,'HAP-Lab',result.name)
  }
  const info=await lstat(path)
  if(!info.isFile()||info.size!==133442397)throw Error('compat-package')
  const fd=await open(path,'r')
  try{
    const {createHash}=await import('node:crypto')
    const h=createHash('sha256')
    for await(const part of fd.createReadStream({autoClose:false,highWaterMark:262144})){
      signal.throwIfAborted();h.update(part)
    }
    if(h.digest('hex')!==packageDigest)throw Error('compat-package')
    const header=Buffer.alloc(86)
    const {bytesRead}=await fd.read(header,0,header.length,123169663)
    if(bytesRead!==header.length||header.readUInt32LE(0)!==0x04034b50||header.readUInt16LE(8)!==0||
       header.readUInt16LE(26)!==Buffer.byteLength(entryName)||
       header.subarray(30,30+header.readUInt16LE(26)).toString()!==entryName||
       30+header.readUInt16LE(26)+header.readUInt16LE(28)!==header.length)throw Error('compat-package')
    const data=Buffer.alloc(1726)
    try{
      if((await fd.read(data,0,data.length,123169749)).bytesRead!==data.length||sha(data)!==entryDigest)throw Error('compat-package')
      const obj=JSON.parse(data.toString('utf8'))
      if(obj.schema!==1||!Array.isArray(obj.templates)||obj.templates.length!==2)throw Error('compat-package')
      return obj.templates
    }finally{data.fill(0)}
  }finally{await fd.close()}
}

export async function existingIdentity({cloud,selected,target,base,signal,report,consent}){
  if(consent!==true||!selected||!supported.has(selected.source))throw Error('compat-consent')
  signal.throwIfAborted()
  const matches=(await cloud.certificates()).filter(r=>String(r.certType)==='1'&&String(r.id)===selected.certId)
  if(matches.length!==1)throw Error('cert-choice')
  const actual=await publicCandidate(cloud,matches[0])
  if(actual.fingerprint!==selected.fingerprint||actual.source!==selected.source||
    signerFor(target.bundle,actual.leaf)!==selected.expected)throw Error('cert-choice')
  return materialFor({actual,selected,target,base,signal,report})
}

// 只供本人已明确托管且尚未到期的包内授权使用。签名身份仍逐次与公钥和来源核对。
export async function cachedCompatible({certificate,selected,target,base,signal,report}){
  const bytes=Buffer.from(certificate,'base64')
  const actual=await publicCandidate({material:async()=>bytes},{certType:'1',certObjectId:'local'})
  if(!supported.has(selected?.source)||actual.fingerprint!==selected.fingerprint||
    actual.source!==selected.source||signerFor(target.bundle,actual.leaf)!==selected.expected)throw Error('cert-choice')
  return materialFor({actual,selected,target,base,signal,report})
}
async function materialFor({actual,selected,target,base,signal,report}){
  const list=await catalog(base,signal,report)
  signal.throwIfAborted()
  const rows=list.filter(row=>row.appIdSha256===signerFor(app,actual.leaf))
  if(rows.length!==1)throw Error('compat-package')
  try{
    const key=createPrivateKey(rows[0].privatePem)
    const pub=createPublicKey(key)
    const spki=pub.export({type:'spki',format:'der'})
    if(!spki.equals(actual.leaf.publicKey.export({type:'spki',format:'der'})))throw Error()
    const request=CertificationRequest.fromBER(Buffer.from(rows[0].csr.replace(/-----[^\r\n]+-----|\s/g,''),'base64'))
    const engine=new CryptoEngine({name:'HapLink',crypto:webcrypto,subtle:webcrypto.subtle})
    if(!await request.verify(engine)||!spki.equals(Buffer.from(request.subjectPublicKeyInfo.toSchema().toBER(false))))throw Error()
    const bytes=key.export({type:'pkcs8',format:'der'})
    try{
      const result={privateKey:bytes.toString('base64'),tag:sha(spki),certId:selected.certId,
        fingerprint:actual.fingerprint,certificate:actual.bytes.toString('base64'),expires:selected.expires,sharedDebug:true}
      checkCert(actual.bytes,result)
      return result
    }finally{bytes.fill(0)}
  }catch{throw Error('compat-package')}
}
