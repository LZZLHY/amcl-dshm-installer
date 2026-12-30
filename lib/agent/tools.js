import {setTimeout as pause} from 'node:timers/promises'
import {defineTool} from '@deepseek-ai/dsh-tools'
import {createFeed} from './feed.js'
import {savedPort,validPort} from './policy.js'
import {skill} from './skill.js'
import {source} from '../link/source.js'
import {parseVia} from '../link/alternate.js'

const output={schema:{type:'object',additionalProperties:false,properties:{text:{type:'string',required:true}}},
  render:(_args,v)=>[{type:'text',text:v.text}]}
const json=result=>({text:JSON.stringify(result)})
const stopped=(note,outcome='blocked')=>json({outcome,note,next:'stop'})
function parameters(args,allowed){
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!allowed.includes(k)))throw Error('unsupported-argument')
  return args
}
const ownerOf=exec=>exec?.agent?.session?.id??exec?.agent?.session??exec?.agent
const portArg={type:'integer',description:'通常省略，由插件读取 DSHM 本机端口。只可填用户给出的当前端口。'}
const pageKinds=new Set(['login','team','device','confirm','identity','copy'])
const routeArg={type:'string',description:'公开 HAP 的下载线路。auto 优先官方，慢或中断时自动切换。只用原站填 official。也可选 gh-proxy、ghfast、ghproxy、公开 HTTPS 代理根地址或同名文件的镜像直链。不能带认证、查询或片段。'}
const title=k=>({install:'准备签名安装',sign:'准备本机签名',inspect:'核对安装包',test_sign:'离线试签并验签'})[k]||'跟进签装任务'
export function present(_args,result){
  try{
    const value=JSON.parse(result.content.find(m=>m.type==='text').text)
    const notice=value.attention?.announce?value.attention:null
    return {card:'generic',title:notice?'需要你操作 · '+notice.title:'haplink · '+value.note,
      content:[{type:'text',text:[notice?'**'+notice.title+'**':value.note,notice?.action,
        value.app?[value.app.bundle,value.app.version].join('  ·  '):'',
        notice&&value.pageUrl?'[打开本机确认页]('+value.pageUrl+')':'',
        value.percent!==undefined?'已传输 '+value.percent+'%':'',
        value.next==='stop'&&value.signing?'签名与校验 '+(value.signing.elapsedMs/1000).toFixed(2)+' 秒':''].filter(Boolean).join('\n\n')}]}
  }catch{return undefined}
}

