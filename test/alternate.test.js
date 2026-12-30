import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {parseVia,alternateUrl,publicAddress,relayAddress,checkAlternateHop,transferPlan} from '../lib/link/alternate.js'
import {fetchPinned,resolveRelease,source,measured,downloadSources} from '../lib/link/source.js'
import {startService} from '../lib/p4/service.js'
import {installAgentTools} from '../lib/agent/tools.js'

const hash=b=>createHash('sha256').update(b).digest('hex')
const bytes=Buffer.from('same upstream release')
const repo='https://github.com/owner/application',tag='v1.2',name='entry-default-unsigned.hap'
const item={repo,tag,name,size:bytes.length,sha256:hash(bytes),url:repo+'/releases/download/'+tag+'/'+name,assetId:75}
async function dir(t){
  const path=await mkdtemp(join(tmpdir(),'haplink-routes-'))
  t.after(()=>rm(path,{recursive:true,force:true}))
  return path
}
test('代理根地址只拼接原始附件，同名镜像不能替换来源或摘要',()=>{
  const fixed=downloadSources(item)
  assert.deepEqual(transferPlan(item,fixed,'official',source).routes,fixed)
  assert.deepEqual(transferPlan(item,fixed,'auto',source).routes.map(r=>r.href),[...fixed.map(x=>x.href),'https://gh-proxy.com/'+item.url])
  assert.equal(alternateUrl(item,'https://mirror.example.org').href,'https://mirror.example.org/'+item.url)
  const mirror='https://mirror.example.org/app/v1.2/'+item.name
  assert.equal(alternateUrl(item,mirror).href,mirror)
  assert.equal(alternateUrl(item,'https://other.example.org/'+item.url).href,'https://other.example.org/'+item.url)
  for(const bad of ['http://a.org','https://x@y.org','https://a.org/../file.hap','https://a.org/hi.hap?key=abc',
    'https://a.org/a/b.hap#entry','https://127.0.0.1','https://[::1]','https://192.168.1.20','https://localhost',
    'https://user.local','https://a.internal','https://a.org:8888','https://example.org/prefix','https://a.org/other.hap',
    'https://a.org/https://github.com/owner/other/releases/download/v1.2/'+name,'https://a.org/%0dfile.hap',
    'https://a.org/..%2f'+name,'https://github.com/'+name,'https://a.org/%2e%2e/'+name]){
    assert.throws(()=>alternateUrl(item,bad),bad)
  }
  for(const bad of [{repo:repo+'2'},{tag:'v2'},{sha256:null},{name:'other.hap'},{url:'https://github.com/owner/application/releases/download/v1.2/app.zip'}])
    assert.throws(()=>transferPlan({...item,...bad},fixed,'gh-proxy',source))
  assert.throws(()=>parseVia({host:'bad'}))
  assert.throws(()=>transferPlan({url:'https://github.com/LZZLHY/haplink/releases/download/v1/engine'},[],'gh-proxy',source))
})
test('公开下载只连接公网和指定下载域，拒绝任意跳转、内网和地址混淆',()=>{
  for(const ip of ['0.0.0.0','127.0.0.2','10.1.1.1','172.29.0.5','169.254.169.254','192.168.0.1','198.18.1.1',
    '100.80.5.1','::1','::','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1','2002:7f00:1::','224.1.0.1','192.0.2.7']){
    assert(!publicAddress(ip));assert(!relayAddress('another.example.org',ip))
  }
  assert(publicAddress('1.1.1.1'));assert(publicAddress('2606:4700:4700::1111'))
  assert(relayAddress('gh-proxy.com','198.18.0.7'))
  assert(!relayAddress('gh-proxy.com','127.0.0.1'))
  const origin='https://mirror.example.org'
  for(const u of ['https://new.example.org/proxy','http://mirror.example.org','https://user@mirror.example.org/file',
    'https://127.0.0.1/'+name,'https://localhost/api'])assert.throws(()=>checkAlternateHop(new URL(u),origin))
  assert.equal(checkAlternateHop(new URL('https://release-assets.githubusercontent.com/file'),origin).hostname,'release-assets.githubusercontent.com')
})
test('官方地址不可达，实际传输层自动换到相同附件的公开线路且保留原始来源',async t=>{
  const base=await dir(t),dest=join(base,'verified.hap'),seen=[]
  await fetchPinned(item,dest,AbortSignal.timeout(3000),async(u,stop,api,range,cache,relay)=>{
    seen.push([u.href,relay]);assert(!api)
    if(!relay)throw Error('link-network')
    return [bytes]
  },undefined,undefined,'auto')
  assert.deepEqual(seen,[[downloadSources(item)[0].href,''],[item.url,''],['https://gh-proxy.com/'+item.url,'https://gh-proxy.com']])
  assert.deepEqual(await readFile(dest),bytes)
  assert.equal(item.repo,repo)
  const wrong=join(base,'tampered.hap');let attempts=0
  await assert.rejects(fetchPinned(item,wrong,AbortSignal.timeout(3000),async(u,stop,api,range,cache,relay)=>{
    if(!relay)throw Error('link-network')
    attempts++
    return [Buffer.alloc(bytes.length)]
  },undefined,undefined,'auto'),/link-digest/)
  assert.equal(attempts,1);assert.deepEqual(await readdir(base),['verified.hap'])
})
test('分段续传在代理只支持完整下载时清除半份文件，最后核验全部字节',async t=>{
  const base=await dir(t),dest=join(base,'large.hap'),body=Buffer.alloc(6*1024*1024+652,27)
  const large={...item,size:body.length,sha256:hash(body)}
  let resumed=false,whole=0
  await fetchPinned(large,dest,AbortSignal.timeout(8000),async(u,stop,api,r,c,relay)=>{
    if(relay){
      if(!r){whole++;return [body]}
      if(r.start===3701)resumed=true
      return {statusCode:200}
    }
    if(u.hostname==='api.github.com'&&r.start===0){
      return {statusCode:206,headers:{'content-range':'bytes 0-'+r.end+'/'+body.length},
        async *[Symbol.asyncIterator](){yield body.subarray(0,3701);throw Error('link-network')}}
    }
    if(r.start>3701)await new Promise(resolve=>setTimeout(resolve,25))
    throw Error('link-network')
  },undefined,undefined,'auto')
  assert(resumed);assert.equal(whole,1);assert.deepEqual(await readFile(dest),body)
})
test('低速切换只发生在持续传输中，完整尾包、唯一线路和短时波动继续保留',async()=>{
  const gather=async(allow,ms,count,expected)=>{
    let now=0,total=0
    async function* fake(){for(let i=0;i<count;i++){now+=ms;yield Buffer.alloc(1024)}}
    for await(const part of measured(fake(),allow,expected,()=>now))total+=part.length
    return total
  }
  await assert.rejects(gather(true,6500,3,3072),/link-network/)
  assert.equal(await gather(true,7000,2,2048),2048)
  assert.equal(await gather(false,18000,2,2048),2048)
  assert.equal(await gather(true,9,256,262144),262144)
})
test('GitHub API 限流时仅使用 AMCL 官方相同渠道的单一稳定版原件，不猜测标签或接受模糊记录',async()=>{
  const project='https://github.com/LZZLHY/amcl',tag='v1.0.9',name='amcl-v1.0.9-sideload-unsigned.hap'
  const asset={name,tag,versionCode:1234,versionName:'1.0.9',product:'sideload',sizeBytes:bytes.length,sha256:item.sha256,
    url:project+'/releases/download/'+tag+'/'+name,websiteUrl:'https://amcl.lovedhy.cn/api/packages/files/'+item.sha256+'/'+name}
  const manifest={tag,versionCode:1234,versionName:'1.0.9',prerelease:false,updateChannel:'stable',delivery:{protocol:2,ready:true,assets:[asset]}}
  let hits=0
  const check=(data=manifest,url='AMCL')=>resolveRelease(url,AbortSignal.timeout(2000),async u=>{
    if(u.startsWith('https://api.github.com/'))throw Error('link-limit')
    assert(u.startsWith('https://amcl.lovedhy.cn/api/packages/manifest?'));hits++
    return data
  })
  assert.equal((await check())[0].url,asset.url)
  await assert.rejects(check(manifest,'owner/application'),/link-limit/);assert.equal(hits,1)
  await assert.rejects(check(manifest,project+'/releases/tag/v1.0.8'),/link-release/)
  for(const bad of [{prerelease:true},{tag:'v1.0.8'},{updateChannel:'test'},{delivery:{...manifest.delivery,ready:false}},
    ...[{url:'https://other.example.org/'+name},{sha256:'a'.repeat(64)},{product:'desktop'},{name:'other.hap'}].map(x=>({delivery:{...manifest.delivery,assets:[{...asset,...x}]}}))])
    await assert.rejects(check({...manifest,...bad}),/link-release/)
})

