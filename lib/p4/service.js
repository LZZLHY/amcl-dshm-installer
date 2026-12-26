import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { createCloud,loginUrl,parseCallback,portal } from './cloud.js'
import { preparation } from './prepare.js'
import { readPhone } from '../local.js'
import { page } from './page.js'
import { sha } from './pki.js'
import { amclTarget } from '../hap/archive.js'
import { current,execute,inspectInput,listInputs } from '../hap/worker.js'
import { imported } from '../hap/import.js'
import { inspectTeam } from './inspect.js'

// 禁用 WebAssembly 时，ESM 静态导入 node:http 会枚举 undici 的惰性导出。只加载原生服务器。
const http=createRequire(import.meta.url)('node:http')

// 只把固定阶段和安全的诊断码交给 DSHM，不回传授权地址、服务器正文或账号标识。
const reasons={
  'hap-changed':'选中的文件已变化，请重新核对。','hap-repeat':'对照验证请选择包名不同的 HAP。',
  'hap-count':'一次可验证 1 到 4 个包，申请材料和签名导出每次选择 1 个包。',
  'hap-path':'文件路径不受支持。仅允许下载目录内 HAP-Lab 的直接文件。','hap-ambiguous':'包中存在重名或互相冲突的条目。',
  'hap-format':'无法读取 HAP 压缩包，请检查下载是否完整。','hap-crc':'包清单校验失败。',
  'hap-stage':'需要包含 module.json 和 pack.info 的 Stage 模型 HAP。','hap-split':'暂不单独处理依赖其他模块的包、HSP 或 Feature 包。',
  'hap-signed':'此文件已包含签名块。请选择未签名原件，插件不会移除现有签名。',
  'hap-large':'包或清单超过本机验证限制。','hap-identity':'包名、版本或模块信息不一致。',
  'hap-device':'此包未声明手机或平板支持。','hap-abi':'未发现 ARM64 原生库。','hap-permission':'权限清单无法识别。',
  'hap-engine':'未找到正确版本的 ARM64 签名工具。请核对 AMCL-Lab-v1/hap-lab-arm64 的文件及摘要。',
  'worker-space':'运行空间不足。','worker-memory':'本机内存不足。','worker-output':'未能写出签名副本。','worker-cleanup':'临时文件回收失败。',
  'hap-runtime':'请检查 DSHM 的 Linux 运行环境并切回前台。','hap-result':'没有取得完整的签名和验签回执。',
  'hap-cleanup':'本次临时目录清理未确认，请检查任务状态。','worker-key':'请核对 P12 口令、别名和匹配的 EC 私钥。',
  'worker-verify':'签名后验签失败。','worker-binding':'证书或 Profile 与目标不符。','worker-profile':'授权文件验签失败。',
  'worker-sign':'签名失败，请核实私钥和证书链是否配套。','worker-input':'输入身份核对失败。','worker-transport':'签名材料解封失败。',
  'import':'请提供匹配的 P12、开发者证书链和调试 Profile。','transport':'未能建立本次临时加密通道。',
  'cert-confirm':'本机密钥未找到配套的调试证书。没有提交申请。可改用已有完整材料，或确认有名额后再允许新增。',
  'cert-choice':'所选证书已变化、已过期或与本次设备不符，未提交新的申请。',
  'cloud-205389872':'华为调试证书名额已满（205389872）。已保留密钥和申请草稿。请先核实旧证书用途，名额可用后再勾选限额重试。不要随意吊销证书。',
  'cloud-205389938':'华为调试 Profile 名额已满（205389938）。已保留证书和设备，名额可用后再继续。',
  'cloud-205389904':'华为开发者账号状态不符合要求（205389904）。请先核实 HarmonyOS 开发者身份。',
  expired:'本次华为授权已过期，请重新授权。',permission:'请确认所选开发者团队具备管理调试材料的权限。',
  'no-team':'未取得开发者团队，请先完成开发者注册并核对权限。',identity:'授权身份或团队发生变化，请重新核实。',
  'auth-response':'华为开发者授权返回不完整。',device:'未读到本机唯一设备标识，请检查无线调试和信任状态。',
  'device-list':'设备列表不完整，未重复注册。','device-changed':'本地材料属于另一台设备，请先核对。',
  'cert-list':'证书列表不完整，未创建新证书。',ambiguous:'云端出现重复记录，无法安全选择。',
  'check-cert':'上次证书请求尚未核实。请检查华为后台是否已签发和是否还有名额。',
  'check-device':'设备登记尚未核实。请检查开发者中心设备列表。','check-profile':'上次 Profile 请求结果未明，请在开发者中心核实后继续。',
  'key-mismatch':'证书与本机密钥不匹配。请保留原材料。','expired-cert':'证书不在有效期内。',
  'profile-package':'返回的 Profile 未绑定选中的调试包。','profile-device':'Profile 没有包含本机。',
  'profile-cert':'Profile 与申请的证书不一致。','profile-time':'Profile 已过期或尚未生效。',
  'profile-acl':'签发的 Profile 缺少选中应用所需的 ACL 权限，不能用于后续安装。',
  'download-url':'材料下载地址不在支持范围内。',digest:'材料摘要不一致。',cms:'Profile 签名或格式检查未通过。',
  vault:'本机加密材料不可用。','vault-changed':'材料在操作期间已变化，请重新核对。',unlock:'保护口令不正确或材料已损坏。',
  password:'材料保护口令长度无效。',tls:'TLS 证书核验失败，请检查系统时间与网络。',network:'连接华为开发者服务失败，请核对网络。',
  'login-timeout':'等待华为授权超时。',HDC_TIMEOUT:'等待调试授权超时，请回到本机确认。',HDC_AUTH_FAILED:'系统未授权本次调试。',
  ECONNREFUSED:'本机无线调试端口已失效。',storage:'当前环境没有可用的应用私有目录。',
  malformed:'开发者服务返回的数据格式不符合预期。',object:'暂未获取到授权材料。',cancelled:'本次操作已取消。'
}
export function safeError(error){
  for(const key of [error?.message,error?.code]){
    if(typeof key==='string' && (Object.hasOwn(reasons,key)||/^(cloud|http)--?\d{1,12}$/.test(key)))return key
  }
  return 'unexpected'
}
const message=k=>reasons[k]||('当前步骤未完成（'+k+'）。')
const nonce=()=>randomBytes(16).toString('hex')
const local='127.0.0.1'
const leaseMs=20*60*1000

