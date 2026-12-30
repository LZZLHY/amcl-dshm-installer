import {randomUUID} from 'node:crypto'

// 页面可以显示团队与授权信息，模型只收这里显式列出的应用字段和操作提示。
const progressNames={
  'restoring-login':'正在核验已记住的登录，暂时无需操作','runtime-check':'检查本机签名环境',start:'正在建立本机任务',resolving:'正在查找发行版','download-switch':'正在切换同一附件的下载地址',downloading:'正在下载安装包',
  scanning:'正在核对安装包',selected:'已核对安装包',foreground:'正在连接本机',socket:'正在连接无线调试',
  'connection-preparing':'正在准备本次调试连接','connection-reused':'正在复用本次连接',
  'trust-verifying':'已收到设备响应，正在等系统确认，无需再次操作',reconnecting:'正在重新连接本机',authorized:'系统已确认信任',preflight:'已核实本机安装条件',
  'resume-check':'正在复核已有签名副本',loginCheck:'已收到华为授权，正在核对开发者身份',
  checking:'正在匹配现有签名身份和应用授权',preparing:'正在准备签名环境',staging:'正在核对签名工具',
  'engine-download':'正在下载并校验签名工具',signing:'正在本机签名和验签',exporting:'正在保存签名副本',
  'export-verified':'副本摘要已通过检查','install-preflight':'正在检查安装条件',
  'install-copy':'正在校验待安装文件',installing:'安装已提交，正在等待系统结果','install-verify':'正在核实系统安装结果'
}
const clean=(s,n=128)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,n):''
const waitingFor={trust_again:'本次未获授权，正在等你决定是否重新请求',workspace:'正在等待本机签名环境恢复',trust:'正在等待系统信任回执',login:'正在等待华为授权返回',team:'正在等待团队选择',
  confirm:'正在等待本机确认',identity:'正在等待本机核对签名身份',copy:'正在等待安装确认',
  port:'正在等待本机调试连接',device:'正在等待设备选择',asset:'正在等待安装包选择',
  retry:'正在等待本机重新连接',disconnected:'正在等待恢复调试连接'}
const knownErrors=new Set(['HDC_TIMEOUT','HDC_AUTH_FAILED','ECONNREFUSED','HDC_DISCONNECTED','ECONNRESET',
  'EPIPE','ETIMEDOUT','connection-silent','connection-identity','device','install-inspect'])
