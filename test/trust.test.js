import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {AUTH_TYPE,COMMAND,encodeHdcPacket,decodeHdcPacket,encodeHandshake,decodeHandshake} from '@webhdc/core'
import {withPackage,packets,closeConnection,connectionReady,reserveDuringSigning,reconnect} from '../lib/local.js'

// 测试的是正常的授权状态机；本地替身仅返回测试用 API 版本，不能安装或操控设备。
async function trial(t,decision){
  const steps=[],states=[],counters={commands:0,requests:0,success:0,notificationReplies:0}
  let fault
  const s=createServer(async sock=>{
    const send=(id,kind,body=Buffer.alloc(0))=>encodeHdcPacket(1,COMMAND.KERNEL_HANDSHAKE,
      encodeHandshake({authType:kind,sessionId:id,buffer:body,connectKey:'',version:'Ver: 3.2.0d'}))
    const status=(value,message='')=>Buffer.from('daemonauthstatus'+String(value.length).padEnd(16,' ')+value+
      (message?'emgmsg'.padEnd(16,' ')+String(message.length).padEnd(16,' ')+message:''))
    let id
    try{
      for await(const block of packets(sock)){
        const pkt=decodeHdcPacket(block)
        if(pkt.command===COMMAND.KERNEL_HANDSHAKE){
          const hello=decodeHandshake(pkt.data)
          assert.equal(hello.version,'Ver: 3.0.0b')
          assert.equal(hello.connectKey,'haplink:'+s.address().port)
          if(!id)id=hello.sessionId
          assert.equal(hello.sessionId,id)
          steps.push(hello.authType)
          if(hello.authType===AUTH_TYPE.NONE)sock.write(send(id,AUTH_TYPE.PUBLIC_KEY))
          else if(hello.authType===AUTH_TYPE.PUBLIC_KEY){
            counters.requests++
            const waiting=send(id,AUTH_TYPE.OK,status('DAEMON_UNAUTH','[E000002]:confirmation dialog'))
            sock.write(waiting.subarray(0,10))
            sock.write(Buffer.concat([waiting.subarray(10),encodeHdcPacket(1,COMMAND.KERNEL_CHANNEL_CLOSE,Uint8Array.of(1))]))
            await new Promise(resolve=>setTimeout(resolve,30))
            assert.equal(counters.commands,0)
            if(decision==='yes')sock.write(send(id,AUTH_TYPE.SIGNATURE,randomBytes(20)))
            else if(decision==='declined')sock.write(send(id,AUTH_TYPE.OK,status('DAEMON_UNAUTH','[E000003]:The user denied the access for the device.')))
            else if(decision==='offline')sock.end()
            else sock.write(send(id,AUTH_TYPE.FAIL,Buffer.from('denied')))
          }else if(hello.authType===AUTH_TYPE.SIGNATURE){
            assert.ok(hello.buffer.length>0)
            counters.success++
            const frame=send(id,AUTH_TYPE.OK,status('SUCCESS'))
            sock.write(frame.subarray(0,4));sock.write(frame.subarray(4))
          }
        }else if(pkt.command===COMMAND.KERNEL_CHANNEL_CLOSE&&[0,1].includes(pkt.channelId)){
          counters.notificationReplies++
        }else if(pkt.command===COMMAND.UNITY_EXECUTE){
          assert.ok(counters.success)
          assert.equal(Buffer.from(pkt.data).toString(),'param get const.ohos.apiversion')
          counters.commands++
          sock.write(encodeHdcPacket(pkt.channelId,COMMAND.KERNEL_ECHO_RAW,Buffer.from('26')))
          sock.write(encodeHdcPacket(pkt.channelId,COMMAND.KERNEL_CHANNEL_CLOSE,Uint8Array.of(0)))
        }
      }
    }catch(e){if(!['ECONNRESET','EPIPE'].includes(e.code))fault=e;sock.destroy()}
  })
  s.listen(0,'127.0.0.1');await once(s,'listening')
  const signal=AbortSignal.timeout(12500),port=s.address().port,bundle='com.example.tablet'
  t.after(async()=>{await closeConnection(signal);s.close();if(fault)throw fault})
  const call=()=>withPackage(port,signal,async state=>{
    states.push(state)
    if(state==='trust-verifying')assert.equal(reconnect(signal),false)
  },bundle,null,async op=>op('sdk'))
  return {steps,states,counters,call,signal,port,bundle}
}
test('系统先等待、再确认时保持同一 TCP 会话，复用前后命令权限独立',async t=>{
  const {states,steps,counters,call,signal,port,bundle}=await trial(t,'yes')
  assert.equal(await call(),'26')
  assert.deepEqual(steps,[AUTH_TYPE.NONE,AUTH_TYPE.PUBLIC_KEY,AUTH_TYPE.SIGNATURE])
  assert.equal(states.filter(x=>x==='trust-pending').length,1)
  assert.ok(states.indexOf('trust-verifying')>states.indexOf('trust-pending'))
  assert.ok(states.indexOf('authorized')>states.indexOf('trust-verifying'))
  const done=reserveDuringSigning(signal,port,bundle)
  assert.ok(connectionReady(signal,port,bundle))
  assert.equal(connectionReady(signal,port,'com.example.other'),false)
  done()
  assert.equal(await call(),'26')
  assert.equal(counters.commands,2);assert.equal(counters.requests,1)
  assert.equal(counters.notificationReplies,0)
  await closeConnection(signal);done()
  assert.ok(!connectionReady(signal,port,bundle))
})
test('收到待授权帧以后用户拒绝，本次立即终止，不认作回执丢失',async t=>{
  const {states,counters,call,signal,port,bundle}=await trial(t,'no')
  await assert.rejects(call(),e=>e.code==='HDC_AUTH_FAILED')
  assert.ok(!states.includes('authorized'))
  assert.equal(counters.commands,0)
  assert.equal(counters.requests,1)
  assert.equal(reconnect(signal),false)
  assert.equal(connectionReady(signal,port,bundle),false)
})

for(const [mode,reason] of [['declined','HDC_AUTH_FAILED'],['offline','HDC_DISCONNECTED']]){
  test('等待期间的'+mode+'及时结束，不再弹窗或执行命令',async t=>{
    const {call,states,counters,signal}=await trial(t,mode)
    await assert.rejects(call(),e=>e.code===reason)
    assert.equal(counters.requests,1)
    assert.equal(counters.notificationReplies,0)
    assert.equal(counters.commands,0)
    assert.equal(reconnect(signal),false)
    assert.ok(!states.includes('authorized'))
  })
}
