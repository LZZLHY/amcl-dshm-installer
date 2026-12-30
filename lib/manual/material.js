// 沿用宿主公开的颜色语义。只接收预定义颜色值，不接受外部样式或 URL。
// 在浏览器或旧版宿主无颜色消息时，回退到系统深浅色。
export const hostTheme=String.raw`
if(inside)window.addEventListener('message',event=>{
 if(event.origin!==deskParent||event.source!==window.parent||event.data?.kind!=='haplink-theme')return
 const colors=event.data.colors
 if(!colors||typeof colors!=='object')return
 const root=document.documentElement
 const rgb=value=>{
   if(typeof value!=='string'||value.length>55||!/^(?:#[\da-f]{3,8}|rgba?\([\d., %/]+\))$/i.test(value)||!CSS.supports('color',value))return null
   const ctx=document.createElement('canvas').getContext('2d')
   if(!ctx)return null
   ctx.fillStyle=value;ctx.fillRect(0,0,1,1)
   const [r,g,b,a]=ctx.getImageData(0,0,1,1).data
   if(a!==255)return null
   const l=[r,g,b].map(v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4)
   return {css:'rgb('+r+','+g+','+b+')',y:.2126*l[0]+.7152*l[1]+.0722*l[2]}
 }
 const contrast=(a,b)=>a&&b?(Math.max(a.y,b.y)+.05)/(Math.min(a.y,b.y)+.05):0
 const bg=rgb(colors.canvas),ink=rgb(colors.primary)
 if(contrast(bg,ink)<4.5)return
 root.dataset.tone=bg.y<ink.y?'dark':'light'
 root.style.setProperty('--bg',bg.css);root.style.setProperty('--ink',ink.css)
 const paper=rgb(colors.surface),text=rgb(colors.secondary),brand=rgb(colors.brand)
 for(const k of ['--paper','--mute','--teal','--blue'])root.style.removeProperty(k)
 const useSurface=contrast(paper,ink)>=4.5&&Math.abs(bg.y-paper.y)>.003
 if(useSurface)root.style.setProperty('--paper',paper.css)
 for(const [name,c]of [['--mute',text],['--teal',brand],['--blue',brand]]){
   if(contrast(c,bg)>=4.5&&(!useSurface||contrast(c,paper)>=4.5))root.style.setProperty(name,c.css)
 }
})
`
const day='--bg:#f2f3f5;--paper:#fff;--ink:#18191d;--mute:#61656b;--line:rgba(24,26,31,.105);--field:#f1f2f4;--teal:#0759d6;--blue:#0759d6;--accent:#0a59e8;--soft:#e9f1ff;--ice:#e7efff;--green:#067459;--leaf:#e1f5ec;--violet:#5847bd;--lilac:#eeeaff;--sun:#a34410;--lightSun:#fff0de;--selected:#fff;--selectedInk:#154fac;--glass:rgba(255,255,255,.86);--rim:rgba(255,255,255,.75);--dock-shadow:0 4px 18px #17253b12;--shadow:none;--floor:transparent;color-scheme:light'
const night='--bg:#111113;--paper:#1e1e21;--ink:#f6f6f8;--mute:#b1b2bb;--line:rgba(255,255,255,.108);--field:#29292e;--teal:#96bdff;--blue:#96bdff;--accent:#225bd4;--soft:#223653;--ice:#273954;--green:#69dcb5;--leaf:#163b31;--violet:#c4b8ff;--lilac:#35304d;--sun:#ffbf88;--lightSun:#492e1e;--selected:#38393e;--selectedInk:#f6f6fc;--glass:rgba(37,37,40,.87);--rim:rgba(255,255,255,.08);--dock-shadow:0 4px 20px #0003;--shadow:none;--floor:transparent;color-scheme:dark'

