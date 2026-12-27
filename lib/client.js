// DSHM Web 客户端的可选设置分区，只在用户点击时请求本机入口。
window.__ModuleLoader__.load({
  id:'dsh-haplink',
  factory:require=>{
    const React=require('react'),h=React.createElement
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
      ctx.effect(()=>ctx.slots.inject('settings.section',()=>ctx.slots.register({
        name:'settings.section',id:'haplink-manual',order:54,label:()=>'HapLink 快签',locale:'settings.haplink'
      },Panel)),'HapLink manual settings')
    }
    return {apply,inject:['slots']}
  }
})
