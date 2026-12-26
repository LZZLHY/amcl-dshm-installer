// 内嵌样式与静态图标，无字体或网络依赖。
export const style=String.raw`*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f2f5f7;--paper:#fff;--ink:#142931;--mute:#536771;--line:#deE6e9;--teal:#006e61;--accent:#007965;--soft:#e5f5ef;--field:#f5f8f9;--warn:#8b440d;--amber:#fff3e3;--blue:#3156a2;--ice:#edf2ff;--violet:#7244a0;--lilac:#f3edfc;--shadow:0 2px 5px #1f394105}
@media(prefers-color-scheme:dark){:root{--bg:#10171b;--paper:#1b252b;--ink:#edf6f6;--mute:#a9bec5;--line:#344148;--teal:#72dbc3;--accent:#007666;--soft:#163b35;--field:#141f24;--warn:#ffc38e;--amber:#422e1c;--blue:#a9c8ff;--ice:#263852;--violet:#dfbeff;--lilac:#382e46;--shadow:none}}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,"HarmonyOS Sans SC",sans-serif;-webkit-tap-highlight-color:transparent}
main{max-width:570px;padding:max(12px,env(safe-area-inset-top)) 18px max(24px,env(safe-area-inset-bottom));margin:auto}
header,.row,.app,.pair,.brand,.topline,.meter-caption{display:flex;align-items:center;gap:12px}
header,.pair,.topline,.meter-caption{justify-content:space-between}
header{min-height:52px;margin-bottom:15px}
.brand{gap:9px;font-weight:720;font-size:19px;letter-spacing:-.45px;white-space:nowrap}
.logo{width:34px;height:34px;background:var(--accent);color:#fff;border-radius:11px;display:grid;place-items:center}
.brand em{font-size:14px;color:var(--mute);font-style:normal;font-weight:520;letter-spacing:0}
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
.linkField{margin-top:0;font-size:15px;min-height:52px}
#enter button{margin-top:13px;min-height:50px}
#enter label{font-weight:620;margin:0 0 9px;font-size:14px}
@media(max-width:360px){main{padding-inline:12px}article,.panel{padding:15px}.group{padding:2px 14px}li{font-size:12px}li+li:before{margin:0 2px 0 7px}.brand em{display:none}.name{font-size:17px}header{margin-bottom:10px}h1{font-size:25px}.badge{height:43px;width:43px}#portButton{font-size:12px}}
@media(min-width:700px){main{padding-top:40px}article,.panel{padding:24px}.group{padding:3px 22px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`
export const header=String.raw`<header>
  <div class="brand"><span class="logo"><svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true"><path d="M12 2.6 21 7.5 12 12.4 3 7.5Z M3 7.5v9l8.8 4.9M12 12.4v4.5M15 17.5l2.1 2.2L22 14.5"/></svg></span><span>HapLink <em>快签</em></span></div>
  <button id="portButton" hidden aria-controls="portPanel" aria-expanded="false"></button>
</header>
<section class="panel" id="portPanel" hidden>
  <h2>本机无线调试</h2>
  <p>在设置里打开「系统和更新 → 开发者选项 → 无线调试」，填写地址最后一段的端口号。</p>
  <small>只连接这台手机。无线调试重开后端口可能改变，保存端口不会立即发起调试。</small>
  <label for="portNumber">调试端口</label>
  <input id="portNumber" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="1024–65535">
  <label><input type="checkbox" id="shareConnection">本次会话连续处理多个应用</label>
  <small>仅在同一端口短暂复用已获信任的连接。每个应用仍需确认。空闲 4 分钟、更改端口或结束会话后断开。</small>
  <button id="savePort">保存连接设置</button>
  <small id="portError" class="warn" role="alert"></small>
</section>
<ol hidden id="steps" aria-label="安装进度"><li><span>1</span>确认应用</li><li><span>2</span>签名身份</li><li><span>3</span>安装结果</li></ol>`
