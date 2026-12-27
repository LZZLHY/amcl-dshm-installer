import {createFeed} from './feed.js'
import {library} from '../manual/library.js'
import {resumeCopy} from '../link/resume.js'

// 手动自检只允许指定已有副本。用真实的无界面流程从匿名编号找回原件和副本，
// 不授予新签名、网络下载、登录或安装能力。只有复核通过的结果才能返回给工作台。
export async function checkHeadlessCopy({base,home,id,signal,start}){
  const stop=AbortSignal.any([signal,AbortSignal.timeout(180000)])
  const item=(await library(base,home,stop)).find(x=>x.id===id&&x.signed&&x.original)
  if(!item)throw Error('original-required')
  let verified
  const refuse=()=>{throw Error('resume-format')}
  const feed=createFeed('sign','headless')
  const service=await start({base,home,port:0,signal:stop,assistant:feed,initialLink:'local:'+id,
    makeCloud:()=>({close(){},login:refuse}),worker:refuse,read:refuse,phone:refuse,installer:refuse,
    resolveSource:refuse,fetchTarget:refuse,
    async loadCopy(folder,target,name,current){
      if(folder!==base||target.bundle!==item.bundle||name!==item.name||target.code!==item.code)refuse()
      verified=await resumeCopy(folder,target,name,current)
      return verified
    }})
  try{
    let status=feed.snapshot()
    while(status.next==='wait')status=await feed.wait(status.cursor,30000,stop)
    if(service.webPort||!verified||status.outcome!=='signed'||!status.resumed||status.app?.bundle!==item.bundle||
       status.app?.code!==item.code)throw Error(status.error||'resume-format')
    return {bundle:item.bundle,version:item.version,digest:verified.row.sha256}
  }finally{service.close()}
}
