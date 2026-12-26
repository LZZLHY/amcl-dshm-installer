// 所有按钮都在用户的本机浏览器中，华为账号只在官方页面输入。无外部资源。
export function page(nonce,transfer='') {
  if(transfer&&!/^[a-f0-9]{64}$/.test(transfer))throw Error('callback')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HapLink 快签</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f2f6f6;--paper:#fff;--ink:#152d31;--mute:#4b686a;--line:#d6e4e3;--teal:#006c65;--warn:#954917}
@media(prefers-color-scheme:dark){:root{--bg:#101a1b;--paper:#17282b;--ink:#eef8f7;--mute:#adcbca;--line:#304748;--teal:#008579;--warn:#ffc691}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 system-ui,sans-serif}
main{max-width:560px;padding:28px 18px;margin:auto}
header{font-size:14px;letter-spacing:.08em;color:var(--mute);font-weight:600}
h1{font-size:26px;line-height:1.35;margin:14px 0}
ol{display:flex;list-style:none;padding:0;gap:8px;font-size:13px;margin:22px 0}
li{border-top:4px solid var(--line);padding-top:6px;flex:1;color:var(--mute)}
li.on{border-color:var(--teal);font-weight:700;color:var(--ink)}
article{border:1px solid var(--line);border-radius:18px;background:var(--paper);padding:20px}
h2{font-size:20px;margin:0 0 10px}
p{margin:0 0 12px;overflow-wrap:anywhere}
small,footer{display:block;font-size:14px;color:var(--mute)}
footer{padding:16px 3px}
button,select,input{font:inherit;padding:12px;width:100%;border-radius:12px;border:1px solid var(--line);margin-top:10px}
button{background:var(--teal);color:white;border:0;font-weight:600;cursor:pointer;min-height:49px}
button:disabled{opacity:.55}button.secondary{background:transparent;color:var(--mute)}
label{display:block;margin-top:14px}input[type=checkbox]{width:21px;height:21px;vertical-align:middle;margin:0 8px 0 0}
.warn{color:var(--warn)}.item{border-bottom:1px solid var(--line);padding:9px 0;display:flex;justify-content:space-between}
.break{word-break:break-all;font-family:monospace;font-size:12px}.file{padding:13px;border:1px solid var(--line);border-radius:12px;overflow-wrap:anywhere}
.app{padding:13px 0;border-bottom:1px solid var(--line);margin-bottom:12px}
.app b{overflow-wrap:anywhere}.app small{overflow-wrap:anywhere}
#resumeHelp{margin-top:14px;padding:15px;background:var(--paper);border-radius:16px;border:1px solid var(--line)}
#returnHost{display:block;color:white;background:var(--teal);border-radius:12px;text-decoration:none;text-align:center;padding:12px}
details{margin:12px 0}summary{cursor:pointer;color:var(--mute)}
</style></head>
<body><main><header>HapLink　/　HarmonyOS</header><h1>快签</h1>
<ol><li>1　获取应用</li><li>2　核对身份</li><li>3　签名安装</li></ol>
<article aria-live="polite" id="box">${transfer?'华为授权已返回，正在核对账号…':'正在连接手机上的插件…'}</article>
<div id="resumeHelp" ${transfer?'':'hidden'}><p id="resumeText">授权已送到本机，不需要再次点击允许。</p>
<a id="returnHost" href="dsh://open">返回 DSHM</a><button id="refreshState" class="secondary">查看当前进度</button></div>
<button class="secondary" id="cancel">结束本次会话</button>
<footer>仅处理你有权调试的应用。安装前需确认。不会卸载应用或吊销证书。会话关闭后清除登录状态。</footer></main>
<script nonce="${nonce}">
const box=document.querySelector('#box'),end=document.querySelector('#cancel')
const store='amcl-session'
const k=sessionStorage.getItem(store)||Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
sessionStorage.setItem(store,k)
let last='',pending=false,closed=false
let resumeTicket='${transfer}'
const help=document.getElementById('resumeHelp'),helpText=document.getElementById('resumeText')
function resumeHelp(msg){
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
 const ac=new AbortController()
 const timer=setTimeout(()=>ac.abort(),10000)
 let res,v
 try{
   res=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Amcl-Page':k},
     cache:'no-store',body:JSON.stringify(args),signal:ac.signal})
   v=await res.json()
 }finally{clearTimeout(timer)}
 if(action==='resume')resumeTicket=''
 if(v.login){location.assign(v.login);return}
 if(res.status===403){error('请回到刚才发起授权的浏览器标签页。');return}
 if(v.state){
   if(['teams','quick-review','selected','installed','complete','failed','closed','exported','checked','preflight','start'].includes(v.state))help.hidden=true
   draw(v)
 }
}
function error(s){last='';box.replaceChildren();el('h2','会话暂不可用');el('p',s);button('重新连接',()=>call('status'))}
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
function appInfo(t,full){
 const block=el('div','','app')
 function row(tag,text,c){const x=el(tag,text,c);block.append(x)}
 row('b',t.bundle)
 row('small',t.version+' ('+t.code+') · '+t.module+' · '+(t.bytes/1048576).toFixed(2)+' MiB')
 row('small',t.devices.join(' / ')+' · API '+(t.api??'未知')+' · '+(t.abi.join(', ')||'无原生库'))
 row('small',t.acl.length?'申请的 ACL · '+t.acl.join('、'):'不额外申请 ACL')
 if(full){
   row('small','声明的权限 · '+(t.permissions.join('、')||'无'))
   row('small','SHA-256　'+t.sha256,'break')
 }
}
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
 const pass=add('密钥库口令','password'),kp=add('私钥口令（相同可留空）','password'),alias=add('密钥别名（按密钥库记录填写）','text')
 const agree=add('仅本机处理已获授权的材料，输出已签副本','checkbox')
 const notice=el('small','仅用于本人可控的调试密钥，不要提供发布私钥。此模式不登录华为，不核对当前设备是否在授权名单。签出的 HAP 包含 Profile，请妥善保管。');pane.append(notice)
 const b=button('核对材料并签名',async()=>{
   if(!agree.checked||!pass.value||!alias.value.trim()){notice.textContent='请核对文件、口令、密钥别名并勾选确认。';return}
   try{
     const material={p12:await encoded(p12,1048576),chain:await encoded(cer,131072),profile:await encoded(p7b,131072),
       password:pass.value,keyPassword:kp.value,alias:alias.value.trim()}
     for(const f of [p12,cer,p7b,pass,kp,alias])f.value=''
     await go('export',{revision:v.rev,confirm:true,material})
   }catch{notice.textContent='请检查三个文件，密钥库上限 1 MiB，证书和 Profile 各 128 KiB。'}
 })
 pane.append(b)
}
function installButton(v){
 if(!v.canInstall)return
 const l=el('label','如有旧版，允许同一签名身份覆盖安装，不卸载或降级。')
 const check=document.createElement('input');check.type='checkbox';l.prepend(check)
 button('确认安装到本机',()=>go('install',{confirm:true,revision:v.rev,replace:check.checked}))
 el('small','请切回 DSHM 等待系统信任请求，稍后回到本页查结果。')
}
const labels={'connection-reused':'本机已连接，核对安装许可','resume-check':'复核已签副本、原始文件和应用授权','compat-check':'正在核对原调试身份','compat-download':'首次准备 AMCL 官方兼容资源',resolving:'正在查询 GitHub 发布版本',downloading:'正在下载并核对 SHA-256','engine-download':'首次使用，正在下载并校验签名工具','install-preflight':'核对本机许可与已安装版本','install-copy':'复制并核对安装副本',installing:'系统正在安装','install-verify':'核对系统返回的版本与签名身份',scanning:'读取安装包并核对身份',preparing:'正在准备本机签名环境',staging:'核对 ARM64 签名工具',exporting:'正在保存副本并核对完整文件摘要',protecting:'保护本次签名材料',signing:'签名、验签并核对证书',clean:'正在回收临时文件',inventory:'正在核对团队的证书记录',foreground:'请切回 DSHM 等待系统授权',device:'连接本机无线调试',socket:'等待设备信任',authorization:'请核对系统弹窗中的 HapLink，并由本人确认',authorized:'正在读取本机调试标识',checking:'正在查询已有证书与设备',loginCheck:'正在核实华为开发者授权',unlock:'正在解锁本地材料',csr:'正在生成并自验证书请求','cert-lookup':'核实调试证书','cert-request':'正在申请调试证书','cert-verify':'正在核对证书公钥','device-lookup':'查询本机登记状态','device-register':'正在向所选团队注册本机','profile-request':'正在申请调试 Profile','profile-download':'正在下载调试 Profile','profile-verify':'核对签名、设备、证书、包名和权限',saving:'正在加密保存'}
function draw(v){
 if(typeof last==='number'&&last>=v.rev)return
 last=v.rev
 box.replaceChildren()
 document.querySelectorAll('li').forEach((x,i)=>x.classList.toggle('on',i<v.step))
 if(v.state==='start'){
   el('h2','从链接获取应用')
   const src=el('input','');src.placeholder='GitHub 仓库、发布页或 HAP 链接';src.autocomplete='off'
   button('查找并下载',()=>go('link',{url:src.value.trim(),revision:v.rev}))
   button('下载 AMCL 最新稳定版',()=>go('link',{url:'AMCL',revision:v.rev})).className='secondary'
   button('检查我的应用更新',()=>go('updates')).className='secondary'
   el('h2','本机文件')
   el('small','把未签名 HAP 放入「下载 / com.dshm.dshclient / HAP-Lab」。')
   button('浏览本机 HAP',()=>go('list')).className='secondary'
   el('small',v.wireless?'已提供无线调试端口。首次连接请确认系统信任。':'当前为离线模式。安装时请提供无线调试端口。')
 }else if(v.state==='assets'){
   el('h2','请选择一个安装包')
   v.assets.forEach((a,index)=>button(a.name+' · '+(a.size/1048576).toFixed(1)+' MiB',()=>go('asset',{revision:v.rev,index})))
   button('返回首页',()=>go('home')).className='secondary'
 }else if(v.state==='updates'){
   el('h2','已记录的安装来源')
   if(!v.items.length)el('p','从链接安装成功后，这里会自动记录来源。')
   v.items.forEach((r,index)=>{
     el('p',r.bundle+' · '+r.version)
     el('small',r.repo)
     if(r.status==='candidate')button('核对新版本 '+r.latest,()=>go('upgrade',{revision:v.rev,index}))
     else el('small',r.status==='current'?'已是最新版本':'暂时无法查询')
   })
   button('返回首页',()=>go('home')).className='secondary'
 }else if(v.state==='files'){
   el('h2','本机 HAP · '+v.files.length)
   el('small','选择 1 个应用准备材料，或选 2 至 4 个不同包名对比共用证书。仅列出文件夹中的前 80 个 HAP。')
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
 }else if(v.state==='selected'||v.state==='preflight'){
   el('h2',v.upgrade?'发现更新':'核对应用')
   for(const t of v.targets){
     if(t.source)el('small',t.source.repo+' · '+t.source.tag)
     appInfo(t,true)
   }
   if(v.upgrade)el('p','已安装 '+v.upgrade.version+'，新增权限 · '+(v.upgrade.added.join('、')||'无'),'warn')
   if(v.status)el('p','本机 API '+v.status.sdk+' · '+(v.status.present?'已安装 '+v.status.version:'尚未安装'))
   if(v.targets.length===1){
     if(v.state==='selected'&&v.resumable?.length){
       el('h2','继续上次安装')
       el('small','发现同包名的已签副本。将先复核签名和全部应用文件，再由你决定是否安装。')
       v.resumable.forEach((name,index)=>button('核对已签副本 · '+name.slice(-19,-11),()=>go('reopen',{revision:v.rev,index})))
     }
     button(v.sameSession?'使用本次登录继续':v.wireless?'登录华为并准备安装':'登录华为，准备签名',()=>go('login',{revision:v.rev}))
     el('small','授权后将在当前页面继续。若系统浏览器卡住，先切回 DSHM 再返回，不要反复授权。')
     if(v.wireless&&!v.status)button('检查本机安装条件',()=>go('preflight',{revision:v.rev,confirm:true})).className='secondary'
     importForm(v)
   }
   if(v.state==='selected'){
     button('离线验证签名',()=>go('offline',{confirm:true,revision:v.rev})).className='secondary'
     el('small','使用临时证书，结束后销毁测试副本，不登录或占用云端名额。')
   }
   button('选择其他应用',()=>go('home')).className='secondary'
 }else if(v.state==='installed'){
   el('h2',v.result.mode==='update'?'已更新并核对版本':'已安装并核对版本')
   el('p',v.targets[0].bundle+' · '+v.result.version)
   el('small',v.result.tracked?'已记录此来源。以后可让 DeepSeek 检查更新。':'已安装，未记录可供更新的来源。')
   if(!v.result.cleanup)el('small','系统临时安装副本清理未确认。','warn')
   button('继续选择应用',()=>go('home'))
 }else if(v.state==='checked'||v.state==='exported'){
   el('h2',v.state==='checked'?'离线签名与验签通过':v.resumed?'已签副本已核对，可继续安装':'已导出验签通过的副本')
   if(v.message)el('p',v.message,'warn')
   el('p',v.rows.length+' 个应用 · 1 张证书 · '+v.rows.length+' 份 Profile')
   v.rows.forEach((r,i)=>{
     appInfo(v.targets[i],false)
     if(r.output)el('p','输出文件 · HAP-Lab/'+r.output)
     el('small','证书 SHA-256　'+r.certificate,'break')
     el('small','Profile SHA-256　'+r.profile,'break')
     el('small','签名包 SHA-256　'+r.sha256,'break')
   })
   el('p',v.state==='checked'?'测试副本已回收，未登录或申请云端材料。':'原件已保留。请用目标设备核对安装信任。')
   installButton(v)
   button('继续选择应用',()=>go('home'))
 }else if(v.state==='loginCheck'){
   el('h2','已收到华为授权')
   el('p','正在获取开发者团队，完成后会在这里显示下一步。')
   resumeHelp('若页面停留，请返回 DSHM 让账号核对继续。无需重复授权。')
 }else if(v.state==='waiting'){
   el('h2','等待华为授权');el('p','完成官方授权后，本页会继续。若手机暂停了后台任务，请切回 DSHM 再返回。')
   button('重新打开华为授权',()=>go('login'))
 }else if(v.state==='teams'){
   el('h2','已验证华为开发者账号')
   if(v.message)el('p',v.message,'warn')
   el('p',v.message?'登录仍然有效。可重试本机调试检查。':'选择用于本次开发调试的团队。')
   const select=el('select','')
   for(const t of v.teams){
    const item=document.createElement('option');item.value=t.index
    item.textContent=(t.personal?'个人团队 · ':'')+t.label
    if(t.personal)item.selected=true
    select.append(item)
   }
   if(v.wireless&&v.targets.length===1){
     button('自动匹配签名并检查本机',()=>go('quick',{index:Number(select.value),revision:v.rev}))
     el('small','在系统弹窗上确认 HapLink。插件先检查本机和账号，不会自动新增证书。在 DSHM 内请保持本页打开。')
   }
   if(v.records){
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
   }else button('只读检查证书',()=>go('inventory',{index:Number(select.value)}))
   button('选择已登记设备，直接准备签名',()=>go('registered',{index:Number(select.value)}))
   el('small','可先用已有签名身份为已登记设备签名，无需提前连接无线调试。安装时才复核本机和系统许可。')
   el('p','新设备请使用下方入口。按系统提示确认本机调试后，插件会读取本机 UDID 与团队设备记录比对。')
   el('small','点击后请切回 DSHM，保持它在前台等待系统弹窗。信任完成后再回到本页。')
   if(v.wireless)button('授权本机并检查现有材料',()=>go('inspect',{index:Number(select.value)}))
   else el('small','未提供调试端口，只可选择已登记设备。')
 }else if(v.state==='quick-review'){
   el('h2',v.requiresBackup?'需要原来的签名身份':'确认签名')
   appInfo(v.targets[0],false)
   el('p',v.team+' · '+(v.registeredOnly?'已登记设备 '+v.deviceTag:v.installedVersion?'现装版本 '+v.installedVersion:'首次安装'))
   el('small',v.registeredOnly?'只使用已登记设备。安装前自动核对本机身份。':v.deviceKnown?'已登记这台手机。':'确认后将把这台手机登记到所选账号。')
   if(v.message)el('p',v.message,'warn')
   if(v.compatible){
     el('p','已匹配当前团队的 '+v.compatible+' 调试身份。无需查找签名文件，不会新增证书。')
     el('small','将用 AMCL 官方包的兼容资源核对原身份。它是公开共享的调试模板，仅适合本人授权的调试和测试，不用于正式发布。')
   }
   else if(v.requiresBackup)el('p',v.installedVersion?'现装应用由其他工具签名。需要原签名备份才能保留数据更新。':'账号的调试名额已满。需要原签名工具导出的个人备份才能继续。不会删除旧证书。','warn')
   else el('p',v.existing?'会复用本机签名身份，按应用匹配授权。':'首次使用需要建立一个签名身份，以后的应用可共用。')
   const pane=el('details','');pane.open=v.requiresBackup
   const title=el('summary','从其他工具导入个人签名备份');pane.append(title)
   function field(label,type){const l=el('label',label);pane.append(l);const i=el('input','');l.append(i);i.type=type;i.autocomplete='off';return i}
   const file=field('本人导出的 .p12 或 .pfx','file');file.accept='.p12,.pfx'
   const pw=field('备份口令','password'),kp=field('单独的密钥口令（通常留空）','password')
   const inform=el('small','自动匹配账号里的调试证书，无需单独选证书和授权文件。');pane.append(inform)
   const flag=label=>{const l=el('label',label),i=document.createElement('input');i.type='checkbox';l.prepend(i);return i}
   const issue=(!v.existing&&!v.requiresBackup&&!v.compatible)?flag('仅限首次使用，允许新增一个调试签名身份。'):null
   const update=v.registeredOnly&&v.wireless?flag('如果设备已有旧版，允许保留数据进行同签覆盖，不降级。'):null
   const keep=flag('本次会话内继续使用这个团队，结束会话即退出。');keep.checked=true
   const accept=flag(v.compatible?'同意复用匹配的公开调试身份，按需登记本机并申请本应用授权。兼容私钥不写入签名库。':'在 DSHM 私有目录保留本机签名身份，并按需登记本机及申请这个应用的调试授权。')
   el('small','密钥与加密材料依赖 DSHM 沙箱保护。只在可信的插件环境中使用。卸载 DSHM 会丢失材料。')
   const hint=el('small','','warn')
   const run=async install=>{
     const picked=file.files[0]
     if(!accept.checked){hint.textContent='请先确认上述用途。';return}
     if(!picked&&(v.requiresBackup||issue&&!issue.checked)){hint.textContent='请导入已有签名备份，或在名额可用时允许新增。';return}
     if(picked&&!pw.value){hint.textContent='请在手机上输入备份口令。';return}
     try{
       const backup=picked?{file:await encoded(file,1048576),password:pw.value,keyPassword:kp.value}:null
       file.value=pw.value=kp.value=''
       await go('quick-submit',{confirm:true,revision:v.rev,remember:true,keepSession:keep.checked,useCompatible:!picked&&!!v.compatible,allowNew:!picked&&!!issue?.checked,backup,install,replace:!!v.installedVersion||!!update?.checked})
     }catch{hint.textContent='无法打开所选备份。'}
   }
   if(v.wireless)button(v.installedVersion?'同签覆盖更新，保留数据':'确认签名并安装',()=>run(true))
   button('只签名并导出',()=>run(false)).className='secondary'
   button('结束并返回首页',()=>go('home')).className='secondary'
 }else if(v.state==='registered'){
   el('h2','选择已登记设备')
   el('p','请仅选择你管理的设备。核对设备名称及标识摘要。同名时请先确认归属。')
   for(const d of v.devices){
     el('div',d.label,'item')
     if(v.targets.length===1)button('使用此设备签名 · '+d.tag,()=>go('ready-device',{index:d.index,revision:v.rev}))
     else button('选择设备 · '+d.tag,()=>go('choose',{index:d.index,revision:v.rev}))
   }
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
   el('h2',v.profileOnly?'已验证已有证书的 Profile':'调试材料已就绪')
   if(v.profileOnly)el('p','插件未取得对应私钥。此 Profile 与原证书绑定，不能和插件独立生成的私钥配合签名。','warn')
   for(const [a,b] of [['调试证书',v.cert],['当前设备',v.device],['调试 Profile',v.profile]]){
     el('div',a+'　'+({created:'已新增',reused:'已复用',retrieved:'已取回'})[b],'item')
   }
   el('p','包名、设备、证书、有效期、CMS 签名与所需 ACL 已通过检查。')
   if(v.rows?.[0]?.output){
     el('p','已验签并导出至 HAP-Lab/'+v.rows[0].output)
     el('small','SHA-256　'+v.rows[0].sha256,'break')
   }
   el('small','有效期至 '+new Date(v.expires*1000).toLocaleString()+'。本阶段没有安装应用。')
   installButton(v)
   button('继续选择应用',()=>go('home'))
 }else if(v.state==='failed'){
   el('h2','本次准备已暂停');el('p',v.message,'warn');el('small','已完成的云端操作不会自动撤销。请勿反复申请或删除已有证书。')
   button('重新选择应用',()=>go('home'))
   if(v.retry)button('回到首页',()=>go('restart')).className='secondary'
 }else if(v.state==='closed'){
   closed=true;end.hidden=true;sessionStorage.removeItem(store);el('h2','会话已结束');el('p','可以关闭此页面。')
 }else{
   if(['foreground','preparing','downloading','signing','installing','authorization'].includes(v.state))resumeHelp('请在 DSHM 前台继续处理，随后回到本页查看结果。')
   el('h2',labels[v.state]||'正在处理…');el('small',['engine-download','resolving','downloading','installing','install-verify','install-copy','preparing','staging','protecting','signing','exporting','clean'].includes(v.state)?'如果你在 DSHM 内，留在本页即可。系统浏览器用户请切回 DSHM 保持前台，再返回看结果。':'如进度停留，请切回 DSHM，稍后返回。')
 }
}
end.onclick=()=>go('close')
async function tick(){
 if(pending||closed)return
 pending=true
 try{if(resumeTicket)await call('resume',{ticket:resumeTicket});else await call('status')}catch{resumeHelp('本机连接暂停。请返回 DSHM 等待几秒，再回到这个标签页。无需再次授权。')}
 finally{pending=false}
}
document.getElementById('refreshState').onclick=tick
window.addEventListener('pageshow',tick)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()})
tick();setInterval(tick,1300)
</script></body></html>`
}
