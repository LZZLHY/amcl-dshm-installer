import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {runtimeFailure,checkSigningRuntime} from '../lib/hap/worker.js'
import {createFeed} from '../lib/agent/feed.js'
import {safeError} from '../lib/p4/service.js'

const base='/storage/Users/currentUser/Download/com.dshm.dshclient'
test('宿主重装后工作区权限失效，诊断只返回类别，不泄漏挂载路径',async()=>{
  const refused=Object.assign(Error('EPERM: operation not permitted, open /proc/self/fd/201/private-label'),{code:'EPERM'})
  for(const x of [refused,{code:'EACCES'},Error('bash 工具不可用：cwd 不在授权工作区'),Error('UML 终端不可用：授权根=private-label')]){
    assert.equal(runtimeFailure(x),'workspace-permission')
  }
  assert.equal(runtimeFailure({code:'ENOSPC'}),'worker-space')
  assert.equal(runtimeFailure(Error('untrusted text')),'hap-runtime')
  let waited=0
  const ctx={subprocess:{spawn:()=>({done:Promise.reject(refused),waitForExit(){waited++}})}}
  await assert.rejects(checkSigningRuntime(ctx,base,AbortSignal.timeout(2000)),e=>e.message==='workspace-permission'&&safeError(e)==='workspace-permission')
  assert.equal(waited,1)
})
test('工作区探针仅接受本应用目录、有效回执和存活的任务，不请求任何签名材料',async()=>{
  let spawns=0,stdout='HAP_WORKSPACE_READY'
  const ctx={subprocess:{spawn(spec){
    spawns++
    assert.deepEqual(spec.argv.slice(0,2),['/bin/bash','-c'])
    assert(spec.argv[2].includes('test -d HAP-Lab'))
    assert(!/\b(rm|mkdir|touch|curl|signer|install)\b/.test(spec.argv[2]))
    const out=new EventEmitter()
    return {stdout:out,done:Promise.resolve().then(()=>{out.emit('data',Buffer.from(stdout+'\n'));return {exitCode:0}}),waitForExit(){}}
  }}}
  await assert.rejects(checkSigningRuntime(ctx,base+'/nested',AbortSignal.timeout(2000)),/workspace-permission/)
  await assert.rejects(checkSigningRuntime(ctx,base,AbortSignal.abort()),e=>e.name==='AbortError')
  assert.equal(spawns,0)
  await checkSigningRuntime(ctx,base+'/',AbortSignal.timeout(2000))
  stdout='unexpected'
  await assert.rejects(checkSigningRuntime(ctx,base,AbortSignal.timeout(2000)),/hap-runtime/)
  assert.equal(spawns,2)
})
test('签名前环境失败只提醒恢复工作区，不请求重复申请或扩大授权',()=>{
  const f=createFeed('install','auto')
  f.publish({state:'quick-review',error:'workspace-permission',runtimeBlocked:true,message:'请重新选择文件夹。'})
  const a=f.snapshot(true)
  assert.equal(a.next,'wait');assert.equal(a.attention.kind,'workspace')
  assert.equal(a.attention.announce,true);assert.equal(f.snapshot().attention.announce,false)
  assert(!a.pageUrl)
  f.publish({state:'runtime-check'})
  assert.equal(f.snapshot().attention,undefined)
  assert.equal(f.snapshot().next,'wait')
})
