import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm,readdir,readFile,writeFile,stat,symlink,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
const {request}=createRequire(import.meta.url)('node:http')
import {developerLoginStore} from '../lib/p4/session.js'
import {createCloud} from '../lib/p4/cloud.js'
import {startService} from '../lib/p4/service.js'
import {createFeed} from '../lib/agent/feed.js'

async function setup(t){
 const home=await mkdtemp(join(tmpdir(),'haplink-session-'))
 const dir=join(home,'haplink-developer')
 const control=new AbortController(),signal=control.signal
 t.after(async()=>{control.abort();await rm(home,{recursive:true,force:true})})
 let now=Date.now()
 const store=developerLoginStore(home,signal,()=>now)
 const env={ticket:randomUUID(),access:randomUUID(),temporary:randomUUID(),uid:'93111224',group:'30120109',
  denied:false,offline:false,reverse:false,calls:[]}
 const reply=o=>Buffer.from(JSON.stringify(o))
 const provider=async(url,options)=>{
  const path=new URL(url).pathname
  env.calls.push(path.split('/').slice(-2).join('/'))
  if(path.endsWith('temptoken/check'))return Buffer.from(env.ticket)
  if(path.endsWith('jwToken/check')){
   if(env.offline)throw Error('network')
   assert.equal(options.headers.jwtToken,env.ticket)
   return env.denied?reply({status:false}):reply({userId:env.uid,accessToken:env.access})
  }
  if(path.endsWith('user-team-list')){
   assert.equal(options.headers.oauth2Token,env.access)
   const teams=[{id:env.uid},{id:env.group,teamName:'工作室'}]
   return reply({teams:env.reverse?teams.reverse():teams})
  }
  if(path.endsWith('/cert/list')){assert.equal(options.headers.teamId,env.group);return reply({certList:[]})}
  throw Error('no extra transactions')
 }
 const cloud=()=>createCloud(signal,provider,store)
 const authenticate=async api=>{await api.login({temporary:env.temporary,site:'CN'});api.select(1)}
 const save=async()=>{const first=cloud();await authenticate(first);const x=await first.remember(true);first.close();return x}
 return {store,env,signal,home,dir,cloud,save,authenticate,control,provider,advance:value=>{now+=value}}
}
test('普通登录与结束会话默认不留记录。未选择团队或未确认时不能保存',async t=>{
 const {cloud,dir,store,env}=await setup(t)
 const api=cloud()
 await assert.rejects(api.remember(true),/login-confirm/)
 await api.login({temporary:env.temporary,site:'CN'})
 await assert.rejects(api.remember(true),/login-confirm/)
 api.select(1)
 await assert.rejects(api.remember(false),/login-confirm/)
 api.close()
 assert.equal((await store.status()).saved,false)
 await assert.rejects(stat(dir),e=>e.code==='ENOENT')
})
test('已同意时仅保留加密的开发者授权，重开时在线核验账号并按团队 ID 恢复',async t=>{
 const {store,save,env,cloud,dir}=await setup(t)
 const info=await save()
 assert.deepEqual(Object.keys(info).sort(),['saved','until'])
 const files=await readdir(dir);assert.deepEqual(files.sort(),['device.key','login.bin'])
 for(const name of files){
  const buf=await readFile(join(dir,name))
  for(const value of [env.ticket,env.access,env.temporary,env.uid,env.group])assert(!buf.includes(value))
 }
 env.reverse=true;env.access=randomUUID()
 const restored=cloud(),r=await restored.restore()
 assert.equal(r.selected.index,0);assert.equal(r.selected.label,'工作室')
 assert.equal(r.until,info.until);assert.equal((await restored.remember(true)).until,info.until)
 await restored.certificates()
 assert.equal(env.calls.filter(x=>x==='temptoken/check').length,1)
 assert.equal(env.calls.filter(x=>x==='jwToken/check').length,2)
 assert.deepEqual(await store.status(),info)
 await store.forget()
 await assert.rejects(restored.certificates(),/expired/)
 assert.deepEqual(await readdir(dir),[])
 assert.equal(await cloud().restore(),null)
})
test('网络中断时保留记录并允许重新核验，不发起登录；明确过期则清除',async t=>{
 const {store,save,cloud,env}=await setup(t)
 await save();env.offline=true
 const api=cloud()
 await assert.rejects(api.restore(),/network/);assert.equal((await store.status()).saved,true)
 env.offline=false;assert.equal((await api.restore()).selected.index,1)
 api.close();env.denied=true
 await assert.rejects(cloud().restore(),/expired/)
 assert.equal((await store.status()).saved,false)
 assert.equal(env.calls.filter(x=>x==='temptoken/check').length,1)
})
for(const item of ['uid','group']){
 test('开发者授权恢复时 '+item+' 变化不自动切换身份',async t=>{
  const {store,save,cloud,env}=await setup(t)
  await save();env[item]='60002229'
  await assert.rejects(cloud().restore(),/identity/)
  assert.equal((await store.status()).saved,false)
  assert(!env.calls.includes('cert/list'))
 })
}
test('本地保留期限不能因重复使用而延长。过期或大幅回拨时清除',async t=>{
 const {store,save,advance}=await setup(t)
 await save();advance(7*86400000);assert.equal(await store.read(),null)
 await save();advance(-600000);assert.equal(await store.read(),null)
})
test('文件损坏、旧写入和取消时拒绝使用，清除登录不触碰其他私有文件',async t=>{
 const {store,save,dir,cloud,control,env}=await setup(t)
 await save()
 const old=(await store.read()).rev;env.ticket=randomUUID();await save()
 await store.forget(old);assert.equal((await store.status()).saved,true)
 const p=join(dir,'login.bin'),bytes=await readFile(p)
 bytes[bytes.length-1]^=1;await writeFile(p,bytes)
 await assert.rejects(cloud().restore(),/login-store/)
 await writeFile(join(dir,'unrelated'),'keep')
 await store.forget();assert.deepEqual(await readdir(dir),['unrelated'])
 control.abort();await assert.rejects(store.read(),e=>e.name==='AbortError')
})
test('账户目录不能指向公共下载区或通过目录链接访问外部文件',async t=>{
 const {home,signal,dir,store}=await setup(t)
 assert.throws(()=>developerLoginStore('/storage/Users/currentUser/Download',signal),/login-store/)
 const real=join(home,'real')
 await mkdir(real)
 await symlink(real,dir,process.platform==='win32'?'junction':'dir')
 await assert.rejects(store.status(),/login-store/)
 await assert.rejects(store.forget(),/login-store/)
})
async function service(t,q){
 const events=[],abort=new AbortController()
 const s=await startService({home:q.home,base:q.home,port:0,signal:abort.signal,
  makeCloud:(signal,_send,box)=>createCloud(signal,q.provider,box),notify:e=>events.push(e)})
 t.after(()=>{s.close();abort.abort()})
 const origin='http://127.0.0.1:'+s.webPort,tab=randomUUID().replaceAll('-','').repeat(2)
 const post=(action,body={})=>new Promise((resolve,reject)=>{
  const req=request(origin+'/'+action,{method:'POST',headers:{origin,'content-type':'application/json','x-amcl-page':tab}},res=>{
   let raw='';res.on('data',b=>{raw+=b});res.on('end',()=>resolve({code:res.statusCode,value:raw?JSON.parse(raw):{}}))
  })
  req.on('error',reject);req.end(JSON.stringify(body))
 })
 const state=async name=>{
  for(let i=0;i<100;i++){
   const v=(await post('status')).value
   if(v.state===name)return v
   await new Promise(resolve=>setTimeout(resolve,18))
  }
  throw Error('missing '+name)
 }
 const dash=await post('dashboard')
 assert.equal(dash.code,200)
 return {s,post,state,events,dash:dash.value}
}
test('重启工作台后可由本机重新核验和退出。页面与通知不包含登录材料',async t=>{
 const q=await setup(t);await q.save()
 const {s,post,state,events,dash}=await service(t,q)
 assert(dash.loginInfo.saved);assert(!dash.active)
 const restored=await post('account',{revision:dash.rev})
 assert.equal(restored.code,200);assert(!restored.value.login)
 const v=await state('start')
 assert(v.restoredLogin&&v.sameSession&&v.loginInfo.saved)
 assert.equal((await post('signout',{revision:v.rev})).code,400)
 const closed=await post('signout',{revision:v.rev,confirm:true})
 assert.equal(closed.code,200);assert(!closed.value.sameSession&&!closed.value.loginInfo.saved)
 assert(!JSON.stringify([events,restored,v,dash,closed]).includes(q.env.uid))
 for(const z of [q.env.ticket,q.env.access,q.env.temporary])assert(!JSON.stringify([events,restored,v,dash,closed]).includes(z))
 assert.equal(await q.store.read(),null)
 s.close()
})
test('账号页断网只显示重试核验。恢复后不再拉起官方登录',async t=>{
 const q=await setup(t);await q.save();q.env.offline=true
 const {post,state,dash}=await service(t,q)
 await post('account',{revision:dash.rev})
 const failed=await state('login-unavailable');assert.equal(failed.error,'login-unavailable')
 assert.equal((await q.store.status()).saved,true);q.env.offline=false
 await post('check-login',{revision:failed.rev})
 assert((await state('start')).sameSession)
 assert.equal(q.env.calls.filter(x=>x==='temptoken/check').length,1)
})
test('仅保存账号不能升级为助手权限。无界面任务不读取登录库、不打开页面',async t=>{
 const q=await setup(t);await q.save()
 const feed=createFeed('install','headless')
 const s=await startService({home:q.home,base:q.home,port:0,signal:q.signal,assistant:feed,makeLoginStore:()=>assert.fail('online access')})
 assert(!s.webPort);assert.equal(q.env.calls.length,3)
 s.close()
})

