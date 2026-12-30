import {randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {lstat,mkdir} from 'node:fs/promises'
import {activeStore,managedStore,mobileKey} from '../link/account.js'
import {cachedCompatible} from '../link/compat.js'
import {checkUpgrade,signerFor} from '../link/delivery.js'
import {history,requireReview} from '../link/source.js'
import {app,checkCert,checkProfile,sha} from '../p4/pki.js'

// 在线身份只记录引用。用户明确选择保存的离线密钥放在同一加密库的独立字段中，
// 不写入规则、页面或日志。删除离线记录时一并移除对应密钥。没有 P12 原件、口令或登录令牌。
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

const validScope=s=>['manual','sign','install'].includes(s)
const onDevice=(rule,device)=>!device||(rule.imported?rule.deviceHashes?.includes(sha(device)):sha(device)===rule.deviceHash)

export function covers(rule,t,intent,before=null,now=Date.now(),manual=false){
  if(!rule||!['install','sign'].includes(intent)||rule.id!==recordKey(t)||
    !rule.expires||rule.expires*1000<=now||!validHash(t.sha256)||!validHash(rule.certificate)||
    !validHash(rule.profileHash)||!validHash(rule.appIdHash)||t.bundle!==rule.bundle||
    (t.source?.repo||'').toLowerCase()!==rule.repo.toLowerCase())return false
  if(!validScope(rule.scope)||(!manual&&(rule.scope==='manual'||intent==='install'&&rule.scope!=='install')))return false
  if(before&&(before.appIdHash!==rule.appIdHash||before.code>t.code))return false
  if(!['permissions','acl'].every(k=>Array.isArray(rule[k])&&t[k].every(p=>rule[k].includes(p))))return false
  if(t.code===rule.code)return t.sha256===rule.input
  return !!t.source&&(manual||!!rule.updates)&&t.code>rule.code&&(intent==='sign'||!!before)
}
function visible(x){
  return {id:x.id,bundle:x.bundle,repo:x.repo,version:x.version,scope:x.scope,updates:x.updates,
    ...(x.resignUntil>Date.now()&&x.scope==='install'?{resignUntil:x.resignUntil}:{}),
    expires:x.expires,expired:x.expires*1000<=Date.now(),kind:x.imported?'imported':x.match?'compatible':'personal'}
}
export async function permissions(home){
  const handle=await openIndex(home)
  if(!handle)return []
  try{return handle.draft.rules.map(visible)}finally{handle.close()}
}

// 旧版的同签更新许可不能在本机撤回后继续生效。
async function clearPreviousApproval(home,rule){
  if(!rule.repo)return
  const item=(await history(home)).find(x=>x.bundle===rule.bundle&&x.repo.toLowerCase()===rule.repo.toLowerCase())
  if(item?.allowUpdates)await requireReview(home,item)
}
export async function rememberAccess({home,target,identity,match,grant,scope,updates=false,device,material}){
  if(!validScope(scope)||!grant||grant.input!==target.sha256||!validHash(grant.input)||!validHash(grant.appIdHash)||
     (!material&&(!identity?.uid||!identity.team||!device))||material&&(identity||match))throw Error('install-confirm')
  let deviceHashes
  const {expires}=await checkProfile(grant.profile,grant.leaf,material?null:device,target,list=>{deviceHashes=list})
  const cert=sha(grant.leaf.raw)
  if(grant.row.certificate!==cert||grant.row.profile!==sha(grant.profile)||
     grant.appIdHash!==signerFor(target.bundle,grant.leaf))throw Error('install-signer')
  const rule={id:recordKey(target),version:target.version,code:target.code,scope,updates:scope!=='manual'&&!!target.source&&updates===true,
    bundle:target.bundle,repo:target.source?.repo||'',input:target.sha256,
    permissions:target.permissions,acl:target.acl,expires,appIdHash:grant.appIdHash,certificate:cert,
    profileHash:grant.row.profile,profile:grant.profile.toString('base64')}
  let offlineKey
  if(material){
    const parsed=material.pkcs8?{privateKey:material.pkcs8}:await mobileKey({file:material.p12,password:material.password,keyPassword:material.keyPassword})
    const leaf=checkCert(Buffer.from(material.chain,'base64'),parsed)
    if(sha(leaf.raw)!==cert||!deviceHashes?.length)throw Error('key-mismatch')
    rule.imported=true;rule.deviceHashes=deviceHashes
    offlineKey={fingerprint:cert,certificate:material.chain,privateKey:parsed.privateKey}
  }else Object.assign(rule,{uid:identity.uid,team:identity.team,deviceHash:sha(device)})
  if(match){
    if(match.fingerprint!==cert||match.expected!==grant.appIdHash)throw Error('cert-choice')
    rule.match={fingerprint:cert,expected:match.expected,source:match.source,certId:match.certId,expires:match.expires}
  }
  const handle=await openIndex(home,true)
  try{
    const draft=handle.draft||{schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),rules:[]}
    draft.rules=[rule,...draft.rules.filter(x=>x.id!==rule.id)]
    if(offlineKey){draft.imports??={};draft.imports[rule.id]=offlineKey}
    else if(draft.imports)delete draft.imports[rule.id]
    if(draft.rules.length>100)throw Error('storage')
    await clearPreviousApproval(home,rule)
    await handle.save(draft)
    return visible(rule)
  }finally{handle.close()}
}
// 仅由本机手动面板调用。授权级别可独立变更，无需再次签名或访问开发者账号。
export async function setScope(home,id,scope,updates,resign=false){
  if(!validHash(id)||!validScope(scope)||typeof updates!=='boolean'||typeof resign!=='boolean'||resign&&scope!=='install')throw Error('install-confirm')
  const handle=await openIndex(home)
  if(!handle)throw Error('install-changed')
  try{
    const draft=handle.draft
    const rule=draft.rules.find(x=>x.id===id)
    if(!rule||scope!=='manual'&&rule.expires*1000<=Date.now()||
       updates&&(scope==='manual'||!rule.repo)||resign&&!rule.repo)throw Error('install-confirm')
    await clearPreviousApproval(home,rule)
    rule.scope=scope;rule.updates=updates
    if(resign){
      if(!rule.resignUntil||rule.resignUntil<=Date.now()){
        rule.resignUntil=Date.now()+900000;rule.resignId=randomBytes(16).toString('hex')
      }
    }else{delete rule.resignUntil;delete rule.resignId}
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
    const old=draft.rules.find(x=>x.id===id)
    if(!old)throw Error('install-changed')
    await clearPreviousApproval(home,old)
    draft.rules=draft.rules.filter(x=>x.id!==id)
    if(draft.imports)delete draft.imports[id]
    await handle.save(draft)
  }finally{handle.close()}
}

