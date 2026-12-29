import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {managedStore} from '../lib/link/account.js'
import {app,sha} from '../lib/p4/pki.js'
import {sameVersionAllowed,permissions,setScope,takeSameVersion} from '../lib/agent/access.js'
import {installAgentTools} from '../lib/agent/tools.js'
const hash=tag=>createHash('sha256').update(tag).digest('hex')
const device='C'.repeat(64),repo='https://github.com/example/test-package'
const target={version:'1.0.0',code:20,bundle:'com.example.local',source:{repo},sha256:hash('public-fixture'),permissions:[],acl:[]}
const before={code:20,version:'1.0.0',appIdHash:hash('appId'),at:1,updated:4}
const prior={...before,bundle:target.bundle,repo,sha256:target.sha256}
function rule(){
 return {id:sha(JSON.stringify([target.bundle,repo.toLowerCase()])),bundle:target.bundle,code:20,version:target.version,input:target.sha256,repo,
   profileHash:hash('test-profile'),certificate:hash('test-certificate'),appIdHash:prior.appIdHash,expires:Math.floor(Date.now()/1000)+3600,
   permissions:[],acl:[],scope:'install',deviceHash:sha(device),updates:false}
}
async function setup(t){
 const home=await mkdtemp(join(tmpdir(),'haplink-approve-'))
 t.after(()=>rm(home,{recursive:true,force:true}))
 const uid='haplink-local',team='device-permissions-v1',item=rule()
 const store=await managedStore(join(home,'haplink-permissions'),uid,team)
 const handle=await store.unlock(null,true)
 try{await handle.save({schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),rules:[item]})}
 finally{handle.close()}
 return {home,id:item.id}
}
test('普通签装权限不等于同版重签。来源、原件、版本与签名都必须一致',()=>{
 const r=rule();assert.equal(sameVersionAllowed(r,target,prior),false)
 const now=Date.now()
 const ok={...r,resignUntil:now+900000,resignId:randomBytes(16).toString('hex')}
 assert.equal(sameVersionAllowed(ok,target,prior,now),true)
 assert.equal(sameVersionAllowed(ok,target,prior,now+900001),false)
 for(const changed of [{sha256:hash('changed')},{code:19},{version:'0.8'},{bundle:'com.example.wrong'},{repo:repo+'/other'},{appIdHash:hash('old')}]){
   assert.equal(sameVersionAllowed(ok,target,{...prior,...changed}),false)
 }
 for(const changed of [{scope:'manual'},{scope:'sign'},{resignId:''},{resignUntil:now+1000000},{input:hash('changed')}])
   assert.equal(sameVersionAllowed({...ok,...changed},target,prior,now),false)
})
test('重签的临时许可不支持其他设备、无现装包或错误签名，两个并发请求也只能用一次',async t=>{
 const {home,id}=await setup(t)
 await setScope(home,id,'install',false,true)
 assert((await permissions(home))[0].resignUntil>Date.now())
 const use=(pkg=before,dev=device)=>takeSameVersion(home,target,prior,pkg,dev)
 await assert.rejects(use(null),/resign-required/)
 await assert.rejects(use(before,'D'.repeat(64)),/resign-required/)
 await assert.rejects(use({...before,appIdHash:hash('old')}),/resign-required/)
 const a=await Promise.allSettled([use(),use()])
 assert.equal(a.filter(x=>x.status==='fulfilled').length,1)
 assert.equal((await permissions(home))[0].resignUntil,undefined)
 await assert.rejects(use(),/resign-required/)
 await setScope(home,id,'install',false,true)
 await setScope(home,id,'manual',false)
 await assert.rejects(use(),/resign-required/)
 await assert.rejects(setScope(home,id,'sign',false,true),/install-confirm/)
})
test('同版重签只能以明确的无界面安装意图发起，模型不能写入许可',async()=>{
 const tools=new Map(),api=installAgentTools({tools:{register(k){tools.set(k.name,k)}}},{
  start:async()=>assert.fail('无效输入不应启动服务'),active:()=>null,signal:AbortSignal.timeout(3000)
 })
 for(const args of [{intent:'sign',mode:'headless'},{intent:'install',mode:'auto'},{intent:'inspect',mode:'headless'}]){
  await assert.rejects(tools.get('haplink_run').execute({...args,sameVersion:'resign',url:repo}),/unsupported-mode/)
 }
 const params=tools.get('haplink_run').parameters||{}
 assert(!('saveLogin'in params)&&!('grant'in params)&&!('setScope'in params))
 assert.equal(api.running,false)
})
