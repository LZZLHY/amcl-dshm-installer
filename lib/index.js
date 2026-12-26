import { defineTool } from '@deepseek-ai/dsh-tools'
import { mkdir, writeFile, lstat } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { installP4 } from './p4/entry.js'
import { selftest } from './guest.js'

export const name = 'dsh-haplink'
export const inject = ['tools', 'subprocess']
export const version = '0.6.3'

// 仅保留公开的运行能力，不读取对话、账号或设备标识。
export function capabilities(ctx) {
  return {phase:'P0', version, date:new Date().toISOString(),
    node:process.version, arch:process.arch, platform:process.platform,
    form:process.env.DSHM_DEVICE_FORM || 'unknown',
    subprocess:typeof ctx.subprocess?.spawn === 'function',
    wasm:typeof WebAssembly === 'object'}
}

// 只在 DSHM 自己认领的公共目录下生成新回执。没有目录时仍可通过状态工具核对。
async function record(base,info) {
  const dir=join(base,'AMCL-Lab')
  await mkdir(dir,{recursive:true})
  if(!(await lstat(dir)).isDirectory()) throw new Error('receipt-directory')
  await writeFile(join(dir,'p0-'+randomUUID()+'.json'),JSON.stringify(info),{flag:'wx'})
}

export function apply(ctx) {
  const history=[capabilities(ctx)]
  const abort=new AbortController()
  ctx.tools.register(defineTool({
    name:'haplink_status',
    description:'查看 HapLink 版本和最近阶段，以本轮最后状态为准。authorization 或 trust-pending 表示尚未连接，exported 表示已有副本，uncertain 只允许在原页核实结果。仅本轮 installed 且 verified 为 true 可报告安装成功。',
    parameters:{},
    output:{schema:{type:'object',additionalProperties:false,
      properties:{text:{type:'string',required:true}}},
      render:(_args,value)=>[{type:'text',text:value.text}]},
    async execute(){return {text:JSON.stringify(history)}}
  }))
  const base=process.env.DSHM_PUBLIC_DOWNLOAD
  const openP4=installP4(ctx,history,abort.signal,base)
  if(!base || !isAbsolute(base)) return
  record(base,history[0]).catch(()=>console.warn('HapLink 未写出启动回执'))
  // 仅限备好固定标签与校验输入的手持设备，延迟到应用完成启动。
  const timer=setTimeout(async ()=>{
    if(!['phone','foldable','tablet'].includes(history[0].form))return
    const note=(step,reason)=>record(base,{step,version,reason,date:new Date().toISOString()}).catch(()=>{})
    await note('preflight',base.endsWith('/')?'normalized':'ready')
    try {
      if(await openP4())return
      await selftest(ctx,base,AbortSignal.any([abort.signal,AbortSignal.timeout(360000)]),r=>history.push(r))
      await note('return',history.at(-1)?.step || 'no-test-input')
    } catch (e) {
      const reason=['lab-dir','lab-flag'].includes(e.message)?e.message:String(e.code || e.name || 'unknown').slice(0,48)
      await note('preflight-error',reason)
    }
  },4000)
  timer.unref?.()
  // effect 在注册时执行，返回的函数才是卸载回调。
  ctx.effect(()=>()=>{clearTimeout(timer);abort.abort()})
}
