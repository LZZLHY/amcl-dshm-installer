// DeepSeek 已经处理了来源选择和本机检查。只在确有个人操作时展示一个明确的主按钮。
export const guided=String.raw`
function assistantCard(v){
 const target=v.targets?.[0],install=v.assisted==='install'
 const action=install?'签名并安装':'只签名并导出'
 portButton.disabled=true
 steps.hidden=true
 end.disabled=['installing','install-verify','uncertain'].includes(v.state)
 box.className=''
 const badge=label=>el('div',label,'eyebrow')
 function finish(title,note,ok=true){
   outcome(ok?'check':'alert',!ok);el('h2',title)
   if(target)appInfo(target,false)
   el('p',note,ok?'notice':'warn')
   statusNote(v)
   const a=el('a','返回 DSHM','action');a.href='dsh://open'
 }
 function autoUpdate(){
   if(!install||!target?.source)return null
   const l=el('label','以后我要求更新此应用时，同源同签且不新增权限或授权，可直接继续')
   const b=document.createElement('input');b.type='checkbox';l.prepend(b)
   return b
 }
 if(v.state==='closed'){
   closed=true;end.hidden=true;sessionStorage.removeItem(store)
   el('h2','会话已结束');el('p','可关闭本页。');return
 }
 if(v.state==='login-unavailable')return finish('登录暂时无法核验',v.message,false)
 if(v.state==='agent-login'){
   badge('需要你操作 · 华为授权');el('h2','正在打开华为官方页面')
   if(target)appInfo(target,false)
   el('p','请在官方页面完成登录并点「允许」。回到这里后，DeepSeek 会接着处理。')
   const open=()=>go('login',{revision:v.rev})
   const b=button('打开华为登录',open);b.hidden=true
   setTimeout(()=>{if(!closed&&current===v)void open()},500)
   setTimeout(()=>{if(!closed&&current===v)b.hidden=false},4500)
   return
 }
 if(v.state==='waiting'||v.state==='loginCheck'){
   badge('华为开发者账号')
   el('h2',v.state==='waiting'?'等待官方授权':'授权已返回，正在继续')
   el('p','请保留这个标签页。无需向 DeepSeek 发送验证码、口令或授权地址。')
   if(v.state==='waiting'){
     loginCountdown(v)
     button('重新打开授权页',()=>go('login'))
   }
   return
 }
 if(v.error==='HDC_AUTH_FAILED'&&v.promptEnded){
   badge('无线调试 · 已保留任务')
   el('h2','本次信任请求已结束')
   if(target)appInfo(target,false)
   el('p',v.message,'warn')
   button('重新请求信任',()=>go('request-trust',{confirm:true,revision:v.rev}))
   el('small','若你选择了不信任，可以直接结束本次会话。')
   return
 }
 if(v.state==='teams'){
   if(v.teams.length===1&&!v.error){el('h2','正在匹配开发者身份…');return}
   badge('需要你选择 · 仅本机可见')
   el('h2','使用哪个开发者团队？')
   chooseFrom(v.teams,'person',t=>(t.personal?'个人团队 · ':'')+t.label,null,
     t=>go(!install&&!v.signNeedsPhone?'registered':'quick',{index:t.index,revision:v.rev}))
   if(v.message)el('p',v.message,'warn')
   return
 }
 if(v.state==='registered'){
   badge('需要你选择 · 只签名不安装');el('h2','为哪台设备签名？')
   chooseFrom(v.devices,'phone',d=>d.label,d=>d.tag,d=>go('ready-device',{index:d.index,revision:v.rev}))
   return
 }
 if(v.state==='quick-review'){
   box.className='flow reviewCompact guidedApproval'
   heading.textContent='签名设置'
   portButton.hidden=true
   const identity=card(box,'focusCard')
   node(identity,'div','DeepSeek  ·  '+(install?'安装到本机':'签名后保存'),'eyebrow')
   appInfo(target,true,identity)
   major(box,v.requiresBackup?'需要原来的签名身份':action)
   const {summary,issue}=signingSummary(v)
   if(v.upgrade?.added?.length)el('p','新增权限  '+v.upgrade.added.join('、'),'warn')
   if(v.message)el('p',v.message,'warn')
   if(v.runtimeBlocked&&v.error==='guest-capacity')return finish('签名环境内存不足','本次未提交申请。请按上方提示处理，之后再从对话发起任务。',false)
   if(v.runtimeBlocked){
     el('small','尚未提交申请。请先回到 DSHM 按提示处理，完成后回到本页，再次确认本次操作。','tip')
     const back=el('a','返回 DSHM','action');back.href='dsh://open'
   }
   const facts=[]
   if(v.compatible)facts.push('仅将公开调试身份用于有权调试的应用')
   if(issue)facts.push('新建身份会占用一个调试证书名额，私钥保存在 DSHM 私有目录。卸载 DSHM 可能丢失此身份')
   if(!v.deviceKnown&&!v.registeredOnly)facts.push('向所选团队登记本机')
   if(v.profileAction==='pending'){
     el('p','已有一份申请待核实，请先在开发者中心核对。不会重复申请。','warn')
     return
   }
   if(v.profileAction==='create')facts.push('将为此应用申请调试授权')
   if(v.installedVersion&&install)facts.push('以相同身份更新 '+v.installedVersion+'，保留原数据')
   if(facts.length)el('p',facts.join('。')+'。',issue?'approvalIntro warn':'approvalIntro')
   let file,pw,kp
   if(v.requiresBackup){
     el('p','此应用需要原来的签名备份。仅在这里选择，不要把文件或口令发给模型。','warn')
     const field=(label,kind)=>{const holder=el('label',label);const input=node(holder,'input');input.type=kind;input.autocomplete='off';return input}
     file=field('本人的签名备份','file');file.accept='.p12,.pfx'
     pw=field('备份口令','password');kp=field('独立密钥口令（可选）','password')
     el('small','确认后在 DSHM 私有目录保存所选身份。缺少匹配授权时会申请一份。')
   }
   if(!inside&&innerHeight<600)el('small','如有遮挡，向上滑动后再确认。','tip')
   const persistLogin=loginChoice(v)
   const approvals=permissionChoices(v)
   const hint=el('small','','warn')
   el('small','登录与助手权限可在「我的」分别管理。','tip')
   const actions=el('div','','choiceBar')
   control(actions,issue?(install?'新建调试身份并安装':'新建调试身份并导出'):action,async()=>{
     let backup=null
     if(file){
       if(!file.files.length||!pw.value){hint.textContent='请选择备份并在本机输入口令。';return}
       try{backup={file:await encoded(file,1048576),password:pw.value,keyPassword:kp.value}}
       catch{hint.textContent='无法读取个人备份，请核对文件。';return}
       file.value=pw.value=kp.value=''
     }
     await go('quick-submit',{...approvals(),confirm:true,revision:v.rev,remember:true,keepSession:true,saveLogin:persistLogin(),
       useCompatible:!!v.compatible,allowNew:issue,backup,install,replace:!!v.installedVersion})
   })
   columns(summary.nextElementSibling,'confirmLayout')
   return
 }
 if(v.state==='exported'&&!v.error&&install){
   box.className='flow reviewCompact'
   heading.textContent='确认安装'
   const identity=card(box,'focusCard')
   node(identity,'div','DeepSeek  ·  已有可用副本','eyebrow')
   appInfo(target,true,identity)
   major(box,'安装已验签的副本')
   if(v.upgrade?.added?.length)el('p','新增权限  '+v.upgrade.added.join('、'),'warn')
   const decision=el('p',v.replace?'覆盖更新时只允许同一签名身份，保留数据。':'副本和原件已核对，无需重新签名。','notice')
   const remember=autoUpdate()
   control(el('div','','choiceBar'),'确认安装到本机',()=>go('install',{confirm:true,revision:v.rev,replace:!!v.replace,allowUpdates:!!remember?.checked}))
   columns(decision,'confirmLayout')
   return
 }
 if(v.state==='asset'||v.state==='assets'){
   el('h2','请选择一个安装包')
   chooseAsset(v,index=>go('asset',{revision:v.rev,index}))
   return
 }
 if(v.state==='installed')return finish('已安装并核对版本',v.result.tracked?'已记录这个来源，以后可直接让 DeepSeek 检查更新。':'已从系统核对本次安装。')
 if(v.state==='agent-current')return finish('本机已安装相同版本',v.signatureChecked?'已核对签名身份，没有重复安装。':'版本一致，没有重复安装。')
 if(v.state==='agent-inspected')return finish('已核对安装包','没有发起签名或安装。')
 if(['agent-signed','complete'].includes(v.state))return finish('签名副本已保存','文件保存在 HAP-Lab，尚未安装。')
 if(v.state==='uncertain')return finish('正在核实安装结果','请返回 DSHM，只核对结果，不重复安装。',false)
 if(v.state==='agent-port')return finish('请连接本机无线调试','在 DSHM 的「设备与连接」里连接这台设备，随后返回对话。',false)
 if(v.state==='failed'||v.state==='agent-blocked'||v.error)return finish('本次操作暂未完成',v.message||'请回到 DSHM 查看下一步。',false)
 progressView(v);tickTime()
}
`
