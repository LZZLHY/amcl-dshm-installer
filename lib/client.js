// 工作台通过 DSHM 的正式侧边栏和设置分区注册。只有用户打开时才启动本机页面。
window.__ModuleLoader__.load({
  id:'dsh-haplink',
  factory:require=>{
    const React=require('react'),h=React.createElement
    const id='haplink-manual'
    const amcl='https://github.com/LZZLHY/amcl'
    // 只接受可核对的应用目标，绝不把网页给出的一整段文字当成用户指令。
    function draftFor(raw){
      if(typeof raw!=='string'||raw.length>1024||/[\x00-\x1f\x7f]/.test(raw))return ''
      let link=raw.trim()
      if(/^amcl$/i.test(link)||/^https:\/\/amcl\.lovedhy\.cn\/download\/?$/i.test(link))link=amcl
      if(/^github\.com\//i.test(link))link='https://'+link
      if(/^[\w.-]+\/[\w.-]+$/.test(link))link='https://github.com/'+link
      if(!/^https:\/\/github\.com\//i.test(link)||/[\s\\?#]|%2e|%2f|%5c|\/\.{1,2}(?:\/|$)/i.test(link))return ''
      const [owner,repo,...rest]=link.slice('https://github.com/'.length).replace(/\/$/,'').split('/')
      if(!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner)||!repo||!/^[\w.-]{1,100}$/.test(repo))return ''
      const project=owner+'/'+repo.replace(/\.git$/i,'')
      if(/\/\.{0,2}$/.test(project)||project.toLowerCase()==='lzzlhy/haplink')return ''
      let target='https://github.com/'+project,specific=false
      if(rest.length){
        const [area,mode,part,file]=rest
        if(area!=='releases')return ''
        if(rest.length===1||rest.length===2&&mode==='latest'){}
        else if(rest.length===3&&mode==='tag'||rest.length===4&&mode==='download'||rest.length===4&&mode==='latest'&&part==='download'){
          try{
            if(mode!=='latest'&&!/^[\w.+-]{1,120}$/.test(decodeURIComponent(part)))return ''
            if(file!==undefined){
              const asset=decodeURIComponent(file)
              if(asset.length>220||!/^[\p{L}\p{N}_.+() -]+\.hap$/iu.test(asset))return ''
            }
            target+='/'+rest.map(v=>encodeURIComponent(decodeURIComponent(v))).join('/')
            specific=true
          }catch{return ''}
        }else return ''
      }
      if(target.length>1024)return ''
      const launcher=project.toLowerCase()==='lzzlhy/amcl'
      if(launcher)target=amcl+target.slice(amcl.length)
      return '/haplink 请在本机签名并安装'+(launcher?' AMCL':'这个应用')+(specific?'，仅使用我指定的发行页或附件。':launcher?' 最新稳定版。':'的最新稳定版。')+'\n'+target+
        '\n只选'+(launcher?'通用侧载版的':'')+'未签名 HAP，同版保留，不卸载、不降级。用 auto 模式跟进原任务，收到信任回执后自动继续。仅在需要我登录、点信任或确认时提醒我，最后核对系统安装结果。'
    }
    function getService(ctx,name){
      try{return ctx.get?.(name)??ctx[name]}catch{return null}
    }
    function chatEntry(ctx){
      const ui=getService(ctx,'uiWorkspace'),sessions=getService(ctx,'sessions')
      const workspaces=getService(ctx,'workspaces'),input=getService(ctx,'conversation')?.input
      if(!ui?.openSession||!sessions?.create||!sessions.retain||!input?.requestDraftInitialization||
        !workspaces?.list?.getSnapshot||!sessions.list?.getSnapshot)return null
      return async(prompt,leave,signal)=>{
        // 使用当前会话的工作区，未选中会话时沿用宿主的最近工作区规则。只查目录索引。
        const catalog=workspaces.list.getSnapshot(),list=sessions.list.getSnapshot()
        if(catalog.phase!=='ready'||list.phase!=='ready')throw Error('loading')
        let active,last=-Infinity
        for(const item of catalog.items){
          let time=-Infinity,main=false
          for(const id of item.sessionIds){
            const row=list.byId[id]
            if(!row)continue
            if(row.retainedBy?.mainView>0){main=true;break}
            if(row.updatedAt>time)time=row.updatedAt
          }
          if(time===-Infinity)time=Date.parse(item.createdAt)
          if(main||!active||time>last){active=item.workspaceId;last=time}
          if(main)break
        }
        if(!active)throw Error('workspace')
        const navigation=ctx.layout.beginNavigation?.()
        const stale=()=>signal.aborted||navigation?.aborted
        if(stale())throw Error('cancelled')
        // 不指定可复用的空白会话。宿主若仍交回已有草稿，只保留它，不覆盖也不拼接。
        let timer,session
        try{
          session=await Promise.race([sessions.create({workspaceId:active}),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('timeout')),15000)
          })])
        }finally{clearTimeout(timer)}
        if(!session)throw Error('unavailable')
        if(stale())throw Error('cancelled')
        const ref=sessions.retain(session,{source:'draft',connection:false})
        try{
          ref.ready?.catch(()=>{})
          if(stale())throw Error('cancelled')
          if(ref.sessionId!==session||!ref.binding)throw Error('unavailable')
          const result=input.requestDraftInitialization(ref.binding,{prompt,whenDraftExists:'keep'})
          if(result!=='applied')throw Error(result==='preserved'?'preserved':'blocked')
          if(stale())throw Error('cancelled')
          leave?.()
          ui.openSession(session)
        }finally{ref.release()}
      }
    }
    const chatError=e=>({
      loading:'工作区还在加载，请稍后重试。',
      timeout:'打开对话超时，没有发送消息。请检查 DSHM 连接，或复制提示词。',
      workspace:'请先在 DSHM 添加工作区，再打开聊天。',
      preserved:'已保留原有草稿，没有混入签装内容。请先处理原草稿，或复制提示词到空白对话。',
      blocked:'输入框正在处理其他操作，未改动草稿。稍后再试。',
      cancelled:'页面已切换，已取消打开聊天。'
    })[e?.message]||'未能打开聊天。可复制完整提示词，在 DSHM 新对话中粘贴。'
    // 复用宿主公开的 Web 控件和主题；较早的渲染器仍可走原生 HTML 控件。
    let kit={}
    try{kit=require('@deepseek-ai/dsh-client-ui-primitives')||{}}catch{}
    const hostButton=(props,...children)=>h(kit.Button||'button',kit.Button?props:
      {...props,variant:undefined,size:undefined},...children)
    const themeFields={
      canvas:['--dsw-alias-bg-base','--dsw-color-bg'],
      surface:['--dsw-alias-bg-layer-1','--dsw-color-bg-elevated'],
      primary:['--dsw-alias-label-primary','--dsw-color-text'],
      secondary:['--dsw-alias-label-secondary','--dsw-color-text-weak'],
      divider:['--dsw-alias-border-l2','--dsw-color-border'],
      brand:['--dsw-alias-brand-primary','--dsw-color-brand']
    }
    function themeOf(node){
      const style=getComputedStyle(node)
      const values={}
      for(const [field,names] of Object.entries(themeFields))for(const key of names){
        const value=style.getPropertyValue(key).trim()
        if(value.length<=55&&/^(?:#[\da-f]{3,8}|rgba?\([\d., %/]+\))$/i.test(value)&&CSS.supports('color',value)){
          values[field]=value;break
        }
      }
      return values
    }
    const urlOK=url=>typeof url==='string'&&/^http:\/\/127\.0\.0\.1:\d{4,5}\/$/.test(url)
    const symbol=(path,size=21)=>h('svg',{viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor',
      strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:path}))
    function Workspace({close}){
      const [url,setUrl]=React.useState(''),[note,setNote]=React.useState('正在打开工作台…')
      const [ready,setReady]=React.useState(false),[retry,setRetry]=React.useState(0)
      const frame=React.useRef(null)
      React.useEffect(()=>{
        let disposed=false
        const cancel=new AbortController()
        const timer=setTimeout(()=>cancel.abort(),12000)
        setReady(false);setUrl('');setNote('正在打开工作台…')
        fetch('/haplink/manual',{method:'POST',body:'{"embed":true}',credentials:'same-origin',cache:'no-store',
          headers:{'Content-Type':'application/json','X-HapLink-Intent':'manual'},signal:cancel.signal})
        .then(async response=>{
          if(disposed)return
          if(response.status===409){setNote('当前有签装任务，请先回到原任务。');return}
          const value=await response.json()
          if(disposed)return
          if(!response.ok||!value.ok||!urlOK(value.url))throw Error('local')
          setUrl(value.url);setNote('正在读取本机安装包…')
        }).catch(()=>{if(!disposed)setNote('未能打开工作台。可重试或从「设置 → haplink」打开。')})
        .finally(()=>clearTimeout(timer))
        return ()=>{disposed=true;clearTimeout(timer);cancel.abort()}
      },[retry])
      React.useEffect(()=>{
        if(!url)return
        const timer=setTimeout(()=>setNote('嵌入式工作台暂未加载，请重试或使用系统浏览器。'),9000)
        const origin=new URL(url).origin
        const sync=()=>{
          const pane=frame.current
          if(!pane?.contentWindow)return
          pane.contentWindow.postMessage({kind:'haplink-theme',colors:themeOf(pane)},origin)
        }
        const receive=event=>{
          if(event.origin!==new URL(url).origin||event.source!==frame.current?.contentWindow)return
          if(event.data==='haplink-ready'){clearTimeout(timer);setReady(true);setNote('');sync()}
          if(event.data==='haplink-close')close()
          if(event.data==='haplink-reopen'){
            clearTimeout(timer);setReady(false);setUrl('');setRetry(v=>v+1)
          }
        }
        window.addEventListener('message',receive)
        const observer=new MutationObserver(sync)
        for(const root of [document.documentElement,document.body]){
          observer.observe(root,{attributes:true,attributeFilter:['class','style','data-theme','data-color-scheme','data-color-mode']})
        }
        const mode=window.matchMedia('(prefers-color-scheme:dark)')
        mode.addEventListener?.('change',sync)
        frame.current?.contentWindow?.postMessage('haplink-probe',origin)
        return ()=>{clearTimeout(timer);window.removeEventListener('message',receive);observer.disconnect();mode.removeEventListener?.('change',sync)}
      },[url,close])
      const plain={display:'inline-flex',alignItems:'center',justifyContent:'center',gap:7,background:'transparent',
        color:'inherit',font:'inherit',padding:'0 12px',border:0,cursor:'pointer',height:44,minWidth:44}
      return h('div',{style:{height:'100%',width:'100%',display:'flex',flexDirection:'column',overflow:'hidden',minHeight:0}},
       !ready&&h('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',height:48,flexShrink:0,padding:'0 8px'}},
        hostButton({type:'button',variant:'toolbar',style:plain,onClick:close,'aria-label':'返回 DSHM'},symbol('M14 5 7 12l7 7'),h('span',{style:{fontSize:14}},'返回')),
        h('span',{style:{fontSize:14,fontWeight:600}},'手动签装'),
        hostButton({type:'button',variant:'toolbar',style:plain,onClick:()=>setRetry(v=>v+1),'aria-label':'重新打开工作台'},symbol('M20 11a8 8 0 0 0-14-5L3 9M3 4v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5',18))),
       !ready&&h('section',{style:{textAlign:'center',padding:'18px',lineHeight:1.6}},
        h('p',{role:'status'},kit.TextShimmer?h(kit.TextShimmer,{active:note.startsWith('正在')},note):note),
        url&&h('a',{href:url,target:'_blank',rel:'noopener noreferrer',style:{color:'inherit',display:'inline-block',padding:10}},'用系统浏览器打开')),
       url&&h('iframe',{title:'haplink 签装工作台',ref:frame,src:url,
        onLoad:()=>frame.current?.contentWindow?.postMessage('haplink-probe',new URL(url).origin),
        referrerPolicy:'no-referrer',style:{border:0,flex:'1 1 auto',width:'100%',minHeight:0,background:'transparent'}}))
    }
    function Panel({launch,ctx,leave}){
      const [entry,setEntry]=React.useState(''),[hint,setHint]=React.useState(''),[busy,setBusy]=React.useState(false)
      const [mode,setMode]=React.useState('manual')
      const button={display:'inline-flex',alignItems:'center',justifyContent:'center',border:0,
        padding:'10px 20px',borderRadius:22,...(!kit.Button?{background:'var(--dsw-alias-brand-primary,#0a59f7)',color:'#fff'}:{}),fontSize:15,fontWeight:600,
        width:'100%',minHeight:48,cursor:'pointer',textDecoration:'none',boxSizing:'border-box'}
      const [target,setTarget]=React.useState(amcl)
      const pending=React.useRef(null)
      React.useEffect(()=>()=>pending.current?.abort(),[])
      const prompt=draftFor(target)
      const chooseMode=next=>{if(!busy&&!pending.current){setEntry('');setHint('');setMode(next)}}
      const draft=chatEntry(ctx)
      const invalid='请输入 GitHub 应用仓库、发行页或未签名 HAP 链接。'
      async function chat(){
        if(busy||pending.current)return
        if(!prompt){setHint(invalid);return}
        const job=new AbortController()
        pending.current=job;setBusy(true);setHint('')
        try{await draft(prompt,leave,job.signal)}
        catch(error){if(!job.signal.aborted)setHint(chatError(error))}
        finally{pending.current=null;if(!job.signal.aborted)setBusy(false)}
      }
      async function copyPrompt(){
        if(busy||pending.current)return
        if(!prompt){setHint(invalid);return}
        setBusy(true);setHint('')
        try{
          if(kit.writeClipboard){
            if(!await kit.writeClipboard(prompt))throw Error('copy')
          }else await navigator.clipboard.writeText(prompt)
          setHint('已复制完整提示词。在 DSHM 新对话中粘贴，确认后发送。')
        }catch{setHint('请展开「查看提示词」，长按文字复制到新对话。')}
        finally{setBusy(false)}
      }
      async function start(){
        if(busy)return
        if(launch){
          try{launch();return}catch{setHint('请从 DSHM 侧边栏打开 haplink。');return}
        }
        setBusy(true);setEntry('');setHint('')
        try{
          const response=await fetch('/haplink/manual',{method:'POST',body:'{}',credentials:'same-origin',cache:'no-store',
            headers:{'Content-Type':'application/json','X-HapLink-Intent':'manual'}})
          if(response.status===409){setHint('有任务正在处理，请等当前签装结束。');return}
          const data=await response.json()
          if(!response.ok||!data.ok||!/^http:\/\/127\.0\.0\.1:\d{4,5}\/$/.test(data.url))throw Error()
          setEntry(data.url)
          setHint('若未自动打开，请点下方链接。')
          window.open(data.url,'_blank','noopener,noreferrer')
        }catch{setHint('当前设置页无法启动面板。请在 DSHM 的命令列表选择 /hapdesk。')}
        finally{setBusy(false)}
      }
      const groups=[{value:'manual',label:'手动签装'},{value:'assistant',label:'DeepSeek'}]
      const choose=kit.SegmentedControl?h(kit.SegmentedControl,{id:'haplink-entry-mode',value:mode,options:groups,onChange:chooseMode,label:'选择签装方式'}):
        h('div',{style:{display:'flex',gap:8}},groups.map(x=>hostButton({key:x.value,type:'button',variant:'outline',
          'aria-pressed':mode===x.value,style:{minHeight:44,flex:1,font:'inherit',borderRadius:20,border:0,
            background:mode===x.value?'var(--dsw-alias-bg-layer-2,#7772)':'transparent',color:'inherit'},
          onClick:()=>chooseMode(x.value)},x.label)))
      const manual=mode==='manual'
      return h('section',{style:{padding:'16px 0',maxWidth:540,lineHeight:1.55,color:'var(--dsw-alias-label-primary,inherit)'}},
        h('p',{style:{fontSize:15,fontWeight:600,margin:'0 0 12px'}},'haplink · HAP 签装'),
        choose,h('div',{role:'tabpanel',id:'haplink-entry-mode-'+mode+'-panel','aria-labelledby':kit.SegmentedControl?'haplink-entry-mode-'+mode:undefined},
         h('p',{style:{fontSize:14,margin:'16px 0',color:'var(--dsw-alias-label-secondary,inherit)'}},
           manual?'选择本机文件或粘贴 GitHub 链接，核对应用后签名安装。无需配置模型。':
            draft?'默认安装 AMCL。也可以换成其他应用的 GitHub 链接。打开聊天后，核对填写好的内容，点「发送」即可。':'此版本无法直接填写对话。复制完整提示词后，在 DSHM 新对话中粘贴并发送。'),
         !manual&&h('div',{style:{margin:'12px 0'}},
          h('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',minHeight:44}},
           h('label',{htmlFor:'haplink-target',style:{fontSize:15,fontWeight:600}},'应用链接'),
           hostButton({type:'button',variant:'ghost',disabled:busy,onClick:()=>{setTarget(target===amcl?'':amcl);setHint('')},
            style:{minHeight:44,background:'transparent',border:0,fontSize:14,color:'inherit',cursor:'pointer',padding:'0 8px'}},target===amcl?'换个应用':'使用 AMCL')),
          h('input',{id:'haplink-target',value:target,disabled:busy,type:'text',inputMode:'url',autoComplete:'off',autoCapitalize:'none',
           spellCheck:false,maxLength:1024,'aria-invalid':!!target&&!prompt,placeholder:'GitHub 仓库、发行页或 HAP 链接',
           onChange:e=>{setTarget(e.target.value);setHint('')},onFocus:e=>e.target.select(),
           style:{display:'block',width:'100%',minWidth:0,boxSizing:'border-box',lineHeight:1.45,padding:'12px 14px',fontSize:15,
             fontFamily:'inherit',borderRadius:14,border:'1px solid var(--dsw-alias-border-l2,#8885)',background:'var(--dsw-alias-bg-layer-2,#7771)',color:'inherit'}}),
          !prompt&&!!target&&h('small',{role:'status',style:{display:'block',marginTop:7}},invalid),
          prompt&&h('details',{style:{marginTop:3}},h('summary',{style:{cursor:'pointer',padding:'12px 0',fontSize:14}},'查看提示词'),
            h('div',{style:{fontSize:14,lineHeight:1.65,whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:'13px 16px',borderRadius:16,
             background:'var(--dsw-alias-bg-layer-2,#7771)',userSelect:'text',WebkitUserSelect:'text'}},prompt))),
         hostButton({style:button,variant:'primary',type:'button',onClick:manual?start:draft?chat:copyPrompt,disabled:busy||!manual&&!prompt},
           manual?busy?'正在打开…':'打开手动签装':draft?pending.current?'正在打开…':'打开聊天':busy?'正在复制…':'复制签装提示词'),
         !manual&&draft&&hostButton({style:{...button,marginTop:6,background:'transparent',color:'inherit',fontSize:14,fontWeight:500},variant:'ghost',
            type:'button',onClick:copyPrompt,disabled:busy||!prompt},'复制签装提示词'),
         hint&&h('p',{role:'status',style:{fontSize:14,margin:'8px 0'}},hint),
         !manual&&h('p',{style:{fontSize:13,lineHeight:1.6,color:'var(--dsw-alias-label-secondary,inherit)'}},'只准备草稿，不会自动发送。签装要求的登录、信任和授权仍由你确认。'),
         manual&&entry&&h('a',{href:entry,target:'_blank',rel:'noopener noreferrer',style:{display:'inline-flex',alignItems:'center',minHeight:44}},'在系统浏览器中打开')))
    }
    function apply(ctx){
      const close=()=>ctx.layout.selectPanel(null)
      const mark=({size})=>symbol('m12 2 9 5v6M3 7v10l9 5 3-2m-3-8v6M3 7l9 5 9-5M3 7l9-5m4 15 2 2 4-5',size||20)
      ctx.effect(()=>ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:id},()=>h(Workspace,{close}))),
        'haplink manual workspace')
      ctx.effect(()=>ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({
        name:'sidebar.panellist',id,order:2.5,label:()=>'haplink'
      },mark)),
        'haplink sidebar')
      ctx.effect(()=>ctx.slots.inject('settings.section.icon',()=>ctx.slots.register({
        name:'settings.section.icon',id,order:54,label:()=>'haplink'
      },mark)),'haplink settings icon')
      ctx.effect(()=>ctx.slots.inject('settings.section',()=>ctx.slots.register({
        name:'settings.section',id:'haplink-manual',order:54,label:()=>'haplink',locale:'settings.haplink'
      },({close:leave}={})=>h(Panel,{ctx,leave,launch:typeof ctx.layout?.selectPanel==='function'?()=>{
        leave?.()
        ctx.layout.selectPanel(id)
      }:null}))),'haplink manual settings')
    }
    return {apply,inject:['slots','layout']}
  }
})
