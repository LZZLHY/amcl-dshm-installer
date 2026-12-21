import { defineTool } from '@deepseek-ai/dsh-tools'
import { mkdir, writeFile, lstat } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { selftest } from './guest.js'

export const name = 'dsh-amcl-lab'
export const inject = ['tools', 'subprocess']
export const version = '0.1.0'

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
    name:'amcl_lab_status',
    description:'查看 AMCL 验证插件的运行环境和最近测试结论。无签装权限。',
    parameters:{},
    output:{schema:{type:'object',additionalProperties:false,
      properties:{text:{type:'string',required:true}}},
      render:(_args,value)=>[{type:'text',text:value.text}]},
    async execute(){return {text:JSON.stringify(history)}}
  }))
  const base=process.env.DSHM_PUBLIC_DOWNLOAD
  if(!base || !isAbsolute(base)) return
  record(base,history[0]).catch(()=>console.warn('AMCL Lab P0 未写出公开回执'))
  // 仅限备好固定标签与校验输入的手持设备，延迟到应用完成启动。
  const timer=setTimeout(()=>{
    if(!['phone','foldable','tablet'].includes(history[0].form))return
    selftest(ctx,base,AbortSignal.any([abort.signal,AbortSignal.timeout(360000)]),r=>history.push(r))
      .catch(()=>history.push({ok:false,step:'receipt'}))
  },10000)
  timer.unref?.()
  ctx.effect(()=>{clearTimeout(timer);abort.abort()})
}
