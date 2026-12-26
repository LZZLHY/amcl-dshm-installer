import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {AUTH_TYPE,COMMAND,encodeHdcPacket,decodeHdcPacket,encodeHandshake,decodeHandshake} from '@webhdc/core'
import {withPackage,packets,closeConnection,connectionReady,reconnect} from '../lib/local.js'

async function daemon(t,states){
  const stats={sockets:0,commands:0}
  const server=createServer(async sock=>{
    const status=states[stats.sockets++]
    try{
      for await(const frame of packets(sock)){
        const p=decodeHdcPacket(frame)
        if(p.command===COMMAND.KERNEL_HANDSHAKE){
          const hello=decodeHandshake(p.data)
          const info=status==='FAIL'?Buffer.from('denied'):Buffer.from('daemonauthstatus'+String(status.length).padEnd(16,' ')+status)
          sock.write(encodeHdcPacket(1,COMMAND.KERNEL_HANDSHAKE,encodeHandshake({
            authType:status==='FAIL'?AUTH_TYPE.FAIL:AUTH_TYPE.OK,sessionId:hello.sessionId,buffer:info})))
        }else if(p.command===COMMAND.UNITY_EXECUTE){
          stats.commands++
          assert.equal(Buffer.from(p.data).toString(),'param get const.ohos.apiversion')
          sock.write(encodeHdcPacket(p.channelId,COMMAND.KERNEL_ECHO_RAW,Buffer.from('26')))
          sock.write(encodeHdcPacket(p.channelId,COMMAND.KERNEL_CHANNEL_CLOSE,Uint8Array.of(0)))
        }
      }
    }catch(e){if(!['EPIPE','ECONNRESET'].includes(e.code))throw e}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const signal=AbortSignal.timeout(8500),port=server.address().port,bundle='com.example.test'
  t.after(async()=>{await closeConnection(signal);server.close()})
  return {stats,signal,port,bundle,read:log=>withPackage(port,signal,log,bundle,null,async call=>call('sdk'))}
}

test('只在等待调试信任时接受一次手动重连，复用已确认的只读连接',async t=>{
  const {signal,port,bundle,read,stats}=await daemon(t,['DAEMON_UNAUTH','SUCCESS'])
  const events=[]
  assert.equal(reconnect(signal),false)
  const log=async name=>{
    events.push(name)
    if(name==='trust-pending')setImmediate(()=>{
      assert.equal(reconnect(signal),true)
      assert.equal(reconnect(signal),false)
    })
  }
  assert.equal(await read(log),'26')
  assert.equal(connectionReady(signal,port,bundle),true)
  assert.equal(connectionReady(signal,port+1,bundle),false)
  assert.equal(await read(log),'26')
  assert.deepEqual(stats,{sockets:2,commands:2})
  assert.equal(events.indexOf('connection-preparing'),0)
  assert.equal(events.filter(v=>v==='connection-preparing').length,1)
  assert.equal(events.filter(v=>v==='authorized').length,1)
  assert.ok(events.includes('reconnecting')&&events.includes('connection-reused'))
  assert.equal(reconnect(signal),false)
  await closeConnection(signal)
  assert.equal(connectionReady(signal,port,bundle),false)
})
test('已监听但没有调试握手的本机端口会及时关闭，不能发设备命令',async t=>{
  const server=createServer(socket=>socket.resume())
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>server.close())
  const stages=[]
  const signal=AbortSignal.timeout(21000)
  await assert.rejects(withPackage(server.address().port,signal,async x=>stages.push(x),'com.example.silent',null,
    async()=>assert.fail('no device operation permitted')),/connection-silent/)
  assert.deepEqual(stages,['connection-preparing','socket'])
  assert.equal(reconnect(signal),false)
})
test('连续处理需显式开启，跨应用时重置许可，旧回调失效',async t=>{
  const {stats,signal,port,bundle}=await daemon(t,['SUCCESS','SUCCESS'])
  const events=[]
  const log=async name=>events.push(name)
  let saved
  await withPackage(port,signal,log,bundle,null,async call=>{saved=call;assert.equal(await call('sdk'),'26')})
  await assert.rejects(saved('sdk'),/outbound/)
  const other='org.example.other'
  assert.equal(connectionReady(signal,port,other),false)
  assert.equal(connectionReady(signal,port,other,true),true)
  assert.equal(connectionReady(AbortSignal.timeout(3000),port,other,true),false)
  await withPackage(port,signal,log,other,null,async call=>{
    await assert.rejects(saved('sdk'),/outbound/)
    await assert.rejects(call('update'),/outbound/)
    assert.equal(await call('sdk'),'26')
  },true)
  assert.equal(stats.sockets,1)
  assert.equal(events.filter(k=>k==='connection-reused').length,1)
  assert.equal(connectionReady(signal,port,bundle),false)
  await withPackage(port,signal,log,bundle,null,async call=>assert.equal(await call('sdk'),'26'))
  assert.equal(stats.sockets,2)
  assert.equal(stats.commands,3)
  await closeConnection(signal)
  assert.equal(connectionReady(signal,port,bundle,true),false)
})
test('系统拒绝信任后立即停止，不发命令、不重弹',async t=>{
  const {read,stats,signal}=await daemon(t,['FAIL'])
  await assert.rejects(read(async()=>{}),e=>e.code==='HDC_AUTH_FAILED')
  assert.deepEqual(stats,{sockets:1,commands:0})
  assert.equal(reconnect(signal),false)
})