async function recovery(t,errors){
  const home=await dir(t),ctrl=new AbortController(),signal=ctrl.signal,tools=new Map()
  t.after(()=>ctrl.abort())
  let svc,resolutions=0
  const downloads=[],ctx={tools:{register:tool=>tools.set(tool.name,tool)}},exec={signal,agent:{session:{id:'owner'}}}
  const call=async(name,args,who=exec)=>JSON.parse((await tools.get(name).execute(args,who)).text)
  installAgentTools(ctx,{signal,active:()=>svc,open:async()=>assert.fail('no UI for download retries'),
    start:async(port,link,assistant)=>svc=await startService({home,base:home,port,signal,initialLink:link,assistant,
      notify(){},phone:()=>assert.fail(),worker:()=>assert.fail(),resolveSource:async()=>{resolutions++;return [item]},
      fetchTarget:async(_base,chosen,_signal,report,via)=>{
        assert.equal(chosen,item)
        downloads.push(via);report('downloading')
        if(errors.length)throw Error(errors.shift())
        return {bundle:'org.demo.test',version:'1.0',code:1,bytes:bytes.length,permissions:[],acl:[],api:21,source:item,sha256:item.sha256}
      }})})
  const run=(via='auto')=>call('haplink_run',{url:repo,mode:'headless',intent:'inspect',via})
  const follow=(s,args={},who)=>call('haplink_follow',{taskId:s.taskId,cursor:s.cursor,action:'retry_download',seconds:1,...args},who)
  return {run,follow,downloads,count:()=>resolutions}
}
test('可由助手选择同名公开镜像并沿用任务，拒绝旧游标、跨对话及冒名附件',async t=>{
  const m=await recovery(t,['link-network'])
  const s=await m.run()
  assert.equal(s.next,'retry_download');assert.equal(s.remaining,2);assert.equal(s.attention,undefined)
  assert.equal(s.follow.action,'retry_download');assert.equal(s.asset.sha256,item.sha256)
  assert.equal((await m.follow(s,{}, {agent:{session:{id:'other'}}})).outcome,'unknown')
  assert.equal((await m.follow(s,{cursor:s.cursor-1})).cursor,s.cursor)
  for(const via of ['https://127.0.0.1/','https://mirror.example.org/bad.hap','https://mirror.example.org/'+name+'?secret=1','auto','gh-proxy']){
    assert.equal((await m.follow(s,{via})).cursor,s.cursor)
  }
  const via='https://mirror.example.org/files/'+name
  const done=await m.follow(s,{via})
  assert.equal(done.taskId,s.taskId);assert.equal(done.outcome,'inspected')
  assert.deepEqual(m.downloads,['auto',via]);assert.equal(m.count(),1)
  assert.equal(done.app.repo,repo);assert(!JSON.stringify(done).includes('mirror.example.org'))
  assert.equal((await m.follow(s,{via:'ghproxy'})).outcome,'inspected')
  assert.equal(m.downloads.length,2)
})
test('网络错误自动选择剩余线路，最多两次，完整性错误和禁用代理都要停止',async t=>{
  const m=await recovery(t,['link-limit','link-network','link-network'])
  const a=await m.run(),b=await m.follow(a,{action:'wait'}),c=await m.follow(b)
  assert.equal(b.remaining,1);assert.equal(c.outcome,'blocked');assert.equal(c.next,'stop')
  assert.deepEqual(m.downloads,['auto','ghfast','ghproxy']);assert.equal(m.count(),1)
  for(const [why,via] of [['link-size','auto'],['link-digest','auto'],['link-range','auto'],['link-package','auto'],['link-network','official']]){
    const r=await recovery(t,[why])
    const result=await r.run(via)
    assert.equal(result.next,'stop');assert.equal(result.error,why);assert.deepEqual(r.downloads,[via])
  }
})