async function payload(req,max=16384){
  const parts=[]
  let length=0
  for await(const b of req){
    length+=b.length
    if(length>max)throw Error('size')
    parts.push(b)
  }
  return Buffer.concat(parts).toString('utf8')
}

// 在手机自己的浏览器交互。单次会话仅绑定一个标签页，不提供代理、任意 RPC 或远程访问。
export async function startService({port,home,ctx,base,signal,notify,onEnd,worker=execute,makeCloud=createCloud,read=readPhone,makePlan=preparation}){
  if(!Number.isSafeInteger(port)||(port!==0&&port<1024)||port>65535)throw Error('device')
  if(!home)throw Error('storage')
  signal.throwIfAborted()
  const controller=new AbortController()
  const stop=AbortSignal.any([controller.signal,signal])
  let registered=[],targets=[],catalog=[],bound=false
  const boundTarget=()=>targets[0] || amclTarget
  const preview=()=>({targets,wireless:!!port})
  const recheck=async()=>{if(targets.length)await current(base,targets);stop.throwIfAborted()}
  let cloud,plan,state,owner='',challenge,revision=0,busy=false,selection=null,server,server6,origin,webPort,review,loginTimer,sessionTimer,step=1
  const emit=event=>{try{notify(event)}catch{}}
  function publish(name,extra={}){
    if(stop.aborted)return
    state={state:name,rev:++revision,step,...preview(),...extra}
    const event={state:name,step}
    if(name==='checked'||name==='exported'){
      event.count=extra.rows.length
      event.certificates=new Set(extra.rows.map(row=>row.certificate)).size
      event.profiles=new Set(extra.rows.map(row=>row.profile)).size
    }
    if(extra.error)event.error=extra.error
    if(name==='complete')Object.assign(event,{cert:extra.cert,device:extra.device,profile:extra.profile,jit:extra.jit,profileOnly:!!extra.profileOnly})
    emit(event)
  }
  function release(){
    clearTimeout(loginTimer);challenge=null
    plan?.clear();cloud?.close();review=null;selection=null;registered=[]
  }
  function reset(){
    release()
    step=1;cloud=makeCloud(stop);targets=[];catalog=[];bound=false
    plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
    publish('start')
  }
  function done(){
    clearTimeout(sessionTimer);release()
    for(const s of [server,server6]){if(s?.listening)s.close();s?.closeAllConnections?.()}
    owner='';state=null
    onEnd?.()
  }
  function asyncStep(fn){
    busy=true
    Promise.resolve().then(fn).catch(e=>{
      if(stop.aborted)return
      const key=safeError(e)
      const failedAt=state.state
      // 调试连接失败不代表开发者登录过期。尚未提交材料时保留同一团队与会话。
      if(selection&&step===2&&!['identity','expired','permission'].includes(key)){
        const {idx,label}=selection
        plan.clear()
        plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
        publish('teams',{error:key,message:message(key),teams:[{index:idx,personal:false,label}]})
        return
      }
      release()
      publish('failed',{error:key,message:message(key),retry:true,failedAt})
    }).finally(()=>{busy=false})
  }
  function login(){
    step=1
    clearTimeout(loginTimer)
    challenge={code:nonce(),deadline:Date.now()+600000}
    loginTimer=setTimeout(()=>{challenge=null;publish('failed',{error:'login-timeout',message:message('login-timeout'),retry:true})},600000)
    loginTimer.unref?.()
    publish('waiting')
    // 浏览器前台期间只记录计时信号，检查系统是否冻结后台插件。
    const session=challenge
    for(const delay of [10,40,90,180]){
      const tick=setTimeout(()=>{if(challenge===session&&!stop.aborted)emit({state:'listener-alive',step:1})},delay*1000)
      tick.unref?.()
    }
    return loginUrl(webPort,challenge.code)
  }
  function callback(data,from){
    if(!owner||state.state!=='waiting'||busy)return false
    const inputs=parseCallback(data,challenge,from)
    challenge=null;clearTimeout(loginTimer)
    publish('loginCheck')
    asyncStep(async()=>{
      const teams=await cloud.login(inputs)
      stop.throwIfAborted()
      step=2;publish('teams',{teams})
    })
    return true
  }
  async function dispatch(req,res){
    const json=(code,obj={})=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Connection','close')
    const isCallback=req.url==='/callback'
    const isProbe=req.url==='/reach'
    const localAlias='localhost:'+webPort
    if(stop.aborted||![local,'::1'].includes(req.socket.remoteAddress))return json(403)
    if((isCallback||req.url.startsWith('/callback?'))&&state.state==='waiting'){
      emit({state:req.method==='POST'?'callback-arrived':req.method==='OPTIONS'?'callback-preflight':'unsupported-callback',step:1})
    }
    if(!(req.headers.host===local+':'+webPort || ((isCallback||isProbe)&&req.headers.host===localAlias)))return json(403)
    if(isProbe && req.method==='POST' && req.headers.origin===origin){
      if(await payload(req)!=='probe=1')return json(400)
      res.setHeader('Access-Control-Allow-Origin',origin)
      emit({state:req.socket.remoteAddress==='::1'?'localhost-v6':'localhost-v4',step:1})
      return json(200,{ok:true})
    }
    if(isCallback && req.method==='OPTIONS' && [portal,'https://devecostudio.huawei.com'].includes(req.headers.origin)
       && req.headers['access-control-request-method']==='POST'){
      res.writeHead(204,{'Access-Control-Allow-Origin':req.headers.origin,'Access-Control-Allow-Methods':'POST',
        'Access-Control-Allow-Private-Network':'true','Vary':'Origin'});return res.end()
    }
    if(req.method==='GET' && req.url==='/'){
      const n=nonce()
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+n+"'; connect-src 'self' http://localhost:"+webPort+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
      return res.end(page(n))
    }
    if(isCallback&&req.method==='POST'){
      if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){
        emit({state:'callback-type',step:1});return json(415)
      }
      try{if(!callback(await payload(req),req.headers.origin||''))return json(403)}
      catch{emit({state:'callback-rejected',step:1});return json(400)}
      res.writeHead(303,{Location:origin+'/'});return res.end()
    }
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return json(403)
    const tab=req.headers['x-amcl-page']
    if(typeof tab!=='string'||!(/^[0-9a-f]{64}$/).test(tab))return json(403)
    const body=JSON.parse(await payload(req,req.url==='/export'?4200000:16384))
    stop.throwIfAborted()
    if(!owner&&['/list','/login','/close'].includes(req.url)) owner=tab
    if(tab!==owner&&!(req.url==='/status'&&!owner))return json(403)
    if(req.url==='/status')return json(200,state)
    if(req.url==='/close'){
      publish('closed')
      res.once('finish',()=>controller.abort())
      return json(200,state)
    }
    if(busy)return json(409,state)
    if(req.url==='/list'&&base&&['start','files','selected','checked','exported','failed','complete'].includes(state.state)){
      reset()
      publish('scanning')
      asyncStep(async()=>{
        catalog=await listInputs(base)
        publish('files',{files:catalog})
      })
      return json(200,state)
    }
    if(req.url==='/select'&&state.state==='files'&&body.revision===revision){
      const picks=body.indices
      if(!Array.isArray(picks)||picks.length<1||picks.length>4||new Set(picks).size!==picks.length||
        picks.some(i=>!Number.isSafeInteger(i)||!catalog[i]))return json(400)
      publish('scanning')
      asyncStep(async()=>{
        const inspected=[]
        for(const i of picks)inspected.push(await inspectInput(base,catalog[i]))
        if(new Set(inspected.map(o=>o.bundle)).size!==inspected.length)throw Error('hap-repeat')
        targets=inspected
        plan.clear()
        plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
        step=2;publish('selected')
      })
      return json(200,state)
    }
    if((req.url==='/offline'||req.url==='/export')&&state.state==='selected'&&body.revision===revision&&body.confirm===true){
      const exporting=req.url==='/export'
      if(!targets.length||exporting&&targets.length!==1)return json(400)
      step=3;publish('preparing')
      asyncStep(async()=>{
        await recheck()
        const credentials=exporting?await imported(body.material,targets[0]):null
        body.material=null
        const rows=await worker(ctx,base,targets,credentials,stop,publish)
        stop.throwIfAborted()
        publish(exporting?'exported':'checked',{rows})
      })
      return json(200,state)
    }
    if(req.url==='/login'&&['start','waiting','selected'].includes(state.state)){
      if(targets.length>1||state.state==='selected'&&body.revision!==revision)return json(409,state)
      if(state.state==='start'&&base&&body.preset!=='amcl')return json(400)
      bound=true
      return json(200,{login:login()})
    }
    if(req.url==='/restart'&&state.state==='failed'){reset();return json(200,state)}
    if(req.url==='/registered'&&state.state==='teams'){
      const idx=body.index
      const chosen=state.teams.find(t=>t.index===idx)
      if(!Number.isSafeInteger(idx)||!chosen)return json(400)
      cloud.select(idx)
      selection={idx,label:chosen.label}
      publish('checking')
      asyncStep(async()=>{
        registered=await cloud.registered()
        stop.throwIfAborted()
        if(!registered.length)throw Error('device-list')
        publish('registered',{devices:registered.map((item,index)=>({
          index,label:item.label||'已登记设备',tag:sha(item.udid).slice(0,16)
        }))})
      })
      return json(200,state)
    }
    if(req.url==='/choose'&&state.state==='registered'&&selection){
      if(!Number.isSafeInteger(body.index)||!registered[body.index]||body.revision!==revision)return json(400)
      const item=registered[body.index]
      const selectedTeam=selection
      registered=[]
      publish('checking')
      asyncStep(async()=>{
        const result=await plan.inspect(selectedTeam.idx,async()=>item.udid,item.id)
        stop.throwIfAborted()
        step=3;review={team:selectedTeam.label,...result}
        publish('review',review)
      })
      return json(200,state)
    }
    if(req.url==='/inventory' && state.state==='teams'){
      const idx=body.index
      const chosen=state.teams.find(t=>t.index===idx)
      if(!Number.isSafeInteger(idx)||!chosen)return json(400)
      cloud.select(idx)
      selection={idx,label:chosen.label}
      publish('inventory')
      asyncStep(async()=>{
        const records=await inspectTeam(cloud,stop)
        stop.throwIfAborted()
        publish('teams',{teams:[chosen],records})
      })
      return json(200,state)
    }
    if(req.url==='/inspect'&&state.state==='teams'){
      if(!port)return json(400)
      const idx=body.index
      const chosen=state.teams.find(t=>t.index===idx)
      if(!Number.isSafeInteger(idx)||!chosen)return json(400)
      const label=chosen.label
      selection={idx,label}
      publish('device')
      asyncStep(async()=>{
        // 浏览器在前台时 HarmonyOS 可能暂停 DSHM。给用户切回插件的时间，避免系统弹窗与切换重叠。
        if(read===readPhone){
          publish('foreground')
          await wait(5000,undefined,{signal:stop})
        }
        const result=await plan.inspect(idx,()=>read(port,stop,async phase=>{publish(phase)}))
        stop.throwIfAborted()
        step=3;review={team:label,...result}
        publish('review',review)
      })
      return json(200,state)
    }
    if(req.url==='/submit'&&state.state==='review'&&body.confirm===true&&body.revision===revision){
      if(typeof body.password!=='string'||body.password.length<12||body.password.length>256||!body.password.trim())return json(400)
      if(body.sign===true&&(targets.length!==1||review.only||(body.selected??-1)!==-1))return json(400)
      publish('unlock')
      asyncStep(async()=>{
        try{
          if(!bound)throw Error('confirm')
          await recheck()
          const exportWith=body.sign===true?credentials=>worker(ctx,base,targets,credentials,stop,publish):null
          const result=await plan.submit(body.password,true,body.retryAfterLimit===true && review.existing,body.selected??-1,
            exportWith,body.allowNew===true && !review.only)
          stop.throwIfAborted()
          release();publish('complete',result)
        }catch(e){
          if(e.message!=='unlock')throw e
          publish('review',{...review,error:'unlock',message:message('unlock')})
        }finally{body.password=''}
      })
      return json(200,state)
    }
    return json(409,state)
  }
  const makeServer=()=>{
    const srv=http.createServer({maxHeaderSize:8192,requestTimeout:18000,headersTimeout:10000},
      (req,res)=>{dispatch(req,res).catch(()=>{if(!res.headersSent)res.writeHead(400);res.end()})})
    srv.maxConnections=10
    return srv
  }
  server=makeServer()
  server.listen({host:local,port:0,exclusive:true})
  await once(server,'listening')
  webPort=server.address().port;origin='http://'+local+':'+webPort
  // 华为表单回调目标是 localhost，同端口只监听两个回环地址，不监听网卡。
  server6=makeServer()
  try{
    server6.listen({host:'::1',port:webPort,exclusive:true,ipv6Only:true})
    await once(server6,'listening')
    emit({state:'dual-loopback',step:1})
  }catch(e){
    if(e.code==='EADDRINUSE'){done();throw e}
    emit({state:'ipv4-only',step:1})
  }
  if(stop.aborted){done();throw Error('cancelled')}
  stop.addEventListener('abort',done,{once:true})
  sessionTimer=setTimeout(()=>controller.abort(),leaseMs)
  sessionTimer.unref?.()
  reset()
  return {webPort,close:()=>controller.abort()}
}
