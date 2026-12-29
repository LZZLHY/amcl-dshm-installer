import { localChannels } from './link/transport.js'
import { createConnection } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { HDC, HDC_USB_INTERFACE, HdcClient, HdcKeyStore, decodeUsbHeader, encodeUsbHeader,
  isUsbHeader, decodeHdcPacket, COMMAND } from '@webhdc/core'

// WebHDC 用一对批量传输端点交付完整帧。这里只转换边界；握手、密钥、
// 用户授权、文件传输和超时仍由原库负责。传输层不接受远端主机地址。
const endpoints=['in','out'].map((direction,i)=>({direction,endpointNumber:i+1,type:'bulk',packetSize:512}))
const alternate={alternateSetting:0,interfaceClass:HDC_USB_INTERFACE.classCode,
  interfaceSubclass:HDC_USB_INTERFACE.subclassCode,interfaceProtocol:HDC_USB_INTERFACE.protocolCode,endpoints}
const configuration={interfaces:[{interfaceNumber:0,alternates:[alternate]}]}
const allowed = new Set([COMMAND.KERNEL_HANDSHAKE,COMMAND.KERNEL_CHANNEL_CLOSE,
  COMMAND.KERNEL_WAKEUP_SLAVE_TASK,COMMAND.FILE_CHECK,COMMAND.FILE_DATA,COMMAND.FILE_FINISH])

// 只收有界的 HDC 响应，拒绝损坏的长度和片段。流式读取消除 TCP 分片影响。
export async function* packets(stream) {
  let buffered=Buffer.alloc(0)
  for await(const bytes of stream) {
    buffered=buffered.length ? Buffer.concat([buffered,bytes]) : Buffer.from(bytes)
    while(buffered.length>=HDC.PAYLOAD_HEADER_SIZE) {
      if(buffered[0]!==72 || buffered[1]!==87)throw Error('frame')
      const size=HDC.PAYLOAD_HEADER_SIZE+buffered.readUInt16BE(5)+buffered.readUInt32BE(7)
      if(size>65536) throw Error('size')
      if(buffered.length<size)break
      yield buffered.subarray(0,size)
      buffered=buffered.subarray(size)
    }
  }
  if(buffered.length)throw Error('partial')
}

function endpoint(socket, port, deviceRead = false,firstFrame=()=>{},progress=()=>{}) {
  let id, length=0, pending=null
  const input=packets(socket)
  const channels=deviceRead instanceof Set?localChannels(port,progress):null
  return {
    opened:true,configuration,vendorId:0,productId:0,serialNumber:'127.0.0.1:'+port,
    async claimInterface(){},async releaseInterface(){},
    async close(){this.opened=false;socket.destroy()},
    async transferOut(_n,data) {
      if(isUsbHeader(data)) {
        const h=decodeUsbHeader(data)
        if(h.dataSize) {id=h.sessionId;length=h.dataSize}
      } else {
        const packet=decodeHdcPacket(data)
        // P4 只读当前机器的标准调试标识。其他命令即使来自客户端依赖也会被拦截。
        const permitted=deviceRead instanceof Set
          ? [COMMAND.KERNEL_HANDSHAKE,COMMAND.KERNEL_CHANNEL_CLOSE].includes(packet.command) ||
            (packet.command===COMMAND.UNITY_EXECUTE && deviceRead.has(Buffer.from(packet.data).toString('utf8')))
          : deviceRead
          ? [COMMAND.KERNEL_HANDSHAKE,COMMAND.KERNEL_CHANNEL_CLOSE].includes(packet.command) ||
            (packet.command===COMMAND.UNITY_EXECUTE && Buffer.from(packet.data).equals(Buffer.from('bm get -u')))
          : allowed.has(packet.command)
        if(!id || length!==data.length || !permitted)throw Error('outbound')
        length=0
        if(!socket.write(channels?channels.send(packet):data))await once(socket,'drain')
      }
      return {status:'ok',bytesWritten:data.length}
    },
    async transferIn(_n,limit) {
      let data
      if(pending) {
        data=pending.subarray(0,limit)
        pending=pending.length>limit?pending.subarray(limit):null
      } else {
        while(!pending){
          const next=await input.next()
          if(next.done||!id)throw Object.assign(Error('HDC_DISCONNECTED'),{code:'HDC_DISCONNECTED'})
          firstFrame()
          const frame=channels?channels.receive(next.value):next.value
          if(frame)pending=Buffer.from(frame)
        }
        data=encodeUsbHeader(id,pending.length)
      }
      return {status:'ok',data:new DataView(data.buffer,data.byteOffset,data.byteLength)}
    }
  }
}

