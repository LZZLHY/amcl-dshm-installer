import { makeDraft, checkCert, checkProfile, sha } from './pki.js'
import { id } from './cloud.js'
import { publicCandidate } from './inspect.js'
import { amclTarget,JIT } from '../hap/archive.js'
import { vault } from './vault.js'

// 全流程只绑定一个已选团队、一台授权设备、一个固定包名。草稿先落密文，再执行云端副作用。
// 同一张证书的应用授权仍按包名、ACL、设备和用途隔离。预览与写入共用相同分区规则。
function scopeKey(draft,device,cert,mode,target){
  const legacy=target.bundle===amclTarget.bundle&&target.acl.length===1&&target.acl[0]===JIT
  const saved=mode==='external'?draft.profileOnly?.device:draft.deviceId
  const oldCert=mode==='external'?draft.profileOnly?.id:draft.certId
  if(legacy&&(!saved||saved===device)&&(!oldCert||oldCert===cert))return ''
  return sha(JSON.stringify([target.bundle,target.acl,device,cert,mode]))
}

export function profileStatus(draft,device,cert,target,onReuse){
  if(!draft||!device||!cert||draft.certId!==cert)return 'create'
  const key=scopeKey(draft,device,cert,'owned',target)
  const scoped=key?draft.profiles?.[key]:draft
  if(scoped?.profile&&scoped.expires>Date.now()/1000){
    onReuse?.(sha(Buffer.from(scoped.profile,'base64')))
    return 'reuse'
  }
  if(scoped?.profilePending)return 'pending'
  if(scoped?.source&&!scoped.profile)return 'retrieve'
  return 'create'
}

