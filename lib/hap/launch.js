import {join} from 'node:path'
import {lstat,readFile,unlink,open,rename} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'

const name='haplink-next-start-v1.json'
const ttl=15*60*1000
const trial=128*1024*1024

// 只允许在内嵌或浏览器的本机确认页显式预约一次环境检查。文件只含时间，
// 不存链接、路径、包名、密钥或命令，过期后不再触发。消费时先删除再执行。
export async function setNextLaunch(home,yes,now=Date.now()){
  const path=join(home,name)
  if(yes===false){
    await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e})
    return
  }
  if(yes!==true)throw Error('install-confirm')
  const temp=path+'.'+randomUUID()+'.new'
  const file=await open(temp,'wx',0o600)
  try{
    try{await file.writeFile(JSON.stringify({at:now}));await file.sync()}finally{await file.close()}
    await rename(temp,path)
  }finally{await unlink(temp).catch(()=>{})}
}
export async function pendingLaunch(home,now=Date.now()){
  return validRequest(join(home,name),now)
}
async function validRequest(path,now){
  try{
    const stat=await lstat(path)
    if(!stat.isFile()||stat.size>64||stat.size<1)return false
    const value=JSON.parse(await readFile(path,'utf8'))
    return Object.keys(value).join()==='at'&&Number.isSafeInteger(value.at)&&value.at<=now&&now-value.at<ttl
  }catch{return false}
}
export async function warmOnce(home,signal,check){
  if(!home||signal.aborted)return null
  const path=join(home,name)
  const prior=await lstat(path).catch(()=>null)
  if(!prior?.isFile())return null
  // 同时装载的两个实例必须只有一个能把同一条请求移到自己的临时文件。
  const mine=path+'.'+randomUUID()+'.claimed'
  try{await rename(path,mine)}catch{return null}
  const pending=await validRequest(mine,Date.now())
  await unlink(mine).catch(()=>{})
  if(!pending||signal.aborted)return null
  try{
    const m=await check(trial)
    signal.throwIfAborted()
    return {state:'ready',total:m.total,free:m.free}
  }catch(e){
    if(signal.aborted)return null
    const m=e?.memory
    if(e?.message==='guest-capacity'&&Number.isSafeInteger(m?.total)&&Number.isSafeInteger(m?.free))
      return {state:'small',total:m.total,free:m.free}
    return {state:e?.message==='workspace-permission'?'workspace':'unavailable'}
  }
}