export async function accessFor(home,target,intent,before,device,manual=false){
  const handle=await openIndex(home)
  if(!handle)return null
  try{
    const rule=handle.draft.rules.find(x=>x.id===recordKey(target))
    if(!covers(rule,target,intent,before,Date.now(),manual)||!onDevice(rule,device))return null
    return rule
  }finally{handle.close()}
}

// 普通安装始终保留同版。只有用户在本机额外批准的一次重签，才消费对应版本的短时许可。
export function sameVersionAllowed(rule,target,prior,now=Date.now()){
  return !!prior&&!!rule?.repo&&rule.scope==='install'&&covers(rule,target,'install',null,now)&&
    Number.isSafeInteger(rule.resignUntil)&&rule.resignUntil>now&&rule.resignUntil<=now+900000&&
    /^[0-9a-f]{32}$/.test(rule.resignId||'')&&prior.bundle===target.bundle&&prior.version===target.version&&
    prior.repo?.toLowerCase()===rule.repo.toLowerCase()&&prior.sha256===target.sha256&&rule.input===target.sha256&&
    rule.version===target.version&&rule.code===target.code&&prior.code===target.code&&prior.appIdHash===rule.appIdHash
}
const claims=new Set()
export async function takeSameVersion(home,target,prior,before,device){
  const key=recordKey(target)
  if(!before||!device||!Number.isSafeInteger(before.at)||!Number.isSafeInteger(before.updated)||
    before.code!==target.code||before.version!==target.version||claims.has(key))throw Error('resign-required')
  claims.add(key)
  let handle
  try{
    handle=await openIndex(home)
    const rule=handle?.draft?.rules.find(x=>x.id===key)
    if(!sameVersionAllowed(rule,target,prior)||!onDevice(rule,device)||rule.appIdHash!==before.appIdHash)
      throw Error('resign-required')
    const granted={...rule}
    delete rule.resignId;delete rule.resignUntil
    await handle.save(handle.draft)
    return granted
  }finally{handle?.close();claims.delete(key)}
}

// 通过用户授权的身份引用取得当前签名材料。到期、错设备、错包或材料变化均停止，不访问华为登录接口。
async function loadIdentity(home,rule){
  if(rule.imported){
    const unlocked=await openIndex(home)
    const draft=unlocked?.draft.imports?.[rule.id]
    if(!draft){unlocked?.close();throw Error('identity-needed')}
    return {draft,close:unlocked.close}
  }
  const {uid,team}=rule
  const store=rule.match?await managedStore(join(home,'haplink-debug-'+rule.certificate),uid,team):await activeStore(home,uid,team)
  if(!await store.exists())throw Error('identity-needed')
  return store.unlock(null,false)
}
export async function signLocally({home,base,target,rule,device,before,prior,intent,signal,report,sign,manual=false}){
  if(!covers(rule,target,intent,before,Date.now(),manual)||!onDevice(rule,device)||
     (intent==='install'&&!device))throw Error('access-required')
  signal.throwIfAborted()
  const handle=await loadIdentity(home,rule)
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
    const current=await accessFor(home,target,intent,before,device,manual)
    if(current?.profileHash!==rule.profileHash||current.certificate!==rule.certificate)throw Error('access-required')
    return await sign({pkcs8:key.privateKey,chain:draft.certificate,profile:rule.profile})
  }finally{handle.close()}
}
