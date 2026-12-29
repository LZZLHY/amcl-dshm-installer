import {createHash} from 'node:crypto'
import {open,unlink} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {createReadStream} from 'node:fs'

// 光有读取下载目录的权限还不够。DSHM 的文件选择器允许独占流式创建，部分设备不允许 copyFile。
// 所有输出共走这条路径，取消后只回收本次成功创建的文件，绝不覆盖已有内容。
export async function exclusiveCopy(from,dest,signal,expected=''){
  signal.throwIfAborted()
  const f=await open(dest,'wx',0o600)
  try{
    const input=createReadStream(from,{highWaterMark:1024*1024})
    const hash=expected?createHash('sha256'):null
    if(hash)input.on('data',data=>hash.update(data))
    await pipeline(input,f.createWriteStream(),{signal})
    signal.throwIfAborted()
    if(hash&&hash.digest('hex')!==expected)throw Error('worker-verify')
  }catch(e){
    await f.close().catch(()=>{})
    await unlink(dest).catch(()=>{})
    throw e
  }finally{await f.close()}
}
