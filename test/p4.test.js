import test from 'node:test'
import { createRequire } from 'node:module'
const { request }=createRequire(import.meta.url)('node:http')

// 模拟手机浏览器发出的表单请求，测试端也兼容禁用 WASM 的 Node 环境。
function browser(url,opts={}){
  return new Promise((resolve,reject)=>{
    const body=opts.body?.toString()
    const headers=body?{'content-length':Buffer.byteLength(body),
      'content-type':'application/x-www-form-urlencoded',...opts.headers}:opts.headers
    const req=request(url,{method:opts.method||'GET',headers},res=>{
      let data=''
      res.on('data',chunk=>data+=chunk)
      res.on('end',()=>resolve({status:res.statusCode,body:data,headers:res.headers,json:()=>JSON.parse(data)}))
    })
    req.on('error',reject);req.end(body)
  })
}
import assert from 'node:assert/strict'
import { randomUUID, webcrypto, X509Certificate } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Script } from 'node:vm'
import * as pki from 'pkijs'
import * as asn from 'asn1js'
import { parseDevice } from '../lib/local.js'
import { createCloud, parseCallback, materialUrl, portal } from '../lib/p4/cloud.js'
import { app, jit, makeDraft, checkCert, checkProfile } from '../lib/p4/pki.js'
import { vault } from '../lib/p4/vault.js'
import { preparation } from '../lib/p4/prepare.js'
import { startService, safeError } from '../lib/p4/service.js'
import { page } from '../lib/p4/page.js'

// 先核实切回前台的过渡状态，再等待业务终态，避免把中间态当作失败。
async function afterForeground(post) {
  const start=Date.now()
  let st=await (await post('status')).json()
  assert.equal(st.state,'foreground')
  do {
    await new Promise(r=>setTimeout(r,150))
    st=await (await post('status')).json()
    if(!['device','foreground'].includes(st.state))return st
  }while(Date.now()-start<9000)
  throw Error('foreground phase did not settle')
}
const testDevice='A'.repeat(64)
async function home(t){
  const d=await mkdtemp(join(tmpdir(),'lab-p4-'))
  t.after(()=>rm(d,{recursive:true,force:true}))
  return d
}

test('P4 拒绝多设备标识、重复字段、过期和错误来源，不回显错误正文',()=>{
  assert.equal(parseDevice('ok\n'+testDevice.toLowerCase()+'\n'),testDevice)
  assert.throws(()=>parseDevice(testDevice+'\n'+testDevice))
  const state={code:randomUUID(),deadline:Date.now()+1000}
  const form='code='+state.code+'&tempToken=test'
  assert.equal(parseCallback(form,state,portal).site,'CN')
  assert.throws(()=>parseCallback(form,state,'https://example.org'))
  assert.throws(()=>parseCallback(form+'&code=bad',state,portal))
  assert.throws(()=>parseCallback(form,{...state,deadline:0},portal))
  assert.throws(()=>parseCallback(form,{...state,code:'no'},portal))
  assert.equal(safeError(Error('sensitive debug text')),'unexpected')
  for(const url of ['http://a.huawei.com/x','https://a.huawei.com.example.com','https://127.0.0.1',
    'https://a.huawei.com:444','https://user@a.huawei.com'])assert.throws(()=>materialUrl(url))
  assert.equal(materialUrl('https://a.myhuaweicloud.com/object').hostname,'a.myhuaweicloud.com')
})

test('真实加密落盘和口令解锁，禁止覆盖、不在文件中出现明文',async t=>{
  const dir=await home(t)
  const user=await vault(dir,'test','team')
  const pass=randomUUID()
  const a=await user.unlock(pass,true)
  const d=await makeDraft('test','team')
  await a.save(d)
  a.close()
  const sub=join(dir,'amcl-lab-p4')
  const file=await readFile(join(sub,(await readdir(sub))[0]),'utf8')
  for(const value of [d.privateKey,d.csr,d.alias,pass])assert.ok(!file.includes(value))
  await assert.rejects(user.unlock(randomUUID(),false),/unlock/)
  await assert.rejects(user.unlock(pass,true),/vault-changed/)
  const b=await user.unlock(pass,false)
  assert.ok(b.draft.privateKey===d.privateKey)
  b.close()
})

