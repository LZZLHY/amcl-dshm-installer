import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {crc32,deflateRawSync} from 'node:zlib'
import {inspectHap} from '../lib/hap/archive.js'
import {Verity,ContentDigest} from '../lib/hap/code-sign.js'
import {directPreflight,directSign} from '../lib/hap/direct.js'
import {sha} from '../lib/p4/pki.js'

function testZip(extra=[],bundle='org.example.tablet'){
  const app={bundleName:bundle,versionName:'1.0',versionCode:7,minAPIVersion:6000020}
  const module={name:'entry',type:'entry',deviceTypes:['tablet']}
  const pack={summary:{app:{bundleName:bundle,version:{name:'1.0',code:7}},modules:[{distro:{moduleType:'entry',moduleName:'entry'}}]}}
  const data=[],table=[]
  let offset=0
  for(const [name,content,compressed,descriptor] of [['module.json',JSON.stringify({app,module}),true],['pack.info',JSON.stringify(pack)],...extra]){
    const filename=Buffer.from(name),raw=Buffer.from(content)
    const bytes=compressed?deflateRawSync(raw):raw
    const head=Buffer.alloc(30),cd=Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50)
    head.writeUInt16LE(20,4);head.writeUInt16LE(descriptor?2056:2048,6)
    head.writeUInt16LE(compressed?8:0,8)
    head.writeUInt32LE(crc32(raw),14)
    head.writeUInt32LE(bytes.length,18);head.writeUInt32LE(raw.length,22)
    head.writeUInt16LE(filename.length,26)
    cd.writeUInt32LE(0x02014b50);head.copy(cd,6,4)
    cd.writeUInt32LE(offset,42)
    const trailer=Buffer.alloc(descriptor?16:0)
    if(descriptor){trailer.writeUInt32LE(0x08074b50);head.copy(trailer,4,14,26);head.fill(0,14,26)}
    offset+=30+filename.length+bytes.length+trailer.length
    data.push(head,filename,bytes,trailer);table.push(cd,filename)
  }
  const dir=Buffer.concat(table),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  for(const i of [8,10])end.writeUInt16LE(table.length/2,i)
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...data,dir,end])
}
async function sample(t,extra,modify=()=>{}){
  const base=await mkdtemp(join(tmpdir(),'haplink-direct-'))
  t.after(()=>rm(base,{recursive:true,force:true}))
  const dir=join(base,'HAP-Lab'),name='original.hap',path=join(dir,name)
  const raw=testZip(extra);modify(raw)
  await mkdir(dir);await writeFile(path,raw)
  const target={...await inspectHap(path),name}
  return {base,dir,raw,path,target}
}
test('fs-verity 的跨页拼接和一次性推入在各个边界一致',()=>{
  for(const n of [0,1,4095,4096,4097,524287,524288,524289,1048591]){
    const b=Buffer.alloc(n,0xa1)
    const a=new Verity(n),c=new Verity(n)
    a.push(b)
    for(let i=0;i<n;i+=983)c.push(b.subarray(i,i+983))
    const result=c.finish(8192)
    assert.deepEqual(result,a.finish(8192))
    assert.equal(result.digest.subarray(0,8).toString(),'FSVerity')
    assert.equal(result.tree.length%4096,0)
    assert.equal(result.tree.length===0,n<=4096)
    assert.throws(()=>c.finish(8192),/worker-input/)
  }
  assert.throws(()=>new Verity(3).push(Buffer.alloc(4)),/worker-input/)
  assert.throws(()=>new Verity(3).finish(),/worker-input/)
})
test('HAP 内容分段边界影响摘要，I/O 分片不应影响结果',()=>{
  const b=Buffer.alloc(2097157,98),empty=Buffer.alloc(0)
  const run=(chunks,boundary=0)=>{
    const dig=new ContentDigest()
    for(const [i,buf] of chunks.entries()){dig.push(buf);if(i+1===boundary)dig.finishPart()}
    return dig.finish(empty,empty,empty,empty)
  }
  assert.deepEqual(run([b]),run([b.subarray(0,17),b.subarray(17)]))
  assert.notDeepEqual(run([b]),run([b.subarray(0,17),b.subarray(17)],1))
})
test('宿主直签可以处理 ZIP 数据描述符、压缩库和跨页字节码，试签副本不落库',async t=>{
  const {dir,base,target}=await sample(t,[
    ['ets/modules.abc',Buffer.alloc(1077007,7)],
    ['libs/arm64-v8a/libtest.so',Buffer.alloc(13023,5),true,true],
    ['resources/说明.txt','说明文本',true,true],['raw/empty','']
  ])
  const signal=AbortSignal.timeout(12000)
  assert.equal(await directPreflight(base,[target],signal),true)
  const stages=[]
  const [row]=await directSign(base,[target],null,signal,(event,data)=>stages.push([event,data?.progress]))
  assert.ok(row.bytes>target.bytes&&/^[a-f0-9]{64}$/.test(row.sha256))
  assert.equal(row.output,undefined)
  const last=stages.filter(([stage,progress])=>stage==='signing'&&progress).at(-1)[1]
  assert.equal(last.completed,last.total)
  assert.deepEqual(stages.slice(-2).map(([stage])=>stage),['exporting','export-verified'])
  assert.deepEqual(await readdir(dir),['original.hap'])
})
test('身份不匹配、取消以及原件被改写均不发布副本，不降级继续',async t=>{
  const {dir,base,target,path,raw}=await sample(t,[['ets/a.abc',Buffer.alloc(67676,7)]])
  const signal=AbortSignal.timeout(15000)
  await assert.rejects(directSign(base,[target],{pkcs8:'AA=='},signal),/worker-key/)
  await assert.rejects(directSign(base,[{...target,bundle:'org.example.diff'}],null,signal),/hap-changed/)
  await assert.rejects(directSign(base,[{...target,name:'../outside.hap'}],null,signal),/hap-path/)
  const stop=new AbortController()
  await assert.rejects(directSign(base,[target],null,stop.signal,()=>stop.abort()),e=>e.name==='AbortError')
  raw[raw.indexOf(Buffer.alloc(120,7))]^=1
  await writeFile(path,raw)
  await assert.rejects(directSign(base,[target],null,signal),/hap-changed/)
  assert.deepEqual(await readdir(dir),['original.hap'])
})
test('不支持的 HNP、既有页位图只选择兼容路径。损坏 ZIP 不能进入签名',async t=>{
  for(const entry of ['hnp/arm64/a.hnp','.pages.info']){
    const {base,target}=await sample(t,[[entry,'demo']])
    assert.equal(await directPreflight(base,[target],AbortSignal.timeout(4000)),false)
  }
  const {base,target,dir}=await sample(t,[['payload',Buffer.alloc(32,16)]],b=>b[b.indexOf(Buffer.alloc(32,16))]^=1)
  await assert.rejects(directSign(base,[target],null,AbortSignal.timeout(4000)),/hap-crc/)
  assert.deepEqual(await readdir(dir),['original.hap'])
})

