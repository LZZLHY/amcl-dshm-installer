import {randomInt} from 'node:crypto'
import {COMMAND,HDC,decodeHandshake,encodeHandshake,encodeHdcPacket,decodeHdcPacket} from '@webhdc/core'

// 设备 TCP 通路采用 DSHM 本机连接的正整数会话号和递增通道号。
// WebHDC 继续处理系统授权、挑战签名和状态。仅适配连接编号，不持久化信任。
export function localChannels(){
  const session=randomInt(1,0x80000000)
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
      data=encodeHandshake({...hello,sessionId:session})
    }
    return encodeHdcPacket(wire.get(channelId),command,data)
  }
  function receive(frame){
    const packet=decodeHdcPacket(frame)
    if(packet.command===COMMAND.KERNEL_HANDSHAKE){
      if(![0,1].includes(packet.channelId))throw Error('frame')
      return encodeHdcPacket(0,packet.command,packet.data)
    }
    if(packet.command===COMMAND.HEARTBEAT||packet.channelId===0)return frame
    const id=original.get(packet.channelId)
    if(id===undefined)throw Error('frame')
    return encodeHdcPacket(id,packet.command,packet.data)
  }
  return {send,receive}
}
