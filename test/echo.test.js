import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validRequest, echo, ownAddress } from '../lib/echo.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'

test('P3 请求只能指定本机端口和一次性编号，过期、远程及任意命令直接拒绝',()=>{
  const now=Date.now()
  const req={purpose:'local-echo-only',port:30210,local:'192.0.2.3',id:'a'.repeat(32),expires:now+5000}
  assert.equal(validRequest(req,now),true)
  const adapters={wlan:[{internal:false,address:req.local}]}
  assert.equal(ownAddress(req.local,adapters),true)
  for(const other of ['192.0.2.4','127.0.0.1','example.com','192.0.2.3;id']) assert.equal(ownAddress(other,adapters),false)
  for(const patch of [{host:'example.org'},{command:'touch'},{port:0},{port:65536},{port:'30000'},
     {port:3000.5},{id:'../'},{purpose:'install'},{expires:now},{expires:now+300001}]) {
    assert.equal(validRequest({...req,...patch},now),false)
  }
})

test('即使 HDC 返回成功，缺文件也不得放行。回执存在时禁止重复连接',async t=>{
  const root=await mkdtemp(join(tmpdir(),'lab-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  const dir=join(root,'AMCL-Lab-v1')
  await mkdir(dir)
  const own=Object.values((await import('node:os')).networkInterfaces()).flat().find(a=>a.family==='IPv4'&&!a.internal)
  if (!own) return t.skip('no IPv4')
  const req={purpose:'local-echo-only',port:30210,local:own.address,id:'c'.repeat(32),expires:Date.now()+30000}
  await writeFile(join(dir,'p3-request.json'),JSON.stringify(req))
  let count=0
  const reports=[]
  // 不联网的传输替身，只有测试夹具可以返回随机回环。
  const fake=async (_ctx,_base,s)=>{
    if(s.includes('tconn ')){
      count++
      assert.ok(s.includes('tconn '+own.address+':30210'))
      assert.ok(!s.includes(' shell ') && !s.includes(' install '))
      if(count===2){
        const data=s.match(/printf %s ([0-9a-f-]+) >/)[1]
        const filename=s.match(/(echo-[0-9a-f-]+\.txt)/)[1]
        await writeFile(join(dir,filename),data)
      }
      return {code:0,lines:['AMCL_CONNECTED','AMCL_SENT']}
    }
    return {code:0,lines:['AMCL_HDC_READY']}
  }
  const once=()=>echo({},root,AbortSignal.timeout(5000),fake,async()=>{},x=>reports.push(x))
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
