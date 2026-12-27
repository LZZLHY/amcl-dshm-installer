import {readFile} from 'node:fs/promises'

const MiB=1024*1024
const field='DSHM_UML_MEMORY_MIB'
// 1.1.8 在首次创建 Linux 会话时读取宿主的可用内存并向下取整，最低 512 MiB。
// 只在大包确实需要且宿主有足够余量时申请较高档，保留手动设置和更高的默认档。
export function memoryRequest(bytes,host){
  if(!Number.isSafeInteger(bytes)||bytes<48*MiB||bytes>512*MiB)return 0
  const available=Number(/^MemAvailable:\s+(\d+) kB/m.exec(host)?.[1]||0)/1024
  const total=Number(/^MemTotal:\s+(\d+) kB/m.exec(host)?.[1]||0)/1024
  if(!available||!total||available>total)return 0
  const desired=Math.min(2048,Math.ceil((416+3.4*bytes/MiB)/256)*256)
  const normal=Math.max(512,Math.floor((available-640)*.4/256)*256)
  if(desired<=normal||available<desired+896||total<desired*2)return 0
  return desired
}

// DSHM 在 spawn 排入的首个 Promise 回调中读取进程环境。仅给这一轮启动提供
// 宿主支持的提示，下一微任务立即还原，不等待工具执行，不写宿主配置，不关闭现有终端。
export async function startWithBudget(spawn,request,env=process.env){
  if(Object.hasOwn(env,field)||![768,1024,1280,1536,1792,2048].includes(request))return spawn()
  const value=String(request)
  try{
    env[field]=value
    const child=spawn()
    await Promise.resolve()
    return child
  }finally{
    if(env[field]===value)delete env[field]
  }
}

export async function budgetFor(bytes,signal){
  if(!Number.isSafeInteger(bytes)||bytes<48*MiB||Object.hasOwn(process.env,field))return 0
  const host=await readFile('/proc/meminfo',{encoding:'utf8',signal}).catch(()=>'')
  signal.throwIfAborted()
  return memoryRequest(bytes,host)
}

// 运行时已经启动时不会强制重启。按测到的客体余量提前提示大包，避免误占云端名额。
export function checkCapacity(report,bytes){
  const result=/^HAP_WORKSPACE_READY(?: (\d{1,10}) (\d{1,10}))?$/.exec(report.trim())
  if(!result)throw Error('hap-runtime')
  if(!(bytes>=48*MiB))return
  const total=Number(result[1]),available=Number(result[2])
  if(!Number.isSafeInteger(total)||!Number.isSafeInteger(available)||available<1||available>total)throw Error('hap-runtime')
  if(available*1024<bytes*3.1+32*MiB)throw Error('guest-capacity')
}
