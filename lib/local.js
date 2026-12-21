import { createConnection } from 'node:net'
import { once } from 'node:events'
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

function endpoint(socket, port) {
  let id, length=0, pending=null
  const input=packets(socket)
  return {
    opened:true,configuration,vendorId:0,productId:0,serialNumber:'127.0.0.1:'+port,
    async claimInterface(){},async releaseInterface(){},
    async close(){this.opened=false;socket.destroy()},
    async transferOut(_n,data) {
      if(isUsbHeader(data)) {
        const h=decodeUsbHeader(data)
        if(h.dataSize) {id=h.sessionId;length=h.dataSize}
      } else {
        if(!id || length!==data.length || !allowed.has(decodeHdcPacket(data).command))throw Error('outbound')
        length=0
        if(!socket.write(data))await once(socket,'drain')
      }
      return {status:'ok',bytesWritten:data.length}
    },
    async transferIn(_n,limit) {
      let data
      if(pending) {
        data=pending.subarray(0,limit)
        pending=pending.length>limit?pending.subarray(limit):null
      } else {
        const next=await input.next()
        if(next.done || !id)throw Error('closed')
        pending=next.value
        data=encodeUsbHeader(id,pending.length)
      }
      return {status:'ok',data:new DataView(data.buffer,data.byteOffset,data.byteLength)}
    }
  }
}

// 每轮只创建一次新的临时 HDC 身份。系统授权页交由本人决定，插件不操作任何系统界面。
// 该模块只有文件验证入口，不提供设备 Shell、安装、任意地址和任意文件操作。
export async function localSend(port,id,challenge,signal,report) {
  if(!Number.isSafeInteger(port)||port<1024||port>65535||!/^([a-f0-9]{8}-[a-f0-9-]{27})$/.test(id)||
    !/^[a-f0-9-]{36}$/.test(challenge))throw Error('arguments')
  if(globalThis.indexedDB) throw Error('persistent-store')
  const name='echo-'+id+'.txt'
  const address='/storage/media/100/local/files/Docs/Download/com.dshm.dshclient/AMCL-Lab-v1/'+name
  const client=new HdcClient({usb:{},hostName:'AMCL-Lab',authTimeout:178000,
    keyStore:new HdcKeyStore({keyId:id}),logger:()=>{}})
  let waiting=false
  client.on('authorizationrequired',()=>{
    if(!waiting){waiting=true;void report('authorization',{ok:null}).catch(()=>{})}
  })
  const socket=createConnection({host:'127.0.0.1',port,signal})
  socket.on('error',()=>{})
  socket.setTimeout(190000,()=>socket.destroy())
  try{
    await once(socket,'connect',{signal})
    await report('socket',{ok:true})
    await client.connect(endpoint(socket,port))
    await report('authorized',{ok:true})
    const result=await client.sendFile(new TextEncoder().encode(challenge),address,{name,timeout:18000,signal})
    return result.transferred===challenge.length
  } finally {
    try { await client.disconnect() } finally { socket.destroy() }
  }
}
