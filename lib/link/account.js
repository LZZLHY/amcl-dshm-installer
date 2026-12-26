import { randomBytes,webcrypto,createPrivateKey,createPublicKey } from 'node:crypto'
import { join } from 'node:path'
import { mkdir, lstat, readFile, writeFile } from 'node:fs/promises'
import * as pki from 'pkijs'
import { sha, checkCert, app } from '../p4/pki.js'
import { vault } from '../p4/vault.js'
import {profileStatus} from '../p4/prepare.js'
import { id } from '../p4/cloud.js'

// 仅在浏览器明确勾选本机托管后创建。密钥与密文依赖同一 DSHM 沙箱保护，
// 不假定具备独立硬件密钥库的隔离能力。旧版的口令库不读写、不迁移。
export async function managedStore(home,uid,team){
  const dir=join(home,'haplink-private')
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory())throw Error('vault')
  const store=await vault(dir,uid,team)
  const protection=join(dir,sha(JSON.stringify([uid,team]))+'.local')
  return {exists:store.exists,async unlock(_password,create){
    if(create)await writeFile(protection,randomBytes(32),{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
    const stat=await lstat(protection)
    if(!stat.isFile()||stat.size!==32)throw Error('vault')
    const local=await readFile(protection)
    try{return await store.unlock(local.toString('base64'),create)}
    finally{local.fill(0)}
  }}
}

// 可选迁移只接受用户在本机明确选择的单个签名身份。先验 P12 完整性并匹配
// 团队证书，再允许申请该应用的 Profile，不需要手抄证书别名、CER 或 P7B。
export async function mobileKey(data){
  if(!data||typeof data.file!=='string'||data.file.length>1398104||typeof data.password!=='string'||
    !data.password||data.password.length>256||typeof data.keyPassword!=='string'||data.keyPassword.length>256)throw Error('import')
  const raw=Buffer.from(data.file,'base64')
  const password=new TextEncoder().encode(data.password)
  const keyPassword=new TextEncoder().encode(data.keyPassword||data.password)
  try{
    const engine=new pki.CryptoEngine({name:'HapLink',crypto:webcrypto,subtle:webcrypto.subtle})
    const pfx=pki.PFX.fromBER(raw)
    if(!pfx.macData||pfx.macData.iterations>1500000)throw Error()
    await pfx.parseInternalValues({password:password.buffer,checkIntegrity:true},engine)
    const safe=pfx.parsedValue.authenticatedSafe
    if(safe.safeContents.length>8)throw Error()
    await safe.parseInternalValues({safeContents:safe.safeContents.map(()=>({password:password.buffer}))},engine)
    const bags=safe.parsedValue.safeContents.flatMap(s=>s.value.safeBags).filter(b=>b.bagValue instanceof pki.PKCS8ShroudedKeyBag)
    if(bags.length!==1)throw Error()
    const item=bags[0].bagValue
    await item.parseInternalValues({password:keyPassword.buffer},engine)
    const key=Buffer.from(item.parsedValue.toSchema().toBER(false))
    try{
      const sk=createPrivateKey({key,format:'der',type:'pkcs8'})
      if(sk.asymmetricKeyType!=='ec')throw Error()
      return {privateKey:key.toString('base64'),tag:sha(createPublicKey(sk).export({format:'der',type:'spki'}))}
    }finally{key.fill(0)}
  }catch{throw Error('import-key')}
  finally{raw.fill(0);password.fill(0);keyPassword.fill(0)}
}
export async function pairKey(cloud,material){
  const parsed=await mobileKey(material)
  const hits=[]
  for(const row of (await cloud.certificates()).filter(x=>String(x.certType)==='1').slice(0,12)){
    const chain=await cloud.material(row.certObjectId)
    try{
      const leaf=checkCert(chain,parsed)
      hits.push({privateKey:parsed.privateKey,tag:parsed.tag,certId:id(row.id),fingerprint:sha(leaf.raw),
        certificate:chain.toString('base64'),expires:Date.parse(leaf.validTo)})
    }catch{}
  }
  if(!hits.length)throw Error('key-mismatch')
  return hits.sort((a,b)=>b.expires-a.expires)[0]
}
export async function pairedStore(home,uid,team,pair){
  const dir=join(home,'haplink-identity-'+pair.tag)
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory())throw Error('vault')
  const store=await managedStore(dir,uid,team)
  return {exists:store.exists,async unlock(password,create){
    const handle=await store.unlock(password,create)
    try{
      let draft=handle.draft
      if(!draft){
        if(!pair.privateKey)throw Error('key-mismatch')
        draft={schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),external:true,...pair}
        await handle.save(draft)
      }
      if(!draft.external||draft.fingerprint!==pair.fingerprint)throw Error('key-mismatch')
      return {...handle,draft}
    }catch(e){handle.close();throw e}
  }}
}

