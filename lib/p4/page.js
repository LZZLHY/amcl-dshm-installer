import {style,header} from './screen.js'
import {views} from './views.js'
import {guided} from './guided.js'
import {desk} from '../manual/desk.js'
import {accountView} from '../manual/account.js'
import {hostTheme,material} from '../manual/material.js'

// 华为账号只在官方页面输入。所有动态内容都来自同源服务。
export function page(nonce,transfer='',parentOrigin='') {
  if(parentOrigin&&!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(parentOrigin))throw Error('callback')
  if(transfer&&!/^[a-f0-9]{64}$/.test(transfer))throw Error('callback')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>haplink</title>
<style>${style}${material}</style></head>
<body><main>${header}
<article aria-live="polite" id="box">${transfer?'华为授权已返回，正在核对账号…':'正在连接本机插件…'}</article>
<div id="resumeHelp" ${transfer?'':'hidden'}><p id="resumeText">授权已送到本机，不需要再次点击允许。</p>
<a id="returnHost" class="action" href="dsh://open">返回 DSHM</a><button id="refreshState" class="secondary">查看当前进度</button></div>
<nav id="dock" aria-label="主导航" hidden></nav>
<dialog id="deskPopup" aria-labelledby="sheet-title"></dialog>
<input id="picker" type="file" accept=".hap,application/octet-stream,application/zip" hidden>
<button class="secondary" id="cancel">结束本次会话</button>
<footer>仅调试已获授权的应用。可在「我的」管理登录与助手权限。<br>不会自动卸载应用、降级或吊销证书。</footer></main>
<script nonce="${nonce}">
const box=document.querySelector('#box'),end=document.querySelector('#cancel')
const deskParent='${parentOrigin}'
const inside=!!deskParent&&window.parent!==window
${hostTheme}
if(inside){
 document.documentElement.classList.add('embedded')
 window.addEventListener('message',event=>{
   if(event.source===window.parent&&event.origin===deskParent&&event.data==='haplink-probe'&&current)
     window.parent.postMessage('haplink-ready',deskParent)
 })
}
const store='amcl-session'
const k=sessionStorage.getItem(store)||Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
sessionStorage.setItem(store,k)
let last='',pending=false,closed=false,embeddedReady=false
let resumeTicket='${transfer}'
const help=document.getElementById('resumeHelp'),helpText=document.getElementById('resumeText')
function resumeHelp(msg,transient=false){
 help.dataset.transient=transient?'yes':'no'
 help.hidden=false
 helpText.textContent=msg
}
if(resumeTicket){
  try{history.replaceState(null,'','/')}catch{}
}
function el(tag,text,c){
 const a=document.createElement(tag);a.textContent=text
 if(c)a.className=c
 box.append(a);return a
}
function button(label,fn){
 const b=el('button',label);b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}finally{b.disabled=false}}
 return b
}
async function call(action,args={}){
 if(closed)return
 if(inside&&['account','login','repeat-login'].includes(action))args={...args,embedded:true}
 const ac=new AbortController()
 const timer=setTimeout(()=>ac.abort(),10000)
 let res,v
 try{
   res=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Amcl-Page':k},
     cache:'no-store',body:JSON.stringify(args),signal:ac.signal})
   v=await res.json()
 }finally{clearTimeout(timer)}
 if(closed)return
 if(help.dataset.transient==='yes')help.hidden=true
 if(action==='resume')resumeTicket=''
 if(v.login){
   if(!inside){location.assign(v.login);return}
   const auth=new URL(v.login)
   if(auth.origin!=='https://cn.devecostudio.huawei.com'||auth.pathname!=='/console/DevEcoIDE/apply')return
   const pane=showPopup('华为开发者登录')
   node(pane,'p','在华为官方页面完成登录或允许授权，再回到 DSHM。工作台会接着处理。')
   const a=node(pane,'a','前往华为授权','action')
   a.href=auth.href;a.target='_blank';a.rel='noopener noreferrer'
   a.onclick=()=>popup.close()
   return
 }
 if(res.status===403){error('请回到刚才发起授权的浏览器标签页。');return}
 if(!res.ok&&!v.state){
   if(v.busy){resumeHelp('助手正在处理一项签装，请等它结束后再操作。');return}
   if(action==='port')portError.textContent='端口没有保存，请重新核对。'
   else resumeHelp('此操作未提交，请查看当前进度后再继续。')
   return
 }
 if(v.state){
   if(!['loginCheck','waiting'].includes(v.state))help.hidden=true
   draw(v)
 }
}
function error(s){portButton.hidden=true;steps.hidden=true;togglePort(false);last='';box.replaceChildren();el('h2','会话暂不可用');el('p',s);button('重新连接',()=>call('status'))}
async function go(action,args){
 try{await call(action,args)}catch{
   resumeHelp('DSHM 暂未响应。请返回 DSHM 保持前台，再回到本页查看进度。不要重复提交。')
 }
}
async function encoded(input,max){
 const f=input.files[0]
 if(!f||!f.size||f.size>max)throw Error()
 const bytes=new Uint8Array(await f.arrayBuffer())
 let value=''
 for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192))
 bytes.fill(0)
 return btoa(value)
}
${views}
${desk}
${accountView}
${guided}
function importForm(v){
 const pane=el('details','')
 const title=el('summary','用已有材料签名并导出');pane.append(title)
 const add=(s,type,accept)=>{
  const l=el('label',s);pane.append(l)
  const i=el('input','');l.append(i);i.type=type;i.autocomplete='off'
  if(accept)i.accept=accept
  return i
 }
 const p12=add('个人密钥库','file','.p12,.pfx'),cer=add('调试证书链','file','.cer,.pem'),p7b=add('调试 Profile','file','.p7b')
 const pass=add('密钥库口令','password'),kp=add('私钥口令（相同可留空）','password'),alias=add('密钥别名（单个密钥可留空）','text')
 const assistantOptions=permissionChoices(v,pane,true)
 const agree=add('仅本机处理已获授权的材料，输出已签副本','checkbox')
 const notice=el('small','仅用于本人可控的调试密钥，不要提供发布私钥。此模式不登录华为，不核对当前设备是否在授权名单。签出的 HAP 包含 Profile，请妥善保管。');pane.append(notice)
 const b=button('核对材料并签名',async()=>{
   if(!agree.checked||!pass.value){notice.textContent='请核对文件和口令，并勾选确认。';return}
   try{
     const material={p12:await encoded(p12,1048576),chain:await encoded(cer,131072),profile:await encoded(p7b,131072),
       password:pass.value,keyPassword:kp.value,alias:alias.value.trim()}
     for(const f of [p12,cer,p7b,pass,kp,alias])f.value=''
     await go('export',{...assistantOptions(),revision:v.rev,confirm:true,material})
   }catch{notice.textContent='请检查三个文件，密钥库上限 1 MiB，证书和 Profile 各 128 KiB。'}
 })
 pane.append(b)
}
function installButton(v){
 if(!v.canInstall){if(!v.wireless)button('设置无线调试端口',()=>{togglePort(true);portPanel.scrollIntoView({block:'center'})});return}
 const l=el('label','如有旧版，允许同一签名身份覆盖安装，不卸载或降级。')
 const check=document.createElement('input');check.type='checkbox';check.checked=!!v.replace;l.prepend(check)
 button(v.promptEnded?'重新请求信任并继续安装':v.error?'重新连接并继续安装':'确认安装到本机',()=>go('install',{confirm:true,revision:v.rev,replace:check.checked}))
 el('small',inside?'请留在当前工作台。如系统询问信任，请核对设备名称并点本次「信任」。':'请切回 DSHM 等待系统信任请求，稍后回到本页查结果。')
}
const labels={'restoring-login':'正在核验已记住的华为账号和团队','trust-verifying':'已收到本机响应，正在核实授权','runtime-check':'核对原件和本机存储空间','access-check':'正在核对本机签名许可',importing:'正在校验导入的安装包','checking-assistant':'正在核对助手技能','connection-preparing':'正在准备临时调试连接','trust-pending':'请确认系统信任弹窗',authorization:'已向本机请求无线调试',socket:'已连到端口，正在核对设备',reconnecting:'正在重新连接本机','testing-transfer':'正在准备传输自检','export-verified':'已核对文件，正在保存副本','connection-reused':'本机已连接，核对安装许可','resume-check':'复核已签副本、原始文件和应用授权','compat-check':'正在核对原调试身份','compat-download':'首次准备 AMCL 官方兼容资源',resolving:'正在查询 GitHub 发布版本','download-switch':'正在切换到同一附件的备用地址',downloading:'正在下载并核对 SHA-256','engine-download':'首次使用，正在下载并校验签名工具','install-preflight':'核对本机许可与已安装版本','install-copy':'复制并核对安装副本',installing:'系统正在安装','install-verify':'核对系统返回的版本与签名身份',scanning:'读取安装包并核对身份',preparing:'正在准备本机签名环境',staging:'核对 ARM64 签名工具',exporting:'正在保存副本并核对完整文件摘要',protecting:'保护本次签名材料',signing:'签名、验签并核对证书',clean:'正在回收临时文件',inventory:'正在核对团队的证书记录',foreground:'请切回 DSHM 等待系统授权',device:'连接本机无线调试',authorized:'正在读取本机调试标识',checking:'正在查询已有证书与设备',loginCheck:'正在核实华为开发者授权',unlock:'正在解锁本地材料',csr:'正在生成并自验证书请求','cert-lookup':'核实调试证书','cert-request':'正在申请调试证书','cert-verify':'正在核对证书公钥','device-lookup':'查询本机登记状态','device-register':'正在向所选团队注册本机','profile-request':'正在申请调试 Profile','profile-download':'正在下载调试 Profile','profile-verify':'核对签名、设备、证书、包名和权限',saving:'正在加密保存'}
function draw(v){
 if(closed)return
 if(last===v.rev&&current&&current.connected!==v.connected){
   current.connected=v.connected;updateConnection(v)
 }
 if(typeof last==='number'&&last>=v.rev)return
 const prev=current
 current=v
 last=v.rev
 stageAt=v.startedAt||Date.now()
 updateHeader(v)
 end.disabled=['installing','install-verify'].includes(v.state)
 box.replaceChildren()
 if(prev&&prev.state!==v.state)window.scrollTo(0,0)
 if(inside&&(!embeddedReady||v.state==='closed')){
   embeddedReady=true
   window.parent.postMessage(v.state==='closed'?'haplink-close':'haplink-ready',deskParent)
 }
 if(prepareFrame(v))return
 if(v.assisted)return assistantCard(v)
 if(['login-unavailable','login-required'].includes(v.state))return savedLoginScreen(v)
 if(v.state==='assistant-checked'&&v.copy){
   outcome('check');el('h2',v.copy.trial?'无界面试签通过':'无界面复核通过')
   el('p',v.copy.bundle+'　·　'+v.copy.version)
   const detail=el('p',v.copy.trial?'已用一次性测试身份签名并验签，测试副本已清理。未使用个人密钥，未登录或安装应用。':'已用助手的无界面流程找回并验签。未调用模型，未打开新页面，未申请材料或安装应用。','notice')
   timing(v)
   const info=more('查看副本摘要')
   node(info,'small','SHA-256  '+v.copy.digest,'break')
   button('返回首页',()=>navigateHome())
   columns(detail,'confirmLayout')
 }else if(v.state==='assistant-checked'){
   const registered=v.registry==='verified',loaded=v.tool==='loaded'
   outcome(registered?'check':'alert',!registered)
   el('h2',loaded?'DeepSeek 技能已就绪':registered?'助手技能已注册':'可使用备用技能入口')
   el('p',loaded?'DSHM 已通过 skill 工具读回完整的 haplink 操作步骤。':registered?'技能内容已核对。当前检查没有对话上下文，可在对话里调用 skill。':'请让 DeepSeek 调用 haplink_guide 读取内置步骤。','notice')
   if(v.modelCatalog)el('p','已在模型可调用的技能目录中找到 haplink。','notice')
   el('small',v.savedPort?'已找到本机端口记录，连接时会再次核对。':'还没有可用的端口记录。需要安装时，在 DSHM 的「设备与连接」里连接本机。')
   button('返回首页',()=>navigateHome())
 }else if(v.state==='transfer-checked'){
   outcome('check');el('h2','副本传输正常')
   el('p',mib(v.bytes)+'  ·  '+(v.elapsed/1000).toFixed(1)+' 秒')
   el('small',({shared:'共享目录直写',batch:'批量传输',single:'逐帧传输'})[v.method]+'，长度和 SHA-256 校验通过，测试文件已回收。')
   button('返回首页',()=>navigateHome())
 }else if(v.state==='uncertain'){
   outcome('clock',true);el('h2','等待核实安装结果')
   appInfo(v.targets[0],false)
   el('p',v.message,'warn')
   el('small','只向系统查询本次安装后的版本与签名身份，不会重复安装。')
   button('只核实安装结果',()=>go('verify',{confirm:true,revision:v.rev}))
   button('返回首页',()=>navigateHome()).className='secondary'
 }else if(v.state==='assets'){
   el('h2','请选择一个安装包')
   v.assets.forEach((a,index)=>button(a.name+' · '+(a.size/1048576).toFixed(1)+' MiB',()=>go('asset',{revision:v.rev,index})))
   button('返回首页',()=>navigateHome()).className='secondary'
 }else if(v.state==='files'){
   el('h2','本机 HAP · '+v.files.length)
   el('small','选择 1 个应用准备材料，或选 2 至 4 个不同包名对比共用证书。最多显示 320 个文件。已签副本可在首页直接核对。')
   const options=v.files.map((name,i)=>{
     const l=el('label',name,'file'),a=el('input','')
     a.type='checkbox';a.value=i;l.prepend(a);return a
   })
   const hint=el('small',v.files.length?'':'请把未签名原件放入下载目录下的 com.dshm.dshclient/HAP-Lab 后刷新。')
   if(options.length)button('核对所选应用',()=>{
     const indices=options.filter(x=>x.checked).map(x=>Number(x.value))
     if(!indices.length||indices.length>4){hint.textContent='请选择 1 至 4 个文件。';return}
     return go('select',{indices,revision:v.rev})
   })
   button('刷新文件列表',()=>go('list')).className='secondary'
   button('返回首页',()=>navigateHome()).className='secondary'
 }else if(v.state==='checked'||v.state==='exported'){
   exportedView(v)
 }else if(v.state==='loginCheck'){
   el('h2','已收到华为授权')
   el('p','正在获取开发者团队，完成后会在这里显示下一步。')
   if(!inside)resumeHelp('若页面停留，请返回 DSHM 让账号核对继续。无需重复授权。')
 }else if(v.state==='waiting'){
   el('h2','等待华为授权');el('p',inside?'在华为官方页面点「允许」后，回到这个工作台即可继续。':'完成官方授权后，本页会继续。若系统暂停了后台任务，请切回 DSHM 再返回。')
   loginCountdown(v)
   button('重新打开华为授权',()=>go('login'))
   button('取消本次登录',()=>go('cancel-login',{revision:v.rev})).className='secondary'
 }else if(v.state==='teams'){
   el('h2','已验证华为开发者账号')
   if(v.message)el('p',v.message,'warn')
   el('small',v.message?'登录仍然有效。可重试本机检查，或先为已登记设备签名。':'选择此次调试使用的开发者团队。')
   const select=el('select','');select.setAttribute('aria-label','开发者团队')
   if(v.teams.length===1){
     select.hidden=true
     el('p',(v.teams[0].personal?'个人团队 · ':'')+v.teams[0].label,'source')
   }
   for(const t of v.teams){
    const item=document.createElement('option');item.value=t.index
    item.textContent=(t.personal?'个人团队 · ':'')+t.label
    if(t.personal)item.selected=true
    select.append(item)
   }
   const automatic=configureTeam(v,select)
   if(v.wireless&&v.targets.length===1&&!automatic){
     button(v.promptEnded?'重新请求信任':v.canRetryPort?'重新连接并匹配本机':'自动匹配签名并检查本机',()=>go('quick',{index:Number(select.value),revision:v.rev}))
     el('small','系统弹窗出现时，请确认设备名称为 HapLink。检查不会申请新证书。','tip')
   }
   const reg=button('选择已登记设备，直接准备签名',()=>go('registered',{index:Number(select.value)}))
   if(v.wireless&&v.targets.length===1)reg.className='subtle'
   reg.hidden=automatic
   if(!automatic)el('small','用已有身份签名，安装时再连接本机。','tip')
   const advanced=more('证书与设备管理')
   if(v.records){
     advanced.open=true
     el('h2','证书核对 · '+v.records.length+' 条')
     el('small','仅核对列表和证书有效期。相同公钥并不代表没有关联的 Profile。未提供管理或吊销操作。')
     for(const row of v.records){
       el('div','第 '+row.number+' 项 · '+row.type,'item')
       el('p',row.label)
       if(row.verified){
         el('small','有效期 '+row.from+' 至 '+row.to+' · '+(row.dateValid?'在有效期内':'不在有效期内'))
         el('small',row.source?'公钥类别 · '+row.source:'公钥类别 · 其他')
         if(row.duplicateOf)el('small','公钥与第 '+row.duplicateOf+' 项相同')
       }else el('small',row.type==='发布'?'发布证书不用于本次调试':'尚未取得公钥与有效期')
     }
   }else button('只读检查证书',()=>go('inventory',{index:Number(select.value)})).className='subtle'
   if(v.wireless&&v.targets.length)button('授权本机并检查现有材料',()=>go('inspect',{index:Number(select.value)})).className='secondary'
   else if(v.targets.length)el('small','未提供调试端口，只可选择已登记设备。')
   while(advanced.nextElementSibling)advanced.append(advanced.nextElementSibling)
   button('返回首页',()=>navigateHome()).className='secondary'
 }else if(v.state==='quick-review'){
   box.className='flow reviewCompact'
   const identity=card(box,'focusCard')
   appInfo(v.targets[0],true,identity)
   major(box,v.requiresBackup?'需要原来的签名身份':'确认签名')
   const summary=card(box,'group summaryCard')
   field(summary,'开发者团队',v.team)
   field(summary,'目标设备',v.registeredOnly?(v.deviceLabel||'已登记设备'):'当前设备')
   if(v.registeredOnly)node(summary,'small','设备标识摘要  '+v.deviceTag,'helper')
   if(v.installedVersion)field(summary,'已安装版本',v.installedVersion)
   const issue=!v.existing&&!v.requiresBackup&&!v.compatible
   field(summary,'签名身份',v.compatible?v.compatible+' 调试身份':issue?'新建调试身份':v.existing?'本机已有身份':'需要导入',!!v.compatible||v.existing)
   const profileText={create:'需要申请 1 份',reuse:'复用已验证的授权',retrieve:'取回已有授权',pending:'上次申请待核实'}
   field(summary,'应用授权',profileText[v.profileAction]||'确认时复核',v.profileAction==='reuse')
   if(v.message)el('p',v.message,'warn')
   if(v.runtimeBlocked&&v.error==='guest-capacity'){
     el('small','此包的签名申请尚未提交。请保存其他任务后再退出 DSHM。','tip')
     button('返回首页',()=>navigateHome());return
   }
   if(v.runtimeBlocked){
     el('small','本次尚未申请证书或应用授权。处理后请回来核对设置，再点下方确认按钮。','tip')
     if(inside)control(box,'回到 DSHM 处理',()=>window.parent.postMessage('haplink-close',deskParent),'subtle')
   }
   if(v.profileAction==='pending'){
     el('p','上次的申请结果还未核实，不会重复申请。','warn')
     button('返回首页',()=>navigateHome());return
   }
   const alerts=[]
   if(!v.deviceKnown&&!v.registeredOnly)alerts.push('此次操作会把本机登记到所选团队。')
   if(v.compatible)alerts.push('使用 AMCL 官方包内的公开调试模板，仅用于你有权调试的应用。')
   if(issue)alerts.push('新建身份会占用 1 个调试证书名额。私钥由 DSHM 私有目录保存，请妥善备份。')
   if(v.profileAction==='create')alerts.push('将为此应用申请调试授权。')
   if(v.upgrade?.added?.length)alerts.push('新增权限  '+v.upgrade.added.join('、'))
   if(alerts.length)el('p',alerts.join(''),issue||v.upgrade?.added?.length?'approvalIntro warn':'approvalIntro')
   if(v.requiresBackup)el('p','请选择同一签名身份的备份。只在本机读取，安装时不会删除原应用。','warn')
   const pane=more('从个人备份导入签名身份');pane.className='advancedImport';pane.open=!!v.requiresBackup
   function fileField(label,type){const holder=node(pane,'label',label);const i=node(holder,'input');i.type=type;i.autocomplete='off';return i}
   const file=fileField('本人导出的 P12 或 PFX','file');file.accept='.p12,.pfx'
   const pw=fileField('备份口令','password'),kp=fileField('独立密钥口令（可选）','password')
   node(pane,'small','导入后会在 DSHM 私有目录保存此身份，按需匹配证书和申请授权。')
   const persistLogin=loginChoice(v)
   const assistantOptions=permissionChoices(v)
   const keep=el('label','本次会话继续使用此团队','keepTeam')
   const cb=node(keep,'input');cb.type='checkbox';cb.checked=true;keep.prepend(cb)
   const hint=el('small','','warn');hint.setAttribute('role','status')
   const act=el('div','','choiceBar')
   let sending=false
   const run=async install=>{
     if(sending)return
     const picked=file.files[0]
     if(!picked&&v.requiresBackup){hint.textContent='请先选择个人签名备份。';pane.open=true;return}
     if(picked&&!pw.value){hint.textContent='请在本机输入备份口令。';pane.open=true;pw.focus();return}
     sending=true
     try{
       const backup=picked?{file:await encoded(file,1048576),password:pw.value,keyPassword:kp.value}:null
       file.value=pw.value=kp.value=''
       await go('quick-submit',{...assistantOptions(),confirm:true,revision:v.rev,remember:true,keepSession:cb.checked,saveLogin:persistLogin(),
         useCompatible:!picked&&!!v.compatible,allowNew:!picked&&issue,backup,install,replace:!!v.installedVersion||!!v.registeredOnly&&install})
     }catch{hint.textContent='无法打开所选备份。'}finally{sending=false}
   }
   const install=v.wireless&&v.manualGoal!=='sign'
   const primary=install?control(act,'',()=>run(true)):null
   const sign=control(act,'',()=>run(false),install?'subtle':'')
   function buttonText(){
     const create=issue&&!file.files.length
     if(primary)primary.textContent=create?'新建身份并签装':v.installedVersion||v.registeredOnly?'签名并同签更新':'确认签名并安装'
     sign.textContent=create?'新建身份并导出':'只签名并导出'
   }
   file.onchange=buttonText;buttonText()
   if(!v.loginInfo?.saved)box.append(keep);else keep.hidden=true
   if(!v.requiresBackup)box.append(pane)
   columns(summary.nextElementSibling,'confirmLayout')
 }else if(v.state==='registered'){
   el('h2','选择已登记设备')
   el('p','请核对名称和标识摘要，仅选择自己管理的设备。')
   if(!v.devices.length)el('p','此团队还没有登记设备。返回后选择自动匹配并检查本机。','notice')
   if(v.manualGoal==='sign'&&v.devices.length===1){
     setTimeout(()=>{if(current===v&&!closed)void go('ready-device',{index:v.devices[0].index,revision:v.rev})},350)
   }
   for(const d of v.devices){
     el('div',d.label,'item')
     if(v.targets.length===1)button('使用此设备签名 · '+d.tag,()=>go('ready-device',{index:d.index,revision:v.rev}))
     else button('选择设备 · '+d.tag,()=>go('choose',{index:d.index,revision:v.rev}))
   }
   button('返回首页',()=>navigateHome()).className='secondary'
 }else if(v.state==='review'){
   el('h2','请核对本次操作')
   const target=v.targets?.[0]
   if(target)appInfo(target,true)
   else el('p','AMCL · com.amcl.launcher')
   el('p','团队 · '+v.team)
   el('p',v.only?'调试证书 · 仅复用已登记的证书，不新建证书':'调试证书 · '+(v.existing?'先解锁本机已有密钥，核实并复用匹配证书':'没有本机草稿。仅在单独勾选后才会新增证书'))
   el('small','当前团队返回 '+v.count+' 条证书记录，包含的类型和状态可能不同。可用调试名额以华为服务为准。')
   el('p','调试设备 · '+(v.deviceKnown?'已登记，将复用':'将向华为提交本机 UDID 并注册本机'))
   el('p','调试 Profile · 同一团队可共用证书。优先复用与当前包名、权限和设备匹配的 Profile，缺少时才申请。')
   el('small','本机私钥与材料将用独立口令加密保存在 DSHM 私有目录。请保存好口令，丢失后无法恢复。若提交后页面停留，请切回 DSHM 几秒，再回到浏览器，勿重复提交。')
   const pick=el('select','')
   const normal=document.createElement('option')
   normal.value='-1';normal.textContent='使用插件自己的签名密钥'
   if(!v.only)pick.append(normal)
   for(const item of v.choices||[]){
     const opt=document.createElement('option');opt.value=item.index;opt.textContent='仅申请 Profile · '+item.source+' · '+item.date+' 到期';pick.append(opt)
   }
   pick.hidden=!v.choices?.length
   if(!pick.hidden)el('small','选择已有证书时只为该证书申请或复用调试 Profile，不占新证书名额。原私钥不在插件内，材料不能用本机新密钥签名。')
   const fields=[]
   for(const label of v.existing?['材料保护口令']:['设置材料保护口令','再次输入口令']){
     const l=el('label',label),input=el('input','');l.append(input)
     input.type='password';input.autocomplete='new-password';input.maxLength=256;input.placeholder='至少 12 个字符，不要用华为密码';fields.push(input)
   }
   const retry=document.createElement('input');retry.type='checkbox'
   if(v.existing&&!v.only){
     const l=el('label','仅当上次因证书限额未签发，并已确认名额恢复时勾选。允许沿用原密钥再次申请一张调试证书。')
     l.prepend(retry)
   }
   const issue=document.createElement('input');issue.type='checkbox'
   const sign=document.createElement('input');sign.type='checkbox'
   if(!v.only){
     el('label','找不到与本机密钥匹配的证书时，允许新增一张调试证书并占用一个名额。默认不新增。').prepend(issue)
     if(target)el('label','材料验证通过后，在本机签名并导出副本。不会安装应用。').prepend(sign)
   }
   pick.onchange=()=>{
     for(const c of [retry,issue,sign]){c.checked=false;c.disabled=pick.value!=='-1'}
     cb.checked=false
   }
   const agree=el('label',v.only?'确认复用所选证书和已登记设备，仅申请当前包的调试 Profile。':'我已确认团队、名额和本机注册，同意申请以上调试材料。')
   const cb=document.createElement('input');cb.type='checkbox';agree.prepend(cb)
   const note=el('small',v.message||'','warn')
   button('确认并准备调试材料',async()=>{
     if(retry.checked&&!issue.checked){note.textContent='限额恢复重试需要同时明确允许新增一张调试证书。';return}
     if(!cb.checked){note.textContent='请先确认操作范围。';return}
     if(fields[0].value.length<12||!fields[0].value.trim()){note.textContent='口令至少需要 12 个字符。';return}
     if(fields[1] && fields[0].value!==fields[1].value){note.textContent='两次口令不一致。';return}
     const password=fields[0].value;fields.forEach(f=>f.value='')
     await go('submit',{password,confirm:true,revision:v.rev,retryAfterLimit:retry.checked,selected:Number(pick.value),allowNew:issue.checked,sign:sign.checked})
   })
 }else if(v.state==='complete'){
   outcome('checks');el('h2',v.rows?.length?'已签名并保存副本':v.profileOnly?'已验证已有证书的 Profile':'调试材料已就绪')
   statusNote(v)
   if(v.profileOnly)el('p','插件未取得对应私钥。此 Profile 与原证书绑定，不能和插件独立生成的私钥配合签名。','warn')
   for(const [a,b] of [['调试证书',v.cert],['当前设备',v.device],['调试 Profile',v.profile]]){
     el('div',a+'　'+({created:'已新增',reused:'已复用',retrieved:'已取回'})[b],'item')
   }
   const finished=el('p','包名、设备、证书、有效期、CMS 签名与所需 ACL 已通过检查。','notice')
   if(v.rows?.[0]?.output){
     el('p','已验签并导出至 HAP-Lab/'+v.rows[0].output)
     el('small','SHA-256　'+v.rows[0].sha256,'break')
   }
   el('small','有效期至 '+new Date(v.expires*1000).toLocaleString()+'。本阶段没有安装应用。')
   installButton(v)
   button('继续选择应用',()=>navigateHome())
   columns(finished,'confirmLayout')
 }else if(v.state==='failed'){
   outcome('alert',true);el('h2',v.retry?'暂时无法获取安装包':'本次操作已暂停')
   el('p',v.message,'warn')
   if(v.error==='workspace-permission'&&inside)
     control(box,'回到 DSHM 重新选目录',()=>window.parent.postMessage('haplink-close',deskParent),'subtle')
   if(v.reauthorize)button('重新登录并继续',()=>go('repeat-login',{revision:v.rev}))
   if(v.retryPackage)button('继续处理这个安装包',()=>go('retry-package',{revision:v.rev}))
   if(v.retry)button('重试此链接',()=>go('retry-link',{revision:v.rev}))
   if(v.retry&&!v.assisted&&['link-network','link-limit','link-release'].includes(v.error))
     button('选择本机未签名 HAP',()=>fileInput(v)).className='subtle'
   if(v.error==='link-old')button('检查应用更新',()=>go('updates'))
   const pane=more('查看诊断信息')
   node(pane,'small','阶段  '+(labels[v.failedAt]||v.failedAt||'准备应用'))
   node(pane,'small','错误码  '+v.error,'break')
   if(/^(cloud|cert|profile|device|check-|account-)/.test(v.error))node(pane,'small','已完成的云端操作会保留。无需重复申请或删除证书。')
   button('返回首页',()=>navigateHome()).className=v.retry||v.retryPackage?'secondary':''
 }else if(v.state==='closed'){
   closed=true;end.hidden=true;sessionStorage.removeItem(store);el('h2','会话已结束');el('p','可以关闭此页面。')
 }else{
   if(!manualProgress(v))progressView(v);tickTime()
 }
}
function loginCountdown(v){
 if(!Number.isSafeInteger(v.loginDeadline))return
 const node=el('small','','helper')
 node.id='loginCountdown'
 updateLoginTime()
}
function updateLoginTime(){
 if(closed)return
 const label=document.getElementById('loginCountdown')
 if(!label||!Number.isSafeInteger(current?.loginDeadline))return
 const seconds=Math.max(0,Math.ceil((current.loginDeadline-Date.now())/1000))
 const shown=seconds?'本次登录请求还剩 '+Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒':'本次请求已到时，正在核实最后状态。'
 if(label.textContent!==shown)label.textContent=shown
}
// 后台冻结或系统回收服务时，不能让已经失效的授权页一直等待。仅重开空白工作台，不重放旧操作。
function showExpired(){
 if(closed)return
 closed=true
 if(popup.open)popup.close()
 help.hidden=true;end.hidden=true;steps.hidden=true;portButton.hidden=true;togglePort(false)
 nav(null);setTitle('haplink');box.className='';box.replaceChildren()
 const submitted=['installing','install-verify','uncertain'].includes(current?.state)
 const loggingIn=['waiting','loginCheck','agent-login'].includes(current?.state)
 outcome('clock',true)
 el('h2',loggingIn?'授权窗口已过期':'本次工作台已结束')
 el('p',submitted?'系统可能已收到安装请求。请先检查本机版本与签名，不要重复提交。':
   loggingIn?'原来的登录链接已过期。请从新的工作台继续，若华为账号已登录，只需确认新的授权。':
   '长时间未操作，本机会话已结束。已有安装包和你选择记住的登录不会因此删除。')
 if(inside){
   button('重新打开工作台',()=>window.parent.postMessage('haplink-reopen',deskParent))
 }else{
   const back=el('a','返回 DSHM','action');back.href='dsh://open'
   el('small','请从 DSHM 侧边栏重新打开 haplink。','helper')
 }
 if(sessionStorage.getItem(store)===k)sessionStorage.removeItem(store)
}
function pastEnd(){return Number.isSafeInteger(current?.expiresAt)&&Date.now()>=current.expiresAt}
end.onclick=()=>go('close')
async function tick(){
 if(closed)return
 if(pastEnd())return showExpired()
 if(pending||uploading)return
 pending=true
 try{if(resumeTicket)await call('resume',{ticket:resumeTicket});else await call('status')}catch{
   if(pastEnd())showExpired()
   else if(!closed)resumeHelp('本机服务暂时没有响应。请切回 DSHM，稍后会自动重新核对进度。',true)
 }
 finally{pending=false}
}
document.getElementById('refreshState').onclick=tick
window.addEventListener('pageshow',tick)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()})
// 无需每秒重绘空闲页面。信任回执和本机直签期间加快轮询，已在途的请求始终只有一份。
async function nextPoll(){
 await tick()
 if(closed)return
 const step=current?.state||''
 const fast=['authorization','trust-pending','trust-verifying','foreground','authorized','signing','exporting','installing','install-verify','preparing','socket','preflight','reconnecting','checking','loginCheck','scanning','runtime-check'].includes(step)
 setTimeout(nextPoll,document.hidden?1800:fast?320:1100)
}
nextPoll();setInterval(()=>{if(!closed){tickTime();updateLoginTime()}},500)
</script></body></html>`
}