test('离线存储检查模拟两次进程启动。测试密文与真实账号完全分开，验证后清除',async t=>{
 const {storageCheck}=await import('../lib/p4/storage-check.js')
 const q=await setup(t);const actual=await q.save()
 const first=storageCheck(q.home,q.signal,Date.now,'a'.repeat(32))
 assert.equal(await first.probe(),'idle')
 assert.equal(await first.set(true),'armed')
 assert.equal(await first.probe(),'armed')
 assert.deepEqual(await q.store.status(),actual)
 const checkPath=join(q.home,'haplink-login-check')
 const testFiles=await readdir(checkPath)
 assert.deepEqual(testFiles.sort(),['device.key','login.bin'])
 const bytes=await readFile(join(checkPath,'login.bin'))
 for(const content of [q.env.uid,q.env.access,q.env.ticket,'LOCAL-CHECK-'])assert(!bytes.includes(content))
 const next=storageCheck(q.home,q.signal,Date.now,'b'.repeat(32))
 assert.equal(await next.probe(),'passed')
 assert.deepEqual(await readdir(checkPath),[])
 assert.deepEqual(await q.store.status(),actual)
 assert.equal(await next.set(false),'idle')
 assert.equal(await next.probe(),'idle')
})
test('存储检查有独立的 15 分钟时限，不保留明文和过期标记',async t=>{
 const {storageCheck}=await import('../lib/p4/storage-check.js')
 const q=await setup(t);let now=Date.now()
 const a=storageCheck(q.home,q.signal,()=>now,'1'.repeat(32))
 assert.equal(await a.set(true),'armed')
 now+=900001
 assert.equal(await storageCheck(q.home,q.signal,()=>now,'2'.repeat(32)).probe(),'idle')
 assert.deepEqual(await readdir(join(q.home,'haplink-login-check')),[])
 assert.equal(await q.store.read(),null)
 assert.equal(q.env.calls.length,0)
})
test('回跳只使用原始宿主入口，不携带回调内容；超时页面不自行跳转',async()=>{
 const {providerReturn}=await import('../lib/p4/return.js')
 const n='e'.repeat(32)
 const accepted=providerReturn(n,true),closed=providerReturn(n,false)
 assert.equal((accepted.match(/location\.replace/g)||[]).length,1)
 assert(accepted.includes('dsh://open')&&accepted.includes('返回 DSHM'))
 assert(!/tempToken|[?&]code=|jwt|storage|location\.search|document\.cookie|fetch\(/i.test(accepted))
 assert(!closed.includes('<script')&&closed.includes('本次授权请求已结束')&&closed.includes('返回 DSHM'))
 assert.throws(()=>providerReturn('unknown'),/callback/)
})
test('登录存储自检只能由当前工作台显式开启和关闭，不接收外部材料',async t=>{
 const q=await setup(t)
 const svc=await service(t,q)
 let rev=svc.dash.rev
 for(const body of [{enabled:true},{enabled:'true',confirm:true},{enabled:true,confirm:true,input:'other'}]){
  assert.notEqual((await svc.post('storage-test',{...body,revision:rev})).code,200)
 }
 const step=await svc.post('storage-test',{enabled:true,confirm:true,revision:rev})
 assert.equal(step.code,200);const armed=await svc.state('start')
 assert.equal(armed.storageTest,'armed')
 rev=armed.rev
 await svc.post('storage-test',{enabled:false,confirm:true,revision:rev})
 assert.equal((await svc.state('start')).storageTest,'idle')
 assert.equal(await q.store.read(),null);assert.equal(q.env.calls.length,0)
})
