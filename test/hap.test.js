import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {crc32,deflateRawSync} from 'node:zlib'
import {sameRelease,inspectHap,summarizeHap,readArtwork,JIT} from '../lib/hap/archive.js'
import {frame,parseResults,seal} from '../lib/hap/worker.js'
import {library,localTarget,ingest,rememberOrigin,libraryCard} from '../lib/manual/library.js'
import {Readable} from 'node:stream'
import {startService} from '../lib/p4/service.js'
import {createFeed} from '../lib/agent/feed.js'
import {installAgentTools} from '../lib/agent/tools.js'

const http=createRequire(import.meta.url)('node:http')
function zip(entries,signature=false){
  const local=[],central=[]
  let offset=0
  for(const [filename,text,compress] of entries){
    const name=Buffer.from(filename)
    const data=Buffer.from(text),content=compress?deflateRawSync(data):data
    const header=Buffer.alloc(30),entry=Buffer.alloc(46)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(compress?8:0,8)
    header.writeUInt32LE(crc32(data),14)
    header.writeUInt32LE(content.length,18)
    header.writeUInt32LE(data.length,22)
    header.writeUInt16LE(name.length,26)
    entry.writeUInt32LE(0x02014b50)
    header.copy(entry,6,4)
    entry.writeUInt32LE(offset,42)
    offset+=header.length+content.length+name.length
    local.push(header,name,content)
    central.push(entry,name)
  }
  if(signature){const body=Buffer.alloc(32);body.write('<hap sign block>',12);local.push(body);offset+=32}
  const table=Buffer.concat(central),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(table.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,table,end])
}
function sample({bundle='org.example.other',declared=bundle,permissions=[],override={},extras=[],signed=false,duplicate=false,display={}}={}){
  const body=JSON.stringify({app:{bundleName:bundle,versionCode:8,versionName:'2.0',minAPIVersion:6000021,...display},
    module:{type:'entry',name:'main',deviceTypes:['phone'],requestPermissions:permissions.map(name=>({name})),...override}})
  const pack=JSON.stringify({summary:{app:{bundleName:declared,version:{code:8,name:'2.0'}},
    modules:[{distro:{moduleType:'entry',moduleName:'main'}}]}})
  return zip([['module.json',duplicate?body.replace('"app":','"app":null,"\\u0061pp":'):body,true],
    ['pack.info',pack],...extras],signed)
}
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'haplab-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
const iconPath='resources/base/media/图标.svg'
const vector='<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>'
function withArtwork(options={}){
  return sample({display:{label:'真实名称',icon:'main/'+iconPath},extras:[[iconPath,vector,true]],...options})
}
test('实际展示优先于仓库名，同版原件、签名副本及只读外部副本均从包内读取',async t=>{
  const base=await temp(t),dir=join(base,'HAP-Lab'),stop=new AbortController().signal
  await mkdir(dir)
  const original=await ingest(base,base,Readable.from([withArtwork()]),withArtwork().length,stop)
  await rememberOrigin(base,{...original,source:{repo:'https://github.com/owner/misleading',
    url:'https://github.com/owner/misleading/releases/download/v2/tool.hap',tag:'v2',name:'tool.hap',size:original.bytes,sha256:original.sha256}})
  for(const name of ['org.example.other-12345678-signed.hap','other.hap'])await writeFile(join(dir,name),withArtwork({signed:true}))
  const files=await library(base,base,stop)
  assert.equal(files.length,3)
  for(const f of files){
    assert.equal(f.title,'真实名称')
    assert.match((await readArtwork(join(dir,f.name),f))[0].src,/^data:image\/svg\+xml;base64,/)
    const display=libraryCard(f)
    assert(!('artKey' in display));assert(!('name' in display))
    assert.equal(display.canVerify,!f.external)
  }
  const outside=files.find(x=>x.name==='other.hap')
  assert(outside.signed&&outside.external)
  await assert.rejects(localTarget(base,base,outside.id,stop),/original-required/)
  await assert.rejects(inspectHap(join(dir,'other.hap')),/hap-signed/)
})
test('可选索引、图标异常不影响包身份，失效预览键不能读替换文件',async t=>{
  const path=join(await temp(t),'renamed.hap')
  await writeFile(path,withArtwork())
  const cached=await summarizeHap(path,false)
  await writeFile(path,withArtwork({extras:[['resources.index',Buffer.from('invalid')],[iconPath,'<script>bad</script>']]}))
  await assert.rejects(readArtwork(path,cached),/hap-changed/)
  const target=await inspectHap(path)
  assert.equal(target.title,'真实名称');assert.equal(target.bundle,'org.example.other')
  await assert.rejects(readArtwork(path,target),/hap-icon/)
  await writeFile(path,withArtwork({display:{label:'$string:missing',icon:'$media:missing'}}))
  const fallback=await summarizeHap(path,false)
  assert(!fallback.title&&!fallback.artKey)
})
test('工作台仅向已认领的页面按预览键回传图层，刷新状态和其他页面均不可取得图像',async t=>{
  const base=await temp(t),dir=join(base,'HAP-Lab')
  await mkdir(dir);await writeFile(join(dir,'sample.hap'),withArtwork())
  const ctrl=new AbortController()
  t.after(()=>ctrl.abort())
  const svc=await startService({home:base,port:0,base,signal:ctrl.signal,notify:()=>{},
    makeCloud:()=>({close(){}}),worker:async()=>assert.fail('preview must not sign')})
  const origin='http://127.0.0.1:'+svc.webPort
  const post=(path,body={},tab='a')=>new Promise((resolve,reject)=>{
    const req=http.request(origin+'/'+path,{method:'POST',headers:{'content-type':'application/json',origin,'x-amcl-page':tab.repeat(64)}},res=>{
      let s='';res.on('data',b=>s+=b);res.on('end',()=>resolve({...JSON.parse(s),status:res.statusCode}))
    });req.on('error',reject);req.end(JSON.stringify(body))
  })
  assert.equal((await post('artwork',{key:'0'.repeat(32)})).status,403)
  const listing=await post('dashboard')
  assert.equal(listing.status,200);assert(!JSON.stringify(listing).includes('base64,'))
  const key=listing.files[0].artKey
  assert.match(key,/^[a-f0-9]{32}$/)
  assert.equal((await post('artwork',{key},'b')).status,403)
  assert.equal((await post('artwork',{key:'../sample.hap'})).status,400)
  assert.equal((await post('artwork',{key:'0'.repeat(32)})).status,404)
  const result=await post('artwork',{key})
  assert.equal(result.status,200);assert.equal(result.layers.length,1)
  assert(!JSON.stringify(await post('status')).includes('base64,'))
  await writeFile(join(dir,'sample.hap'),sample())
  assert.equal((await post('artwork',{key})).status,404)
})

