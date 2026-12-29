import https from 'node:https'
import { isIP } from 'node:net'
import { sha } from './pki.js'
import { amclTarget } from '../hap/archive.js'

const developer='https://devecostudio.huawei.com'
const connect='https://connect-api.cloud.huawei.com'
export const portal='https://cn.devecostudio.huawei.com'
const sites={1:'CN',5:'SG',7:'DE',8:'RU'}
const trim=v=>typeof v==='string'?v.trim():''
export function id(v){
  const s=Number.isSafeInteger(v)&&v>0?String(v):trim(v)
  if(!/^[A-Za-z0-9_.:-]{1,256}$/.test(s))throw Error('bad-id')
  return s
}
function secret(s){
  if(!trim(s)||s.length>16384||/[\x00-\x20\x7f]/.test(s))throw Error('auth-response')
  return s
}

// 与已公开的 AMCL DeveloperAuthSession 相同的 DevEco 交互式授权，独立发起、独立回调。
export function loginUrl(port,code){
  return portal+'/console/DevEcoIDE/apply?'+new URLSearchParams({port:String(port),appid:'1007',code})
}
export function parseCallback(body,state,origin){
  if(![portal,developer,'null',''].includes(origin)||!state||Date.now()>=state.deadline)throw Error('callback')
  const p=new URLSearchParams(body)
  if(p.getAll('code').length!==1||p.get('code')!==state.code||p.getAll('tempToken').length!==1||
     p.getAll('siteId').length>1)throw Error('callback')
  const site=p.get('siteId')||'1'
  if(!Object.hasOwn(sites,site))throw Error('callback')
  return {temporary:secret(p.get('tempToken')),site:sites[site]}
}

// 只访问固定服务。签名文件按官方 reapply 结果下载，不跟随重定向、不给 CDN 发送账号头。
export function materialUrl(value){
  if(typeof value!=='string'||value.length>16384||/[\x00-\x20\x7f\\]/.test(value))throw Error('download-url')
  const u=new URL(value)
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||isIP(u.hostname)||
     !/^(?:[a-z0-9-]+\.)+(?:huawei\.com|huawei\.cn|huaweicloud\.com|myhuaweicloud\.(?:com|cn)|hicloud\.com|dbankcloud\.(?:com|cn)|dbankcdn\.com|huaweicloud\.cn)$/.test(u.hostname))throw Error('download-url')
  return u
}

// Node 原生 HTTPS 不自动重定向。对临时授权地址和响应统一收口，禁止把底层异常带到日志或界面。
export async function exchange(url,{method='GET',headers={},body,signal,limit=524288}={}){
  signal?.throwIfAborted()
  const data=body===undefined?undefined:Buffer.from(JSON.stringify(body))
  return new Promise((resolve,reject)=>{
    const fail=e=>reject(Error(e))
    const req=https.request(url,{method,agent:false,rejectUnauthorized:true,
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(28000)]):AbortSignal.timeout(28000),
      headers:{'User-Agent':'haplink/0.11.0 (HarmonyOS)','Accept-Language':'zh-CN',
        ...headers,...(data?{'Content-Type':'application/json','Content-Length':data.length}:{})}},res=>{
      let bytes=0
      const chunks=[]
      res.on('error',()=>fail('network'))
      res.on('data',buf=>{
        bytes+=buf.length
        if(bytes>limit){fail('response-size');res.destroy();return}
        chunks.push(buf)
      })
      res.on('end',()=>{
        if(!res.complete)return fail('network')
        const c=res.statusCode
        if(c===401)return fail('expired')
        if(c===403)return fail('permission')
        if(c!==200)return fail('http-'+c)
        resolve(Buffer.concat(chunks))
      })
    })
    req.on('error',e=>fail(signal?.aborted?'cancelled':/CERT|TLS|ISSUER/.test(e.code||'')?'tls':'network'))
    req.end(data)
  })
}

