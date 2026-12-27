import { join, isAbsolute } from 'node:path'
import { lstat,readFile,writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {installAgentTools} from '../agent/tools.js'
import {checkAssistant} from '../agent/skill.js'
import {manualEntry,checkPanelRoute} from '../manual/entry.js'
import {savedPort} from '../agent/policy.js'

// 使用 DSHM 公共工具注册表和正常策略管线打开一次本机入口。始终沿用调用方的
// 权限与作用域。只导航本插件当前的首页，不读取页面、网络记录或授权数据。
export async function openLocalPage(ctx,url,signal,exec={}){
  if(typeof ctx?.tools?.execute!=='function'||!/^http:\/\/127\.0\.0\.1:\d{4,5}\/$/.test(url))return false
  try{
    const stop=AbortSignal.any([signal,exec.signal||signal,AbortSignal.timeout(18000)])
    const result=await ctx.tools.execute({calls:[{type:'tool-call',id:randomUUID(),name:'browser_navigate',
      arguments:JSON.stringify({url,timeoutSec:14})}],signal:stop,agent:exec.agent,toolStep:exec.toolStep})
    for(const extra of result.additionalContexts||[])exec.deferContext?.(extra)
    const item=result.results?.[0]?.result
    return item?.isError===false&&item.value?.ok===true
  }catch{return false}
}

// 只读状态与本机入口。模型不能选择团队、填口令、读取标识、申请材料或访问授权回调。
export function installP4(ctx,history,signal,base,skillState=()=> 'fallback',launch=Promise.resolve(null)){
  let live,assisted,opening
  const form=process.env.DSHM_DEVICE_FORM
  const home=process.env.DSHM_SANDBOX_HOME
  function start(port,emit,initialLink='',assistant=null){
    if(!['phone','foldable','tablet'].includes(form)||!home||!home.startsWith('/data/storage/')||
       !isAbsolute(home)||!Number.isInteger(port)||(port!==0&&port<1024)||port>65535)throw Error('environment')
    if(opening||(assistant?(assisted||live&&!live.available):(live||automation?.running)))throw Error('busy')
    const notify=event=>{
      const item={...event,phase:'P4',date:new Date().toISOString()}
      if(history.length>=100)history.splice(1,1)
      history.push(item)
      emit?.(item)
    }
    opening=Promise.all([import('./service.js'),launch]).then(([{startService},prepared])=>startService({port,home,ctx,base,signal,notify,initialLink,assistant,prepared,
      occupied:()=>!assistant&&automation.running,
      selfCheck:stop=>checkAssistant(ctx,skillState,stop),onEnd:()=>{if(assistant)assisted=null;else live=null}
    })).then(service=>{
      if(assistant)assisted=service
      else live=service
      return assistant?service:'http://127.0.0.1:'+service.webPort+'/'
    }).finally(()=>{opening=null})
    return opening
  }
  ctx.tools.register(defineTool({
    name:'haplink_open',
    description:'手动模式，仅在用户明确要求打开面板、选择本机文件或手动处理签名材料时使用。常规链接与 AMCL 签装先读 haplink 技能并用 haplink_run。',
    parameters:{url:{type:'string',description:'用户明确指定的公开 GitHub 仓库、发布页、HAP 附件，或 AMCL。省略可浏览本机文件。'},port:{type:'integer',description:'本机无线调试端口。只做离线签名时可省略'}},
    output:{schema:{type:'object',additionalProperties:false,properties:{text:{type:'string',required:true}}},
      render:(_args,v)=>[{type:'text',text:v.text}]},
    async execute({port=0,url=''}={},exec={}){
      try{
        if(automation.running||assisted&&assisted.canRetire===false)
          return {text:'已有助手任务，请用 haplink_follow 接续，不要替换原任务。'}
        if(assisted)assisted.close()
        if(url)(await import('../link/source.js')).source(url)
        if(live&&url&&live.continueLink(url,port))return {text:'已在原 haplink 页面核对新链接。请回到该标签页，由本人确认新应用，不需要重新登录。'}
        if(live&&url&&['installed','complete','exported','failed','checked','start','current','updates','transfer-checked'].includes(live.state))live.close()
        if(live&&url)return {text:'已有本机会话，请返回原页继续。遇到连接中断可在原页改端口，安装结果待核实时请点「只核实安装结果」。不要重复提交。'}
        const page=live?'http://127.0.0.1:'+live.webPort+'/':await start(port||await savedPort(),undefined,url)
        if(!live||['start','resolving','downloading','engine-download','selected','scanning','assets','current','failed'].includes(live.state)){
          if(await openLocalPage(ctx,page,signal,exec))return {text:'haplink 已在 DSHM 内打开。请交给本人核对应用和授权，停止网页及设备观察，不读登录页。会话内可继续处理其他应用。'}
        }
        return {text:'haplink 本机入口 '+page+' 。如已有页面，请直接回到原页。内置浏览器不可用时可手动打开此地址，授权由本人完成。不要读取登录页。'}
      }catch(e){return {text:e.message==='link-source'?'仅支持公开 GitHub 仓库、发布页及 HAP 附件。也可以在本机选择文件。':'未能打开本机页面，请检查插件依赖和无线调试端口。'}}
    }
  }))
  ctx.tools.register(defineTool({
    name:'haplink_updates',
    description:'查询通过 haplink 成功安装并记录来源的应用，检查 GitHub 最新稳定版。不下载、不安装。候选需再核对包名和版本码。',
    parameters:{},
    output:{schema:{type:'object',additionalProperties:false,properties:{text:{type:'string',required:true}}},
      render:(_args,v)=>[{type:'text',text:v.text}]},
    async execute(){
      if(!home||!home.startsWith('/data/storage/'))return {text:'当前环境不支持更新查询。'}
      try{
        const {updates}=await import('../link/source.js')
        return {text:JSON.stringify(await updates(home,signal))}
      }catch{return {text:'更新查询失败，请检查网络。'}}
    }
  }))
  const automation=installAgentTools(ctx,{signal,open:openLocalPage,active:()=>assisted||(!live?.available?live:null),
    start:(port,link,feed)=>start(port,undefined,link,feed)})
  const panel=manualEntry(ctx,{signal,active:()=>live||assisted,exists:()=>automation.service,running:()=>automation.running,
    start:port=>start(port),open:openLocalPage})
  checkPanelRoute(ctx,panel)
  // 设备实验入口只允许请求启动页面，不接受登录材料、动态 URL 或写操作。
  const checkRequest=async()=>{
    const dir=join(base,'AMCL-Lab-v1')
    const file=join(dir,'haplink-open.json')
    const info=await lstat(file).catch(()=>null)
    if(!info||info.size>256||!info.isFile()||!(await lstat(dir)).isDirectory())return false
    const req=JSON.parse(await readFile(file,'utf8'))
    if(!req||Object.keys(req).sort().join(',')!=='expires,id,port,purpose'||
      !['open-local-page','open-embedded-page'].includes(req.purpose)||!(/^[a-f0-9]{32}$/).test(req.id)||
      !Number.isSafeInteger(req.expires)||req.expires<=Date.now()||req.expires>Date.now()+300000)return false
    let seq=0
    const record=event=>writeFile(join(dir,'haplink-'+req.id+'-'+String(seq++).padStart(3,'0')+'.json'),
      JSON.stringify({date:new Date().toISOString(),...event}),{flag:'wx'})
    try{await record({state:'opening'})}catch(e){if(e.code==='EEXIST')return true;throw e}
    try{
      const url=await start(req.port,event=>{record(event).catch(()=>{})})
      await record({state:'ready',webPort:Number(new URL(url).port)})
      if(req.purpose==='open-embedded-page'){
        const ok=await openLocalPage(ctx,url,signal)
        await record({state:ok?'embedded-ready':'embedded-unavailable'})
      }
    }catch(e){
      const code=String(e?.code||e?.name)
      await record({state:'unavailable',error:/^[A-Z_]{2,48}$/.test(code)?code:'environment'})
    }
    return true
  }
  checkRequest.automation=automation
  return checkRequest
}
