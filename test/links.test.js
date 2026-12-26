import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,writeFile,mkdir,rm,readdir,readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { source,resolveRelease,fetchPinned,compare,history,updates,saveInstall,requireReview } from '../lib/link/source.js'
import { sha,makeDraft } from '../lib/p4/pki.js'
import { deliver,installed,checkUpgrade,reconcile } from '../lib/link/delivery.js'
import { managedStore,activeStore,mobileKey } from '../lib/link/account.js'
import { withPackage } from '../lib/local.js'
const signal=()=>AbortSignal.timeout(10000)
const repo='https://github.com/example/project'
const item={name:'entry-unsigned.hap',state:'uploaded',digest:'sha256:'+sha('hello'),size:5,
  browser_download_url:repo+'/releases/download/1.0/entry-unsigned.hap'}
const release={tag_name:'1.0',assets:[item]}
const target={bundle:'org.example.plain',code:10,version:'1.0',api:20,sha256:sha('hello'),permissions:['basic'],acl:[],source:{repo,tag:'1.0'}}
async function temp(t){
  const base=await mkdtemp(join(tmpdir(),'haplink-'))
  t.after(()=>rm(base,{recursive:true,force:true}))
  return base
}
test('仓库和稳定版、具体标签、附件链接均绑定原始发布者与 SHA-256',async()=>{
  for(const s of [repo,repo+'/releases/latest',repo+'/releases/tag/1.0',item.browser_download_url,'example/project']){
    const [a]=await resolveRelease(s,signal(),async url=>{
      assert.match(url,/^https:\/\/api\.github\.com\/repos\/example\/project\/releases\/(latest|tags\/1\.0)$/)
      return release
    })
    assert.equal(a.url,item.browser_download_url);assert.equal(a.sha256,sha('hello'))
  }
  assert.equal(source('AMCL').project,'LZZLHY/amcl')
  for(const value of ['http://github.com/u/r','https://github.com.evil.example/u/r','https://127.0.0.1/a/b',
    'https://github.com/bad/../u/r',repo+'?key=x',repo+'/releases/tag/..%2fX',repo+'/blob/main/a.hap']){
    assert.throws(()=>source(value),/link-source/)
  }
  for(const invalid of [{draft:true},{prerelease:true},{assets:[{...item,digest:null}]},{assets:[item,item]},
    {assets:[{...item,browser_download_url:'https://other.example/a.hap'}]},
    {assets:[{...item,browser_download_url:item.browser_download_url.replace('example','another')}]}]){
    await assert.rejects(resolveRelease(repo,signal(),async()=>({...release,...invalid})),/link-release/)
  }
})
test('坏摘要与截断下载不留下半包，不覆盖同名文件',async t=>{
  const root=await temp(t),path=join(root,'x')
  const [asset]=await resolveRelease(repo,signal(),async()=>release)
  const save=body=>fetchPinned(asset,path,signal(),async()=>[Buffer.from(body)])
  for(const s of ['wrong','cut','too long'])await assert.rejects(save(s),/link-(digest|size)/)
  assert.deepEqual(await readdir(root),[])
  await save('hello')
  await assert.rejects(save('hello'),/link-exists/)
  assert.equal(await readFile(path,'utf8'),'hello')
})
test('撤回简化确认只改本机偏好，记录更新或来源不符时拒绝写入',async t=>{
  const home=await temp(t)
  await saveInstall(home,target,{appIdHash:'tested',allowUpdates:true,approvedProfile:sha('profile')})
  const [before]=await updates(home,signal(),async()=>release)
  assert.equal(before.allowUpdates,true)
  await assert.rejects(requireReview(home,{...before,version:'old'}),/install-changed/)
  await assert.rejects(requireReview(home,{...before,repo:repo+'-other'}),/install-changed/)
  await requireReview(home,before)
  const [after]=await history(home)
  assert.equal(after.allowUpdates,false)
  assert.equal(after.approvedProfile,undefined)
  assert.equal(after.bundle,target.bundle);assert.equal(after.appIdHash,'tested')
  await assert.rejects(requireReview(home,before),/install-changed/)
})
test('只允许原包、同源、同签且更高版本进入更新，披露新增权限',()=>{
  const prior={...target,repo,code:9,permissions:[],appIdHash:'expected'}
  assert.deepEqual(compare(prior,target).added,['basic'])
  assert.throws(()=>compare(prior,{...target,code:9}),/old/)
  assert.throws(()=>compare(prior,{...target,bundle:'com.another.app'}),/package/)
  assert.throws(()=>compare(prior,{...target,source:{repo:repo+'2'}}),/package/)
  assert.throws(()=>checkUpgrade({code:11,appIdHash:'expected'},target,'expected'),/downgrade/)
  assert.throws(()=>checkUpgrade(prior,target,'wrong'),/signer/)
  assert.throws(()=>installed('timed out',target.bundle),/inspect/)
})
async function simulation(t,{existing=false,refuse=false,ambiguous=false,alter=false,profileMismatch=false,lostAck=false}={}){
  const base=await temp(t),home=base
  const output=target.bundle+'-a12345bc-signed.hap'
  await mkdir(join(base,'HAP-Lab'));await writeFile(join(base,'HAP-Lab',output),'signed')
  const commands=[]
  let done=false
  const record=(code=10,updateTime=100)=>target.bundle+':\r\n'+JSON.stringify({name:target.bundle,appId:target.bundle+'_pub',
    versionCode:code,versionName:code===10?'1.0':'0.9',installTime:50,updateTime})
  const grant={input:target.sha256,row:{output,sha256:sha('signed')},appIdHash:sha(target.bundle+'_pub')}
  const opts={home,base,target,signal:signal(),confirm:true,grant,replace:existing,port:5001,report(){},
    verify:async()=>{if(profileMismatch)throw Error('profile-device')},
    wait:async()=>{},connect:async(_p,_s,_r,_b,_f,act)=>act(async name=>{
      commands.push(name)
      if(name==='udid')return 'A'.repeat(64)
      if(name==='sdk')return '26'
      if(name==='inspect')return done&&!ambiguous?record():existing?record(9,80):'error: failed to get information and the parameters may be wrong.'
      if(name==='copy')return ''
      if(name==='digest')return alter?'wrong':sha('signed')
      if(name==='cleanup')return 'HAPLINK_CLEAN'
      if(name==='first'||name==='update'){done=true;if(lostAck)throw Error('HDC_TIMEOUT');return refuse?'error: code:9568320':'install bundle successfully.'}
      assert.fail('unknown command')
    })}
  return {opts,commands,home}
}
test('系统安装回执丢失后只读核对 BMS，不能二次提交',async t=>{
  for(const existing of [false,true]){
    const {opts,commands}=await simulation(t,{existing,lostAck:true})
    let pending
    const result=await deliver({...opts,onDispatch:value=>{pending=value}})
    assert.equal(result.mode,existing?'update':'first')
    assert.equal(pending.cleanup,true)
    assert.deepEqual(commands.slice(-3),[result.mode,'inspect','cleanup'])
    assert.equal(commands.filter(x=>['first','update'].includes(x)).length,1)
  }
})
test('断线恢复只能查询原包、同签和确有变化的安装结果',async t=>{
  const {opts,commands,home}=await simulation(t,{existing:true,ambiguous:true,lostAck:true})
  let pending,queries=0
  await assert.rejects(deliver({...opts,onDispatch:v=>{pending=v}}),/uncertain/)
  assert.deepEqual(await history(home),[])
  const check=(change={},p=pending)=>reconcile({...opts,pending:p,connect:async(_p,_s,_r,bundle,file,fn)=>{
    assert.equal(file,null);assert.equal(bundle,target.bundle)
    return fn(async name=>{
      queries++
      assert.equal(name,'inspect')
      return bundle+':\r\n'+JSON.stringify({name:bundle,appId:bundle+'_pub',versionCode:10,
        versionName:'1.0',installTime:50,updateTime:120,...change})
    })
  }})
  await assert.rejects(check({},{...pending,input:'other'}),/install-confirm/)
  assert.equal(queries,0)
  for(const change of [{versionCode:9},{appId:target.bundle+'_other'},{installTime:51},{updateTime:80}]){
    await assert.rejects(check(change),/uncertain/)
    assert.deepEqual(await history(home),[])
  }
  const result=await check()
  assert.equal(result.recovered,true)
  assert.equal(result.tracked,true)
  assert.equal(commands.filter(x=>x==='update').length,1)
})