export function summarize(v,intent){
  const t=v.targets?.[0],k=v.state
  const result={phase:k,next:'wait',note:progressNames[k]||'正在处理，请等待本机回执'}
  if(t)result.app={bundle:clean(t.bundle),...(t.title?{title:clean(t.title,96)}:{}),version:clean(t.version),code:t.code,repo:clean(t.source?.repo,160),
    tag:clean(t.source?.tag),bytes:t.bytes}
  const perf=v.performance||v.rows?.[0]
  if(['direct','compat'].includes(perf?.method)&&Number.isSafeInteger(perf.elapsed)&&perf.elapsed>0)
    result.signing={method:perf.method,elapsedMs:perf.elapsed}
  const connection=v.linkStatus
  if(Number.isSafeInteger(connection?.confirmed)&&connection.confirmed>=0)
    result.trust={confirmedMs:connection.confirmed,reused:!!connection.reused}
  if(v.progress&&Number.isSafeInteger(v.progress.completed)&&Number.isSafeInteger(v.progress.total)&&v.progress.total>0)
    result.percent=Math.min(100,Math.floor(v.progress.completed/v.progress.total*100))
  const finish=(outcome,note,extra={})=>Object.assign(result,{outcome,next:'stop',note,...extra})
  const alert=(kind,title,action,next='wait')=>{
    result.next=next;result.note=title;result.attention={kind,title,action}
    return result
  }
  if(v.error)result.error=clean(v.error,60)
  if(k==='installed'&&t&&v.result&&Number.isSafeInteger(t.code)&&v.result.code===t.code&&v.result.version===t.version)
    return finish('installed',v.result.mode==='update'?'已更新并核实版本和签名身份':'已安装并核实版本和签名身份',
      {verified:true,tracked:!!v.result.tracked,cleanup:!!v.result.cleanup,mode:v.result.mode})
  if(k==='installed')return {...result,next:'verify',note:'安装回执与本轮目标不符，只允许核实系统结果。'}
  if(k==='login-unavailable')return finish('unavailable',v.message||'登录暂时无法核验，已保留记录，请稍后重试')
  if(k==='agent-setup')return finish('needs_setup',v.message,{reason:v.reason,manualCommand:'/hapdesk',manualEntry:'DSHM → 设置 → haplink → 打开手动签装'})
  if(k==='agent-current')return finish('current',v.signatureChecked?'本机已有相同版本，签名身份已核实':'本机已有相同版本，未重复安装或核对原签名',
    {signatureChecked:!!v.signatureChecked,deviceVerified:true})
  if(k==='checked'&&intent==='test_sign'&&v.rows?.length===1&&!v.rows[0].output&&/^[a-f0-9]{64}$/.test(v.rows[0].sha256))
    return finish('tested','临时身份试签与验签通过，测试副本已清理，未安装',{temporary:true,stored:false})
  if(k==='agent-inspected')return finish('inspected','安装包摘要与清单核对完成，未发起签名或安装',
    {sha256:t.sha256,permissions:t.permissions,added:v.upgrade?.added||[],api:t.api})
  if(k==='agent-signed'||k==='complete'&&v.rows?.[0]?.output||k==='exported'&&intent==='sign'&&v.rows?.[0]?.output)
    return finish('signed','签名副本已核实并保存在本机 HAP-Lab 目录，未安装',{resumed:!!v.resumed})
  if(k==='closed')return finish('cancelled','本次任务已结束，已提交的操作不会自动撤销')
  if(k==='uncertain')return v.checkedOnce?finish('unverified','系统尚未确认本次安装结果，请不要重复提交。'):
    {...result,next:'verify',note:'只查询系统安装结果，禁止再次提交。'}
  if(k==='failed'||k==='agent-blocked')return finish('blocked',v.message||'当前步骤未完成，未继续安装')
  if(k==='download-retry'){
    const a=v.asset
    return {...result,next:'retry_download',note:'原下载线路不可用。请自行选择同一发行附件的等价线路，按 follow 继续，不需要用户操作。',
      remaining:v.remaining,reason:v.reason,suggestedVia:v.suggestedVia,
      asset:{repo:clean(a.repo,180),tag:clean(a.tag),name:clean(a.name,220),bytes:a.size,sha256:a.sha256}}
  }
  if(k==='assets'){
    result.assets=v.assets.map(({name,size,tag},index)=>({index,name:clean(name,160),bytes:size,tag:clean(tag)}))
    return alert('asset','请选一个安装包','本次发行包含多个可用 HAP。已指定文件名时直接匹配，否则只询问要使用的附件。','choose_asset')
  }
  if(k==='agent-port'||(knownErrors.has(v.error)&&['teams','selected','exported'].includes(k))){
    if(v.error==='HDC_AUTH_FAILED'&&v.promptEnded&&!v.trustRetried)
      return alert('trust_again','这次信任请求已经结束','若你没有拒绝，请关闭旧弹窗后回复「重新连接」。已保留本次任务，系统仍需你亲自确认新请求。','ask_trust_again')
    if(v.error==='HDC_AUTH_FAILED')return finish('denied','这次调试未获授权，已停止。不会自行重试。')
    if(v.canRetryPort)return alert('retry','本次连接没有完成','正在保留原任务。重连后如有新的系统弹窗，请核对 HapLink，再点本次「信任」。','reconnect')
    if(v.trustRetried)return finish('blocked','重连后仍没有收到系统回执。未重复提交安装，请核对无线调试端口后再试。')
    if(v.error==='HDC_TIMEOUT'||v.error==='HDC_DISCONNECTED'||v.error==='ECONNRESET'||v.error==='EPIPE')
      return alert('disconnected','调试连接没有完成','请将 DSHM 留在前台，准备确认新的本机信任请求。','refresh_port')
    return alert('port','请连接本机无线调试','请打开系统无线调试，在 DSHM「设备与连接」连接本机。端口由插件重新读取，无需发送账号信息。','refresh_port')
  }
  if(k==='authorization'||k==='trust-pending'){
    const waiting=alert('trust','请点系统弹窗里的「信任」','若出现新弹窗，请等「信任」按钮可用，确认设备名称是 HapLink 后点一次。已点过就等待回执，不选「始终信任」。')
    // 慢不等于失败。用户正在读弹窗时不能主动替换连接，旧游标也不能触发新请求。
    if(v.stalled&&v.canReconnect)waiting.mayReconnect=true
    return waiting
  }
  if(k==='agent-login'||k==='waiting')
    return alert('login','请在本机完成华为授权','在华为官方页面登录并点「允许」，随后会自动继续。无需回复口令或验证码。')
  if(k==='teams')return alert('team','请选择本次使用的开发者团队','请在本机页选择团队。其余信息由插件匹配，不用发送团队资料。')
  if(k==='registered')return alert('device','请选择已登记的目标设备','请在本机页选择你本人管理的设备。')
  if(k==='quick-review'){
    if(v.runtimeBlocked&&v.error==='guest-capacity')return finish('needs_setup',v.message,{reason:'memory'})
    if(v.runtimeBlocked)return alert('workspace','请先恢复签名环境',v.message+' 本次尚未提交申请，处理后回到原确认页重试。')
    if(v.requiresBackup)return alert('identity','需要原有签名身份','请在本机页选择原来的个人备份。请勿在聊天中发送私钥或口令。')
    if(v.profileAction==='pending')return finish('blocked','上次应用授权结果待核实，未重复申请。')
    const actions=[]
    if(!v.existing&&!v.compatible)actions.push('新建调试身份')
    if(!v.deviceKnown)actions.push('登记本机')
    if(v.profileAction==='create')actions.push('申请此应用的调试授权')
    if(v.upgrade?.added?.length)actions.push('核对新增权限')
    const main=!v.existing&&!v.compatible&&!v.requiresBackup?(intent==='sign'?'新建调试身份并导出':'新建调试身份并安装'):
      intent==='sign'?'只签名并导出':'签名并安装'
    return alert('confirm','请核对本次'+(intent==='sign'?'签名':'签装'),(actions.length?'本次需要'+actions.join('、')+'。':'')+'请在本机核对应用并点「'+main+'」。若按钮被浏览器底栏挡住，请先向上滑动。')
  }
  if(k==='exported'){
    if(v.error&&v.error!=='install-replace')return finish('blocked',v.message||'副本已保留，安装尚未提交')
    return alert('copy','请核对此次安装','已复核签名副本，无需重新签名。请在本机确认要安装的应用。')
  }
  return result
}

