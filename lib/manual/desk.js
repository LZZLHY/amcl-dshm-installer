// 本机签装工作台。用户文件名和发行内容始终作为纯文本呈现。
export const desk=String.raw`Object.assign(paths,{
 plusbox:'m12 2 9 5v6m-9 9L3 17V7l9-5Zm0 10v5M3 7l9 5 9-5M7.5 4.5l9 5M16 19h7m-3.5-3.5v7',
 back:'M15 18 9 12l6-6',x:'m6 6 12 12M18 6 6 18',
 grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
 package:'m12 10 7-4 4 3-7 4-4-3-4 3-7-4 4-3 7 4Zm0 0v11l-8-4v-6m16 0v6l-8 4M5 6l7-4 7 4',
 person:'M16.5 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM4 21v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1',
 photo:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM3 18l5-5 3 3 6-7 5 6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
 aperture:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM4 6h9l6 10M7 3l-3 9m0 0 5 9m-3-3h11l5-8m-5-6-6 10m4-4H3m17 4H9',
 key:'M20.5 3.5a5.8 5.8 0 0 1-6.7 9.4L11 16H8v3H5v3H2v-6l8.8-8.7a5.8 5.8 0 0 1 9.7-3.8ZM17 7h.01',
 bot:'M12 8V4H9M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8q0-2 2-2ZM1 13v3m22-3v3M8 13v2m8-2v2',
 activity:'M2 12h5l3-9 4 18 3-9h5',book:'M3 3h5q4 0 4 4v14q-1-2-4-2H3V3Zm18 0h-5q-4 0-4 4v14q1-2 4-2h5V3Z',
 circle:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 checks:'m2 13 5 5L18 7m-7 9 2 2 9-10',
 clipboard:'M9 4H6Q4 4 4 6v14q0 2 2 2h12q2 0 2-2V6q0-2-2-2h-3M9 2h6v5H9Z'
})
const main=document.querySelector('main'),dock=document.getElementById('dock'),heading=document.getElementById('heading')
const topAction=document.getElementById('topAction'),back=document.getElementById('back')
const popup=document.getElementById('deskPopup'),picker=document.getElementById('picker')
let tab='library',filter='all',data=null,listEpoch=0,pendingChoice=false,uploading=false
const names={library:'haplink',apps:'我的应用',settings:'我的'}
const appSymbols={'com.amcl.launcher':['cube','lilac','AMCL'],'com.jonas.fmphoto':['photo','ice','FMphoto'],'com.march.pixlume':['aperture','apricot','PixLume']}
function badge(parent,item,big=false){
 const [symbol,color]=appSymbols[item.bundle]||['cube','ice']
 node(parent,'span','','badge '+color).append(icon(symbol,big?28:24))
}
function control(parent,label,fn,c='',symbol){
 const b=node(parent,'button',label,c)
 b.type='button'
 if(symbol)b.prepend(icon(symbol,18))
 b.onclick=async e=>{
   if(b.disabled)return
   b.disabled=true
   try{await fn(e)}catch{resumeHelp('本机服务暂未响应，返回 DSHM 后再试。')}
   finally{b.disabled=false}
 }
 return b
}
function card(parent=box,c=''){return node(parent,'section','','panel '+c)}
function note(parent,text,symbol='shield'){
 const n=node(parent,'div','','softNote');n.append(icon(symbol,17));node(n,'span',text)
}
function field(parent,k,val,ok=false){
 const pair=node(parent,'div','','kv')
 node(pair,'span',k);node(pair,'b',val,ok?'ok':'')
 return pair
}
function major(parent,label,extra,act){
 const r=node(parent,'div','','pair major');node(r,'h2',label)
 if(extra)control(r,extra,act,'text')
 return r
}
function vacant(parent,title,text,ico='folder'){
 const holder=card(parent,'quietList')
 node(holder,'span','','tile ice').append(icon(ico,24))
 node(holder,'h3',title);node(holder,'small',text);return holder
}
function nav(which){
 main.classList.toggle('docked',!!which)
 main.dataset.tab=which||''
 dock.hidden=!which;dock.replaceChildren()
 if(!which)return
 const bar=node(dock,'div','','bar')
 for(const [name,glyph,title] of [['library','package','签装'],['apps','grid','应用'],['settings','person','我的']]){
   const b=control(bar,'',()=>switchTab(name))
   b.append(icon(glyph,22));node(b,'span',title);b.setAttribute('aria-label',title)
   if(name===which)b.setAttribute('aria-current','page')
 }
}
function setTitle(title,canGoBack=false){
 heading.textContent=title;back.hidden=!canGoBack&&!inside
 back.setAttribute('aria-label',canGoBack?'返回':'返回 DSHM')
 back.classList.toggle('exit',!canGoBack)
 back.replaceChildren(icon('back',24))
 back.onclick=()=>canGoBack?navigateHome('library'):window.parent.postMessage('haplink-close',deskParent)
 topAction.hidden=true
}
function navigateHome(dest='library'){
 tab=dest
 if(current.state==='start')return switchTab(dest)
 return go('home')
}
function switchTab(name){
 tab=name;window.scrollTo(0,0)
 if(current.state!=='start')return go('home')
 landing(current)
}
function showPopup(title){
 if(popup.open)popup.close()
 popup.replaceChildren()
 const panel=node(popup,'div','','inside')
 const r=node(panel,'div','','pair')
 const t=node(r,'h2',title);t.id='sheet-title'
 const b=control(r,'',()=>popup.close(),'dismiss');b.setAttribute('aria-label','关闭');b.append(icon('x',18))
 popup.showModal()
 return panel
}
popup.addEventListener('click',e=>{if(e.target===popup)popup.close()})
document.getElementById('hidePort').onclick=()=>togglePort(false)
function openPort(){
 if(popup.open)popup.close()
 togglePort(true);portPanel.scrollIntoView({block:'start',behavior:'smooth'})
}
function linkSheet(v){
 const pane=showPopup('从链接导入')
 node(pane,'small','支持 GitHub 仓库、发布页和 HAP 附件链接。')
 const field=node(pane,'input');field.placeholder='https://github.com/作者/仓库';field.id='source';field.autocomplete='off'
 field.setAttribute('aria-label','GitHub 链接');field.inputMode='url';field.maxLength=1024;field.autocapitalize='off';field.spellcheck=false
 const warn=node(pane,'small','','warn');warn.setAttribute('role','alert')
 const send=value=>{
   let url=value.trim()
   if(/^github\.com\//i.test(url))url='https://'+url
   if(!url){warn.textContent='请先填写一个链接。';field.focus();return}
   popup.close();return go('link',{url,revision:v.rev})
 }
 const b=control(pane,'获取安装包',()=>send(field.value),'','download')
 field.onkeydown=e=>{if(e.key==='Enter')b.click()}
 control(pane,'直接获取 AMCL 最新版',()=>send('AMCL'),'secondary','cube')
 field.focus()
}
function fileInput(v){
 if(uploading)return
 picker.value=''
 picker.onchange=async()=>{
   const file=picker.files?.[0]
   if(!file||current!==v)return
   if(!/\.hap$/i.test(file.name)||file.size<54||file.size>512*1024*1024){
     node(showPopup('请选择有效的 HAP'),'p','支持不超过 512 MiB 的单模块未签名 HAP。')
     return
   }
   uploading=true
   try{
     const xhr=new XMLHttpRequest()
     const feedback=showPopup('导入安装包')
     node(feedback,'small',file.name)
     const meter=node(feedback,'progress');meter.max=file.size;meter.value=0;meter.setAttribute('aria-label','文件导入进度')
     const size=node(feedback,'small',mib(file.size))
     xhr.upload.onprogress=e=>{meter.value=e.loaded;size.textContent=mib(e.loaded)+' / '+mib(file.size)}
     const result=await new Promise((ok,bad)=>{
       xhr.open('POST','/import-hap')
       xhr.setRequestHeader('X-Amcl-Page',k);xhr.setRequestHeader('X-HapLink-Revision',String(v.rev))
       xhr.setRequestHeader('Content-Type','application/octet-stream')
       xhr.timeout=190000
       xhr.onload=()=>{try{const response=JSON.parse(xhr.responseText);if(response.state)ok(response);else bad()}catch{bad()}}
       xhr.onabort=xhr.ontimeout=xhr.onerror=()=>bad()
       xhr.send(file)
     })
     if(popup.open)popup.close()
     draw(result)
   }catch{
     if(popup.open)popup.close()
     resumeHelp('文件没有导入完成。请切回 DSHM 保持前台，再查看本页。原件没有被修改。')
   }finally{uploading=false;picker.value='';void tick()}
 }
 picker.click()
}
function fileDetail(item){
 const base=item.version+' · '+mib(item.bytes)
 if(!item.copyIndex)return base
 return base+' · '+(item.copyIndex===1?'最新副本':'副本 '+item.copyIndex)
}
function appRow(parent,item,detail,fn,chip='',tone=''){
 const r=control(parent,'',fn,'itemRow')
 badge(r,item)
 const info=node(r,'span','','grow')
 node(info,'span',appSymbols[item.bundle]?.[2]||item.title||projectName(item),'name')
 node(info,'small',detail)
 if(chip)node(r,'span',chip,'chip '+tone)
 r.append(icon('next',16))
 return r
}
// 窄屏使用同一套表单和顺序；宽屏让应用信息与需要确认的操作并列。
function columns(divider,kind){
 if(!divider||divider.parentNode!==box||divider===box.firstElementChild)return
 const children=[...box.children]
 const split=children.indexOf(divider)
 const left=node(box,'div','','pane infoPane'),right=node(box,'div','','pane actionPane')
 for(const [i,c] of children.entries())(i<split?left:right).append(c)
 box.classList.add('columns',kind)
}
function libraryPage(v){
 const hero=el('section','','inbox')
 const head=node(hero,'div','','pair'),caption=node(head,'div')
 node(caption,'h2','导入安装包')
 node(caption,'p','选择未签名 HAP 或 GitHub 链接')
 head.append(icon('plusbox',52))
 const actions=node(hero,'div','','sources')
 control(actions,'选择文件',()=>fileInput(v),'','folder')
 control(actions,'粘贴链接',()=>linkSheet(v),'','link')
 const assist=el('div','','wideTools')
 const tips=card(assist,'group')
 opt(tips,'wifi','本机无线调试',v.connected?'已连接本机':v.wireless?'已保存端口，安装时核对':'设置端口后可直接安装',openPort,'ice')
 opt(tips,'key','签名与授权',loginLabel(v),()=>switchTab('settings'),'lilac')
 const apps=data?.apps||[]
 if(apps.length)opt(tips,'update','已跟踪 '+apps.length+' 个应用','查看来源与检查更新',()=>switchTab('apps'),'mint')
 node(assist,'small','签装前会核对原件与签名身份。同版默认保留，不会重复安装。','helper')
 const fileArea=el('div','','fileArea')
 function files(){
   fileArea.replaceChildren()
   major(fileArea,'安装包','刷新',()=>refresh(v))
   if(!data){node(fileArea,'small','正在读取本机文件…','helper');return}
   if(data.error){
     const error=vacant(fileArea,'暂时读不到文件','请返回 DSHM 保持前台，然后重新读取。','alert')
     control(error,'重新读取',()=>refresh(v),'text')
     return
   }
   const all=data.files
   const filters=node(fileArea,'div','','filters')
   for(const [name,label] of [['all','全部  '+all.length],['unsigned','未签名'],['signed','已签名']]){
    const b=control(filters,'',()=>{filter=name;files()})
    b.setAttribute('aria-pressed',String(filter===name));node(b,'span',label)
   }
   const visible=all.filter(t=>filter==='all'||(filter==='signed')===t.signed)
   if(!visible.length){
     const empty=vacant(fileArea,all.length?'这里还没有这类文件':'还没有安装包',all.length?'选择其他分类，或导入新的安装包。':'选择本机的 HAP，或从 GitHub 获取未签名安装包。','package')
     if(!all.length)control(empty,'从 GitHub 获取',()=>linkSheet(v),'text')
   }else{
     const list=card(fileArea,'group')
     for(const t of visible)appRow(list,t,fileDetail(t),()=>go('local-file',{id:t.id,revision:v.rev}),t.signed?'已签名':'未签名',t.signed?'ok':'')
   }
   const chooser=control(fileArea,'本机文件与批量验证',()=>go('list'),'secondary','folder')
   chooser.setAttribute('aria-label','本机文件与批量验证')
 }
 files()
 columns(fileArea,'libraryLayout')
}
function appsPage(v,items=data?.apps){
 const checked=v.state==='updates'
 portButton.hidden=true
 topAction.hidden=false;topAction.replaceChildren(icon('update',16),document.createTextNode('检查更新'))
 topAction.onclick=()=>go('updates')
 if(!items){el('small',data?.error?'未能读取本机安装记录，请刷新。':'正在读取安装记录…');return}
 if(!items.length){
   const empty=vacant(box,'还没有跟踪的应用','从链接安装成功后，haplink 会在这里记录更新来源。','grid')
   control(empty,'去导入安装包',()=>navigateHome(),'text')
   return
 }
 el('small','已记录 '+items.length+' 个安装来源','helper')
 for(const [key,label] of checked?[['candidate','有新版本待核对'],['current','已是最新'],['unavailable','暂时无法查询']]:[['all','已跟踪的应用']]){
   const group=items.map((v,i)=>[v,i]).filter(([x])=>key==='all'||x.status===key)
   if(!group.length)continue
   major(box,label)
   const list=card(box,'group appGrid')
   for(const [app,index] of group){
     const newer=app.status==='candidate'
     const desc=app.version+(newer?'  →  '+app.latest:'   ·   '+app.repo.replace('https://github.com/',''))
     appRow(list,app,desc,()=>{
       const pane=showPopup(projectName(app))
       field(pane,'上次安装',app.version)
       field(pane,'包名',app.bundle)
       field(pane,'来源',app.repo.replace('https://github.com/',''))
       if(app.latest)field(pane,'最新发行',app.latest)
       if(newer)control(pane,'核对新版本',()=>{popup.close();return go('upgrade',{revision:v.rev,index})})
       else if(checked&&app.status==='unavailable')control(pane,'重新检查',()=>{popup.close();return go('updates')})
       else control(pane,'获取最新发行包',()=>{popup.close();return go('link',{url:app.repo,revision:v.rev})})
       if(app.allowUpdates){
         node(pane,'small','已记住同签更新许可。','helper')
         control(pane,'下次更新重新确认',()=>{popup.close();return go('require-review',{revision:v.rev,index,bundle:app.bundle})},'subtle')
       }
     },newer?'核对更新':'','go')
   }
 }
 el('small','只展示通过 haplink 记录的来源。更新前会检查版本、权限和签名。','helper')
}
function accessSheet(v){
 const pane=showPopup('助手权限')
 node(pane,'small','仅在你授权后，助手才能复用签名身份。收回许可后，仍可手动签装。')
 if(!data?.access?.length){
   note(pane,'暂无授权。首次签名时可选择「记住本应用的签名材料」，再来这里设置。','bot')
   return
 }
 for(const r of data.access){
   const item=node(pane,'div','','scopeRow')
   node(item,'h3',r.bundle);node(item,'small',(r.repo?r.repo.replace('https://github.com/',''):'本地原件')+'　·　'+r.version)
   node(item,'small',r.expired?'已过期':'有效至 '+new Date(r.expires*1000).toLocaleDateString())
   const label=node(item,'label','助手可执行的操作')
   const s=node(label,'select','','permissionSelect')
   for(const [value,title] of [['manual','关闭 · 仅手动'],['sign','仅允许签名'],['install','允许签名和安装']]){
     const option=node(s,'option',title);option.value=value;option.selected=value===r.scope
     if(r.expired&&value!=='manual')option.disabled=true
   }
   const later=node(item,'label','允许同源、同签、无新增权限的后续版本','consentRow')
   const updates=node(later,'input');updates.type='checkbox';updates.checked=!!r.updates;later.prepend(updates)
   const once=node(item,'label','15 分钟内允许一次同版重签','consentRow')
   const renewal=node(once,'input');renewal.type='checkbox';renewal.checked=!!r.resignUntil;once.prepend(renewal)
   const note=node(item,'small',r.resignUntil?'已授予一次重签，最晚 '+loginDate(r.resignUntil)+' 失效。':'仅在你明确要求重签时使用。仅限原来源、原文件和相同签名，普通安装仍会保留同版。')
   const b=control(item,'保存此应用的权限',()=>{
     popup.close()
     return go('set-scope',{id:r.id,scope:s.value,updates:updates.checked,resign:renewal.checked,revision:v.rev,confirm:true})
   },'subtle')
   const update=()=>{
     later.hidden=!r.repo||s.value==='manual'||r.expired
     if(later.hidden)updates.checked=false
     note.hidden=once.hidden=!r.repo||s.value!=='install'||r.expired
     if(once.hidden)renewal.checked=false
     b.disabled=r.scope===s.value&&!!r.updates===updates.checked&&!!r.resignUntil===renewal.checked
     b.textContent=s.value==='manual'?'撤回助手许可':'保存此应用的权限'
   }
   s.onchange=updates.onchange=renewal.onchange=update
   update()
 }
}
function identitySheet(v){
 const pane=showPopup('签名授权')
 node(pane,'small','华为调试证书可供多个应用使用。每个应用的授权会核对包名、权限和设备。')
 control(pane,v.sameSession?'查看调试证书':'登录并查看证书',()=>{popup.close();return go('account',{revision:v.rev})})
 node(pane,'h3','本机签名材料')
 if(!data?.access?.length){
   node(pane,'small','尚未为应用保存材料。签名时可勾选记住，或在安装包详情中展开「使用已有材料或离线验证」。','helper')
   return
 }
 node(pane,'small','移除本机记录会同时撤回助手许可。离线导入的密钥副本也会删除。已安装的应用和华为账号中的证书不受影响。')
 for(const r of data.access){
   const item=node(pane,'div','','scopeRow')
   node(item,'h3',r.bundle)
   node(item,'small',(r.repo?r.repo.replace('https://github.com/',''):'本地原件')+'　·　'+r.version)
   const info=r.kind==='imported'?'离线导入':r.kind==='compatible'?'兼容调试身份':'个人调试身份'
   node(item,'small',info+'　·　'+(r.expired?'已过期':'有效至 '+new Date(r.expires*1000).toLocaleDateString()))
   const b=control(item,'移除本机记录',()=>{
     if(!b.dataset.pending){b.dataset.pending='1';b.textContent='确认移除并撤回助手许可';return}
     popup.close();return go('forget-access',{id:r.id,revision:v.rev,confirm:true})
   },'text')
 }
}
function launchSheet(v){
 const pane=showPopup('大包签名准备')
 const state=data?.prepared
 if(data?.armed){
   note(pane,'已预约。请保存其他任务，15 分钟内完全退出 DSHM 并重新打开。','clock')
   control(pane,'取消下次准备',()=>{popup.close();return go('prepare-next',{confirm:true,enabled:false,revision:v.rev})},'subtle')
   return
 }
 if(state){
   const status={ready:'本次启动已准备好签名环境。',small:'当前环境仍偏小。请先释放设备运行内存。',workspace:'工作区无权限，请重新添加工作区。',unavailable:'本次准备未完成，请先检查工作区。'}
   node(pane,'p',status[state.state]||'本次未完成。')
   if(state.total)field(pane,'签名环境',state.total+' MiB')
   if(state.free)field(pane,'启动时可用',state.free+' MiB',state.state==='ready')
 }
 node(pane,'p','常规 HAP（包括 AMCL）默认直接签名，无需重启。只有兼容签名提示内存不足时，才需要为下一次启动准备环境。')
 node(pane,'small','只执行一次，15 分钟后失效。不登录、不签名、不操作其他应用。重启前请保存当前任务。','helper')
 control(pane,'仅下次启动准备',()=>{popup.close();return go('prepare-next',{confirm:true,enabled:true,revision:v.rev})},'','activity')
}
function settingPage(v){
 portButton.hidden=true
 if(v.removedAccess)note(box,'已移除本机记录并撤回助手许可。')
 const storageResult=data?.storageTest||v.storageTest
 if(storageResult==='armed')note(box,'测试记录已写入。请在 15 分钟内重启 DSHM，再到「我的」查看结果。','clock')
 if(storageResult==='passed')note(box,'重启后已读回加密测试记录并清理。开发者授权仍以华为核验为准。','check')
 if(storageResult==='unavailable')note(box,'本机存储自检没有通过。仍可用本次登录，已有登录记录未被更改。','alert')
 if(storageResult==='idle'&&v.storageTest==='idle')note(box,'已清理测试记录。','check')
 if(data?.armed)note(box,'已预约一次大包准备。保存任务，15 分钟内完全退出 DSHM 再打开。','clock')
 else if(v.changedLaunch==='disabled')note(box,'已取消下次大包准备。')
 else if(data?.prepared?.state==='ready')note(box,'大包签名环境已准备。启动时可用 '+data.prepared.free+' MiB。','check')
 else if(data?.prepared)note(box,'大包准备未完成。请在「运行自检 → 大包签名准备」查看原因。','alert')
 if(v.scopeChange)note(box,v.scopeChange==='manual'?'已撤回助手许可，仍可手动签装。':'已保存助手许可。')
 const saved=data?.access?.length||0
 const enabled=data?.access?.filter(r=>r.scope!=='manual'&&!r.expired).length||0
 accountCard(v)
 const deviceAndKeys=major(box,'设备与签名')
 const group=card(box,'group')
 opt(group,'wifi','无线调试',v.connected?'已连接本机':v.wireless?'本机端口 '+v.debugPort:'配置本机连接',openPort,'ice')
 opt(group,'key','签名授权',saved?'已记住 '+saved+' 个应用':'查看证书与应用授权',()=>identitySheet(v),'lilac')
 opt(group,'bot','助手权限',enabled?'已授权 '+enabled+' 个应用':'管理免确认签装的范围',()=>accessSheet(v),'mint')
 major(box,'支持')
 const info=card(box,'group')
 opt(info,'activity','运行自检','试签、验签与助手技能',()=>{
   const pane=showPopup('运行自检')
   node(pane,'small','常规 HAP 默认本机直签。可选原件试签并查看用时，不调用付费模型，不会安装应用。')
   control(pane,'检查 DeepSeek 技能',()=>{popup.close();return go('agent-check',{revision:v.rev})},'','bot')
   if(data)control(pane,'检查登录存储',()=>storageSheet(v),'subtle','shield')
   if(data)control(pane,'大包签名准备',()=>launchSheet(v),'subtle','package')
   const originals=data?.files?.filter(f=>!f.signed)||[]
   if(originals.length)control(pane,'用原件测试无界面签名',()=>{
     const pick=showPopup('选择要试签的原件')
     node(pick,'small','使用一次性测试身份，写入和核对临时副本后自动清理。不会登录或安装应用。')
     for(const f of originals)appRow(pick,f,f.version+'　·　'+mib(f.bytes),()=>{popup.close();return go('trial-copy',{id:f.id,revision:v.rev})},'试签','go')
   },'subtle','key')
   const signed=data?.files?.filter(f=>f.signed&&f.canVerify)||[]
   if(signed.length)control(pane,'用签名副本检查无界面流程',()=>{
     const pick=showPopup('选择要复核的副本')
     node(pick,'small','只检查助手能否从本机找回并验签，整个过程不调用模型、不申请材料、不安装。')
     for(const f of signed)appRow(pick,f,fileDetail(f),()=>{popup.close();return go('check-copy',{id:f.id,revision:v.rev})},'复核','go')
   },'subtle','shield')
   node(pane,'small','以下传输测试仅用于兼容引擎，普通直签无需运行。')
   control(pane,'测试 6 MiB 副本传输',()=>{popup.close();return go('transfer-check',{confirm:true,revision:v.rev})},'subtle','activity')
 },'ice')
 opt(info,'book','帮助与隐私','操作指南和本机数据说明',()=>{
   const pane=showPopup('帮助与隐私')
   node(pane,'h3','手动操作');node(pane,'p','在 DSHM 侧边栏打开 haplink，也可以从设置页打开。选择 HAP 文件或粘贴 GitHub 链接，核对后签名。手动流程无需调用模型。')
   node(pane,'h3','交给助手');node(pane,'p','发送 /haplink 安装，后面加上应用的 GitHub 链接。要求无界面时，仅在已授权范围内执行。')
   node(pane,'h3','本机数据');node(pane,'p','原件与已签副本保存在下载目录的 com.dshm.dshclient/HAP-Lab。已签副本含设备授权，请勿公开。密钥和受托许可由 DSHM 私有目录保护，请仅使用可信插件。')
   node(pane,'small','未勾选记住时，结束会话会退出本次登录。记住的账号和助手权限可分别撤回。')
 },'ice')
 control(box,'结束本次会话',()=>go('close'),'secondary')
 const leftHelp=el('div','','wideHelp')
 node(leftHelp,'h3','登录与签名分别管理')
 node(leftHelp,'p','记住登录只用于恢复开发者账号。允许助手签名或安装，需要逐个应用选择。')
 node(leftHelp,'small','保留原件和副本可以直接复核，退出登录不会卸载应用。')
 box.insertBefore(leftHelp,deviceAndKeys)
 columns(deviceAndKeys,'settingsLayout')
}
function paintLanding(v){
 box.className='flat';box.replaceChildren();setTitle(names[tab]);nav(tab)
 portButton.hidden=tab!=='library';steps.hidden=true;end.hidden=true
 if(tab==='settings')settingPage(v)
 else if(tab==='apps')appsPage(v)
 else libraryPage(v)
}
async function refresh(v){
 const stamp=++listEpoch
 try{
   const response=await fetch('/dashboard',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Amcl-Page':k},body:'{}'})
   if(!response.ok)throw Error('busy')
   const entry=await response.json()
   if(current!==v||entry.rev!==v.rev||stamp!==listEpoch)return
   data=entry
 }catch{
   if(current!==v||stamp!==listEpoch)return
   data={error:true}
 }
 if(current===v&&stamp===listEpoch)paintLanding(v)
}
function landing(v){
 const stale=!data||data.rev!==v.rev||data.error
 if(stale)data=null
 paintLanding(v)
 if(stale)void refresh(v)
}
function prepareFrame(v){
 main.dataset.view=v.state
 listEpoch++
 if(popup.open&&!uploading&&v.state!=='waiting')popup.close()
 nav(null);back.hidden=true;topAction.hidden=true;end.hidden=false
 heading.textContent='haplink'
 if(v.assisted)return
 steps.hidden=true
 if(v.state==='start'){landing(v);return true}
 if(v.state==='updates'){tab='apps';nav(tab);setTitle(names.apps);box.className='flat';appsPage(v,v.items);return true}
 if(inside&&!['closed','waiting','installing','install-verify','uncertain','review'].includes(v.state)){
   back.hidden=false;back.classList.add('exit');back.setAttribute('aria-label','返回 DSHM')
   back.replaceChildren(icon('back',24));back.onclick=()=>window.parent.postMessage('haplink-close',deskParent)
 }
 if(['selected','preflight','current'].includes(v.state)){
   selectionScreen(v)
   if(v.targets.length===1)columns(box.querySelector('.softNote,.recovery,.linkAction,details.advancedImport,.choiceBar'),'selectLayout')
   return true
 }
 if(v.state==='installed'){successScreen(v);columns(box.querySelector('.group'),'resultLayout');return true}
 if(['quick-review','teams','registered','files','failed','assets','checked','complete','exported','assistant-checked','transfer-checked','review'].includes(v.state)){
   setTitle(({teams:'开发者账号',registered:'选择设备',files:'本机文件',assets:'选择安装包','quick-review':'签名设置',failed:'操作未完成',complete:'签名结果',checked:'离线验证',exported:'签名副本',review:'调试材料'})[v.state]||'运行自检',true)
   if(v.state==='review')back.hidden=true
 }
}
function permissionChoices(v,container=box,offline=false){
 const memory=node(container,'label','记住本应用的签名材料','selectorLine')
 const remember=node(memory,'input');remember.type='checkbox';memory.prepend(remember)
 node(container,'small',offline?'默认只用一次。勾选后将个人密钥与应用授权加密保存在 DSHM 私有目录，不保存 P12 原件或口令。':'下次手动签装可复用，无需保持华为登录。','choiceHelp')
 const pane=node(container,'details','','preference')
 const summary=node(pane,'summary','助手权限 · 默认关闭')
 node(pane,'small','助手可在你发出指令后使用本机保存的材料。过期或新增权限会停止。')
 const label=node(pane,'label','允许的操作')
 const scope=node(label,'select','','permissionSelect')
 for(const [value,title] of [['','关闭'],['sign','仅允许签名'],['install','允许签名和安装']]){
   if(v.assisted==='sign'&&value==='install')continue
   const opt=node(scope,'option',title);opt.value=value
 }
 const later=node(pane,'label','允许同源、同签且无新增权限的后续版本','consentRow')
 const updates=node(later,'input');updates.type='checkbox';later.prepend(updates);later.hidden=true
 scope.onchange=()=>{
   later.hidden=!v.targets?.[0]?.source||!scope.value;if(later.hidden)updates.checked=false
   if(scope.value)remember.checked=true
   summary.textContent=scope.value==='install'?'助手权限 · 签名和安装':scope.value==='sign'?'助手权限 · 仅签名':'助手权限 · 默认关闭'
 }
 remember.onchange=()=>{if(!remember.checked){scope.value='';scope.onchange()}}
 node(pane,'small','启用时会记住本机材料，模型无法读取密钥。可在「我的 → 助手权限」撤回。')
 return ()=>({saveManual:remember.checked,assistantAccess:scope.value,assistantUpdates:!!scope.value&&updates.checked})
}
function connectionTime(v){
 const d=v.linkStatus
 if(!Number.isSafeInteger(d?.confirmed)||d.confirmed<0)return
 el('small',(d.reused?'已复用本机连接 · 首次连接 ':'已确认本机信任 · ')+(d.confirmed/1000).toFixed(1)+' 秒'+(d.attempt>1?'（重连后）':''),'helper')
}
function timing(v){
 const perf=v.performance||v.copy||v.rows?.[0]
 if(!Number.isSafeInteger(perf?.elapsed)||!['direct','compat'].includes(perf.method))return
 el('small',(perf.method==='direct'?'本机直签':'兼容签名')+' · 签名与校验 '+(perf.elapsed/1000).toFixed(2)+' 秒','timing')
}
function statusNote(v){
 timing(v)
 if(v.saveLoginFailed)el('p','签名成功，但未能保留开发者登录。可在「我的」重新选择。','warn')
 else if(v.loginInfo?.saved&&v.sameSession)el('small',v.restoredLogin?'已核验并复用本机登录。':'已记住开发者登录，可在「我的」清除。','helper')
 if(v.permissionSaved)el('p','已保存本应用的助手许可，可在「我的」中撤回。','result-ok')
 else if(v.manualSaved)el('p','已记住本机材料。下次可手动签装，助手权限保持关闭。','result-ok')
 if(v.rememberFailure)el('p','本次签名已完成，未能保存本机材料或助手许可。离线复用需要只含一个匹配私钥的个人备份。','warn')
}
function selectionScreen(v){
 const t=v.targets[0],one=v.targets.length===1
 const same=!!v.deviceVerified||v.status?.present&&v.status.code===t?.code&&v.status.version===t?.version
 setTitle(same?'本机已有此版本':v.upgrade?'核对更新':'核对应用',true)
 box.className='flow'
 for(const target of v.targets){
   const panel=card(box,'focusCard')
   appInfo(target,true,panel)
 }
 if(v.upgrade){
   note(box,'上次安装 '+v.upgrade.version+'，本次 '+t.version,'update')
   if(v.upgrade.added.length)el('p','新增权限  '+v.upgrade.added.join('、'),'warn')
 }
 const reconnectOnly=!v.deviceVerified&&v.wireless&&one&&(v.promptEnded||['HDC_TIMEOUT','HDC_DISCONNECTED','ECONNRESET','EPIPE','connection-silent','ECONNREFUSED'].includes(v.error))
 if(reconnectOnly){
   const issue=card(box,'recovery')
   node(issue,'h2',v.promptEnded?'本次信任请求已结束':'本机尚未连接')
   node(issue,'p',v.message)
   node(issue,'small','已保留原件。这一步只检查已安装的版本，不安装应用。')
   if(!['ECONNREFUSED','connection-silent'].includes(v.error))control(issue,v.promptEnded?'重新请求信任':'重新连接并检查本机',()=>go('preflight',{revision:v.rev,confirm:true}),'','update')
   if(v.promptEnded){
     control(issue,'回到安装包列表',()=>navigateHome(),'secondary','back')
     return
   }
   control(issue,'核对无线调试端口',openPort,'secondary','wifi')
 }else if(v.message)el('p',v.message,'warn')
 if(v.status||v.recordedVersion){
   const info=card(box,'group')
   if(v.status)field(info,'本机 API '+v.status.sdk,v.status.present?'已安装 '+v.status.version:'尚未安装',true)
   if(v.recordedVersion)field(info,'上次安装版本',v.recordedVersion)
   if(v.deviceVerified)field(info,'签名身份','已核实',true)
   else if(v.recordedVersion&&!v.status)node(info,'small','此版本与历史记录相同。可继续核对本机实际安装状态。','helper')
 }
 if(!one){
   note(box,'已选择 '+v.targets.length+' 个应用。批量离线验证不会申请证书或提交安装。')
   control(box,'开始离线验证',()=>go('offline',{revision:v.rev,confirm:true}))
   return
 }
 major(box,'签名设置')
 const settings=card(box,'group')
 field(settings,'目标设备',v.connected?'本机已连接':v.wireless?'当前设备':'仅签名或设置端口',!!v.connected)
 field(settings,'签名身份',v.localScope?'已有本机授权':v.sameSession?'本次已登录':v.loginInfo?.saved?'已记住，签名前核验':'签名前自动匹配',!!v.sameSession||!!v.localScope)
 field(settings,'签名副本',v.resumable?.length?'可复核 '+v.resumable.length+' 份':'暂无匹配副本',!!v.resumable?.length)
 if(!same&&!v.deviceVerified&&v.resumable?.length){
   control(box,'核对已有副本并继续',()=>go('reopen',{revision:v.rev,index:0}),'subtle','shield')
   if(v.resumable.length>1){
     const variants=more('选择其他签名副本')
     v.resumable.slice(1).forEach((s,i)=>control(variants,'核对副本 '+s.slice(-19,-11),()=>go('reopen',{revision:v.rev,index:i+1}),'secondary'))
   }
 }
 if(!same&&!v.deviceVerified)note(box,v.localScope?'使用已授权的本机签名身份。覆盖更新只允许同签，不会卸载。':'保留原始安装包。覆盖安装前会核实版本和签名身份。')
 const prepare=intent=>{
   if(intent==='install'&&!v.wireless){openPort();return}
   if(v.localScope)
     return go('local-use',{revision:v.rev,intent,confirm:true})
   return go('login',{revision:v.rev,manualGoal:intent})
 }
 if(!v.status&&!v.deviceVerified&&!reconnectOnly&&v.wireless)control(box,'检查本机安装条件',()=>go('preflight',{revision:v.rev,confirm:true}),'secondary linkAction','phone')
 if(v.localScope)control(box,'改用其他签名身份',()=>go('login',{revision:v.rev,manualGoal:v.wireless?'install':'sign'}),'secondary linkAction')
 if(['selected','current','preflight'].includes(v.state)){
   const advanced=more('使用已有材料或离线验证')
   node(advanced,'small','只验证签名时使用临时身份，结果不会进入安装流程。')
   control(advanced,'离线验证签名',()=>go('offline',{confirm:true,revision:v.rev}),'subtle')
   importForm(v);advanced.append(box.lastElementChild)
 }
 const actions=el('div','','choiceBar')
 if(v.status||v.deviceVerified)connectionTime(v)
 if(same||v.recordedVersion)control(actions,'保留当前版本',()=>navigateHome())
 else control(actions,v.wireless?'签名并安装':'设置端口并准备安装',()=>prepare('install'),'','download')
 control(actions,'仅签名并导出',()=>prepare('sign'),'subtle','key')
}
function configureTeam(v,select){
 if(!v.targets.length){
   const persist=loginChoice(v)
   control(box,'使用此团队',()=>go('use-team',{index:Number(select.value),revision:v.rev,saveLogin:persist()}),'','check')
   return true
 }
 if(!v.manualGoal||v.message||v.records||v.teams.length!==1)return false
 const name=v.manualGoal==='sign'?'registered':'quick'
 if(name==='quick'&&!v.wireless)return false
 if(pendingChoice===v.rev)return true
 pendingChoice=v.rev
 el('small',name==='quick'?'正在自动匹配本机和调试身份…':'正在查找已登记的设备…','tip')
 setTimeout(()=>{if(current===v&&!closed)void go(name,{index:v.teams[0].index,revision:v.rev})},350)
 return true
}
function successScreen(v){
 setTitle('安装结果',true)
 box.className='flow'
 const done=el('div','','celebrate')
 node(done,'div','','outcome').append(icon('checks',39))
 node(done,'h2',v.result.mode==='update'?'更新成功':'安装成功')
 const t=v.targets[0]
 node(done,'p',projectName(t)+' '+v.result.version+' 已安装到本机')
 const result=card(box,'group')
 field(result,'包名',t.bundle)
 field(result,'签名身份','已核实',true)
 if(v.result.tracked)field(result,'更新来源',t.source.repo.replace('https://github.com/',''))
 if(v.result.recovered)note(box,'已从系统核实结果，没有再次提交安装。')
 connectionTime(v)
 if(v.result.tracked)note(box,'下次可以在「应用」里检查更新。安装记录仅保存在这台设备上。','update')
 if(!v.result.cleanup)el('p','系统临时安装文件清理尚未确认。','warn')
 statusNote(v)
 const actions=el('div','','choiceBar')
 if(v.result.tracked)control(actions,'查看我的应用',()=>navigateHome('apps'),'','grid')
 control(actions,'继续签装',()=>navigateHome(),v.result.tracked?'subtle':'')
}
function manualProgress(v){
 const currentPhase=v.state
 const waitTrust=['authorization','trust-pending','reconnecting','socket','foreground','connection-preparing'].includes(currentPhase)
 const phaseList=[
 ['resolving','downloading','download-switch','importing','scanning','engine-download','access-check'],
 ['checking','runtime-check','unlock','cert-lookup','cert-request','cert-verify','device','device-lookup','device-register','profile-request','profile-download','profile-verify','saving','compat-download','compat-check','preparing','staging','protecting','signing','resume-check'],
 ['exporting','export-verified','clean'],
 ['install-preflight','install-copy','installing','install-verify']
 ]
 const pos=phaseList.findIndex(l=>l.includes(currentPhase))
 if(pos<0||waitTrust||!v.targets?.length)return false
 setTitle('签装进度')
 box.className='flow'
 appInfo(v.targets[0],false)
 const status=card()
 const row=node(status,'div','','pair')
 node(row,'h2',labels[currentPhase]||'处理中','progressTitle')
 if(v.progress){
   const {completed,total}=v.progress
   node(row,'b',Math.floor(completed*100/total)+'%','meterNumber')
   const p=node(status,'progress');p.max=total;p.value=completed;p.setAttribute('aria-label','已传输')
   node(status,'small',mib(completed)+' / '+mib(total))
 }else{
   node(row,'span','','spin')
   node(status,'small','','time tip').id='elapsed'
 }
 const stages=card(box,'group track')
 const names=['核对原件','准备授权与签名','保存签名副本','安装到本机']
 if(v.manualGoal==='sign'||v.manualGoal==='offline'||v.state==='resume-check')names.pop()
 if(v.manualGoal==='offline'){names[1]='使用临时身份签名';names[2]='验签并清理测试副本'}
 const descriptions=['核对来源、包名和权限','检查证书和应用授权','写入后复核完整摘要','查询系统实际安装状态']
 if(v.manualGoal==='offline'){descriptions[1]='不登录、不占用证书名额';descriptions[2]='不保留测试签名包'}
 names.forEach((label,index)=>{
   const s=node(stages,'div','','stage'+(index===pos?' active':''))
   const tile=node(s,'span','','tile '+(index<pos?'mint':index===pos?'ice':'idle'))
   if(index===pos)node(tile,'span','','spin')
   else tile.append(icon(index<pos?'check':'circle',18))
   const body=node(s,'div')
   node(body,'b',label);node(body,'small',index>pos?'等待前序步骤完成':descriptions[index])
 })
 el('small','请让 DSHM 保持在前台，完成后会自动核实结果。','helper')
 if(!inside){const back=el('a','返回 DSHM','action');back.href='dsh://open'}
 columns(stages,'progressLayout')
 return true
}
`