test('从两份内部清单核对包名和权限，不从文件名猜测身份',async t=>{
  const path=join(await temp(t),'AMCL.hap')
  await writeFile(path,sample({permissions:['ohos.permission.INTERNET']}))
  const a=await inspectHap(path)
  assert.equal(a.bundle,'org.example.other')
  assert.equal(a.api,21);assert.deepEqual(a.acl,[])
  await writeFile(path,sample({permissions:[JIT]}))
  assert.deepEqual((await inspectHap(path)).acl,[JIT])
  for(const [config,why] of [[{signed:true},/signed/],[{declared:'com.example.fake'},/identity/],
    [{duplicate:true},/ambiguous/],[{extras:[['MODULE.JSON','{}']]},/ambiguous/],
    [{extras:[['../bad','']]},/path/],[{extras:[['libs/x86_64/a.so','x']]},/abi/],
    [{override:{dependencies:['lib']}},/split/],[{override:{type:'feature'}},/split/],
    [{override:{deviceTypes:['wearable']}},/device/],[{permissions:['bad name']},/permission/]]){
    await writeFile(path,sample(config))
    await assert.rejects(inspectHap(path),why)
  }
  const bad=sample();bad[bad.indexOf(Buffer.from('"summary"'))]^=1
  await writeFile(path,bad);await assert.rejects(inspectHap(path),/crc/)
})
test('续装候选先按版本、模块与包名过滤，失配时不展示',async t=>{
  const dir=await temp(t),file=join(dir,'candidate.hap')
  await writeFile(file,sample())
  const target=await inspectHap(file)
  await assert.rejects(sameRelease(file,target),/resume-format/)
  await writeFile(file,sample({signed:true}))
  assert.equal(await sameRelease(file,target),true)
  for(const changed of [{code:7},{version:'1.9'},{module:'other'},{bundle:'org.example.notmine'}])
    assert.equal(await sameRelease(file,{...target,...changed}),false)
})

