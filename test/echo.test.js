import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validRequest, echo } from '../lib/echo.js'
import { packets } from '../lib/local.js'
import { COMMAND,encodeHdcPacket } from '@webhdc/core'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'

test('拒绝提供远端地址、命令、非端口值或过期请求',()=>{
  const now=Date.now()
  const req={purpose:'local-echo-only',port:30210,id:'a'.repeat(32),expires:now+5000}
  assert.equal(validRequest(req,now),true)
  for(const patch of [{host:'example.org'},{command:'touch'},{port:0},{port:65536},{port:'30000'},
     {port:3000.5},{id:'../'},{purpose:'install'},{expires:now},{expires:now+300001}]) {
    assert.equal(validRequest({...req,...patch},now),false)
  }
})

test('本机传输层按标准库帧边界处理拆分和合并，拒绝截断输入',async()=>{
  const a=Buffer.from(encodeHdcPacket(4,COMMAND.FILE_FINISH,Uint8Array.of(1)))
  const b=Buffer.from(encodeHdcPacket(5,COMMAND.KERNEL_CHANNEL_CLOSE,Uint8Array.of(0)))
  const pieces=[a.subarray(0,7),a.subarray(7,12),Buffer.concat([a.subarray(12),b])]
  assert.deepEqual(await Array.fromAsync(packets(pieces)),[a,b])
  await assert.rejects(Array.fromAsync(packets([a.subarray(0,12)])),/partial/)
  const invalid=Buffer.from(a);invalid.writeUInt32BE(100000,7)
  await assert.rejects(Array.fromAsync(packets([invalid])),/size/)
})

test('即使 HDC 返回成功，缺文件也不得放行。回执存在时禁止重复连接',async t=>{
  const root=await mkdtemp(join(tmpdir(),'lab-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  const dir=join(root,'AMCL-Lab-v1')
  await mkdir(dir)
  const req={purpose:'local-echo-only',port:30210,id:'c'.repeat(32),expires:Date.now()+30000}
  await writeFile(join(dir,'p3-request.json'),JSON.stringify(req))
  let count=0
  const reports=[]
  const fake=async (port,id,challenge)=>{
    count++
    assert.equal(port,30210)
    if(count===2)await writeFile(join(dir,'echo-'+id+'.txt'),challenge)
    return true
  }
  const once=()=>echo(root,AbortSignal.timeout(5000),x=>reports.push(x),fake)
  await once()
  await once()
  assert.equal(count,1)
  assert.equal(reports.find(x=>x.step==='transfer').ok,false)
  req.id='d'.repeat(32)
  await writeFile(join(dir,'p3-request.json'),JSON.stringify(req))
  await once()
  assert.equal(count,2)
  assert.equal(reports.findLast(x=>x.step==='transfer').ok,true)
  assert.ok(!(await readdir(dir)).some(x=>x.endsWith('.txt')))
})

test('仅在本地回环接收握手并关闭，未获授权绝不传输',async t=>{
  const {createServer}=await import('node:net')
  const {randomUUID}=await import('node:crypto')
  const {decodeHdcPacket}=await import('@webhdc/core')
  const {localSend}=await import('../lib/local.js')
  const seen=[]
  const server=createServer(s=>{
    s.once('data',b=>{seen.push(decodeHdcPacket(b).command);s.end()})
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const events=[]
  await assert.rejects(localSend(server.address().port,randomUUID(),randomUUID(),
    AbortSignal.timeout(4000), async tag=>events.push(tag)))
  assert.deepEqual(seen,[COMMAND.KERNEL_HANDSHAKE])
  assert.deepEqual(events,['socket'])
})
