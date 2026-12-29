import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {downloadSources,fetchPinned,resolveRelease} from '../lib/link/source.js'
import {sha} from '../lib/p4/pki.js'

async function item(t,n=3209){
  const dir=await mkdtemp(join(tmpdir(),'haplink-source-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const payload=Buffer.alloc(n,66)
  const asset={name:'sample-unsigned.hap',id:2378,state:'uploaded',size:n,digest:'sha256:'+sha(payload),
    url:'https://invalid.invalid/alternate',browser_download_url:'https://github.com/author/app/releases/download/v1/sample-unsigned.hap'}
  const ac=new AbortController()
  const [source]=await resolveRelease('author/app',ac.signal,async()=>({tag_name:'v1',assets:[asset]}))
  return {source,dir,dest:join(dir,'candidate.hap'),payload,ac}
}
test('从同一发行附件构造 GitHub 官方二进制地址，不采用响应中的任意备用链接',async t=>{
  const {source}=await item(t)
  assert.deepEqual(downloadSources(source).map(u=>u.href),['https://api.github.com/repos/author/app/releases/assets/2378',source.url])
  assert.throws(()=>downloadSources({...source,repo:'https://github.com/unknown/source'}),/link-source/)
  assert.throws(()=>downloadSources({...source,tag:'v2'}),/link-source/)
  assert.deepEqual(downloadSources({...source,assetId:'123'}).map(x=>x.href),[source.url])
})
test('小附件在首条线路出错或截断时完整重取，不接续错误字节',async t=>{
  for(const failure of ['short','limit','timeout','broken']){
    const {source,payload,dest,ac}=await item(t)
    let calls=0,changes=0
    await fetchPinned(source,dest,ac.signal,async(url,signal,api,range)=>{
      assert.equal(api,false);assert.equal(range,null)
      if(++calls===1){
        assert.equal(url.hostname,'api.github.com')
        if(failure==='short')return [Buffer.alloc(12,9)]
        if(failure==='broken')return {async *[Symbol.asyncIterator](){yield Buffer.alloc(31,5);throw Error('socket')}}
        throw Error(failure==='limit'?'link-limit':'link-network')
      }
      assert.equal(url.href,source.url);return [payload]
    },()=>{},()=>changes++)
    assert.equal(calls,2);assert.equal(changes,1);assert.deepEqual(await readFile(dest),payload)
  }
})
test('SHA 不符、非法重定向或用户取消必须停止，不能换源覆盖证据',async t=>{
  for(const kind of ['wrong','source','cancel']){
    const {source,payload,dest,dir,ac}=await item(t)
    let calls=0
    await assert.rejects(fetchPinned(source,dest,ac.signal,async()=>{
      calls++
      if(kind==='wrong')return [Buffer.alloc(payload.length,0)]
      if(kind==='cancel')ac.abort()
      throw Error('link-source')
    }),e=>['link-digest','link-source'].includes(e.message)||e.name==='AbortError')
    assert.equal(calls,1);assert.deepEqual(await readdir(dir),[])
  }
})
test('大附件跨线路续传只补缺失区间，忽略 Range 时重取整包',async t=>{
  for(const mode of ['resume','sequential']){
    const {source,payload,dest,ac}=await item(t,6*1024*1024+333)
    let resumed=false
    await fetchPinned(source,dest,ac.signal,async(url,signal,api,range)=>{
      if(!range){assert.equal(mode,'sequential');return [payload]}
      if(mode==='sequential')return {statusCode:200}
      const {start,end}=range
      if(start===3073&&url.hostname==='github.com')resumed=true
      return {statusCode:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+payload.length},
        async *[Symbol.asyncIterator](){
          if(!start){yield payload.subarray(0,3073);throw Error('connection')}
          yield payload.subarray(start,end+1)
        }}
    })
    if(mode==='resume')assert.equal(resumed,true)
    assert.deepEqual(await readFile(dest),payload)
  }
})
