import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {createFeed,summarize} from '../lib/agent/feed.js'
import {installAgentTools,present} from '../lib/agent/tools.js'
import {registerSkill,skill,checkAssistant} from '../lib/agent/skill.js'
import {savedPort,preferredAsset,allowedUpdate} from '../lib/agent/policy.js'

const target={bundle:'org.example.test',version:'2.0',code:2,source:{repo:'https://github.com/example/test',tag:'v2'},
  permissions:['ohos.permission.INTERNET'],acl:[],bytes:6842,sha256:'c'.repeat(64)}
const bundle={version:'1.0',code:1,appIdHash:'verified'}
const profile='b'.repeat(64)
const prior={...target,...bundle,repo:target.source.repo,allowUpdates:true,approvedProfile:profile}
const review={profileAction:'reuse',deviceKnown:true,existing:true}
test('助手只继续本人记住的同源、同签、同授权更新，权限或设备变化必须停止',()=>{
  const ok=more=>allowedUpdate({intent:'install',target,before:bundle,review,prior,profile,signer:bundle.appIdHash,...more})
  assert.equal(ok({}),true)
  for(const changed of [{intent:'sign'},{before:null},{profile:undefined},{profile:'a'.repeat(64)},{signer:'different'},
    {prior:{...prior,allowUpdates:false}},{target:{...target,code:1}},{target:{...target,bundle:'org.example.other'}},
    {target:{...target,source:{repo:target.source.repo+'2'}}},{target:{...target,permissions:['ohos.permission.READ_IMAGEVIDEO']}},
    {target:{...target,acl:['new']}},{review:{...review,deviceKnown:false}},{review:{...review,profileAction:'create'}},
    {review:{...review,requiresBackup:true}},{before:{...bundle,appIdHash:'changed'}}])assert.ok(!ok(changed))
})
test('技能运行时注册体与备用工具内容一致，旧宿主可退回内置说明',async()=>{
  assert.equal(registerSkill({})(),'fallback')
  let registered
  const status=registerSkill({inject(deps,apply){assert.deepEqual(deps,['skills']);apply({skills:{
    register(s){registered=s},async get(name){assert.equal(name,'haplink');return registered}
  }})}})
  await sleep(0)
  assert.equal(status(),'verified')
  assert.equal(registered.content,skill.content)
  assert.ok(registered.invocation.modelInvocable)
})
test('对话目录和模型可调用标记独立验证，未建立调用上下文时不给出工具成功的结论',async()=>{
  let item
  const registration=registerSkill({skills:{
    register(s){item=s},get:async()=>item,snapshot:async()=>({skills:[item]})
  }})
  await sleep(0)
  const context={tools:{execute:async()=>{throw Object.assign(Error('context'),{code:'TOOL_REGISTRY_UNAVAILABLE'})}}}
  const v=await checkAssistant(context,registration,AbortSignal.timeout(500))
  assert.equal(v.registry,'verified');assert.equal(v.modelCatalog,true);assert.equal(v.tool,'not-active')
  item={...item,invocation:{modelInvocable:false,userInvocable:true}}
  assert.equal(await registration.available(AbortSignal.timeout(500)),false)
})
test('附件不唯一时仅选唯一明确未签名且适合手机的附件，不能猜测两个候选',()=>{
  const get=names=>preferredAsset(names.map(name=>({name})))
  assert.equal(get(['a.hap','b-unsigned.hap','x86_64-unsigned.hap']),1)
  assert.equal(get(['entry-unsigned.hap','feature-unsigned.hap']),-1)
  assert.equal(get(['a.hap','b.hap']),-1)
  assert.equal(get(['one.hap']),0)
})
test('端口只取宿主授权缓存，不使用不明确的工作区或外部路径',async()=>{
  for(const path of ['',null,'/tmp','../data/storage','/data/storage/../../test','C:/','/storage/Users/currentUser/Download'])
    assert.equal(await savedPort(path),0)
})
test('同一信任或登录只提醒一次，不向模型投影账号、回调或签名材料',async()=>{
  const feed=createFeed('install')
  const waiter=feed.wait(feed.snapshot().cursor,1500)
  const sensitive={uid:'secret-account',team:'secret-name',deviceTag:'secret-tag',challenge:'secret-nonce',
    owner:'secret-owner',rows:[{output:'secret-output',profile:'secret-blob'}]}
  feed.publish({state:'authorization',...sensitive,targets:[{...target,untrusted:'secret-private'}]})
  const alert=await waiter
  assert.equal(alert.attention.kind,'trust')
  const first=feed.snapshot(true)
  assert.equal(first.attention.announce,true)
  feed.publish({state:'trust-pending',...sensitive})
  const repeat=feed.snapshot(true)
  assert.equal(first.attention.id,repeat.attention.id);assert.equal(repeat.attention.announce,false)
  feed.publish({state:'trust-pending',stalled:true,canReconnect:true})
  const slow=feed.snapshot(true)
  assert.equal(slow.next,'wait')
  assert.equal(slow.mayReconnect,true)
  assert.equal(slow.attention.id,first.attention.id)
  assert.equal(slow.attention.announce,false)
  assert(!slow.attention.action)
  feed.publish({state:'agent-login',...sensitive})
  assert.equal(feed.snapshot(true).attention.announce,true)
  feed.publish({state:'waiting',...sensitive})
  assert.equal(feed.snapshot(true).attention.announce,false)
  assert.match(feed.snapshot().note,/等待华为授权返回/)
  assert(!JSON.stringify([alert,repeat,feed.snapshot()]).includes('secret-'))
  assert.match(present({},{content:[{type:'text',text:JSON.stringify(first)}]}).title,/需要你操作/)
  assert.doesNotMatch(present({},{content:[{type:'text',text:JSON.stringify(repeat)}]}).title,/需要你操作|请点|请在/)
  assert.equal(repeat.attention.action,undefined);assert.equal(repeat.attention.title,undefined)
  assert.match(repeat.note,/等待系统信任回执/)
  assert.equal(present({},{}),undefined)
})
test('等待聚合中间进度，取消单次等待不取消底层任务，只有本轮核实通过才报告安装',async()=>{
  const f=createFeed('install'),ctrl=new AbortController()
  const wait=f.wait(f.snapshot().cursor,1000,ctrl.signal)
  f.publish({state:'downloading',progress:{completed:10,total:13}})
  assert.equal(f.snapshot().percent,76)
  ctrl.abort();await assert.rejects(wait,e=>e.name==='AbortError')
  const wait2=f.wait(f.snapshot().cursor,1000)
  f.publish({state:'installing'})
  f.publish({state:'installed',targets:[target],result:{version:'1.0',code:1}})
  assert.equal(f.snapshot().verified,undefined)
  const check=await wait2
  assert.equal(check.next,'verify')
  assert.equal(check.verified,undefined)
  const waitForConfirmed=f.wait(check.cursor,1000)
  f.publish({state:'install-verify'})
  f.publish({state:'installed',targets:[target],result:{version:'2.0',code:2,mode:'first'}})
  assert.equal((await waitForConfirmed).verified,true)
  f.publish({state:'closed'});assert.equal(f.snapshot().outcome,'installed')
  assert.equal(summarize({state:'uncertain'},'install').next,'verify')
  assert.equal(summarize({state:'uncertain',checkedOnce:true},'install').outcome,'unverified')
  assert.equal(summarize({state:'exported',rows:[{output:'signed'}]},'sign').outcome,'signed')
  assert.equal(summarize({state:'selected',error:'HDC_AUTH_FAILED'},'install').outcome,'denied')
})
function mock(t,first,port=0){
  const tools=new Map(),calls=[],opens=[],ctrl=new AbortController()
  let service,feed,count=0,portValue=port
  t.after(()=>ctrl.abort())
  const ctx={tools:{register(d){tools.set(d.name,d)}}}
  const api=installAgentTools(ctx,{active:()=>service,signal:ctrl.signal,portFor:async()=>portValue,
    start:async(p,link,f)=>{
      count++;feed=f
      service={pageClaimed:false,webPort:32678,close(){service=null},async follow(action,params){
        calls.push([action,params])
        if(action==='refresh_port')feed.publish({state:'authorization',targets:[target]})
        if(action==='cancel')feed.publish({state:'closed'})
        return true
      }}
      f.publish(first)
      return service
    },open:async(_ctx,url)=>{opens.push(url);return true}})
  const run=async(name,args,user='same')=>JSON.parse((await tools.get('haplink_'+name).execute(args,{agent:{session:{id:user}},signal:ctrl.signal})).text)
  return {api,calls,run,opens,tools,port:n=>portValue=n,feed:()=>feed,count:()=>count}
}
test('模型重复发起返回同一任务，跨对话不能读取、取消或切换活任务',async t=>{
  const m=mock(t,{state:'agent-login',targets:[target]})
  const params={url:'example/test',intent:'install'}
  const initial=await m.run('run',params)
  assert.equal(initial.attention.kind,'login')
  assert.equal(initial.page,'opened');assert(!initial.pageUrl)
  assert.equal((await m.run('run',params)).taskId,initial.taskId)
  assert.equal((await m.run('run',{...params,url:'AMCL'})).outcome,'busy')
  assert.equal((await m.run('run',params,'another')).outcome,'busy')
  assert.equal(m.count(),1);assert.equal(m.opens.length,1)
  const args={taskId:initial.taskId,cursor:initial.cursor,action:'cancel'}
  assert.equal((await m.run('follow',args,'another')).outcome,'unknown')
  assert.equal((await m.run('follow',{...args,taskId:randomUUID()})).outcome,'unknown')
  await m.run('follow',{...args,cursor:0})
  assert.equal(m.calls.length,0)
  assert.equal((await m.run('follow',args)).outcome,'cancelled')
  assert.equal(m.calls.length,1)
  assert.equal((await m.tools.get('haplink_guide').execute({})).text,skill.content)
})
test('无页面的检查结束后可切换对话，新请求不继承旧任务或账号',async t=>{
  const m=mock(t,{state:'agent-inspected',targets:[target]})
  const a=await m.run('run',{url:'AMCL',intent:'inspect'},'first')
  assert.equal(a.outcome,'inspected')
  const b=await m.run('run',{url:'sample/test',intent:'inspect'},'second')
  assert.equal(b.outcome,'inspected')
  assert.notEqual(a.taskId,b.taskId)
  assert.equal(m.count(),2)
  assert.equal((await m.run('follow',{taskId:b.taskId,cursor:b.cursor},'first')).outcome,'unknown')
})
test('导航工具先结束、网页稍后报到时，不重复提示链接或重开授权',async t=>{
  const ctx={tools:{register(tool){ctx[tool.name]=tool}}}
  const ctrl=new AbortController();t.after(()=>ctrl.abort())
  let service,opens=0
  installAgentTools(ctx,{signal:ctrl.signal,active:()=>service,portFor:async()=>3456,
    async start(port,url,feed){
      feed.publish({state:'agent-login',targets:[target]})
      return service={pageClaimed:false,webPort:31561}
    },
    async open(){opens++;setTimeout(()=>service.pageClaimed=true,120);return false}})
  const exec={agent:{session:{id:'same'}},signal:ctrl.signal}
  const r=JSON.parse((await ctx.haplink_run.execute({url:'AMCL',intent:'sign'},exec)).text)
  assert.equal(r.page,'active')
  assert.equal(r.pageUrl,undefined)
  assert.equal(opens,1)
})

