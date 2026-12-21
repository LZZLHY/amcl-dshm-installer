import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { selftest, checkFile, details } from '../lib/guest.js'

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
  assert.equal(tools.length,1)
  assert.equal(tools[0].name,'amcl_lab_status')
  const res=await tools[0].execute({})
  assert.equal(JSON.parse(res.text)[0].phase,'P0')
})
test('没有手动准备的夹具不启动 Linux，错误摘要直接拒绝',async t=>{
  const dir=await temporary(t)
  let called=false
  await selftest({subprocess:{spawn(){called=true}}},dir,AbortSignal.timeout(1000),()=>{})
  assert.equal(called,false)
  const p=join(dir,'test')
  await writeFile(p,'different')
  await assert.rejects(checkFile(p,'0'.repeat(64)),/input-sha256/)
  assert.deepEqual(details('noise\nAMCL_TEMP_CLOSED\nother'),['AMCL_TEMP_CLOSED'])
})
