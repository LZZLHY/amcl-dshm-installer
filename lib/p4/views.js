// 本机网页渲染。未受信任的应用资料只通过 textContent 写入。
export const views=String.raw`const paths={
  next:'M9 5l7 7-7 7',down:'m6 9 6 6 6-6',
  link:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  cube:'m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10v10M3 7l9 5 9-5M7.5 4.5l9 5',
  folder:'M3 7V5c0-1 .7-2 2-2h5l2 3h7c1.2 0 2 .8 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  update:'M20 11a8 8 0 0 0-14-5L3 9M3 4v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5',
  check:'M20 6 9 17l-5-5',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  wifi:'M2 8a16.8 16.8 0 0 1 20 0M5.3 11.6a11.5 11.5 0 0 1 13.4 0M8.6 15.1a5.7 5.7 0 0 1 6.8 0M12 19h.01',
  alert:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v6m0 3h.01',
  phone:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm4 17h2',
  shield:'M12 2 3.8 5.5v6.2c0 5 4.7 8.5 8.2 10.3 3.5-1.8 8.2-5.3 8.2-10.3V5.5ZM8.6 11.8l2.5 2.5 4.5-4.8'
}
function icon(key,size=20){
 const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path')
 s.setAttribute('viewBox','0 0 24 24');s.setAttribute('width',size);s.setAttribute('height',size)
 s.setAttribute('aria-hidden','true');p.setAttribute('d',paths[key]);s.append(p);return s
}
function node(parent,tag,text='',c=''){
 const x=document.createElement(tag);x.textContent=text
 if(c)x.className=c
 parent.append(x);return x
}
function section(title,hint){
 const intro=el('div','','intro')
 node(intro,'h1',title)
 if(hint)node(intro,'p',hint)
}
function opt(parent,kind,title,sub,fn,tone=''){
 const row=button('',fn);row.className='row'
 node(row,'span','','tile '+tone).append(icon(kind,22))
 const info=node(row,'span','','grow')
 node(info,'span',title)
 if(sub)node(info,'small',sub)
 row.append(icon('next',17));parent.append(row)
 return row
}
function more(title){
 const pane=el('details','')
 node(pane,'summary',title)
 return pane
}
function outcome(key,warning=false){el('div','','outcome'+(warning?' wait':'')).append(icon(key,29))}
function mib(n){return (n/1048576).toFixed(n>=104857600?1:2)+' MiB'}
function projectName(t){
 const slug=(t.source?.repo||t.repo||'').split('/').pop()
 if(slug&&t.bundle==='com.amcl.launcher'&&slug.toLowerCase()==='amcl')return 'AMCL'
 if(slug)return slug
 return t.bundle.split('.').at(-1)
}
function appInfo(t,full,parent=box){
 const title=projectName(t),group=node(parent,'div','','app')
 node(group,'span',title.slice(0,1).toUpperCase(),'badge '+['','ice','lilac'][Array.from(t.bundle).reduce((n,c)=>n+c.charCodeAt(0),0)%3])
 const body=node(group,'div','','grow')
 node(body,'div',title,'name')
 node(body,'small',t.version+(t.bytes?'  ·  '+mib(t.bytes):''))
 node(body,'small',t.bundle)
 if(t.source){
   const from=node(parent,'div','','source')
   from.append(icon('link',17))
   node(from,'span',t.source.repo.replace('https://github.com/','')+'  ·  '+t.source.tag)
 }
 if(full){
   const pane=more('应用详情与权限（'+t.permissions.length+'）')
   node(pane,'small','版本码 '+t.code+'  ·  '+t.module+'  ·  API '+(t.api??'未知'))
   node(pane,'small',t.devices.join(' / ')+'  ·  '+(t.abi.join(', ')||'无原生库'))
   node(pane,'small','声明权限  '+(t.permissions.join('、')||'无'))
   node(pane,'small','额外授权  '+(t.acl.join('、')||'无'))
   node(pane,'small','SHA-256  '+t.sha256,'break')
   if(t.source)node(pane,'small',t.source.name)
 }
 return group
}
const portButton=document.getElementById('portButton'),portPanel=document.getElementById('portPanel')
const portNumber=document.getElementById('portNumber'),portError=document.getElementById('portError')
const shareConnection=document.getElementById('shareConnection')
const steps=document.getElementById('steps')
let current=null,stageAt=0
function togglePort(show){
 portPanel.hidden=!show;portButton.setAttribute('aria-expanded',String(show))
 if(show){
  portNumber.value=current.debugPort||'';portError.textContent=''
  shareConnection.checked=!!current.shareConnection
  if(!current.debugPort)portNumber.focus()
 }
}
portButton.onclick=()=>togglePort(portPanel.hidden)
document.getElementById('savePort').onclick=async()=>{
 const port=Number(portNumber.value)
 if(!/^[0-9]{4,5}$/.test(portNumber.value)||port<1024||port>65535||port===Number(location.port)){
   portError.textContent='请输入 1024 至 65535 的无线调试端口，不能使用网页端口。';return
 }
 await go('port',{port,revision:current.rev,shareConnection:shareConnection.checked,confirm:true})
}
portNumber.onkeydown=e=>{if(e.key==='Enter')document.getElementById('savePort').click()}
function updateConnection(v){
 portButton.replaceChildren(icon(v.wireless?'wifi':'phone',17),document.createTextNode(v.connected?v.shareConnection?'连续连接中':'已连接':v.wireless?'端口 '+v.debugPort:'设置端口'))
 portButton.classList.toggle('live',!!v.connected)
 const caret=icon('down',14);caret.classList.add('chevron');portButton.append(caret)
}
function updateHeader(v){
 const active=['start','files','selected','exported','installed','failed','complete','checked','assets','preflight','current','updates','uncertain','teams','registered','transfer-checked']
 portButton.hidden=v.state==='closed'
 portButton.disabled=!active.includes(v.state)
 updateConnection(v)
 togglePort(false)
 steps.hidden=['start','closed','installed','updates','current','files','transfer-checked','testing-transfer'].includes(v.state)
 let step=v.step
 if(['selected','preflight','assets'].includes(v.state))step=1
 if(['teams','quick-review','registered','waiting','loginCheck','review'].includes(v.state))step=2
 if(['installed','installing','exported','uncertain','checked'].includes(v.state))step=3
 steps.querySelectorAll('li').forEach((e,i)=>{
   e.classList.toggle('on',i<step)
   if(i+1===step)e.setAttribute('aria-current','step');else e.removeAttribute('aria-current')
 })
 box.className=['start','updates'].includes(v.state)?'flat':''
}
function start(v){
 section('安装应用','粘贴 GitHub 链接，或选择手机中的 HAP。')
 const card=el('div','','panel');card.id='enter'
 const label=node(card,'label','应用链接');label.htmlFor='source'
 const src=node(card,'input','','linkField');src.id='source';src.inputMode='url'
 src.placeholder='github.com/作者/仓库';src.autocomplete='off';src.autocapitalize='off';src.spellcheck=false;src.maxLength=1024
 const hint=node(card,'small','','warn')
 const get=button('获取安装包',()=>{
   if(!src.value.trim()){hint.textContent='请先粘贴 GitHub 仓库、发布页或 HAP 附件链接。';src.focus();return}
   return go('link',{url:src.value.trim(),revision:v.rev})
 })
 get.prepend(icon('download',19));card.append(get)
 src.onkeydown=e=>{if(e.key==='Enter')get.click()}
 el('h3','快捷入口')
 const group=el('div','','panel group')
 opt(group,'cube','AMCL','获取最新稳定版',()=>go('link',{url:'AMCL',revision:v.rev}))
 opt(group,'folder','本机文件','从 HAP-Lab 选择安装包',()=>go('list'),'ice')
 opt(group,'update','检查更新','查看通过 HapLink 安装的应用',()=>go('updates'),'lilac')
 const helper=more('连接与自检')
 node(helper,'small',v.wireless?'本次只连接本机端口 '+v.debugPort+'。首次连接时，请核对弹窗中的设备名 HapLink。':'要安装到本机，请先填写无线调试端口。离线签名无需连接。')
 const edit=button('设置无线调试端口',()=>{togglePort(true);portPanel.scrollIntoView({block:'center'})})
 edit.className='subtle';helper.append(edit)
 const diag=button('检查 DeepSeek 技能',()=>go('agent-check',{revision:v.rev}))
 diag.className='secondary';helper.append(diag)
 node(helper,'small','读取本插件在 DSHM 中的技能，不调用计费模型，不登录或安装。')
 const test=button('测试 6 MiB 副本传输',()=>go('transfer-check',{confirm:true,revision:v.rev}))
 test.className='secondary';helper.append(test)
 node(helper,'small','只读写临时测试数据。测试后自动删除，无需华为账号或调试授权。')
}
function updateList(v){
 section('应用更新',v.items.length?'已记录 '+v.items.length+' 个安装来源。新版本需核对包名、版本码和新增权限。':'通过链接安装成功后，可在这里检查更新。')
 if(v.items.length){
   const group=el('div','','panel group')
   v.items.forEach((r,index)=>{
     const entry=node(group,'div','','entry')
     const app=appInfo(r,false,entry)
     if(r.status==='candidate'){
       const b=button('核对新版本 '+r.latest,()=>go('upgrade',{revision:v.rev,index}));entry.append(b)
     }else node(app,'span',r.status==='current'?'已是最新':'查询失败','chip'+(r.status==='current'?'':' warn'))
     node(entry,'small',r.repo.replace('https://github.com/','')+(r.latest?'  ·  '+r.latest:''),'tip')
     if(r.allowUpdates){
       node(entry,'small','已记住此应用的同签更新许可')
       const review=button('下次更新重新确认',()=>go('require-review',{revision:v.rev,index}))
       review.className='secondary';entry.append(review)
     }
   })
   if(v.items.some(r=>r.status==='unavailable'))button('重新检查',()=>go('updates')).className='subtle'
 }
 button(v.items.length?'返回首页':'去安装应用',()=>go('home')).className=v.items.length?'secondary':''
}
function selected(v){
 const one=v.targets.length===1
 const same=one&&v.status?.present&&v.status.code===v.targets[0].code&&v.status.version===v.targets[0].version
 el('h2',same?'手机上已有这个版本':v.upgrade?'发现更新':'核对应用')
 for(const t of v.targets)appInfo(t,true)
 if(v.upgrade){
   el('p','上次安装 '+v.upgrade.version+'，本次 '+v.targets[0].version,'notice')
   if(v.upgrade.added.length)el('p','新增权限  '+v.upgrade.added.join('、'),'warn')
 }
 if(v.status)el('p','本机 API '+v.status.sdk+'  ·  '+(v.status.present?'已安装 '+v.status.version:'尚未安装'),'notice')
 if(v.message)el('p',v.message,'warn')
 if(same){
   el('small','版本号和版本码一致。保留现有应用即可，尚未核对现装的签名身份。')
   button('返回首页',()=>go('home'))
 }
 if(one){
   const actions=same?more('仍需核对签名或导出副本'):null
   const hasCopy=v.wireless&&v.resumable?.length>0
   if(hasCopy){
     el('p','这台手机上有相同版本的签名副本。核对通过后，可直接安装。','notice')
     button('核对副本并继续',()=>go('reopen',{revision:v.rev,index:0}))
     if(v.resumable.length>1){
       const list=more('其他相同版本的副本')
       v.resumable.slice(1).forEach((name,i)=>{
         const b=button('核对副本 '+name.slice(-19,-11),()=>go('reopen',{revision:v.rev,index:i+1}))
         b.className='secondary';list.append(b)
       })
     }
   }
   const next=button(v.sameSession?'使用本次登录继续':v.wireless?'登录华为并准备安装':'登录华为，准备签名',()=>go('login',{revision:v.rev}))
   if(hasCopy)next.className='secondary'
   if(!v.sameSession)el('small','在华为官方页面授权，完成后会自动返回。','tip')
   if(!v.status){
     if(v.wireless)button('检查本机安装条件',()=>go('preflight',{revision:v.rev,confirm:true})).className='secondary'
     else button('设置无线调试端口',()=>{togglePort(true);portPanel.scrollIntoView({block:'center'})}).className='secondary'
   }
   if(actions)while(actions.nextElementSibling)actions.append(actions.nextElementSibling)
 }
 if(v.state==='selected'){
   const offline=more('离线验证与手动签名')
   node(offline,'small','离线验证使用临时证书，完成后销毁测试副本，不占用华为账号名额。')
   const b=button('离线验证签名',()=>go('offline',{confirm:true,revision:v.rev}))
   b.className='subtle';offline.append(b)
   if(one){importForm(v);offline.append(box.lastElementChild)}
 }
 if(!same)button('选择其他应用',()=>go('home')).className='secondary'
}
function progressView(v){
 const needsTrust=['authorization','trust-pending'].includes(v.state)
 const takingTime=['preparing','staging','protecting','signing','exporting','clean','export-verified','testing-transfer','downloading','engine-download'].includes(v.state)
 const stage=el('div','','status')
 node(stage,'span','','spin');node(stage,'span',needsTrust?'正在等待系统确认':v.state==='installing'?'已交给系统安装':'正在处理')
 const clock=node(stage,'span','','time');clock.id='elapsed'
 el('h2',labels[v.state]||'正在处理，请稍候')
 if(v.targets?.length===1)appInfo(v.targets[0],false)
 if(v.progress){
   const {completed,total}=v.progress
   const bar=el('progress','');bar.max=total;bar.value=completed;bar.setAttribute('aria-label','已传输')
   const cap=el('div','','meter-caption')
   node(cap,'span',mib(completed)+' / '+mib(total))
   node(cap,'span',Math.floor(completed*100/total)+'%')
 }
 if(needsTrust){
   el('p','请核对设备名称为 HapLink，再点本次「信任」。无需选择「始终信任」。','notice')
   el('small','没有弹窗，或点过信任仍未连接时，先回到 DSHM 前台，确认无线调试仍然开启。')
   if(v.canReconnect){
     const b=button('重新连接本机',()=>go('reconnect',{confirm:true,revision:v.rev}))
     b.className='subtle';b.id='reconnect';b.hidden=true
   }
 }else if(v.state==='foreground'||v.state==='reconnecting'){
   el('p','请保持 DSHM 在前台。首次连接时，系统可能会询问是否信任 HapLink。')
 }else if(['installing','install-verify'].includes(v.state)){
   el('small','系统正在处理安装结果，请勿重复提交或结束会话。')
 }else if(takingTime){
   el('small','请保持 DSHM 在前台。文件较大时需要一些时间，校验通过后会自动继续。','tip')
 }else el('small','完成后会自动进入下一步。')
 if(needsTrust||v.state==='foreground'||takingTime){
   const back=el('a','返回 DSHM','action');back.href='dsh://open'
   node(box,'small','已在 DSHM 内打开时，停留在本页即可。','tip')
 }
}
function tickTime(){
 const time=document.getElementById('elapsed')
 if(!time||!current)return
 const age=Math.max(0,Math.floor((Date.now()-stageAt)/1000))
 time.textContent=age+' 秒'
 const retry=document.getElementById('reconnect')
 if(retry)retry.hidden=age<8
}
function installedView(v){
 outcome('check')
 el('h2',v.result.mode==='update'?'已更新并核对版本':'已安装并核对版本')
 appInfo(v.targets[0],false)
 if(v.result.recovered)el('p','已从系统核实本次安装，没有重复提交。','notice')
 el('p',v.result.tracked?'已记录这个来源。下次可让 DeepSeek 检查更新。':'安装成功。这个文件没有可跟踪的更新来源。')
 if(!v.result.cleanup)el('small','系统临时安装副本清理未确认。','warn')
 button('继续安装其他应用',()=>go('home'))
 if(v.result.tracked)button('检查更新',()=>go('updates')).className='secondary'
}
function exportedView(v){
 const offline=v.state==='checked'
 outcome(v.message?'clock':'check',!!v.message)
 el('h2',v.message?'已保留签名副本':offline?'离线签名与验签通过':v.resumed?'签名副本已核对':'签名副本已导出')
 if(v.message)el('p',v.message,'warn')
 for(const t of v.targets)appInfo(t,false)
 if(!offline){
   if(v.error)el('p','还没有向系统提交安装。可以直接继续，无需重新签名或登录。')
   installButton(v)
 }else el('p','测试副本已回收，未登录或申请云端材料。')
 const details=more('查看验签详情')
 node(details,'small',v.rows.length+' 个应用  ·  1 张证书  ·  '+v.rows.length+' 份 Profile')
 v.rows.forEach((r,i)=>{
   node(details,'small',v.targets[i].bundle)
   if(r.output)node(details,'small','输出文件  HAP-Lab/'+r.output)
   for(const [s,k] of [['证书','certificate'],['Profile','profile'],['签名包','sha256']])node(details,'small',s+' SHA-256  '+r[k],'break')
 })
 button('继续选择应用',()=>go('home')).className='secondary'
}
`