test('安装与覆盖更新均检查系统回执，只有核实成功才保存可追踪的来源',async t=>{
  for(const existing of [false,true]){
    const {opts,commands,home}=await simulation(t,{existing})
    const result=await deliver(opts)
    assert.equal(result.mode,existing?'update':'first')
    assert.ok(result.tracked&&result.cleanup)
    assert.deepEqual(commands.slice(-3),[result.mode,'inspect','cleanup'])
    const rows=await updates(home,signal(),async()=>release)
    assert.equal(rows[0].status,'current')
    const newer=await updates(home,signal(),async()=>({...release,assets:[{...item,digest:'sha256:'+sha('new')}]}))
    assert.equal(newer[0].status,'candidate')
  }
})
test('拒绝、目标设备不匹配、传输变更和未确认安装均不记为成功，不重试安装',async t=>{
  for(const [flags,error] of [[{existing:true,refuse:true},/bms-9568320/],[{profileMismatch:true},/profile-device/],
    [{alter:true},/install-copy/],[{ambiguous:true},/uncertain/]]){
    const {opts,commands,home}=await simulation(t,flags)
    await assert.rejects(deliver({...opts,confirm:false}),/confirm/)
    assert.equal(commands.length,0)
    await assert.rejects(deliver(opts),error)
    assert.deepEqual(await history(home),[])
    assert.equal(commands.filter(n=>['first','update'].includes(n)).length,flags.alter||flags.profileMismatch?0:1)
    if(!flags.profileMismatch)assert.equal(commands.at(-1),'cleanup')
  }
})
test('本机 HDC 不允许注入文件名或命令，也不能覆盖宿主',async()=>{
  for(const args of [['org.example.bad;id',null],['com.dshm.dshclient',null],[target.bundle,target.bundle+'-abcd1234-signed.hap;id']]){
    await assert.rejects(withPackage(4545,signal(),()=>{},...args,()=>{}),/install-target/)
  }
})
test('本机托管按团队复用，旧口令库不动，错误备份在云端写之前拒绝',async t=>{
  const home=await temp(t)
  const store=await managedStore(home,'a','b')
  const draft=await makeDraft('a','b')
  const first=await store.unlock(null,true)
  await first.save(draft);first.close()
  const second=await (await activeStore(home,'a','b')).unlock(null,false)
  assert.ok(second.draft.privateKey===draft.privateKey);second.close()
  assert.equal(await (await activeStore(home,'a','c')).exists(),false)
  assert.deepEqual(await readdir(home),['haplink-private'])
  await assert.rejects(mobileKey({file:'eA==',password:randomUUID(),keyPassword:''}),/import-key/)
})
test('分段读取在中断位置续传，并核对每段范围、写入顺序和最终摘要',async t=>{
  const root=await temp(t)
  const input=Buffer.alloc(6*1024*1024+37)
  for(let i=0;i<input.length;i+=4096)input[i]=i/4096%251
  const ref={size:input.length,sha256:sha(input),url:item.browser_download_url}
  let cut=false
  const ranges=[]
  const fetcher=async(_,signal,api,{start,end})=>{
    ranges.push(start)
    return {statusCode:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+input.length},async *[Symbol.asyncIterator](){
      if(!start&&!cut){cut=true;yield input.subarray(0,8888);throw Error('socket closed')}
      yield input.subarray(start,end+1)
    }}
  }
  const dest=join(root,'ranged')
  await fetchPinned(ref,dest,signal(),fetcher)
  assert.ok(ranges.includes(8888))
  assert.equal(sha(await readFile(dest)),ref.sha256)
  await assert.rejects(fetchPinned(ref,join(root,'conflict'),signal(),async()=>({statusCode:206,headers:{}})),/link-range/)
  await fetchPinned(ref,join(root,'sequential'),signal(),async(_url,_sig,_api,range)=>range?{statusCode:200}:[input])
  assert.equal(sha(await readFile(join(root,'sequential'))),ref.sha256)
  assert.deepEqual((await readdir(root)).sort(),['ranged','sequential'])
})
