import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import {mkdtemp,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compatibility,existingIdentity} from '../lib/link/compat.js'
import {compatibleStore,managedStore,plannedProfile} from '../lib/link/account.js'
import {signerFor} from '../lib/link/delivery.js'
import {openLocalPage} from '../lib/p4/entry.js'

test('只为受支持并与现装匹配的团队调试身份提供兼容选项，忽略发布身份',async()=>{
  const signal=AbortSignal.timeout(4000),target={bundle:'com.example.calc'}
  const key=()=>generateKeyPairSync('ec',{namedCurve:'P-256'}).publicKey
  const same=key(),foreign=key()
  const rows=['1','1','1','1','2'].map((certType,i)=>({certType,id:String(i+1)}))
  const seen=[]
  const read=async(_cloud,row)=>{
    seen.push(row.id)
    const leaf={publicKey:row.id==='3'?foreign:same,validTo:new Date(Date.now()+Number(row.id)*86400000).toISOString()}
    return {source:row.id==='4'?'其他':'HoKit',leaf,fingerprint:'test'}
  }
  const before={appIdHash:signerFor(target.bundle,{publicKey:same})}
  const selected=await compatibility({},rows,target,before,signal,read)
  assert.equal(selected.certId,'2')
  assert.deepEqual(seen,['1','2','3','4'])
  assert.equal(await compatibility({},rows,target,{appIdHash:'mismatch'},signal,read),null)
  await assert.rejects(existingIdentity({selected,consent:false}),/compat-consent/)
  await assert.rejects(existingIdentity({selected,consent:true,signal,cloud:{certificates:async()=>[]}}),/cert-choice/)
})
test('公开调试模板只在当前授权会话使用，不进入用户私钥库',async t=>{
  const home=await mkdtemp(join(tmpdir(),'haplink-vault-'));t.after(()=>rm(home,{recursive:true,force:true}))
  const pair={fingerprint:'a'.repeat(64),sharedDebug:true,certId:'14',privateKey:randomUUID()}
  const db=await compatibleStore(home,'user','team',pair)
  const first=await db.unlock(null,true)
  assert.equal(first.draft.privateKey,pair.privateKey)
  await first.save({...first.draft,profile:'test-profile',csr:'placeholder'})
  first.close()
  assert.equal(first.draft.privateKey,undefined)
  const underlying=await managedStore(join(home,'haplink-debug-'+pair.fingerprint),'user','team')
  const plain=await underlying.unlock(null,false)
  assert.equal(plain.draft.privateKey,undefined);assert.equal(plain.draft.csr,undefined)
  assert.equal(plain.draft.profile,'test-profile')
  plain.close()
  assert.deepEqual(await readdir(home),['haplink-debug-'+pair.fingerprint])
  await assert.rejects(compatibleStore(home,'user','team',{...pair,sharedDebug:false}),/cert-choice/)
})
test('签名前预告应用授权的新增、复用和待核实状态，按证书、ACL 和设备隔离',async t=>{
  const {amclTarget}=await import('../lib/hap/archive.js')
  const home=await mkdtemp(join(tmpdir(),'haplink-review-'));t.after(()=>rm(home,{recursive:true,force:true}))
  const match={fingerprint:'a'.repeat(64),sharedDebug:true,certId:'123',privateKey:randomUUID()}
  const team={uid:'usr',team:'test'}
  const review=(device='d',target=amclTarget)=>plannedProfile(home,team,null,match,device,target)
  assert.equal(await review(),'create')
  assert.deepEqual(await readdir(home),[])
  const store=await compatibleStore(home,team.uid,team.team,match)
  const h=await store.unlock(null,true)
  try{
    Object.assign(h.draft,{deviceId:'d',profile:'fixture',expires:Date.now()/1000+300})
    await h.save(h.draft)
    assert.equal(await review(),'reuse')
    assert.equal(await review('other'),'create')
    assert.equal(await review('d',{...amclTarget,acl:[]}),'create')
    assert.equal(await review('d',{...amclTarget,bundle:'org.example.second'}),'create')
    delete h.draft.profile
    h.draft.source='reference'
    await h.save(h.draft)
    assert.equal(await review(),'retrieve')
    h.draft.profilePending=true
    await h.save(h.draft)
    assert.equal(await review(),'pending')
  }finally{h.close()}
})

