// 账号登录、记住本应用材料、助手权限是三个不同范围。每个选择都在本机页面由本人做出。
export const accountView=String.raw`
function loginDate(until){
 const d=new Date(until)
 return (d.getMonth()+1)+' 月 '+d.getDate()+' 日 '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')
}
function loginLabel(v){
 if(v.loginInfo?.unavailable)return '记录暂不可用'
 if(v.loginInfo?.saved)return v.sameSession?'已登录 · 已记住':'已记住 · 使用时核验'
 return v.sameSession?'已登录 · 仅本次':'登录后自动匹配签名身份'
}
function loginChoice(v,parent=box){
 if(!v.loginInfo||v.loginInfo.saved||v.loginInfo.unavailable)return ()=>false
 const holder=node(parent,'label','','keepLogin')
 const text=node(holder,'span','','grow')
 node(text,'b','在本机记住华为登录')
 node(text,'small','最长 7 天。重新打开时向华为核验，授权可提前失效。')
 const input=node(holder,'input','','toggle')
 input.type='checkbox';input.setAttribute('role','switch');input.setAttribute('aria-label','在本机记住华为登录')
 const about=node(parent,'details','','loginDetail')
 node(about,'summary','登录信息如何保存')
 node(about,'small','开发者授权加密保存在 DSHM 的私有目录。密钥也受同一应用沙箱保护，仅在可信设备与插件环境中启用。不会保存密码或验证码，不会自动开启助手权限。')
 return ()=>input.checked
}
function storageSheet(v){
 const p=showPopup('检查登录存储')
 const armed=data?.storageTest==='armed'
 node(p,'p',armed?'测试记录已就绪。重启 DSHM 后，在「我的」查看结果。':'用一次性随机数据测试重启后能否读回加密记录。不会登录或访问华为服务，也不会更改已有登录和助手权限。')
 node(p,'small','请先保存其他任务，在 15 分钟内完全退出并重开 DSHM。再次进入工作台会自动清理这条测试记录。')
 control(p,armed?'取消并清理测试记录':'写入测试记录',()=>{
   popup.close()
   return go('storage-test',{enabled:!armed,confirm:true,revision:v.rev})
 },'','shield')
 control(p,'返回',()=>popup.close(),'secondary')
}
function accountCard(v){
 const info=v.loginInfo||{}
 const wrap=card(box,'profileCard')
 const action=control(wrap,'',()=>info.unavailable?confirmSignOut(v):go('account',{revision:v.rev}),'profileRow')
 const picture=node(action,'span','','accountSymbol');picture.append(icon('person',27))
 const name=node(action,'span','','grow')
 node(name,'b','华为开发者账号')
 node(name,'small',loginLabel(v),v.sameSession?'connectedText':'')
 action.append(icon('next',17))
 if(v.accountError)node(wrap,'p',v.accountError,'warn')
 if(v.saveLoginFailed)node(wrap,'p','本次登录可用，但未能留存。请检查 DSHM 私有存储。','warn')
 if(info.saved)node(wrap,'small','本机保留至 '+loginDate(info.until)+'。华为授权到期时需要重新登录。','loginUntil')
 if(info.unavailable)node(wrap,'small','记录无法核验。可以仅清除登录记录，签名材料不受影响。','loginUntil')
 if(v.sameSession&&!info.saved&&!info.unavailable){
   control(wrap,'记住登录',()=>{
     const p=showPopup('在本机记住登录')
     node(p,'p','下次签名时自动核验原账号和团队。最多保留 7 天，华为授权可能提前失效。')
     node(p,'small','开发者授权与加密密钥保存在 DSHM 私有目录。不保存密码或验证码，不新增助手权限。')
     control(p,'确认记住 7 天',()=>{popup.close();return go('remember-login',{revision:v.rev,confirm:true})},'','check')
     control(p,'仅本次使用',()=>popup.close(),'secondary')
   },'subtle','shield')
 }
 if(v.sameSession||info.saved||info.unavailable){
   const label=info.unavailable?'清除登录记录':info.saved?'退出并清除登录':'退出本次登录'
   control(wrap,label,()=>info.saved||info.unavailable?confirmSignOut(v):go('signout',{revision:v.rev}),'text logout')
 }
}
function confirmSignOut(v){
 const p=showPopup('清除本机登录？')
 node(p,'p','这会退出 haplink 的开发者登录，并删除本机保存的登录记录。')
 node(p,'small','已安装应用、签名材料和单独授予的助手权限不受影响。可在「助手权限」中另行撤回。')
 control(p,'退出并清除',()=>{popup.close();return go('signout',{revision:v.rev,confirm:true})},'destructive')
 control(p,'取消',()=>popup.close(),'secondary')
}
function savedLoginScreen(v){
 const retry=v.state==='login-unavailable',blocked=v.error==='login-store'
 setTitle('开发者账号',true)
 outcome(retry?'clock':'person',retry)
 el('h2',retry?'登录暂时无法核验':'需要重新登录')
 el('p',v.message,retry?'warn':'notice')
 if(retry&&!blocked)button('重新核验',()=>go('check-login',{revision:v.rev}))
 if(!retry)button('前往华为登录',()=>go('login',{revision:v.rev}))
 if(retry||!v.accountOnly)control(box,'返回我的',()=>navigateHome('settings'),'secondary')
}
`