export const material=`:root,html[data-tone="light"]{${day}}
@media(prefers-color-scheme:dark){:root:not([data-tone]){${night}}}
html[data-tone="dark"]{${night}}
`+String.raw`
:root{--surface-radius:22px;--row-radius:14px;--action-radius:25px;--action-size:48px;font-variant-numeric:tabular-nums}
html{background:var(--bg)}
body{font-family:"HarmonyOS Sans SC","HarmonyOS Sans","PingFang SC",system-ui,"Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
h1,h2,h3,.name{text-wrap:balance}
p,small{text-wrap:pretty}
button,.action,a.action{font-family:inherit;border-radius:var(--action-radius);font-weight:580;min-height:var(--action-size);-webkit-tap-highlight-color:transparent}
button:disabled{cursor:default}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--teal);outline-offset:3px}
button[aria-busy=true]{cursor:progress}
#heading,.embedded #back.exit+#heading{font-weight:680;font-size:25px;letter-spacing:-.5px}
#portButton,#topAction{font-size:14px;gap:8px}
#portButton{color:var(--ink);background:var(--paper);font-weight:520}
#portButton.live{background:var(--leaf);color:var(--green)}
#portButton svg:first-child{color:var(--teal)}
#portButton.live svg:first-child{color:var(--green)}
#portPanel,article,.panel{border-radius:var(--surface-radius);box-shadow:none}
#portPanel{border:0}
#box .inbox,.embedded #box .inbox{background:var(--paper);color:var(--ink);border-radius:var(--surface-radius);padding:20px;box-shadow:none}
#box .inbox .pair{justify-content:flex-start;align-items:center;gap:14px}
#box .inbox .pair>div{min-width:0}
#box .inbox h2{font-size:21px;line-height:1.4;color:var(--ink);font-weight:650;letter-spacing:-.4px;margin:0 0 3px}
#box .inbox p{font-size:14px;color:var(--mute);line-height:1.5}
#box .inbox .pair>svg{order:-1;color:var(--teal);width:52px;height:52px;stroke-width:1.65;background:var(--ice);border-radius:17px;padding:11px}
#box .inbox .sources{gap:10px;margin-top:19px}
#box .inbox .sources button{border:0;min-height:48px;font-size:15px;gap:7px;border-radius:24px;font-weight:600;box-shadow:none;forced-color-adjust:auto}
#box .inbox .sources button:first-child{background:var(--accent);color:#fff;color-scheme:inherit}
#box .inbox .sources button+button{background:var(--soft);color:var(--teal)}
#box .filters{gap:0;border-radius:24px;padding:3px;background:var(--field);margin:4px 0 14px}
#box .filters button{min-width:0;min-height:44px;flex:1;display:flex;padding:0 1px;border-radius:22px}
#box .filters button>span{width:100%;justify-content:center;min-height:40px;background:transparent;font-weight:500;padding:7px 5px;border-radius:21px;font-size:14px}
#box .filters button[aria-pressed=true]>span{color:var(--selectedInk);background:var(--selected);font-weight:640;box-shadow:0 1px 5px #11172611}
.itemRow .name{font-weight:600;letter-spacing:0;text-wrap:pretty}
#box .itemRow span.chip{font-size:12px;font-weight:550;padding:4px 9px;white-space:nowrap}
#box .itemRow .badge,#box .tile{border-radius:31%}
#box .group>.row .grow,#box .group>.itemRow .grow,.profileRow .grow{min-width:0}
#box .itemRow>svg,#box .row>svg,.profileRow>svg{opacity:.68}
#box .itemRow,#box .group .row{gap:12px}
#box .fileArea .secondary,#box .fileArea .text{font-weight:550}
#box .profileCard{padding:17px 18px 10px}
#box .profileRow{display:flex;align-items:center;justify-content:flex-start;gap:14px;background:none;color:var(--ink);text-align:left;margin:0 0 8px;padding:0;min-height:68px;letter-spacing:0;border-radius:16px}
#box .profileRow b{font-weight:640;font-size:17px}
.profileRow .grow,.keepLogin .grow{display:flex;flex:1;flex-direction:column;align-items:flex-start;gap:3px}
.profileRow small{margin:0;text-align:left;font-weight:460}
.profileCard .accountSymbol{display:grid;place-items:center;width:54px;height:54px;min-width:54px;background:var(--ice);color:var(--teal);border-radius:50%}
.profileCard .connectedText{color:var(--green)}
.profileCard .loginUntil{padding:12px 0 4px;margin:0;border-top:1px solid var(--line);font-variant-numeric:tabular-nums}
.profileCard .logout{background:none;color:var(--mute);font-size:14px;margin:3px 0 0;padding:8px 6px}
.profileCard .subtle{margin:10px 0 6px}
#box .keepLogin{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:17px;background:var(--field);margin:12px 0 0;color:var(--ink);cursor:pointer;min-height:60px}
#box .keepLogin b{font-size:15px;font-weight:610}
#box .keepLogin small{margin:0;font-size:13px;line-height:1.55;font-weight:440}
#box input.toggle{appearance:none;-webkit-appearance:none;display:block;position:relative;overflow:visible;flex:0 0 44px;min-width:44px;width:44px;height:26px;min-height:26px;padding:0;margin:0;border:0;border-radius:14px;box-shadow:none;background:#868a9366;cursor:pointer;accent-color:var(--accent)}
#box input.toggle:before{content:"";display:block;position:absolute;inset:3px auto auto 3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 4px #090a0e30}
#box input.toggle:checked{background:var(--accent)}
#box input.toggle:checked:before{transform:translateX(18px)}
#box .loginDetail{padding:0 5px;margin:0 0 6px;background:transparent;border:0}
#box .loginDetail summary{min-height:44px;font-weight:500;font-size:13px;color:var(--teal)}
#box .loginDetail small{padding:4px 0 12px;margin:0;line-height:1.6}
#box .choiceBar>button{min-height:50px;border-radius:25px}
#box .selectorLine,#box .preference,#box .approvalIntro{border-radius:16px}
#box .timing{display:flex;align-items:center;gap:6px;padding:12px 14px;font-weight:550;letter-spacing:0}
#box .recovery{margin-top:0;padding:4px 0 0}
#box .recovery p{font-size:15px;line-height:1.65}
#deskPopup{border-radius:26px;overscroll-behavior:contain}
#deskPopup .inside button.destructive{background:#bd3d30;color:#fff}
#deskPopup .inside .sources{margin-top:18px}
#dock .bar{isolation:isolate;background:var(--paper);border:1px solid var(--rim);border-radius:36px;box-shadow:var(--dock-shadow)}
#dock .bar button[aria-current=page]{background:var(--soft);color:var(--teal)}
#dock .bar button{font-weight:550}
#dock .bar button,#box .itemRow,#box .row,button.text{transition:none}
#back.exit+#heading{letter-spacing:-.65px}
#box .focusCard .name,#box .summaryCard b{font-weight:620}
@supports(backdrop-filter:blur(15px)){
 #dock .bar,dialog#deskPopup[open],#box.confirmLayout.reviewCompact .choiceBar{background:var(--glass);backdrop-filter:saturate(140%) blur(24px);-webkit-backdrop-filter:saturate(140%) blur(24px)}
}
@media(min-width:760px){
 main.docked header,.embedded main.docked header,main.docked #dock,.embedded main.docked #dock{margin-bottom:24px}
 #dock .bar{border-radius:28px;height:54px;gap:4px;padding:4px}
 #dock .bar button{min-height:44px;height:44px;border-radius:22px;gap:8px;font-weight:560}
 #dock .bar button[aria-current=page]{color:var(--teal);background:var(--soft)}
 #box .inbox,.embedded #box .inbox{padding:24px}
 #box .inbox .pair>svg{width:56px;height:56px;padding:12px}
 #box .inbox .sources{margin-top:25px}
 #box .fileArea .major{margin:0 4px 8px}
 #box .fileArea .major h2{font-size:20px;font-weight:650}
 #box .wideTools{margin-top:16px}
 #box .wideTools .helper,#box .wideHelp{padding:0 6px;margin:16px 0}
 #box.columns.settingsLayout{grid-template-columns:minmax(0,.9fr) minmax(0,1.15fr)}
 #box .fileArea .filters{max-width:100%;margin-bottom:16px}
 #box.columns .actionPane>.keepLogin:first-child{margin-top:0}
 #box.columns .actionPane>.recovery{background:none}
 #box.columns .actionPane .recovery .secondary{background:var(--field)}
}
@media(max-width:759px){
 html:not(.embedded) main.docked{padding-bottom:0}
 #box.confirmLayout.reviewCompact .actionPane{display:block;min-width:0}
 #box.confirmLayout.reviewCompact .choiceBar{
   position:sticky;z-index:2;bottom:max(env(safe-area-inset-bottom),6px);padding:8px;
   border:1px solid var(--rim);border-radius:31px;background:var(--glass);box-shadow:var(--dock-shadow)
 }
 #box.confirmLayout.reviewCompact .choiceBar button:first-child{margin:0}
 #box.confirmLayout.reviewCompact .choiceBar button+button{margin-top:6px}
 #box.confirmLayout.reviewCompact .choiceBar button{min-height:46px}
 #box.confirmLayout.reviewCompact .choiceBar button.subtle{background:transparent;color:var(--teal)}
 #box.confirmLayout :is(input,summary,select){scroll-margin-bottom:145px}
 #box .keepLogin{padding:12px 13px}
 #dock,.embedded #dock{padding:14px 3px max(10px,env(safe-area-inset-bottom));margin:0 auto;width:min(100%,460px)}
 #dock .bar{height:64px;padding:4px}
 #dock .bar button{font-size:12px;line-height:1.2}
 #box .recovery{padding:16px}
 #box .fileArea .major{margin-top:14px}
 #box .group>.row,#box .group>.itemRow{min-height:70px}
 .columns .infoPane,.columns .actionPane{min-width:0}
}
@media(max-width:359px){
 #box .inbox,.embedded #box .inbox{padding:16px}
 #box .inbox .pair{gap:10px}
 #box .inbox .pair>svg{width:44px;height:44px;padding:9px}
 #box .inbox .sources{gap:8px}
 #box .inbox .sources button{gap:5px;font-size:14px}
 #box .inbox p{font-size:13px}
 #box .itemRow span.chip{font-size:11px;padding-inline:7px}
 #box .itemRow{gap:8px}
 #box .keepLogin{padding:12px}
 #portButton{padding-inline:9px;font-size:12px}
}
@media(prefers-reduced-motion:no-preference){
 button:not(.row):not(.itemRow),a.action,input.toggle:before{transition:transform .16s cubic-bezier(.23,1,.32,1),opacity .16s}
 button:not(.row):not(.itemRow):not(:disabled):active,a.action:active{transform:scale(.975)}
 #deskPopup[open]{animation:openSurface .19s cubic-bezier(.23,1,.32,1)}
 @keyframes openSurface{from{opacity:0;transform:translateY(9px) scale(.985)}}
}
@media(hover:hover){#box .itemRow:hover,#box .row:hover{background:var(--field)}button:not(:disabled):hover{filter:brightness(.975)}}
@media(min-width:760px){#box.confirmLayout.reviewCompact .choiceBar{background:none;backdrop-filter:none}}
@media(max-height:525px){#box.confirmLayout.reviewCompact .choiceBar{position:static;background:none;backdrop-filter:none;box-shadow:none;border:0}}
@media(prefers-reduced-transparency:reduce){#dock .bar,dialog#deskPopup[open],#box.confirmLayout.reviewCompact .choiceBar{background:var(--paper);backdrop-filter:none}}
@media(forced-colors:active){#box input.toggle{appearance:auto}#box input.toggle:before{display:none}button{outline:1px solid ButtonText}}

/* 安装包、应用、权限与核对页共用应用标识，不在列表里猜测品牌配色。 */
.badge.appArt,#box .itemRow .badge.appArt{position:relative;isolation:isolate;flex:none;overflow:hidden;align-self:center;border-radius:27%;background:var(--ice);color:var(--teal);width:48px;height:48px}
.badge.appArt.large{width:56px;height:56px}
.badge.appArt.ready,#box .itemRow .badge.appArt.ready{background:transparent}
.appArt img{display:block;width:100%;height:100%;object-fit:contain}
.appArt.ready::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px #80808014;pointer-events:none}
.app.summaryApp{align-items:center;gap:14px}
.appLabel{display:flex;flex-direction:column;justify-content:center;gap:3px}
.appLabel .name,.itemRow .name{line-height:1.32;text-wrap:wrap;overflow-wrap:anywhere;unicode-bidi:plaintext}
#box .itemRow .appLabel,.fileChoice .appLabel{gap:3px}
#box .itemRow .appLabel small,.appLabel small,#deskPopup .appLabel small{display:block;font-size:13px;line-height:1.4;margin:0;color:var(--mute);font-weight:420}
#box .itemRow .appLabel .bundleLabel,.appLabel .bundleLabel{font-size:12px;letter-spacing:.05px}
.bundleLabel:not(.wrap),small.filename{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.appLabel .wrap{overflow-wrap:anywhere;text-wrap:balance;word-break:break-all;user-select:text;-webkit-user-select:text}
.summaryApp .appLabel .name{user-select:text;-webkit-user-select:text}
.summaryApp .copyName{min-width:44px;width:44px;min-height:44px;height:44px;border-radius:50%;margin:0;flex:none;color:var(--teal);background:transparent;padding:0}
.summaryApp .copyName:active{background:var(--soft)}
.summaryApp:has(.copyName){gap:12px}
#box .summaryApp .copyStatus,#deskPopup .summaryApp .copyStatus{font-size:12px;color:var(--teal)}
.appLabel .copyStatus:empty,#box .appLabel .copyStatus:empty,#deskPopup .appLabel .copyStatus:empty{display:none}
#deskPopup .diagnosticRows .fileTag,#box .picks .fileTag{font-size:12px;line-height:1.45;color:var(--mute);text-wrap:balance}
#deskPopup .diagnosticRows .itemRow{padding:13px 0}
#deskPopup .diagnosticRows .itemRow .chip{padding-inline:8px}
@media(max-width:420px){.summaryApp:has(.copyName){gap:9px}.summaryApp .appLabel .wrap{font-size:12px}}
@media(max-width:360px){.summaryApp .badge.appArt.large{width:43px;height:43px}#deskPopup .diagnosticRows .itemRow>svg{display:none}}
#box .fileArea .major{margin-bottom:5px}
.fileArea .major{justify-content:flex-start;gap:10px}
.fileArea .major .totalApps{font-size:13px;white-space:nowrap;margin:2px 0 0}
.listTools{display:flex;gap:2px;align-items:center;margin-left:auto;margin-right:-8px}
#box .toolAction{margin:0;min-height:44px;width:44px;max-width:44px;height:44px;padding:0;display:grid;place-items:center;color:var(--ink);background:transparent;border-radius:22px}
#box .toolAction:active,#box .toolAction[aria-expanded=true]{color:var(--teal);background:var(--soft)}
.toolAction[aria-busy=true] svg{animation:spin 1s linear infinite}
.catalogSearch{display:flex;align-items:center;gap:6px;color:var(--mute);background:var(--paper);border-radius:24px;padding-left:15px;margin:7px 0 10px}
.catalogSearch input{min-width:0;min-height:46px;margin:0;flex:1;background:transparent;padding:8px 2px;border:none;outline:none;appearance:none;-webkit-appearance:none}
.catalogSearch:focus-within{box-shadow:0 0 0 1.5px var(--blue)}
#box .catalogSearch button.text{margin:0;flex:none;min-width:54px;color:var(--teal);padding:6px 13px}
#box .libraryRows{padding:1px 16px}
#box .libraryRows .itemRow,#box .appGrid .itemRow{min-height:92px;padding:13px 0;gap:12px}
#box .itemRow .chip,#deskPopup .itemRow .chip{flex:none}
#box .libraryRows .itemRow>svg,#box .appGrid .itemRow>svg{margin-left:-5px}
#box .itemRow:active,#box .fileChoice:active,#deskPopup .itemRow:active,.group .row:active{opacity:.72}
#box .itemRow,#box .row,#deskPopup .itemRow{transform:none}
#box .fileArea>button.secondary{margin-top:14px;background:var(--paper);color:var(--teal)}
#deskPopup .groupTitle{margin:18px 0 8px;font-size:15px;font-weight:600}
#deskPopup .copyRows{padding:0 12px;background:var(--field);border-radius:17px}
#deskPopup .copyRow{padding:12px 0;min-height:76px;gap:10px}
#deskPopup .copyRow .tile{width:36px;height:36px;border-radius:12px}
#deskPopup .copyRow .fileTag{font-size:12px;font-variant-numeric:tabular-nums}
#deskPopup .summaryApp{margin:14px 0}
#deskPopup .summaryApp .badge{width:48px;height:48px}
#deskPopup .summaryApp .name{font-size:17px}
#deskPopup .copyRows .chip{padding:4px 8px}
#deskPopup .copyRow small{font-size:12px;line-height:1.45}
#deskPopup .copyRow .grow{gap:0}
#deskPopup .helper,.fileSelection>.helper{margin:8px 2px 14px}
#box .fileChoice{margin:0;padding:13px 0;min-height:86px;display:flex;gap:12px;align-items:center;cursor:pointer}
#box .fileChoice+.fileChoice{border-top:1px solid var(--line)}
.fileChoice:has(input:checked) .name{color:var(--teal)}
.fileSelection .choiceBar{padding:10px 0 2px;margin-top:10px}
#box .optionList{background:var(--field);border-radius:18px;margin-block:16px;box-shadow:none}
#box .optionList .name{font-size:15px}
#box .optionList .itemRow{min-height:72px}
#box .optionList .itemRow:not(:disabled):hover{background:transparent}
#box .fileChoice .filename{font-size:12px}
#box .fileSelection input,#box .fileChoice input{margin-left:auto}
#box .fileChoice input[type=checkbox]{appearance:none;-webkit-appearance:none;border-radius:50%;height:23px;min-height:23px;width:23px;border:1.5px solid var(--mute);background:none;display:grid;place-content:center}
#box .fileChoice input:checked{background:var(--accent);border-color:var(--accent)}
.fileChoice input:checked:after{content:"";width:10px;height:5px;border:solid #fff;border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
input[type=file]{padding:5px 9px 5px 5px;border-radius:14px;overflow:hidden;font-size:13px;color:var(--mute)}
input[type=file]::file-selector-button{font:inherit;font-size:14px;font-weight:550;border:0;color:var(--teal);background:var(--paper);border-radius:12px;min-height:42px;padding:0 13px;margin-right:10px}
#box .resultApp{margin:0}
#box .resultApp .app{margin:0}
.exportTitle{display:flex;align-items:center;gap:10px;padding:0 0 14px;margin-bottom:14px;border-bottom:1px solid var(--line)}
.exportTitle .tile{width:32px;height:32px;border-radius:18px}
.exportTitle h2{font-size:18px;margin:0}
#box .focusCard .app+.app{border-top:1px solid var(--line);padding-top:14px}
#box.exportView .selectorLine{margin:14px 0 16px}
#box .focusCard .eyebrow{margin:0 0 13px;color:var(--teal);letter-spacing:0}
#box .focusCard .source{color:var(--mute);font-size:14px}
#box .focusCard .source span{min-width:0;text-wrap:balance}
#box .approvalIntro{line-height:1.6}
#box.guidedApproval .tip{margin-block:12px}
#box .consentRow input[type=checkbox],#box .selectorLine input[type=checkbox],#box .keepTeam input[type=checkbox],#portPanel input[type=checkbox],#deskPopup .consentRow input[type=checkbox]{appearance:none;-webkit-appearance:none;display:grid;place-content:center;border:1.5px solid var(--mute);border-radius:6px;background:transparent}
#box .consentRow input[type=checkbox]:checked,#box .selectorLine input[type=checkbox]:checked,#box .keepTeam input[type=checkbox]:checked,#portPanel input[type=checkbox]:checked,#deskPopup .consentRow input[type=checkbox]:checked{background:var(--accent);border-color:var(--accent)}
:is(.consentRow,.selectorLine,.keepTeam,#portPanel) input[type=checkbox]:checked::after{content:"";width:10px;height:5px;border:solid white;border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
@media(forced-colors:active){:is(#box,#deskPopup,#portPanel) input[type=checkbox]{appearance:auto!important}}
@media(min-width:760px){
 #box.columns.exportLayout .actionPane{padding:20px;border-radius:var(--surface-radius);background:var(--paper)}
 #box.columns.exportLayout .selectorLine{background:var(--field);margin-top:0}
}
@media(max-width:759px){
 #deskPopup{width:100%;max-width:100%;max-height:90dvh;margin:auto 0 0;border-radius:26px 26px 0 0}
 #deskPopup .inside{padding-bottom:max(20px,env(safe-area-inset-bottom))}
 dialog#deskPopup[open]{background:var(--paper)}
 #deskPopup .inside>.pair:first-child{position:sticky;top:0;background:var(--paper);margin:-16px -22px 12px;padding:12px 22px 10px;z-index:2;border-radius:24px 24px 0 0}
 #deskPopup .inside{padding-top:16px}
}
@media(max-width:420px){#deskPopup .inside>.pair:first-child{margin-inline:-16px;padding-inline:16px}}
@media(min-width:530px) and (max-width:759px){#deskPopup{width:calc(100% - 32px);max-width:508px;margin-inline:auto}}
@media(max-height:500px){#deskPopup{max-height:96dvh}}
#box .resultApp{padding:18px;margin-bottom:14px}
#box .trustCard{padding:18px}
#box .trustCard .pair{gap:10px;flex-wrap:wrap}
#box .trustCard .progressTitle{font-size:18px;font-weight:620}
.trustCard p{font-size:15px;line-height:1.6;color:var(--mute);margin:12px 0 0}
.elapsedClock{display:inline-flex;align-items:center;gap:7px;color:var(--blue);white-space:nowrap}
.elapsedClock .time{font-size:18px;font-weight:600;margin:0;color:inherit;font-variant-numeric:tabular-nums}
.elapsedClock .spin{width:16px;height:16px}
#box.trustLayout .stage b{margin-bottom:3px}
#box.trustLayout .track{margin-block:14px 0}
#box.trustLayout #trustHelp{margin:0}
#box.trustLayout #trustHelp summary{font-size:14px;color:var(--mute)}
#box.trustLayout #trustHelp button{margin-top:12px}
@media(min-width:760px){#box.trustLayout .track{margin-top:0}}
@media(max-width:420px){
 #deskPopup .inside{padding-inline:16px}
 #deskPopup .copyRow{padding-block:10px;gap:9px}
 #deskPopup .copyRow .tile{width:32px;height:32px}
 #deskPopup .copyRows .chip{font-size:11px;padding:4px 7px}
 #deskPopup .copyRow>svg{display:none}
 #box .libraryRows,#box .picks{padding-inline:13px}
 #box .libraryRows .itemRow,#box .appGrid .itemRow{gap:9px;min-height:88px}
 #box .itemRow .badge.appArt,.fileChoice .badge.appArt{width:44px;height:44px}
 #box .itemRow span.chip{padding:4px 8px}
 #box .libraryRows .itemRow>svg{margin-left:-7px}
 .itemRow .appLabel .itemMeta{font-variant-numeric:tabular-nums}
}
@media(max-width:359px){
 #box .filters button>span{font-size:13px;letter-spacing:-.3px;padding-inline:2px}
 #box .itemRow .badge.appArt,.fileChoice .badge.appArt{height:38px;width:38px}
 #box .libraryRows .itemRow>svg,#box .appGrid .itemRow>svg,#deskPopup .copyRow>svg{display:none}
 #box .itemRow .appLabel small{font-size:12px}
 #deskPopup .copyRow .tile{display:none}
 #box .itemRow .chip{font-size:11px;padding-inline:7px}
}
@media(min-width:760px){
 #box .libraryRows .itemRow{min-height:94px;padding-block:14px}
 #box .itemRow .appLabel .name{font-size:17px}
 .itemRow .appLabel .bundleLabel{font-variant-numeric:tabular-nums}
 #box .fileArea .major{margin:0 0 6px}
 #box.fileSelection{max-width:670px;margin-inline:auto}
}
@media(prefers-reduced-motion:reduce){.toolAction[aria-busy=true] svg{animation:none}}
@media(forced-colors:active){#box .fileChoice input[type=checkbox]{appearance:auto}}
`
