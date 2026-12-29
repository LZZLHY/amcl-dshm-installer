import {randomInt} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {AUTH_TYPE,COMMAND,HDC,decodeHandshake,encodeHandshake,encodeHdcPacket,decodeHdcPacket} from '@webhdc/core'

// 设备 TCP 通路采用 DSHM 本机连接的正整数会话号和递增通道号。
// WebHDC 继续处理系统授权、挑战签名和状态。仅适配连接编号，不持久化信任。
export function localChannels(port,progress=()=>{}){
  // TCP 使用自身固定的连接标识。daemon 回包可能省略 connectKey 或带上对端版本，
  // WebUSB 的应答默认会把这些值照搬回去，导致同一轮的三个请求字段不一致。
  const greeting=Number.isSafeInteger(port)?{connectKey:'haplink:'+port,version:'Ver: 3.0.0b'}:{}
  const session=randomInt(1,0x80000000)
  let askedAt=null,promptSeen=false,challenged=false
  const wire=new Map([[0,1]])
  const original=new Map([[1,0]])
  function send(packet){
    const {channelId,command}=packet
    if(!wire.has(channelId)){
      if(wire.size>=128||command!==COMMAND.UNITY_EXECUTE)throw Error('outbound')
      const id=wire.size+1
      wire.set(channelId,id);original.set(id,channelId)
    }
    let data=packet.data
    if(command===COMMAND.KERNEL_HANDSHAKE){
      if(channelId!==0)throw Error('outbound')
      const hello=decodeHandshake(data)
      if(hello.banner!==HDC.HANDSHAKE_BANNER)throw Error('frame')
      data=encodeHandshake({...hello,...greeting,sessionId:session})
      if(hello.authType===AUTH_TYPE.PUBLIC_KEY)askedAt=performance.now()
      if(hello.authType===AUTH_TYPE.SIGNATURE){challenged=true;progress('trust-verifying')}
    }
    return encodeHdcPacket(wire.get(channelId),command,data)
  }
  function receive(frame){
    const packet=decodeHdcPacket(frame)
    if(packet.command===COMMAND.KERNEL_HANDSHAKE){
      if(![0,1].includes(packet.channelId))throw Error('frame')
      // 部分系统用状态通知返回拒绝。WebHDC 默认把所有 DAEMON_UNAUTH 都归为等待。
      // 仅识别明确失败的通知，不透传原始消息。最终成功仍只接受协议库解析出的 SUCCESS。
      const hello=decodeHandshake(packet.data)
      if(hello.authType===AUTH_TYPE.OK){
        const body=Buffer.from(hello.buffer)
        if(body.includes('DAEMON_UNAUTH')){
          const notice=body.includes('[E000003]')?'E000003':body.includes('[E000010]')?'E000010':''
          if(notice){
            const elapsed=askedAt===null?-1:Math.ceil(performance.now()-askedAt)
            // 早到的未授权通知与主动拒绝都必须停止。此标记只用于解释现象和保留原任务，
            // 既不表示获得授权，也不能触发自动重连。
            throw Object.assign(Error('HDC_AUTH_FAILED'),{code:'HDC_AUTH_FAILED',notice,
              promptEnded:notice==='E000003'&&promptSeen&&!challenged&&elapsed>=0&&elapsed<=450,elapsed})
          }
          if(body.includes('[E000002]'))promptSeen=true
        }
      }
      return encodeHdcPacket(0,packet.command,packet.data)
    }
    // TCP 的通道 1 只承载握手。hdcd 在待授权通知后就会关闭这条通知通道，
    // 接下来仍使用同一个 TCP 会话交付挑战和最终结果。不能把它当成 USB 数据
    // 通道交回 WebHDC 回送 CLOSE。业务通道 2 起仍按正常协议处理关闭和回执。
    if(packet.command===COMMAND.KERNEL_CHANNEL_CLOSE&&[0,1].includes(packet.channelId))return null
    if(packet.command===COMMAND.HEARTBEAT||packet.channelId===0)return frame
    const id=original.get(packet.channelId)
    if(id===undefined)throw Error('frame')
    return encodeHdcPacket(id,packet.command,packet.data)
  }
  return {send,receive}
}
