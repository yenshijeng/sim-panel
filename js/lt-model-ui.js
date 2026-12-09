/* LT 模型切換（面板端）v1.0：面板頂欄的「目前模型」按鈕＋選模型視窗。搭配宿主端 loader/lt-model.js。
 * 用法：LTModelUI.init({ post: 傳訊息給載入器, mount: 放按鈕的元素, before: 插在哪個子元素前面(可省), toast: 提示函式(可省), busy: 回傳 AI 是否正在回覆(可省),
 *        recommend: [{ family:'Claude Sonnet 4.5', line:'凌波', note:'一句說明' }](可省) })
 *       收到載入器訊息時：if (d.t.indexOf('model:') === 0) LTModelUI.handle(d)
 * 自帶樣式，顏色可用 CSS 變數 --ltm-bg、--ltm-pane、--ltm-line、--ltm-ink、--ltm-dim、--ltm-accent 覆寫。 */
(function () {
  if (window.LTModelUI) return;
  var o = null, cur = '', groups = null, tab = '', q = '', wait = '', btn = null, box = null;
  var CSS = '.ltm-btn{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--ltm-pane,#212930);color:var(--ltm-ink,#e6e1d6);border:1px solid var(--ltm-line,#2f3a43);border-radius:6px;padding:3px 10px;font:inherit;font-size:13px;cursor:pointer}' +
    '.ltm-btn:hover{border-color:var(--ltm-accent,#d8b46a)}' +
    '.ltm-ov{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center}' +
    '.ltm-box{width:min(760px,96vw);height:min(640px,92vh);display:flex;flex-direction:column;background:var(--ltm-bg,#1a2026);color:var(--ltm-ink,#e6e1d6);border:1px solid var(--ltm-accent,#d8b46a);border-radius:10px;overflow:hidden;font-size:14px}' +
    '.ltm-hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--ltm-line,#2f3a43)}.ltm-hd b{font-size:16px;color:var(--ltm-accent,#d8b46a)}.ltm-hd small{flex:1;color:var(--ltm-dim,#9aa3a8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ltm-x{background:none;border:0;color:var(--ltm-dim,#9aa3a8);font-size:20px;cursor:pointer}' +
    '.ltm-bar{display:flex;gap:8px;padding:8px 12px;border-bottom:1px solid var(--ltm-line,#2f3a43)}.ltm-bar input{flex:1;min-width:0;background:var(--ltm-pane,#212930);color:inherit;border:1px solid var(--ltm-line,#2f3a43);border-radius:6px;padding:5px 8px;font:inherit}' +
    '.ltm-tabs{display:flex;gap:6px;overflow-x:auto;padding:8px 12px;border-bottom:1px solid var(--ltm-line,#2f3a43);flex:0 0 auto}.ltm-tabs button{flex:0 0 auto;background:var(--ltm-pane,#212930);color:var(--ltm-dim,#9aa3a8);border:1px solid var(--ltm-line,#2f3a43);border-radius:14px;padding:2px 10px;font:inherit;font-size:13px;cursor:pointer}.ltm-tabs button.on{color:var(--ltm-accent,#d8b46a);border-color:var(--ltm-accent,#d8b46a)}' +
    '.ltm-list{flex:1;overflow-y:auto;padding:6px 12px 12px}' +
    '.ltm-fam{padding:8px 0;border-bottom:1px dashed var(--ltm-line,#2f3a43)}.ltm-fam .nm{font-weight:bold}.ltm-fam .nm i{font-style:normal;font-weight:normal;font-size:12px;color:var(--ltm-dim,#9aa3a8);margin-left:6px}.ltm-fam .ds{font-size:12px;color:var(--ltm-dim,#9aa3a8);margin:2px 0 4px}.ltm-fam .rc{font-size:12px;color:var(--ltm-accent,#d8b46a)}' +
    '.ltm-lines{display:flex;flex-wrap:wrap;gap:6px}.ltm-ln{background:var(--ltm-pane,#212930);color:inherit;border:1px solid var(--ltm-line,#2f3a43);border-radius:6px;padding:3px 8px;font:inherit;font-size:13px;cursor:pointer}.ltm-ln:hover{border-color:var(--ltm-accent,#d8b46a)}.ltm-ln.cur{border-color:var(--ltm-accent,#d8b46a);color:var(--ltm-accent,#d8b46a)}.ltm-ln small{color:var(--ltm-dim,#9aa3a8)}' +
    '.ltm-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:4px;vertical-align:middle;background:#888}.ltm-dot.green{background:#6fbf9f}.ltm-dot.yellow{background:#d8b46a}.ltm-dot.red{background:#d9645a}' +
    '.ltm-ft{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--ltm-line,#2f3a43);font-size:12px;color:var(--ltm-dim,#9aa3a8)}.ltm-ft span{flex:1}.ltm-ft button{background:var(--ltm-pane,#212930);color:inherit;border:1px solid var(--ltm-line,#2f3a43);border-radius:6px;padding:3px 10px;font:inherit;font-size:12px;cursor:pointer}' +
    '@media (max-width:700px){.ltm-btn{max-width:120px;font-size:12px;padding:3px 6px}}' +
    '.ltm-msg{padding:30px 12px;text-align:center;color:var(--ltm-dim,#9aa3a8)}.ltm-err{color:#d9645a}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { if (o && o.toast) o.toast(t); }
  function short(c) { return c ? c : '選擇模型'; }
  function setCur(c) { if (c) cur = c; if (btn) { btn.textContent = '🤖 ' + short(cur); btn.title = cur ? '目前模型：' + cur + '（點一下更換）' : '更換 AI 模型'; } }
  function isCur(f, l) { return cur && cur.indexOf(f) === 0 && cur.indexOf(l) > f.length; }
  function famHtml(g, f, rc) {
    var tag = [f.iq ? '智力 ' + f.iq : '', f.rank ? '用量第 ' + f.rank + ' 名' : '', f.member ? '👑 會員' : ''].filter(Boolean).join('・');
    return '<div class="ltm-fam"><div class="nm">' + esc(f.f) + (tag ? '<i>' + esc(tag) + '</i>' : '') + '</div>' +
      (rc ? '<div class="rc">★ ' + esc(rc) + '</div>' : '') + (f.d ? '<div class="ds">' + esc(f.d) + '</div>' : '') +
      '<div class="ltm-lines">' + f.lines.map(function (l) {
        return '<button class="ltm-ln' + (isCur(f.f, l.line) ? ' cur' : '') + '" data-g="' + esc(g) + '" data-f="' + esc(f.f) + '" data-l="' + esc(l.line) + '" title="' + esc((l.up != null ? '24 小時可用率 ' + l.up + '%' : '') + (l.free ? '　無限卡可用' : '')) + '">' +
          '<span class="ltm-dot ' + esc(l.st) + '"></span>' + esc(l.line) + (l.member ? ' 👑' : '') + ' <small>' + esc(l.cost) + (l.free ? '・無限卡' : '') + '</small></button>';
      }).join('') + '</div></div>';
  }
  function findFam(name) { var r = null; (groups || []).some(function (g) { return g.fams.some(function (f) { if (f.f === name) { r = { g: g.g, f: f }; return true; } }); }); return r; }
  function body() {
    if (!box) return;
    var L = box.querySelector('.ltm-list'), T = box.querySelector('.ltm-tabs');
    if (wait) { L.innerHTML = '<div class="ltm-msg">' + esc(wait) + '</div>'; return; }
    if (!groups) { L.innerHTML = '<div class="ltm-msg">讀取模型清單中…</div>'; return; }
    var rec = (o.recommend || []).filter(function (r) { return findFam(r.family); });
    var tabs = (rec.length ? ['推薦'] : []).concat(groups.map(function (g) { return g.g; }));
    if (!tab || tabs.indexOf(tab) < 0) tab = tabs[0];
    T.innerHTML = tabs.map(function (t) { return '<button data-tab="' + esc(t) + '"' + (t === tab && !q ? ' class="on"' : '') + '>' + esc(t) + '</button>'; }).join('');
    var h = '';
    if (q) {
      var seen = {}, k = q.toLowerCase();
      groups.forEach(function (g) { g.fams.forEach(function (f) { if (seen[f.f] || (f.f + ' ' + f.d).toLowerCase().indexOf(k) < 0) return; seen[f.f] = 1; h += famHtml(g.g, f); }); });
      if (!h) h = '<div class="ltm-msg">找不到符合的模型</div>';
    } else if (tab === '推薦') {
      rec.forEach(function (r) { var x = findFam(r.family), f = JSON.parse(JSON.stringify(x.f)); if (r.line) f.lines = f.lines.filter(function (l) { return l.line === r.line; }).concat(f.lines.filter(function (l) { return l.line !== r.line; })); h += famHtml(x.g, f, r.note || '這張卡建議'); });
    } else {
      var g = groups.filter(function (x) { return x.g === tab; })[0];
      h = g ? g.fams.map(function (f) { return famHtml(g.g, f); }).join('') : '';
    }
    L.innerHTML = h;
  }
  function open() {
    if (box) return;
    var ov = document.createElement('div'); ov.className = 'ltm-ov';
    ov.innerHTML = '<div class="ltm-box"><div class="ltm-hd"><b>🤖 選擇 AI 模型</b><small></small><button class="ltm-x" data-x="1">✕</button></div>' +
      '<div class="ltm-bar"><input type="search" placeholder="搜尋模型名稱"></div><div class="ltm-tabs"></div><div class="ltm-list"></div>' +
      '<div class="ltm-ft"><span>點數照平台規則計算。上下文容量、思考深度等進階設定請用平台選單。</span><button data-native="1">打開平台選單</button></div></div>';
    document.body.appendChild(ov); box = ov;
    box.querySelector('.ltm-hd small').textContent = cur ? '目前：' + cur : '';
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.closest('[data-x]')) { if (!wait) close(); return; }
      if (e.target.closest('[data-native]')) { o.post({ t: 'model:native' }); close(); return; }
      var tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; q = ''; box.querySelector('input').value = ''; body(); return; }
      var ln = e.target.closest('.ltm-ln'); if (!ln || wait) return;
      if (isCur(ln.dataset.f, ln.dataset.l)) { toast('已經在用這個模型'); return; }
      if (o.busy && o.busy()) { toast('AI 正在回覆，等它寫完再換模型'); return; }
      wait = '正在切換為 ' + ln.dataset.f + ' · ' + ln.dataset.l + '…'; body();
      o.post({ t: 'model:pick', group: ln.dataset.g, family: ln.dataset.f, line: ln.dataset.l });
    });
    box.querySelector('input').addEventListener('input', function () { q = this.value.trim(); body(); });
    body();
    o.post({ t: 'model:list' });
  }
  function close() { if (box) { box.remove(); box = null; } wait = ''; q = ''; }
  window.LTModelUI = {
    ver: '1.0',
    init: function (opt) {
      o = opt || {};
      if (!document.getElementById('ltm-css')) { var st = document.createElement('style'); st.id = 'ltm-css'; st.textContent = CSS; document.head.appendChild(st); }
      if (o.mount) { btn = document.createElement('button'); btn.className = 'ltm-btn'; btn.type = 'button'; if (o.before && o.before.parentNode === o.mount) o.mount.insertBefore(btn, o.before); else o.mount.appendChild(btn); btn.addEventListener('click', open); setCur(''); }
      setTimeout(function () { o.post({ t: 'model:cur?' }); }, 1500);
    },
    open: open,
    current: function () { return cur; },
    handle: function (d) {
      if (d.t === 'model:cur') { setCur(d.cur); if (box) box.querySelector('.ltm-hd small').textContent = cur ? '目前：' + cur : ''; }
      else if (d.t === 'model:list') {
        if (d.cur) setCur(d.cur);
        if (d.err) { groups = null; if (box) box.querySelector('.ltm-list').innerHTML = '<div class="ltm-msg ltm-err">' + esc(d.err) + '<br>可以按下方「打開平台選單」自己選。</div>'; return; }
        groups = d.groups || []; body();
      }
      else if (d.t === 'model:res') {
        wait = '';
        if (d.cur) setCur(d.cur);
        if (d.ok) { toast('已切換為 ' + d.cur); close(); }
        else if (box) { body(); var L = box.querySelector('.ltm-list'); L.insertAdjacentHTML('afterbegin', '<div class="ltm-msg ltm-err">切換失敗：' + esc(d.err || '原因不明') + '<br>可以按下方「打開平台選單」自己選。</div>'); }
        else toast('切換失敗：' + (d.err || '原因不明'));
      }
    }
  };
})();