test('普通等待发现 DSHM 新保存的端口就接续，不要求用户发端口或回复已点',async t=>{
  const m=mock(t,{state:'agent-port',targets:[target]})
  const r=await m.run('run',{url:'AMCL',intent:'install'})
  assert.equal(r.next,'refresh_port');assert.equal(r.attention.kind,'port');assert.equal(m.opens.length,0)
  m.port(39002)
  const next=await m.run('follow',{taskId:r.taskId,cursor:r.cursor,seconds:1})
  assert.equal(next.attention.kind,'trust')
  assert.equal(m.calls[0][1].port,39002)
  assert.equal(m.count(),1)
})
test('模型参数里没有批准、信任或凭据通道，不能越过手机授权',async t=>{
  const m=mock(t,{state:'authorization'})
  for(const [name,params] of [['run',{intent:'install',url:'AMCL'}],['follow',{taskId:'id',cursor:1}]]){
    const op=m.tools.get('haplink_'+name)
    for(const field of ['confirm','allowNew','allowUpdates','saveManual','assistantAccess','assistantUpdates','setScope','permission','password','backup','trust','credentials','profile','shell']){
      await assert.rejects(op.execute({...params,[field]:true},{agent:{session:{id:'a'}}}))
    }
  }
  assert.equal(m.count(),0)
})
