import { X509Certificate } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { withPackage,checkedUdid } from '../local.js'
import { checkProfile,sha } from '../p4/pki.js'
import { fileDigest } from '../hap/archive.js'
import { history,saveInstall } from './source.js'

export function installed(reply,bundle){
  const text=reply.trim()
  if(text==='error: failed to get information and the parameters may be wrong.')return null
  const i=text.indexOf('{')
  if(i<0||text.slice(0,i).trim()!==bundle+':'||text.length>3000000)throw Error('install-inspect')
  let pkg
  try{pkg=JSON.parse(text.slice(i))}catch{throw Error('install-inspect')}
  if(pkg.name!==bundle||!Number.isSafeInteger(pkg.versionCode)||typeof pkg.appId!=='string'||!pkg.appId.startsWith(bundle+'_')||
    !Number.isSafeInteger(pkg.installTime)||!Number.isSafeInteger(pkg.updateTime))throw Error('install-inspect')
  return {code:pkg.versionCode,version:pkg.versionName,appIdHash:sha(pkg.appId),at:pkg.installTime,updated:pkg.updateTime}
}

export function signerFor(bundle,leaf){
  if(leaf.publicKey.asymmetricKeyType!=='ec')throw Error('install-signer')
  const key=leaf.publicKey.export({format:'jwk'})
  const point=Buffer.concat([Buffer.from([4]),Buffer.from(key.x,'base64url'),Buffer.from(key.y,'base64url')])
  return sha(bundle+'_'+point.toString('base64'))
}

// 私钥、口令永不加入安装票据。已验签的摘要与 Profile 只留在当前服务闭包。
export function ticket(target,row,credentials){
  const raw=Buffer.from(credentials.chain,'base64')
  const list=raw.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
  const leaves=(list||[raw]).map(b=>new X509Certificate(b)).filter(c=>!c.ca)
  const data=Buffer.from(credentials.profile,'base64')
  if(leaves.length!==1||sha(leaves[0].raw)!==row.certificate||sha(data)!==row.profile)throw Error('install-signer')
  return {row,leaf:leaves[0],profile:data,appIdHash:signerFor(target.bundle,leaves[0]),input:target.sha256}
}
export function checkUpgrade(before,target,expected,prior){
  if(prior&&prior.appIdHash!==expected||before&&before.appIdHash!==expected)throw Error('install-signer')
  if(before&&before.code>target.code)throw Error('install-downgrade')
  if(prior&&prior.repo.toLowerCase()!==target.source?.repo?.toLowerCase())throw Error('link-package')
  if(prior&&prior.code>target.code)throw Error('install-downgrade')
}
export async function deviceInfo(call,target){
  const sdk=Number(await call('sdk'))
  if(!Number.isSafeInteger(sdk)||sdk<1||!target.api||sdk<target.api)throw Error('install-sdk')
  const before=installed(await call('inspect'),target.bundle)
  return {before,sdk}
}

// 收到系统受理结果后只查包管理器。身份、版本及原安装时间不一致均不得声称安装成功。
async function confirmInstalled(call,target,pending,signal,wait){
  const {mode,before,appIdHash}=pending
  for(let i=0;i<4;i++){
    signal.throwIfAborted()
    const after=installed(await call('inspect'),target.bundle)
    if(after&&after.code===target.code&&after.version===target.version&&after.appIdHash===appIdHash&&
      (!before||after.at===before.at&&after.updated>before.updated)){
      return {mode,code:after.code,version:after.version,appIdHash:after.appIdHash}
    }
    if(i<3)await wait(400,undefined,{signal})
  }
  throw Error('install-uncertain')
}

async function finish(home,target,receipt,cleanup,allowUpdates=false,approvedProfile){
  if(!receipt)throw Error('install-uncertain')
  let tracked=false
  if(target.source){
    try{await saveInstall(home,target,{...receipt,allowUpdates,approvedProfile});tracked=true}catch{}
  }
  return {mode:receipt.mode,code:receipt.code,version:receipt.version,cleanup,tracked}
}

export async function reconcile({home,port,signal,report,target,pending,connect=withPackage,wait=pause}){
  if(!pending||pending.input!==target.sha256||pending.bundle!==target.bundle)throw Error('install-confirm')
  const receipt=await connect(port,signal,report,target.bundle,null,async call=>{
    report('install-verify')
    return confirmInstalled(call,target,pending,signal,wait)
  })
  return {...await finish(home,target,receipt,pending.cleanup===true,pending.allowUpdates,pending.approvedProfile),recovered:true}
}

export async function deliver({base,home,port,signal,report,target,grant,confirm,replace=false,allowUpdates=false,requiredBefore=null,onDispatch=()=>{},
  connect=withPackage,wait=pause,verify=checkProfile}){
  if(!confirm||!grant||grant.input!==target.sha256)throw Error('install-confirm')
  const {row,leaf,profile,appIdHash}=grant
  if(!row.output.startsWith(target.bundle+'-')||!/^[a-f0-9]{8}-signed\.hap$/.test(row.output.slice(target.bundle.length+1)))throw Error('install-target')
  const candidate=join(base,'HAP-Lab',row.output)
  if(!(await lstat(candidate)).isFile()||await fileDigest(candidate)!==row.sha256)throw Error('hap-changed')
  const previous=(await history(home)).find(x=>x.bundle===target.bundle)
  let copied=false,attempted=false,cleanup=true,receipt,pending
  await connect(port,signal,async phase=>report(phase),target.bundle,row.output,async call=>{
    const udid=await checkedUdid(call,signal)
    await verify(profile,leaf,udid,target)
    report('install-preflight')
    const {before}=await deviceInfo(call,target)
    checkUpgrade(before,target,appIdHash,previous)
    if(requiredBefore&&(!replace||!before||JSON.stringify(before)!==JSON.stringify(requiredBefore)||
       before.code!==target.code||before.version!==target.version||previous?.sha256!==target.sha256))throw Error('install-changed')
    if(before&&!replace)throw Error('install-replace')
    const mode=before?'update':'first'
    try{
      report('install-copy')
      copied=true
      if((await call('copy')).trim()||(await call('digest')).split(/\s+/)[0]!==row.sha256)throw Error('install-copy')
      const current=installed(await call('inspect'),target.bundle)
      if(JSON.stringify(current)!==JSON.stringify(before))throw Error('install-changed')
      signal.throwIfAborted()
      pending={mode,before,appIdHash,bundle:target.bundle,input:target.sha256,allowUpdates,approvedProfile:row.profile}
      onDispatch(pending)
      report('installing');attempted=true
      let output=''
      try{output=await call(mode)}catch{signal.throwIfAborted()}
      if(output.trim()&&!/\binstall bundle successfully\b/i.test(output)){
        const code=/\b(?:code|errcode)\s*[:=]\s*(\d{5,10})/i.exec(output)?.[1]
        throw Error(code?'bms-'+code:'install-rejected')
      }
      report('install-verify')
      try{receipt=await confirmInstalled(call,target,pending,signal,wait)}
      catch{throw Error('install-uncertain')}
    }catch(e){
      if(attempted&&!/^(install-|bms-)/.test(e.message))throw Error('install-uncertain')
      throw e
    }finally{
      if(copied)cleanup=await call('cleanup').then(x=>x.trim()==='HAPLINK_CLEAN').catch(()=>false)
      if(pending)pending.cleanup=cleanup
    }
  })
  return finish(home,target,receipt,cleanup,allowUpdates,row.profile)
}