test('只允许一次受管的本机页面导航，不接收外部登录或读取请求',async()=>{
  const signal=new AbortController().signal,agent={},toolStep={},seen=[]
  const ctx={tools:{async execute(input){
    assert.equal(input.agent,agent);assert.equal(input.toolStep,toolStep)
    seen.push(input.calls)
    return {results:[{result:{isError:false,value:{ok:true}}}]}
  }}}
  const url='http://127.0.0.1:24460/'
  for(const raw of ['http://127.0.0.1:24460/callback','https://example.com/',url+'?token=x'])assert.equal(await openLocalPage(ctx,raw,signal),false)
  assert.equal(await openLocalPage(ctx,url,signal,{agent,toolStep}),true)
  assert.equal(seen.length,1);assert.equal(seen[0].length,1)
  assert.equal(seen[0][0].name,'browser_navigate')
  assert.equal(JSON.parse(seen[0][0].arguments).url,url)
  assert.equal(await openLocalPage({tools:{execute:async()=>({results:[{result:{isError:true}}]})}},url,signal),false)
})

test('只对尚未就绪的只读设备标识重试，拒绝多条标识及权限拒绝',async()=>{
  const {checkedUdid}=await import('../lib/local.js')
  const signal=AbortSignal.timeout(5000)
  let count=0
  const id='A'.repeat(64)
  assert.equal(await checkedUdid(async k=>{assert.equal(k,'udid');return ++count===1?'':id},signal),id)
  assert.equal(count,2)
  let calls=0
  await assert.rejects(checkedUdid(async()=>{calls++;return id+'\n'+id},signal),/device/)
  await assert.rejects(checkedUdid(async()=>{calls++;return 'permission denied'},signal),/AUTH_FAILED/)
  assert.equal(calls,2)
})

test('续装只枚举当前包名的规范输出，拒绝任意路径和无签名输入',async t=>{
  const {copies,resumeCopy,verifyCopy}=await import('../lib/link/resume.js')
  const {mkdir,writeFile}=await import('node:fs/promises')
  const dir=await mkdtemp(join(tmpdir(),'haplink-copy-'));t.after(()=>rm(dir,{force:true,recursive:true}))
  const root=join(dir,'HAP-Lab');await mkdir(root)
  const target={bundle:'com.example.demo',name:'original.hap'}
  for(const name of ['com.example.demo-12345678-signed.hap','com.example.alter-12345678-signed.hap',
     'com.example.demo-12-signed.hap','original.hap'])await writeFile(join(root,name),'hello')
  assert.deepEqual(await copies(dir,target),['com.example.demo-12345678-signed.hap'])
  await assert.rejects(resumeCopy(dir,target,'../private.hap',AbortSignal.timeout(1000)),/hap-path/)
  await assert.rejects(verifyCopy(Buffer.alloc(100),target),/resume-format/)
})

