import {createFeed} from './feed.js'
import {library} from '../manual/library.js'
import {resumeCopy} from '../link/resume.js'

// 从原件试签或从副本复核。走与助手完全相同的无界面任务，不允许登录、提交安装和使用个人密钥。
export async function checkHeadlessCopy({base,home,id,signal,start,trialWorker=null}){
  const trial=!!trialWorker
  const stop=AbortSignal.any([signal,AbortSignal.timeout(trial?600000:180000)])
  const item=(await library(base,home,stop)).find(x=>x.id===id&&(trial?!x.signed:x.signed&&x.original))
  if(!item)throw Error('original-required')
  let verified
  const refuse=()=>{throw Error('resume-format')}
  const feed=createFeed(trial?'test_sign':'sign','headless')
  const service=await start({base,home,port:0,signal:stop,assistant:feed,initialLink:'local:'+id,
    makeCloud:()=>({close(){},login:refuse}),read:refuse,phone:refuse,installer:refuse,
    async worker(_ctx,folder,targets,identity,current,report){
      if(!trial||identity!==null||folder!==base||targets.length!==1||targets[0].name!==item.name)refuse()
      const rows=await trialWorker(targets[0],current,report)
      if(rows?.length!==1||rows[0].output)refuse()
      verified={row:rows[0]}
      return rows
    },
    resolveSource:refuse,fetchTarget:refuse,
    async loadCopy(folder,target,name,current){
      if(trial||folder!==base||target.bundle!==item.bundle||name!==item.name||target.code!==item.code)refuse()
      verified=await resumeCopy(folder,target,name,current)
      return verified
    }})
  try{
    let status=feed.snapshot()
    while(status.next==='wait')status=await feed.wait(status.cursor,30000,stop)
    if(service.webPort||!verified||(trial?status.outcome!=='tested':status.outcome!=='signed'||!status.resumed)||status.app?.bundle!==item.bundle||
       status.app?.code!==item.code)throw Error(status.error||'resume-format')
    const row=verified.row
    const perf=trial&&['direct','compat'].includes(row.method)&&Number.isSafeInteger(row.elapsed)?
      {method:row.method,elapsed:row.elapsed}:{}
    return {bundle:item.bundle,version:item.version,digest:row.sha256,trial,...perf}
  }finally{service.close()}
}