test('经过完整回读后取消试签也会清理副本，并保留已有文件',async t=>{
  const {dir,base,target,raw,path}=await sample(t,[['payload.bin',Buffer.alloc(262150,22)]])
  const {readFile}=await import('node:fs/promises')
  const {exclusiveCopy}=await import('../lib/hap/output.js')
  const stop=new AbortController()
  await assert.rejects(exclusiveCopy(path,path,stop.signal),e=>e.code==='EEXIST')
  await assert.rejects(directSign(base,[target],null,stop.signal,stage=>{
    if(stage==='export-verified')stop.abort()
  }),e=>e.name==='AbortError')
  assert.deepEqual(await readdir(dir),['original.hap'])
  assert.deepEqual(await readFile(path),raw)
})

test('原生库整页共用散列时，两个结尾分别补齐，未对齐部分保持逐字节一致',()=>{
  for(const padding of [0,5,4096])for(const size of [0,17,4095,4096,4097,1048597]){
    const content=Buffer.alloc(size,0x32),prefix=Buffer.alloc(padding,0x48),tail=Buffer.alloc(70,0x62)
    const combined=Buffer.concat([prefix,content,tail])
    const outer=new Verity(combined.length),inner=new Verity(size)
    const expected=new Verity(combined.length),native=new Verity(size)
    expected.push(combined);native.push(content);outer.push(prefix)
    for(let start=0;start<size;start+=1048576)outer.pushAligned(content.subarray(start,start+1048576),inner)
    outer.push(tail)
    assert.deepEqual(outer.finish(8192),expected.finish(8192))
    assert.deepEqual(inner.finish(),native.finish())
  }
})

test('副本传输中计算的摘要必须与签名时一致，失败只清理本轮新文件',async t=>{
  const {dir,path,raw}=await sample(t,[])
  const {exclusiveCopy}=await import('../lib/hap/output.js')
  const {createHash}=await import('node:crypto')
  const signal=AbortSignal.timeout(10000),dest=join(dir,'new-output.hap')
  await assert.rejects(exclusiveCopy(path,dest,signal,'f'.repeat(64)),/worker-verify/)
  assert.deepEqual(await readdir(dir),['original.hap'])
  await exclusiveCopy(path,dest,signal,createHash('sha256').update(raw).digest('hex'))
  await assert.rejects(exclusiveCopy(path,dest,signal,'0'.repeat(64)),e=>e.code==='EEXIST')
  assert.equal((await readdir(dir)).length,2)
})