// 只记录本机已成功核对过的密钥引用，避免每次换包都要求重新导入。
export async function activeStore(home,uid,team,chosen=null){
  const link=join(home,'haplink-'+sha(JSON.stringify([uid,team]))+'.ref')
  let pair=chosen
  if(!pair){
    const info=await lstat(link).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(!info)return managedStore(home,uid,team)
    if(!info.isFile()||info.size>256)throw Error('vault')
    pair=JSON.parse(await readFile(link,'utf8'))
    if(![pair?.tag,pair?.fingerprint].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))throw Error('vault')
  }
  const store=await pairedStore(home,uid,team,pair)
  if(!chosen)return store
  return {exists:store.exists,async unlock(password,create){
    const handle=await store.unlock(password,create)
    try{
      const {tag,fingerprint}=pair
      const tmp=link+'.'+randomBytes(8).toString('hex')
      const {rename,unlink}=await import('node:fs/promises')
      try{
        await writeFile(tmp,JSON.stringify({tag,fingerprint}),{flag:'wx',mode:0o600})
        await rename(tmp,link)
      }finally{await unlink(tmp).catch(()=>{})}
      return handle
    }catch(e){handle.close();throw e}
  }}
}

// 只读同一团队下本插件已授权托管的索引，不打开旧版独立口令库。
// 返回的是计划动作，实际签名仍须复核证书、Profile 和设备。
export async function plannedProfile(home,identity,store,match,device,target,onReuse){
  if(!device)return 'create'
  if(match){
    if(!/^[a-f0-9]{64}$/.test(match.fingerprint))throw Error('cert-choice')
    const dir=join(home,'haplink-debug-'+match.fingerprint)
    const stat=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(!stat)return 'create'
    if(!stat.isDirectory())throw Error('vault')
    store=await managedStore(dir,identity.uid,identity.team)
  }
  if(!await store.exists())return 'create'
  const handle=await store.unlock(null,false)
  try{
    const draft=handle.draft
    if(match&&(draft?.fingerprint!==match.fingerprint||draft.certId!==match.certId))throw Error('key-mismatch')
    return profileStatus(draft,device,match?.certId||draft?.certId,target,onReuse)
  }finally{handle.close()}
}

// 共享调试身份不写入个人签名库，不缓存私钥。每次明确确认后按当前团队重查。
// 仅留存已验证的证书、授权和待核实记录，防止一个应用重复消耗授权名额。
export async function compatibleStore(home,uid,team,pair){
  if(!pair?.sharedDebug||!pair.privateKey||!/^[a-f0-9]{64}$/.test(pair.fingerprint))throw Error('cert-choice')
  const dir=join(home,'haplink-debug-'+pair.fingerprint)
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory())throw Error('vault')
  const store=await managedStore(dir,uid,team)
  return {exists:store.exists,async unlock(password,create){
    const handle=await store.unlock(password,create)
    try{
      const draft=handle.draft||{schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),
        external:true,sharedDebug:true,certId:pair.certId,fingerprint:pair.fingerprint}
      if(!draft.external||!draft.sharedDebug||draft.certId!==pair.certId||draft.fingerprint!==pair.fingerprint)throw Error('key-mismatch')
      draft.privateKey=pair.privateKey
      return {draft,close(){delete draft.privateKey;handle.close()},async save(data){
        const {privateKey,csr,...safe}=data
        await handle.save(safe)
      }}
    }catch(e){handle.close();throw e}
  }}
}
