import {randomBytes} from 'node:crypto'
import {developerLoginStore} from './session.js'

// 只测试沙箱保留能力。目录、认证上下文、过期时间与真实登录分离，内容不会发给华为。
const runtime=randomBytes(16).toString('hex')
const outcomes=new Map()
export function storageCheck(home,signal,now=Date.now,started=runtime){
  const box=developerLoginStore(home,signal,now,'storage-check')
  const stamp='LOCAL-CHECK-'+started
  async function dispose(rev){
    await box.forget(rev)
    if(await box.read())throw Error('login-store')
  }
  function remember(status){
    outcomes.set(home,{started,status});return status
  }
  async function probe(){
    signal.throwIfAborted()
    try{
      const row=await box.read()
      signal.throwIfAborted()
      if(!row){
        const old=outcomes.get(home)
        return old?.started===started?old.status:'idle'
      }
      const {uid,team,ticket}=row.data
      if(uid!=='local-check'||team!=='no-account'||!/^LOCAL-CHECK-[a-f0-9]{32}$/.test(ticket))throw Error('login-store')
      if(ticket===stamp)return 'armed'
      await dispose(row.rev)
      return remember('passed')
    }catch{
      signal.throwIfAborted()
      return remember('unavailable')
    }
  }
  return {
    probe,
    async set(enabled){
      if(typeof enabled!=='boolean')throw Error('login-confirm')
      await dispose()
      outcomes.delete(home)
      if(!enabled)return 'idle'
      try{
        await box.save({uid:'local-check',team:'no-account',ticket:stamp})
        if(await probe()!=='armed')throw Error('login-store')
        return 'armed'
      }catch(e){
        signal.throwIfAborted()
        await box.forget().catch(()=>{})
        return remember('unavailable')
      }
    }
  }
}