test('会话只认用户选择的编号、修订号和摘要，多选不能申请材料或导出，拒绝替换原件',async t=>{
  const base=await temp(t),dir=join(base,'HAP-Lab')
  await mkdir(dir)
  await writeFile(join(dir,'one.hap'),sample())
  await writeFile(join(dir,'two.hap'),sample({bundle:'com.example.second',permissions:[JIT]}))
  let calls=0
  const ctrl=new AbortController(),events=[]
  t.after(()=>ctrl.abort())
  const svc=await startService({home:base,port:0,base,signal:ctrl.signal,notify:e=>events.push(e),
    makeCloud:()=>({close(){}}),worker:async(_ctx,_base,targets,identity)=>{
      calls++
      assert.equal(identity,null);assert.deepEqual(targets.map(x=>x.acl),[[],[JIT]])
      return [{certificate:'t',profile:'a'},{certificate:'t',profile:'b'}]
    }})
  const origin='http://127.0.0.1:'+svc.webPort
  const post=(path,body={})=>new Promise((resolve,reject)=>{
    const req=http.request(origin+'/'+path,{method:'POST',headers:{'content-type':'application/json',origin,'x-amcl-page':'a'.repeat(64)}},res=>{
      let s='';res.on('data',b=>s+=b);res.on('end',()=>resolve({...JSON.parse(s),status:res.statusCode}))
    });req.on('error',reject);req.end(JSON.stringify(body))
  })
  async function until(expected){
    for(let i=0;i<100;i++){
      const v=await post('status')
      if(v.state===expected)return v
      await new Promise(r=>setTimeout(r,10))
    }
    assert.fail(expected)
  }
  const initial=await post('status')
  for(const port of [5,65536,svc.webPort,'12345'])assert.notEqual((await post('port',{port,revision:initial.rev})).status,200)
  const configured=await post('port',{port:23456,revision:initial.rev})
  assert.equal(configured.debugPort,23456);assert.ok(configured.wireless)
  assert.equal(configured.shareConnection,false)
  assert.equal((await post('port',{port:23456,revision:configured.rev,shareConnection:true})).status,400)
  const on=await post('port',{port:23456,revision:configured.rev,shareConnection:true,confirm:true})
  assert.equal(on.shareConnection,true)
  const off=await post('port',{port:23456,revision:on.rev,shareConnection:false})
  assert.equal(off.shareConnection,false)
  assert.notEqual((await post('port',{port:23455,revision:initial.rev})).status,200)
  assert.equal(calls,0)
  for(const changed of [false,true]){
    await post('list')
    const {rev,files}=await until('files')
    assert.deepEqual(files,['one.hap','two.hap'])
    assert.equal((await post('select',{revision:rev,indices:[0,0]})).status,400)
    await post('select',{revision:rev,indices:[0,1]})
    const v=await until('selected')
    assert.equal((await post('login',{revision:v.rev})).status,409)
    assert.equal((await post('export',{revision:v.rev,confirm:true})).status,400)
    assert.equal((await post('offline',{revision:rev,confirm:true})).status,409)
    if(changed)await writeFile(join(dir,'one.hap'),sample({bundle:'com.example.replaced'}))
    await post('offline',{revision:v.rev,confirm:true})
    if(changed)assert.equal((await until('failed')).error,'hap-changed')
    else assert.equal((await until('checked')).rows.length,2)
  }
  assert.equal(calls,1)
  const event=events.find(x=>x.state==='checked')
  assert.deepEqual([event.count,event.certificates,event.profiles],[2,1,2])
  assert.ok(!JSON.stringify(events).includes('org.example.other'))
  await post('close')
})
async function guidedFixture(t,{phone,trial,assets=['demo-unsigned.hap'],port=4844,copy=false,closed,installer}={}){
  const root=await temp(t),dir=join(root,'HAP-Lab')
  await mkdir(dir)
  const file=join(dir,'one.hap')
  await writeFile(file,sample())
  const target={...await inspectHap(file),name:'one.hap',source:{repo:'https://github.com/sample/test',tag:'1.0'}}
  if(copy)await writeFile(join(dir,target.bundle+'-abcdee01-signed.hap'),sample({signed:true}))
  const tools=new Map(),events=[],opened=[],context={tools:{register(d){tools.set(d.name,d)}}}
  const ctrl=new AbortController();t.after(()=>ctrl.abort())
  const exec={agent:{session:{id:'trial'}},signal:ctrl.signal}
  let server
  const automatic=installAgentTools(context,{active:()=>server,portFor:()=>port,signal:ctrl.signal,
    open:async(_ctx,url)=>{opened.push(url);return false},
    start:async(p,link,assistant)=>{
      server=await startService({home:root,port:p,base:root,initialLink:link,signal:ctrl.signal,
        notify:v=>events.push(v.state),assistant,phone,installer,
        onEnd:()=>{closed?.();server=null},
        resolveSource:async()=>assets.map(name=>({name,tag:'v1',size:target.bytes})),fetchTarget:async()=>target,
        loadCopy:async()=>({row:{output:'test-copy',profile:'a'.repeat(64)},appIdHash:'test',input:target.sha256}),
        validateProfile:async()=>{},makeCloud:()=>({close(){}}),worker:trial|| (async()=>assert.fail('signing not requested'))})
      return server
    }})
  const run=async(intent='install',mode='auto')=>JSON.parse((await tools.get('haplink_run').execute({url:'sample/test',intent,mode},exec)).text)
  const follow=async(r,args={})=>JSON.parse((await tools.get('haplink_follow').execute({taskId:r.taskId,cursor:r.cursor,seconds:1,...args},exec)).text)
  return {run,follow,events,opened,server:()=>server,state:()=>automatic.view(exec),target}
}
test('系统文件选择器流式导入，不采信文件名，重复导入不覆盖，副本只能回到匹配的原件',async t=>{
  const root=await temp(t),data=sample(),s=AbortSignal.timeout(12000)
  const input=async(bytes,size=bytes.length)=>ingest(root,root,Readable.from([bytes.subarray(0,16),bytes.subarray(16)]),size,s)
  const first=await input(data)
  assert.equal((await input(data)).sha256,first.sha256)
  assert.equal(first.name,'HapLink-'+first.sha256+'.hap')
  assert.equal(first.source,undefined)
  await assert.rejects(input(data,data.length+1),/link-size/)
  await assert.rejects(input(data,10),/hap-large/)
  await assert.rejects(input(sample({signed:true})),/hap-signed/)
  await assert.rejects(input(sample({declared:'org.invalid.alt'})),/hap-identity/)
  const only=await library(root,root,s)
  assert.equal(only.length,1)
  assert.equal(libraryCard(only[0]).name,undefined)
  const origin={repo:'https://github.com/owner/app',tag:'v2',name:'entry.hap',size:data.length,sha256:first.sha256,
    url:'https://github.com/owner/app/releases/download/v2/entry.hap'}
  await rememberOrigin(root,{...first,source:origin})
  const match=await localTarget(root,root,only[0].id,s)
  assert.equal(match.target.source.repo,origin.repo)
  await assert.rejects(localTarget(root,root,'../../outside',s),/hap-path/)
  await writeFile(join(root,'HAP-Lab',first.bundle+'-12345678-signed.hap'),sample({signed:true}))
  const list=await library(root,root,s)
  const signed=list.find(x=>x.signed)
  assert.equal(signed.original,only[0].id)
  const pair=await localTarget(root,root,signed.id,s)
  assert.equal(pair.preferred,first.bundle+'-12345678-signed.hap')
  await writeFile(join(root,'HAP-Lab',first.name),sample({bundle:'org.other.replaced'}))
  await assert.rejects(localTarget(root,root,only[0].id,s),/hap-changed/)
  await assert.rejects(localTarget(root,root,signed.id,s),/original-required/)
})
test('无界面模式不会启动本机网页或浏览器，缺少签名许可时给出单一准备步骤',async t=>{
  for(const intent of ['inspect','sign']){
    const f=await guidedFixture(t,{phone:()=>assert.fail('unnecessary HDC')})
    const result=await f.run(intent,'headless')
    assert.equal(f.server().webPort,undefined)
    assert.equal(result.outcome,intent==='inspect'?'inspected':'needs_setup')
    assert.equal(result.next,'stop')
    assert(!result.pageUrl)
    assert(!f.events.some(k=>['waiting','dual-loopback','ipv4-only','installing'].includes(k)))
    assert.equal(f.opened.length,0)
  }
})
test('无界面试签使用临时身份并回收结果，不复用副本、不触发安装或需授权的连接',async t=>{
  let count=0
  const f=await guidedFixture(t,{copy:true,phone:()=>assert.fail('no HDC'),installer:()=>assert.fail('no install'),
    trial:async(_ctx,_base,targets,key,_signal,report)=>{
      assert.equal(key,null);assert.equal(targets.length,1);count++;report('signing');report('clean')
      return [{sha256:'1'.repeat(64),certificate:'2'.repeat(64),profile:'3'.repeat(64)}]
    }})
  const result=await f.run('test_sign')
  assert.equal(result.outcome,'tested');assert.equal(result.mode,'headless')
  assert.equal(result.stored,false);assert.equal(result.temporary,true)
  assert.equal(count,1);assert.equal(f.server().webPort,undefined)
  assert.equal(f.events.includes('resume-check'),false)
  assert(!JSON.stringify(result).includes('2'.repeat(64)))
})
test('已有签名副本但缺少无界面安装许可时不发起调试，不展示网页，模型不能授予权限',async t=>{
  const f=await guidedFixture(t,{copy:true,phone:async()=>assert.fail('no trust prompt before permission'),
    installer:async()=>assert.fail('no automatic approval')})
  const r=await f.run('install','headless')
  assert.equal(r.outcome,'needs_setup');assert.equal(r.reason,'install')
  assert.equal(f.opened.length,0);assert.equal(f.server().webPort,undefined)
  assert.equal(r.manualCommand,'/hapdesk')
})
test('助手只查包不打开网页、不接触调试端口、不申请材料',async t=>{
  const app=await guidedFixture(t,{phone:()=>assert.fail('no HDC')})
  const result=await app.run('inspect')
  assert.equal(result.outcome,'inspected')
  assert.equal(result.sha256,app.target.sha256)
  assert.equal(result.app.bundle,app.target.bundle)
  assert.equal(result.next,'stop')
  assert.deepEqual(app.opened,[])
  assert.equal(app.events.includes('signing'),false)
})
test('只签名可直接复核已有副本，零端口、零登录、零系统安装',async t=>{
  const app=await guidedFixture(t,{port:0,copy:true,phone:()=>assert.fail('no HDC')})
  const result=await app.run('sign')
  assert.equal(result.outcome,'signed')
  assert.equal(result.resumed,true)
  assert.deepEqual(app.opened,[])
  assert(!app.events.includes('installing'))
})
test('未签过的仅导出请求先进入官方登录，不论是否已缓存端口都不提前要求信任',async t=>{
  for(const port of [0,38482]){
    const app=await guidedFixture(t,{port,phone:()=>assert.fail('no HDC before checking registered devices')})
    const r=await app.run('sign')
    assert.equal(r.attention.kind,'login')
    assert.equal(r.page,'open_link')
    assert.equal(app.opened.length,1)
    assert(!app.events.includes('authorization'))
    await app.follow(r,{action:'cancel'})
  }
})
test('多附件由本轮确认的索引接续，旧游标不得选中其他文件',async t=>{
  const app=await guidedFixture(t,{assets:['a.hap','b.hap'],phone:()=>assert.fail('no HDC')})
  const result=await app.run('inspect')
  assert.deepEqual(result.assets.map(a=>a.index),[0,1])
  assert.equal((await app.follow(result,{action:'select_asset',index:50})).next,'choose_asset')
  const ready=await app.follow(result,{action:'select_asset',index:1})
  assert.equal(ready.outcome,'inspected')
  assert.equal((await app.follow(result,{action:'select_asset',index:0})).outcome,'inspected')
  assert.equal(app.events.filter(e=>e==='downloading').length,1)
})
test('助手按回执接续，用户确认信任后自动识别同版，不重复请求登录、读取设备标识或安装',async t=>{
  let accept
  const gate=new Promise(resolve=>{accept=resolve})
  const requested=[]
  const app=await guidedFixture(t,{phone:async(_p,_signal,report,bundle,file,act)=>{
    await report('authorization');await report('trust-pending');await gate;await report('authorized')
    return act(async command=>{
      requested.push(command)
      if(command==='sdk')return '26'
      assert.equal(command,'inspect')
      return bundle+':\n'+JSON.stringify({name:bundle,versionCode:8,versionName:'2.0',appId:bundle+'_public',installTime:1,updateTime:2})
    })
  }})
  let r=await app.run()
  assert.equal(r.attention.kind,'trust')
  assert.equal(r.attention.announce,true)
  assert.equal((await app.follow(r,{action:'status'})).attention.announce,false)
  accept()
  for(let i=0;i<4&&r.next!=='stop';i++)r=await app.follow(r)
  assert.equal(r.outcome,'current')
  assert.equal(r.deviceVerified,true)
  assert.equal(r.signatureChecked,false)
  assert.deepEqual(requested,['sdk','inspect'])
  assert(!app.events.includes('waiting'));assert(!app.opened.length)
})
test('安装时没有已存端口才提醒，授权拒绝即停止，不自动再弹',async t=>{
  let count=0
  const app=await guidedFixture(t,{port:0,phone:async()=>{count++;throw Error('HDC_AUTH_FAILED')}})
  const r=await app.run()
  assert.equal(r.next,'refresh_port')
  assert.equal(count,0)
  const final=await app.follow(r,{action:'refresh_port',port:41234})
  assert.equal(final.outcome,'denied');assert.equal(final.next,'stop')
  assert.equal((await app.follow(r,{action:'reconnect'})).outcome,'denied')
  assert.equal(count,1)
})
test('系统回执超时允许就原任务重连一次，同端口不必再输入，连续超时后停止',async t=>{
  let count=0
  const f=await guidedFixture(t,{phone:async()=>{count++;throw Error('HDC_TIMEOUT')}})
  const first=await f.run()
  assert.equal(first.next,'reconnect')
  assert.equal(first.attention.kind,'retry')
  assert.equal(count,1)
  let next=await f.follow(first,{action:'reconnect'})
  for(let i=0;next.next==='wait'&&i<3;i++)next=await f.follow(next)
  assert.equal(next.taskId,first.taskId)
  assert.equal(next.next,'stop')
  assert.equal(next.outcome,'blocked')
  assert.equal(count,2)
  assert.equal((await f.follow(first,{action:'reconnect'})).outcome,'blocked')
  assert.equal(count,2)
  assert.equal(f.opened.length,0)
})
test('重连只恢复本机检查，已安装目标版本时不重签也不发起安装',async t=>{
  let count=0
  const checks=[]
  const f=await guidedFixture(t,{phone:async(port,signal,report,bundle,file,fn)=>{
    count++;assert.equal(file,null)
    if(count===1)throw Error('HDC_DISCONNECTED')
    return fn(async action=>{
      checks.push(action)
      if(action==='sdk')return '26'
      if(action==='inspect')return bundle+':\n'+JSON.stringify({name:bundle,appId:bundle+'_demo',versionCode:f.target.code,versionName:f.target.version,installTime:1,updateTime:1})
      assert.fail('unexpected operation')
    })
  }})
  const first=await f.run()
  assert.equal(first.next,'reconnect')
  let last=await f.follow(first,{action:'reconnect'})
  for(let i=0;last.next==='wait'&&i<3;i++)last=await f.follow(last)
  assert.equal(last.outcome,'current')
  assert.equal(last.taskId,first.taskId)
  assert.deepEqual(checks,['sdk','inspect'])
  assert.equal(count,2);assert.equal(f.opened.length,0)
})
test('新安装的签名副本停在本机确认页，模型没有确认安装入口',async t=>{
  let issued=0
  const app=await guidedFixture(t,{copy:true,phone:async(_p,_s,_r,_b,_f,fn)=>fn(async name=>{
    if(name==='sdk')return '26'
    if(name==='udid')return 'F'.repeat(64)
    if(name==='inspect')return 'error: failed to get information and the parameters may be wrong.'
    assert.fail('no write')
  }),installer:async()=>{issued++;assert.fail('unexpected installer')}})
  const result=await app.run()
  assert.equal(result.attention.kind,'copy')
  assert.match(result.pageUrl,/^http:\/\/127\.0\.0\.1:\d+\/$/)
  assert.equal(issued,0)
  assert.equal(app.opened.length,1)
  assert.equal((await app.follow(result,{action:'cancel'})).outcome,'cancelled')
  assert.equal(issued,0)
})

