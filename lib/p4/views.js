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
 return t.title||t.bundle||(t.repo||t.source?.repo||'').split('/').pop()||'应用'
}
function appInfo(t,full,parent=box){
 const group=appSummary(parent,t,t.version+(t.bytes?'  ·  '+mib(t.bytes):''),full)
 if(t.source){
   const from=node(parent,'div','','source')
   from.append(icon('link',17))
   node(from,'span',t.source.repo.replace('https://github.com/','')+'  ·  '+t.source.tag)
 }
 if(full){
   const pane=node(parent,'details');node(pane,'summary','应用详情与权限（'+t.permissions.length+'）')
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
function trustScreen(v){
 const responding=v.state==='trust-verifying'
 steps.hidden=true
 setTitle('签装进度')
 box.className='flow trustLayout'
 const t=v.targets?.length===1?v.targets[0]:null
 if(t)appSummary(card(box,'focusCard resultApp'),t,t.version+(t.bytes?'  ·  '+mib(t.bytes):''))
 const panel=card(box,'trustCard')
 const row=node(panel,'div','','pair')
 node(row,'h2',responding?'正在核实设备响应':'正在等待系统回执','progressTitle').id='trustPhase'
 const counter=node(row,'span','','elapsedClock')
 counter.setAttribute('aria-live','off')
 node(counter,'span','','spin');node(counter,'span','','time').id='elapsed'
 node(panel,'p',responding?'已经收到设备响应，正在等待系统确认。无需再次操作。':'如有系统弹窗，请核对设备名称是 HapLink，点一次「信任」。无需选择「始终信任」。')
 const stages=card(box,'group track')
 const points=[
   ...(t?[['核对安装包','已读取应用信息','check']]:[]),
   ['本机无线调试',responding?'正在核实本次回执':'等待本次信任授权','wifi'],
   ['继续原任务',v.assisted?'确认后 DeepSeek 会自动继续，无需回复':'确认后自动继续，无需再次提交','circle']
 ]
 for(const [title,info,kind] of points){
   const step=node(stages,'div','','stage'+(kind==='wifi'?' active':''))
   node(step,'span','','tile '+(kind==='check'?'mint':kind==='wifi'?'ice':'idle')).append(icon(kind,18))
   const body=node(step,'div')
   node(body,'b',title);node(body,'small',info)
 }
 if(!inside){
   const b=el('a','返回 DSHM','action');b.href='dsh://open'
 }
 el('small','请让 DSHM 保持在前台。已经点过「信任」时，请等待系统回执。','helper').id='trustHint'
 if(!responding&&v.canReconnect){
   const help=more('已点信任，弹窗消失后仍无响应？')
   help.hidden=true;help.id='trustHelp'
   node(help,'small','如果弹窗仍在，请继续等待。只有在弹窗已消失且长时间无响应时，才需要重新连接。原任务会保留。')
   const b=control(help,'保留任务并重新连接',()=>go('reconnect',{confirm:true,revision:v.rev}),'subtle')
   b.id='reconnect'
 }
 if(t)columns(stages,'progressLayout')
}
function progressView(v){
 if(['authorization','trust-pending','trust-verifying'].includes(v.state))return trustScreen(v)
 const takingTime=['preparing','staging','protecting','signing','exporting','clean','export-verified','testing-transfer','downloading','engine-download'].includes(v.state)
 const stage=el('div','','status')
 node(stage,'span','','spin');node(stage,'span',v.state==='installing'?'已交给系统安装':'正在处理')
 const clock=node(stage,'span','','time');clock.id='elapsed'
 el('h2',inside&&v.state==='foreground'?'正在连接本机无线调试':labels[v.state]||'正在处理，请稍候')
 if(v.targets?.length===1)appInfo(v.targets[0],false)
 if(v.progress){
   const {completed,total}=v.progress
   const bar=el('progress','');bar.max=total;bar.value=completed;bar.setAttribute('aria-label','已传输')
   const cap=el('div','','meter-caption')
   node(cap,'span',mib(completed)+' / '+mib(total))
   node(cap,'span',Math.floor(completed*100/total)+'%')
 }
 if(v.state==='foreground'||v.state==='reconnecting'){
   el('p','请保持 DSHM 在前台。首次连接时，系统可能会询问是否信任 HapLink。')
 }else if(['installing','install-verify'].includes(v.state)){
   el('small','系统正在处理安装结果，请勿重复提交或结束会话。')
 }else if(takingTime){
   el('small','请保持 DSHM 在前台。文件较大时需要一些时间，校验通过后会自动继续。','tip')
 }else el('small','完成后会自动进入下一步。')
 if(!inside&&(v.state==='foreground'||takingTime)){
   const back=el('a','返回 DSHM','action');back.href='dsh://open'
   node(box,'small','回到前台后，插件会从当前步骤继续。','tip')
 }
}
function tickTime(){
 const time=document.getElementById('elapsed')
 if(!time||!current)return
 const age=Math.max(0,Math.floor((Date.now()-(current.waitingSince||stageAt))/1000))
 const now=document.getElementById('trustPhase')?String(Math.floor(age/60)).padStart(2,'0')+':'+String(age%60).padStart(2,'0'):age+' 秒'
 if(time.textContent!==now)time.textContent=now
 const moreHelp=document.getElementById('trustHelp')
 if(moreHelp)moreHelp.hidden=age<15
}
function exportedView(v){
 const offline=v.state==='checked'
 box.className='flow exportView'
 const result=card(box,'focusCard')
 const title=node(result,'div','','exportTitle')
 node(title,'span','','tile '+(v.message?'ice':'mint')).append(icon(v.message?'clock':'check',20))
 node(title,'h2',v.message?'已保留签名副本':offline?'离线签名与验签通过':v.resumed?'签名副本已核对':'签名副本已导出')
 if(v.message)el('p',v.message,'warn')
 for(const [i,t] of v.targets.entries())appInfo({...t,bytes:offline?t.bytes:v.rows[i]?.bytes||t.bytes},false,result)
 if(!offline){
   statusNote(v)
   if(v.error)el('p','还没有向系统提交安装。可以直接继续，无需重新签名或登录。')
   installButton(v)
 }else{timing(v);el('p','测试副本已回收，未登录或申请云端材料。')}
 const details=more('查看验签详情')
 node(details,'small',v.rows.length+' 个应用  ·  1 张证书  ·  '+v.rows.length+' 份 Profile')
 v.rows.forEach((r,i)=>{
   node(details,'small',v.targets[i].bundle)
   if(r.output)node(details,'small','输出文件  HAP-Lab/'+r.output)
   for(const [s,k] of [['证书','certificate'],['Profile','profile'],['签名包','sha256']])node(details,'small',s+' SHA-256  '+r[k],'break')
 })
 button('继续选择应用',()=>navigateHome()).className='secondary'
 columns(result.nextElementSibling,'exportLayout')
}
`
