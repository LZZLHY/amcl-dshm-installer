// 内嵌样式与静态图标，无字体或网络依赖。
export const style=String.raw`*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,"HarmonyOS Sans SC",sans-serif;-webkit-tap-highlight-color:transparent}
main{max-width:570px;padding:max(12px,env(safe-area-inset-top)) 18px max(24px,env(safe-area-inset-bottom));margin:auto}
header,.row,.app,.pair,.brand,.topline,.meter-caption{display:flex;align-items:center;gap:12px}
header,.pair,.topline,.meter-caption{justify-content:space-between}
header{min-height:52px;margin-bottom:15px}
svg{display:block;flex:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
h1,h2,h3,p,small,summary,label,.break,button,a,.name,div,select{overflow-wrap:anywhere}
h1{font-size:27px;line-height:1.32;letter-spacing:-.65px;margin:0 0 8px}
h2{font-size:20px;line-height:1.4;margin:0 0 12px;letter-spacing:-.35px}
h3,.section{font-size:14px;font-weight:600;color:var(--mute);margin:19px 4px 8px}
p{font-size:15px;margin:8px 0 11px}
small,footer{display:block;font-size:13px;line-height:1.55;color:var(--mute)}
small:empty{display:none}
p:last-child,small:last-child{margin-bottom:0}
article,.panel,#resumeHelp{background:var(--paper);border:1px solid var(--line);border-radius:21px;padding:19px;box-shadow:var(--shadow)}
article.flat{background:none;border:0;padding:0;box-shadow:none}
.intro{margin:4px 1px 18px}
.intro p{color:var(--mute);margin:0}
ol{list-style:none;padding:0;display:flex;gap:0;margin:0 1px 17px}
li{display:flex;align-items:center;gap:6px;color:var(--mute);font-size:13px;white-space:nowrap}
li+li{flex:1}
li+li:before{content:"";height:2px;border-radius:2px;background:var(--line);flex:1;margin:0 6px 0 11px}
li span{border:1px solid var(--line);border-radius:50%;background:var(--paper);width:23px;height:23px;display:grid;place-items:center;font-size:12px;font-variant-numeric:tabular-nums}
li.on{color:var(--teal);font-weight:650}li.on span,li.on:before{background:var(--accent);border-color:transparent;color:white}
button,select,input,a.action{font:inherit;line-height:1.4;min-height:48px;border-radius:14px;width:100%;padding:12px 14px;margin:10px 0 0;border:1px solid var(--line);max-width:100%}
input,select{color:var(--ink);background:var(--field);display:block}
input::placeholder{color:var(--mute);opacity:.87}
input[type=file]{font-size:14px}
:focus-visible{outline:3px solid var(--teal);outline-offset:2px}
button,a.action{cursor:pointer;border:0;background:var(--accent);color:#fff;font-weight:620;display:flex;align-items:center;justify-content:center;gap:8px;transition:background .15s,transform .15s;text-align:center;text-decoration:none}
button:active,a.action:active{transform:scale(.984)}
button:disabled{opacity:.56;cursor:default}
button.secondary{background:transparent;color:var(--teal);font-size:15px}
button.subtle{background:var(--soft);color:var(--teal)}
button.text{width:auto;min-height:44px;margin:0;padding:8px;color:var(--teal);font-size:14px;background:none}
#portButton{width:auto;padding:0 2px 0 9px;border-radius:16px;font-size:13px;color:var(--mute);margin:0;min-height:44px;background:transparent;gap:6px;font-weight:550}
#portButton.live{color:var(--teal)}
#portButton:disabled{opacity:1;cursor:default}
#portButton:disabled .chevron{display:none}
#portPanel{margin:0 0 15px}
#portPanel p{margin:0 0 12px}
#portPanel label{font-weight:600}
#portPanel .pair{align-items:stretch}
#portPanel .pair button{white-space:nowrap;width:auto}
#portNumber{min-width:0}
label{font-size:15px;display:block;margin:10px 0}
label:has(input[type=checkbox]){min-height:44px;display:flex;align-items:center;gap:10px;line-height:1.48;margin:7px 0}
input[type=checkbox]{accent-color:var(--accent);flex:none;width:21px;height:21px;padding:0;min-height:21px;margin:0}
.file{padding:12px;border:1px solid var(--line);border-radius:14px}
.file:has(:checked){background:var(--soft);border-color:var(--teal)}
.warn{color:var(--warn)}
p.warn,.notice{background:var(--amber);padding:12px 13px;border-radius:13px;font-size:14px}
.notice{background:var(--soft);color:var(--teal)}
.item{padding:11px 0;border-bottom:1px solid var(--line);font-size:15px}
.break{word-break:break-all;font-family:ui-monospace,monospace;font-size:12px;margin:8px 0}
.app{align-items:flex-start;margin:12px 0 15px;padding:0}
.badge,.tile,.outcome{display:grid;place-items:center;flex:none;color:var(--teal);background:var(--soft);border-radius:15px;height:50px;width:50px}
.badge{font-size:21px;font-weight:720;letter-spacing:-.5px}
.tile{border-radius:13px;width:40px;height:40px}
.ice{color:var(--blue);background:var(--ice)}
.lilac{color:var(--violet);background:var(--lilac)}
.name{font-size:19px;line-height:1.3;font-weight:680}
.app small{margin-top:3px;line-height:1.4}
.grow{flex:1;min-width:0;text-align:left}
.source,.muted{font-size:14px;color:var(--mute)}
.source{border-radius:13px;padding:11px 13px;background:var(--field);margin:8px 0;display:flex;gap:8px;align-items:center}
.row{width:100%;padding:13px 0;margin:0;color:var(--ink);background:none;border-radius:0;font-size:16px;font-weight:600}
.row+.row,.row+.app,.entry+.entry{border-top:1px solid var(--line)}
.row small{font-weight:400;margin-top:3px}
.row>svg{color:var(--mute)}
.group{padding:2px 17px}
.entry{padding:15px 0}
.entry .app{margin:0}
.entry button{margin-top:12px}
.chip{display:inline-block;background:var(--soft);color:var(--teal);padding:4px 9px;font-size:12px;font-weight:580;border-radius:9px;white-space:nowrap}
.chip.warn{background:var(--amber);color:var(--warn)}
details{margin:12px 0 4px;border-top:1px solid var(--line)}
summary{min-height:46px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;color:var(--mute);font-size:14px;gap:12px;list-style:none}
summary::-webkit-details-marker{display:none}
summary:after{content:"";width:7px;height:7px;transform:rotate(45deg);border-right:1.7px solid currentColor;border-bottom:1.7px solid currentColor;flex:none;margin:0 6px 3px}
details[open]>summary:after{transform:rotate(225deg);margin-top:6px}
details small{margin-bottom:9px}
.eyebrow{font-size:13px;font-weight:580;color:var(--teal);margin:0 0 8px}
#resumeHelp{margin:13px 0;padding:16px}
#resumeText{font-size:14px;margin:0 0 4px}
#cancel{min-height:44px;color:var(--mute);margin:13px auto 3px;font-weight:500;width:auto;padding:9px 22px;font-size:14px}
footer{text-align:center;font-size:12px;padding:0 7px}
.outcome{width:52px;height:52px;margin:2px 0 16px;border-radius:17px}
.outcome.wait{background:var(--amber);color:var(--warn)}
.status{margin:4px 0 15px;font-weight:600;color:var(--teal);font-size:14px;display:flex;align-items:center;gap:9px}
.spin{display:inline-block;width:17px;height:17px;border:2px solid var(--line);border-top-color:var(--teal);border-radius:50%;animation:spin .85s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
progress{border:0;display:block;width:100%;height:8px;border-radius:9px;overflow:hidden;accent-color:var(--accent);background:var(--line);margin:14px 0 8px}
progress::-webkit-progress-bar{background:var(--line)}
progress::-webkit-progress-value{background:var(--accent);border-radius:9px}
.meter-caption{color:var(--mute);font-size:13px;font-variant-numeric:tabular-nums}
.tip{margin:14px 0 3px}
.time{font-variant-numeric:tabular-nums;color:var(--mute);font-size:13px;font-weight:500}
@media(max-width:360px){main{padding-inline:12px}article,.panel{padding:15px}.group{padding:2px 14px}li{font-size:12px}li+li:before{margin:0 2px 0 7px}.brand em{display:none}.name{font-size:17px}header{margin-bottom:10px}h1{font-size:25px}.badge{height:43px;width:43px}#portButton{font-size:12px}}
@media(min-width:700px){main{padding-top:40px}article,.panel{padding:24px}.group{padding:3px 22px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
:root{--bg:#f4f6fa;--paper:#fff;--ink:#121d33;--mute:#657189;--line:#e8edf4;--teal:#2354d4;--accent:#2354d4;--soft:#e9efff;--field:#f3f5fa;--blue:#2354d4;--ice:#e6eeff;--green:#087450;--leaf:#e0f6ec;--violet:#6337bf;--lilac:#eee8ff;--sun:#a1491a;--lightSun:#ffebdc;--shadow:0 2px 10px #263d6b04;--selected:#16223b;--selectedInk:#fff;--floor:linear-gradient(transparent,#f4f6fa 33%)}
@media(prefers-color-scheme:dark){:root{--bg:#10151e;--paper:#1a2230;--ink:#edf2ff;--mute:#abb8d1;--line:#2b3548;--field:#141d2c;--teal:#a3bdff;--accent:#325fd3;--soft:#25395c;--blue:#aac3ff;--ice:#263e65;--green:#76e0b6;--leaf:#163c33;--violet:#c9adff;--lilac:#372c50;--sun:#ffbb8e;--lightSun:#482d1c;--shadow:none;--selected:#d9e4ff;--selectedInk:#142237;--floor:linear-gradient(transparent,#10151e 33%)}}
html{scroll-padding:24px 0 124px}
body{min-height:100vh;overscroll-behavior-x:none;font-family:"HarmonyOS Sans SC",system-ui,"Microsoft YaHei",sans-serif}
main{padding-top:max(14px,env(safe-area-inset-top));max-width:576px}
header{margin-bottom:15px;min-height:48px;gap:9px}
#heading{font-size:27px;font-weight:740;line-height:1.28;letter-spacing:-.65px;white-space:normal;margin:0;flex:1;min-width:0}
#back{min-width:44px;width:44px;margin:0 0 0 -12px;padding:0;color:var(--ink);background:transparent}
#back:not([hidden]):not(.exit)+#heading{font-size:21px}
#back.exit{margin-right:-5px}
.embedded #back.exit+#heading{font-size:24px}
#portButton,#topAction{min-height:44px;width:auto;margin:0;padding:0 12px;gap:6px;font-size:13px;border-radius:22px;background:var(--tint,var(--soft));color:var(--blue);font-weight:600}
#portButton.live,.statusGood{background:var(--leaf);color:var(--green)}
#topAction{font-size:14px;background:transparent;padding:0 3px}
#portPanel{border:1px solid var(--line);box-shadow:0 12px 30px #0c255b0a}
#portPanel .pair{align-items:center}
#portPanel #hidePort{margin:0;padding:0;background:transparent;width:44px;color:var(--mute)}
#portPanel h2{margin:0}
main.docked{display:flex;flex-direction:column;min-height:100vh;min-height:100dvh;padding-bottom:0}
main.docked #box{flex:1}
main.docked footer,main.docked>#cancel{display:none}
main.docked #resumeHelp{order:1}
#dock{width:100%;display:flex;align-items:center;position:sticky;bottom:0;z-index:3;order:3;background:var(--floor);padding:20px 0 max(12px,env(safe-area-inset-bottom));margin-top:6px}
#dock .bar{width:100%;height:68px;background:var(--paper);border:1px solid var(--line);box-shadow:0 4px 24px #233c7610;display:flex;gap:5px;padding:6px;align-items:center;border-radius:35px}
#dock button{border-radius:28px;flex-direction:column;gap:2px;padding:3px 6px;min-width:0;flex:1;font-size:12px;margin:0;background:transparent;color:var(--mute);height:54px;font-weight:520}
#dock button[aria-current=page]{background:var(--soft);color:var(--teal);font-weight:640}
.panel,article{border:0;padding:18px;border-radius:22px}
.group{padding:3px 16px}
.panel+.panel{margin-top:14px}
button,.action,a.action{font-weight:620;min-height:50px;border-radius:16px}
button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline-offset:2px}
.inbox{padding:21px 20px 20px;border-radius:24px;background:linear-gradient(112deg,#2147c1,#356bec);color:white;box-shadow:0 8px 22px #2454ce1a}
.inbox h2{font-size:22px;font-weight:670;letter-spacing:-.5px;margin:0 0 4px;color:white}
.inbox p{margin:0;font-size:13px;color:#e2edff}
.inbox .pair>svg{color:#dce8ff;stroke-width:1.55}
.sources{display:grid;grid-template-columns:1fr 1fr;gap:11px;margin-top:26px}
.inbox button{margin:0;padding:0 7px;color:#2253d5;border:0;background:white;font-size:16px;font-weight:640;gap:7px;min-height:52px}
.inbox button+button{background:#ffffff26;color:white;border:1px solid #ffffff38}
.inbox button:hover{box-shadow:0 0 0 2px #ffffff3b}
.major{min-height:44px;margin:17px 1px 0}
.major h2,.major h3{font-size:18px;color:var(--ink);letter-spacing:-.25px;margin:0;line-height:1.4}
.major .text{padding:0 2px;background:transparent;color:var(--blue);font-size:14px;height:44px;margin:0;min-height:44px}
.filters{display:flex;gap:8px;align-items:center;margin-bottom:10px}
.filters button{min-height:44px;margin:0;color:var(--mute);width:auto;letter-spacing:0;font-weight:560;font-size:14px;background:transparent;padding:3px 0}
.filters button>span{background:var(--paper);padding:8px 15px;min-height:34px;border-radius:18px;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.filters button[aria-pressed=true]>span{background:var(--selected);color:var(--selectedInk)}
.itemRow,.group .row{display:flex;align-items:center;justify-content:flex-start;gap:12px;text-align:left;min-height:78px;margin:0;padding:13px 0;background:transparent;color:var(--ink);border-radius:0;font-weight:600}
.itemRow+.itemRow,.group .row+.row,.kv+.kv,.stage+.stage,.scopeRow+.scopeRow{border-top:1px solid var(--line)}
.itemRow>svg,.group .row>svg{color:var(--mute)}
.itemRow .name{font-size:16px;letter-spacing:-.15px;font-weight:650}
.itemRow small,.group .row small{font-size:13px;font-weight:450;margin-top:3px}
.itemRow .grow{display:flex;flex-direction:column;gap:1px}
.itemRow span.chip{font-size:12px;font-weight:560;background:var(--field);color:var(--mute);border-radius:14px;padding:5px 9px}
.itemRow span.chip.ok{background:var(--leaf);color:var(--green)}
.itemRow span.chip.go{background:var(--soft);color:var(--blue)}
.badge{height:48px;width:48px;border-radius:15px}
.badge svg{stroke-width:1.7}
.tile{height:42px;width:42px;border-radius:13px}
.apricot{color:var(--sun);background:var(--lightSun)}
.mint{background:var(--leaf);color:var(--green)}
.kv{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 0;min-height:52px;font-size:15px;line-height:1.5}
.kv>span:first-child{color:var(--mute);flex:none}
.kv>b{font-weight:600;text-align:right;overflow-wrap:anywhere}
.kv>b.ok{color:var(--green)}
#deskPopup{padding:0;color:var(--ink);background:var(--paper);border:0;border-radius:26px;width:min(488px,calc(100% - 28px));max-height:88vh;overscroll-behavior:contain;box-shadow:0 25px 80px #13234733}
#deskPopup::backdrop{background:#0816346b;backdrop-filter:blur(3px)}
#deskPopup .inside{padding:16px 22px 22px}
#deskPopup .pair{margin-bottom:13px}
#deskPopup h2{margin:0;font-size:21px}
#deskPopup input{margin-bottom:8px}
#deskPopup .dismiss{color:var(--mute);width:44px;height:44px;min-height:44px;background:var(--field);padding:0;margin:0;border-radius:50%}
#deskPopup .row{padding-inline:0}
#deskPopup button.text{font-weight:600}
.helper{color:var(--mute);font-size:13px;line-height:1.65;display:block;margin:14px 2px}
.softNote{background:var(--soft);color:var(--teal);border-radius:17px;display:flex;align-items:flex-start;gap:10px;padding:13px 15px;margin:14px 0;font-size:14px;line-height:1.56}
.softNote svg{margin-top:2px}
.quietList{display:flex;flex-direction:column;justify-content:center;align-items:center;min-height:200px;text-align:center;padding:23px 18px}
.quietList h3{font-size:17px;color:var(--ink);margin:12px 0 5px}
.quietList small{max-width:285px}
.quietList .text{margin-top:8px}
.focusCard .app{margin:3px 0 14px;gap:14px;align-items:center}
.focusCard .badge{height:54px;width:54px;border-radius:17px}
.focusCard .name{font-size:20px}
.focusCard .source{background:transparent;margin:0;padding:13px 0;border-top:1px solid var(--line);border-radius:0}
.focusCard details{margin-top:0}
.focusCard summary{min-height:52px}
.focusCard{padding-bottom:7px}
.choiceBar{position:relative;padding:14px 0 max(10px,env(safe-area-inset-bottom));margin-top:auto}
.choiceBar>button{margin:8px 0 0;min-height:52px}
.embedded a[href="dsh://open"]{display:none}
html:not(.embedded) main{padding-bottom:max(104px,calc(env(safe-area-inset-bottom) + 86px))}
html:not(.embedded) button,html:not(.embedded) .action{scroll-margin-bottom:112px}
.embedded main{padding-top:8px}
.embedded header{margin-bottom:12px}
.embedded .group .row,.embedded .itemRow{min-height:72px;padding:11px 0}
.embedded .major{margin-top:12px}
.embedded .inbox{padding-block:18px}
.embedded .sources{margin-top:21px}
.embedded #box.flow .kv{min-height:46px;padding-block:10px}
.embedded #dock{padding-bottom:10px}
@media(prefers-color-scheme:dark){.inbox button:first-child{color:#173b96;background:linear-gradient(#f1f5ff,#e7edff);color-scheme:only light;forced-color-adjust:none}.inbox button+button{background:#ffffff1c;border-color:#ffffff58}}
#box.flow{display:flex;flex-direction:column;min-height:calc(100dvh - 166px);background:none;padding:0;border:0;box-shadow:none}
.celebrate{text-align:center;padding:36px 0 18px}
.celebrate .outcome{margin:0 auto 18px;background:var(--leaf);color:var(--green);width:82px;height:82px;border-radius:27px}
.celebrate h2{font-size:27px;margin:0}
.celebrate p{color:var(--mute)}
.track{display:block;margin:12px 0}
.stage{display:flex;align-items:center;gap:12px;padding:15px 0;min-height:70px}
.stage b{display:block;font-size:15px;font-weight:600}
.stage.active b{color:var(--blue)}
.stage .tile{border-radius:50%;width:34px;height:34px}
.stage .idle{background:var(--field);color:var(--mute)}
#box .meterNumber{font-size:25px;color:var(--blue);font-weight:680}
#box .progressTitle{font-size:17px;margin:0}
.scopeRow{padding:14px 0}
#box .preference{background:var(--paper);border-radius:19px;border:0;padding:2px 16px;margin-top:13px}
#box .preference>summary{min-height:52px;color:var(--ink);font-size:15px;font-weight:600}
#box .preference[open]{padding-bottom:13px}
#box .preference[open] small{margin-top:5px}
#box .preference label{margin:9px 0}
#box .approvalIntro{margin:12px 1px 4px;color:var(--mute);font-size:13px}
#box .approvalIntro.warn{padding:12px 14px;background:var(--amber);color:var(--warn)}
#box .summaryCard .kv{min-height:47px;padding:11px 0}
#box .selectorLine{display:flex;align-items:center;gap:10px;background:var(--paper);border-radius:16px;padding:12px 15px;margin-top:11px;min-height:48px}
#box .selectorLine input{margin:0;flex:none}
#box .choiceHelp{display:block;margin:5px 14px 10px;font-size:13px;line-height:1.55}
.scopeRow h3,.scopeRow small{overflow-wrap:anywhere}
.scopeRow label{display:block;font-size:14px;margin-top:12px;color:var(--ink)}
.scopeRow .consentRow{display:flex;gap:9px;align-items:center;background:var(--field);padding:12px;border-radius:14px}
.scopeRow .consentRow input{flex:none;margin:0}
.scopeRow .subtle{margin:15px 0 4px}
.scopeRow .permissionSelect{width:100%;min-height:46px;margin-top:8px}
.scopeRow .subtle:disabled{opacity:.52}
#box .advancedImport{border:0;margin:6px 0}
#box .advancedImport[open]{background:var(--paper);border-radius:18px;padding:0 14px 14px}
#box .advancedImport summary{justify-content:center;font-size:14px;gap:10px;min-height:44px}
#box .choiceBar button:disabled{opacity:.5}
#box .recovery{background:var(--paper);margin-top:14px;padding:17px 17px 8px}
#box .recovery h2{font-size:18px;margin-bottom:4px}
#box .recovery p{margin:6px 0}
#box .recovery small{margin-bottom:13px}
#box .recovery .secondary{margin:2px 0 0}
#trustHint{display:block;margin:12px 0 15px}
#box.reviewCompact .major{margin:8px 1px 0}
#box.reviewCompact .focusCard{padding:14px 16px 2px}
#box.reviewCompact .focusCard .app{margin:0 0 10px}
#box.reviewCompact .focusCard .source{padding:9px 0}
#box.reviewCompact .focusCard summary{min-height:45px}
#box.reviewCompact .summaryCard .kv{min-height:44px;padding:10px 0}
#box.reviewCompact .selectorLine{margin:7px 0 0;padding:11px 14px}
#box.reviewCompact .preference{margin-top:5px}
#box.reviewCompact .choiceBar{margin-top:0;padding-top:6px}
#box .keepTeam{justify-content:center;min-height:44px;color:var(--mute);font-size:14px;margin:0}
#box .keepTeam input{height:19px;width:19px;min-height:19px}
#box.reviewCompact .approvalIntro{margin:9px 1px 7px}
#box .softNote{transition:none}
#box .notice:has(+.choiceBar){margin:12px 0 0}
#box .compact{min-height:46px;font-size:14px}

.scopeRow h3{font-size:16px;margin:0 0 5px;color:var(--ink)}
.scopeRow .text{padding-left:0}
#box .permissionSelect{font-size:15px;margin-top:4px}
#box .consentRow{margin:10px 0;background:var(--field);border-radius:14px;padding:9px 12px;display:flex;align-items:center;font-size:14px;gap:10px}
#box .consentRow>input{margin:0;min-height:21px}
#box .result-ok{color:var(--green);background:var(--leaf);padding:12px;border-radius:13px}
#box .linkAction{margin:0;min-height:45px}
footer{font-size:12px}
@media(max-width:359px){main{padding-inline:12px}.inbox{padding:17px 15px 16px}.inbox button{font-size:14px}.sources{gap:8px;margin-top:20px}.filters{gap:6px}.filters button>span{font-size:13px;padding:7px 12px}.itemRow{gap:8px}.itemRow .badge{width:40px;height:40px}.group{padding:2px 12px}#heading{font-size:24px}#portButton{font-size:12px;padding-inline:8px}.kv{font-size:14px}.itemRow span.chip{font-size:11px;padding-inline:6px}#deskPopup .inside{padding:14px 16px 18px}}
@media(min-width:710px){main{padding-top:32px}.inbox{padding:25px 26px}.inbox h2{font-size:24px}.panel,.group{border-radius:23px}}
.pane{display:contents}
.wideTools,.wideHelp{display:none}
.timing{display:block;margin:14px 0;padding:11px 16px;border-radius:14px;background:var(--leaf);color:var(--green);font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}
#dock .bar,#box .panel,.itemRow,.kv,.grow{min-width:0}
@media(min-width:760px){
 main,html.embedded main{max-width:1104px;padding:24px clamp(24px,3vw,42px) max(28px,env(safe-area-inset-bottom))}
 main.docked{display:grid;grid-template-columns:minmax(0,1fr) minmax(304px,34%);column-gap:20px;align-content:start;min-height:auto}
 main.docked header{grid-column:1;grid-row:1;min-height:56px;margin:0 0 24px}
 main.docked #dock,.embedded main.docked #dock{grid-column:2;grid-row:1;position:static;z-index:auto;padding:0;margin:0 0 24px;background:none;align-self:center}
 #dock .bar{height:56px;background:var(--paper);gap:4px;padding:5px;border-radius:18px}
 #dock .bar button{display:flex;flex-direction:row;align-items:center;gap:7px;height:44px;min-height:44px;font-size:15px;font-weight:580;border-radius:13px}
 #dock .bar button[aria-current=page]{background:var(--accent);color:white}
 #dock button svg{width:19px;height:19px}
 main.docked>#box,main.docked>#portPanel,main.docked>#resumeHelp{grid-column:1/-1}
 main:not(.docked):not(:has(#box.columns)){max-width:718px}
 main:not(.docked) header{margin-bottom:20px}
 main.docked #portPanel{max-width:640px}
 #box.columns,#box.flow.columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.14fr);gap:clamp(20px,2.5vw,32px);min-height:auto;align-items:start}
 #box.columns>.pane{display:block;min-width:0}
 #box.columns.libraryLayout{grid-template-columns:minmax(300px,.87fr) minmax(0,1.25fr)}
 .wideTools,.wideHelp{display:block;margin-top:18px}
 .wideTools .group{padding:4px 16px}
 .wideTools .row{padding:12px 0;min-height:76px}
 .wideTools .row .tile{width:38px;height:38px;border-radius:13px}
 .wideTools .helper{margin:14px 4px;font-size:13px}
 .wideHelp{margin:22px 8px;color:var(--mute)}
 .wideHelp h3{margin:0 0 8px;color:var(--ink);font-size:16px}
 .wideHelp p{font-size:14px;margin:0 0 14px}
 .columns .pane>.major:first-child,.fileArea>.major:first-child,.embedded .fileArea>.major:first-child{margin:0 0 12px;min-height:44px}
 .embedded #box.columns .inbox,#box .inbox{padding:24px;border-radius:22px}
 .inbox .pair{align-items:flex-start}
 .inbox .sources{gap:10px;margin-top:24px}
 .inbox .sources button{font-size:15px;min-width:0}
 .filters{margin-bottom:16px}
 .fileArea>.quietList{min-height:236px;justify-content:center}
 .fileArea>.group{padding-block:4px}
 .fileArea>.group .itemRow{min-height:76px}
 .appGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:28px}
 .appGrid .itemRow:nth-child(2){border-top:none}
 #box.columns.selectLayout .actionPane,#box.columns.confirmLayout .actionPane{border-radius:22px;padding:20px;background:var(--paper);border:1px solid var(--line)}
 #box.columns .actionPane>.softNote:first-child,#box.columns .actionPane>.approvalIntro:first-child,#box.columns .actionPane>.track:first-child,#box.columns .actionPane>.notice:first-child{margin-top:0}
 #box.columns .actionPane .choiceBar{padding-bottom:0;margin-top:8px}
 #box.columns .actionPane>.selectorLine,#box.columns .actionPane>.preference{background:var(--field);padding-inline:14px}
 #box.columns .actionPane .advancedImport{margin-bottom:2px}
 #box.columns .actionPane .preference .consentRow{background:var(--paper)}
 #box.columns .actionPane .keepTeam{margin:10px 0 0}
 .columns .focusCard{padding:20px 20px 5px}
 .columns .panel.group{padding-inline:20px}
 .columns .focusCard>.app .name{font-size:20px}
 .columns .kv>b{max-width:69%}
 #box.resultLayout .celebrate{background:var(--paper);border-radius:24px;padding:36px 20px}
 #box.resultLayout .outcome{margin-bottom:16px}
 #box.progressLayout .infoPane>.app{padding:18px 20px;border-radius:20px;background:var(--paper);margin-top:0}
 .columns.progressLayout .track{margin-top:0}
 #box .selectorLine input,#box .keepTeam input{flex:none}
 #deskPopup{width:min(540px,calc(100% - 56px));max-height:calc(100dvh - 64px)}
 #deskPopup .inside{padding:22px 26px 26px}
}
@media(min-width:760px) and (max-height:600px){
 main,html.embedded main{padding-top:10px}
 main.docked header,main.docked #dock,.embedded main.docked #dock{margin-bottom:12px}
}
@media(prefers-reduced-motion:no-preference){
 #dock .bar button,button.text,.itemRow{transition:background-color .15s,color .15s}
}
`
export const header=String.raw`<header>
  <button id="back" hidden aria-label="返回"></button>
  <h1 id="heading">haplink</h1>
  <button id="topAction" hidden></button>
  <button id="portButton" hidden aria-controls="portPanel" aria-expanded="false"></button>
</header>
<section class="panel" id="portPanel" hidden>
  <div class="pair"><h2>本机无线调试</h2><button id="hidePort" aria-label="关闭连接设置">×</button></div>
  <p>打开「设置 → 系统 → 开发者选项 → 无线调试」，填写地址最后一段的端口号。部分设备的入口叫「系统和更新」。</p>
  <small>只连接这台设备。无线调试重开后端口可能改变，保存端口不会立即发起调试。</small>
  <label for="portNumber">调试端口</label>
  <input id="portNumber" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="1024–65535">
  <label><input type="checkbox" id="shareConnection">本次会话连续处理多个应用</label>
  <small>仅在同一端口短暂复用已获信任的连接。每个应用仍需确认。空闲 4 分钟、更改端口或结束会话后断开。</small>
  <button id="savePort">保存连接设置</button>
  <small id="portError" class="warn" role="alert"></small>
</section>
<ol hidden id="steps" aria-label="安装进度"><li><span>1</span>确认应用</li><li><span>2</span>签名身份</li><li><span>3</span>安装结果</li></ol>`