test('二进制回读只接受预期长度的规范 Base64，拒绝截断、插入文本与超长片段',()=>{
  for(const n of [1,2,3,512,393216]){
    const input=Buffer.alloc(n,169)
    const s=input.toString('base64')
    assert.deepEqual(frame(s.match(/.{1,76}/g).join('\r\n')+'\n',n),input)
    assert.throws(()=>frame(s.slice(1),n),/worker-output/)
    assert.throws(()=>frame('line '+s,n),/worker-output/)
    assert.throws(()=>frame(s,n+1),/worker-output/)
  }
})
test('缺少清理标记、证书不一致或 Profile 重复不能报告成功',()=>{
  const h=n=>String(n).repeat(64)
  const raw='HAP_OK 0 3 '+h(1)+' '+h(2)+' '+h(3)+'\nHAP_OK 1 4 '+h(4)+' '+h(2)+' '+h(5)+'\nHAP_CLOSED'
  assert.equal(parseResults(raw,2).length,2)
  for(const bad of [raw.replace(h(2),h(7)),raw.replace(h(3),h(5)),raw.replace('HAP_CLOSED',''),raw.replace('OK 1','OK 3')]){
    assert.throws(()=>parseResults(bad,2),/hap-result/)
  }
  assert.throws(()=>seal('not-a-key',{},h(0)),/transport/)
})

