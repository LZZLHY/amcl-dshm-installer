// 工作台通过 DSHM 的正式侧边栏和设置分区注册。只有用户打开时才启动本机页面。
window.__ModuleLoader__.load({
  id:'dsh-haplink',
  factory:require=>{
    const React=require('react'),h=React.createElement
    const id='haplink-manual'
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
        }).catch(()=>{if(!disposed)setNote('未能打开工作台。可重试或从「设置 → HapLink 快签」打开。')})
        .finally(()=>clearTimeout(timer))
        return ()=>{disposed=true;clearTimeout(timer);cancel.abort()}
      },[retry])
      React.useEffect(()=>{
        if(!url)return
        const timer=setTimeout(()=>setNote('嵌入式工作台暂未加载，请重试或使用系统浏览器。'),9000)
        const receive=event=>{
          if(event.origin!==new URL(url).origin||event.source!==frame.current?.contentWindow)return
          if(event.data==='haplink-ready'){clearTimeout(timer);setReady(true);setNote('')}
          if(event.data==='haplink-close')close()
        }
        window.addEventListener('message',receive)
        frame.current?.contentWindow?.postMessage('haplink-probe',new URL(url).origin)
        return ()=>{clearTimeout(timer);window.removeEventListener('message',receive)}
      },[url,close])
      const plain={display:'inline-flex',alignItems:'center',justifyContent:'center',gap:7,background:'transparent',
        color:'inherit',font:'inherit',padding:'0 12px',border:0,cursor:'pointer',height:44,minWidth:44}
      return h('div',{style:{height:'100%',width:'100%',display:'flex',flexDirection:'column',overflow:'hidden',minHeight:0}},
       !ready&&h('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',height:48,flexShrink:0,padding:'0 8px'}},
        h('button',{type:'button',style:plain,onClick:close,'aria-label':'返回 DSHM'},symbol('M14 5 7 12l7 7'),h('span',{style:{fontSize:14}},'返回')),
        h('span',{style:{fontSize:14,fontWeight:600}},'手动签装'),
        h('button',{style:plain,onClick:()=>setRetry(v=>v+1),'aria-label':'重新打开工作台'},symbol('M20 11a8 8 0 0 0-14-5L3 9M3 4v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5',18))),
       !ready&&h('section',{style:{textAlign:'center',padding:'18px',lineHeight:1.6}},
        h('p',{role:'status'},note),
        url&&h('a',{href:url,target:'_blank',rel:'noopener noreferrer',style:{color:'inherit',display:'inline-block',padding:10}},'用系统浏览器打开')),
       url&&h('iframe',{title:'HapLink 签装工作台',ref:frame,src:url,
        onLoad:()=>frame.current?.contentWindow?.postMessage('haplink-probe',new URL(url).origin),
        referrerPolicy:'no-referrer',style:{border:0,flex:'1 1 auto',width:'100%',minHeight:0,background:'transparent'}}))
    }
    function Panel(){
      const [entry,setEntry]=React.useState(''),[hint,setHint]=React.useState(''),[busy,setBusy]=React.useState(false)
      const button={display:'inline-flex',alignItems:'center',justifyContent:'center',border:0,
        padding:'12px 20px',borderRadius:16,background:'#2454d4',color:'#fff',fontSize:16,fontWeight:600,
        width:'100%',minHeight:48,cursor:'pointer',textDecoration:'none',boxSizing:'border-box'}
      async function start(){
        if(busy)return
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
      return h('section',{style:{padding:'18px 2px',maxWidth:490,lineHeight:1.6}},
        h('h2',{style:{margin:'0 0 6px',fontSize:21}},'HapLink 快签'),
        h('p',{style:{margin:'0 0 18px'}},'从手机或 GitHub 导入 HAP，签名、安装和检查更新。手动操作不调用模型。'),
        h('button',{style:button,onClick:start,disabled:busy},busy?'正在打开…':'打开手动签装'),
        hint&&h('p',{role:'status'},hint),
        entry&&h('a',{href:entry,target:'_blank',rel:'noopener noreferrer',style:{overflowWrap:'anywhere'}},entry),
        h('p',{style:{fontSize:14}},'也可以在对话中输入 /haplink 安装 AMCL，交给助手处理。'))
    }
    function apply(ctx){
      const close=()=>ctx.layout.selectPanel(null)
      ctx.effect(()=>ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:id},()=>h(Workspace,{close}))),
        'HapLink manual workspace')
      ctx.effect(()=>ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({
        name:'sidebar.panellist',id,order:2.5,label:()=>'HapLink 快签'
      },({size})=>symbol('m12 2 9 5v6M3 7v10l9 5 3-2m-3-8v6M3 7l9 5 9-5M3 7l9-5m4 15 2 2 4-5',size||20))),
        'HapLink sidebar')
      ctx.effect(()=>ctx.slots.inject('settings.section',()=>ctx.slots.register({
        name:'settings.section',id:'haplink-manual',order:54,label:()=>'HapLink 快签',locale:'settings.haplink'
      },Panel)),'HapLink manual settings')
    }
    return {apply,inject:['slots','layout']}
  }
})