function json(buf){
  let value
  try {value=JSON.parse(buf.toString('utf8'),(_key,v,ctx)=>
    typeof v==='number'&&!Number.isSafeInteger(v)&&ctx?.source&&/^\d+$/.test(ctx.source)?ctx.source:v)}
  catch{throw Error('malformed')}
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('malformed')
  if(value.ret!==undefined) {
    const c=value.ret?.code
    if(!/^-?\d{1,12}$/.test(String(c)))throw Error('malformed')
    if([401,10001,10002].includes(Number(c)))throw Error('expired')
    if(Number(c)!==0)throw Error('cloud-'+Number(c))
  }
  return value
}

// 账号操作只接受本插件官方回调或本人明确保留的授权。不会从浏览器、DSHM 账号或其他应用导入凭据。
// 不向页面或工具返回临时票据、授权令牌或访问令牌。
export function createCloud(signal,send=exchange,loginStore=null){
  let jwt='',access='',uid='',teams=[],team='',refreshing=null,closed=false,saved=null
  const items=()=>teams.map((v,i)=>({index:i,personal:v.id===uid,label:v.name||('团队 …'+v.id.slice(-4))}))
  function release(){uid='';teams=[];team='';access='';jwt='';saved=null}
  function active(){
    if(closed||signal.aborted)throw Error('cancelled')
    if(saved&&(saved.generation!==loginStore.generation||Date.now()>=saved.until))throw Error('expired')
  }
  async function fetchBytes(url,opts){
    active()
    const data=await send(url,{...opts,signal})
    active()
    return data
  }
  async function validate(){
    const data=json(await fetchBytes(developer+'/authrouter/auth/api/jwToken/check',{headers:{jwtToken:secret(jwt),refresh:'true'}}))
    const nested=data.userInfo || data
    if(data.status===false)throw Error('expired')
    const next=id(nested.userId || data.userId)
    const token=secret(nested.accessToken || data.accessToken)
    if(uid&&next!==uid)throw Error('identity')
    const list=json(await fetchBytes(connect+'/api/ups/user-permission-service/v1/user-team-list',
      {headers:{oauth2Token:token,uid:next}})).teams
    if(!Array.isArray(list)||!list.length)throw Error('no-team')
    const all=list.map(t=>({id:id(t.id),name:trim(t.teamName||t.name).slice(0,64)}))
    if(new Set(all.map(t=>t.id)).size!==all.length||(team&&!all.some(t=>t.id===team)))throw Error('identity')
    active()
    uid=next;teams=all;access=token
  }
  async function checkedSession(){
    try{await validate()}catch(e){
      if(['expired','identity','no-team'].includes(e.message)&&saved){
        const stale=saved.rev
        release()
        await loginStore.forget(stale)
      }
      throw e
    }
  }
  async function request(path,body){
    active()
    if(!team||!access)throw Error('no-team')
    const doRequest=async()=>json(await fetchBytes(connect+path,{
      method:body===undefined?'GET':'POST',body,
      headers:{oauth2Token:access,uid,teamId:team,'Content-Type':'application/json'}
    }))
    const old=access
    try{return await doRequest()}catch(e){
      // 仅在明确的认证拒绝后刷新一次。超时或未知结果不重发写入。
      if(e.message!=='expired')throw e
      if(old===access){
        refreshing??=checkedSession().finally(()=>{refreshing=null})
        await refreshing
      }
      active()
      return doRequest()
    }
  }
  async function material(source){
    if(!trim(source)||source.length>16384)throw Error('object')
    const info=(await request('/api/amis/app-manage/v1/objects/url/reapply',{sourceUrls:source})).urlsInfo
    if(!Array.isArray(info)||info.length!==1)throw Error('object')
    const bytes=await fetchBytes(materialUrl(info[0].newUrl),{limit:131072})
    if(!bytes.length||(info[0].sha256&&sha(bytes)!==String(info[0].sha256).toLowerCase()))throw Error('digest')
    return bytes
  }
  return {
    async login({temporary,site}){
      if(jwt||!Object.values(sites).includes(site))throw Error('callback')
      const q=new URLSearchParams({tempToken:secret(temporary),site,version:'5.0.5',appid:'1007'})
      const raw=(await fetchBytes(developer+'/authrouter/auth/api/temptoken/check?'+q,{})).toString('utf8').trim()
      const value=raw.startsWith('{')?json(Buffer.from(raw)).jwtToken:raw
      active()
      jwt=secret(value)
      await validate()
      return items()
    },
    async restore(){
      active()
      if(!loginStore)return null
      if(jwt||access||team||uid)throw Error('busy')
      const row=await loginStore.read()
      if(!row)return null
      const {rev,generation,data}=row
      try{
        saved={rev,generation,until:data.until}
        uid=id(data.uid);team=id(data.team);jwt=secret(data.ticket)
        // 缓存命中不等于仍可用。重新向签发方核验，再按团队 ID 而非旧下标恢复。
        await checkedSession()
        active()
        const index=teams.findIndex(row=>row.id===team)
        if(index<0)throw Error('identity')
        return {selected:items()[index],until:saved.until}
      }catch(e){release();throw e}
    },
    async remember(confirmed){
      active()
      if(!loginStore||confirmed!==true||!uid||!team||!jwt||!access)throw Error('login-confirm')
      // 已保存的会话不会因重开工作台或重复签装而延长本地有效期。
      if(!saved)saved=await loginStore.save({uid,team,ticket:jwt})
      active()
      return {saved:true,until:saved.until}
    },
    select(index){
      active()
      if(!Number.isSafeInteger(index)||!teams[index]||team&&team!==teams[index].id)throw Error('no-team')
      team=teams[index].id
      return {uid,team}
    },
    async certificates(){
      const list=(await request('/api/cps/harmony-cert-manage/v1/cert/list',{})).certList
      if(!Array.isArray(list))throw Error('cert-list')
      return list
    },
    async createCert(draft){
      return request('/api/cps/harmony-cert-manage/v1/cert/add',{csr:draft.csr,certName:draft.alias,certType:'1'})
    },
    // 只读获取已登记调试设备。标识保留在本机会话，不进入工具返回或回执。
    async registered(){
      const rows=[]
      for(let page=1;page<=20;page++){
        const {list}=await request('/api/cps/device-manage/v1/device/list?encodeFlag=0&start='+page+'&pageSize=100')
        if(!Array.isArray(list))throw Error('device-list')
        for(const dev of list){
          const udid=trim(dev.udid).toUpperCase()
          if(!/^[0-9A-F]{64}$/.test(udid))continue
          if(rows.some(r=>r.udid===udid))throw Error('ambiguous')
          rows.push({id:id(dev.id),label:trim(dev.deviceName||dev.name).slice(0,56),udid})
        }
        if(list.length<100)return rows
      }
      throw Error('device-list')
    },
    async device(udid){
      for(let page=1;page<=20;page++){
        const {list}=await request('/api/cps/device-manage/v1/device/list?encodeFlag=0&start='+page+'&pageSize=100')
        if(!Array.isArray(list))throw Error('device-list')
        const hits=list.filter(r=>trim(r.udid).toUpperCase()===udid)
        if(hits.length>1)throw Error('ambiguous')
        if(hits[0])return id(hits[0].id)
        if(list.length<100)return ''
      }
      throw Error('device-list')
    },
    async register(udid,alias){
      await request('/api/cps/device-manage/v1/device/add',{deviceName:'HapLink_'+alias.slice(-12),udid,deviceType:'4'})
    },
    async createProfile(cert,device,target=amclTarget){
      // 首次调试不借用 AMCL 现装身份，不创建同名应用或发布证书。
      const p=await request('/api/cps/provision-manage/v1/ide/test/provision/add',{
        certList:[id(cert)],packageName:target.bundle,deviceList:[id(device)],provisionName:target.bundle,aclPermissionList:[...target.acl]
      })
      const x=p.provisionInfo||p
      if(!trim(x.provisionObjectId||x.provisionFileUrl))throw Error('object')
      return x.provisionObjectId||x.provisionFileUrl
    },
    material,
    close(){closed=true;release()}
  }
}
