import test from 'node:test'
import assert from 'node:assert/strict'
import {memoryRequest,startWithBudget,checkCapacity} from '../lib/hap/capacity.js'
import {createFeed} from '../lib/agent/feed.js'

const bytes=133442397
const mib=1048576
const field='DSHM_UML_MEMORY_MIB'
const mem=(avail,total=11000)=>'MemTotal: '+total*1024+' kB\nMemAvailable: '+avail*1024+' kB\n'
test('只为大包提出可承受的启动额度，不压低正常档或已有配置',()=>{
  assert.equal(memoryRequest(bytes,mem(2119)),1024)
  assert.equal(memoryRequest(bytes,mem(8192)),0)
  assert.equal(memoryRequest(bytes,mem(1580)),0)
  assert.equal(memoryRequest(bytes,mem(2371,2050)),0)
  assert.equal(memoryRequest(10*mib,mem(2400)),0)
  assert.equal(memoryRequest(513*mib,mem(2400)),0)
  assert.equal(memoryRequest(512*mib,mem(4200)),2048)
  assert.equal(memoryRequest(48*mib,mem(2260)),768)
  assert.equal(memoryRequest(bytes,'not available'),0)
})
test('DSHM 在首次排队回调中取到额度，在子进程启动后立即恢复，未修改宿主环境文件',async()=>{
  const env={}
  const observations=[]
  const child=await startWithBudget(()=>{
    Promise.resolve().then(()=>observations.push(env[field]))
    return {waitForExit(){}}
  },1024,env)
  assert.equal(typeof child.waitForExit,'function')
  assert.deepEqual(observations,['1024'])
  assert.equal(Object.hasOwn(env,field),false)
  await assert.rejects(startWithBudget(()=>{throw Error('startup')},1024,env),/startup/)
  assert.equal(Object.hasOwn(env,field),false)
  env[field]='768'
  await startWithBudget(()=>assert.equal(env[field],'768'),1024,env)
  assert.equal(env[field],'768')
  delete env[field]
  await startWithBudget(()=>{env[field]='1280'},1024,env)
  assert.equal(env[field],'1280')
})
test('实测内存不足时，先停止大包且不触发循环授权，充足时继续',()=>{
  assert.throws(()=>checkCapacity('HAP_WORKSPACE_READY 502392 187356',bytes),/guest-capacity/)
  assert.doesNotThrow(()=>checkCapacity('HAP_WORKSPACE_READY 1024000 702560',bytes))
  assert.doesNotThrow(()=>checkCapacity('HAP_WORKSPACE_READY',1024))
  for(const input of ['','HAP_WORKSPACE_READY','HAP_WORKSPACE_READY 1 4','HAP_WORKSPACE_READY 0 0','other HAP_WORKSPACE_READY 1024000 700000'])
    assert.throws(()=>checkCapacity(input,bytes),/hap-runtime/)
  const f=createFeed('install')
  f.publish({state:'quick-review',runtimeBlocked:true,error:'guest-capacity',message:'请先保存其他任务后重启。'})
  assert.equal(f.snapshot().outcome,'needs_setup')
  assert.equal(f.snapshot().next,'stop');assert.equal(f.snapshot().reason,'memory')
})
