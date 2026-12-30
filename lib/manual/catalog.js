// 展示层只使用页面会话可见的预览编号。列表按可见区域取图，最多并行三张。
// 画布只保留缩略图，避免滚动长列表时长期持有所有原始图层。
export const catalogView=String.raw`
const thumbs=new Map(),inFlight=new Map(),queue=[]
let work=0,query='',searching=false
const availableKey=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
async function previewIcon(key){
 if(thumbs.has(key)){
   const value=thumbs.get(key);thumbs.delete(key);thumbs.set(key,value)
   return value
 }
 if(inFlight.has(key))return inFlight.get(key)
 const load=(async()=>{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9500)
   try{
     const response=await fetch('/artwork',{method:'POST',headers:{'Content-Type':'application/json','X-Amcl-Page':k},
       body:JSON.stringify({key}),cache:'no-store',signal:controller.signal})
     if(!response.ok)return ''
     const {layers}=await response.json()
     if(!Array.isArray(layers)||!layers.length||layers.length>2)return ''
     const canvas=document.createElement('canvas');canvas.width=canvas.height=144
     const ctx=canvas.getContext('2d')
     if(!ctx)return ''
     ctx.imageSmoothingQuality='high'
     for(const [i,source]of layers.entries()){
       if(i===0&&layers.length===2&&/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(source.color)){
         ctx.fillStyle=source.color;ctx.fillRect(0,0,144,144);continue
       }
       if(typeof source.src!=='string'||!/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/.test(source.src))return ''
       const im=new Image()
       im.decoding='async';im.src=source.src
       await im.decode()
       if(!im.naturalWidth||!im.naturalHeight||im.naturalWidth>2048||im.naturalHeight>2048)return ''
       const scale=144/Math.max(im.naturalWidth,im.naturalHeight)
       const width=im.naturalWidth*scale,height=im.naturalHeight*scale
       ctx.drawImage(im,(144-width)/2,(144-height)/2,width,height)
     }
     const value=canvas.toDataURL('image/png')
     if(!value.startsWith('data:image/png;base64,'))return ''
     if(thumbs.size>=48)thumbs.delete(thumbs.keys().next().value)
     thumbs.set(key,value)
     return value
   }finally{clearTimeout(timer)}
 })()
 inFlight.set(key,load)
 try{return await load}finally{inFlight.delete(key)}
}
function pump(){
 while(work<3&&queue.length){
   const target=queue.shift()
   if(!target.isConnected)continue
   work++
   void previewIcon(target.dataset.art).then(src=>{
     if(!target.isConnected||!src)return
     const image=new Image();image.alt='';image.src=src
     target.replaceChildren(image);target.classList.add('ready')
   }).catch(()=>{}).finally(()=>{work--;pump()})
 }
}
const showArtwork=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{
 for(const e of entries){
   if(!e.isIntersecting)continue
   showArtwork.unobserve(e.target);queue.push(e.target)
 }
 pump()
},{rootMargin:'180px 0px'}):null
// 页面会按阶段重绘。还未滚入视区的图标也要解除观察，避免保留旧列表及事件闭包。
if(showArtwork)new MutationObserver(changes=>{
 for(const change of changes)for(const removed of change.removedNodes){
   if(removed.nodeType!==1||removed.isConnected)continue
   if(removed.matches('.appArt'))showArtwork.unobserve(removed)
   for(const item of removed.querySelectorAll('.appArt'))showArtwork.unobserve(item)
 }
}).observe(main,{childList:true,subtree:true})
function badge(parent,item,big=false){
 const target=node(parent,'span','','badge appArt'+(big?' large':''))
 target.setAttribute('aria-hidden','true')
 const name=projectName(item)
 const letter=Array.from(name===item.bundle?name.split('.').pop():name)[0]
 if(letter&&/[\p{L}\p{N}]/u.test(letter))target.textContent=letter.toUpperCase()
 else target.append(icon('package',big?27:22))
 if(availableKey(item.artKey)){
   target.dataset.art=item.artKey
   if(showArtwork)showArtwork.observe(target)
   else{queue.push(target);queueMicrotask(pump)}
 }
 return target
}
function identified(item){
 const known=data?.apps?.find(a=>a.bundle===item.bundle&&a.version===item.version&&a.artKey)
 const local=data?.files?.find(f=>!f.signed&&f.bundle===item.bundle&&f.version===item.version)
 const match=known||local
 return {...item,title:item.title||match?.title,artKey:item.artKey||match?.artKey}
}
function appLabel(parent,item,detail,full=false){
 const text=node(parent,'span','','grow appLabel')
 const title=projectName(item)
 node(text,'span',title,'name')
 if(item.bundle&&item.bundle!==title){
   const id=node(text,'small',item.bundle,'bundleLabel'+(full?' wrap':''))
   id.title=item.bundle
 }
 if(detail)node(text,'small',detail,'itemMeta')
 return text
}
function packageCopy(head,info,value){
 if(!/^[A-Za-z][\w]*(?:\.[\w]+)+$/.test(value)||value.length>128)return
 const target=info.querySelector('.bundleLabel')||info.querySelector('.name')
 const msg=node(info,'small','','copyStatus')
 msg.setAttribute('role','status')
 const button=control(head,'',async()=>{
   let ok=false
   // 只在本机点击事件里写入这一条公开包名。不读剪贴板，不向宿主开放通用写入通道。
   if(!inside&&navigator.clipboard?.writeText)try{await navigator.clipboard.writeText(value);ok=true}catch{}
   if(!ok)try{
     const selection=window.getSelection(),range=document.createRange()
     range.selectNodeContents(target);selection.removeAllRanges();selection.addRange(range)
     if(typeof document.execCommand==='function')ok=document.execCommand('copy')
     if(ok)selection.removeAllRanges()
   }catch{}
   msg.textContent=ok?'包名已复制':'请长按上方包名复制'
   button.replaceChildren(icon(ok?'check':'clipboard',19))
   setTimeout(()=>{msg.textContent='';button.replaceChildren(icon('clipboard',19))},2300)
 },'copyName')
 button.setAttribute('aria-label','复制包名');button.title='复制包名';button.append(icon('clipboard',19))
}
function appSummary(parent,item,detail='',copy=false){
 const head=node(parent,'div','','app summaryApp')
 badge(head,item,true)
 const info=appLabel(head,item,detail,true)
 if(copy&&item.bundle)packageCopy(head,info,item.bundle)
 return head
}
function appRow(parent,item,detail,fn,chip='',tone=''){
 const r=control(parent,'',fn,'itemRow')
 badge(r,item)
 appLabel(r,item,detail)
 if(chip)node(r,'span',chip,'chip '+tone)
 r.append(icon('next',16))
 return r
}
function stamp(ms){
 const d=new Date(ms)
 if(!ms||!Number.isFinite(d.getTime()))return ''
 const num=n=>String(n).padStart(2,'0')
 return (d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'/')+(d.getMonth()+1)+'/'+d.getDate()+' '+num(d.getHours())+':'+num(d.getMinutes())
}
function chooseFile(v,file){
 if(popup.open)popup.close()
 return go('local-file',{id:file.id,revision:v.rev})
}
function fileRef(file){return file.reference||file.id.slice(0,8)}
function distinguishing(item,all){
 const same=all.filter(x=>x?.bundle===item.bundle&&x.version===item.version&&x.code===item.code&&x.signed===item.signed)
 return same.length>1?stamp(item.modified)+'  ·  文件编号 '+fileRef(item):''
}
function diagnosticRows(parent,files,action,label,v){
 const list=node(parent,'div','','diagnosticRows')
 for(const file of files){
   const row=appRow(list,file,fileDetail(file),()=>{
     popup.close();return go(action,{id:file.id,revision:v.rev})
   },label,'go')
   const note=distinguishing(file,files)
   if(note)node(row.querySelector('.appLabel'),'small',note,'fileTag')
 }
}
function versionSheet(v,entries){
 const ref=entries.find(r=>!r.signed)||entries[0]
 const pane=showPopup('选择安装包')
 appSummary(pane,ref,ref.version+'  ·  '+entries.length+' 份文件',true)
 for(const signed of [false,true]){
   const items=entries.filter(x=>x.signed===signed)
   if(!items.length)continue
   node(pane,'h3',signed?'已签名副本':'未签名原件','groupTitle')
   const group=card(pane,'group copyRows')
   items.forEach((file,index)=>{
     const r=control(group,'',()=>chooseFile(v,file),'itemRow copyRow')
     const caption=signed?'签名副本':'原始安装包'
     node(r,'span','','tile '+(signed?'mint':'ice')).append(icon(signed?'shield':'package',20))
     const info=node(r,'span','','grow')
     node(info,'span',caption+(items.length>1?' '+(index+1):''),'name')
     node(info,'small',[mib(file.bytes),stamp(file.modified)].filter(Boolean).join('  ·  '))
     if(items.length>1)node(info,'small','文件编号 '+fileRef(file),'fileTag')
     if(signed&&!file.canVerify)node(info,'small',file.external?'仅供查看，无法复用外部签名':'缺少对应原件，请先导入原件','warn')
     else if(items.length>1&&!index)node(r,'span','最新','chip ok')
     r.append(icon('next',16))
     r.disabled=signed&&!file.canVerify
   })
 }
 if(entries.some(r=>r.signed&&r.canVerify))node(pane,'small','选择副本会先核对原件和签名，未经确认不会安装。','helper')
 control(pane,'取消',()=>popup.close(),'secondary')
}
function catalogRows(v,area,all){
 const searchKey=query.trim().toLowerCase()
 const visible=all.filter(t=>(filter==='all'||(filter==='signed')===t.signed)&&(!searchKey||
   [t.title,t.bundle,t.version].some(x=>x?.toLowerCase().includes(searchKey))))
 if(!visible.length){
   const empty=vacant(area,searchKey?'没有匹配的安装包':all.length?'这里还没有这类文件':'还没有安装包',
    searchKey?'换个应用名、包名或版本号试试。':all.length?'选择其他分类，或导入新的安装包。':'选择本机的 HAP，或从 GitHub 获取未签名安装包。',searchKey?'search':'package')
   if(!all.length)control(empty,'从 GitHub 获取',()=>linkSheet(v),'text')
   return
 }
 const groups=new Map()
 for(const t of visible){
   const key=JSON.stringify([t.bundle,t.version,t.code,t.module])
   if(!groups.has(key))groups.set(key,[])
   groups.get(key).push(t)
 }
 const list=card(area,'group libraryRows')
 for(const members of groups.values()){
   const t=members.find(r=>!r.signed)||members[0],multi=members.length>1
   const count=members.filter(x=>x.signed).length
   const detail=multi?[t.version,count<members.length?'原件 '+(members.length-count):'',count?'已签 '+count:''].filter(Boolean).join('  ·  '):fileDetail(t)
   const choose=multi||!t.canVerify
   const r=appRow(list,t,detail,()=>choose?versionSheet(v,members):chooseFile(v,t),
     multi?members.length+' 份':t.signed?'已签名':'未签名',!multi&&t.signed?'ok':'')
   if(choose)r.setAttribute('aria-haspopup','dialog')
 }
}

function libraryControls(area,v){
 const top=major(area,'安装包')
 if(!data){node(area,'small','正在读取本机安装包…','helper');return}
 if(data.error){
   const empty=vacant(area,'暂时读不到文件','请让 DSHM 保持在前台，再试一次。','alert')
   control(empty,'重新读取',()=>refresh(v),'text');return
 }
 const all=data.files
 const apps=new Set(all.map(f=>f.bundle)).size
 if(apps&&apps<all.length)node(top,'small',apps+' 个应用','totalApps')
 const tools=node(top,'span','','listTools')
 const toggle=control(tools,'',()=>{
   searching=!searching
   if(!searching)query=''
   search.hidden=!searching
   toggle.setAttribute('aria-expanded',String(searching))
   input.value=query;render()
   if(searching)input.focus()
 },'toolAction')
 toggle.append(icon('search',21));toggle.setAttribute('aria-label','搜索安装包');toggle.setAttribute('aria-expanded',String(searching))
 const refreshButton=control(tools,'',async()=>{
   refreshButton.setAttribute('aria-busy','true')
   try{await refresh(v)}finally{refreshButton.removeAttribute('aria-busy')}
 },'toolAction')
 refreshButton.append(icon('update',20));refreshButton.setAttribute('aria-label','刷新')
 const search=node(area,'div','','catalogSearch')
 search.hidden=!searching
 search.append(icon('search',18))
 const input=node(search,'input')
 input.type='search';input.placeholder='应用名、包名或版本号';input.value=query;input.maxLength=128
 input.autocomplete='off';input.setAttribute('aria-label','搜索应用名、包名或版本号')
 control(search,'取消',()=>toggle.click(),'text')
 input.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();toggle.click();toggle.focus()}})
 const filters=node(area,'div','','filters')
 filters.setAttribute('role','group');filters.setAttribute('aria-label','按签名状态筛选')
 const signed=all.filter(t=>t.signed).length
 for(const [value,caption,count]of [['all','全部',all.length],['unsigned','未签名',all.length-signed],['signed','已签名',signed]]){
   const b=control(filters,'',()=>{filter=value;render()})
   b.dataset.filter=value;b.setAttribute('aria-label',caption)
   b.setAttribute('aria-description',String(count)+' 份文件')
   node(b,'span',caption+'  '+count)
 }
 const results=node(area,'div','','libraryResult')
 function render(){
   for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
   results.replaceChildren();catalogRows(v,results,all)
 }
 input.addEventListener('input',()=>{query=input.value;render()})
 render()
 control(area,'本机文件与批量验证',()=>go('list'),'secondary','folder')
}
function chooseAsset(v,fn){
 chooseFrom(v.assets,'package',a=>a.name,a=>mib(a.size),a=>fn(v.assets.indexOf(a)))
}
function chooseFrom(rows,kind,label,sub,act){
 if(!rows.length)return
 const group=card(box,'group optionList')
 for(const x of rows){
   const r=control(group,'',()=>act(x),'itemRow')
   node(r,'span','','tile ice').append(icon(kind,21))
   const info=node(r,'span','','grow')
   node(info,'span',label(x),'name')
   if(sub)node(info,'small',sub(x))
   r.append(icon('next',16))
 }
}
function fileSelection(v){
 box.className='flow fileSelection'
 major(box,'选择未签名原件')
 el('small','选 1 个应用进入签装，或选 2 至 4 个不同的应用一起离线验证。','helper')
 const options=[]
 if(v.files.length){
   const list=card(box,'group picks')
   for(const [i,name] of v.files.entries()){
     const t=v.fileCards?.[i]
     const row=node(list,'label','','fileChoice')
     if(t){
       badge(row,t)
       const info=appLabel(row,t,t.version+' · '+mib(t.bytes))
       const reference=distinguishing(t,v.fileCards)
       if(reference)node(info,'small',reference,'fileTag')
       else if(!/^HapLink-[a-f0-9]{64}\.hap$/.test(name))node(info,'small',name,'filename')
     }else{
       node(row,'span','','tile ice').append(icon('package',22))
       const info=node(row,'span','','grow')
       node(info,'span',name,'name');node(info,'small','清单无法预览，核对后才能继续')
     }
     const check=node(row,'input')
     check.type='checkbox';check.value=i;check.onchange=validate
     options.push(check)
   }
 }else vacant(box,'没有可选的原件','请先从签装页导入未签名 HAP。已签名副本可在首页核对。')
 const hint=el('small','','helper');hint.setAttribute('role','status')
 const bar=el('div','','choiceBar')
 const selections=()=>options.filter(x=>x.checked).map(x=>Number(x.value))
 const next=options.length?control(bar,'核对所选应用',()=>{
   const indices=selections()
   if(validate())return go('select',{indices,revision:v.rev})
 }):null
 function validate(){
   const indices=selections()
   const groups=indices.map(i=>v.fileCards?.[i]?.bundle).filter(Boolean)
   const error=indices.length>4?'最多选择 4 个应用。':new Set(groups).size!==groups.length?'同一应用请只选一个版本。':''
   hint.textContent=error
   if(next){
     next.textContent='核对所选应用'+(indices.length?'（'+indices.length+'）':'')
     next.disabled=!indices.length||!!error
   }
   return !!indices.length&&!error
 }
 validate()
 control(bar,'刷新文件列表',()=>go('list'),'secondary','update')
}
`
