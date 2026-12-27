import {randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {lstat,mkdir} from 'node:fs/promises'
import {activeStore,managedStore} from '../link/account.js'
import {cachedCompatible} from '../link/compat.js'
import {checkUpgrade,signerFor} from '../link/delivery.js'
import {app,checkCert,checkProfile,sha} from '../p4/pki.js'

// 只保存用户批准的范围、开发者身份引用和经核验的授权。没有登录令牌或私钥副本。
// 授权与用户材料一同受 DSHM 私有目录保护，不在可共享的下载目录生成任何索引。
const uid='haplink-local',team='device-permissions-v1'
const folder=home=>join(home,'haplink-permissions')
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const recordKey=t=>sha(JSON.stringify([t.bundle,t.source?.repo?.toLowerCase()||'local']))
async function openIndex(home,create=false){
  const dir=folder(home)
  if(create)await mkdir(dir,{recursive:true,mode:0o700})
  const st=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!st)return null
  if(!st.isDirectory())throw Error('vault')
  const store=await managedStore(dir,uid,team)
  const exists=await store.exists()
  if(!exists&&!create)return null
  return store.unlock(null,!exists)
}

export function covers(rule,t,intent,before=null,now=Date.now()){
  if(!rule||!['install','sign'].includes(intent)||rule.id!==recordKey(t)||
    !rule.expires||rule.expires*1000<=now||!validHash(t.sha256)||!validHash(rule.certificate)||
    !validHash(rule.profileHash)||!validHash(rule.appIdHash)||t.bundle!==rule.bundle||
    (t.source?.repo||'').toLowerCase()!==rule.repo.toLowerCase())return false
  if(intent==='install'&&rule.scope!=='install')return false
  if(before&&(before.appIdHash!==rule.appIdHash||before.code>t.code))return false
  if(!['permissions','acl'].every(k=>Array.isArray(rule[k])&&t[k].every(p=>rule[k].includes(p))))return false
  if(t.code===rule.code)return t.sha256===rule.input
  return !!t.source&&!!rule.updates&&t.code>rule.code&&(intent==='sign'||!!before)
}
function visible(x){
  return {id:x.id,bundle:x.bundle,repo:x.repo,version:x.version,scope:x.scope,updates:x.updates,
    expires:x.expires,expired:x.expires*1000<=Date.now(),kind:x.match?'compatible':'personal'}
}
export async function permissions(home){
  const handle=await openIndex(home)
  if(!handle)return []
  try{return handle.draft.rules.map(visible)}finally{handle.close()}
}

export async function rememberAccess({home,target,identity,match,grant,scope,updates=false,device}){
  if(!identity?.uid||!identity.team||!['sign','install'].includes(scope)||!grant||
     grant.input!==target.sha256||!validHash(grant.input)||!validHash(grant.appIdHash)||!device)throw Error('install-confirm')
  const {expires}=await checkProfile(grant.profile,grant.leaf,device,target)
  const cert=sha(grant.leaf.raw)
  if(grant.row.certificate!==cert||grant.row.profile!==sha(grant.profile)||
     grant.appIdHash!==signerFor(target.bundle,grant.leaf))throw Error('install-signer')
  const rule={id:recordKey(target),version:target.version,code:target.code,scope,updates:!!target.source&&updates===true,
    bundle:target.bundle,repo:target.source?.repo||'',input:target.sha256,
    permissions:target.permissions,acl:target.acl,expires,appIdHash:grant.appIdHash,certificate:cert,
    profileHash:grant.row.profile,profile:grant.profile.toString('base64'),deviceHash:sha(device),
    uid:identity.uid,team:identity.team}
  if(match){
    if(match.fingerprint!==cert||match.expected!==grant.appIdHash)throw Error('cert-choice')
    rule.match={fingerprint:cert,expected:match.expected,source:match.source,certId:match.certId,expires:match.expires}
  }
  const handle=await openIndex(home,true)
  try{
    const draft=handle.draft||{schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),rules:[]}
    draft.rules=[rule,...draft.rules.filter(x=>x.id!==rule.id)]
    if(draft.rules.length>100)throw Error('storage')
    await handle.save(draft)
    return visible(rule)
  }finally{handle.close()}
}
export async function forgetAccess(home,id){
  if(!validHash(id))throw Error('install-confirm')
  const handle=await openIndex(home)
  if(!handle)throw Error('install-changed')
  try{
    const draft=handle.draft
    if(!draft.rules.some(x=>x.id===id))throw Error('install-changed')
    draft.rules=draft.rules.filter(x=>x.id!==id)
    await handle.save(draft)
  }finally{handle.close()}
}

export async function accessFor(home,target,intent,before,device){
  const handle=await openIndex(home)
  if(!handle)return null
  try{
    const rule=handle.draft.rules.find(x=>x.id===recordKey(target))
    if(!covers(rule,target,intent,before)||device&&sha(device)!==rule.deviceHash)return null
    return rule
  }finally{handle.close()}
}

// 通过用户授权的身份引用取得当前签名材料。到期、错设备、错包或材料变化均停止，不访问华为登录接口。
export async function signLocally({home,base,target,rule,device,before,prior,intent,signal,report,sign}){
  if(!covers(rule,target,intent,before)||device&&sha(device)!==rule.deviceHash||
     (intent==='install'&&!device))throw Error('access-required')
  signal.throwIfAborted()
  const {uid,team}=rule
  const store=rule.match?await managedStore(join(home,'haplink-debug-'+rule.certificate),uid,team):await activeStore(home,uid,team)
  if(!await store.exists())throw Error('identity-needed')
  const handle=await store.unlock(null,false)
  try{
    const draft=handle.draft
    if(draft.fingerprint!==rule.certificate||!draft.certificate||Boolean(draft.sharedDebug)!==Boolean(rule.match)||
       (rule.match&&draft.certId!==rule.match.certId))throw Error('cert-choice')
    const profile=Buffer.from(rule.profile,'base64')
    if(sha(profile)!==rule.profileHash)throw Error('profile-changed')
    const key=rule.match?await cachedCompatible({certificate:draft.certificate,selected:rule.match,target,base,signal,report}):draft
    const leaf=checkCert(Buffer.from(draft.certificate,'base64'),key)
    if(sha(leaf.raw)!==rule.certificate||signerFor(target.bundle,leaf)!==rule.appIdHash)throw Error('install-signer')
    checkUpgrade(before,target,rule.appIdHash,prior)
    report('profile-verify')
    await checkProfile(profile,leaf,device||null,target)
    signal.throwIfAborted()
    const current=await accessFor(home,target,intent,before,device)
    if(current?.profileHash!==rule.profileHash||current.certificate!==rule.certificate)throw Error('access-required')
    return await sign({pkcs8:key.privateKey,chain:draft.certificate,profile:rule.profile})
  }finally{handle.close()}
}