export function preparation({cloud,home,signal,progress,target=amclTarget,openStore=vault,generate=makeDraft,
  certificate=checkCert,profile=checkProfile,identify=publicCandidate,guard=async()=>{},expectedDevice='',allowProfile=true}){
  let store,identity,udid='',preview=null,submitted=false
  let choices=[]
  function partition(draft,device,cert,mode){
    const key=scopeKey(draft,device,cert,mode,target)
    if(!key)return draft
    draft.profiles??={}
    return draft.profiles[key]??={bundle:target.bundle,acl:[...target.acl],device,cert,mode}
  }
  const wantsJit=target.acl.includes(JIT)
  const active=()=>signal.throwIfAborted()
  const step=name=>{active();progress(name)}
  function find(list,alias){
    const hits=list.filter(x=>x?.certName===alias)
    if(hits.length>1)throw Error('ambiguous')
    return hits[0]
  }
  function readable(f){
    return {cert:f.cert,device:f.device,profile:f.profile,jit:f.jit,expires:f.expires,hasIdentifier:f.hasIdentifier}
  }
  // 已有证书的 Profile 严格隔离，不会将其与本机新生成的私钥拼接，不允许进入签名操作。
  async function existingProfile(choice, draft, save) {
    if(!draft || !choice || !preview.deviceKnown)throw Error('cert-choice')
    step('cert-lookup')
    const rows=(await cloud.certificates()).filter(x=>String(x.id)===choice.id)
    if(rows.length!==1)throw Error('cert-choice')
    step('cert-verify')
    const ref=await identify(cloud,rows[0])
    if(ref.fingerprint!==choice.fingerprint||ref.source!==choice.source)throw Error('cert-choice')
    step('device-lookup')
    const device=await cloud.device(udid)
    if(!device || device!==choice.device)throw Error('device-changed')
    const scope=partition(draft,device,choice.id,'external')
    let pair=scope.profileOnly
    if(pair&&(pair.fingerprint!==ref.fingerprint||pair.device!==device||pair.id!==choice.id))throw Error('cert-choice')
    if(!pair){
      pair={kind:'profile-only',id:choice.id,fingerprint:ref.fingerprint,device,certificate:ref.bytes.toString('base64')}
      scope.profileOnly=pair
    }
    let result='reused',bytes
    if(pair.profile && pair.expires>Date.now()/1000)bytes=Buffer.from(pair.profile,'base64')
    else{
      if(!pair.source){
        if(pair.pending)throw Error('check-profile')
        step('profile-request')
        pair.pending=true
        await save()
        try{pair.source=await cloud.createProfile(choice.id,device,target)}
        catch(e){
          if(e.message==='cloud-205389938'){pair.pending=false;await save()}
          throw e
        }
        pair.pending=false
        await save()
        result='created'
      }else result='retrieved'
      step('profile-download')
      bytes=await cloud.material(pair.source)
    }
    step('profile-verify')
    const valid=await profile(bytes,ref.leaf,udid,target)
    pair.profile=bytes.toString('base64')
    pair.expires=valid.expires
    delete pair.source
    step('saving')
    await save()
    return {...readable({cert:'reused',device:'reused',profile:result,jit:wantsJit,...valid}),profileOnly:true}
  }
  return {
    async inspect(index,read,registeredId='',options={}){
      if(store||submitted)throw Error('busy')
      identity=cloud.select(index)
      step('device')
      udid=await read()
      active()
      if(!/^[A-F0-9]{64}$/.test(udid))throw Error('device')
      step('checking')
      const s=await openStore(home,identity.uid,identity.team)
      const existing=await s.exists()
      const fixed=options.selectedIdentity===true&&!registeredId
      const [list,device]=await Promise.all([cloud.certificates(),cloud.device(udid)])
      active()
      if(expectedDevice&&device!==expectedDevice)throw Error('device-changed')
      if(registeredId&&(!device||device!==registeredId))throw Error('device-changed')
      if(device&&!fixed){
        for(const row of list.filter(x=>String(x?.certType)==='1').slice(0,12)){
          active()
          try{
            const candidate=await identify(cloud,row)
            choices.push({id:id(row.id),device,source:candidate.source,date:candidate.date,fingerprint:candidate.fingerprint})
          }catch(e){if(['identity','expired','cancelled','permission'].includes(e.message))throw e}
        }
      }
      active()
      if(registeredId&&!choices.length)throw Error('cert-choice')
      preview={existing,deviceKnown:!!device,only:!!registeredId,count:list.length,debugCount:list.filter(row=>String(row.certType)==='1').length,
        choices:choices.map(({source,date},index)=>({source,date,index}))}
      store=s
      return {...preview}
    },
    async submit(password,confirmed,retryAfterLimit=false,selected=-1,exportWith=null,allowNew=false){
      if(!store||submitted||confirmed!==true)throw Error('confirm')
      if(preview.only&&(selected===-1||retryAfterLimit))throw Error('cert-choice')
      if(selected!==-1&&(!Number.isSafeInteger(selected)||!choices[selected]||exportWith||retryAfterLimit))throw Error('cert-choice')
      submitted=true
      step('unlock')
      let handle
      try{
        try {handle=await store.unlock(password,!preview.existing)}catch(e){
          if(e.message==='unlock')submitted=false
          throw e
        }
        password=''
        active()
        let draft=handle.draft
        if(!draft) {
          // 此处只生成本机草稿，不调用证书申请接口。
          step('csr')
          draft=await generate(identity.uid,identity.team)
          active()
          await handle.save(draft)
        }
        const save=async()=>{active();await handle.save(draft);active()}
        if(selected!==-1)return await existingProfile(choices[selected],draft,save)
        const facts={}
        step('cert-lookup')
        const listed=await cloud.certificates()
        let cert=draft.external ? listed.find(c=>String(c.id)===draft.certId&&String(c.certType)==='1') : find(listed,draft.alias)
        if(!cert){
          if(draft.certId)throw Error('check-cert')
          // 0.2.1 在额度拒绝时也留下 pending。仅允许确认过上次限额结果的用户
          // 在再次按原别名查重后显式补交。新版不明结果不自动重发。
          if(draft.certPending && (draft.certAttemptV2 || !retryAfterLimit))throw Error('check-cert')
          if(draft.certLimit && !retryAfterLimit)throw Error('cloud-205389872')
          if(!allowNew)throw Error('cert-confirm')
          step('cert-request')
          draft.certPending=true
          draft.certAttemptV2=true
          delete draft.certLimit
          await save()
          try {await cloud.createCert(draft)}
          catch(e){
            if(e.message==='cloud-205389872'){
              draft.certPending=false;draft.certLimit=true
              await save()
            }
            throw e
          }
          step('cert-lookup')
          cert=find(await cloud.certificates(),draft.alias)
          if(!cert)throw Error('check-cert')
          facts.cert='created'
        }else facts.cert='reused'
        const certId=id(cert.id)
        if(draft.certId && certId!==draft.certId)throw Error('key-mismatch')
        step('cert-verify')
        const chain=await cloud.material(String(cert.certObjectId||''))
        const leaf=certificate(chain,draft)
        await guard(leaf)
        const fingerprint=sha(leaf.raw)
        if(draft.fingerprint && draft.fingerprint!==fingerprint)throw Error('key-mismatch')
        delete draft.certLimit
        Object.assign(draft,{certId,fingerprint,certificate:chain.toString('base64'),certPending:false})
        await save()
        step('device-lookup')
        let device=await cloud.device(udid)
        if(expectedDevice&&device!==expectedDevice)throw Error('device-changed')
        if(!device){
          if(preview.deviceKnown||draft.devicePending)throw Error('check-device')
          step('device-register')
          draft.devicePending=true
          await save()
          await cloud.register(udid,draft.alias)
          step('device-lookup')
          device=await cloud.device(udid)
          if(!device)throw Error('check-device')
          facts.device='created'
        }else facts.device='reused'
        draft.devicePending=false
        const scoped=partition(draft,device,certId,'owned')
        scoped.deviceId=device
        await save()
        const previous=scoped.profile&&scoped.expires>Date.now()/1000
        let bytes
        if(previous){
          bytes=Buffer.from(scoped.profile,'base64')
          facts.profile='reused'
        }else{
          if(scoped.profile && !previous)delete scoped.source
          if(!scoped.source){
            if(scoped.profilePending)throw Error('check-profile')
            if(!allowProfile)throw Error('profile-changed')
            step('profile-request')
            scoped.profilePending=true
            await save()
            try {scoped.source=await cloud.createProfile(certId,device,target)}
            catch(e){
              if(e.message==='cloud-205389938'){scoped.profilePending=false;await save()}
              throw e
            }
            scoped.profilePending=false
            await save()
            facts.profile='created'
          }else facts.profile='retrieved'
          step('profile-download')
          bytes=await cloud.material(scoped.source)
        }
        step('profile-verify')
        const result=await profile(bytes,leaf,udid,target)
        scoped.expires=result.expires
        scoped.profile=bytes.toString('base64')
        delete scoped.source
        step('saving')
        await save()
        const summary=readable({...facts,...result,jit:wantsJit})
        if(exportWith){
          active()
          summary.rows=await exportWith({pkcs8:draft.privateKey,chain:draft.certificate,profile:scoped.profile})
        }
        return summary
      }finally{handle?.close();if(submitted)udid=''}
    },
    clear(){submitted=true;choices=[];udid='';identity=null;store=null}
  }
}
