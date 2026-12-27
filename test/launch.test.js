import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setNextLaunch,pendingLaunch,warmOnce} from '../lib/hap/launch.js'

async function home(t){
  const p=await mkdtemp(join(tmpdir(),'haplink-start-'))
  t.after(()=>rm(p,{force:true,recursive:true}))
  return p
}

test('默认启动没有探针。预约只包含时间，成功或失败都只能消费一次',async t=>{
  const dir=await home(t),signal=AbortSignal.timeout(10000)
  let runs=0
  const test=async bytes=>{runs++;assert.equal(bytes,128*1024*1024);return {total:990,free:680}}
  assert.equal(await warmOnce(dir,signal,test),null)
  assert.equal(runs,0)
  await setNextLaunch(dir,true)
  const file=join(dir,(await readdir(dir))[0])
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file,'utf8'))),['at'])
  assert.equal(await pendingLaunch(dir),true)
  const results=await Promise.all(Array.from({length:12},()=>warmOnce(dir,signal,test)))
  assert.equal(runs,1)
  assert.deepEqual(results.find(Boolean),{state:'ready',total:990,free:680})
  assert.equal(await pendingLaunch(dir),false)
  assert.deepEqual(await readdir(dir),[])
  await setNextLaunch(dir,true)
  const bad=await warmOnce(dir,signal,async()=>{throw Error('workspace-permission')})
  assert.deepEqual(bad,{state:'workspace'})
  assert.equal(await warmOnce(dir,signal,test),null)
})
test('过期、取消或夹带其他字段的启动请求都不运行',async t=>{
  const dir=await home(t),signal=AbortSignal.timeout(10000)
  const check=async()=>{throw Error('must not be called')}
  await setNextLaunch(dir,true,Date.now()-901000)
  assert.equal(await warmOnce(dir,signal,check),null)
  await setNextLaunch(dir,true);await setNextLaunch(dir,false)
  assert.equal(await warmOnce(dir,signal,check),null)
  await setNextLaunch(dir,true)
  const path=join(dir,(await readdir(dir))[0])
  await writeFile(path,JSON.stringify({at:Date.now(),cmd:'extra'}))
  assert.equal(await warmOnce(dir,signal,check),null)
  assert.deepEqual(await readdir(dir),[])
  await assert.rejects(setNextLaunch(dir,'yes'),/install-confirm/)
})