// 每轮只创建一次新的临时 HDC 身份。系统授权页交由本人决定，插件不操作任何系统界面。
// P3 文件验证和 P4 设备读取分开授权，均不接受自定义命令。
export async function localSend(port,id,challenge,signal,report) {
  if(!Number.isSafeInteger(port)||port<1024||port>65535||!/^([a-f0-9]{8}-[a-f0-9-]{27})$/.test(id)||
    !/^[a-f0-9-]{36}$/.test(challenge))throw Error('arguments')
  if(globalThis.indexedDB) throw Error('persistent-store')
  const name='echo-'+id+'.txt'
  const address='/storage/media/100/local/files/Docs/Download/com.dshm.dshclient/AMCL-Lab-v1/'+name
  return withPhone(port,id,signal,report,false,async client=>{
    const result=await client.sendFile(new TextEncoder().encode(challenge),address,{name,timeout:18000,signal})
    return result.transferred===challenge.length
  })
}

// 沿用 AMCL 的唯一 64 位十六进制设备标识校验，只供申请流程在内存中使用。
export function parseDevice(text) {
  if(typeof text!=='string'||text.length>4096)throw Error('device')
  const ids=text.trim().split(/[\r\n]+/).filter(x=>/^[0-9a-f]{64}$/i.test(x))
  if(ids.length!==1)throw Error('device')
  return ids[0].toUpperCase()
}

export async function readPhone(port, signal, report) {
  if(!Number.isSafeInteger(port)||port<1024||port>65535||globalThis.indexedDB)throw Error('device')
  return withPhone(port,globalThis.crypto.randomUUID(),signal,report,true,async client=>{
    const reply=await client.exec('bm get -u',{timeout:10000,signal})
    return parseDevice(reply.stdout)
  })
}

// 刚收到信任回执时，系统的第一条只读命令可能还没有拿到完整输出。
// 只重试无结果的查询。多个不同设备标识、明确拒绝或安装写入都不重试。
export async function checkedUdid(call,signal){
  for(const ms of [0,500,1200]){
    if(ms)await delay(ms,undefined,{signal})
    signal.throwIfAborted()
    const text=await call('udid')
    try{return parseDevice(text)}catch{
      if(typeof text!=='string'||text.length>4096||/[a-f0-9]{64}/i.test(text))throw Error('device')
      if(/denied|not authorized|forbidden/i.test(text))throw Error('HDC_AUTH_FAILED')
    }
  }
  throw Error('device')
}