test('过早的未授权通知保留进度，默认等待与普通重连均不再弹窗，用户要求后仅发起一轮',async t=>{
  let count=0
  const app=await guidedFixture(t,{phone:async(_p,_s,report,bundle,file,act)=>{
    count++
    await report('socket');await report('authorization');await report('trust-pending')
    if(count===1)throw Object.assign(Error('HDC_AUTH_FAILED'),{notice:'E000003',elapsed:187,promptEnded:true})
    await report('trust-verifying');await report('authorized')
    return act(async command=>command==='sdk'?'26':bundle+':\n'+JSON.stringify({
      name:bundle,versionCode:8,versionName:'2.0',appId:bundle+'_public',installTime:1,updateTime:2}))
  }})
  const first=await app.run()
  assert.equal(first.next,'ask_trust_again')
  assert.equal(first.attention.kind,'trust_again')
  assert.equal(first.attention.announce,true)
  assert.equal((await app.follow(first,{action:'status'})).attention.announce,false)
  assert.equal((await app.follow(first,{action:'reconnect'})).next,'ask_trust_again')
  assert.equal(count,1)
  let last=await app.follow(first,{action:'request_trust'})
  for(let attempts=0;last.next==='wait'&&attempts<3;attempts++)last=await app.follow(last)
  assert.equal(last.next,'stop')
  assert.equal(last.outcome,'current')
  assert.equal(last.taskId,first.taskId)
  assert.equal(last.deviceVerified,true)
  assert.equal(count,2)
  assert.equal((await app.follow(first,{action:'request_trust'})).outcome,'current')
  assert.equal(count,2)
  assert.equal(app.opened.length,0)
})

