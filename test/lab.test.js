import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { selftest, checkFile, pins } from '../lib/guest.js'

async function temporary(t) {
  const dir=await mkdtemp(join(tmpdir(),'lab-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
test('同版本 Harness 工具注册，不依赖设备与登录',async t=>{
  const prev=process.env.DSHM_PUBLIC_DOWNLOAD
  delete process.env.DSHM_PUBLIC_DOWNLOAD
  t.after(()=>{if(prev!==undefined)process.env.DSHM_PUBLIC_DOWNLOAD=prev})
  const tools=[]
  apply({tools:{register(tool){tools.push(tool)}},subprocess:{spawn(){throw Error('no guest')}}})
  assert.equal(tools.length,6)
  assert.deepEqual(tools.slice(3).map(t=>t.name),['haplink_guide','haplink_run','haplink_follow'])
  assert.equal(tools[2].name,'haplink_updates')
  assert.equal(tools[1].name,'haplink_open')
  assert.equal(tools[0].name,'haplink_status')
  const res=await tools[0].execute({})
  assert.equal(JSON.parse(res.text)[0].phase,'P0')
})

test('Cordis 注册后定时器保留，可正确卸载并产生 P0 回执',async t=>{
  const dir=await temporary(t)
  const prev=process.env.DSHM_PUBLIC_DOWNLOAD
  process.env.DSHM_PUBLIC_DOWNLOAD=dir
  let dispose
  t.after(()=>{
    dispose?.()
    if(prev===undefined)delete process.env.DSHM_PUBLIC_DOWNLOAD
    else process.env.DSHM_PUBLIC_DOWNLOAD=prev
  })
  apply({tools:{register(){}},subprocess:{},effect(setup){dispose=setup()}})
  assert.equal(typeof dispose,'function')
  for(let i=0;i<50;i++){
    if((await readdir(join(dir,'AMCL-Lab')).catch(()=>[])).length) return
    await new Promise(r=>setTimeout(r,10))
  }
  assert.fail('P0 回执缺失')
})
test('没有手动准备的夹具不启动 Linux，错误摘要直接拒绝',async t=>{
  const dir=await temporary(t)
  let called=false
  await selftest({subprocess:{spawn(){called=true}}},dir,AbortSignal.timeout(1000),()=>{})
  assert.equal(called,false)
  const p=join(dir,'test')
  await writeFile(p,'different')
  await assert.rejects(checkFile(p,'0'.repeat(64)),/input-sha256/)
  assert.deepEqual(Object.keys(pins),['haplink-arm64-v1'])
  await writeFile(join(dir,'enable.txt'),'P1-P2 offline activation requested for this test device. No installation.')
  await selftest({subprocess:{spawn(){called=true}}},dir,AbortSignal.timeout(1000),()=>{})
  assert.equal(called,false)
})
