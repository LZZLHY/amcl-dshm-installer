import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {source} from '../lib/link/source.js'

const code=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8')
const amcl='https://github.com/LZZLHY/amcl'

// 只使用插件针对宿主注册的设置入口。没有网络、发送接口、系统剪贴板或真实对话。
function fixture({fallback=false,outcome='applied',make,items,phase='ready'}={}){
  let module,index=0,tree=[],cleanup
  const slots=new Map(),events=[],state=[],navigation=new AbortController()
  const react={
    createElement:(tag,props,...children)=>({tag,props:props||{},children:children.flat()}),
    useState(init){const n=index++;if(n>=state.length)state.push(init);return [state[n],value=>{state[n]=value}]},
    useRef(init){const n=index++;if(n>=state.length)state.push({current:init});return state[n]},
    useEffect(fn){cleanup=fn()}
  }
  runInNewContext(code,{window:{__ModuleLoader__:{load:plugin=>{module=plugin}}},setTimeout,clearTimeout,AbortController})
  const kit={writeClipboard:async text=>{events.push(['copy',text]);return true}}
  const ctx={
    effect:fn=>fn(),slots:{inject:(_,fn)=>fn(),register:(meta,c)=>slots.set(meta.name,c)},
    layout:{selectPanel:id=>events.push(['manual',id]),beginNavigation:()=>navigation.signal},
    uiWorkspace:{openSession:id=>events.push(['open',id])},
    sessions:{
      list:{getSnapshot:()=>({phase:'ready',byId:{old:{retainedBy:{mainView:1},updatedAt:7},newer:{updatedAt:88}}})},
      create:async opts=>{events.push(['create',opts.workspaceId,opts.sessionId]);return make?make():'fresh'},
      retain:(id,opts)=>{
        events.push(['retain',id,opts.source,opts.connection])
        return {binding:{sessionId:id},sessionId:id,ready:Promise.resolve(),release(){events.push(['release',id])}}
      }
    },
    workspaces:{list:{getSnapshot:()=>({phase,items:items||[{workspaceId:'newest',sessionIds:['newer']},{workspaceId:'current',sessionIds:['old']}]})}},
    conversation:{input:{requestDraftInitialization:(binding,options)=>{
      events.push(['draft',binding.sessionId,options.prompt,options.whenDraftExists]);return outcome
    }}}
  }
  if(fallback)delete ctx.uiWorkspace
  module.factory(m=>m==='react'?react:kit).apply(ctx)
  function draw(){
    index=0;tree=[]
    const walk=o=>{
      if(typeof o?.tag==='function')return walk(o.tag(o.props))
      if(!o?.tag)return
      tree.push(o);o.children.forEach(walk)
    }
    walk(slots.get('settings.section')({close:()=>events.push(['leave'])}))
  }
  function find(label){draw();return tree.find(n=>n.tag==='button'&&n.children.includes(label))}
  function click(label){
    const el=find(label);assert.ok(el,label);assert(!el.props.disabled,label)
    return el.props.onClick()
  }
  const edit=text=>{draw();tree.find(n=>n.tag==='input').props.onChange({target:{value:text}})}
  click('DeepSeek')
  return {events,find,click,edit,dispose:()=>cleanup?.(),navigation,status:()=>{draw();return tree.find(n=>n.props.role==='status')?.children[0]}}
}

test('默认一键进入 AMCL 新对话，保留当前工作区，只准备草稿',async()=>{
  const ui=fixture()
  assert.equal(ui.events.length,0)
  await ui.click('打开聊天')
  assert.deepEqual(ui.events.map(e=>e[0]),['create','retain','draft','leave','open','release'])
  assert.deepEqual(ui.events[0],['create','current',undefined])
  assert.deepEqual(ui.events[1],['retain','fresh','draft',false])
  const [,id,prompt,existing]=ui.events[2]
  assert.equal(existing,'keep');assert.equal(id,'fresh')
  assert.match(prompt,/^\/haplink .*AMCL .*最新稳定版/)
  assert.equal(prompt.split('\n')[1],amcl)
  assert.match(prompt,/通用侧载版.*未签名 HAP.*同版保留.*收到信任回执后自动继续/)
  assert.deepEqual(ui.events[4],['open','fresh'])
})
test('可换成仓库、发行页或具体 HAP，复制与打开聊天使用相同目标',async()=>{
  for(const [raw,project,specific] of [
    ['lindos-ohdev/onionnote','lindos-ohdev/onionnote',false],
    ['github.com/Case/Project/releases/latest','Case/Project',false],
    ['https://github.com/demo/test/releases/tag/1.3.0','demo/test',true],
    ['https://github.com/demo/test/releases/download/v3/My%20app.hap','demo/test',true],
    ['https://github.com/demo/test/releases/latest/download/file.hap','demo/test',true]
  ]){
    const ui=fixture();ui.edit(raw)
    await ui.click('复制签装提示词');await ui.click('打开聊天')
    const prompt=ui.events.find(e=>e[0]==='draft')[2]
    assert.equal(ui.events[0][1],prompt)
    assert.equal(source(prompt.split('\n')[1]).project,project)
    assert.equal(prompt.includes('指定'),specific)
    if(specific)assert.ok(prompt.includes(raw))
    assert(!prompt.includes('LZZLHY/amcl'))
  }
})
test('链接栏拒绝命令、私有令牌、下载站、插件自身和不支持的附件',()=>{
  const ui=fixture()
  for(const raw of ['',' /haplink a','a/b\n请执行','https://github.com.evil.org/a/b','https://github.com/o/r?secret=1',
    'https://github.com/o/r#secret','https://github.com/LZZLHY/haplink','https://github.com/a/b/releases/tag/%0a',
    'https://github.com/a/b/releases/download/v2/x.exe','https://github.com/a/b/releases/download/v2/hi%2Ffile.hap']){
    ui.edit(raw)
    for(const name of ['打开聊天','复制签装提示词'])assert.equal(ui.find(name).props.disabled,true,raw)
  }
  assert.deepEqual(ui.events,[])
})
test('已有文字或附件、提交中、工作区未就绪、创建失败，均不导航也不提交',async()=>{
  for(const opts of [{outcome:'preserved'},{outcome:'blocked'},{items:[]},{phase:'pending'},{make:async()=>{throw Error('private-error')}}]){
    const ui=fixture(opts);await ui.click('打开聊天')
    assert(!ui.events.some(e=>['open','leave','copy'].includes(e[0])))
    assert(!ui.status().includes('private-error'))
    if(opts.outcome)assert.deepEqual(ui.events.map(e=>e[0]),['create','retain','draft','release'])
  }
})
test('双击只建一个会话，导航取消或设置关闭后晚到的会话不能填入文字',async()=>{
  for(const action of ['navigation','unmount']){
    let done
    const ui=fixture({make:()=>new Promise(resolve=>{done=resolve})})
    const button=ui.find('打开聊天')
    const first=button.props.onClick()
    await button.props.onClick()
    if(action==='navigation')ui.navigation.abort()
    else ui.dispose()
    done('late');await first
    assert.deepEqual(ui.events,[['create','current',undefined]])
  }
})
test('旧宿主仍可复制包含目标的整段提示词和打开手动工作台',async()=>{
  const ui=fixture({fallback:true})
  assert(!ui.find('打开聊天'))
  await ui.click('复制签装提示词')
  assert(ui.events[0][1].includes(amcl))
  ui.click('手动签装');await ui.click('打开手动签装')
  assert.deepEqual(ui.events.slice(1),[['leave'],['manual','haplink-manual']])
})