// 只给安装器提供本机固定动作。原始设备对象、任意命令和用户输入路径均不对外暴露。
export async function withPackage(port,signal,report,bundle,filename,action,share=false){
  if(!Number.isSafeInteger(port)||port<1024||port>65535||globalThis.indexedDB)throw Error('device')
  if(!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/.test(bundle)||bundle.length>128||
    bundle==='com.dshm.dshclient'||bundle.startsWith('com.ohos.'))throw Error('install-target')
  const id=globalThis.crypto.randomUUID()
  const remote='/data/local/tmp/haplink-'+id+'.hap'
  const commands={udid:'bm get -u',sdk:'param get const.ohos.apiversion',inspect:'bm dump -n '+bundle}
  if(filename){
    if(!filename.startsWith(bundle+'-')||!/^[a-f0-9]{8}-signed\.hap$/.test(filename.slice(bundle.length+1)))throw Error('install-target')
    const file='/storage/media/100/local/files/Docs/Download/com.dshm.dshclient/HAP-Lab/'+filename
    Object.assign(commands,{copy:'cp '+file+' '+remote,digest:'sha256sum '+remote,
      first:'bm install -p '+remote,update:'bm install -r -p '+remote,cleanup:'rm -f '+remote+' && test ! -e '+remote+' && echo HAPLINK_CLEAN'})
  }
  const operations=new Set(Object.values(commands))
  const use=async client=>{
    signal.throwIfAborted()
    let active=true
    try{
      return await action(async name=>{
        if(!active||!Object.hasOwn(commands,name))throw Error('outbound')
        const op=await client.exec(commands[name],{timeout:['copy','first','update','digest'].includes(name)?150000:18000,
          signal:name==='cleanup'?AbortSignal.timeout(18000):signal})
        return op.stdout.trim()
      })
    }finally{active=false;operations.clear()}
  }
  const prior=connections.get(signal)
  if(prior){
    connections.delete(signal)
    clearTimeout(prior.timer)
    if(prior.port===port&&(prior.bundle===bundle||share===true)&&!prior.socket.destroyed){
      try{
        signal.throwIfAborted()
        prior.permitted.clear()
        for(const op of operations)prior.permitted.add(op)
        await report('connection-reused',{ok:true})
        const result=await use(prior.client)
        prior.permitted.clear()
        if((!filename||share===true)&&!signal.aborted&&!prior.socket.destroyed){
          prior.bundle=bundle
          keep(signal,prior)
        }
        return result
      }finally{if(connections.get(signal)!==prior)await prior.close()}
    }
    await prior.close()
  }
  // 仅对尚未要求用户授权的瞬时网络中断自动重连一次。已提示授权后重连须由页面明确发起。
  for(let attempt=0;attempt<2;attempt++){
    let prompted=false,connected=false
    const log=async(stage,details)=>{
      if(stage==='authorization'||stage==='trust-pending')prompted=true
      if(stage==='authorized')connected=true
      await report(stage,details)
    }
    try{return await withPhone(port,id,signal,log,operations,use,filename&&share!==true?null:bundle,attempt===0)}
    catch(e){
      signal.throwIfAborted()
      if(attempt||connected||!(e.message==='retry-connection'||!prompted&&
          ['ECONNRESET','ETIMEDOUT','EPIPE','HDC_DISCONNECTED'].includes(e.code)))throw e
      await report('reconnecting')
      await delay(1200,undefined,{signal})
    }
  }
}

// 默认仅同一应用可复用。用户在本机页面主动开启连续操作后，
// 同一会话、同一端口可继续检查下一款应用。空闲时无命令许可，调试身份不落盘。
const connections=new WeakMap()
const pendingConnections=new WeakMap()
const idleLimit=240000
const signingLimit=600000

function keep(signal,item,timeout=idleLimit){
  clearTimeout(item.timer)
  item.socket.setTimeout(timeout)
  item.timer=setTimeout(()=>void item.close(),timeout)
  item.timer.unref?.()
  connections.set(signal,item)
}

// 签名中的连接仍没有命令许可。只在本人确认的同一包、同一端口上暂停空闲倒计时，
// 防止慢速兼容签名跨过旧的四分钟时限。结束、取消、切换端口时立即释放。
export function reserveDuringSigning(signal,port,bundle){
  const item=connections.get(signal)
  if(!item||item.bundle!==bundle||item.port!==port||item.socket.destroyed||signal.aborted)return ()=>{}
  keep(signal,item,signingLimit)
  return ()=>{
    if(connections.get(signal)===item&&!signal.aborted&&!item.socket.destroyed)keep(signal,item)
  }
}
export function connectionReady(signal,port,bundle,share=false){
  const c=connections.get(signal)
  return !!c&&c.port===port&&(c.bundle===bundle||share===true)&&!signal.aborted&&!c.socket.destroyed
}
export function reconnect(signal){
  const retry=pendingConnections.get(signal)
  if(!retry)return false
  pendingConnections.delete(signal)
  retry()
  return true
}
export async function closeConnection(signal){
  const item=connections.get(signal)
  if(item)await item.close()
}