test('用户停留超过 12 秒阅读信任提示时保留原连接，确认一次即继续，不重复提醒',async t=>{
  let approve,connections=0
  const accepted=new Promise(resolve=>{approve=resolve})
  const app=await guidedFixture(t,{phone:async(_port,_signal,report,bundle,file,run)=>{
    connections++
    await report('socket');await report('authorization');await report('trust-pending');await accepted
    await report('trust-verifying');await report('authorized')
    return run(async k=>k==='sdk'?'26':bundle+':\n'+JSON.stringify({
      name:bundle,versionName:'2.0',versionCode:8,appId:bundle+'_checked',installTime:3,updateTime:4}))
  }})
  const first=await app.run()
  assert.equal(first.next,'wait');assert.equal(first.attention.kind,'trust');assert(first.attention.announce)
  assert.equal(first.follow.taskId,first.taskId)
  const waiting=await app.follow(first,{seconds:13})
  assert.equal(waiting.next,'wait');assert.equal(waiting.mayReconnect,true)
  assert.equal(waiting.attention.id,first.attention.id)
  assert.equal(waiting.attention.announce,false)
  const stale=await app.follow(first,{action:'reconnect'})
  assert.equal(stale.next,'wait');assert.equal(connections,1)
  const done=app.follow(waiting,{seconds:5})
  approve()
  const result=await done
  assert.equal(result.outcome,'current');assert.equal(result.next,'stop');assert.equal(result.deviceVerified,true)
  assert.equal(connections,1);assert.equal(result.taskId,first.taskId);assert(!app.events.includes('reconnecting'))
})
