// 所有按钮都在用户的本机浏览器中，华为账号只在官方页面输入。无外部资源。
export function page(nonce) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AMCL · 开发者授权</title>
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
</style></head>
<body><main><header>AMCL LAB　/　手机调试</header><h1>为本机准备签名材料</h1>
<ol><li>1　华为授权</li><li>2　确认本机</li><li>3　申请材料</li></ol>
<article aria-live="polite" id="box">正在连接手机上的插件…</article>
<button class="secondary" id="cancel">结束本次会话</button>
<footer>仅用于 com.amcl.launcher 的开发调试。不会安装应用，不会删除或吊销已有证书。登录只在本次会话有效。</footer></main>
<script nonce="${nonce}">
const box=document.querySelector('#box'),end=document.querySelector('#cancel')
const store='amcl-session'
const k=sessionStorage.getItem(store)||Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
sessionStorage.setItem(store,k)
let last='',pending=false,closed=false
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
 const res=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Amcl-Page':k},
   cache:'no-store',body:JSON.stringify(args)})
 const v=await res.json()
 if(v.login){location.assign(v.login);return}
 if(res.status===403){error('请回到刚才发起授权的浏览器标签页。');return}
 if(v.state)draw(v)
}
function error(s){box.replaceChildren();el('h2','会话暂不可用');el('p',s);button('重新连接',()=>call('status'))}
async function go(action,args){
 try{await call(action,args)}catch{error('请返回 DSHM 查看插件状态，检查应用是否仍在运行。')}
}
const labels={inventory:'正在核对团队的证书记录',foreground:'请切回 DSHM 等待系统授权',device:'连接本机无线调试',socket:'等待设备信任',authorization:'请在系统弹窗中确认 AMCL-Lab',authorized:'正在读取本机调试标识',checking:'正在查询已有证书与设备',loginCheck:'正在核实华为开发者授权',unlock:'正在解锁本地材料',csr:'正在生成并自验证书请求','cert-lookup':'核实调试证书','cert-request':'正在申请调试证书','cert-verify':'正在核对证书公钥','device-lookup':'查询本机登记状态','device-register':'正在向所选团队注册本机','profile-request':'正在申请调试 Profile','profile-download':'正在下载调试 Profile','profile-verify':'核对签名、设备、证书、包名和权限',saving:'正在加密保存'}
function draw(v){
 if(typeof last==='number'&&last>=v.rev)return
 last=v.rev
 box.replaceChildren()
 document.querySelectorAll('li').forEach((x,i)=>x.classList.toggle('on',i<v.step))
 if(v.state==='start'){
   el('h2','登录华为开发者账号')
   el('p','接下来会打开华为官方 DevEco 授权页面。AMCL Lab 使用与 AMCL 相同的开发者登录流程，授权由本机插件接收。')
   el('p','请在官方页面完成登录。不要在对话里发送密码、验证码或授权链接。')
   el('small','此时不会申请证书或注册设备。若授权完成后仍在转圈，请切回 DSHM 等待几秒，再回到浏览器。')
   el('small','若回调页面停留，请在同一标签页重新打开 '+location.origin+'/，核对会话状态。')
   const b=button('前往华为授权',()=>go('login'))
   b.disabled=true
   const info=el('small','正在检查本机授权回调…')
   const ac=new AbortController()
   const timeout=setTimeout(()=>ac.abort(),8500)
   fetch('http://localhost:'+location.port+'/reach',{method:'POST',body:new URLSearchParams({probe:'1'}),credentials:'omit',signal:ac.signal})
     .then(r=>{if(!r.ok)throw Error();info.textContent='本机回调连通性检查通过';b.disabled=false})
     .catch(()=>{info.textContent='浏览器未完成回调预检。仍可尝试官方授权，若页面停留请切回 DSHM。';b.disabled=false})
     .finally(()=>clearTimeout(timeout))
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
   button('选择已登记设备并复用证书',()=>go('registered',{index:Number(select.value)}))
   el('small','此入口只为已登记设备和已有证书核对或申请调试 Profile，不能新增证书、注册设备或安装应用。')
   el('p','新设备请使用下方入口。按系统提示确认本机调试后，插件会读取本机 UDID 与团队设备记录比对。')
   el('small','点击后请切回 DSHM，保持它在前台等待系统弹窗。信任完成后再回到本页。')
   button('授权本机并检查现有材料',()=>go('inspect',{index:Number(select.value)}))
 }else if(v.state==='registered'){
   el('h2','选择已登记设备')
   el('p','请仅选择你管理的设备。核对设备名称及标识摘要。同名时请先确认归属。')
   for(const d of v.devices){
     el('div',d.label,'item')
     button('选择设备 · '+d.tag,()=>go('choose',{index:d.index,revision:v.rev}))
   }
 }else if(v.state==='review'){
   el('h2','请核对本次操作')
   el('p','团队 · '+v.team)
   el('p',v.only?'调试证书 · 仅复用已登记的证书，不新建证书':'调试证书 · '+(v.existing?'先解锁本机已有密钥，核实并复用匹配证书':'新建一张，使用一个调试证书名额'))
   el('small','当前团队返回 '+v.count+' 条证书记录，包含的类型和状态可能不同。可用调试名额以华为服务为准。')
   el('p','调试设备 · '+(v.deviceKnown?'已登记，将复用':'将向华为提交本机 UDID 并注册本机'))
   el('p','调试 Profile · 复用有效材料，缺少时为 AMCL 申请，包含 JIT 权限请求。')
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
   pick.onchange=()=>{retry.checked=false;retry.disabled=pick.value!=='-1';cb.checked=false}
   const agree=el('label',v.only?'确认复用所选证书和已登记设备，仅申请 AMCL 调试 Profile。':'我已确认团队、名额和本机注册，同意申请以上调试材料。')
   const cb=document.createElement('input');cb.type='checkbox';agree.prepend(cb)
   const note=el('small',v.message||'','warn')
   button('确认并准备调试材料',async()=>{
     if(!cb.checked){note.textContent='请先确认操作范围。';return}
     if(fields[0].value.length<12||!fields[0].value.trim()){note.textContent='口令至少需要 12 个字符。';return}
     if(fields[1] && fields[0].value!==fields[1].value){note.textContent='两次口令不一致。';return}
     const password=fields[0].value;fields.forEach(f=>f.value='')
     await go('submit',{password,confirm:true,revision:v.rev,retryAfterLimit:retry.checked,selected:Number(pick.value)})
   })
 }else if(v.state==='complete'){
   el('h2',v.profileOnly?'已验证已有证书的 Profile':'调试材料已就绪')
   if(v.profileOnly)el('p','插件未取得对应私钥。此 Profile 与原证书绑定，不能和插件独立生成的私钥配合签名。','warn')
   for(const [a,b] of [['调试证书',v.cert],['当前设备',v.device],['调试 Profile',v.profile]]){
     el('div',a+'　'+({created:'已新增',reused:'已复用',retrieved:'已取回'})[b],'item')
   }
   el('p','包名、设备、证书、有效期、CMS 签名与所需 ACL 已通过检查。')
   el('small','有效期至 '+new Date(v.expires*1000).toLocaleString()+'。本阶段没有安装 AMCL。')
 }else if(v.state==='failed'){
   el('h2','本次准备已暂停');el('p',v.message,'warn');el('small','已完成的云端操作不会自动撤销。请勿反复申请或删除已有证书。')
   if(v.retry)button('重新开始授权',()=>go('restart'))
 }else if(v.state==='closed'){
   closed=true;end.hidden=true;sessionStorage.removeItem(store);el('h2','会话已结束');el('p','可以关闭此页面。')
 }else{
   el('h2',labels[v.state]||'正在处理…');el('small','请保持手机联网。系统信任与登录操作需要你本人确认。')
 }
}
end.onclick=()=>go('close')
async function tick(){
 if(pending||closed)return
 pending=true
 try{await call('status')}catch{if(!last)error('请检查 DSHM 是否在运行。')}
 finally{pending=false}
}
tick();setInterval(tick,1300)
</script></body></html>`
}
