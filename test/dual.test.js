import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {manualEntry,checkPanelRoute} from '../lib/manual/entry.js'
import {covers} from '../lib/agent/access.js'
import {sha} from '../lib/p4/pki.js'

const source={repo:'https://github.com/example/demo'}
const t={source,bundle:'org.example.demo',code:100,version:'1.0',permissions:['internet'],acl:[],sha256:sha('v1')}
const rule={id:sha(JSON.stringify([t.bundle,source.repo])),scope:'install',updates:true,repo:source.repo,bundle:t.bundle,code:t.code,
  input:t.sha256,certificate:sha('cert'),profileHash:sha('profile'),appIdHash:sha('application'),permissions:t.permissions,acl:[],expires:3000}
const before={appIdHash:rule.appIdHash,code:t.code}
test('授权匹配应用、来源、原件和操作范围，过期、降级和新增权限必须拒绝',()=>{
  const ok=(r={},target={},intent='install',installed=before)=>covers({...rule,...r},{...t,...target},intent,installed,100000)
  assert.ok(ok());assert.ok(ok({scope:'sign'},{},'sign'))
  for(const changes of [[{scope:'sign'}],[{expires:99}],[{repo:'https://github.com/other/demo'}],
    [{},{code:99}],[{},{sha256:sha('repacked')}],[{},{source:null}],[{},{bundle:'org.other.app'}],[{},{permissions:['camera']}],
    [{},{acl:['sensitive']}],[{},{},'install',{...before,appIdHash:'other'}],[{},{},'install',{...before,code:101}],
    [{updates:false},{code:101}],[{},{code:101},'install',null]])assert.equal(ok(...changes),false)
  assert.equal(ok({},{code:101,sha256:sha('updated')}),true)
  assert.equal(ok({},{code:101},'sign',null),true)
})
test('本机记忆与助手使用许可分开，签名许可不等于代安装',()=>{
  const saved={...rule,scope:'manual',updates:false}
  assert(!covers(saved,t,'sign',null,100000))
  assert(!covers(saved,t,'install',before,100000))
  assert(covers(saved,t,'sign',null,100000,true))
  assert(covers(saved,t,'install',before,100000,true))
  assert(covers({...rule,scope:'sign'},t,'install',before,100000,true))
  assert(!covers(saved,{...t,permissions:['camera']},'install',before,100000,true))
  assert(!covers({...rule,scope:'unexpected'},t,'sign',null,100000))
  assert(!covers({...rule,scope:'unexpected'},t,'install',before,100000,true))
})
test('静态手动入口只注册本地命令，不调用模型或开放任意参数',async()=>{
  let cmd,starts=0,follow=0
  const ctx={commands:{register(v){cmd=v}}}
  const run={rawInput:'',signal:AbortSignal.timeout(3000),agent:{followup(){follow++}}}
  manualEntry(ctx,{start:async p=>{assert.equal(p,30519);starts++;return 'http://127.0.0.1:45678/'},
    active:()=>null,exists:()=>null,portFor:async()=>30519,open:async()=>false,running:()=>false,signal:run.signal})
  assert.equal(cmd.name,'hapdesk')
  assert.equal((await cmd.handler({...run,rawInput:' file/path'})).kind,'error')
  const [one,two]=await Promise.all([cmd.handler(run),cmd.handler(run)])
  assert.equal(one.text,two.text)
  assert.equal(starts,1);assert.equal(follow,0)
})
test('设置面板只接受同源且通过宿主鉴权的固定请求，不接收安装、文件名和调试参数',async()=>{
  let route,started=0
  checkPanelRoute({inject:(names,fn)=>fn({webServer:{register(v){route=v}}})},async()=>{started++;return 'http://127.0.0.1:48881/'})
  assert.equal(route.auth,'required')
  const request=async(body,headers={},addr='127.0.0.1')=>{
    const req=Readable.from([Buffer.from(body)])
    Object.assign(req,{method:'POST',headers:{host:'127.0.0.1:3456',origin:'http://127.0.0.1:3456',
      'x-haplink-intent':'manual','content-type':'application/json',...headers},socket:{remoteAddress:addr}})
    let status
    await route.handler(req,{writeHead:n=>{status=n},end(){}})
    return status
  }
  assert.equal(await request('{}',{origin:'https://other.example'}),403)
  assert.equal(await request('{}',{},'192.0.2.1'),403)
  assert.equal(await request('{"install":true}'),400)
  assert.equal(await request('{}',{'x-haplink-intent':'other'}),403)
  assert.equal(started,0)
  assert.equal(await request('{"embed":true,"url":"x"}'),400)
  assert.equal(await request('{"embed":true,"url":"http://example.org"}'),413)
  assert.equal(await request('{"embed":true}'),200)
  assert.equal(await request('{}'),200);assert.equal(started,2)
})
