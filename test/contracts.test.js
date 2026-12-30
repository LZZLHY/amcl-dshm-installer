// These are compatibility checks for a proposal, not a public RPC implementation.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import {createFeed} from '../lib/agent/feed.js'
import {allowedUpdate} from '../lib/agent/policy.js'
import {checkUpgrade, reconcile} from '../lib/link/delivery.js'
import {sha} from '../lib/p4/pki.js'

const load = name => JSON.parse(readFileSync(new URL('../contracts/v0.1/' + name + '.json', import.meta.url)))
const ajv = new Ajv2020({strict: true, allErrors: true})
const validate = Object.fromEntries(['start','follow','event'].map(k => [k, ajv.compile(load(k + '.schema'))]))
const samples = load('examples')
const byName = name => samples.find(x => x.name === name)
const target = {bundle:'org.example.reader',version:'1.2',code:12,sha256:'1'.repeat(64)}
const ok = (kind, value) => assert.ok(validate[kind](value), ajv.errorsText(validate[kind].errors))

test('draft examples use closed schemas, monotonic cursors and a single terminal outcome', () => {
  assert.equal(new Set(samples.map(x => x.name)).size, samples.length)
  for (const {start,follow,events} of samples) {
    ok('start',start)
    ok('follow',follow)
    assert.ok(events.some(e => e.cursor === follow.cursor))
    assert.ok(events.length >= 2)
    for (const [i,e] of events.entries()) {
      ok('event',e)
      assert.equal(e.taskId,follow.taskId)
      assert.ok(e.cursor > (events[i-1]?.cursor ?? 0))
      assert.equal(e.next === 'stop',i === events.length-1)
      if (e.outcome === 'installed') {
        assert.ok(['install','self_update'].includes(start.intent))
        assert.equal(events[i-1].phase,'verifying')
      }
    }
  }
})

test('clients cannot supply approvals, self-update targets, keys or privileged follow commands', () => {
  const {start,follow,events} = byName('self-update')
  const install = byName('trust-and-resume').start
  for (const key of ['trusted','approval','principal','deviceRef','privateKey','token','udid','package','url','path','shell']) {
    assert.equal(validate.start({...start,[key]:install.deviceRef}),false,key)
  }
  assert.equal(validate.start({...start,artifactRef:'file:///untrusted.hap'}),false)
  assert.equal(validate.start({...start,version:'v1'}),false)
  assert.equal(validate.start({...install,deviceRef:undefined}),false)
  assert.equal(validate.follow({...follow,approve:true}),false)
  assert.equal(validate.follow({...follow,cursor:-1}),false)
  const receipt = events.at(-1)
  for (const event of [
    {...receipt,verified:undefined}, {...receipt,verified:false}, {...receipt,token:'hidden'},
    {...receipt,outcome:'signed'}, {...receipt,next:'wait'}, {...receipt,phase:'waiting_trust'},
    {...events[0],outcome:'installed'}, {...events[0],next:'stop'}, {...events[0],cursor:0}
  ]) assert.equal(validate.event(event),false)
})

// Normalize a deliberately small, allowlisted part of the live DSHM feed in test code only.
function project(v) {
  let phase = v.next === 'stop' ? 'finished' : v.next === 'verify' ? 'verifying' :
    v.attention?.kind === 'trust' ? 'waiting_trust' : 'running'
  return {phase,next:v.next,...(v.outcome ? {outcome:v.outcome} : {}),
    ...(v.verified === true ? {verified:true} : {}),
    ...(v.outcome === 'current' ? {signatureChecked:v.signatureChecked} : {})}
}
const feedCases = {
  'trust-and-resume': [{state:'trust-pending'},{state:'authorized'},{state:'uncertain'},
    {state:'installed',targets:[target],result:{code:12,version:'1.2',mode:'update'}}],
  'lost-receipt': [{state:'installing'},{state:'uncertain'},{state:'uncertain',checkedOnce:true}],
  'preserve-existing': [{state:'start'},{state:'agent-current',signatureChecked:true}],
  'signature-only': [{state:'signing'},{state:'agent-signed'}],
  'trust-denied': [{state:'trust-pending'},{state:'agent-port',error:'HDC_AUTH_FAILED'}]
}
for (const [name,states] of Object.entries(feedCases)) {
  test('DSHM feed agrees with draft trace: ' + name, () => {
    const {start,events} = byName(name)
    const feed = createFeed(start.intent,start.mode)
    let cursor = 0
    assert.equal(events.length,states.length)
    for (const [i,state] of states.entries()) {
      feed.publish(state)
      const v = feed.snapshot(true)
      assert.equal(v.taskId,feed.id)
      assert.ok(v.cursor>cursor)
      cursor=v.cursor
      const {version,taskId,cursor:seq,...expected}=events[i]
      assert.deepEqual(project(v),expected)
      ok('event',{version,taskId:v.taskId,cursor:v.cursor,...project(v)})
      if (state.state === 'trust-pending') {
        assert.equal(v.attention.announce,true)
        feed.publish(state)
        const duplicate=feed.snapshot(true)
        assert.equal(duplicate.cursor,cursor)
        assert.equal(duplicate.attention.announce,false)
        assert.equal(duplicate.next,'wait')
      }
    }
    const terminal=feed.snapshot()
    feed.publish({state:'authorized'})
    assert.deepEqual(feed.snapshot(),terminal)
  })
}