// 同一本机会话在设备检查和最终安装间沿用内存中的授权身份，关闭会话即释放。
const ephemeral=new WeakMap()
async function withPhone(port,id,signal,report,deviceRead,action,retain=null,retryable=false) {
  signal.throwIfAborted()
  if(!ephemeral.has(signal)){
    const store=new HdcKeyStore({keyId:id})
    ephemeral.set(signal,store)
    signal.addEventListener('abort',()=>ephemeral.delete(signal),{once:true})
    if(deviceRead instanceof Set){
      // 只有调试服务确实请求主机身份时才创建临时密钥。无效端口不做耗时的密钥生成。
      await report('connection-preparing')
      signal.throwIfAborted()
    }
  }
  const store=ephemeral.get(signal)
  const keyStore=deviceRead instanceof Set?{
    async getPublicKeyPem(){
      let pem
      try{pem=await store.getPublicKeyPem()}catch{ephemeral.delete(signal);throw Error('connection-identity')}
      signal.throwIfAborted()
      return pem
    },
    signToken:data=>store.signToken(data)
  }:store
  const client=new HdcClient({usb:{},hostName:'HapLink',authTimeout:90000,version:deviceRead instanceof Set?'Ver: 3.0.0b':HDC.VERSION,
    keyStore,logger:()=>{}})
  let waiting=false,kept=false,requested=false,shown=false,noGreeting=false
  const retry=()=>{requested=true;socket.destroy();void client.disconnect().catch(()=>{})}
  client.on('authorizationrequired',event=>{
    // 库在发出公钥和收到 DAEMON_UNAUTH 时都会通知。前者不代表系统已显示弹窗。
    if(!waiting){
      waiting=true
      if(retryable)pendingConnections.set(signal,retry)
      void Promise.resolve(report('authorization',{ok:null})).catch(()=>{})
    }
    if(!shown&&event?.message!==undefined){
      shown=true
      void Promise.resolve(report('trust-pending',{ok:null})).catch(()=>{})
    }
  })
  const socket=createConnection({host:'127.0.0.1',port,signal})
  socket.on('error',()=>{})
  socket.setNoDelay(true)
  socket.setKeepAlive(true,15000)
  socket.setTimeout(idleLimit,()=>socket.destroy())
  const onAbort=()=>{void close()}
  const close=async()=>{
    const active=connections.get(signal)
    if(active?.client===client){clearTimeout(active.timer);connections.delete(signal)}
    signal.removeEventListener('abort',onAbort)
    try{await client.disconnect()}catch{}finally{socket.destroy()}
  }
  try{
    await once(socket,'connect',{signal})
    await report('socket',{ok:true})
    // 端口已经改变或者指向其他服务时，握手首帧不能占满系统信任的等待时间。
    const greeting=setTimeout(()=>{
      noGreeting=true
      socket.destroy()
      void client.disconnect().catch(()=>{})
    },9000)
    greeting.unref?.()
    let info
    try{
      info=await client.connect(endpoint(socket,port,deviceRead,()=>clearTimeout(greeting),stage=>{
        // 已收到设备挑战，无需重开连接或重复提示。最终成功仍只认 daemon 的 SUCCESS。
        if(requested||signal.aborted)return
        if(pendingConnections.get(signal)===retry)pendingConnections.delete(signal)
        void Promise.resolve(report(stage,{ok:null})).catch(()=>{})
      }))
      if(requested)throw Error('retry-connection')
    }catch(e){
      if(requested)throw Error('retry-connection')
      if(noGreeting)throw Error('connection-silent')
      throw e
    }finally{
      clearTimeout(greeting)
      if(pendingConnections.get(signal)===retry)pendingConnections.delete(signal)
    }
    if(deviceRead instanceof Set&&info?.daemon?.authStatus!=='SUCCESS')throw Error('HDC_AUTH_FAILED')
    signal.throwIfAborted()
    await report('authorized',{ok:true})
    const result=await action(client)
    if(retain&&!signal.aborted&&!socket.destroyed){
      keep(signal,{client,socket,port,bundle:retain,permitted:deviceRead,close})
      signal.addEventListener('abort',onAbort,{once:true})
      kept=true
    }
    return result
  } finally {
    if(!kept)await close()
  }
}
