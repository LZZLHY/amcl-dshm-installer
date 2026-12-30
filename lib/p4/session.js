import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import {lstat,mkdir,open,rename,unlink} from 'node:fs/promises'
import {constants} from 'node:fs'
import {isAbsolute,join,resolve} from 'node:path'

// 只保存本人明确选择保留的本插件开发者授权。不读取 DSHM 或浏览器的登录数据。
// Web 插件没有宿主 Asset Store 接口。密钥和密文均依赖 DSHM 私有沙箱，不能宣称硬件隔离。
const consentLife=7*86400000
const maxBytes=24576
const contexts=new Map()
const absent=err=>{if(err.code!=='ENOENT')throw err;return null}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(s)
const valid=(r,lifetime)=>r?.version===1&&validId(r.uid)&&validId(r.team)&&typeof r.ticket==='string'&&
  r.ticket.length>0&&r.ticket.length<=16384&&!/[\x00-\x20\x7f]/.test(r.ticket)&&
  Number.isSafeInteger(r.savedAt)&&r.savedAt>0&&r.until===r.savedAt+lifetime

// Windows 宿主测试按 NTFS 访问控制工作。HarmonyOS 设备必须是仅属主可读写。
const privateMode=info=>process.platform==='win32'||(info.mode&0o077)===0
function privateFile(info,max){
  return info?.isFile()&&info.nlink===1&&info.size>0&&info.size<=max&&privateMode(info)
}
async function readPrivate(path,max){
  const st=await lstat(path).catch(absent)
  if(!st)return null
  if(!privateFile(st,max))throw Error('login-store')
  const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    const current=await handle.stat()
    if(!privateFile(current,max)||current.dev!==st.dev||current.ino!==st.ino||current.size!==st.size)throw Error('login-store')
    const content=await handle.readFile()
    if(content.length!==st.size)throw Error('login-store')
    return content
  }finally{await handle.close()}
}
async function writePrivate(file,bytes){
  const handle=await open(file,'wx',0o600)
  try{
    await handle.writeFile(bytes);await handle.sync()
    if(!privateFile(await handle.stat(),maxBytes))throw Error('login-store')
  }catch(e){await unlink(file).catch(()=>{});throw e}
  finally{await handle.close()}
}

// 记录只对当前应用沙箱有效。所有会话共享一条本地写队列，清除旧会话时不覆盖刚换的账号。
export function developerLoginStore(home,signal,now=Date.now,purpose='account'){
  if(!['account','storage-check'].includes(purpose))throw Error('login-store')
  const test=purpose==='storage-check'
  const lifetime=test?900000:consentLife
  const aad=Buffer.from(test?'haplink/local-storage-check/v1':'haplink/developer-consent/v1','utf8')
  if(!isAbsolute(home)||/[\\/]\.\.?([\\/]|$)/.test(home)||/^\/storage\//.test(home))throw Error('login-store')
  const dir=join(resolve(home),test?'haplink-login-check':'haplink-developer')
  const keyPath=join(dir,'device.key'),file=join(dir,'login.bin')
  if(!contexts.has(dir))contexts.set(dir,{next:Promise.resolve(),generation:0})
  const context=contexts.get(dir)
  async function ensure(create=false){
    const root=await lstat(resolve(home)).catch(absent)
    if(!root&&!create)return false
    if(!root?.isDirectory())throw Error('login-store')
    if(create)await mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e})
    const info=await lstat(dir).catch(absent)
    if(!info&&!create)return false
    if(!info?.isDirectory()||!privateMode(info))throw Error('login-store')
    return true
  }
  function serial(fn){
    const call=context.next.then(async()=>{
      signal.throwIfAborted()
      try{return await fn()}catch{
        signal.throwIfAborted()
        throw Error('login-store')
      }
    })
    context.next=call.then(()=>{},()=>{})
    return call
  }
  async function remove(expected){
    if(!await ensure())return
    if(expected){
      const active=await readPrivate(file,maxBytes)
      if(!active||hash(active)!==expected)return
    }
    // 先撤销解密能力，再清理密文。不会删除别的签名库、已授权应用或原件。
    for(const path of [keyPath,file]){
      const state=await lstat(path).catch(absent)
      if(state&&!state.isFile()&&!state.isSymbolicLink())throw Error('login-store')
      if(state)await unlink(path)
    }
    context.generation++
  }
  async function decode(){
    if(!await ensure())return null
    const blob=await readPrivate(file,maxBytes)
    if(!blob)return null
    let material,plain
    try{
      material=await readPrivate(keyPath,32)
      if(material?.length!==32||blob.length<29)throw Error('login-store')
      const dec=createDecipheriv('aes-256-gcm',material,blob.subarray(0,12))
      dec.setAAD(aad)
      dec.setAuthTag(blob.subarray(12,28))
      plain=Buffer.concat([dec.update(blob.subarray(28)),dec.final()])
      const data=JSON.parse(plain.toString('utf8'))
      if(!valid(data,lifetime))throw Error('login-store')
      const rev=hash(blob)
      if(now()>=data.until||now()<data.savedAt-300000){await remove(rev);return null}
      return {data,rev,generation:context.generation}
    }finally{material?.fill(0);plain?.fill(0)}
  }
  return {
    get generation(){return context.generation},
    async status(){
      return serial(async()=>{const r=await decode();return r?{saved:true,until:r.data.until}:{saved:false}})
    },
    read:()=>serial(decode),
    forget:rev=>serial(()=>remove(rev)),
    save:({uid,team,ticket})=>serial(async()=>{
      const savedAt=now(),data={version:1,uid,team,ticket,savedAt,until:savedAt+lifetime}
      if(!valid(data,lifetime))throw Error('login-store')
      await ensure(true)
      let material,plain,tempMade=false
      const tmp=join(dir,'save-'+randomBytes(16).toString('hex')+'.part')
      try{
        material=await readPrivate(keyPath,32)
        if(!material){
          material=randomBytes(32)
          await writePrivate(keyPath,material)
        }
        if(material.length!==32)throw Error('login-store')
        const previous=await lstat(file).catch(absent)
        if(previous&&!privateFile(previous,maxBytes))throw Error('login-store')
        const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',material,iv)
        cipher.setAAD(aad)
        plain=Buffer.from(JSON.stringify(data))
        const bytes=Buffer.concat([cipher.update(plain),cipher.final()])
        const blob=Buffer.concat([iv,cipher.getAuthTag(),bytes])
        if(blob.length>maxBytes)throw Error('login-store')
        await writePrivate(tmp,blob);tempMade=true
        signal.throwIfAborted()
        await rename(tmp,file);tempMade=false
        context.generation++
        const check=await decode()
        if(!check||check.rev!==hash(blob))throw Error('login-store')
        return {until:data.until,rev:check.rev,generation:context.generation}
      }finally{
        material?.fill(0);plain?.fill(0)
        if(tempMade)await unlink(tmp).catch(()=>{})
      }
    })
  }
}
