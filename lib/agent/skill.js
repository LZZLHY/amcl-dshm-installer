import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {savedPort} from './policy.js'

// 以包内 SKILL.md 为唯一指令来源。运行时注册随插件卸载自动撤销，绝不改写用户的技能目录。
const raw=readFileSync(new URL('../../skills/haplink/SKILL.md',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const [head,content]=raw.slice(4).split('\n---\n')
const meta=Object.fromEntries(head.split('\n').map(s=>[s.slice(0,s.indexOf(':')).trim(),s.slice(s.indexOf(':')+1).trim()]))
if(!raw.startsWith('---\n')||meta.name!=='haplink'||!meta.description||!content?.trim())throw Error('skill-format')
export const skill=Object.freeze({name:meta.name,description:meta.description,whenToUse:meta.whenToUse,
  content:content.trim(),source:'bundled',provider:'dsh-haplink',invocation:{modelInvocable:true,userInvocable:true}})

export function registerSkill(ctx){
  let state='fallback'
  function contribute(scope){
    if(typeof scope?.skills?.register!=='function')return
    try{
      scope.skills.register({...skill})
      state='registered'
      if(typeof scope.skills.get==='function'){
        Promise.resolve(scope.skills.get(skill.name)).then(found=>{
          if(found?.provider===skill.provider&&found.content===skill.content)state='verified'
          else if(found)state='shadowed'
        }).catch(()=>{})
      }
    }catch{state='fallback'}
  }
  // 独立的可选子插件使只提供工具服务的旧宿主仍能用 haplink_guide。
  if(typeof ctx.inject==='function')ctx.inject(['skills'],contribute)
  else contribute(ctx)
  return ()=>state
}

// 用户从“连接与自检”主动触发。只读本插件的说明，不发模型请求、不连接调试服务。
export async function checkAssistant(ctx,registration,signal){
  const result={registry:registration(),tool:'fallback',savedPort:!!await savedPort()}
  if(result.registry!=='verified'||typeof ctx.tools?.execute!=='function')return result
  try{
    const call={type:'tool-call',id:randomUUID(),name:'skill',arguments:JSON.stringify({name:skill.name})}
    const stop=AbortSignal.any([signal,AbortSignal.timeout(8000)])
    const batch=await ctx.tools.execute({calls:[call],signal:stop})
    const item=batch?.results?.[0]?.result
    if(item?.isError===false&&item.value?.name===skill.name&&item.value?.provider===skill.provider&&
       item.value?.content===skill.content)result.tool='loaded'
  }catch{}
  return result
}