test('本机调试映射为正整数会话和独立通道，保留认证、回执和拒绝状态原文',async()=>{
  const {localChannels}=await import('../lib/link/transport.js')
  const {COMMAND,AUTH_TYPE,encodeHandshake,decodeHandshake,encodeHdcPacket,decodeHdcPacket}=await import('@webhdc/core')
  const ids=localChannels()
  const frame=encodeHandshake({sessionId:0xffffffff,authType:AUTH_TYPE.NONE,buffer:Buffer.from('test')})
  const hello=decodeHdcPacket(ids.send({channelId:0,command:COMMAND.KERNEL_HANDSHAKE,data:frame}))
  assert.equal(hello.channelId,1)
  const request=decodeHandshake(hello.data)
  assert.ok(request.sessionId>0&&request.sessionId<=0x7fffffff)
  assert.equal(request.authType,AUTH_TYPE.NONE)
  assert.equal(Buffer.from(request.buffer).toString(),'test')
  for(const status of [AUTH_TYPE.OK,AUTH_TYPE.FAIL,AUTH_TYPE.SIGNATURE]){
    const data=encodeHandshake({sessionId:request.sessionId,authType:status,buffer:Buffer.from('unchanged')})
    const packet=decodeHdcPacket(ids.receive(encodeHdcPacket(1,COMMAND.KERNEL_HANDSHAKE,data)))
    assert.equal(packet.channelId,0);assert.deepEqual(packet.data,data)
  }
  for(const [wire,number] of [[2,0xfffffffe],[3,59],[4,0x80000000]]){
    const msg=decodeHdcPacket(ids.send({channelId:number,command:COMMAND.UNITY_EXECUTE,data:Buffer.from('bm get -u')}))
    assert.equal(msg.channelId,wire)
    const back=decodeHdcPacket(ids.receive(encodeHdcPacket(wire,COMMAND.KERNEL_ECHO_RAW,Buffer.from('test'))))
    assert.equal(back.channelId,number)
    assert.equal(Buffer.from(back.data).toString(),'test')
  }
  assert.throws(()=>ids.receive(encodeHdcPacket(66,COMMAND.KERNEL_ECHO_RAW)),/frame/)
})

test('回环模拟器验证完整读通道，缺显式 SUCCESS 就没有设备命令',async t=>{
  const {withPackage,packets}=await import('../lib/local.js')
  const {createServer}=await import('node:net')
  const {COMMAND,AUTH_TYPE,encodeHandshake,decodeHandshake,encodeHdcPacket,decodeHdcPacket}=await import('@webhdc/core')
  for(const permit of [false,true]){
    let connections=0
    const seen=[]
    const server=createServer(async socket=>{
      connections++
      try{
        for await(const frame of packets(socket)){
          const p=decodeHdcPacket(frame)
          if(p.command===COMMAND.KERNEL_HANDSHAKE){
            const hello=decodeHandshake(p.data)
            assert.equal(p.channelId,1)
            const detail=permit?Buffer.from('daemonauthstatus'+'7'.padEnd(16,' ')+'SUCCESS'):Buffer.alloc(0)
            socket.write(encodeHdcPacket(1,COMMAND.KERNEL_HANDSHAKE,encodeHandshake({
              authType:AUTH_TYPE.OK,sessionId:hello.sessionId,buffer:detail})))
          }else if(p.command===COMMAND.UNITY_EXECUTE){
            seen.push(Buffer.from(p.data).toString())
            socket.write(encodeHdcPacket(p.channelId,COMMAND.KERNEL_ECHO_RAW,Buffer.from('26')))
            socket.write(encodeHdcPacket(p.channelId,COMMAND.KERNEL_CHANNEL_CLOSE,Uint8Array.of(0)))
          }
        }
      }catch(e){if(e.code!=='ECONNRESET')throw e}
    })
    await new Promise(r=>server.listen(0,'127.0.0.1',r))
    t.after(()=>server.close())
    const signal=AbortSignal.timeout(6000)
    const op=withPackage(server.address().port,signal,async()=>{},'com.example.hap',null,
      async call=>{assert.equal(await call('sdk'),'26');assert.equal(await call('sdk'),'26')})
    if(permit){
      await op
      const stages=[]
      await withPackage(server.address().port,signal,async k=>stages.push(k),'com.example.hap','com.example.hap-12345678-signed.hap',
        async call=>assert.equal(await call('sdk'),'26'))
      assert.deepEqual(stages,['connection-reused']);assert.equal(connections,1)
      assert.deepEqual(seen,Array(3).fill('param get const.ohos.apiversion'))
    }
    else {await assert.rejects(op,/HDC_AUTH_FAILED/);assert.deepEqual(seen,[])}
  }
})