// 使用每轮全新、仅驻内存的离线测试证书，不生成可用于安装的材料。
async function synthetic(draft){
  const sk=await webcrypto.subtle.importKey('pkcs8',Buffer.from(draft.privateKey,'base64'),{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  const request=pki.CertificationRequest.fromBER(Buffer.from(draft.csr.split('\n').slice(1,-2).join(''),'base64'))
  assert.ok(await request.verify())
  const cert=new pki.Certificate()
  cert.version=2
  cert.serialNumber=new asn.Integer({value:7})
  cert.subject=request.subject;cert.issuer=request.subject
  cert.notBefore.value=new Date(Date.now()-60000)
  cert.notAfter.value=new Date(Date.now()+3600000)
  cert.subjectPublicKeyInfo=request.subjectPublicKeyInfo
  await cert.sign(sk,'SHA-256')
  const der=Buffer.from(cert.toSchema().toBER(false))
  const pem=new X509Certificate(der).toString()
  async function sign({bundle=app,device=testDevice,acl=jit,expires=Math.floor(Date.now()/1000)+2400}={}){
    const bytes=Buffer.from(JSON.stringify({type:'debug',
      'bundle-info':{'development-certificate':pem,'bundle-name':bundle},
      'debug-info':{'device-ids':[device]},acls:{'allowed-acls':acl?[acl]:[]},
      validity:{'not-before':Math.floor(Date.now()/1000)-10,'not-after':expires}}))
    const cms=new pki.SignedData({version:1,certificates:[cert],
      encapContentInfo:new pki.EncapsulatedContentInfo({eContentType:'1.2.840.113549.1.7.1',
        eContent:new asn.OctetString({valueHex:Uint8Array.from(bytes).buffer})}),
      signerInfos:[new pki.SignerInfo({version:1,sid:new pki.IssuerAndSerialNumber({issuer:cert.issuer,serialNumber:cert.serialNumber})})]})
    await cms.sign(sk,0,'SHA-256')
    return Buffer.from(new pki.ContentInfo({contentType:'1.2.840.113549.1.7.2',content:cms.toSchema()}).toSchema().toBER(false))
  }
  return {der,sign}
}

test('真实 CMS 验证绑定证书、包名、设备、ACL 和期限，篡改立即失败',async()=>{
  const d=await makeDraft('x','y'), s=await synthetic(d)
  const leaf=checkCert(s.der,d)
  const other=await makeDraft('x','y')
  assert.throws(()=>checkCert(s.der,other),/key-mismatch/)
  const signed=await s.sign()
  assert.ok((await checkProfile(signed,leaf,testDevice)).expires>0)
  for(const [key,val,reason] of [['device','B'.repeat(64),'device'],['bundle','wrong','package'],['acl','wrong','acl'],['expires',100,'time']]){
    await assert.rejects(checkProfile(await s.sign({[key]:val}),leaf,testDevice),new RegExp('profile-'+reason))
  }
  signed[signed.indexOf(Buffer.from(app))]^=1
  await assert.rejects(checkProfile(signed,leaf,testDevice))
})

test('经过本人确认才新增。重启后复用三份材料，不重复写入',async t=>{
  const dir=await home(t),pass=randomUUID()
  let cert=null,device='',data,profile,adds=0
  const cloud={select:()=>({uid:'test',team:'individual'}),certificates:async()=>cert?[cert]:[],
    device:async()=>device,register:async()=>{device='one';adds++},
    createCert:async d=>{data=await synthetic(d);cert={certName:d.alias,id:'2',certObjectId:'cer'};adds++},
    material:async id=>id==='cer'?data.der:profile,
    createProfile:async()=>{profile=await data.sign();adds++;return 'profile'}}
  for(const i of [0,1]){
    const plan=preparation({home:dir,cloud,signal:AbortSignal.timeout(8000),progress:()=>{}})
    const preview=await plan.inspect(0,async()=>testDevice)
    assert.equal(preview.existing,!!i)
    await assert.rejects(plan.submit(pass,false))
    assert.equal(adds,i?3:0)
    const r=await plan.submit(pass,true,false,-1,null,!i)
    assert.equal(r.profile,i?'reused':'created')
    assert.equal(adds,3)
    await assert.rejects(plan.submit(pass,true))
  }
})

test('授权刷新绑定原身份，网络失败不误判密钥或自动重发',async()=>{
  const sig=AbortSignal.timeout(8000)
  let attempts=0,refresh=0,adds=0
  const send=async(url,opt)=>{
    let value
    if(url.includes('temptoken'))value={jwtToken:randomUUID()}
    else if(url.includes('jwToken'))value={userInfo:{userId:123,accessToken:'access'+(++refresh)}}
    else if(url.includes('user-team'))value={teams:[{id:123}]}
    else if(url.endsWith('cert/list')){
      assert.deepEqual(opt.body,{})
      if(++attempts===1)throw Error('expired')
      value={certList:[]}
    } else {adds++;throw Error('network')}
    return Buffer.from(JSON.stringify(value))
  }
  const client=createCloud(sig,send)
  await client.login({temporary:randomUUID(),site:'CN'})
  client.select(0)
  assert.deepEqual(await client.certificates(),[])
  assert.equal(refresh,2)
  await assert.rejects(client.createCert({}),/network/)
  assert.equal(adds,1)
  client.close()
  await assert.rejects(client.certificates(),/cancelled/)
})

test('本机浏览器模拟全流程，抗跨站、回调重放、重复提交和状态越权',async t=>{
  const seen=[]
  const ctrl=new AbortController()
  t.after(()=>ctrl.abort())
  const svc=await startService({home:await home(t),port:12345,signal:ctrl.signal,notify:e=>seen.push(e),
    makeCloud:()=>({login:async()=>[{index:0,personal:true,label:'test-label'}],close(){}}),
    makePlan:()=>({inspect:async()=>({existing:false}),submit:async()=>({cert:'created',device:'reused',profile:'created',jit:true}),clear(){}})})
  const url='http://127.0.0.1:'+svc.webPort
  const tab='a'.repeat(64)
  const post=(path,body={},key=tab,origin=url)=>browser(url+'/'+path,{method:'POST',body:JSON.stringify(body),
    headers:{'content-type':'application/json','x-amcl-page':key,origin}})
  const p=await browser(url)
  assert.equal(p.status,200)
  new Script(page('test').split('<script nonce="test">')[1].split('</script>')[0])
  assert.equal((await post('login',{},tab,'https://other.example')).status,403)
  const login=new URL((await (await post('login')).json()).login)
  assert.equal(login.origin,portal)
  assert.equal((await post('status',{},'b'.repeat(64))).status,403)
  const callback=()=>browser(url+'/callback',{method:'POST',redirect:'manual',headers:{origin:portal},
    body:new URLSearchParams({code:login.searchParams.get('code'),tempToken:'one-time-mock'})})
  const landing=await callback()
  assert.equal(landing.status,200)
  assert.equal(landing.headers.location,undefined)
  assert.match(landing.headers['content-type'],/^text\/html/)
  assert.ok(!landing.body.includes('one-time-mock'))
  assert.match(landing.body,/dsh:\/\/open/)
  assert.equal((await callback()).status,403)
  await post('inspect',{index:0})
  const st=await afterForeground(post)
  assert.equal(st.state,'review')
  assert.equal((await post('submit',{confirm:true})).status,409)
  await post('submit',{password:randomUUID(),confirm:true,revision:st.rev})
  assert.equal((await (await post('status')).json()).state,'complete')
  assert.ok(!JSON.stringify(seen).includes('test-label'))
  assert.ok(!JSON.stringify(seen).includes('one-time-mock'))
  await post('close')
})

test('设备授权超时后保留原团队，支持再次检查，登录回调不得重放',async t=>{
  const ctrl=new AbortController()
  t.after(()=>ctrl.abort())
  const svc=await startService({home:await home(t),port:12345,signal:ctrl.signal,notify:()=>{},
    makeCloud:()=>({login:async()=>[{index:1,personal:true,label:'mine'}],close(){}}),
    makePlan:()=>({inspect:async()=>{throw Error('HDC_TIMEOUT')},clear(){}})})
  const url='http://127.0.0.1:'+svc.webPort
  const post=(name,body={})=>browser(url+'/'+name,{method:'POST',body:JSON.stringify(body),
    headers:{origin:url,'content-type':'application/json','x-amcl-page':'c'.repeat(64)}})
  const probe=await browser(url+'/reach',{method:'POST',body:'probe=1',headers:{origin:url,host:'localhost:'+svc.webPort}})
  assert.equal(probe.status,200)
  const login=new URL((await (await post('login')).json()).login)
  const result=await browser(url+'/callback',{method:'POST',headers:{origin:portal,host:'localhost:'+svc.webPort},
    body:new URLSearchParams({code:login.searchParams.get('code'),tempToken:'temporary-test'})})
  assert.equal(result.status,200)
  assert.equal(result.headers.location,undefined)
  assert.ok(!result.body.includes('temporary-test'))
  await post('inspect',{index:1})
  const st=await afterForeground(post)
  assert.equal(st.state,'teams')
  assert.equal(st.teams[0].index,1)
  assert.equal(st.error,'HDC_TIMEOUT')
  assert.equal((await post('inspect',{index:0})).status,400)
  assert.equal((await post('inspect',{index:1})).status,200)
  await post('close')
})

test('证书额度拒绝后仅显式恢复，沿用原密钥和请求，未知结果则继续阻止重复申请',async t=>{
  const dir=await home(t),password=randomUUID()
  let alias,csr,attempts=0
  const cloud={select:()=>({uid:'test',team:'personal'}),device:async()=>'known',certificates:async()=>[],
    createCert:async d=>{
      if(!attempts){alias=d.alias;csr=d.csr}
      assert.equal(alias,d.alias);assert.ok(csr===d.csr)
      attempts++
      throw Error(attempts===1?'cloud-205389872':'network')
    }}
  for(const [explicit,reason,count] of [[false,/205389872/,1],[false,/205389872/,1],[true,/network/,2],[true,/check-cert/,2]]){
    const plan=preparation({home:dir,cloud,signal:AbortSignal.timeout(4000),progress:()=>{}})
    await plan.inspect(0,async()=>testDevice)
    await assert.rejects(plan.submit(password,true,explicit,-1,null,true),reason)
    assert.equal(attempts,count)
  }
})
test('旧版已有草稿需经限额确认才能续交，若云端已签发则绝不重复创建',async t=>{
  const dir=await home(t),password=randomUUID()
  const seed=await makeDraft('user','team')
  const file=await vault(dir,'user','team')
  const unlocked=await file.unlock(password,true)
  await unlocked.save({...seed,certPending:true});unlocked.close()
  let list=[],count=0
  const cloud={select:()=>({uid:'user',team:'team'}),device:async()=>'known',certificates:async()=>list,
    createCert:async()=>{count++;throw Error('cloud-205389872')},material:async()=>{throw Error('certificate-found')}}
  for(const [explicit,reason] of [[false,/check-cert/],[true,/certificate-found/],[true,/205389872/]]){
    list=String(reason).includes('certificate-found')?[{id:'1',certName:seed.alias,certObjectId:'cer'}]:[]
    const m=preparation({home:dir,cloud,signal:AbortSignal.timeout(5000),progress:()=>{}})
    await m.inspect(0,async()=>testDevice)
    await assert.rejects(m.submit(password,true,explicit,-1,null,true),reason)
  }
  assert.equal(count,1)
})

test('名额核对只能查列表和公钥，不显示材料、对象标识或私钥，不查询发布材料',async()=>{
  const {inspectTeam}=await import('../lib/p4/inspect.js')
  const d=await makeDraft('test','only'),leaf=await synthetic(d)
  const read=[]
  const result=await inspectTeam({
    certificates:async()=>['1','1','2'].map((certType,i)=>({certName:'test'+i,certType,certObjectId:'object'+i})),
    material:async id=>{read.push(id);return leaf.der}
  },AbortSignal.timeout(2000))
  assert.equal(result[0].verified,true)
  assert.equal(result[1].duplicateOf,1)
  assert.equal(result[2].type,'发布')
  assert.deepEqual(read,['object0','object1'])
  for(const forbidden of ['object1',d.privateKey,leaf.der.toString('base64')])assert.ok(!JSON.stringify(result).includes(forbidden))
})

test('已有调试证书只申请 Profile，不混入本机新私钥，重开复用并复验',async t=>{
  const dir=await home(t),pass=randomUUID()
  const v=await vault(dir,'test','team')
  const handle=await v.unlock(pass,true)
  const mine=await makeDraft('test','team')
  await handle.save({...mine,certPending:true});handle.close()
  const prior=await makeDraft('test','team')
  const {der,sign}=await synthetic(prior)
  const leaf=checkCert(der,prior)
  let requested=0,stale=false
  const cloud={select:()=>({uid:'test',team:'team'}),device:async()=>'registered',
    certificates:async()=>[{id:'existing',certType:'1',certObjectId:'obj'}],
    createProfile:async(c,d)=>{assert.equal(c,'existing');assert.equal(d,'registered');requested++;return 'known'},
    material:async()=>sign(),createCert:async()=>assert.fail(),register:async()=>assert.fail()}
  const identify=async()=>({leaf,source:'fixture',date:'test',fingerprint:stale?'wrong':'pinned',bytes:der})
  for(const attempt of [0,1,2]){
    const p=preparation({cloud,home:dir,identify,signal:AbortSignal.timeout(5000),progress:()=>{}})
    const preview=await p.inspect(0,async()=>testDevice,attempt===0?'registered':'')
    assert.equal(preview.choices.length,1)
    if(attempt===0)await assert.rejects(p.submit(pass,true,false,-1),/cert-choice/)
    if(attempt===2){
      stale=true
      await assert.rejects(p.submit(pass,true,false,0),/cert-choice/)
    }else{
      await assert.rejects(p.submit(pass,true,true,0),/cert-choice/)
      const result=await p.submit(pass,true,false,0)
      assert.ok(result.profileOnly);assert.ok(result.jit)
      assert.equal(result.profile,attempt===0?'created':'reused')
    }
    assert.equal(requested,1)
  }
  const final=await v.unlock(pass,false)
  assert.equal(final.draft.certPending,true)
  assert.ok(final.draft.privateKey===mine.privateKey)
  assert.equal(final.draft.profile,undefined)
  assert.equal(final.draft.profileOnly.kind,'profile-only')
  assert.equal(final.draft.profileOnly.privateKey,undefined)
  final.close()
})

test('已登记设备模式仅接受成员列表精确选项。页面和事件不泄漏 UDID、设备 ID 或证书正文',async t=>{
  const ctrl=new AbortController()
  t.after(()=>ctrl.abort())
  const rows=[]
  let queries=0
  const svc=await startService({home:await home(t),port:32100,signal:ctrl.signal,notify:e=>rows.push(e),
    makeCloud:()=>({login:async()=>[{index:0,personal:true,label:'test'}],close(){},select(){return {uid:'test',team:'team'}},
      registered:async()=>[{id:'sensitive-device-id',label:'phone',udid:testDevice}]}),
    makePlan:()=>({inspect:async(i,read,device)=>{
      assert.equal(await read(),testDevice);assert.equal(device,'sensitive-device-id');queries++
      return {existing:true,only:true,deviceKnown:true,count:1,choices:[]}
    },clear(){}})})
  const url='http://127.0.0.1:'+svc.webPort
  const post=(name,body={})=>browser(url+'/'+name,{method:'POST',body:JSON.stringify(body),
    headers:{origin:url,'content-type':'application/json','x-amcl-page':'e'.repeat(64)}})
  const login=new URL((await post('login')).json().login)
  await browser(url+'/callback',{method:'POST',headers:{origin:portal,host:'localhost:'+svc.webPort},
    body:new URLSearchParams({code:login.searchParams.get('code'),tempToken:'temporary-test'})})
  await post('registered',{index:0})
  const v=(await post('status')).json()
  assert.equal(v.state,'registered')
  assert.match(v.devices[0].tag,/^[a-f0-9]{16}$/)
  for(const sample of [testDevice,'sensitive-device-id'])assert.ok(!JSON.stringify([v,rows]).includes(sample))
  assert.equal((await post('choose',{index:1,revision:v.rev})).status,400)
  assert.equal((await post('choose',{index:0,revision:v.rev-1})).status,400)
  assert.equal(queries,0)
  await post('choose',{index:0,revision:v.rev})
  assert.equal((await post('status')).json().only,true)
  assert.equal(queries,1)
  await post('close')
})

test('一个团队用同一把私钥为三种目标准备材料，切换后复验复用，首次创建必须额外同意',async t=>{
  const {targetFor,amclTarget}=await import('../lib/hap/archive.js')
  const dir=await home(t),pass=randomUUID()
  const ordinary=targetFor('com.example.normal',['ohos.permission.INTERNET'])
  const next=targetFor('com.example.another')
  const map=new Map()
  let issued,device='',cer,certCount=0,regCount=0,profileCount=0
  const cloud={select:()=>({uid:'u',team:'t'}),certificates:async()=>cer?[cer]:[],
    device:async()=>device,register:async()=>{device='123';regCount++},
    createCert:async draft=>{certCount++;issued=await synthetic(draft);cer={id:'7',certName:draft.alias,certObjectId:'cer'}},
    material:async id=>id==='cer'?issued.der:map.get(id),
    createProfile:async (c,d,target)=>{
      assert.equal(c,'7');assert.equal(d,'123')
      const id='profile'+(++profileCount)
      map.set(id,await issued.sign({bundle:target.bundle,acl:target.acl[0]||null}))
      return id
    }}
  let key
  for(const [i,target] of [ordinary,ordinary,amclTarget,next,ordinary,amclTarget,next].entries()){
    const plan=preparation({home:dir,cloud,signal:AbortSignal.timeout(8000),target,progress:()=>{}})
    await plan.inspect(0,async()=>testDevice)
    if(!i){
      await assert.rejects(plan.submit(pass,true),/cert-confirm/)
      assert.equal(certCount,0);continue
    }
    const result=await plan.submit(pass,true,false,-1,async identity=>{
      key??=identity.pkcs8
      assert.ok(key===identity.pkcs8)
      const bytes=Buffer.from(identity.profile,'base64')
      const leaf=new X509Certificate(issued.der)
      await checkProfile(bytes,leaf,testDevice,target)
      await assert.rejects(checkProfile(bytes,leaf,testDevice,target===ordinary?amclTarget:ordinary),/profile-package/)
      return [{output:'result.hap'}]
    },i===1)
    assert.ok(!JSON.stringify(result).includes(key))
    assert.equal(result.rows[0].output,'result.hap')
    assert.equal(result.jit,target===amclTarget)
    assert.equal(result.profile,i<=3?'created':'reused')
  }
  assert.deepEqual([certCount,regCount,profileCount],[1,1,3])
})

test('华为 POST 回调直接交付页面，localhost 新标签页可接续且不能重放或跨站夺取',async t=>{
  const ctrl=new AbortController(),events=[]
  t.after(()=>ctrl.abort())
  let logins=0
  const svc=await startService({home:await home(t),port:0,signal:ctrl.signal,notify:e=>events.push(e),
    makeCloud:()=>({login:async()=>{logins++;return [{index:0,label:'private-team',personal:true}]},close(){}})})
  const origin='http://127.0.0.1:'+svc.webPort, alias='localhost:'+svc.webPort
  const tab='a'.repeat(64),next='b'.repeat(64)
  const call=(path,key,body={},host=alias,from='http://'+host)=>browser(origin+'/'+path,{method:'POST',
    headers:{host,origin:from,'content-type':'application/json','x-amcl-page':key},body:JSON.stringify(body)})
  const login=new URL((await call('login',tab,{},new URL(origin).host)).json().login)
  const page=await browser(origin+'/callback',{method:'POST',headers:{origin:portal,host:alias},
    body:new URLSearchParams({code:login.searchParams.get('code'),tempToken:'for-this-test-only'})})
  assert.equal(page.status,200)
  assert.equal(page.headers['cache-control'],'no-store')
  assert.equal(page.headers.location,undefined)
  for(const s of ['for-this-test-only','private-team',tab,login.searchParams.get('code')])assert.ok(!page.body.includes(s))
  const ticket=/let resumeTicket='([a-f0-9]{64})'/.exec(page.body)[1]
  assert.equal((await call('status',next)).status,403)
  assert.equal((await call('resume',next,{ticket},alias,'https://example.org')).status,403)
  assert.equal((await call('resume',next,{ticket},new URL(origin).host)).status,403)
  assert.equal((await call('resume',next,{ticket:'c'.repeat(64)})).status,403)
  assert.equal((await call('resume',next,{ticket})).json().state,'teams')
  assert.equal((await call('resume',next,{ticket})).status,403)
  assert.equal((await call('status',tab,{},new URL(origin).host)).status,403)
  assert.equal((await call('status',next)).json().state,'teams')
  assert.equal(logins,1)
  assert.ok(events.some(e=>e.state==='callback-resumed'))
  assert.ok(!JSON.stringify(events).includes(ticket))
  await call('close',next)
})
