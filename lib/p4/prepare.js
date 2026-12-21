import { makeDraft, checkCert, checkProfile, sha } from './pki.js'
import { id } from './cloud.js'
import { vault } from './vault.js'

// 全流程只绑定一个已选团队、一台授权设备、一个固定包名。草稿先落密文，再执行云端副作用。
export function preparation({cloud,home,signal,progress,openStore=vault,generate=makeDraft,
  certificate=checkCert,profile=checkProfile}){
  let store,identity,udid='',preview=null,submitted=false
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
  return {
    async inspect(index,read){
      if(store||submitted)throw Error('busy')
      identity=cloud.select(index)
      step('device')
      udid=await read()
      active()
      if(!/^[A-F0-9]{64}$/.test(udid))throw Error('device')
      step('checking')
      const s=await openStore(home,identity.uid,identity.team)
      const existing=await s.exists()
      const list=await cloud.certificates()
      const device=await cloud.device(udid)
      active()
      preview={existing,deviceKnown:!!device,count:list.length}
      store=s
      return {...preview}
    },
    async submit(password,confirmed,retryAfterLimit=false){
      if(!store||submitted||confirmed!==true)throw Error('confirm')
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
          step('csr')
          draft=await generate(identity.uid,identity.team)
          active()
          await handle.save(draft)
        }
        const save=async()=>{active();await handle.save(draft);active()}
        const facts={}
        step('cert-lookup')
        let cert=find(await cloud.certificates(),draft.alias)
        if(!cert){
          if(draft.certId)throw Error('check-cert')
          // 0.2.1 在额度拒绝时也留下 pending。仅允许确认过上次限额结果的用户
          // 在再次按原别名查重后显式补交。新版不明结果不自动重发。
          if(draft.certPending && (draft.certAttemptV2 || !retryAfterLimit))throw Error('check-cert')
          if(draft.certLimit && !retryAfterLimit)throw Error('cloud-205389872')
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
        const fingerprint=sha(leaf.raw)
        if(draft.fingerprint && draft.fingerprint!==fingerprint)throw Error('key-mismatch')
        delete draft.certLimit
        Object.assign(draft,{certId,fingerprint,certificate:chain.toString('base64'),certPending:false})
        await save()
        step('device-lookup')
        let device=await cloud.device(udid)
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
        if(draft.deviceId && draft.deviceId!==device)throw Error('device-changed')
        draft.deviceId=device;draft.devicePending=false
        await save()
        const previous=draft.profile&&draft.expires>Date.now()/1000
        let bytes
        if(previous){
          bytes=Buffer.from(draft.profile,'base64')
          facts.profile='reused'
        }else{
          if(draft.profile && !previous)delete draft.source
          if(!draft.source){
            if(draft.profilePending)throw Error('check-profile')
            step('profile-request')
            draft.profilePending=true
            await save()
            try {draft.source=await cloud.createProfile(certId,device)}
            catch(e){
              if(e.message==='cloud-205389938'){draft.profilePending=false;await save()}
              throw e
            }
            draft.profilePending=false
            await save()
            facts.profile='created'
          }else facts.profile='retrieved'
          step('profile-download')
          bytes=await cloud.material(draft.source)
        }
        step('profile-verify')
        const result=await profile(bytes,leaf,udid)
        draft.expires=result.expires
        draft.profile=bytes.toString('base64')
        delete draft.source
        step('saving')
        await save()
        return readable({...facts,...result,jit:true})
      }finally{handle?.close();if(submitted)udid=''}
    },
    clear(){submitted=true;udid='';identity=null;store=null}
  }
}