test('an observation timeout or cancelled observer cannot grant or terminate system trust', async () => {
  const feed = createFeed('install')
  feed.publish({state:'trust-pending'})
  const first = feed.snapshot(true)
  const tick = await feed.wait(first.cursor,0)
  assert.equal(tick.taskId,first.taskId)
  assert.equal(tick.cursor,first.cursor)
  assert.equal(tick.attention.announce,false)
  assert.equal(tick.next,'wait')
  const observer = new AbortController()
  const abandoned = feed.wait(tick.cursor,5000,observer.signal)
  observer.abort()
  await assert.rejects(abandoned,{name:'AbortError'})
  assert.equal(feed.snapshot().phase,'trust-pending')
  const continued = feed.wait(tick.cursor,5000)
  feed.publish({state:'authorized'})
  const active = await continued
  assert.equal(active.taskId,first.taskId)
  assert.ok(active.cursor>tick.cursor)
  assert.equal(active.phase,'authorized')
  assert.equal(active.attention,undefined)
  assert.equal(active.outcome,undefined)
})

test('same origin and signing identity are necessary but insufficient for unattended updates', () => {
  const repo='https://github.com/example/reader', profile='a'.repeat(64)
  const before={code:11,appIdHash:'identityA'}
  const prior={...before,repo,bundle:target.bundle,approvedProfile:profile,allowUpdates:true,permissions:[],acl:[]}
  const next={...target,source:{repo},permissions:[],acl:[]}
  const args={intent:'install',target:next,before,prior,profile,signer:before.appIdHash,
    review:{deviceKnown:true,profileAction:'reuse',existing:true}}
  assert.equal(allowedUpdate(args),true)
  for (const diff of [{code:11},{code:10},{bundle:'org.example.other'},{permissions:['extra']},
    {acl:['extra']},{source:{repo:repo+'-fork'}}])
    assert.equal(allowedUpdate({...args,target:{...next,...diff}}),false)
  for (const diff of [{profile:'b'.repeat(64)},{signer:'identityB'},{review:{...args.review,deviceKnown:false}},
    {prior:{...prior,allowUpdates:false}}]) assert.equal(allowedUpdate({...args,...diff}),false)
  assert.throws(()=>checkUpgrade(before,next,'identityB',prior),/install-signer/)
  assert.throws(()=>checkUpgrade(before,{...next,code:10},'identityA',prior),/install-downgrade/)
})

test('after losing the installation response, only an exact system receipt closes the task',async () => {
  const appId=target.bundle+'_test'
  const pending={input:target.sha256,bundle:target.bundle,mode:'update',appIdHash:sha(appId),before:{at:10,updated:20}}
  const observed={name:target.bundle,versionName:target.version,versionCode:12,appId,installTime:10,updateTime:30}
  const commands=[]
  const verify = data => reconcile({signal:new AbortController().signal,target,pending,report(){},wait:async()=>{},
    connect:async(_port,_signal,_report,_bundle,_file,run)=>run(async cmd=>{
      commands.push(cmd)
      return target.bundle+':'+JSON.stringify(data)
    })})
  for (const delta of [{versionCode:11},{appId:appId+'other'},{installTime:11},{updateTime:20}])
    await assert.rejects(verify({...observed,...delta}),/install-uncertain/)
  assert.equal((await verify(observed)).recovered,true)
  assert.deepEqual([...new Set(commands)],['inspect'])
})