// 一个前台任务只交给发起它的 Harness 会话。模型收不到网页口令、凭据、团队名称或设备标识。
export function installAgentTools(ctx,{start,active,open,portFor=savedPort,signal}){
  let current,creating=false
  const mine=exec=>current&&current.owner===ownerOf(exec)
  function pending(){
    return !!current&&current.feed.snapshot().next!=='stop'
  }
  async function reply(task,exec,force=false){
    const {feed,service}=task
    const value=feed.snapshot()
    const kind=value.attention?.kind
    let url,opened
    if(feed.mode!=='headless'&&pageKinds.has(kind)&&!service.pageClaimed&&(!task.opened||force)){
      if(service.ensurePage)await service.ensurePage()
      const location='http://127.0.0.1:'+service.webPort+'/'
      if(!task.opening){
        task.opening=Promise.resolve().then(()=>open(ctx,location,signal,exec)).catch(()=>false)
          .finally(()=>{task.opening=null})
      }
      task.opened=true
      opened=await task.opening
      // 导航回执与首个本机 /status 可能前后到达。只等标签页认领，不读取浏览器内容。
      const until=Date.now()+1200
      while(!service.pageClaimed&&feed.snapshot().next!=='stop'&&Date.now()<until)
        await pause(60,undefined,{signal:exec.signal})
      if(!opened&&!service.pageClaimed)url=location
    }
    const view=feed.snapshot(true)
    if(feed.mode!=='headless'&&pageKinds.has(view.attention?.kind)){
      if(!service.pageClaimed&&task.opened&&!task.navigated&&!opened)url='http://127.0.0.1:'+service.webPort+'/'
      if(opened){task.navigated=true;task.openTime=Date.now()}
      if(!service.pageClaimed&&task.navigated&&Date.now()-task.openTime>10000&&!task.offeredLink){
        task.offeredLink=true
        url='http://127.0.0.1:'+service.webPort+'/'
        view.attention={...view.attention,id:view.attention.id+'-link',announce:true,title:'请打开本机确认页',action:'自动打开暂未完成，请点下方本机链接继续。'}
      }
      if(url&&!service.pageClaimed&&(view.attention.announce||force))view.pageUrl=url
      view.page=service.pageClaimed?'active':url?'open_link':task.navigated?'opened':'open_link'
    }
    if(view.next==='wait'){
      // 明确把下一次调用交给模型，避免把一次提醒或单次等待上限理解成任务终态。
      view.follow={tool:'haplink_follow',taskId:view.taskId,cursor:view.cursor,action:'wait',seconds:30}
    }else if(view.next==='retry_download'){
      view.follow={tool:'haplink_follow',taskId:view.taskId,cursor:view.cursor,action:'retry_download',via:view.suggestedVia,seconds:30}
    }
    return json(view)
  }
  ctx.tools.register(defineTool({
    name:'haplink_guide',description:'读取插件自带的 haplink 完整技能。缺少 skill 工具或技能目录尚未刷新时先调用一次，按指引自动推进。',parameters:{},output,
    async execute(){return {text:skill.content}},
    presentCall:()=>({card:'generic',kind:'read',title:'读取 haplink 签装步骤'})
  }))
  ctx.tools.register(defineTool({
    name:'haplink_run',
    description:'在当前鸿蒙设备上处理用户明确指定的 HAP。默认 auto 会优先无界面执行，仅在首次授权等必要步骤打开页面。指定 mode=headless 时全程禁止网页，缺授权返回 needs_setup，不能自行切换。已有 haplink 指令时直接执行，否则用 skill 加载。自动核对、匹配、复用、签装。收到 taskId 只用 haplink_follow 接续，出现 attention 时突出提醒当前一步。',
    guidance:{section:'tool:haplink',order:'TOOL_WORKFLOW',text:'用户请求在鸿蒙本机签装 HAP、安装 AMCL 或检查 haplink 更新时，已注入 haplink 指令时直接执行。没有指令时调用 skill({name:"haplink"})，不可用则读 haplink_guide。常规请求用 haplink_run 的 auto 模式及 haplink_follow。用户要求全程无界面时指定 headless，缺许可即停止。手动操作从 DSHM 侧边栏的 haplink 进入。下载慢或中断由插件先换线，next 为 retry_download 时直接按 follow 继续，或自行选择公开 HTTPS 镜像或 GitHub 代理作为 via，不换附件，不用询问。用户限制原站时用 via=official。attention.announce 为 true 时加粗提醒一次。next 为 wait 时，即使刚发出信任提醒，也要在本轮继续调用 haplink_follow 等回执，不要以提问或要求用户回复结束。仅当 next 是 ask_trust_again 时才等待用户明确要求重新连接。不得查看授权页或代点信任。'},
    parameters:{sameVersion:{type:'string',enum:['keep','resign'],description:'默认 keep，已装同版只核对。只有用户明确要求同版重新签装并在本机授予一次性许可时，才用 resign。必须使用 install 与 headless。'},
      url:{type:'string',required:true,description:'用户指定的 GitHub 仓库、发行页、HAP 链接或 haplink_status 返回的 local:编号。仅在用户指定 AMCL 时可传 AMCL。'},
      mode:{type:'string',enum:['auto','headless'],description:'headless 全程不启动 haplink 网页或浏览器。没有已验证的签名许可时返回 needs_setup。auto 允许转入首次登录和人工确认页。'},
      intent:{type:'string',enum:['install','sign','inspect','test_sign'],required:true,description:'安装或更新用 install，仅签名导出用 sign，仅核对原件用 inspect。明确要求离线试签用 test_sign，一次性测试身份，不保存、不登录、不安装。'},
      via:routeArg,port:portArg},output,timeoutMs:60000,
    async execute(input,exec={}){
      const {url,intent,port,mode='auto',sameVersion='keep',via='auto'}=parameters(input,['url','intent','port','mode','sameVersion','via'])
      const resign=sameVersion==='resign'
      if(!['keep','resign'].includes(sameVersion)||resign&&(intent!=='install'||mode!=='headless'))throw Error('unsupported-mode')
      if(!['headless','auto'].includes(mode))throw Error('unsupported-mode')
      if(!['install','sign','inspect','test_sign'].includes(intent))throw Error('unsupported-intent')
      try{
        signal.throwIfAborted()
        const owner=ownerOf(exec)
        if(!owner)return stopped('请从 DSHM 对话调用此工具。')
        if(port!==undefined&&!validPort(port))return stopped('本机调试端口无效，请留空或核对后再试。')
        const ref=/^local:[a-f0-9]{32}$/.test(url)?{project:url}:source(url)
        const route=parseVia(via)
        const key=JSON.stringify([mode,intent,sameVersion,ref.project.toLowerCase(),ref.tag,ref.asset,route])
        if(creating)return stopped('入口正在启动，请等本轮调用返回后继续。','busy')
        if(pending()){
          if(mine(exec)&&current.key===key)return reply(current,exec)
          return stopped('已有未完成的签装任务，已保留原任务。请先接续它。','busy')
        }
        if(active()&&active()!==current?.service)return stopped('已有手动签装页面，请先在原页完成或结束。','busy')
        creating=true
        try{
          const usePort=['inspect','test_sign'].includes(intent)?0:port??await portFor()
          const feed=createFeed(intent,intent==='test_sign'?'headless':mode,resign,route)
          let service
          if(feed.mode!=='headless'&&active()&&mine(exec)&&current.service===active()&&active().startNext?.(feed,url,usePort))service=current.service
          else{
            // 终态的无界面任务可能没有可返回的网页。新对话只能新建流程，不继承旧会话的登录和调试连接。
            if(active()?.canRetire===false)return stopped('已有操作尚未核实，不能直接开始另一次安装。请先核实上次结果。','busy')
            active()?.close()
            service=await start(usePort,url,feed)
          }
          current={feed,owner,key,service,port:usePort}
        }finally{creating=false}
        const task=current
        await task.feed.wait(0,9000,exec.signal)
        return reply(task,exec)
      }catch(e){
        if(exec.signal?.aborted)throw e
        return stopped(e.message==='link-source'?'请提供公开 GitHub 仓库、Release 或发行附件链接，也可直接指定 AMCL。':'未能开始本机任务，请检查 DSHM 设备运行环境。')
      }
    },
    presentCall:args=>({card:'generic',kind:'fetch',title:'haplink · '+title(args.intent)}),presentResult:present
  }))
  ctx.tools.register(defineTool({
    name:'haplink_follow',
    description:'只跟进同一对话的 haplink 任务。默认等待阶段变化或用户授权回执。始终使用最近的 taskId 和 cursor，不重开任务。只在 next 指示时恢复。不能用本工具批准签名、登录、选择团队或代点信任。',
    parameters:{taskId:{type:'string',required:true,description:'haplink_run 返回的任务编号。'},
      cursor:{type:'integer',required:true,description:'上一条结果的 cursor。'},
      action:{type:'string',enum:['wait','status','open','refresh_port','select_asset','retry_download','reconnect','request_trust','verify','cancel'],description:'默认 wait。只有 next 为 retry_download 时，自行选择等价下载线路，用原任务继续。只有用户明确要求重新连接，且返回了 ask_trust_again 或 mayReconnect=true 时才可用 request_trust。等待时间长或用户说已点过不能触发本操作。只有用户明确取消时才调用 cancel。'},
      via:routeArg,
      index:{type:'integer',description:'选择已列出的 HAP 附件编号，从 0 开始。'},
      port:portArg,seconds:{type:'integer',description:'等待 1–45 秒，默认 30 秒。'}},
    output,timeoutMs:75000,
    async execute(input,exec={}){
      const {taskId,cursor,action='wait',seconds=30,index,port,via}=parameters(input,['taskId','cursor','action','seconds','index','port','via'])
      if(!mine(exec)||taskId!==current.feed.id)return stopped('找不到本对话的这项任务。不要把其他任务的结果当成本次结果。','unknown')
      const task=current,{service,feed}=task
      const last=feed.snapshot()
      if(last.next==='stop'||cursor>last.cursor||cursor<1||cursor!==last.cursor&&!['wait','cancel'].includes(action))return reply(task,exec)
      if(!Number.isSafeInteger(seconds)||seconds<1||seconds>45)return stopped('等待时间应为 1 至 45 秒。')
      if(port!==undefined&&!validPort(port))return stopped('请提供有效的本机端口。')
      if(action==='status'||action==='open')return reply(task,exec,action==='open')
      try{
        const until=Date.now()+seconds*1000
        if(last.next==='refresh_port'&&['refresh_port','wait'].includes(action)){
          // 等待端口设置落盘。处理一次成功后即退出，不探测网络，不因模型重试而反复弹窗。
          while(!signal.aborted&&Date.now()<until&&feed.snapshot().cursor===last.cursor){
            const chosen=port??await portFor()
            if(validPort(chosen)&&(chosen!==task.port||port!==undefined)){
              if(await service.follow('refresh_port',{cursor:last.cursor,port:chosen})){
                task.port=chosen
                break
              }
            }
            if(port!==undefined)break
            await pause(Math.min(2000,Math.max(0,until-Date.now())),undefined,{signal:exec.signal})
          }
        }else if(last.next==='retry_download'&&action==='wait'&&cursor===last.cursor){
          if(!await service.follow('retry_download',{cursor}))return reply(task,exec)
        }else if(action!=='wait'){
          if(!await service.follow(action,{cursor,index,...(action==='retry_download'?{via}:{})}))return reply(task,exec)
          if(action==='cancel')return reply(task,exec)
        }
        let progress=await feed.wait(cursor,Math.max(0,until-Date.now()),exec.signal)
        // 收到信任后通常会立刻完成设备/版本核验。合并这些无需人参与的阶段，
        // 仍受同一次工具调用的等待预算控制，出现下一项必要操作则立即交回。
        while(progress.next==='wait'&&!progress.attention&&progress.cursor>cursor&&until-Date.now()>160){
          const seen=progress.cursor
          progress=await feed.wait(seen,Math.max(0,until-Date.now()),exec.signal)
          if(progress.cursor===seen)break
        }
        return reply(task,exec)
      }catch(e){
        if(exec.signal?.aborted)throw e
        return stopped('本次跟进中断，请保留任务编号查看现有结果，不要重复安装。')
      }
    },
    presentCall:()=>({card:'generic',kind:'read',title:'haplink · 等待本机回执'}),presentResult:present
  }))
  return {pending,owned:mine,view:exec=>mine(exec)?current.feed.snapshot():null,
    get running(){return creating||pending()},get service(){return current?.service}}
}
