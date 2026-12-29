import assert from 'node:assert/strict'
import {createCloud} from '../lib/p4/cloud.js'
import {app,jit,sha} from '../lib/p4/pki.js'
import {preparation} from '../lib/p4/prepare.js'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
const number='A'.repeat(64)
const secret=()=>randomUUID()
function mockApi(action){
 return createCloud(AbortSignal.timeout(30000),async(url,opts)=>{
  const u=new URL(url)
  if(u.pathname.endsWith('temptoken/check'))return Buffer.from(secret())
  if(u.pathname.endsWith('jwToken/check'))return Buffer.from(JSON.stringify({userId:'31',accessToken:secret()}))
  if(u.pathname.endsWith('user-team-list'))return Buffer.from('{"teams":[{"id":"31"}]}')
  if(u.hostname==='connect-api.cloud.huawei.com'){assert.equal(opts.headers.teamId,'31'); assert.ok(opts.headers.oauth2Token)}
  const response=await action(u,opts)
  return Buffer.isBuffer(response)?response:Buffer.from(JSON.stringify(response))
 })
}
async function auth(fn){const api=mockApi(fn);await api.login({temporary:secret(),site:'CN'});api.select(0);return api}
test('设备分页精确查重，新增请求仅绑定本机和调试类型，未指定目标时保留 AMCL 快捷入口',async()=>{
 let pages=0,adds=0
 const api=await auth((u,o)=>{
   if(u.pathname.endsWith('/device/list')){
     pages++;return {list:pages===1?Array.from({length:100},()=>({udid:'not-this-device'})):[{udid:number.toLowerCase(),id:888}]}
   }
   if(u.pathname.endsWith('/device/add')){
     adds++;assert.equal(o.body.deviceType,'4');assert.equal(o.body.udid,number);return {ret:{code:0}}
   }
   assert.ok(u.pathname.endsWith('/ide/test/provision/add'))
   assert.deepEqual(o.body,{certList:['70'],deviceList:['888'],packageName:app,provisionName:app,aclPermissionList:[jit]})
   return {provisionInfo:{provisionObjectId:'object'}}
 })
 assert.equal(await api.device(number),'888')
 assert.equal(pages,2)
 await api.register(number,'AMCL_test')
 assert.equal(adds,1)
 assert.equal(await api.createProfile('70','888'),'object')
})
test('普通应用使用原证书与已登记设备，不继承 AMCL 的 JIT',async()=>{
 const target={bundle:'com.example.plain',acl:[]}
 const api=await auth((u,o)=>{
   assert.ok(u.pathname.endsWith('/ide/test/provision/add'))
   assert.deepEqual(o.body,{certList:['70'],deviceList:['888'],packageName:target.bundle,provisionName:target.bundle,aclPermissionList:[]})
   return {provisionInfo:{provisionObjectId:'generic'}}
 })
 assert.equal(await api.createProfile('70','888',target),'generic')
})
test('CDN 不带认证头；摘要不符合时拒绝',async()=>{
 const api=await auth((u,o)=>{
   if(u.pathname.endsWith('reapply'))return {urlsInfo:[{newUrl:'https://unit.huawei.com/file',sha256:sha('expected')}]}
   assert.equal(o.headers,undefined)
   return Buffer.from('wrong')
 })
 await assert.rejects(api.material('one'),/digest/)
})
test('证书新增响应丢失，关闭后重新授权不会重复申请',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'p4-uncertain-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const pwd=secret()
 let attempts=0
 const fake={select:()=>({uid:'u',team:'t'}),certificates:async()=>[],device:async()=>'123',
   createCert:async()=>{attempts++;throw Error('network')}}
 for(const why of [/network/,/check-cert/]){
   const flow=preparation({home:dir,cloud:fake,signal:AbortSignal.timeout(5000),progress:()=>{}})
   await flow.inspect(0,async()=>number)
   await assert.rejects(flow.submit(pwd,true,false,-1,null,true),why)
   flow.clear()
 }
 assert.equal(attempts,1)
})
test('确认前被取消不会触发云端写',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'p4-cancel-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const ctrl=new AbortController()
 const fake={select:()=>({uid:'a',team:'b'}),certificates:async()=>[],device:async()=>'',createCert:()=>assert.fail('write')}
 const plan=preparation({home:dir,cloud:fake,signal:ctrl.signal,progress:()=>{}})
 await plan.inspect(0,async()=>number);ctrl.abort()
 await assert.rejects(plan.submit(secret(),true),/aborted/)
})

test('快速确认不重复下载未选证书。提交仍需匹配当前证书和已登记的设备',async()=>{
 let lists=0,devices=0,downloads=0
 const data={external:true,certId:'500',alias:'TEST'}
 const store={exists:async()=>true,unlock:async()=>({draft:data,save:async()=>{},close(){}})}
 const cloud={select:()=>({uid:'1',team:'1'}),certificates:async()=>{
   lists++
   return lists===1?[{certType:'1',id:'500',certObjectId:'test'}]:[]
 },device:async()=>{devices++;return '600'}}
 const options={cloud,signal:AbortSignal.timeout(4000),expectedDevice:'600',openStore:async()=>store,
   progress:()=>{},identify:async()=>{downloads++;throw Error('unselected')}}
 const plan=preparation(options)
 const preview=await plan.inspect(0,async()=>number,'',{selectedIdentity:true})
 assert.equal(preview.deviceKnown,true)
 assert.equal(preview.count,1);assert.deepEqual(preview.choices,[])
 await assert.rejects(plan.submit(null,true),/check-cert/)
 assert.equal(lists,2);assert.equal(devices,1);assert.equal(downloads,0)
 const changed=preparation({...options,expectedDevice:'999'})
 await assert.rejects(changed.inspect(0,async()=>number,'',{selectedIdentity:true}),/device-changed/)
})
