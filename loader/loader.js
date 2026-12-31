(function(){
/* 萬界面板模擬器 載入器 v0.8.1：最新回覆的帳目還沒送進面板時，hist 標 ep，面板等帳目套用後才用時空列校正時間。v0.8：換對話時聊天畫面先換、面板存檔晚一兩秒才換，送給面板的帳目（events）與整段對話（hist）附上這批內容屬於哪個對話（cv）與開場白後第一則玩家訊息（ft），面板核對後才寫入；換對話時角落狀態卡跟著更新（正本 wanggou-panel 載入器 1.3）。v0.7：手機版不在畫面上的訊息讀不到文字（content-visibility），改成自己從節點取字；只取正文，不再混進卡名與「複製、重新生成」按鈕，電腦與手機版面算出的指紋一致；對話編號優先讀不會停在舊值的元件。v0.6：手機版讀不到對話編號時，改從記憶面板讀（同修仙 v0.10）。v0.5：回覆指紋改用事件內容＋正文中文字（同修仙載入器 v0.9），換模板或重畫時舊回覆不會再套一次。v0.4：往上捲動看舊劇情時不再重套舊回覆的事件：只收最後兩個回合的 AI 回覆，畫面不在對話底部時不收事件、不做回溯偵測（同修仙載入器 v0.8）。v0.3：同步碼（雲端存檔）另存在 LunaTalk 頁面 sim.cloud.code，面板儲存被瀏覽器封鎖時用。v0.2：版面規則只放載入用的小段程式，本檔放在 GitHub Pages，改版只要 push；新對話自動打開面板。v0.1：從修仙面板載入器 v0.2 分支；加上 MODE（all／adult）與原生聊天精簡狀態卡 */
if(window.SIMP)return;
var MODE=window.SIM_MODE==='adult'?'adult':'all';
var URL_='https://yenshijeng.github.io/sim-panel/?mode='+MODE,SEEN='sim.embed.seen.v1',UIK='sim.embed.ui.v1.'+MODE,BRK='sim.brief.v2.'+MODE,BUIK='sim.brief.ui.v1',OPN='[['+'SIM]]',CLS='[['+'/SIM]]',TAILK='（以上是'+'面板狀態';
function lg(k){try{return localStorage.getItem(k)}catch(e){return null}}
function ls(k,v){try{localStorage.setItem(k,v)}catch(e){}}
/* 存檔備份（面板的儲存空間被瀏覽器封鎖時用）：依對話 ID 存，最多 12 個，滿了丟最舊的 */
var BAK='sim.bak.v1.'+MODE;function bakAll(){try{return JSON.parse(lg(BAK)||'{}')||{}}catch(e){return {}}}
function bakGet(id){var a=bakAll(),b=id&&a[id];return b&&b.code||''}
function bakPut(id,code){if(!id)return;var a=bakAll();if(!code){if(a[id]){delete a[id];try{localStorage.setItem(BAK,JSON.stringify(a))}catch(e){}}return}a[id]={at:Date.now(),code:code};var ks=Object.keys(a).sort(function(x,y){return a[y].at-a[x].at});while(ks.length>12)delete a[ks.pop()];
for(var n=0;n<12;n++){try{localStorage.setItem(BAK,JSON.stringify(a));return}catch(e){ks=Object.keys(a).sort(function(x,y){return a[y].at-a[x].at});if(ks.length<=1)return;delete a[ks.pop()]}}}
function djb(s){var h=5381;for(var i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))>>>0;return h}
var waiting=false,wStart=0,gseen=0,ROLE=new window.URL(location.href).searchParams.get('roleId'),L0=window.luna,timer=null,gone=false,away=false,seen={},order=[],open=lg(UIK)!=='min',frame=null,root=null,histSig='',ready=false,wait={},armed=null;
try{order=JSON.parse(lg(SEEN)||'[]')}catch(e){order=[]}
order.forEach(function(k){seen[k]=1});
function mark(k){if(seen[k])return;seen[k]=1;order.push(k);if(order.length>300)delete seen[order.shift()];ls(SEEN,JSON.stringify(order))}
var CSS='#sim-root{position:fixed;z-index:9999;left:0;top:0;width:100%;height:100%;background:#12161a;overflow:hidden}'+
'#sim-root *{box-sizing:border-box}#sim-root.sim-min{width:auto;height:auto;left:auto;right:10px;top:auto;bottom:120px;background:none;overflow:visible}'+
'#sim-root iframe{display:block;width:100%;height:100%;border:0;background:#12161a}'+
'.sim-fab{min-width:58px;height:58px;padding:0 6px;border-radius:29px;background:#1a2026;border:2px solid #d8b46a;color:#d8b46a;font-size:22px;cursor:pointer;line-height:1}.sim-fab small{display:block;font-size:10px;color:#e6e1d6}'+
'.sim-fab.sim-spin{animation:simp 1.1s ease-in-out infinite}@keyframes simp{0%,100%{box-shadow:0 0 0 0 rgba(216,180,106,.7)}50%{box-shadow:0 0 0 10px rgba(216,180,106,0)}}'+
'.sim-card{position:absolute;right:0;bottom:66px;width:250px;max-height:52vh;overflow:auto;background:rgba(18,22,26,.96);border:1px solid #d8b46a;border-radius:10px;padding:8px 10px;color:#e6e1d6;font:13px/1.55 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5)}'+
'.sim-card b{color:#d8b46a}.sim-card .sc-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}.sim-card .sc-x{background:none;border:none;color:#9aa3a8;cursor:pointer;font-size:14px}.sim-card .sc-r{color:#9aa3a8}.sim-card .sc-hurt{color:#d9645a}'+
'.sim-tog{position:absolute;right:0;bottom:66px;background:#1a2026;border:1px solid #d8b46a;color:#d8b46a;border-radius:12px;font-size:12px;padding:2px 8px;cursor:pointer}'+
'.sim-fail{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);width:min(320px,86vw);background:#1a2026;border:1px solid #d8b46a;border-radius:10px;padding:14px;color:#e6e1d6;font:14px/1.6 system-ui,sans-serif;text-align:center}.sim-fail button{margin:8px 4px 0;background:#12161a;border:1px solid #d8b46a;color:#d8b46a;border-radius:8px;padding:6px 14px;font-size:14px;cursor:pointer}'+
'@media (max-width:700px){#sim-root.sim-min{bottom:calc(90px + env(safe-area-inset-bottom,0px))}.sim-card{width:min(250px,80vw)}}';
if(MODE==='adult')CSS=CSS.replace(/#d8b46a/g,'#e3ad8c').replace(/rgba\(216,180,106/g,'rgba(224,127,155').replace(/#1a2026/g,'#281c22').replace(/#12161a/g,'#150f12').replace(/rgba\(18,22,26/g,'rgba(30,21,25');
function inputEl(){var a=[].slice.call(document.querySelectorAll('textarea.uni-textarea-textarea'));return a.filter(function(el){return el.offsetParent!==null||el.getClientRects().length>0})[0]||a[0]||null}
/* 原生聊天精簡狀態卡：面板存的最新狀態；只在縮成浮動鈕時顯示 */
var brief=null,bOpen=lg(BUIK)!=='off';try{brief=JSON.parse(lg(BRK)||'null')}catch(e){brief=null}
function besc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function bcard(){if(!root)return;var c=root.querySelector('.sim-card'),tg=root.querySelector('.sim-tog');
var d=brief&&brief.data,cv=(stick&&stick.id)||convId(),ok=!!d&&!open&&!!cv&&brief.conv===cv&&(!brief.role||brief.role===ROLE);
if(!ok){if(c)c.style.display='none';if(tg)tg.style.display='none';return}
if(!bOpen){if(c)c.style.display='none';if(tg){tg.style.display='block'}return}
if(tg)tg.style.display='none';
if(c){c.style.display='block';c.innerHTML='<div class="sc-h"><b>'+besc(d.name)+'</b><button class="sc-x" data-b="off">✕</button></div>'+
'<div>'+besc(d.time)+'</div><div>📍 '+besc(d.place)+'</div>'+
'<div class="sc-r">'+besc((d.res||[]).concat(d.stats||[]).join('｜'))+'</div>'+
'<div'+(d.hurt&&d.hurt!=='無'?' class="sc-hurt"':'')+'>❤ '+besc(d.hurt)+'</div>'+
((d.scene||[]).length?'<div><b>在場</b> '+besc(d.scene.join('、'))+'</div>':'')+
((d.quests||[]).length?'<div><b>任務</b> '+besc(d.quests.join('、'))+'</div>':'')}}
function ui(){if(!root)return;root.className=open?'':'sim-min';
if(frame)frame.style.display=open?'block':'none';
var fab=root.querySelector('.sim-fab'),sec=waiting?Math.floor((Date.now()-wStart)/1000):0;
if(fab){fab.style.display=open?'none':'block';fab.className='sim-fab'+(waiting?' sim-spin':'');fab.innerHTML=waiting?'⏳<small>'+sec+'s</small>':'◈<small>面板</small>'}bcard()}
function wOn(){if(waiting)return;waiting=true;wStart=Date.now();ui();send({t:'busy',on:true})}
function wOff(){if(!waiting)return;waiting=false;ui();send({t:'busy',on:false});setTimeout(histScan,200)}
function setOpen(v){open=v;ls(UIK,v?'open':'min');ui();if(v)watch()}
/* 面板頁載不出來（例如網路擋住 github.io）時，不能讓玩家卡在一片空白：顯示說明＋回聊天 */
var wdT=0,failEl=null;function watch(){clearTimeout(wdT);if(ready)return;wdT=setTimeout(function(){if(ready||!open||!root)return;
if(!failEl){failEl=document.createElement('div');failEl.className='sim-fail';failEl.innerHTML='面板載入不出來。<br>可能是網路連不到 github.io（面板放在那裡），或連線較慢。<br><button data-f="retry">重試</button><button data-f="back">回聊天</button>';root.appendChild(failEl)}
failEl.style.display='block'},12000)}
function failHide(){clearTimeout(wdT);if(failEl)failEl.style.display='none'}
function send(m){try{frame.contentWindow.postMessage(Object.assign({lt:1},m),'*')}catch(e){}}
function fill(text,go,keep,safe){var ta=inputEl();
if(ta&&safe&&String(ta.value||'').trim()&&ta.value!==text)return '輸入框已有草稿，請先送出或清掉草稿再試';
if(!ta){try{navigator.clipboard.writeText(text)}catch(e){}return '找不到聊天輸入框，已改為複製到剪貼簿，請按「回聊天」自行貼上'}
Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(ta,text);
ta.dispatchEvent(new Event('input',{bubbles:true}));
if(go){var clk=function(){var b=document.querySelector('[data-lt="send"]');if(b)b.click()};setTimeout(function(){clk();setTimeout(function(){try{if(ta.isConnected&&ta.value===text){clk();setTimeout(function(){try{if(ta.isConnected&&ta.value===text)send({t:'fillres',s:'沒有自動送出，內容已在聊天輸入框，請按「回聊天」後送出'})}catch(e){}},1200)}}catch(e){}},1200)},150);if(!keep)setOpen(false);return '已送出'}
if(!keep)setOpen(false);return '已填入輸入框，請按送出'}
/* AI 事件區塊 */
var RX=/"protocol"\s*:\s*"sim\/v1"/;
/* 畫面是否停在對話底部附近（往上捲看舊劇情時，平台會補載舊訊息、也可能卸掉底部訊息，這時不收事件、不判斷回溯） */
function atEnd(){var a=allMsgs(),m=a[a.length-1];if(!m)return true;var e=m.parentElement,d;while(e&&e!==document.body&&e!==document.documentElement){var o=getComputedStyle(e).overflowY;if((o==='auto'||o==='scroll')&&e.scrollHeight>e.clientHeight+20)return e.scrollHeight-e.scrollTop-e.clientHeight<Math.max(1200,e.clientHeight*2);e=e.parentElement}
d=document.scrollingElement||document.documentElement;if(d&&d.scrollHeight>d.clientHeight+20)return d.scrollHeight-d.scrollTop-d.clientHeight<Math.max(1200,d.clientHeight*2);return true}
/* 可以收事件的 AI 回覆：倒數第二則玩家訊息之後的（最新一回合，加上前一回合以免玩家很快送出下一句而漏收） */
function evFrom(all){var n=0;for(var j=all.length-1;j>=0;j--){if(isUser(all[j])&&++n===2)return j}return -1}
function scan(){if(!ready||!atEnd())return;
var nodes=[].slice.call(document.querySelectorAll('pre code,.sim-ev')).filter(function(c){return !root.contains(c)});
var w=welc(),W=w.el,F=evFrom(w.all),tg=null;
nodes.forEach(function(c){var t=c.textContent||'';if(t.indexOf(OPN)>=0)return;if(!RX.test(t)&&!((' '+(c.className||'')+' ').indexOf(' language-sim ')>=0&&/"type"\s*:/.test(t)))return;
var mm=c.closest('.message-item,[data-lt="message"]');if(mm&&isUser(mm))return;if(mm&&before(mm,W))return;if(mm&&w.all.indexOf(mm)<=F)return;
var x=evInfo(c,mm),k=x.k,ko=evKeyOld(c,mm);if(seen[ko]&&!seen[k]){mark(k);sigPut(x)}if(seen[k]||wait[k])return;wait[k]=1;sigPut(x);if(!tg)tg=tagW(w);send({t:'events',id:k,alt:ko,text:t,pu:mm?puOf(mm,w.all):'',cv:tg.cv,ft:tg.ft})})}
/* 回溯／重說／改寫偵測（共用模組 LTRewind，正本在 xiuxian-panel）：events 帶 pu（前一則玩家訊息＋再前一則 AI 開頭的指紋），每秒算畫面上的指紋清單，穩定 3 秒才送 tl */
function evNode(m){var a=[].slice.call(m.querySelectorAll('pre code,.sim-ev'));for(var i=0;i<a.length;i++){var c=a[i],t=c.textContent||'';if(t.indexOf(OPN)>=0)continue;if(RX.test(t)||((' '+(c.className||'')+' ').indexOf(' language-sim ')>=0&&/"type"\s*:/.test(t)))return c}return null}
function evKeyOld(c,mm){var t=c.textContent||'',hd=mm?(mm.textContent||'').replace(/\s+/g,'').slice(0,160):'';return djb(t)+':'+t.length+':'+djb(hd)}
/* 回覆的穩定指紋：事件內容＋正文裡的一段中文字。換模板、版面規則、markdown 或多出名字標籤時，用「這段中文字還在正文裡」認出是同一則回覆 */
var SIGK='sim.embed.sig.v1',sigs=[];try{sigs=JSON.parse(lg(SIGK)||'[]')||[]}catch(e){sigs=[]}
/* 正文容器：電腦版 .message-bubble，手機版 .msg-content-wrap（手機版外層還有卡名與按鈕文字） */
var TBAR='複製重新生成'+'上下文用量';function bodyEl(m){return m.querySelector('.message-bubble')||m.querySelector('.msg-content-wrap')||m}
/* 看得見的文字。手機版不在畫面上的訊息 innerText 是空字串（content-visibility:auto），所以自己走訪節點：略過隱藏的元素，區塊之間換行。內容沒變就用上次的結果 */
var vtC=new WeakMap();function vtxt(el){var raw=el.textContent||'',h=vtC.get(el);if(h&&h[0]===raw)return h[1];var t='';(function w(n){if(n.nodeType===3){t+=n.nodeValue;return}if(n.nodeType!==1)return;var g=n.tagName;if(g==='BR'){t+='\n';return}if(g==='SCRIPT'||g==='STYLE')return;var d=window.getComputedStyle(n).display;if(d==='none')return;var k=d!=='contents'&&d.indexOf('inline')!==0;if(k)t+='\n';for(var c=n.firstChild;c;c=c.nextSibling)w(c);if(k)t+='\n'})(el);t=t.replace(/[ \t]*\n\s*/g,'\n').trim();vtC.set(el,[raw,t]);return t}
function cjkAll(m,skip,whole){if(!m)return '';var b=whole?(m.querySelector('.message-bubble')||m):bodyEl(m),t='';(function w(n){if(n===skip)return;if(n.nodeType===3){t+=n.nodeValue;return}if(n.nodeType!==1)return;if(n.matches&&n.matches('pre,.xx-ev,.thinking-panel,.message-actions,.action-buttons'))return;for(var c=n.firstChild;c;c=c.nextSibling)w(c)})(b);return (t.match(/[\u3400-\u9fff]/g)||[]).join('')}
function evInfo(c,mm){var t=(c.textContent||'').replace(/\s+/g,''),eh=djb(t)+':'+t.length,all=cjkAll(mm,c),old=cjkAll(mm,c,1);/* old：這次修正之前的取法，認得更新前在手機記下的指紋 */for(var i=sigs.length-1;i>=0;i--){var g=sigs[i];if(g[1]===eh&&g[2]&&(all.indexOf(g[2])>=0||old.indexOf(g[2])>=0||(all&&g[2].indexOf(all+TBAR)>=0))){if(all.indexOf(g[2])<0)sigPut({k:g[0],eh:eh,smp:all.length>60?all.slice(20,60):all});return {k:g[0]}}}var smp=all.length>60?all.slice(20,60):all;return {k:'k2:'+eh+':'+djb(smp),eh:eh,smp:smp}}
function evKey(c,mm){return evInfo(c,mm).k}
function sigPut(x){if(!x.eh)return;sigs.push([x.k,x.eh,x.smp]);if(sigs.length>300)sigs.splice(0,sigs.length-300);ls(SIGK,JSON.stringify(sigs))}
function nrm(t){return String(t||'').replace(/\s+/g,'').slice(0,200)}
function uFp(m){return 'u'+djb(nrm(userText(m)))}
function puOf(mm,all){var i=all.indexOf(mm);if(i<0)return '';var j=i-1;while(j>=0&&!isUser(all[j]))j--;if(j<0)return '';var p=j-1;while(p>=0&&isUser(all[p]))p--;var ph=p>=0?cjkAll(all[p]).slice(-40):'';return String(djb(nrm(userText(all[j]))+'|'+ph))}
var tlSig='',tlN=0,tlSent='',cvId='';function tlScan(){if(!ready||mpage()||waiting||!atEnd())return;var w=welc(),all=(w.i>0?w.all.slice(w.i):w.all).slice(-60),list=[];
all.forEach(function(m){if(isUser(m)){var t=userText(m);if(t)list.push(uFp(m))}else{var c=evNode(m);if(c){list.push(evKey(c,m));list.push(evKeyOld(c,m))}}});
if(!list.length)return;var sig=cvId+'|'+list.join(',');if(sig!==tlSig){tlSig=sig;tlN=0;return}if(++tlN<3||sig===tlSent)return;tlSent=sig;send({t:'tl',conv:cvId,list:list})}
function loreAdd(A,t){var keys=(A.lk||[]).slice(),pool=A.pool||[];if(!pool.length)return{obj:A.obj,keys:keys};var x=String(t||'').replace(/[​\s]/g,''),hit=pool.filter(function(e){return (e.a||[]).some(function(k){return k&&k.length>=2&&x.indexOf(k)>=0})}).slice(0,A.mx||6);if(!hit.length)return{obj:A.obj,keys:keys};
var o=JSON.parse(JSON.stringify(A.obj));hit.forEach(function(e){if(!Array.isArray(o[e.c]))o[e.c]=[];o[e.c].push(e.l);keys.push(e.k)});return{obj:o,keys:keys}}
function blkTxt(el){var c=el.cloneNode(true);[].forEach.call(c.querySelectorAll('br'),function(b){b.replaceWith('\n')});return (c.textContent||'').replace(/\n{3,}/g,'\n\n').trim()}
function isDlg(t){var m0=t.match(/^[「『][^」』]*[」』]/);return (!!m0&&m0[0].length===t.length)||/^[^\s：:「」]{1,10}[：:]\s*[「『]/.test(t)}
function parseMsg(item){var rt=bodyEl(item),out=[];
var els=rt.querySelectorAll('p,hc-btn,hc-collapse,.hc-hr,li');
[].forEach.call(els,function(el){var tg=el.tagName;
if(el.closest('pre,.sim-ev,hc-form,.action-buttons,.message-actions,.thinking-panel,#sim-root'))return;
if(tg!=='HC-COLLAPSE'&&el.closest('hc-collapse'))return;
if(tg!=='HC-BTN'&&el.closest('hc-btn'))return;
if(tg==='HC-BTN'){var t=blkTxt(el);if(t)out.push({k:'btn',s:(el.getAttribute('send')||t),t:t});return}
if(tg==='HC-COLLAPSE'){out.push({k:'col',h:el.getAttribute('title')||'',t:blkTxt(el)});return}
if(el.classList.contains('hc-hr')){out.push({k:'hr'});return}
if(el.classList.contains('hc-h1'))return;
var t2=blkTxt(el);if(!t2)return;
var c=el.classList,k=c.contains('hc-st')?'st':c.contains('hc-d')?'d':c.contains('hc-p')?'p':isDlg(t2)?'d':'p';out.push({k:k,t:t2})});
if(!out.length){var tx=vtxt(rt);if(tx)tx.split(/\n+/).forEach(function(l){l=l.trim();if(l)out.push({k:isDlg(l)?'d':'p',t:l})})}
return out}
function vis(a){var on=a.some(function(e){return e.getClientRects().length>0});return on?a.filter(function(e){return e.getClientRects().length>0}):a}
function msgs(sel){return vis([].slice.call(document.querySelectorAll(sel)).filter(function(m){return !root.contains(m)}))}
function isUser(m){return m.classList.contains('is-user')||m.getAttribute('data-lt-role')==='user'}
/* 開場白：同一對話裡重新開始時，舊的一輪留在畫面上，只取最後一則開場白之後；run 是開場白前一則訊息的雜湊，沒有就空字串 */
var WELK='你的世界'+'，由你決定';
function allMsgs(){var all=[].slice.call(document.querySelectorAll('.message-item,[data-lt="message"]')).filter(function(m){return !root.contains(m)&&!m.classList.contains('is-system-only')&&!m.classList.contains('summary-message')});return vis(all.filter(function(m){return !all.some(function(o){return o!==m&&o.contains(m)})}))}
function welc(){var all=allMsgs(),i=-1;for(var j=all.length-1;j>=0;j--){var m=all[j];if(!isUser(m)&&(bodyEl(m).textContent||'').indexOf(WELK)>=0){i=j;break}}
var run='';if(i>0){var pv=all[i-1];run=String(djb(vtxt(bodyEl(pv)).replace(/\s+/g,'').slice(0,300)))}return {all:all,i:i,el:i>=0?all[i]:null,run:run}}
function before(m,w){return !!(w&&m&&m!==w&&(m.compareDocumentPosition(w)&Node.DOCUMENT_POSITION_FOLLOWING))}
function userText(m){var t=vtxt(bodyEl(m)),i=t.indexOf(OPN);if(i>=0)t=t.slice(0,i);i=t.indexOf(TAILK);if(i>=0)t=t.slice(0,i);return t.replace(/🧭\s*已附面板狀態/g,'').trim()}
/* 整段對話：最近 40 則交給面板畫劇情串流 */
function histScan(){if(!ready)return;
var w=welc(),all=w.i>0?w.all.slice(w.i):w.all;
var items=[];all.slice(-40).forEach(function(m){if(isUser(m)){var t=userText(m);if(t)items.push({r:'u',t:t})}else{var b=parseMsg(m);if(b.length)items.push({r:'a',b:b,m:m})}});
/* 最新回覆的帳目還沒送進面板（ep）：面板先別用時空列校正時間，等帳目套用後再校正，免得經過時間加兩次 */
for(var q=items.length-1;q>=0;q--)if(items[q].r==='a'){var em=items[q].m,ec=evNode(em);if(ec&&!seen[evKey(ec,em)]&&!seen[evKeyOld(ec,em)])items[q].ep=1;break}
items.forEach(function(x){delete x.m});
var tg=tagW(w),sig=djb(JSON.stringify(items))+':'+items.length+':'+tg.cv;
if(sig!==histSig){histSig=sig;send({t:'hist',items:items,busy:waiting,cv:tg.cv,ft:tg.ft})}}
/* 對話 ID：沿用 v1.3 */
function cvWalkV(vn,d,o){if(!vn||d>400||typeof vn!=='object')return;if(vn.component){cvWalkI(vn.component,d+1,o);return}if(vn.suspense&&vn.suspense.activeBranch)cvWalkV(vn.suspense.activeBranch,d+1,o);if(Array.isArray(vn.children))for(var i=0;i<vn.children.length;i++)cvWalkV(vn.children[i],d+1,o)}
/* 手機版（2026-12 起）聊天頁元件沒有名字，只剩記憶面板 MemoryPanel 帶 conversationId：當備用，往上找帶 roleId 的聊天頁來判斷是不是這張卡、有沒有停用 */
function cvMem(ins){var p=ins,rid='',off=false;while(p){if(p.isDeactivated||p.isUnmounted)off=true;if(!rid)rid=String((p.props&&p.props.roleId)||(p.attrs&&p.attrs.roleId)||'');p=p.parent}return {props:{conversationId:ins.props.conversationId,roleId:rid},isDeactivated:off,isUnmounted:!!ins.isUnmounted,subTree:ins.subTree,mem:1}}
function cvWalkI(ins,d,o){if(!ins||d>400)return;var n=ins.type&&(ins.type.name||ins.type.__name);if(n==='rw-chatDetail'&&ins.props&&ins.props.conversationId)o.push(ins);else if(n==='MemoryPanel'&&ins.props&&ins.props.conversationId)o.push(cvMem(ins));else if((n==='conversation-notepad-modal'||n==='user-directive-modal')&&ins.props&&ins.props.conversationId){var pm=cvMem(ins);pm.pri=1;o.push(pm)}cvWalkV(ins.subTree,d+1,o)}
var cvPri=false;function convVue(){cvPri=false;try{var a=document.querySelector('#app'),r=a&&a.__vue_app__&&a.__vue_app__._instance;if(!r)return '';var o=[];cvWalkI(r,0,o);/* 電腦版：切換對話、打開右側對話記錄時 rw-chatDetail 會停在舊編號或消失，這兩個元件不會 */var pr=o.filter(function(x){return x.pri&&!x.isDeactivated&&!x.isUnmounted&&(!x.props.roleId||!ROLE||x.props.roleId===ROLE)});cvPri=pr.length>0;if(cvPri)return String(pr[pr.length-1].props.conversationId);o=o.filter(function(x){return !x.pri});var o1=o.filter(function(x){return !x.mem});if(o1.length)o=o1;if(!o.length)return '';/* 手機版 KeepAlive 會留下別張卡的聊天頁元件，它的 el 常是文字節點（舊判斷一律當成看得見），會讀到別張卡的對話編號：改看最近的元素、排除已停用的、roleId 不同的 */
var ok=function(x){if(x.isDeactivated||x.isUnmounted)return false;var rid=x.props&&x.props.roleId;if(rid&&ROLE&&String(rid)!==ROLE)return false;return true};var seeE=function(x){var el=x.subTree&&x.subTree.el;if(!el||!el.isConnected)return false;var n=el.nodeType===1?el:(el.parentElement);return !!n&&n.getClientRects().length>0};var c=o.filter(ok),v=c.filter(seeE);var id=String((v[v.length-1]||c[c.length-1]||o[o.length-1]).props.conversationId);if(id)window.__simVueLast=id;return id}catch(e){return ''}}
function netHook(){if(window.__simNetHook)return;window.__simNetHook=1;var P=XMLHttpRequest.prototype,O=P.open,S=P.send,re=/conversation[_-]?id["']?\s*[:=]\s*["']?([0-9a-f-]{36})/i;function rec(id){if(id){var cv=convVue()||window.__simVueLast||'';window.__simNet={id:id,vue:cv,at:Date.now()}}}P.open=function(m,u){this.__simu=String(u||'');return O.apply(this,arguments)};P.send=function(b){var x=this,u=x.__simu||'';try{if(u.indexOf('/role/loadConversation')>=0){var m=(u+' '+(typeof b==='string'?b:'')).match(re);if(m)rec(m[1])}else if(u.indexOf('/conversation/saveAndStartNew')>=0){x.addEventListener('load',function(){try{var t=String(x.responseText||''),j=JSON.parse(t),d=j&&(j.data||j.result)||{},id=d.conversationId||(t.match(re)||[])[1];rec(id)}catch(e){}})}}catch(e){}return S.apply(this,arguments)}}
function convId(){var v=convVue();if(cvPri)return v;var n=window.__simNet;if(n&&n.id&&n.vue===v)return n.id;return v}
/* 對話 ID 黏著：平台背景請求偶爾讓偵測到的 ID 跳回舊對話（玩家回報「玩到一半載入舊對話」）。
   畫面內容（開場白位置＋第一則玩家訊息）沒變時，不接受 ID 變更；內容換了才換對話。 */
var stick=null;function convFp(w){var us=(w.i>0?w.all.slice(w.i):w.all).filter(isUser);return w.run+'|'+(us.length?djb(userText(us[0]).slice(0,200)):'0')}
function stickId(id,w,u){var fp=convFp(w);if(!stick||!id){if(id)stick={id:id,fp:fp,u:u};return id}
if(id===stick.id){stick.fp=fp;stick.u=u;return id}
/* 同一段對話繼續往下（開頭相同、訊息只增不減）就當作 ID 誤判，沿用原本的對話 */
if(u>0&&fp===stick.fp&&u>=stick.u){stick.u=u;return stick.id}
stick={id:id,fp:fp,u:u};return id}
/* 開場白後第一則玩家訊息 */
function firstT(w){if(w.i<0)return '';for(var j=w.i+1;j<=w.i+3&&j<w.all.length;j++)if(isUser(w.all[j]))return userText(w.all[j]).slice(0,300);return ''}
/* 這批內容屬於哪個對話 */
function tagW(w){var u=(w.i>0?w.all.slice(w.i):w.all).filter(isUser).length;return {cv:stickId(convId(),w,u)||'',ft:firstT(w)}}
var cvLast=null,cvPrev='',cvN=0,autoK='';function convWatch(force){if(!ready)return;var ai=msgs('.message-item.is-ai,[data-lt="message"][data-lt-role="ai"]').length;if(!ai)return;var w=welc(),u=(w.i>0?w.all.slice(w.i):w.all).filter(isUser).length,id=stickId(convId(),w,u),ft=firstT(w),k=id+'|'+(u>0?1:0)+'|'+w.run+'|'+djb(ft);if(k!==cvPrev){cvPrev=k;cvN=0}cvN++;if(cvN<2)return;if(u===0&&!open&&autoK!==id+'|'+w.run){autoK=id+'|'+w.run;setOpen(true)}if(!force&&k===cvLast)return;cvLast=k;cvId=id;bcard();send({t:'conv',id:id,u:u,run:w.run,rv:2,ft:ft,bak:bakGet(id),role:ROLE||'',cloud:lg('sim.cloud.code')||''})}
/* 換 AI 模型（共用模組 lt-model.js，正本在 xiuxian-panel）：選模型頁期間暫停掃描對話 */
function mpage(){return !!(window.LTModel&&LTModel.busyPage())||location.pathname.indexOf('modelSelect')>=0}
function onMsg(e){var d=e.data;if(!d||d.lt!==1||!frame||e.source!==frame.contentWindow)return;
if(typeof d.t==='string'&&d.t.indexOf('model:')===0){if(window.LTModel)LTModel.handle(d);else send({t:d.t==='model:pick'?'model:res':d.t,ok:false,err:'模型切換模組還沒載入，請稍後再試'});return}
if(d.t==='hello'){ready=true;failHide();cvLast=null;histSig='';tlSent='';setTimeout(function(){if(window.LTModel)LTModel.handle({t:'model:cur?'})},800);setTimeout(histScan,300);setTimeout(function(){convWatch(true)},1200)}
else if(d.t==='min')setOpen(false);
else if(d.t==='open')setOpen(true);
else if(d.t==='brief'){brief={conv:d.conv||'',role:ROLE||'',data:d.data||null};ls(BRK,JSON.stringify(brief));bcard()}
else if(d.t==='bak')bakPut(d.conv,d.code);
else if(d.t==='cloud'){if(d.code)ls('sim.cloud.code',d.code);else try{localStorage.removeItem('sim.cloud.code')}catch(e){}}
else if(d.t==='fill')send({t:'fillres',s:fill(d.text,d.send,d.keep,d.safe)});
else if(d.t==='arm'){armed=d.off?null:{obj:d.obj,tail:d.tail,pool:Array.isArray(d.pool)?d.pool:[],lk:Array.isArray(d.lk)?d.lk:[],mx:d.mx|0||6}}
else if(d.t==='ingested'){delete wait[d.id];if(d.status==='later')return;mark(d.id)}}
window.addEventListener('message',onMsg);
/* 站內換到另一張卡：新卡的載入片段在舊載入器還在時就跑過了（看到 SIMP 就跳過），這裡幫它重跑一次 */
function rearm(){var n=0,t=setInterval(function(){if(window.SIMP||window.XXS||++n>40){clearInterval(t);return}
var im=[].slice.call(document.querySelectorAll('img[onerror*="SIM_MODE"],img[onerror*="XX_LOADER"]')).filter(function(i){var p=i.parentElement;return i.isConnected&&p&&p.getClientRects().length>0});
if(!im.length)return;clearInterval(t);var i=im[im.length-1],h=i.getAttribute('onerror');i.removeAttribute('onerror');i.setAttribute('onerror',h);i.src='data:,'+Date.now()},500)}
function dispose(){if(gone)return;gone=true;try{var ld=document.getElementById('sim-ld');if(ld)ld.remove()}catch(e){}clearInterval(timer);window.removeEventListener('message',onMsg);armed=null;try{if(L0&&L0.beforeSend)L0.beforeSend(null)}catch(e){}try{root&&root.remove()}catch(e){}if(window.SIMP&&window.SIMP.dispose===dispose)delete window.SIMP}
var st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
root=document.createElement('div');root.id='sim-root';
root.innerHTML='<div class="sim-card" style="display:none"></div><button class="sim-tog" data-b="on" style="display:none">狀態 ▴</button><button class="sim-fab" data-a="open"></button>';
frame=document.createElement('iframe');frame.setAttribute('title','sim-panel');frame.setAttribute('allow','clipboard-write');frame.src=URL_+(URL_.indexOf('?')<0?'?':'&')+'_='+Date.now();
root.insertBefore(frame,root.firstChild);
root.addEventListener('click',function(e){var f=e.target.closest('[data-f]');if(f){failHide();if(f.getAttribute('data-f')==='back')setOpen(false);else{frame.src=URL_+(URL_.indexOf('?')<0?'?':'&')+'_='+Date.now();watch()}return}var b=e.target.closest('[data-b]');if(b){bOpen=b.getAttribute('data-b')==='on';ls(BUIK,bOpen?'on':'off');bcard();return}var a=e.target.closest('[data-a]');if(a)setOpen(true)});
document.body.appendChild(root);ui();if(open)watch();try{netHook()}catch(e){}
window.SIMP={ver:'0.7',mode:MODE,dispose:dispose};
function ltmAttach(){if(window.LTModel)LTModel.attach({send:send,hide:function(){setOpen(false)}})}
if(window.LTModel)ltmAttach();else{var lm=document.createElement('script');lm.src=URL_.replace(/\?.*$/,'')+'loader/lt-model.js?_='+Math.floor(Date.now()/600000);lm.onload=ltmAttach;document.head.appendChild(lm)}
try{if(window.luna){
if(typeof luna.beforeSend==='function')luna.beforeSend(function(t){try{
if(typeof t!=='string'||!t.trim()||t.indexOf(OPN)>=0||!armed)return t;
var L=loreAdd(armed,t),out=t+'\n\n'+OPN+JSON.stringify(L.obj)+CLS+armed.tail;send({t:'consumed',lore:L.keys});wOn();return out}catch(e){return t}});
if(typeof luna.on==='function')luna.on('dispose',dispose);
if(typeof luna.on==='function')try{luna.on('conversation:switch',function(){stick=null;cvLast=null;histSig='';setTimeout(function(){convWatch(true);histScan()},600)})}catch(e){}
if(typeof luna.on==='function')luna.on('message:done',function(){wOff();setTimeout(function(){try{scan();histScan()}catch(e){}},300)})}}catch(e){}
function thinking(){try{var L=document.querySelectorAll('uni-text span');for(var i=L.length-1;i>=0;i--){if((L[i].textContent||'').trim()==='思考'+'中')return true}}catch(e){}return false}
timer=setInterval(function(){try{var r=new window.URL(location.href).searchParams.get('roleId');if(r&&ROLE&&r!==ROLE){dispose();rearm();return}
if(!r){if(!away){away=true;if(root)root.style.display='none'}return}
if(away){away=false;cvLast=null;histSig=''}
if(root)root.style.display=location.pathname.indexOf('historySelect')<0?'':'none';
if(!root.isConnected){dispose();return}
var g=document.body.innerText.indexOf('正在'+'回覆')>=0||thinking()||!!document.querySelector('[data-lt="send"].is-stop');if(g){gseen=Date.now();wOn()}else if(waiting&&Date.now()-gseen>2500&&Date.now()-wStart>3000)wOff();if(waiting)ui();
if(!document.hidden&&!mpage()){scan();histScan();convWatch();tlScan();if(window.LTModel)LTModel.tick()}}catch(e){}},1000);
})();
