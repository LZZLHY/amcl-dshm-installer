// 只使用宿主公开的空回跳 URI。地址、账号、页面所有权以及授权响应都不进入深链。
export function providerReturn(nonce,accepted=true){
  if(!/^[0-9a-f]{32}$/.test(nonce))throw Error('callback')
  const title=accepted?'已收到华为授权':'本次授权请求已结束'
  const body=accepted?'正在返回 DSHM。系统询问是否打开应用时，请确认打开 DeepSeek Harness。原工作台会继续核验账号和团队。':
    '此页面不能再提交授权。请回到 DSHM，在原工作台重新发起登录。若工作台已关闭，从侧边栏重新打开 haplink。'
  const jump=accepted?`<script nonce="${nonce}">setTimeout(function(){if(document.visibilityState==='visible'){try{location.replace('dsh://open')}catch{}}},360)</script>`:''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><title>haplink</title><style>
  :root{color-scheme:light dark;--base:#f1f3f5;--panel:#fff;--ink:#19212c;--sub:#546174;--brand:#0a59e8;--symbol:#106a51;--tint:#e2f7ef}
  @media(prefers-color-scheme:dark){:root{--base:#101012;--panel:#222226;--ink:#fafafd;--sub:#bdc4cd;--brand:#225ad4;--symbol:#76e6bb;--tint:#143e32}}
  *{box-sizing:border-box}body{margin:0;font:16px/1.6 "HarmonyOS Sans SC",system-ui,sans-serif;background:var(--base);color:var(--ink);padding:20px}
  main{max-width:450px;margin:clamp(18px,10vh,124px) auto;padding:26px;background:var(--panel);border-radius:26px}
  span{display:grid;place-content:center;width:48px;height:48px;background:var(--tint);color:var(--symbol);border-radius:50%}
  h1{margin:16px 0 6px;font-size:23px;line-height:1.4}small,p{color:var(--sub);font-size:15px}small{display:block;margin-top:14px;font-size:13px;text-align:center}
  a{display:block;text-align:center;color:white;background:var(--brand);padding:12px 18px;border-radius:25px;text-decoration:none;font-weight:620;margin-top:22px}
  </style></head><body><main><span><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${accepted?'M4 12l5 5L20 6':'M12 6v6l4 3M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0'}"/></svg></span>
  <h1>${title}</h1><p>${body}</p><a href="dsh://open" rel="noreferrer">返回 DSHM</a><small>${accepted?'若没有自动跳转，请点上方按钮或切回 DSHM。':'请勿刷新此页面或转发地址。'}</small></main>${jump}</body></html>`
}
