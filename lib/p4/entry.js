import { join, isAbsolute } from 'node:path'
import { lstat,readFile,writeFile } from 'node:fs/promises'
import { defineTool } from '@deepseek-ai/dsh-tools'

// 只读状态与本机入口。模型不能选择团队、填口令、读取标识、申请材料或访问授权回调。
export function installP4(ctx,history,signal,base){
  let live,opening
  const form=process.env.DSHM_DEVICE_FORM
  const home=process.env.DSHM_SANDBOX_HOME
  function start(port,emit){
    if(!['phone','foldable','tablet'].includes(form)||!home||!home.startsWith('/data/storage/')||
       !isAbsolute(home)||!Number.isInteger(port)||(port!==0&&port<1024)||port>65535)throw Error('environment')
    if(opening||live)throw Error('busy')
    const notify=event=>{
      const item={...event,phase:'P4',date:new Date().toISOString()}
      if(history.length<100)history.push(item)
      emit?.(item)
    }
    opening=import('./service.js').then(({startService})=>startService({port,home,ctx,base,signal,notify,
      onEnd:()=>{live=null}
    })).then(service=>{
      live=service
      return 'http://127.0.0.1:'+service.webPort+'/'
    }).finally(()=>{opening=null})
    return opening
  }
  ctx.tools.register(defineTool({
    name:'amcl_lab_developer',
    description:'打开手机上的 HAP 签名实验室。可选择工作区 HAP，离线验证或按实际包名准备调试材料。请用户亲自在本机浏览器中登录、确认本机和申请材料。不要索取密码、验证码、授权链接或设备标识。',
    parameters:{port:{type:'integer',description:'本机无线调试端口。只做离线签名时可省略'}},
    output:{schema:{type:'object',additionalProperties:false,properties:{text:{type:'string',required:true}}},
      render:(_args,v)=>[{type:'text',text:v.text}]},
    async execute({port=0}={}){
      try{
        const url=live?'http://127.0.0.1:'+live.webPort+'/':await start(port)
        return {text:'请在这台手机的系统浏览器中打开 '+url+' ，由本人完成授权。入口 20 分钟内有效。'}
      }catch{return {text:'未能打开本地授权页，请检查插件依赖和无线调试端口。'}}
    }
  }))
  // 设备实验入口只允许请求启动页面，不接受登录材料、动态 URL 或写操作。
  return async()=>{
    const dir=join(base,'AMCL-Lab-v1')
    const file=join(dir,'p4-open.json')
    const info=await lstat(file).catch(()=>null)
    if(!info||info.size>256||!info.isFile()||!(await lstat(dir)).isDirectory())return false
    const req=JSON.parse(await readFile(file,'utf8'))
    if(!req||Object.keys(req).sort().join(',')!=='expires,id,port,purpose'||
      req.purpose!=='open-local-page'||!(/^[a-f0-9]{32}$/).test(req.id)||
      !Number.isSafeInteger(req.expires)||req.expires<=Date.now()||req.expires>Date.now()+300000)return false
    let seq=0
    const record=event=>writeFile(join(dir,'p4-'+req.id+'-'+String(seq++).padStart(3,'0')+'.json'),
      JSON.stringify({date:new Date().toISOString(),...event}),{flag:'wx'})
    try{await record({state:'opening'})}catch(e){if(e.code==='EEXIST')return true;throw e}
    try{
      const url=await start(req.port,event=>{record(event).catch(()=>{})})
      await record({state:'ready',webPort:Number(new URL(url).port)})
    }catch(e){
      const code=String(e?.code||e?.name)
      await record({state:'unavailable',error:/^[A-Z_]{2,48}$/.test(code)?code:'environment'})
    }
    return true
  }
}
