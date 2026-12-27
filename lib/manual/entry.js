import {savedPort} from '../agent/policy.js'

// 本地命令是独立的宿主入口。它从不调用 followup、发送消息或构造模型提示。
export function manualEntry(ctx,{start,active,running,exists,open,signal,portFor=savedPort}){
  let preparing
  async function panel(parent=''){
    if(signal.aborted)throw Error('closed')
    if(running())throw Error('busy')
    const previous=active()
    if(previous&&previous===exists()){
      if(!previous.canRetire)throw Error('busy')
      previous.close()
    }
    // 会话在应用内与系统浏览器间不能共享 sessionStorage。只重建未登录的空白首页，
    // 已选文件、授权中的任务与待验收的安装始终保留给原页面。
    const old=active()
    if(old?.pageClaimed&&old.idlePanel&&(!parent||old.parentOrigin!==parent))old.close()
    if(active()){
      if(!active().webPort||active().pageClaimed&&!!parent!==!!active().parentOrigin)throw Error('busy')
      if(parent&&active().embed?.(parent)===false)throw Error('busy')
      return 'http://127.0.0.1:'+active().webPort+'/'
    }
    if(!preparing)preparing=Promise.resolve(portFor()).then(port=>start(port)).finally(()=>{preparing=null})
    const url=await preparing
    if(parent&&active()?.embed?.(parent)===false)throw Error('busy')
    return url
  }
  function command(scope){
    scope.commands.register({
      definitionId:'dsh-haplink/hapdesk',name:'hapdesk',description:'打开 HapLink 手动签装，选择本机 HAP 或链接，不调用模型',
      recordInput:false,
      async handler(invocation){
        if(invocation.rawInput?.trim())return {kind:'error',text:'单独输入 /hapdesk 打开手动签装，文件和链接在面板中选择。'}
        try{
          const url=await panel()
          const existing=active()?.pageClaimed
          const opened=!existing&&await open(ctx,url,signal,{signal:invocation.signal,agent:invocation.agent})
          return {kind:'success',text:(existing?'请回到原来的 HapLink 标签页。':opened?'已打开 HapLink 手动签装。':'请在本机浏览器中打开 HapLink。')+' '+url}
        }catch(e){
          return {kind:'error',text:e.message==='busy'?'已有签装任务正在运行，请先完成当前任务。':'手动面板启动失败，请确认 DSHM 正在手机上运行。'}
        }
      }
    })
  }
  if(typeof ctx.inject==='function')ctx.inject(['commands'],command)
  else if(ctx.commands?.register)command(ctx)
  return panel
}

// 设置页仅可请求本机面板入口，不能代理面板操作。由 DSHM 先检查宿主鉴权。
export function checkPanelRoute(ctx,panel){
  if(typeof ctx.inject!=='function')return
  ctx.inject(['webServer'],scope=>{
    scope.webServer.register({kind:'exact',path:'/haplink/manual',auth:'required',
      async handler(req,res){
        const respond=(code,body)=>{
          res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
            'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
          res.end(JSON.stringify(body))
        }
        const host=req.headers.host||''
        if(!/^127\.0\.0\.1:\d{4,5}$/.test(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
           req.headers.origin!=='http://'+host||req.method!=='POST'||req.headers['x-haplink-intent']!=='manual'||
           req.headers['content-type']!=='application/json'||
           (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return respond(403,{ok:false})
        try{
          let body=''
          for await(const bytes of req){body+=bytes.toString();if(body.length>32)return respond(413,{ok:false})}
          if(!['{}','{"embed":true}'].includes(body))return respond(400,{ok:false})
          const embedded=body!=='{}'
          const url=await panel(embedded?'http://'+host:'')
          if(!/^http:\/\/127\.0\.0\.1:\d{4,5}\/$/.test(url))return respond(503,{ok:false})
          respond(200,{ok:true,url})
        }catch(e){respond(e.message==='busy'?409:503,{ok:false})}
      }
    })
  })
}
