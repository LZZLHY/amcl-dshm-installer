import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { createCloud,loginUrl,parseCallback,portal } from './cloud.js'
import {developerLoginStore} from './session.js'
import {providerReturn} from './return.js'
import {storageCheck} from './storage-check.js'
import { preparation } from './prepare.js'
import { readPhone,withPackage,checkedUdid,closeConnection,reconnect,connectionReady,reserveDuringSigning } from '../local.js'
import { resolveRelease,download,updates,history,compare,requireReview } from '../link/source.js'
import {parseVia,nextVia,alternateUrl} from '../link/alternate.js'
import { compatibility,existingIdentity } from '../link/compat.js'
import { copies,resumeCopy } from '../link/resume.js'
import { activeStore,pairKey,compatibleStore,plannedProfile } from '../link/account.js'
import { deliver,reconcile,ticket,deviceInfo,signerFor,checkUpgrade } from '../link/delivery.js'
import { page } from './page.js'
import {checkHeadlessCopy} from '../agent/copycheck.js'
import {pendingLaunch,setNextLaunch} from '../hap/launch.js'
import {accessFor,rememberAccess,signLocally,permissions,forgetAccess,setScope,sameVersionAllowed,takeSameVersion} from '../agent/access.js'
import {library,displayCard,trackedCard,artwork,ingest,localTarget,rememberOrigin,fullInput} from '../manual/library.js'
import {allowedUpdate,preferredAsset,validPort} from '../agent/policy.js'
import { sha,checkCert,checkProfile } from './pki.js'
import { amclTarget } from '../hap/archive.js'
import { current,execute,prepareSigning,transferCheck,listInputs } from '../hap/worker.js'
import { imported } from '../hap/import.js'
import { inspectTeam } from './inspect.js'

// 禁用 WebAssembly 时，ESM 静态导入 node:http 会枚举 undici 的惰性导出。只加载原生服务器。
const http=createRequire(import.meta.url)('node:http')

// 只把固定阶段和安全的诊断码交给 DSHM，不回传授权地址、服务器正文或账号标识。
const reasons={
  'resign-required':'本次没有可用的同版重签许可。请确认应用来源、版本与已装身份，并在「我的 → 助手权限」为它单独允许一次同版重签。',
  'login-store':'未能打开本机登录记录。请在「我的」删除失效记录后重新登录。已有签名材料未改变。',
  'login-confirm':'请在本机确认是否保留登录。','login-unavailable':'暂时无法核验华为登录，已保留原登录记录。请检查网络后重试。',
  'login-ended':'华为授权已失效，或团队已变化。请在官方页面重新登录并核对团队。',
  'export-access':'已完成签名，但无法在下载目录中保存副本。请在 DSHM 核对工作区授权与剩余空间，保留原件再试。',
  'original-required':'请先导入与签名副本同版的未签名原件，用于复核文件内容。',
  'access-required':'本机授权已变化或不再可用，请在「我的」里核对签名授权。',
  'connection-identity':'未能初始化本次临时调试身份，请重试。','connection-silent':'端口已连接但没有收到调试服务响应，请核对右上角的端口。',
  'retry-connection':'这次连接已结束，请重新连接。',HDC_DISCONNECTED:'无线调试已断开，请核对本机调试端口后重连。',
  ECONNRESET:'本机调试连接已断开。',EPIPE:'本机调试连接已中断。',ETIMEDOUT:'本机调试连接超时。',
  'resume-format':'已签副本的签名、结构或授权文件未通过检查。原件已保留。','resume-content':'已签副本的文件与原始应用不一致，不能安装。',
  'compat-package':'无法核对 AMCL 官方兼容资源。未申请新证书，请重新获取官方原件。',
  'compat-consent':'请在本机核对并确认使用已匹配的调试身份。','link-source':'请粘贴公开的 GitHub 仓库、Release 或 HAP 附件链接。暂不支持网盘、短链接和私有仓库。',
  'link-network':'暂时无法从 GitHub 取得文件。网络恢复后可重试，也可选择本机未签名 HAP。',
  'link-limit':'GitHub 暂时限制了请求次数。稍后再试，或从本机选择文件。',
  'link-release':'此版本没有带 SHA-256 的可用 HAP。请检查是否为正式发布，或改用具体版本链接。',
  'link-range':'服务器返回了不匹配的文件分段。为保护原件，未继续安装。',
  'link-size':'下载长度与发行信息不符，已停止。','link-digest':'下载内容与原始校验值不同，已停止。',
  'link-package':'更新来源或包名与原安装不一致，已停止。','link-old':'没有更高版本，已保留现有安装。','link-exists':'文件已存在，未覆盖。',
  'import-key':'未能打开这份个人签名备份。请核对口令和格式，支持单密钥的现代 P12。',
  'install-inspect':'系统没有返回可确认的安装信息，已停止。','install-target':'此目标不适合通过本插件更新。',
  'install-signer':'现装应用的签名身份不同。请使用原来的签名工具或导入原身份，已保留应用与数据。',
  'install-sdk':'系统版本无法核实或低于应用的最低要求。','install-confirm':'确认已失效，请重新核对安装包。',
  'install-replace':'发现已安装版本，请核对后允许同签覆盖。','install-changed':'现装应用在核对后发生变化，已停止。',
  'install-downgrade':'下载的版本较旧，已停止降级。','install-copy':'未能将验签副本完整送入系统安装目录。',
  'install-rejected':'系统没有返回安装成功，请检查签名与调试授权。','install-uncertain':'安装结果未能确认。请先在系统中核实，勿直接重复安装。',
  'account-full':'当前账号的调试名额已满，本机还没有匹配的签名身份。可导入自己已有的签名备份，原应用和证书会保留。',
  'identity-needed':'这个应用已安装，需要原来的签名身份。不会为它另建证书。',
  'hap-changed':'选中的文件已变化，请重新核对。','hap-repeat':'对照验证请选择包名不同的 HAP。',
  'hap-count':'一次可验证 1 到 4 个包，申请材料和签名导出每次选择 1 个包。',
  'hap-path':'文件路径不受支持。仅允许下载目录内 HAP-Lab 的直接文件。','hap-ambiguous':'包中存在重名或互相冲突的条目。',
  'hap-format':'无法读取 HAP 压缩包，请检查下载是否完整。','hap-crc':'包清单校验失败。',
  'hap-stage':'需要包含 module.json 和 pack.info 的 Stage 模型 HAP。','hap-split':'暂不单独处理依赖其他模块的包、HSP 或 Feature 包。',
  'hap-signed':'此文件已包含签名块。请选择未签名原件，插件不会移除现有签名。',
  'hap-large':'包或清单超过本机验证限制。','hap-identity':'包名、版本或模块信息不一致。',
  'hap-device':'此包未声明手机或平板支持。','hap-abi':'未发现 ARM64 原生库。','hap-permission':'权限清单无法识别。',
  'hap-engine':'未找到正确版本的 ARM64 签名工具。请核对签名工具的版本与摘要。',
  'profile-changed':'原来可复用的应用授权已变化，未申请新的授权。请重新核对本次操作。',
  'guest-capacity':'当前签名环境的内存不足。可在「我的 → 运行自检 → 大包签名准备」选择仅下次启动准备，再重启 DSHM。已有同版副本时可以先复核。',
  'worker-killed':'系统结束了签名进程。请保持 DSHM 在前台，释放运行内存后重试。已保存的授权可复用。',
  'worker-timeout':'签名工具运行超时，未提交安装。','worker-panic':'签名工具运行中止，未生成可安装副本。',
  'worker-space':'运行空间不足。','worker-memory':'本机内存不足。','worker-output':'未能写出签名副本。','worker-cleanup':'临时文件回收失败。',
  'workspace-permission':'工作区无法访问。请回到 DSHM 对话，点工作区名称 → 添加工作区，重新选择「下载」下的 Deepseek Harness 文件夹并确认。回到 haplink 后重试。',
  'hap-runtime':'请检查 DSHM 的 Linux 运行环境。回到前台后，在「我的 → 运行自检」测试副本传输。','hap-result':'没有取得完整的签名和验签回执。',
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
  'login-timeout':'等待华为授权超时。',HDC_TIMEOUT:'本次调试等待已超时。请保持 DSHM 在前台，核对端口后再连接。',HDC_AUTH_FAILED:'系统未授权本次调试。',
  ECONNREFUSED:'本机无线调试端口已失效。',storage:'当前环境没有可用的应用私有目录。',
  malformed:'开发者服务返回的数据格式不符合预期。',object:'暂未获取到授权材料。',cancelled:'本次操作已取消。'
}
export function safeError(error){
  for(const key of [error?.message,error?.code]){
    if(typeof key==='string' && (Object.hasOwn(reasons,key)||/^(cloud|http|bms)--?\d{1,12}$/.test(key)))return key
  }
  return 'unexpected'
}
const message=k=>reasons[k]||(k.startsWith('bms-')?'系统拒绝安装，错误码 '+k.slice(4)+'。未尝试卸载或降级。':'')||('当前步骤未完成（'+k+'）。')
// 内存不足时只显示受限的容量整数，不转发宿主进程信息、明细或命令输出。
export function runtimeNotice(error){
  const key=safeError(error),baseline=message(key)
  if(key!=='guest-capacity')return baseline
  const m=error.memory
  if(!m||!['total','free','needed','requested'].every(k=>Number.isSafeInteger(m[k])&&m[k]>=0&&m[k]<=16384)||m.free>m.total)return baseline
  return baseline+' 当前环境共 '+m.total+' MiB，可用 '+m.free+' MiB，预计需要 '+m.needed+' MiB。'+(m.requested?'本次启动申请 '+m.requested+' MiB。':'')
}
const nonce=()=>randomBytes(16).toString('hex')
const local='127.0.0.1'
const leaseMs=40*60*1000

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