// 只在下一项人机交接、关键结果或等待上限时唤醒模型。下载字节变化不会触发密集工具调用。
export function createFeed(intent,mode='auto',resign=false,via='auto'){
  const id=randomUUID(),watchers=new Set()
  let value,seq=0,lastKey='',alertSeq=0,alertKey='',lastNotice=''
  function publish(v){
    if(value?.next==='stop')return
    const next=summarize(v,intent)
    const kind=next.attention?.kind||''
    if(kind&&!alertKey.startsWith(kind+'-'))alertKey=kind+'-'+(++alertSeq)
    if(!kind)alertKey=''
    if(kind)next.attention.id=alertKey
    const key=JSON.stringify([next.phase,next.next,next.outcome,next.percent,alertKey,next.error,next.mayReconnect])
    if(lastKey===key)return
    lastKey=key
    value={taskId:id,cursor:++seq,intent,mode,...(resign?{sameVersion:'resign'}:{}),...next}
    for(const fn of [...watchers])fn()
  }
  function snapshot(mark=false){
    const result={...value}
    if(result.attention){
      const {id,kind}=result.attention
      const announce=lastNotice!==id
      if(announce)result.attention={...result.attention,announce:true}
      else{
        // 安静等待时不再给模型和工具卡片重复发送按钮指令。
        result.attention={id,kind,announce:false}
        result.note=waitingFor[kind]||'正在等待本次操作的回执'
      }
      if(mark)lastNotice=id
    }
    return result
  }
  function wait(after=0,ms=30000,signal){
    const atStart=value?.attention?.id
    return new Promise((resolve,reject)=>{
      let timer
      const finish=(err)=>{
        clearTimeout(timer);watchers.delete(check);signal?.removeEventListener('abort',abort)
        if(err)reject(err);else resolve(snapshot())
      }
      const abort=()=>finish(signal.reason||Error('cancelled'))
      const check=()=>{
        if(value?.next==='stop'||value?.next!=='wait'&&value?.cursor>after||
           value?.attention&&value.cursor>after&&(lastNotice!==value.attention.id||atStart!==value.attention.id)||
           atStart&&!value?.attention&&value?.cursor>after)finish()
      }
      if(signal?.aborted)return abort()
      signal?.addEventListener('abort',abort,{once:true})
      watchers.add(check);timer=setTimeout(()=>finish(),Math.min(45000,Math.max(ms,0)))
      check()
    })
  }
  publish({state:'start'})
  return {id,intent,mode,resign:resign===true,via,publish,wait,snapshot}
}
