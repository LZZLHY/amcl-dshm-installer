// 工作台通过 DSHM 的正式侧边栏和设置分区注册。只有用户打开时才启动本机页面。
window.__ModuleLoader__.load({
  id:'dsh-haplink',
  factory:require=>{
    const React=require('react'),h=React.createElement
    const id='haplink-manual'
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
    function Panel({launch}){
      const [entry,setEntry]=React.useState(''),[hint,setHint]=React.useState(''),[busy,setBusy]=React.useState(false)
      const [mode,setMode]=React.useState('manual')
      const button={display:'inline-flex',alignItems:'center',justifyContent:'center',border:0,
        padding:'10px 20px',borderRadius:22,...(!kit.Button?{background:'var(--dsw-alias-brand-primary,#0a59f7)',color:'#fff'}:{}),fontSize:15,fontWeight:600,
        width:'100%',minHeight:48,cursor:'pointer',textDecoration:'none',boxSizing:'border-box'}
      const prompt='请用 haplink 签名并安装下面链接中的最新稳定版未签名 HAP。加载 haplink 技能并按原任务等候回执，收到信任后自动继续，只在需要我登录、点信任或确认签装时提醒我。\n'
      const chooseMode=next=>{setEntry('');setHint('');setMode(next)}
      async function copyPrompt(){
        if(busy)return
        setBusy(true);setHint('')
        try{
          if(kit.writeClipboard){
            if(!await kit.writeClipboard(prompt))throw Error('copy')
          }else await navigator.clipboard.writeText(prompt)
          setHint('已复制。在新对话中粘贴，另起一行添加应用链接后发送。')
        }catch{setHint('请长按上方文字复制，再到对话中添加应用链接。')}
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
           manual?'选择本机文件或粘贴 GitHub 链接，核对应用后签名安装。无需配置模型。':'把应用链接发给 DeepSeek。已授权的应用可以无界面签装，需要本人处理的步骤会在会话里提醒。'),
         !manual&&h('div',{style:{fontSize:14,lineHeight:1.65,padding:'13px 16px',borderRadius:16,marginBottom:16,
           background:'var(--dsw-alias-bg-layer-2,#7771)',userSelect:'text',WebkitUserSelect:'text'}},prompt),
         hostButton({style:button,variant:'primary',type:'button',onClick:manual?start:copyPrompt,disabled:busy},
           manual?busy?'正在打开…':'打开手动签装':busy?'正在复制…':'复制签装提示词'),
         !manual&&h('p',{style:{fontSize:13,lineHeight:1.6,color:'var(--dsw-alias-label-secondary,inherit)'}},'在「我的 → 助手权限」按应用设置。记住华为登录不会自动开启助手权限。'),
         hint&&h('p',{role:'status'},hint),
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
      },({close:leave}={})=>h(Panel,{launch:typeof ctx.layout?.selectPanel==='function'?()=>{
        leave?.()
        ctx.layout.selectPanel(id)
      }:null}))),'haplink manual settings')
    }
    return {apply,inject:['slots','layout']}
  }
})