// 在设备自己的浏览器交互。单次会话仅绑定一个标签页，不提供代理、任意 RPC 或远程访问。
export async function startService({port,home,ctx,base,signal,notify,onEnd,worker=execute,checkRuntime=worker===execute?prepareSigning:null,makeCloud=createCloud,makeLoginStore=developerLoginStore,read=readPhone,makePlan=preparation,initialLink='',resolveSource=resolveRelease,fetchTarget=download,installer=deliver,phone=withPackage,assistant=null,prepared=null,selfCheck,occupied=()=>false,loadCopy=resumeCopy,validateProfile=checkProfile}){
  if(!Number.isSafeInteger(port)||(port!==0&&port<1024)||port>65535)throw Error('device')
  if(!home)throw Error('storage')
  signal.throwIfAborted()
  const headless=assistant?.mode==='headless'
  const controller=new AbortController()
  const stop=AbortSignal.any([controller.signal,signal])
  // 操作授权与开发者登录分开。离线试签、检查原件和无界面授权操作均不读取在线登录材料。
  const loginStore=!headless&&!['test_sign','inspect'].includes(assistant?.intent)&&base&&
    /^(?:\/|[A-Za-z]:[\\/])/.test(home)?makeLoginStore(home,stop):null
  const loginTest=!assistant&&loginStore?storageCheck(home,stop):null
  const storedStatus=async()=>loginStore?loginStore.status().catch(()=>({saved:false,unavailable:true})):{saved:false}
  let loginInfo=await storedStatus(),saveLoginFailed=false,restoredLogin=false
  stop.throwIfAborted()
  const freshCloud=()=>makeCloud(stop,undefined,loginStore)
  let shelf=[],artRequests=0,pendingDownload=null,downloadAttempts=[]
  let registered=[],targets=[],catalog=[],bound=false,grant=null,options=[],upgrade=null,quickDevice='',quickBefore=null
  let resumable=[],chosenRecord='',pendingInstall=null,connectionAttempt=0
  let lastRequest='',lastPrior=null,lastPhase='',performance=null
  const expiresAt=Date.now()+leaseMs
  let shareConnection=false,trustRetried=false,scheduled=false,scheduledRev=-1,trustTimer,priorRecord=null,resumeTried=false,verifiedOnce=false
  let approvedInstall=null,allowUpdates=false,preferredCopy='',permissionSaved=false,manualSaved=false,rememberFailure=false
  let actorBusy=false,reviewedProfile='',signNeedsPhone=false,manualGoal='',localScope='',lastSdk=null
  // 会话内仅记录阶段与单调的相对耗时，不采集调试载荷、密钥或设备标识。
  let linkStarted=0,linkStatus=null,noticeTimer,recheckCurrent=false
  const connect=async(...params)=>{
    if(phone===withPackage&&!connected()&&webPort){
      // 离开上一个按钮的点击和转场后再请求系统弹窗。复用与无界面流程不用等待。
      if(!embedding)await wait(650,undefined,{signal:stop})
      else if(state?.state==='foreground'){
        const remain=750-(Date.now()-state.startedAt)
        if(remain>0)await wait(Math.min(750,remain),undefined,{signal:stop})
      }
    }
    return phone(...params,shareConnection)
  }
  const connected=()=>connectionReady(stop,port,targets[0]?.bundle,shareConnection)
  let pendingLink=initialLink,handoff=null,compatible=null,activeTeam=null,embedding='',fromFrame=false
  const boundTarget=()=>targets[0] || amclTarget
  const preview=()=>({manualGoal,localScope,performance,permissionSaved,manualSaved,rememberFailure,targets,resumable,assisted:assistant?.intent||'',signNeedsPhone,wireless:!!port,debugPort:port,expiresAt,
    sameSession:!!activeTeam,loginInfo,saveLoginFailed,restoredLogin,upgrade,canInstall:!!grant&&!!port,canVerify:!!pendingInstall,
    shareConnection,connected:connected(),linkStatus})
  const recheck=async()=>{if(targets.length)await current(base,targets);stop.throwIfAborted()}
  let cloud,plan,state,owner='',challenge,revision=0,busy=false,selection=null,server,server6,origin,webPort,review,loginTimer,sessionTimer,step=1
  const emit=event=>{try{notify(event)}catch{}}
  function publish(name,extra={}){
    if(stop.aborted)return
    if(name==='clean'&&extra.method==='direct'&&Number.isSafeInteger(extra.elapsed))performance={method:'direct',elapsed:extra.elapsed}
    if(!['clean','cleanup-failed'].includes(name))lastPhase=name
    const again=state?.state===name
    const startedAt=again?state.startedAt:Date.now()
    if(name==='foreground'){
      connectionAttempt=0
      if(!connected()){linkStarted=0;linkStatus=null}
    }
    const waitingSince=['authorization','trust-pending'].includes(state?.state)?state.waitingSince:0
    if(name==='socket'){
      connectionAttempt++
      linkStarted=Date.now()
      linkStatus={attempt:connectionAttempt}
    }else if(['authorization','trust-pending','trust-verifying','authorized'].includes(name)&&linkStarted){
      const k=({authorization:'sent','trust-pending':'pending','trust-verifying':'response',authorized:'confirmed'})[name]
      linkStatus={...linkStatus,[k]:Math.max(0,Date.now()-linkStarted)}
    }else if(name==='connection-reused')linkStatus={...linkStatus,reused:true}
    state={state:name,rev:++revision,step,...preview(),startedAt,...extra}
    if(['authorization','trust-pending'].includes(name)){
      state.canReconnect=connectionAttempt===1&&(!assistant||!trustRetried)
      state.waitingSince=waitingSince||startedAt
    }
    if(['teams','selected','exported'].includes(name)&&['HDC_TIMEOUT','ECONNRESET','EPIPE','HDC_DISCONNECTED'].includes(extra.error)){
      state.canRetryPort=!!port&&!pendingInstall&&!trustRetried
      state.trustRetried=trustRetried
    }
    guidedSignal(state)
    // 字节进度只用于本机状态。对外日志每个阶段只记一次。
    if(again&&extra.progress)return
    const event={state:name,step}
    if(name==='authorized'&&linkStatus)event.connection={...linkStatus}
    if(name==='export-verified'||name==='transfer-checked')event.method=extra.method
    if(name==='transfer-checked')event.elapsed=extra.elapsed
    if(name==='clean'&&performance)Object.assign(event,performance)
    if(name==='checked'||name==='exported'){
      event.count=extra.rows.length
      event.certificates=new Set(extra.rows.map(row=>row.certificate)).size
      event.profiles=new Set(extra.rows.map(row=>row.profile)).size
    }
    if(extra.error)event.error=extra.error
    if(extra.promptEnded)event.promptEnded=true
    if(extra.notice&&['E000003','E000010'].includes(extra.notice))event.notice=extra.notice
    if(Number.isSafeInteger(extra.noticeMs)&&extra.noticeMs>=0)event.noticeMs=extra.noticeMs
    if(name==='selected'&&targets.length===1)Object.assign(event,{packageChecked:true})
    if(name==='assistant-checked')Object.assign(event,{registry:extra.registry,tool:extra.tool,modelCatalog:!!extra.modelCatalog,savedPort:!!extra.savedPort})
    if(name==='installed')Object.assign(event,{verified:true,mode:extra.result.mode,tracked:!!extra.result.tracked,cleanup:!!extra.result.cleanup})
    if(name==='complete')Object.assign(event,{cert:extra.cert,device:extra.device,profile:extra.profile,jit:extra.jit,profileOnly:!!extra.profileOnly})
    emit(event)
  }
  function release(retain=false){
    clearTimeout(loginTimer);challenge=null;handoff=null
    plan?.clear()
    if(!retain||!activeTeam){cloud?.close();activeTeam=null;restoredLogin=false}
    review=null;selection=null;registered=[];compatible=null
  }
  function reset(){
    pendingDownload=null;downloadAttempts=[]
    if(!shareConnection)void closeConnection(stop)
    release(!!activeTeam)
    signNeedsPhone=false;reviewedProfile='';priorRecord=null;resumeTried=false;verifiedOnce=false;approvedInstall=null;allowUpdates=false
    preferredCopy='';trustRetried=false;recheckCurrent=false;performance=null;linkStarted=0;linkStatus=null;permissionSaved=false;manualSaved=false;rememberFailure=false;manualGoal='';localScope=''
    grant=null;pendingInstall=null;lastRequest='';lastPrior=null;resumable=[];chosenRecord='';options=[];upgrade=null;quickDevice='';quickBefore=null
    step=1;if(!activeTeam)cloud=freshCloud();targets=[];catalog=[];bound=false
    plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
    publish('start')
  }
  function done(){
    clearTimeout(sessionTimer);clearTimeout(trustTimer);clearTimeout(noticeTimer);release()
    if(assistant?.snapshot().next!=='stop')assistant?.publish({state:'closed'})
    for(const s of [server,server6]){if(s?.listening)s.close();s?.closeAllConnections?.()}
    owner='';state=null;grant=null;quickDevice='';targets=[];shelf=[];pendingDownload=null;downloadAttempts=[]
    onEnd?.()
  }
  function failureDetails(e){
    const error=safeError(e),details={error,message:message(error)}
    if(error!=='HDC_AUTH_FAILED')return details
    if(['E000003','E000010'].includes(e.notice)&&Number.isSafeInteger(e.elapsed)&&e.elapsed>=0){
      details.notice=e.notice;details.noticeMs=e.elapsed
    }
    if(e.promptEnded===true&&e.notice==='E000003'&&details.noticeMs<=450&&
       !pendingInstall&&!trustRetried&&state?.state==='trust-pending'&&connectionAttempt<=1){
      details.promptEnded=true
      details.message='系统很快结束了这次请求，未授予调试权限。即使旧弹窗还在，点它也无法继续。若你没有拒绝，请关闭旧弹窗后重新请求信任。'
    }
    return details
  }
  function asyncStep(fn){
    busy=true
    Promise.resolve().then(fn).catch(e=>{
      if(stop.aborted)return
      const key=safeError(e)
      const failedAt=state.state==='clean'?lastPhase:state.state
      if(targets.length===1&&!selection&&step===2&&['connection-identity','connection-silent','HDC_TIMEOUT','HDC_AUTH_FAILED','ECONNREFUSED','HDC_DISCONNECTED','ECONNRESET','EPIPE','ETIMEDOUT','install-inspect','install-sdk'].includes(key)){
        publish('selected',failureDetails(e))
        return
      }
      // 调试连接失败不代表开发者登录过期。尚未提交材料时保留同一团队与会话。
      if(selection&&step===2&&!['identity','expired','permission','workspace-permission','hap-runtime','worker-space'].includes(key)){
        const {idx,label}=selection
        plan.clear()
        plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
        publish('teams',{...failureDetails(e),teams:[{index:idx,personal:false,label}]})
        return
      }
      if(!['identity','expired','permission','auth-response'].includes(key))release(!!activeTeam)
      else release()
      const retryPackage=targets.length===1&&['signing','preparing','staging','protecting','exporting','export-verified'].includes(failedAt)
      publish('failed',{error:key,message:runtimeNotice(e),retryPackage,retry:!!lastRequest&&/^link-(network|limit|release)$/.test(key),failedAt})
    }).finally(()=>{busy=false;enqueue()})
  }
  async function chooseAsset(item,previous,via=assistant?.via||'official'){
    pendingDownload=null
    let value
    try{
      value=await fetchTarget(base,item,stop,publish,via)
    }catch(e){
      stop.throwIfAborted()
      // 只在公开附件传输失败时保留原件身份。后续重试不重新解析 latest 或重复签装。
      if(!assistant||via==='official'||!['link-network','link-limit'].includes(e.message)||
        !item.url||!item.repo||!/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isSafeInteger(item.size)||item.size<1||
        downloadAttempts.length>=2||targets.length||pendingInstall)throw e
      downloadAttempts.push(via)
      pendingDownload={item,previous}
      const {repo,name,tag,size,sha256}=item
      publish('download-retry',{asset:{repo,name,tag,size,sha256},reason:e.message,
        suggestedVia:nextVia(downloadAttempts),remaining:3-downloadAttempts.length})
      return
    }
    stop.throwIfAborted()
    if(!['inspect','test_sign'].includes(assistant?.intent))await rememberOrigin(home,value).catch(()=>{})
    return selectReady(value,previous)
  }
  async function selectReady(value,previous,preferred=''){
    const past=await history(home)
    const prior=previous||past.find(p=>p.bundle===value.bundle)
    preferredCopy=preferred
    priorRecord=prior
    const same=prior&&prior.bundle===value.bundle&&prior.repo.toLowerCase()===value.source?.repo?.toLowerCase()&&
      prior.code===value.code&&prior.sha256===value.sha256
    const inspection=['inspect','test_sign'].includes(assistant?.intent)
    upgrade=same||!value.source||inspection?null:compare(prior,value)
    targets=[value];step=2
    plan.clear()
    plan=makePlan({cloud,home,signal:stop,progress:publish,target:value})
    if(!assistant){
      const localRule=await accessFor(home,value,'sign',null,'',true)
      localScope=localRule?.scope||''
    }
    if(same&&!preferred){
      if(!assistant||assistant.intent==='sign')resumable=await copies(base,value)
      publish('current',{recordedVersion:prior.version})
      return
    }
    resumable=inspection?[]:await copies(base,value)
    if(preferred&&!inspection){
      if(!resumable.includes(preferred))throw Error('resume-format')
      resumable=[preferred]
      if(!assistant){
        step=3;publish('resume-check')
        grant=await loadCopy(base,value,preferred,stop)
        publish('exported',{rows:[grant.row],resumed:true})
        return
      }
    }
    publish('selected')
  }
  let expectedUpdate
  function offer(value,prior){
    reset()
    pendingLink=''
    lastRequest=value;lastPrior=prior
    expectedUpdate=prior
    publish('resolving')
    asyncStep(async()=>{
      if(/^local:[a-f0-9]{32}$/.test(value)){
        const selected=await localTarget(base,home,value.slice(6),stop)
        await selectReady(selected.target,undefined,selected.preferred);return
      }
      options=await resolveSource(value,stop)
      if(options.length===1)return chooseAsset(options[0],prior)
      publish('assets',{assets:options.map(({name,tag,size})=>({name,tag,size}))})
    })
  }
  async function verifyRuntime(){
    if(!checkRuntime)return
    publish('runtime-check')
    await checkRuntime(ctx,base,stop,targets[0]?.bytes||0,targets)
    stop.throwIfAborted()
  }
  async function sign(credentials){
    const releaseConnection=reserveDuringSigning(stop,port,targets[0]?.bundle)
    let rows
    try{rows=await worker(ctx,base,targets,credentials,stop,publish)}
    finally{releaseConnection()}
    if(Number.isSafeInteger(rows[0]?.elapsed)&&['direct','compat'].includes(rows[0].method))
      performance={method:rows[0].method,elapsed:rows[0].elapsed}
    grant=ticket(targets[0],rows[0],credentials)
    return rows
  }
  async function install(replace){
    await recheck()
    if(!grant||!port||targets.length!==1)throw Error('install-confirm')
    if(assistant?.resign&&(!replace||!quickBefore||!headless))throw Error('resign-required')
    approvedInstall={replace,allowUpdates}
    const approved=grant;grant=null
    publish('foreground')
    let dispatched=false
    try{
      const report=stage=>{if(stage==='installing')dispatched=true;publish(stage)}
      const result=await installer({base,home,port,signal:stop,report,target:targets[0],grant:approved,confirm:true,replace,connect,allowUpdates,
        requiredBefore:assistant?.resign?quickBefore:null,onDispatch:p=>{pendingInstall=p}})
      if(!result||!['first','update'].includes(result.mode)||result.code!==targets[0].code||
        result.version!==targets[0].version)throw Error('install-uncertain')
      pendingInstall=null
      publish('installed',{result})
    }catch(e){
      if(dispatched&&pendingInstall&&!/^(bms-|install-rejected)/.test(safeError(e))){
        publish('uncertain',{error:'install-uncertain',message:message('install-uncertain')})
        return
      }
      pendingInstall=null
      if(!dispatched&&['device','connection-identity','connection-silent','HDC_AUTH_FAILED','HDC_TIMEOUT','HDC_DISCONNECTED','ECONNRESET','EPIPE','ETIMEDOUT','ECONNREFUSED','install-inspect','install-copy','install-sdk','install-replace'].includes(safeError(e))){
        grant=approved
        publish('exported',{rows:[grant.row],...failureDetails(e),resumed:true,replace})
        return
      }
      throw e
    }
  }
  async function saveLogin(){
    saveLoginFailed=false
    if(!loginStore||!cloud?.remember){saveLoginFailed=true;return}
    try{
      loginInfo=await cloud.remember(true)
    }catch{stop.throwIfAborted();saveLoginFailed=true}
  }
  function restoreLogin(accountOnly=false){
    if(!loginStore||!cloud?.restore||(!loginInfo.saved&&!loginInfo.unavailable))return false
    step=1;publish('restoring-login')
    asyncStep(async()=>{
      let result
      try{
        result=await cloud.restore()
        stop.throwIfAborted()
      }catch(e){
        stop.throwIfAborted()
        if(!['expired','identity','no-team'].includes(e.message)){
          const key=e.message==='login-store'?'login-store':'login-unavailable'
          publish('login-unavailable',{error:key,message:message(key),accountOnly})
          return
        }
      }
      if(!result){
        loginInfo=await storedStatus()
        cloud.close();cloud=freshCloud()
        publish(assistant?'agent-login':'login-required',{accountOnly,message:message('login-ended')})
        return
      }
      activeTeam=result.selected;restoredLogin=true;loginInfo={saved:true,until:result.until}
      emit({state:'login-restored',step})
      if(accountOnly){reset();return}
      step=2;publish('teams',{teams:[activeTeam]})
    })
    return true
  }
  function login(){
    step=1
    clearTimeout(loginTimer)
    handoff=null
    challenge={code:nonce(),deadline:Date.now()+600000}
    loginTimer=setTimeout(()=>{challenge=null;publish('failed',{error:'login-timeout',message:message('login-timeout'),reauthorize:true})},600000)
    loginTimer.unref?.()
    publish('waiting',{loginDeadline:challenge.deadline})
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
  // 智能流程只驱动与当前单个目标绑定的受限动作。账号页面和系统信任始终由本人决定。
  const interactive=new Set(['registered','teams','quick-review','assets','exported','preflight','selected','current'])
  function enqueue(){
    if(!assistant||stop.aborted||scheduled)return
    scheduled=true
    queueMicrotask(()=>{
      scheduled=false
      if(busy||!state||stop.aborted||scheduledRev===revision||assistant.snapshot().next==='stop')return
      if(handoff&&state.state==='teams')return
      scheduledRev=revision
      void advance().catch(e=>{
        if(!stop.aborted){
          const key=safeError(e)
          publish('agent-blocked',{error:key,message:message(key)})
        }
      })
    })
  }
  async function invoke(path,args={}){
    // 调用固定的本地动作，不在 HTTP 中增加通用代理或无主的写入口。
    let code=0
    await route(path,{...args,revision},status=>{code=status},true)
    if(code!==200)throw Error('install-confirm')
  }
  function needsSetup(reason){
    const message=reason==='install'?'此应用还没有匹配的安装许可。已有签名材料可在「我的 → 助手权限」开启，否则先在本机完成一次签名。':
      '没有匹配的本机签名授权。请先在 haplink 工作台为此包准备调试材料，或明确选择交互模式。'
    publish('agent-setup',{reason,message})
  }
  async function runAuthorized(intent,rule){
    const target=targets[0]
    await recheck()
    if(!grant){
      const rows=await signLocally({home,base,target,rule,device:quickDevice,before:quickBefore,prior:priorRecord,
        intent,signal:stop,report:publish,sign,manual:!assistant})
      if(!rows?.length||!grant)throw Error('hap-result')
    }
    if(intent==='sign'){
      if(assistant)publish('agent-signed',{resumed:false})
      else publish('exported',{rows:[grant.row],local:true})
      return
    }
    const finalRule=await accessFor(home,target,'install',quickBefore,quickDevice,!assistant)
    if(!finalRule||assistant?.resign&&(rule.resignUntil<=Date.now()||finalRule.input!==target.sha256||
        finalRule.code!==target.code||finalRule.appIdHash!==quickBefore?.appIdHash)||
       finalRule.profileHash!==grant.row.profile||finalRule.certificate!==grant.row.certificate||
       finalRule.appIdHash!==grant.appIdHash)throw Error('access-required')
    await install(!!quickBefore)
  }
  async function usePermission(intent){
    const target=targets[0]
    if(!target||assistant?.intent!==intent)return false
    const rule=await accessFor(home,target,intent,quickBefore,quickDevice)
    if(!rule)return false
    stop.throwIfAborted()
    if(grant&&(rule.profileHash!==grant.row.profile||grant.appIdHash!==rule.appIdHash||grant.row.certificate!==rule.certificate)){
      // 指定副本时不调包。以原件开始的任务则可用当前许可重新签名，避免陈旧副本挡住流程。
      if(preferredCopy)return false
      grant=null
    }
    step=3
    publish('access-check')
    asyncStep(()=>runAuthorized(intent,rule))
    return true
  }
  async function advance(){
    const v=state,intent=assistant.intent,t=targets[0]
    const tell=()=>assistant.publish(v)
    if(v.error&&v.state!=='uncertain'){tell();return}
    switch(v.state){
      case 'assets':{
        const idx=preferredAsset(options)
        if(idx<0)return tell()
        return invoke('/asset',{index:idx})
      }
      case 'selected':
      case 'current':
        if(intent==='inspect'){publish('agent-inspected');return}
        if(intent==='test_sign'){
          step=3;publish('preparing')
          asyncStep(async()=>{
            await recheck()
            const rows=await worker(ctx,base,targets,null,stop,publish)
            stop.throwIfAborted()
            if(rows?.length!==1||rows[0].output||!/^[a-f0-9]{64}$/.test(rows[0].sha256))throw Error('hap-result')
            publish('checked',{rows})
          })
          return
        }
        if(intent==='sign'&&resumable.length&&!resumeTried){
          resumeTried=true
          return invoke('/reopen',{index:0})
        }
        if(intent==='sign'&&!signNeedsPhone){
          if(await usePermission(intent))return
          if(headless)return needsSetup('identity')
          bound=true
          if(activeTeam)publish('teams',{teams:[activeTeam]})
          else if(!restoreLogin())publish('agent-login')
          return
        }
        if(assistant.resign){
          if(!headless||intent!=='install'||v.state!=='current'||preferredCopy||grant)return publish('agent-blocked',{error:'resign-required',message:message('resign-required')})
          const exact=await accessFor(home,t,'install',null,'')
          if(stop.aborted||state!==v)return
          if(!sameVersionAllowed(exact,t,priorRecord))return publish('agent-blocked',{error:'resign-required',message:message('resign-required')})
        }
        if(headless&&intent==='install'&&v.state!=='current'){
          // 缺少安装许可时不触发无线调试或信任弹窗。设备、版本和身份会在连接后再次核对。
          const possible=await accessFor(home,t,'sign',null,'')
          if(stop.aborted||state!==v)return
          if(possible?.scope!=='install')return needsSetup('install')
        }
        if(!port){publish('agent-port');return}
        return invoke('/preflight',{confirm:true})
      case 'preflight':{
        if(assistant.resign){
          if(!headless||intent!=='install'||!port||grant||pendingInstall)throw Error('resign-required')
          step=3;publish('access-check')
          asyncStep(async()=>{
            const rule=await takeSameVersion(home,t,priorRecord,quickBefore,quickDevice)
            stop.throwIfAborted()
            await runAuthorized('install',rule)
          })
          return
        }
        if(intent==='install'&&quickBefore&&quickBefore.code===t.code&&quickBefore.version===t.version){
          if(!shareConnection)await closeConnection(stop)
          if(stop.aborted||state!==v)return
          publish('agent-current',{signatureChecked:!!priorRecord&&priorRecord.appIdHash===quickBefore.appIdHash})
          return
        }
        if(quickBefore&&quickBefore.code>t.code)throw Error('install-downgrade')
        if(resumable.length&&!resumeTried){
          resumeTried=true
          return invoke('/reopen',{index:0})
        }
        if(await usePermission(intent))return
        if(headless)return needsSetup('identity')
        bound=true
        if(activeTeam){publish('teams',{teams:[activeTeam]});return}
        if(!restoreLogin())publish('agent-login')
        return
      }
      case 'teams':
        if(v.teams.length!==1||v.records)return tell()
        return invoke(intent==='sign'&&!signNeedsPhone?'/registered':'/quick',{index:v.teams[0].index})
      case 'registered':
        if(v.devices.length===1)return invoke('/ready-device',{index:0})
        return tell()
      case 'quick-review':{
        if(v.message||v.registeredOnly||!allowedUpdate({intent,target:t,prior:priorRecord,before:quickBefore,
          review:v,signer:compatible?.expected,profile:reviewedProfile}))return tell()
        return invoke('/quick-submit',{confirm:true,remember:true,keepSession:true,useCompatible:!!compatible,
          allowNew:false,replace:true,install:true,allowUpdates:true})
      }
      case 'exported':
        if(intent==='sign'){publish('agent-signed',{resumed:true});return}
        if(grant&&v.resumed&&await usePermission(intent))return
        if(!headless&&grant&&v.resumed&&allowedUpdate({intent,target:t,prior:priorRecord,before:quickBefore,signer:grant.appIdHash,profile:grant.row.profile,
          review:{deviceKnown:true,profileAction:'reuse',existing:true}})){
          return invoke('/install',{confirm:true,replace:true,allowUpdates:true})
        }
        if(headless)return needsSetup('install')
        return tell()
      default:
        if(interactive.has(v.state))tell()
    }
  }
  function guidedSignal(v){
    if(!assistant)return
    clearTimeout(noticeTimer);clearTimeout(trustTimer)
    const waiting=['authorization','trust-pending'].includes(v.state)
    if(waiting){
      // 给系统很快结束的旧请求留出返回时间。未进入等待或已经成功时，不再叫人点旧弹窗。
      noticeTimer=setTimeout(()=>{if(state===v&&!stop.aborted)assistant.publish(v)},550)
      noticeTimer.unref?.()
    }else if(!interactive.has(v.state))assistant.publish(v)
    if(waiting&&v.canReconnect){
      trustTimer=setTimeout(()=>{
        if(state===v&&!stop.aborted)assistant.publish({...v,stalled:true})
      },12000)
      trustTimer.unref?.()
    }
    enqueue()
  }
  async function control(action,params){
    if(!assistant||stop.aborted||!state)return false
    const request=assistant.snapshot()
    if(request.next==='stop'||params.cursor!==request.cursor&&!(action==='cancel'&&params.cursor>0&&params.cursor<request.cursor))return false
    if(action==='cancel'){
      if(pendingInstall||['installing','install-verify','installed','uncertain'].includes(state.state))return false
      publish('closed');controller.abort();return true
    }
    if(action==='request_trust'&&request.next==='wait'&&request.mayReconnect===true&&state.canReconnect&&busy&&
        ['trust-pending','authorization'].includes(state.state)){
      if(!reconnect(stop))return false
      trustRetried=true
      publish('reconnecting')
      return true
    }
    if(busy)return false
    if(action==='retry_download'&&state.state==='download-retry'&&request.next==='retry_download'&&pendingDownload){
      const {item,previous}=pendingDownload
      let route
      try{
        route=parseVia(params.via??state.suggestedVia)
        if(route==='auto')return false
        if(route!=='official'){
          const url=alternateUrl(item,route).href
          if(downloadAttempts.some(s=>alternateUrl(item,s==='auto'?'gh-proxy':s).href===url))return false
        }
      }catch{return false}
      pendingDownload=null
      publish('download-switch')
      asyncStep(()=>chooseAsset(item,previous,route))
      return true
    }
    if(action==='select_asset'&&state.state==='assets'&&request.next==='choose_asset'&&
       Number.isSafeInteger(params.index)&&options[params.index]){
      await invoke('/asset',{index:params.index});return true
    }
    if(action==='verify'&&state.state==='uncertain'&&request.next==='verify'&&!verifiedOnce){
      verifiedOnce=true
      await invoke('/verify',{confirm:true});return true
    }
    // 明确结束的请求不会由 wait / reconnect 复活。只有用户要求再次发起，才沿用本次目标。
    const requested=action==='request_trust'&&request.next==='ask_trust_again'&&state.promptEnded&&state.error==='HDC_AUTH_FAILED'
    const retry=(requested||action==='reconnect'&&request.next==='reconnect'&&state.canRetryPort)&&!trustRetried&&!pendingInstall
    if(retry||action==='refresh_port'&&request.next==='refresh_port'&&validPort(params.port)&&params.port!==webPort){
      if(retry){trustRetried=true;params={...params,port}}
      if(params.port===port&&['ECONNREFUSED','connection-silent'].includes(state.error))return false
      if(port!==params.port)await closeConnection(stop)
      if(stop.aborted||busy||assistant.snapshot().cursor!==params.cursor)return false
      port=params.port
      if(grant&&state.state==='exported'&&state.error){
        // 已有签名副本时只恢复连接与已获授权的一次安装，不重新签发。
        if(approvedInstall)await invoke('/install',{confirm:true,replace:approvedInstall.replace,allowUpdates:approvedInstall.allowUpdates})
        else publish('exported',{rows:[grant.row],resumed:true})
      }else{
        quickDevice='';quickBefore=null
        if(state.state==='agent-port'&&selection&&bound){
          publish('teams',{teams:[{index:selection.idx,label:selection.label,personal:false}]})
        }else if(state.state==='teams'&&state.error){
          const teams=state.teams
          publish('teams',{teams})
        }else if(recheckCurrent)publish('current',{recordedVersion:priorRecord?.version})
        else publish('selected')
      }
      return true
    }
    return false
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
    if(![local+':'+webPort,localAlias].includes(req.headers.host))return json(403)
    const here='http://'+req.headers.host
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
    function renderPage(code=''){
      const n=nonce()
      const embedded=!!embedding&&!assistant&&!code
      if(embedded)res.removeHeader('X-Frame-Options')
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-"+n+"'; connect-src 'self' http://localhost:"+webPort+"; frame-ancestors "+(embedded?embedding:"'none'")+"; base-uri 'none'; form-action 'none'"})
      return res.end(page(n,code,embedded?embedding:''))
    }
    if(req.method==='GET'&&req.url==='/')return renderPage()
    function returnToHost(accepted){
      const n=nonce()
      const scripts=accepted?"script-src 'nonce-"+n+"'; ":''
      res.writeHead(accepted?200:410,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; "+scripts+"frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
      return res.end(providerReturn(n,accepted))
    }
    if(isCallback&&req.method==='POST'){
      if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){
        emit({state:'callback-type',step:1});return json(415)
      }
      if(state.state==='failed'&&state.error==='login-timeout'&&[portal,'https://devecostudio.huawei.com'].includes(req.headers.origin)){
        req.resume()
        return returnToHost(false)
      }
      try{if(!callback(await payload(req),req.headers.origin||''))return json(403)}
      catch{emit({state:'callback-rejected',step:1});return json(400)}
      // 华为表单直接落在 localhost。把下一屏随本次响应返回，避免再次请求
      // 127.0.0.1 时被切到后台的 DSHM 冻结。一次性凭据不含账号、令牌或设备标识。
      if(fromFrame&&embedding&&!assistant){
        fromFrame=false
        emit({state:'callback-embedded',step})
        return returnToHost(true)
      }
      handoff={token:nonce()+nonce(),host:here,expiry:Date.now()+180000}
      emit({state:'callback-page',step:1})
      return renderPage(handoff.token)
    }
    if(req.method!=='POST'||req.headers.origin!==here)return json(403)
    const tab=req.headers['x-amcl-page']
    if(typeof tab!=='string'||!(/^[0-9a-f]{64}$/).test(tab))return json(403)
    if(!assistant&&occupied()&&!['/status','/close','/dashboard'].includes(req.url))return json(409,{busy:true})
    if(req.url==='/import-hap'&&!assistant&&base){
      const recoverFile=state.state==='failed'&&state.retry&&!pendingInstall&&['link-network','link-limit','link-release'].includes(state.error)
      if(req.headers['content-type']!=='application/octet-stream'||tab!==owner||busy||(state.state!=='start'&&!recoverFile)||
        req.headers['x-haplink-revision']!==String(revision))return json(409)
      if(recoverFile)reset()
      busy=true;publish('importing')
      try{
        const selected=await ingest(base,home,req,Number(req.headers['content-length']),stop)
        stop.throwIfAborted()
        await selectReady(selected)
        return json(200,state)
      }catch(e){
        const error=safeError(e)
        publish('failed',{error,message:message(error),failedAt:'importing'})
        return json(400,state)
      }finally{busy=false}
    }
    if(req.headers['content-type']!=='application/json')return json(403)
    const body=JSON.parse(await payload(req,['/export','/quick-submit'].includes(req.url)?4200000:16384))
    stop.throwIfAborted()
    if(req.url==='/resume'){
      if(!handoff||handoff.host!==here||handoff.expiry<=Date.now()||body?.ticket!==handoff.token||
        !['loginCheck','teams','failed'].includes(state.state))return json(403)
      handoff=null
      owner=tab
      emit({state:'callback-resumed',step});enqueue()
      return json(200,state)
    }
    if(!owner&&(['/list','/login','/link','/updates','/close','/port','/transfer-check','/agent-check','/dashboard','/local-file'].includes(req.url)||(req.url==='/status'&&state.state!=='start')))owner=tab
    if(tab!==owner&&!(req.url==='/status'&&!owner))return json(403)
    if(req.url==='/status')return json(200,{...state,connected:connected()})
    if(req.url==='/artwork'&&base){
      if(typeof body?.key!=='string'||!/^[a-f0-9]{32}$/.test(body.key))return json(400)
      const item=targets.find(t=>t.artKey===body.key)||(!assistant&&shelf.find(t=>t.artKey===body.key))
      if(!item)return json(404)
      if(artRequests>=4)return json(429)
      artRequests++
      try{
        const layers=await artwork(base,item)
        if(stop.aborted||tab!==owner||!targets.includes(item)&&!shelf.includes(item))return json(409)
        return json(200,{layers})
      }catch{return json(404)}
      finally{artRequests--}
    }
    if(req.url==='/dashboard'&&!assistant&&base&&state.state==='start'&&!busy){
      const rev=revision
      const [files,apps,access,armed,storageTest]=await Promise.all([
        library(base,home,stop),history(home),permissions(home),pendingLaunch(home),loginTest?.probe()])
      if(stop.aborted||busy||tab!==owner||rev!==revision)return json(409)
      shelf=files
      return json(200,{rev,files:files.map(displayCard),
        apps:apps.map(row=>trackedCard(row,files)),
        access,active:!!activeTeam,armed,prepared,loginInfo,storageTest})
    }
    if(req.url==='/close'){
      if(pendingInstall&&state.state!=='uncertain')return json(409,state)
      publish('closed')
      res.once('finish',()=>controller.abort())
      return json(200,state)
    }
    if(assistant){
      // 助手任务绑定已核对的源。浏览器只能在当前阶段完成人工选择或确认。
      if(req.url==='/request-trust'){
        if(!state.promptEnded||body.confirm!==true||body.revision!==revision||busy||actorBusy)return json(409,state)
        const ok=await control('request_trust',{cursor:assistant.snapshot().cursor})
        return json(ok?200:409,state)
      }
      if(!['/login','/quick','/quick-submit','/install','/reconnect','/verify','/asset','/registered','/ready-device'].includes(req.url))return json(409,state)
      if(['/registered','/ready-device'].includes(req.url)&&(assistant.intent!=='sign'||signNeedsPhone))return json(409,state)
      if(req.url==='/login'&&!['agent-login','waiting'].includes(state.state))return json(409,state)
      if(req.url==='/install'&&assistant.intent!=='install')return json(409,state)
      // 附加许可只能由已认领的本机确认页选择。仅签名任务不能在此授予安装权限。
      if(req.url==='/quick-submit'&&(body.install!==(assistant.intent==='install')||
         body.assistantAccess==='install'&&assistant.intent!=='install'))return json(409,state)
    }
    if(!busy&&!assistant&&['/login','/account'].includes(req.url))fromFrame=!!embedding&&body.embedded===true
    return route(req.url,body,json)
  }
  async function route(path,body,json,driven=false){
    if(path==='/reconnect'&&busy&&body.confirm===true&&body.revision===revision&&
        state.canReconnect&&['authorization','trust-pending'].includes(state.state)){
      if(!reconnect(stop))return json(409,state)
      if(assistant)trustRetried=true
      publish('reconnecting')
      return json(200,state)
    }
    if(busy)return json(409,state)
    handoff=null
    const idle=['start','login-unavailable','login-required','files','selected','checked','exported','failed','complete','installed','updates','assets','preflight','quick-review','transfer-checked','assistant-checked','current','uncertain','teams','registered'].includes(state.state)
    if(path==='/port'&&idle&&body.revision===revision&&
       Number.isSafeInteger(body.port)&&body.port>=1024&&body.port<=65535&&body.port!==webPort){
      const share=body.shareConnection===true
      if(share&&body.confirm!==true)return json(400)
      if(port!==body.port||shareConnection&&!share)void closeConnection(stop)
      shareConnection=share
      port=body.port
      state={...state,...preview(),rev:++revision}
      return json(200,state)
    }
    if(path==='/storage-test'&&loginTest&&!assistant&&!driven&&state.state==='start'&&body.revision===revision&&
       body.confirm===true&&typeof body.enabled==='boolean'&&Object.keys(body).every(k=>['revision','confirm','enabled'].includes(k))){
      publish('saving')
      asyncStep(async()=>{
        const storageTest=await loginTest.set(body.enabled).catch(()=> 'unavailable')
        stop.throwIfAborted()
        publish('start',{storageTest})
      })
      return json(200,state)
    }
    if(path==='/prepare-next'&&!assistant&&!driven&&state.state==='start'&&body.revision===revision&&body.confirm===true&&
       typeof body.enabled==='boolean'&&Object.keys(body).every(k=>['revision','confirm','enabled'].includes(k))){
      publish('saving')
      asyncStep(async()=>{
        await setNextLaunch(home,body.enabled)
        publish('start',{changedLaunch:body.enabled?'armed':'disabled'})
      })
      return json(200,state)
    }
    if(['/trial-copy','/check-copy'].includes(path)&&!assistant&&state.state==='start'&&body.revision===revision&&
       typeof body.id==='string'&&/^[a-f0-9]{32}$/.test(body.id)){
      const trial=path==='/trial-copy'
      publish(trial?'preparing':'resume-check')
      asyncStep(async()=>{
        const trialWorker=trial?async(target,signal,progress)=>{
          manualGoal='offline';targets=[target]
          return worker(ctx,base,targets,null,signal,(phase,data)=>{progress(phase,data);publish(phase,data)})
        }:null
        const copy=await checkHeadlessCopy({base,home,id:body.id,signal:stop,start:startService,trialWorker})
        publish('assistant-checked',{copy})
      })
      return json(200,state)
    }
    if(path==='/agent-check'&&state.state==='start'&&typeof selfCheck==='function'&&body.revision===revision){
      publish('checking-assistant')
      asyncStep(async()=>publish('assistant-checked',await selfCheck(stop)))
      return json(200,state)
    }
    if(path==='/local-use'&&!assistant&&['selected','preflight','current'].includes(state.state)&&
       body.revision===revision&&body.confirm===true&&targets.length===1&&localScope&&['sign','install'].includes(body.intent)){
      if(body.intent==='install'&&!port)return json(400)
      manualGoal=body.intent
      step=3
      publish('access-check')
      asyncStep(async()=>{
        const target=targets[0]
        if(manualGoal==='install'){
          publish('foreground')
          await connect(port,stop,async name=>publish(name),target.bundle,null,async call=>{
            const {sdk,before}=await deviceInfo(call,target)
            lastSdk=sdk;quickBefore=before
            quickDevice=await checkedUdid(call,stop)
          })
          if(quickBefore&&quickBefore.code===target.code&&quickBefore.version===target.version){
            step=2;publish('preflight',{status:{sdk:lastSdk,present:true,version:quickBefore.version,code:quickBefore.code}});return
          }
        }
        const rule=await accessFor(home,target,manualGoal,quickBefore,quickDevice,true)
        if(!rule)throw Error('access-required')
        await runAuthorized(manualGoal,rule)
      })
      return json(200,state)
    }
    if(path==='/local-file'&&!assistant&&state.state==='start'&&body.revision===revision&&typeof body.id==='string'&&/^[a-f0-9]{32}$/.test(body.id)){
      offer('local:'+body.id)
      return json(200,state)
    }
    if(path==='/set-scope'&&!assistant&&state.state==='start'&&body.confirm===true&&body.revision===revision){
      publish('saving')
      asyncStep(async()=>{
        const approved=await setScope(home,body.id,body.scope,body.updates,body.resign===true)
        publish('start',{scopeChange:approved.scope})
      })
      return json(200,state)
    }
    if(path==='/forget-access'&&!assistant&&state.state==='start'&&body.confirm===true&&body.revision===revision){
      publish('saving')
      asyncStep(async()=>{await forgetAccess(home,body.id);publish('start',{removedAccess:true})})
      return json(200,state)
    }
    if(path==='/transfer-check'&&state.state==='start'&&body.revision===revision&&body.confirm===true){
      publish('testing-transfer')
      asyncStep(async()=>publish('transfer-checked',await transferCheck(ctx,base,stop,publish)))
      return json(200,state)
    }
    if(path==='/retry-package'&&state.state==='failed'&&state.retryPackage&&body.revision===revision&&targets.length===1){
      const target=targets[0]
      reset();targets=[target];step=2
      publish('scanning')
      asyncStep(async()=>{
        await recheck()
        resumable=await copies(base,target)
        plan.clear();plan=makePlan({cloud,home,signal:stop,progress:publish,target})
        publish('selected')
      })
      return json(200,state)
    }
    if(path==='/retry-link'&&state.state==='failed'&&state.retry&&body.revision===revision&&lastRequest){
      offer(lastRequest,lastPrior)
      return json(200,state)
    }
    if(path==='/verify'&&state.state==='uncertain'&&pendingInstall&&port&&body.revision===revision&&body.confirm===true){
      publish('foreground')
      asyncStep(async()=>{
        try{
          const result=await reconcile({home,port,signal:stop,report:publish,target:targets[0],pending:pendingInstall,connect})
          pendingInstall=null
          publish('installed',{result})
        }catch(e){
          const error=safeError(e)
          publish('uncertain',{error,message:message(error),checkedOnce:verifiedOnce})
        }finally{await closeConnection(stop)}
      })
      return json(200,state)
    }
    if(path==='/signout'&&!assistant&&state.state==='start'&&body.revision===revision){
      if((loginInfo.saved||loginInfo.unavailable)&&body.confirm!==true)return json(400)
      busy=true
      try{
        if(loginStore)await loginStore.forget()
        stop.throwIfAborted()
        loginInfo={saved:false};saveLoginFailed=false
        release();reset()
      }catch{
        stop.throwIfAborted()
        release();reset();publish('start',{accountError:'未能清除本机登录记录。请保留此页面再试。'})
      }finally{busy=false}
      return json(200,state)
    }
    if(path==='/remember-login'&&!assistant&&!driven&&state.state==='start'&&activeTeam&&
       !loginInfo.saved&&body.confirm===true&&body.revision===revision){
      busy=true
      try{await saveLogin();publish('start')}finally{busy=false}
      return json(200,state)
    }
    if(path==='/check-login'&&!assistant&&state.state==='login-unavailable'&&body.revision===revision){
      const accountOnly=!!state.accountOnly
      if(!restoreLogin(accountOnly))return json(409,state)
      return json(200,state)
    }
    if(path==='/home'&&idle){reset();return json(200,state)}
    if(path==='/link'&&base&&idle&&typeof body.url==='string'&&body.revision===revision){
      offer(body.url)
      return json(200,state)
    }
    if(path==='/asset'&&state.state==='assets'&&body.revision===revision&&Number.isSafeInteger(body.index)&&options[body.index]){
      const item=options[body.index]
      publish('downloading')
      asyncStep(()=>chooseAsset(item,expectedUpdate))
      return json(200,state)
    }
    if(path==='/updates'&&idle){
      reset()
      publish('resolving')
      asyncStep(async()=>publish('updates',{items:await updates(home,stop)}))
      return json(200,state)
    }
    if(path==='/require-review'&&['updates','start'].includes(state.state)&&body.revision===revision&&Number.isSafeInteger(body.index)){
      const dashboard=state.state==='start'
      const items=dashboard?(await history(home)).map(({bundle,version,repo,allowUpdates})=>({bundle,version,repo,allowUpdates})):state.items,item=items[body.index]
      if(busy||revision!==body.revision||dashboard&&body.bundle!==item?.bundle)return json(409,state)
      if(!item?.allowUpdates)return json(400)
      publish('saving')
      asyncStep(async()=>{
        await requireReview(home,item)
        if(dashboard)publish('start')
        else publish('updates',{items:items.map(x=>x===item?{...x,allowUpdates:false}:x)})
      })
      return json(200,state)
    }
    if(path==='/upgrade'&&state.state==='updates'&&body.revision===revision&&Number.isSafeInteger(body.index)){
      const item=state.items[body.index]
      if(!item||item.status!=='candidate')return json(400)
      const prior=(await history(home)).find(v=>v.bundle===item.bundle&&v.repo===item.repo)
      if(!prior||busy||state.state!=='updates'||body.revision!==revision)return json(409,state)
      offer(prior.repo,prior)
      return json(200,state)
    }
    if(path==='/reopen'&&['selected','preflight','current'].includes(state.state)&&body.revision===revision&&targets.length===1&&(port||!assistant||assistant.intent==='sign')&&
       Number.isSafeInteger(body.index)&&resumable[body.index]){
      const name=resumable[body.index]
      step=3;publish('resume-check')
      asyncStep(async()=>{
        await recheck()
        if(assistant){
          // 同版旧副本有可能已过期。逐项验签，全部不适用时再走新签名流程。
          for(const candidate of resumable.slice(0,4)){
            stop.throwIfAborted()
            try{
              const found=await loadCopy(base,targets[0],candidate,stop)
              await validateProfile(found.profile,found.leaf,quickDevice||null,targets[0])
              checkUpgrade(quickBefore,targets[0],found.appIdHash,priorRecord)
              grant=found;break
            }catch(e){
              stop.throwIfAborted()
              if(!/^(resume-(format|content)|profile-(package|device|cert|time|acl)|install-signer|cms|expired-cert|hap-path)$/.test(e.message))throw e
            }
          }
          if(!grant){if(preferredCopy)throw Error('resume-format');step=2;publish(quickDevice?'preflight':'selected');return}
        }else grant=await loadCopy(base,targets[0],name,stop)
        publish('exported',{rows:[grant.row],resumed:true,replace:!!quickBefore})
      })
      return json(200,state)
    }
    if(path==='/preflight'&&['selected','current'].includes(state.state)&&port&&targets.length===1&&body.confirm===true&&body.revision===revision){
      const checkingCurrent=state.state==='current'||state.promptEnded&&recheckCurrent
      recheckCurrent=!!checkingCurrent
      publish('foreground')
      asyncStep(async()=>{
        await recheck()
        const target=targets[0]
        const {sdk,before}=await connect(port,stop,async phase=>publish(phase),target.bundle,null,async call=>{
          const info=await deviceInfo(call,target)
          if(assistant&&(assistant.resign||assistant.intent==='sign'||info.before?.code!==target.code||info.before?.version!==target.version))
            quickDevice=await checkedUdid(call,stop)
          return info
        })
        if(assistant)quickBefore=before
        if(checkingCurrent&&assistant){
          if(assistant.intent==='sign'||before?.code!==target.code||before?.version!==target.version)
            resumable=await copies(base,target)
        }else if(checkingCurrent){
          const known=(await history(home)).find(x=>x.bundle===target.bundle)
          if(known&&before&&known.appIdHash===before.appIdHash&&before.code===target.code&&before.version===target.version){
            // 仍在本应用详情页，保留刚确认的本机连接；离开页面时按原规则释放。
            publish('current',{deviceVerified:true,recordedVersion:known.version})
            return
          }
          resumable=await copies(base,target)
        }
        publish('preflight',{status:{sdk,present:!!before,version:before?.version,code:before?.code}})
      })
      return json(200,state)
    }
    if(path==='/install'&&['complete','exported'].includes(state.state)&&grant&&port&&body.revision===revision&&body.confirm===true){
      allowUpdates=body.allowUpdates===true
      publish('install-preflight')
      asyncStep(()=>install(body.replace===true))
      return json(200,state)
    }
    if(path==='/list'&&base&&idle){
      reset()
      publish('scanning')
      asyncStep(async()=>{
        const names=await listInputs(base)
        shelf=await library(base,home,stop)
        const byName=new Map(shelf.map(item=>[item.name,item]))
        catalog=names.filter(name=>!byName.get(name)?.signed)
        publish('files',{files:catalog,fileCards:catalog.map(name=>byName.has(name)?displayCard(byName.get(name)):null)})
      })
      return json(200,state)
    }
    if(path==='/select'&&state.state==='files'&&body.revision===revision){
      const picks=body.indices
      if(!Array.isArray(picks)||picks.length<1||picks.length>4||new Set(picks).size!==picks.length||
        picks.some(i=>!Number.isSafeInteger(i)||!catalog[i]))return json(400)
      publish('scanning')
      asyncStep(async()=>{
        const inspected=[]
        for(const i of picks)inspected.push(await fullInput(base,home,catalog[i]))
        if(new Set(inspected.map(o=>o.bundle)).size!==inspected.length)throw Error('hap-repeat')
        if(inspected.length===1){await selectReady(inspected[0]);return}
        targets=inspected
        resumable=[]
        plan.clear()
        plan=makePlan({cloud,home,signal:stop,progress:publish,target:boundTarget()})
        step=2;publish('selected')
      })
      return json(200,state)
    }
    if((path==='/offline'||path==='/export')&&!assistant&&['selected','current','preflight'].includes(state.state)&&body.revision===revision&&body.confirm===true){
      const exporting=path==='/export'
      if(!targets.length||exporting&&targets.length!==1)return json(400)
      manualGoal=exporting?'sign':'offline'
      step=3;publish('preparing')
      asyncStep(async()=>{
        await recheck()
        const credentials=exporting?await imported(body.material,targets[0]):null
        body.material=null
        const rows=exporting?await sign(credentials):await worker(ctx,base,targets,null,stop,publish)
        stop.throwIfAborted()
        if(exporting&&!assistant&&!driven&&(body.saveManual===true||['sign','install'].includes(body.assistantAccess))){
          const scope=['sign','install'].includes(body.assistantAccess)?body.assistantAccess:'manual'
          publish('saving')
          try{
            await rememberAccess({home,target:targets[0],grant,scope,material:credentials,updates:body.assistantUpdates===true})
            manualSaved=true;permissionSaved=scope!=='manual'
          }catch{rememberFailure=true}
        }
        publish(exporting?'exported':'checked',{rows})
      })
      return json(200,state)
    }
    if(path==='/cancel-login'&&!assistant&&state.state==='waiting'&&body.revision===revision){
      clearTimeout(loginTimer);challenge=null;fromFrame=false
      if(!targets.length)reset()
      else {step=2;publish('selected')}
      return json(200,state)
    }
    if(path==='/repeat-login'&&!assistant&&state.state==='failed'&&state.reauthorize&&body.revision===revision){
      fromFrame=!!embedding&&body.embedded===true
      return json(200,{login:login()})
    }
    if(path==='/account'&&!assistant&&state.state==='start'&&body.revision===revision){
      if(activeTeam){step=2;publish('teams',{teams:[activeTeam],accountOnly:true});return json(200,state)}
      bound=false
      if(restoreLogin(true))return json(200,state)
      return json(200,{login:login()})
    }
    if(path==='/login'&&!assistant&&state.state==='login-required'&&body.revision===revision){
      bound=!state.accountOnly
      return json(200,{login:login()})
    }
    if(path==='/login'&&['start','waiting','selected','preflight','agent-login','current'].includes(state.state)){
      if(targets.length>1||['selected','preflight','agent-login','current'].includes(state.state)&&body.revision!==revision)return json(409,state)
      if(state.state==='start'&&base&&body.preset!=='amcl')return json(400)
      if(!assistant&&state.state!=='waiting')manualGoal=['sign','install'].includes(body.manualGoal)?body.manualGoal:''
      bound=true
      if(activeTeam){step=2;publish('teams',{teams:[activeTeam]});return json(200,state)}
      if(!assistant&&state.state!=='waiting'&&restoreLogin())return json(200,state)
      return json(200,{login:login()})
    }
    if(path==='/restart'&&state.state==='failed'){reset();return json(200,state)}
    if(path==='/quick'&&state.state==='teams'&&body.revision===revision&&targets.length===1&&bound&&port){
      const chosen=state.teams.find(x=>x.index===body.index)
      if(!chosen||!Number.isSafeInteger(body.index))return json(400)
      const team=cloud.select(chosen.index)
      chosenRecord='';selection={idx:chosen.index,label:chosen.label}
      publish('foreground')
      asyncStep(async()=>{
        await recheck()
        const target=targets[0]
        if(!assistant||!quickDevice){
          await connect(port,stop,async phase=>publish(phase),target.bundle,null,async call=>{
            quickDevice=await checkedUdid(call,stop)
            quickBefore=(await deviceInfo(call,target)).before
          })
        }
        if(quickBefore&&quickBefore.code>target.code)throw Error('install-downgrade')
        publish('checking')
        const store=await activeStore(home,team.uid,team.team)
        const existing=await store.exists()
        const device=await cloud.device(quickDevice)
        const list=await cloud.certificates()
        const full=list.filter(row=>String(row.certType)==='1').length>=3
        compatible=!existing&&(quickBefore||full||assistant)?await compatibility(cloud,list,target,quickBefore,stop):null
        step=3
        reviewedProfile=''
        if(assistant&&device)chosenRecord=device
        const profileAction=await plannedProfile(home,team,store,compatible,device,target,digest=>{reviewedProfile=digest})
        review={team:chosen.label,existing,full,profileAction,deviceKnown:!!device,installedVersion:quickBefore?.version,
          compatible:compatible?.source||'',requiresBackup:!existing&&!compatible&&(!!quickBefore||full)}
        publish('quick-review',review)
      })
      return json(200,state)
    }
    if(path==='/ready-device'&&state.state==='registered'&&body.revision===revision&&selection&&bound&&targets.length===1){
      if(!Number.isSafeInteger(body.index)||!registered[body.index])return json(400)
      const chosen=selection,known=registered[body.index]
      const target=targets[0]
      registered=[];quickBefore=null;quickDevice=known.udid;chosenRecord=known.id
      publish('checking')
      asyncStep(async()=>{
        await recheck()
        const team=cloud.select(chosen.idx)
        if(!known.id||await cloud.device(quickDevice)!==known.id)throw Error('device-changed')
        const store=await activeStore(home,team.uid,team.team)
        const existing=await store.exists()
        const list=await cloud.certificates()
        const prior=(await history(home)).find(r=>r.bundle===target.bundle)
        compatible=existing?null:await compatibility(cloud,list,target,prior,stop)
        if(assistant&&assistant.intent==='sign'&&!existing&&!compatible&&list.filter(r=>String(r.certType)==='1').length<3){
          // 已登记但没有可用身份时，只有本机检查通过并得到用户确认后才能创建新证书。
          signNeedsPhone=true;quickDevice='';chosenRecord=''
          if(port)publish('teams',{teams:[{index:chosen.idx,label:chosen.label,personal:false}]})
          else publish('agent-port')
          return
        }
        step=3
        const profileAction=await plannedProfile(home,team,store,compatible,known.id,target)
        review={team:chosen.label,existing,profileAction,full:list.filter(r=>String(r.certType)==='1').length>=3,
          deviceKnown:true,registeredOnly:true,deviceLabel:known.label||'已登记设备',deviceTag:sha(quickDevice).slice(0,16),compatible:compatible?.source||'',
          requiresBackup:!existing&&!compatible}
        publish('quick-review',review)
      })
      return json(200,state)
    }
    if(path==='/quick-submit'&&state.state==='quick-review'&&body.revision===revision&&body.confirm===true&&
       selection&&quickDevice&&targets.length===1&&bound){
      if((body.install===true&&!port)||(review.registeredOnly&&body.allowNew===true))return json(400)
      if(quickBefore&&body.replace!==true||body.remember!==true)return json(400)
      if(!body.backup&&!review.existing){
        if(compatible){if(!body.useCompatible||body.allowNew===true)return json(400)}
        else if(review.requiresBackup||body.allowNew!==true)return json(400)
      }
      const chosen=selection
      const target=targets[0]
      allowUpdates=!!assistant&&body.allowUpdates===true&&body.install===true
      const scope=driven?'':['sign','install'].includes(body.assistantAccess)?body.assistantAccess:body.saveManual===true?'manual':''
      const allowProfile=!driven&&(!!body.backup||review.profileAction==='create')
      publish('checking')
      asyncStep(async()=>{
        await recheck()
        try{
          await verifyRuntime()
        }catch(e){
          body.backup=null
          const key=safeError(e)
          if(!driven&&['workspace-permission','hap-runtime','worker-space','guest-capacity'].includes(key)){
            publish('quick-review',{...review,error:key,message:runtimeNotice(e),runtimeBlocked:true})
            return
          }
          throw e
        }
        const prior=(await history(home)).find(r=>r.bundle===target.bundle)
        if(driven&&!allowedUpdate({intent:assistant.intent,target,prior,before:quickBefore,review,signer:compatible?.expected,profile:reviewedProfile}))throw Error('install-confirm')
        let pair=null
        try{
          if(body.backup)pair=await pairKey(cloud,body.backup)
          else if(compatible&&!review.existing){
            publish('compat-check')
            pair=await existingIdentity({cloud,selected:compatible,target,base,signal:stop,report:publish,consent:body.useCompatible===true})
          }
        }
        catch(e){
          if(!['import-key','key-mismatch','import'].includes(e.message))throw e
          publish('quick-review',{...review,message:message(e.message)})
          return
        }finally{body.backup=null}
        const guard=async leaf=>checkUpgrade(quickBefore,target,signerFor(target.bundle,leaf),prior)
        if(pair)await guard(checkCert(Buffer.from(pair.certificate,'base64'),pair))
        plan.clear()
        plan=makePlan({cloud,home,signal:stop,progress:publish,target,guard,expectedDevice:chosenRecord,allowProfile,
          openStore:(dir,uid,team)=>pair?.sharedDebug?compatibleStore(dir,uid,team,pair):activeStore(dir,uid,team,pair)})
        // 快速确认页已经选好签名身份。提交时仍重新核对证书、设备和 Profile，不重复列出其他证书。
        await plan.inspect(chosen.idx,async()=>quickDevice,'',{selectedIdentity:true})
        const issue=!review.registeredOnly&&body.allowNew===true&&!quickBefore&&!review.full&&!pair&&!review.existing
        const confirmIdentity=async credentials=>{
          if(driven&&sha(Buffer.from(credentials.profile,'base64'))!==reviewedProfile)throw Error('profile-changed')
          return sign(credentials)
        }
        const result=await plan.submit(null,true,false,-1,confirmIdentity,issue)
        if(!result.rows?.length||!grant)throw Error('hap-result')
        if(scope){
          try{
            const signedAs=cloud.select(chosen.idx)
            await rememberAccess({home,target,identity:signedAs,match:pair?.sharedDebug?compatible:null,grant,scope,
              updates:body.assistantUpdates===true,device:quickDevice})
            manualSaved=true;permissionSaved=scope!=='manual'
          }catch{rememberFailure=true}
        }
        if(!driven&&body.saveLogin===true&&!loginInfo.saved)await saveLogin()
        const replace=(!!quickBefore||!!review.registeredOnly)&&body.replace===true
        activeTeam=body.keepSession===true?{index:chosen.idx,label:chosen.label,personal:false}:null
        release(!!activeTeam);quickDevice=''
        if(body.install===true)await install(replace)
        else {if(assistant&&!shareConnection)await closeConnection(stop);publish('complete',result)}
      })
      return json(200,state)
    }
    if(path==='/use-team'&&!assistant&&state.state==='teams'&&!targets.length&&!bound&&body.revision===revision){
      const chosen=state.teams.find(x=>x.index===body.index)
      if(!chosen)return json(400)
      cloud.select(chosen.index)
      activeTeam=chosen
      if(body.saveLogin===true&&!loginInfo.saved){
        busy=true
        try{await saveLogin()}finally{busy=false}
      }
      reset();return json(200,state)
    }
    if(path==='/registered'&&state.state==='teams'){
      const idx=body.index
      const chosen=state.teams.find(t=>t.index===idx)
      if(!Number.isSafeInteger(idx)||!chosen)return json(400)
      cloud.select(idx)
      selection={idx,label:chosen.label}
      publish('checking')
      asyncStep(async()=>{
        registered=await cloud.registered()
        stop.throwIfAborted()
        if(!registered.length&&assistant){
          signNeedsPhone=true
          if(port)publish('teams',{teams:[chosen]})
          else publish('agent-port')
          return
        }
        if(!registered.length)throw Error('device-list')
        publish('registered',{devices:registered.map((item,index)=>({
          index,label:item.label||'已登记设备',tag:sha(item.udid).slice(0,16)
        }))})
      })
      return json(200,state)
    }
    if(path==='/choose'&&state.state==='registered'&&selection){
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
    if(path==='/inventory' && state.state==='teams'){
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
    if(path==='/inspect'&&state.state==='teams'){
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
    if(path==='/submit'&&state.state==='review'&&body.confirm===true&&body.revision===revision){
      if(typeof body.password!=='string'||body.password.length<12||body.password.length>256||!body.password.trim())return json(400)
      if(body.sign===true&&(targets.length!==1||review.only||(body.selected??-1)!==-1))return json(400)
      publish('unlock')
      asyncStep(async()=>{
        try{
          if(!bound)throw Error('confirm')
          await recheck()
          const exportWith=body.sign===true?sign:null
          if(exportWith)await verifyRuntime()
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
    const srv=http.createServer({maxHeaderSize:8192,requestTimeout:180000,headersTimeout:10000},
      (req,res)=>{dispatch(req,res).catch(()=>{if(!res.headersSent)res.writeHead(400);res.end()})})
    srv.maxConnections=10
    return srv
  }
  let startingPage
  async function listen(){
    if(headless)throw Error('access-required')
    stop.throwIfAborted()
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
      if(e.code==='EADDRINUSE'){server.close();webPort=undefined;throw e}
      emit({state:'ipv4-only',step:1})
    }
    if(stop.aborted){
      for(const item of [server,server6])if(item?.listening)item.close()
      throw Error('cancelled')
    }
    return webPort
  }
  function ensurePage(){
    if(headless||stop.aborted)return Promise.reject(Error('access-required'))
    if(!startingPage)startingPage=listen().catch(e=>{startingPage=null;throw e})
    return startingPage
  }
  if(!assistant)await ensurePage()
  if(stop.aborted){done();throw Error('cancelled')}
  stop.addEventListener('abort',done,{once:true})
  sessionTimer=setTimeout(()=>controller.abort(),leaseMs)
  sessionTimer.unref?.()
  reset()
  if(pendingLink)offer(pendingLink)
  return {get webPort(){return webPort},ensurePage,close:()=>controller.abort(),get state(){return state?.state},
    get pageClaimed(){return !!owner},
    get idlePanel(){return !assistant&&!activeTeam&&!busy&&!pendingInstall&&state?.state==='start'},
    get parentOrigin(){return embedding},
    embed(parent){
      if(assistant||stop.aborted||!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(parent)||Number(new URL(parent).port)===webPort)return false
      if(embedding&&embedding!==parent)return false
      embedding=parent
      return true
    },
    get available(){return !busy&&!pendingInstall&&['start','updates','files','installed','complete','checked','failed','assistant-checked','transfer-checked'].includes(state?.state)},
    get canRetire(){return !busy&&!actorBusy&&!pendingInstall&&assistant?.snapshot().next==='stop'},
    startNext(next,link,suppliedPort){
      if(headless||next.mode==='headless'||stop.aborted||busy||actorBusy||!assistant||assistant.snapshot().next!=='stop'||!activeTeam||
        !owner||Date.now()>expiresAt-60000||pendingInstall||!['installed','complete','agent-current','agent-signed'].includes(state.state))return false
      if(suppliedPort&&suppliedPort!==port){void closeConnection(stop);port=suppliedPort}
      assistant=next
      offer(link)
      return true
    },
    async follow(action,params){
      if(actorBusy)return false
      actorBusy=true
      try{return await control(action,params)}finally{actorBusy=false}
    },
    continueLink(url,suppliedPort){
      if(assistant||stop.aborted||busy||!activeTeam||!owner||suppliedPort&&suppliedPort!==port||
        !['start','installed','exported','complete','checked','current','updates'].includes(state?.state))return false
      offer(url)
      return true
    }
  }
}
