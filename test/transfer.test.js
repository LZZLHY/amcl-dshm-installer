import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID,randomBytes} from 'node:crypto'
import {byteProgress} from '../lib/link/progress.js'
import {receiveOutput} from '../lib/hap/worker.js'
import {sha} from '../lib/p4/pki.js'

test('按实测字节数限频，回退时进度不重复，最后一帧给出实际总长',()=>{
  let time=0
  const seen=[]
  const tick=byteProgress((stage,v)=>seen.push([stage,v.progress.completed]),'bytes',100,()=>time)
  tick(0);tick(3);time=510;tick(60);time=1050;tick(5);tick(60);tick(101);tick(75);tick(100);tick(100)
  assert.deepEqual(seen,[['bytes',0],['bytes',60],['bytes',75],['bytes',100]])
})

async function sample(t){
  const dir=await mkdtemp(join(tmpdir(),'haplink-transfer-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const id=randomUUID(),guest='/tmp/hap-lab-'+id,stage='HAP-Lab/job-'+id
  const file=join(dir,'output.hap'),bytes=randomBytes(393216*8+17)
  const row={bytes:bytes.length,sha256:sha(bytes)}
  const run=(cmd,limit)=>{
    const [,skip,count]=/skip=(\d+) count=(\d+)/.exec(cmd)
    const begin=Number(skip)*393216
    const data=bytes.subarray(begin,begin+Number(count)*393216).toString('base64')
    assert(data.length<=limit)
    return data
  }
  return {guest,stage,file,bytes,row,run,args:[guest,stage,file,row,AbortSignal.timeout(10000)]}
}
test('共享目录传输逐字节核对，拒绝错误内容与路径',async t=>{
  const {args,file,bytes,stage}=await sample(t)
  const direct=async cmd=>{
    assert.ok(cmd.includes('set -C')&&cmd.includes(stage+'/output.hap'))
    await writeFile(file,bytes,{flag:'wx'})
    return 'HAP_COPIED\n'
  }
  assert.equal(await receiveOutput(direct,...args),'shared')
  await assert.rejects(receiveOutput(async()=>{await writeFile(file,'bad');return 'HAP_COPIED'},...args),/hap-result/)
  await assert.rejects(receiveOutput(direct,'/tmp/not-allowed',...args.slice(1)),/worker-output/)
})
test('批量回传保留尾字节，截断时回退到小帧，完整摘要校验后才返回',async t=>{
  for(const truncate of [true,false]){
    const {args,bytes,file,run}=await sample(t)
    let calls=0
    const job=async(cmd,limit)=>{
      if(cmd.includes('HAP_COPIED'))return 'HAP_PIPE'
      calls++
      if(truncate&&calls===1)return 'truncated'
      return run(cmd,limit)
    }
    const events=[]
    assert.equal(await receiveOutput(job,...args,(s,v)=>events.push(v.progress)),truncate?'single':'batch')
    assert.deepEqual(await readFile(file),bytes)
    assert.equal(calls,truncate?10:2)
    assert.equal(events.at(-1).completed,bytes.length)
  }
})
test('损坏的小帧、意外同名输出和主动取消不能变成安装副本',async t=>{
  const {args,file}=await sample(t)
  const job=async cmd=>cmd.includes('HAP_COPIED')?'HAP_PIPE':'corrupt'
  await assert.rejects(receiveOutput(job,...args),/worker-output/)
  await writeFile(file,'keep')
  await assert.rejects(receiveOutput(job,...args),e=>e.code==='EEXIST')
  assert.equal(await readFile(file,'utf8'),'keep')
  await assert.rejects(receiveOutput(job,...args.slice(0,4),AbortSignal.abort()),e=>e.name==='AbortError')
})
