// 无线调试仅在本机、短时测试请求和真人系统授权三者均满足时执行。
// 不接收文件名、内容、设备地址或任何命令；不会尝试安装、变更设备设置。
import { lstat, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export function validRequest(r, now) {
  return !!r && Object.keys(r).sort().join(',')==='expires,id,port,purpose' &&
    r.purpose==='local-echo-only' && typeof r.id==='string' &&
    /^[0-9a-f]{32}$/.test(r.id) && Number.isSafeInteger(r.port) && r.port>=1024 && r.port<=65535 &&
    Number.isSafeInteger(r.expires) && now<r.expires && r.expires-now<=300000
}

// 本机标记由独立的设备测试控制端放置。只允许一次，插件重启不会重复请求系统信任。
export async function echo(base,signal,emit,transport) {
  const dir=join(base,'AMCL-Lab-v1')
  const file=join(dir,'p3-request.json')
  const stat=await lstat(file).catch(e=>{if(e.code!=='ENOENT') throw e})
  if(!stat || !stat.isFile() || stat.size>256 || !(await lstat(dir)).isDirectory())return
  const req=JSON.parse(await readFile(file,'utf8'))
  if(!validRequest(req,Date.now()))return
  const prefix=join(dir,'p3-'+req.id)
  const report=async(step,data)=>{
    const result={step,date:new Date().toISOString(),...data}
    await writeFile(prefix+'-'+step+'.json',JSON.stringify(result),{flag:'wx'})
    emit(result)
  }
  try {await report('begin',{ok:true})}catch(e){if(e.code==='EEXIST')return;throw e}
  const id=randomUUID(), challenge=randomUUID()
  const received=join(dir,'echo-'+id+'.txt')
  let sent=false, failure=''
  try {
    const send=transport || (await import('./local.js')).localSend
    if(!validRequest(req,Date.now()))throw Error('expired')
    sent=await send(req.port,id,challenge,signal,report)
  } catch(e) {
    // 错误正文可能含主机标识；仅公开固定错误类别。
    const code=String(e?.code || e?.name || 'unknown')
    failure=/^[A-Za-z_0-9-]{1,40}$/.test(code)?code:'unknown'
    if (/not defined|not a function/i.test(e?.message || '')) failure='runtime-api'
  }
  const exists=await lstat(received).catch(e=>{if(e.code!=='ENOENT') throw e})
  const matched=!!exists && exists.isFile() && exists.size===challenge.length &&
    await readFile(received,'utf8')===challenge
  await report('transfer',{ok:sent && matched,matched,sent,failure})
  if(matched)await unlink(received)
  await report('cleanup',{ok:!exists || matched})
}
