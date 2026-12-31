/* 畫面流程：三欄、劇情串流、開局表單、確認畫面、手動修改、與載入器通訊 */
(function () {
  var E = SIM.engine, ST = SIM.store, PK = SIM.pack;
  var DEMO = window.parent === window || /[?&]demo=1/.test(location.search);
  var MODE = /[?&]mode=adult/.test(location.search) ? 'adult' : 'all';
  if (MODE === 'adult') { document.documentElement.classList.add('adult'); var bdg = document.createElement('div'); bdg.className = 't-cell t-adult'; bdg.textContent = '🔞 成人版'; bdg.title = '成人向：親密完整描寫、戰鬥與暴力更直接；所有角色皆成年'; var tp = document.getElementById('top'); if (tp) tp.insertBefore(bdg, tp.firstChild); }
  var TAIL = '\n（以上是面板狀態，以此為準；時空列照抄時間與地點。這回合只要有資源增減、得失物品、換地點、新人物登場、在場人物變動、時間經過，就要在正文後輸出 sim 區塊；已登記的人物有了新名字，npc 事件用新名字並加 was 寫舊名。）';
  var S = null, conv = '', userCnt = 0, busy = false, hist = [], itemTab = '', turn = 0, recent = {}, curRun = ''; var curRv = 0;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }

  /* ---------- 通訊 ---------- */
  function post(m) { if (DEMO) return demoHandle(m); try { parent.postMessage(Object.assign({ lt: 1 }, m), '*'); } catch (e) {} }
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.lt !== 1) return;
    if (d.t === 'hist') { hist = d.items || []; histTag = { cv: d.cv, ft: d.ft }; renderStream(); setBusy(!!d.busy); if (!d.busy) stPlace(); }
    else if (d.t === 'busy') setBusy(!!d.on);
    else if (typeof d.t === 'string' && d.t.indexOf('model:') === 0 && window.LTModelUI) { LTModelUI.handle(d); cfModelTxt(); }
    else if (d.t === 'conv') { curRv = d.rv | 0; curFt = d.ft || ''; onConv(d.id || '', d.u | 0, d.run || '', d.bak || '', d.role || '', d.cloud || ''); }
    else if (d.t === 'events') onEvents(d);
    else if (d.t === 'tl') { if (S && d.conv === rawConv) RW.timeline(d); }
    else if (d.t === 'consumed') onConsumed(d.lore || []);
    else if (d.t === 'fillres') { if (d.s && d.s.indexOf('已送出') < 0) toast(d.s); }
  });

  /* 頂欄與開局表單的「AI 模型」按鈕（共用模組 js/lt-model-ui.js，宿主端 loader/lt-model.js，正本在 xiuxian-panel） */
  if (window.LTModelUI && !DEMO) LTModelUI.init({ post: post, mount: document.querySelector('.t-tools'), before: document.querySelector('.t-tools [data-a="menu"]'), toast: function (t) { toast(t); }, busy: function () { return busy; }, recommend: [
    { family: 'Claude Sonnet 4.5', line: '凌波', note: '大模型首選：世界設計、人物與記帳最穩，無限卡可用' },
    { family: 'Gemini 3.8 Flash', line: '曙光', note: '點數較低的大模型' },
    { family: 'DeepSeek V4 Pro', line: '凌波', note: '平價推薦：世界設計與開局穩定，無限卡可用' },
    { family: 'DeepSeek V4 Flash', line: '凌波', note: '最省點數，長時間遊玩首選，無限卡可用' },
    { family: 'DeepSeek V4.1 Flash', line: '凌波', note: '省點數，正文偏短' }
  ] });
  function cfModelTxt() { var b = document.getElementById('cfModel'); if (b && window.LTModelUI) b.textContent = '🤖 ' + (LTModelUI.current() || '選擇模型'); }

  /* 回溯／重說／改寫（共用模組 LTRewind，正本在 xiuxian-panel）：最近 10 回合的快照，平台刪掉或換掉訊息時把數值退回去 */
  var RW = window.LTRewind;
  RW.init({ get: function () { return S; }, set: function (s) {
      S = E.migrate(s); save(); render(); arm(); post({ t: 'brief', data: E.brief(S), conv: conv });
      if (S.phase === 'setup' && S.draft) openConfirm(); else { closeModal(); checkEnd(); }
    }, store: ST, key: function () { return 'rw:' + (conv || 'none'); },
    keep: ['ver', 'conv', 'created', 'runSig', 'runV', 'uSeen', 'opt', 'seq', 'role', 'mode'], toast: function (m) { toast(m); }, max: 10 });

  /* ---------- 存檔 ---------- */
  /* 存檔不能跨卡讀取（2026-12-11 作者定案）：存檔碼、沿用最近的角色、LunaTalk 頁面備份都要是同一張卡的。
     有 role 就比 role；沒有 role 的舊存檔比 mode；連 mode 都沒有的更舊存檔，帶成人數值的不能進全年齡卡。回傳空字串＝可以用 */
  function otherCard(s) {
    if (!s) return '';
    if (s.role && curRole && s.role !== curRole) return 'role';
    if (s.mode && s.mode !== MODE) return 'mode';
    if (!s.mode && MODE === 'all' && s.adult) return 'mode';
    return '';
  }
  var OTHER_MSG = '這是另一張卡的存檔，不能匯入（全年齡版與成人版的存檔不能互相使用）';
  function key() { return 'conv:' + (conv || 'none'); }
  function save() {
    if (!S) return;
    if (curRole && !S.role) S.role = curRole;
    if (!S.mode) S.mode = MODE;
    if (curRv && S.runSig === curRun) S.runV = curRv;
    S.savedAt = Date.now();   /* 最後存檔時間：雲端衝突時比較新舊用 */
    ST.set(key(), S); ST.set('last.' + MODE, { conv: conv, mode: MODE, role: curRole || S.role || '', name: S.player.name, world: S.pack.name, at: Date.now() });
    arm();
    post({ t: 'brief', data: E.brief(S), conv: conv });
    bak();
    if (SIM.img) SIM.img.sync(S);
    cloudSoon();
  }
  /* 備份到 LunaTalk 頁面（載入器那邊的 localStorage）：瀏覽器封鎖第三方儲存時，重新整理後還能讀回。圖片不備份，讀回後重畫 */
  var bakT = 0;
  function bak() {
    clearTimeout(bakT);
    bakT = setTimeout(function () { if (!S || !conv) return; try { post({ t: 'bak', conv: conv, code: ST.exportCode(S) }); } catch (e) {} }, 800);
  }
  var noStoreWarned = false;
  ST.probe().then(function (ok) {
    if (ok || noStoreWarned) return; noStoreWarned = true;
    setTimeout(function () { toast('瀏覽器封鎖了面板儲存，存檔改備份在 LunaTalk 頁面；重要進度請另外匯出存檔碼'); }, 1500);
  });
  SIM.img.onDone(function () { if (!S) return; ST.set(key(), S); render(); renderStream(); updArt(); });
  function updArt() { var n = SIM.img.pending(); $('tArt').hidden = !n; $('tArt').textContent = '🎨 畫圖中 ' + n; }
  setInterval(updArt, 3000);
  /* 剪影：生圖還沒好或失敗時用 */
  function sil(sex) {
    var c = sex === '女' ? '#b07a8f' : sex === '男' ? '#6f8fb0' : '#8a8f98';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#212930"/><circle cx="32" cy="24" r="12" fill="' + c + '"/><path d="M10 64c2-16 12-24 22-24s20 8 22 24z" fill="' + c + '"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  function pic(src, alt, cls) {
    return '<span class="' + cls + '">' + esc(String(alt || '？').slice(0, 1)) +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '</span>';
  }
  function arm() {
    if (!S || S.phase !== 'play') { post({ t: 'arm', off: true }); return; }
    var pool = E.pool(S).filter(function (p) { return !(recent[p.k] && turn - recent[p.k] < 3); });
    post({ t: 'arm', obj: E.compact(S), tail: TAIL, pool: pool, lk: [], mx: 6 });
  }
  /* 上回合更正（S.fix）跟著這則訊息送出後就清掉 */
  function onConsumed(keys) { turn++; keys.forEach(function (k) { recent[k] = turn; }); if (S && S.fix) { delete S.fix; save(); } arm(); }

  /* run：同一個對話「重新開始」後，開場白前一則訊息的雜湊 */
  var rawConv = '', curRole = '';
  /* 換對話時聊天畫面先換、面板存檔晚一兩秒才換：載入器送來的帳目與整段對話附上它屬於哪個對話（cv＝平台對話編號、ft＝開場白後第一則玩家訊息），
     和目前的存檔對不上就先不寫入（帳目回 later，載入器稍後再送）。沒有 cv 是舊載入器，照舊放行 */
  var curFt = '', histTag = {};
  function mineMsg(d) {
    return !!S && (d.cv === undefined ||
      ((!d.cv || d.cv === rawConv) && (!d.ft || !curFt || d.ft === curFt)));
  }
  function onConv(id, u, run, bakCode, role, hostCode) {
    var same = !!S && id === rawConv, mine = S;
    cloudHost(hostCode);
    if (id !== rawConv || (role || '') !== curRole) cloudSwitch();
    rawConv = id; conv = id; curRole = role || ''; userCnt = u; curRun = run || '';
    loadConv(u, bakCode, same, mine, false);
  }
  function loadConv(u, bakCode, same, mine, alt) {
    ST.get(key()).then(function (s) {
      /* 儲存空間讀不到，但面板手上就是這個對話的角色：照用，不要清掉 */
      if (!s && same && S === mine) { s = JSON.parse(JSON.stringify(S)); ST.set(key(), s); }
      /* 再不行就用 LunaTalk 頁面裡的備份 */
      if (!s && bakCode) { try { var b = ST.importCode(bakCode); if (b && b.player && b.pack && !otherCard(b)) { s = b; ST.set(key(), s); toast('已從備份讀回：' + b.player.name); } } catch (e) {} }
      /* 讀到的是另一張卡的存檔（模式或卡片不同）：對話編號被平台給錯了（手機版常見）。不載入、也不能蓋掉它，這個對話改用分開的存檔位置 */
      if (s && !alt && ((s.mode && s.mode !== MODE) || (s.role && curRole && s.role !== curRole))) {
        conv = rawConv + '@' + (curRole || MODE);
        return loadConv(u, '', false, mine, true);
      }
      /* run 的算法在載入器改過（手機版原本讀不到開場白、電腦與手機算出來不同）。兩邊算法版本不同時不能拿來比，
         否則更新後會把玩家目前的角色當成舊的收走：只把編號換成新的。真的重新開始時 u 是 0，由下面的檢查處理 */
      if (s && curRun && s.runSig !== undefined && (s.runV | 0) !== curRv) { if (curRv > (s.runV | 0)) { s.runSig = curRun; s.runV = curRv; ST.set(key(), s); } }
      else if (s && curRun && s.runSig !== undefined && s.runSig !== curRun) {
        ST.set(key() + '~old~' + (s.runSig || '0'), s);
        s = null; ST.del(key()); RW.load().then(function () { RW.clear(); });
        toast('偵測到這個對話重新開始，舊角色已備份');
      }
      /* 平台的「刪除」是清空整段對話、對話編號不變：畫面只剩開場白，存檔卻已經開局過 → 當成重新開始，舊角色備份起來 */
      if (s && u === 0 && (s.uSeen === undefined ? s.phase === 'play' : s.uSeen > 0)) {
        ST.set(key() + '~old~' + Date.now(), s); ST.del(key()); clearTimeout(bakT); post({ t: 'bak', conv: conv, code: '' }); post({ t: 'brief', data: null, conv: conv });
        s = null; RW.load().then(function () { RW.clear(); }); toast('這個對話被清空重來了，舊角色已備份');
      }
      if (s && u > (s.uSeen | 0)) { s.uSeen = u; ST.set(key(), s); }
      if (s && s.runSig === undefined) { s.runSig = curRun; ST.set(key(), s); }
      if (s && MODE === 'all' && s.adult) s = PK.stripAdult(s);
      RW.load();
      /* 換到有存檔的對話：上一個對話留下的視窗（例如建立世界表單）要關掉 */
      if (s && !same) closeModal();
      if (s) { S = E.migrate(s); SIM.img.retryFailed(S); render(); arm(); post({ t: 'brief', data: E.brief(S), conv: conv }); SIM.img.sync(S); resume(); cloudCheck(); stPlace(); return; }
      S = null; render(); arm();
      if (u === 0) openCreate(); else openNoSave();
    });
  }
  /* 讀到存檔後：建立世界階段要接回確認畫面 */
  function resume() {
    if (!S) return;
    if (S.phase === 'setup') { if (S.draft) openConfirm(); else waitWorld(); }
    else checkEnd();
  }

  function parseBlock(text) { return SIM.parseBlock(text); }
  function onEvents(d) {
    /* AI 還在打字時不讀：半截的區塊會被修復成「完整」的，打完又再套用一次 */
    if (!S || busy || !mineMsg(d)) { post({ t: 'ingested', id: d.id, status: 'later' }); return; }
    var j = parseBlock(d.text);
    if (!j) { post({ t: 'ingested', id: d.id, status: 'ok', msg: '事件格式無法解析，已略過' }); if (S.phase === 'setup') worldFail('世界設定的格式寫壞了'); return; }
    if (S.phase === 'setup') {
      var w = j.events.filter(function (e) { return e && e.type === 'world'; })[0];
      post({ t: 'ingested', id: d.id, status: 'ok' });
      if (!w) { worldFail('AI 沒有回傳 world 事件'); return; }
      E.applyWorld(S, w); S.awaitWorld = 0; save(); render(); openConfirm();
      return;
    }
    /* 已經套用過的回覆不重套（換裝置、雲端載入、重新整理後載入器沒記到時） */
    if ((S.evd || []).indexOf(d.id) >= 0 || (d.alt && (S.evd || []).indexOf(d.alt) >= 0)) { post({ t: 'ingested', id: d.id, status: 'ok' }); return; }
    /* 更早回合的回覆換了指紋又被送來（換模板、重畫），後面的回合都已套用過：只記下、不重套 */
    if (RW.beforeEvents({ id: d.id, pu: d.pu }) === 'stale') { S.evd = (S.evd || []).concat(d.id).slice(-40); save(); post({ t: 'ingested', id: d.id, status: 'ok' }); return; }
    var r = E.apply(S, j.events);
    S.evd = (S.evd || []).concat(d.id).slice(-40);
    S.turns = (S.turns | 0) + 1;   /* 這份存檔套用過幾回合（雲端衝突時比較進度用；回溯會跟著退回） */
    save(); render();
    post({ t: 'ingested', id: d.id, status: 'ok', msg: r.msg });
    if (r.msg) toast(r.msg);
    checkEnd();
  }

  /* ---------- 送出 ---------- */
  function sendText(t) {
    t = String(t || '').trim(); if (!t || busy) return;
    if (!S) { toast('請先建立世界'); return; }
    if (S.phase !== 'play') { toast('世界還沒確認'); return; }
    if (S.dead) { checkEnd(); return; }
    post({ t: 'fill', text: t, send: true, keep: true });
    $('input').value = '';
  }
  $('sendBtn').onclick = function () { sendText($('input').value); };
  $('input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(this.value); }
  });
  function draft(t) { var i = $('input'); i.value = t; i.focus(); i.setSelectionRange(t.length, t.length); }
  document.querySelector('.quick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-q]'); if (!b) return;
    if (!S || S.phase !== 'play') { toast('請先建立世界'); return; }
    var q = b.dataset.q, place = S.place || '這裡', who = S.scene[0];
    if (q === 'explore') draft('我在' + place + '四處探查。');
    else if (q === 'talk') draft(who ? '我向' + who + '搭話：「」' : '我找附近的人搭話：「」');
    else if (q === 'look') draft('我停下來，仔細觀察四周。');
    else if (q === 'rest') draft('我找個安全的地方休息一陣子。');
  });

  var lastBusy = false;
  function setBusy(v) {
    busy = v; $('busy').hidden = !v; $('sendBtn').disabled = v;
    if (v && !setBusy.t0) setBusy.t0 = Date.now();
    if (!v) setBusy.t0 = 0;
    /* 建立世界階段：AI 回完了卻沒收到 world 事件 → 給退路 */
    if (lastBusy && !v && S && S.phase === 'setup' && S.awaitWorld) {
      var at = S.awaitWorld;
      setTimeout(function () { if (S && S.phase === 'setup' && S.awaitWorld === at && !S.draft) worldFail('AI 回完了，但沒有收到世界設定'); }, 5000);
    }
    lastBusy = v;
  }
  setInterval(function () {
    if (!busy || !setBusy.t0) return;
    var s = Math.floor((Date.now() - setBusy.t0) / 1000);
    $('busyT').textContent = (s < 20 ? 'AI 回覆中… ' : s < 60 ? '回應較慢，仍在等待… ' : '等很久了，可能卡住（可重新整理確認）… ') + s + ' 秒';
  }, 1000);

  /* 時空列換了地點但 AI 忘了寫 go：照時空列校正地點 */
  function stPlace() {
    if (!S || S.phase !== 'play' || S.dead) return;
    /* 別的對話的畫面、或只有開場白（新對話）時不讀 */
    if (!mineMsg(histTag) || !hist.some(function (h) { return h.r === 'u'; })) return;
    var last = null;
    for (var i = hist.length - 1; i >= 0; i--) if (hist[i].r === 'a') { last = hist[i]; break; }
    /* 這則回覆的帳目還沒套用（換對話後載入器正要補送）：等套用完、載入器重送 hist 再校正，免得經過時間加兩次 */
    if (last && last.ep) return;
    var st = last && (last.b || []).filter(function (b) { return b.k === 'st'; })[0];
    if (!st || st.t === S.lastSt) return;
    S.lastSt = st.t;
    var m = /[｜|]\s*(.+)$/.exec(st.t), pl = m && m[1].trim().slice(0, 30);
    if (pl && pl !== S.place) { S.place = pl; }
    /* 時間也以時空列為準：AI 寫了經過時間卻常漏送 time 事件，面板時間就跟正文對不上。
       往後最多 90 天、往前最多 1 天才校正，差太多視為 AI 寫錯，維持面板時間 */
    var tm = /(?:(\d{1,5})\s*年)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日[^\d｜|]{0,6}(\d{1,2})\s*[:：]\s*(\d{2})/.exec(st.t);
    if (tm && S.time) {
      var nt = { y: tm[1] ? +tm[1] : S.time.y, m: +tm[2], d: +tm[3], hh: +tm[4], mm: +tm[5] };
      var okv = nt.m >= 1 && nt.m <= 12 && nt.d >= 1 && nt.d <= 31 && nt.hh <= 23 && nt.mm <= 59;
      var am = function (t) { return (((t.y * 12 + t.m) * 31 + t.d) * 24 + t.hh) * 60 + t.mm; };
      var df = okv ? am(nt) - am(S.time) : 0;
      if (df && df <= 90 * 24 * 60 && df >= -24 * 60) S.time = nt;
    }
    save(); render(); post({ t: 'brief', data: E.brief(S), conv: conv }); arm();
  }

  /* ---------- 劇情串流 ---------- */
  function npcOf(name) {
    if (!S || !name) return null;
    if (S.npcs[name]) return S.npcs[name];
    var k, first, hit = null;
    for (k in S.npcs) {
      first = k.split(/[·・．.\s]/)[0];
      if (first === name || (name.length >= 2 && k.indexOf(name) >= 0) || (first.length >= 2 && name.indexOf(first) >= 0)) {
        if (hit) return null; hit = S.npcs[k];
      }
    }
    return hit;
  }
  function npcSrc(name) { var n = npcOf(name); return n ? (SIM.img.src(n.img) || sil(n.sex)) : ''; }
  function face(name) { return pic(npcSrc(name), name, 'fa'); }
  var CJK = '[㐀-鿿　-〿＀-￯]';
  var FW = { ',': '，', '?': '？', '!': '！', ':': '：', ';': '；' };
  function fw(s) {
    return String(s).replace(new RegExp('(' + CJK + ')\\s*([,?!:;])|([,?!:;])\\s*(?=' + CJK + ')', 'g'), function (m, a, p1, p2) { return a ? a + FW[p1] : FW[p2]; });
  }
  function renderBlocks(bl) {
    var h = '', btns = '';
    bl = bl.map(function (b) { var c = {}; for (var k in b) c[k] = (k === 't' || k === 'h') ? fw(b[k]) : b[k]; return c; });
    bl.forEach(function (b) {
      if (b.k === 'st') h += '<div class="st">' + esc(b.t) + '</div>';
      else if (b.k === 'd') {
        var m = /^【([^】]{1,12})】\s*([\s\S]*)$/.exec(b.t);
        if (m) h += '<p class="d">' + face(m[1]) + '<span><span class="nm">' + esc(m[1]) + '</span>' + esc(m[2]) + '</span></p>';
        else h += '<p>' + esc(b.t) + '</p>';
      }
      else if (b.k === 'btn') btns += '<button data-send="' + esc(b.s) + '">' + esc(b.t) + '</button>';
      else if (b.k === 'col') h += '<details><summary>' + esc(b.h || '展開') + '</summary><div style="white-space:pre-wrap">' + esc(b.t) + '</div></details>';
      else if (b.k === 'hr') h += '<hr>';
      else h += '<p>' + esc(b.t).replace(/\n/g, '<br>') + '</p>';
    });
    if (btns) h += '<div class="btns">' + btns + '</div>';
    return h;
  }
  function renderStream() {
    var box = $('stream'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = hist.map(function (it, i) {
      if (it.r === 'u') {
        var t = it.t;
        if (/^【建立世界】/.test(t)) t = '【建立世界】（開局表單已送出）';
        return '<div class="msg u"><div class="ub">' + esc(t) + '</div></div>';
      }
      var last = i === hist.length - 1;
      var bl = last ? it.b : (it.b || []).filter(function (b) { return b.k !== 'btn'; });
      if (!bl || !bl.length) return '';
      return '<div class="msg a">' + renderBlocks(bl) + '</div>';
    }).join('') || '<p class="small" style="text-align:center;margin-top:40px">劇情會顯示在這裡。</p>';
    if (atBottom || renderStream.first !== false) { box.scrollTop = box.scrollHeight; renderStream.first = false; }
  }
  $('stream').addEventListener('click', function (e) {
    var b = e.target.closest('[data-send]'); if (b) sendText(b.dataset.send);
  });

  /* ---------- 三欄 ---------- */
  function bar(v, d) { var p = d.max > d.min ? Math.round((v - d.min) / (d.max - d.min) * 100) : 0; return '<div class="bar"><i style="width:' + Math.max(0, Math.min(100, p)) + '%"></i></div>'; }
  function render() {
    var ready = S && S.phase === 'play';
    if (!ready) {
      ['tTime', 'tPlace', 'tHurt'].forEach(function (id) { $(id).textContent = '—'; });
      $('tRes').innerHTML = ''; $('tHint').textContent = S ? '建立世界中…' : '尚未建立世界';
      $('meName').textContent = S ? S.player.name : '—'; $('meSub').textContent = '';
      $('meAvatar').innerHTML = '<span class="av-in">？</span>'; $('meStats').innerHTML = '';
      $('meKv').innerHTML = ''; $('meSkills').innerHTML = ''; $('meLook').textContent = '';
      $('pendBox').hidden = true; $('scene').innerHTML = ''; $('npcs').innerHTML = ''; $('items').innerHTML = ''; $('quests').innerHTML = ''; $('itemTabs').innerHTML = '';
      $('sceneCount').textContent = ''; $('npcCount').textContent = '';
      return;
    }
    var p = S.player, pk = S.pack;
    $('tTime').textContent = E.timeLabel(S);
    $('tPlace').textContent = '📍 ' + (S.place || '未定');
    $('tRes').innerHTML = pk.res.map(function (r) { return '<span class="t-cell">' + esc(r.name) + ' ' + S.res[r.key] + '</span>'; }).join('');
    var hi = E.hurtIdx(S);
    $('tHurt').textContent = '❤ ' + S.hurt;
    $('tHurt').classList.toggle('warn', hi > 0 || !!S.dead);
    $('tHint').textContent = pk.name;

    var psrc = SIM.img.src(p.img) || sil(p.gender);
    $('meAvatar').outerHTML = '<div class="avatar" id="meAvatar" data-zoom="' + esc(SIM.img.src(p.img)) + '">' + pic(psrc, p.name, 'av-in') + '</div>';
    $('meName').textContent = p.name;
    $('meSub').textContent = [p.gender, p.age ? p.age + '歲' : '', p.who].filter(Boolean).join('・');
    $('meStats').innerHTML = pk.stats.map(function (d) {
      var v = S.stats[d.key];
      if (d.kind === 'ladder') return '<div class="stat"><span>' + esc(d.name) + '</span><b>' + esc(E.statLabel(S, d)) + '</b></div>' +
        '<div class="steps">' + d.steps.map(function (st, i) { return '<i' + (i <= v ? ' class="on"' : '') + ' title="' + esc(st) + '"></i>'; }).join('') + '</div>';
      return '<div class="stat"><span>' + esc(d.name) + '</span><b>' + esc(v) + '<small> / ' + d.max + '</small></b></div>' + (d.max - d.min <= 1000 ? bar(v, d) : '');
    }).join('');
    var kv = [['狀態', S.hurt]];
    pk.factions.forEach(function (f) { kv.push([f.name, String(S.rep[f.key] | 0)]); });
    $('meKv').innerHTML = kv.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd' + (r[0] === '狀態' && hi > 0 ? ' class="red"' : '') + '>' + esc(r[1]) + '</dd>';
    }).join('');
    $('skillTitle').textContent = pk.skillName;
    $('meSkills').innerHTML = p.skills.length ? p.skills.map(function (k) {
      return '<li data-tip="' + esc(k.desc) + '">' + esc(k.name) + '</li>';
    }).join('') : '<li class="empty">尚無</li>';
    $('meLook').textContent = p.look || '（未描述）';

    $('pendBox').hidden = !S.pending.length;
    $('pending').innerHTML = S.pending.map(function (q, i) {
      var e = q.e;
      return '<li><b>' + esc(e.name) + '</b> <small>' + (q.kind === 'skill' ? esc(pk.skillName) : esc(e.cat || '')) + '</small><br><small>' + esc(e.desc || '') + '</small>' +
        '<div class="pb"><button data-pend="' + i + '" data-ok="1">收下</button><button data-pend="' + i + '" data-ok="0">不收</button></div></li>';
    }).join('');

    var here = S.scene.filter(function (n) { return S.npcs[n]; });
    $('sceneCount').textContent = here.length ? '（' + here.length + '/4）' : '';
    $('scene').innerHTML = here.length ? here.map(npcCard).join('') : '<p class="small">目前沒有其他人在場。</p>';
    var others = Object.keys(S.npcs).filter(function (n) { return here.indexOf(n) < 0; })
      .sort(function (a, b) { return (S.npcs[b].upd || 0) - (S.npcs[a].upd || 0); });
    $('npcCount').textContent = others.length ? '（' + others.length + '）' : '';
    $('npcs').innerHTML = others.length ? others.map(npcCard).join('') : '<p class="small">還沒有其他認識的人。</p>';

    if (pk.itemCats.indexOf(itemTab) < 0) itemTab = pk.itemCats[0];
    $('itemTabs').innerHTML = pk.itemCats.map(function (c) {
      var n = S.items.filter(function (i) { return i.cat === c; }).length;
      return '<button data-tab="' + esc(c) + '"' + (c === itemTab ? ' class="on"' : '') + '>' + esc(c) + (n ? ' ' + n : '') + '</button>';
    }).join('');
    var its = S.items.filter(function (i) { return i.cat === itemTab; });
    $('items').innerHTML = its.length ? its.map(function (i) {
      var isrc = SIM.img.src(i.img);
      return '<div class="cell' + (isrc ? ' has-img' : '') + '"' + (isrc ? ' style="background-image:url(' + esc(isrc) + ')" data-zoom="' + esc(isrc) + '"' : '') + ' data-tip="' + esc(i.name + '：' + (i.desc || '') + (i.from ? '（' + i.from + '）' : '')) + '"><b>' + esc(i.name) + '</b>' + (i.n > 1 ? '<i>×' + i.n + '</i>' : '') + '</div>';
    }).join('') : '<div class="none">空</div>';

    var qs = S.quests.filter(function (q) { return !q.done; });
    $('quests').innerHTML = qs.length ? qs.map(function (q) {
      return '<li data-tip="' + esc(q.note || '') + '">' + esc(q.name) + ' <small>' + esc(q.stage || '') + '</small></li>';
    }).join('') : '<li class="empty">目前沒有</li>';
  }
  var REL_C = ['#8a8f98', '#9fb3c8', '#6fbf9f', '#5aa6d9', '#e08ab0', '#d8b46a', '#d9645a'];
  function relColor(rel) { var i = S.pack.rels.indexOf(rel); return REL_C[Math.max(0, i) % REL_C.length]; }
  function npcCard(n) {
    var v = S.npcs[n], c = relColor(v.rel), fv = (v.st && v.st.favor) | 0;
    var stats = PK.allNpcStats(S.pack).map(function (d) { return '<span class="ns' + (d.adult ? ' ad' : '') + '">' + esc(d.name) + ' ' + ((v.st && v.st[d.key]) | 0) + '</span>'; }).join('');
    var src = SIM.img.src(v.img);
    return '<details class="npc" style="border-left-color:' + c + '"><summary>' + face(n) +
      '<span class="nm"><b>' + esc(n) + '</b><small>' + esc([v.who, v.age ? v.age + '歲' : ''].filter(Boolean).join('・')) + '</small></span>' +
      '<span class="fv" style="color:' + c + '">' + esc(v.rel || '陌生') + ' ' + fv + '</span></summary>' +
      '<div class="bd">' + (src ? '<img class="npc-pic" src="' + esc(src) + '" data-zoom="' + esc(src) + '" alt="">' : '') +
      '<div class="nss">' + stats + '</div>' + (v.aka && v.aka.length ? '<small>曾用名：' + esc(v.aka.join('、')) + '</small><br>' : '') +
      esc(v.desc || '') + (v.where ? '<br>📍 ' + esc(v.where) : '') + (v.gone ? '<br>✝ ' + esc(v.gone) : '') +
      '<div class="npc-acts"><button data-ren="' + esc(n) + '">改名／合併</button></div></div></details>';
  }
  /* 改名／合併：劇情裡取了名字、或 AI 用新名字另建了一筆時用；下回合告訴 AI */
  function openRename(n) {
    if (!S || !S.npcs[n]) return;
    var others = Object.keys(S.npcs).filter(function (x) { return x !== n; });
    modal('<h3>改名／合併：' + esc(n) + '</h3><p class="small">劇情裡這個人有了新名字時用。新名字如果已經在人物欄（AI 另外建了一筆），兩筆會合併成一筆：好感取比較高的，關係、外貌、描述以新名字那筆為準，缺的用舊的補。</p>' +
      '<div class="fld"><label>新名字</label><input id="rnTo" maxlength="12" list="rnList" placeholder="例如：青篁"><datalist id="rnList">' + others.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist></div>' +
      '<p class="small" id="rnHint"></p><div class="nav"><button class="btn" data-a="close">取消</button><button class="btn pri" id="rnGo">確定</button></div>');
    var clean = function () { return ($('rnTo').value || '').replace(/[\s【】「」]/g, '').slice(0, 12); };
    $('rnTo').oninput = function () { var t = clean(); $('rnHint').textContent = t && t !== n && S.npcs[t] ? '「' + t + '」已經在人物欄，會把兩筆合併。' : ''; };
    $('rnTo').focus();
    $('rnGo').onclick = function () {
      var to = clean();
      if (!to || to === n) { toast('請輸入新名字'); return; }
      if (to === S.player.name) { toast('不能用主角的名字'); return; }
      var how = E.renameNpc(S, n, to); if (!how) return;
      S.fix = (S.fix ? S.fix + '；' : '') + '玩家更正：「' + n + '」現在叫「' + to + '」' + (how === 'merge' ? '，兩者是同一人' : '') + '，之後一律用「' + to + '」稱呼並送事件';
      save(); render(); closeModal(); toast(how === 'merge' ? '已把「' + n + '」併入 ' + to : n + ' 改名為 ' + to);
    };
  }
  ['scene', 'npcs'].forEach(function (id) {
    $(id).addEventListener('click', function (e) { var b = e.target.closest('[data-ren]'); if (b) openRename(b.dataset.ren); });
  });
  $('itemTabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]'); if (b) { itemTab = b.dataset.tab; render(); }
  });

  /* ---------- 提示、浮層 ---------- */
  var tip = $('tip');
  document.addEventListener('mouseover', function (e) {
    var t = e.target.closest('[data-tip]');
    if (!t || !t.dataset.tip) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip; tip.hidden = false;
    var r = t.getBoundingClientRect(), x = Math.min(r.left, innerWidth - 300), y = r.bottom + 6;
    if (y + 120 > innerHeight) y = r.top - tip.offsetHeight - 6;
    tip.style.left = Math.max(6, x) + 'px'; tip.style.top = Math.max(6, y) + 'px';
  });
  function modal(html, lock) { $('mBody').innerHTML = html; $('modal').hidden = false; if (lock) $('modal').dataset.lock = '1'; else delete $('modal').dataset.lock; }
  function closeModal() { $('modal').hidden = true; delete $('modal').dataset.lock; }
  var toastT = 0;
  function toast(s) { var t = $('toast'); t.textContent = s; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }

  document.addEventListener('click', function (e) {
    var z = e.target.closest('[data-zoom]');
    if (z && z.dataset.zoom) { modal('<img src="' + esc(z.dataset.zoom) + '" alt="" style="width:100%;border-radius:8px">'); return; }
    var a = e.target.closest('[data-a]'); if (!a) return;
    var act = a.dataset.a;
    if (act === 'close') { if (!$('modal').dataset.lock) closeModal(); }
    else if (act === 'min') post({ t: 'min' });
    else if (act === 'menu') openMenu();
    else if (act === 'cloud') { if (cs.st === 'conflict') openConflict(); else openMenu(); }
    else if (act === 'edit') openEdit();
    else if (act === 'world') openWorldInfo();
    else if (act === 'lore') modal('<h3>見聞</h3>' + (S && S.lore.length ? '<ul>' + S.lore.map(function (l) { return '<li><b>' + esc(l.name) + '</b>：' + esc(l.text) + '</li>'; }).join('') + '</ul>' : '<p>尚無。</p>'));
    else if (act === 'log') modal('<h3>紀事</h3>' + (S ? '<ul>' + S.log.slice().reverse().map(function (l) { return '<li><small>' + esc(l.t) + '</small> ' + esc(l.s) + '</li>'; }).join('') + '</ul>' : '<p>尚無。</p>'));
  });
  $('modal').addEventListener('click', function (e) { if (e.target === this && !this.dataset.lock) closeModal(); });
  $('mtabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-m]'); if (!b) return;
    $('app').dataset.m = b.dataset.m;
    [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
  });

  function openWorldInfo() {
    if (!S) return;
    var pk = S.pack, f = S.form || {};
    modal('<h3>世界設定：' + esc(pk.name) + '</h3><table>' +
      '<tr><th>類型</th><td>' + esc(f.type || '') + '</td></tr><tr><th>核心設定</th><td>' + esc(f.core || '') + '</td></tr>' +
      '<tr><th>基調</th><td>' + esc(f.tone || '') + '</td></tr><tr><th>特性</th><td>' + esc((f.traits || []).join('、')) + '</td></tr>' +
      '<tr><th>資源</th><td>' + esc(pk.res.map(function (r) { return r.name + '（單次上限 ' + r.cap + '）'; }).join('、')) + '</td></tr>' +
      '<tr><th>屬性</th><td>' + esc(pk.stats.map(function (d) { return d.name + (d.kind === 'ladder' ? '：' + d.steps.join('→') : '（' + d.min + '～' + d.max + '）'); }).join('；')) + '</td></tr>' +
      '<tr><th>狀態</th><td>' + esc(pk.hurt.join('→')) + '</td></tr>' +
      (pk.factions.length ? '<tr><th>勢力</th><td>' + esc(pk.factions.map(function (x) { return x.name; }).join('、')) + '</td></tr>' : '') +
      '<tr><th>人物數值</th><td>' + esc(PK.allNpcStats(pk).map(function (d) { return d.name; }).join('、')) + '</td></tr>' +
      '<tr><th>關係</th><td>' + esc(pk.rels.join('、')) + '</td></tr></table>');
  }

  /* ---------- 選單：匯出、匯入、重建 ---------- */
  /* 存檔碼：壓縮格式；玩家立繪預設附上（縮成 192 寬小圖），玩家取消勾選就不帶，匯入後依同一個種子重畫 */
  function expCode(cb, withPic, src) {
    var S0 = src || S, c = S0.player && S0.player.img, d = c && c.data;
    var done = function (pd) { var o = JSON.parse(JSON.stringify(S0)); o.mode = o.mode || MODE; if (!o.role && curRole) o.role = curRole; if (pd && o.player.img) o.player.img.pd = pd; ST.exportCodeZ(o).then(cb); };
    if (!d || !withPic) return done('');
    var im = new Image();
    im.onload = function () {
      try { var w = 192, h = Math.round(w * im.height / im.width), cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h); done(cv.toDataURL('image/jpeg', 0.75)); }
      catch (e) { done(''); }
    };
    im.onerror = function () { done(''); };
    im.src = d;
  }
  function copyBox(ta) {
    var v = ta.value; if (!v) return toast('還沒有存檔碼');
    var ok = function () { toast('已複製存檔碼'); };
    var old = function () {
      try { ta.removeAttribute('readonly'); ta.focus(); ta.select(); ta.setSelectionRange(0, v.length); if (document.execCommand('copy')) ok(); else toast('無法自動複製，請長按文字框手動複製'); }
      catch (e) { toast('無法自動複製，請長按文字框手動複製'); }
    };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(v).then(ok, old); return; } } catch (e) {}
    old();
  }
  function impFix(s) { var c = s.player && s.player.img; if (c && c.pd) { c.data = c.pd; delete c.pd; c.st = 'ok'; } if (!s.mode) s.mode = MODE; if (curRole) s.role = curRole; if (SIM.img) SIM.img.retryFailed(s); return s; }
  function openMenu() {
    modal('<h3>存檔與設定</h3>' +
      '<p><button class="btn" id="mExp">匯出存檔碼</button> <button class="btn" id="mCopy">複製</button> <button class="btn" id="mImp">匯入存檔碼</button></p>' +
      '<p><button class="btn sm" id="mDl">下載成檔案</button> <button class="btn sm" id="mUp">從檔案匯入</button> <label class="ck small"><input type="checkbox" id="mPic" checked> 附上玩家立繪（取消勾選可以短很多，匯入後會重畫）</label><input type="file" id="mFile" accept=".txt,text/plain" hidden></p>' +
      '<textarea id="mCode" rows="5" style="width:100%;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px" placeholder="存檔碼"></textarea>' +
      '<p class="small">存檔跟著這個對話。換新對話時可以用匯入接續。存檔碼只能匯入同一張卡，全年齡版與成人版不能互相匯入。</p>' +
      '<div id="mCloud" class="cloud"></div>' +
      '<p><label class="ck"><input type="checkbox" id="mArt"' + (S && S.opt && S.opt.art === false ? '' : ' checked') + '> 自動畫人物立繪與物品圖（免費生圖服務，忙線時會慢慢補）</label></p>' +
      '<p><button class="btn" id="mReset" style="border-color:var(--red);color:var(--red)">刪除這個對話的角色，重新建立世界</button></p>');
    $('mArt').onchange = function () { if (!S) return; S.opt.art = this.checked; save(); toast(this.checked ? '已開啟自動配圖' : '已關閉自動配圖'); };
    $('mExp').onclick = function () { if (!S) return toast('沒有角色'); expCode(function (code) { $('mCode').value = code; $('mCode').select(); toast('存檔碼已產生（' + code.length + ' 字），按「複製」帶走'); }, $('mPic').checked); };
    $('mCopy').onclick = function () { copyBox($('mCode')); };
    var doImp = function (text) {
      ST.importCodeZ(text).then(function (s) {
        if (!s || !s.player || !s.pack) throw 0; applySave(s, '已匯入：');
      }).catch(function () { toast('存檔碼無法讀取（請確認整段都有貼上）'); });
    };
    $('mImp').onclick = function () { doImp($('mCode').value); };
    /* 手機複製長文字不方便：存檔碼也能存成 .txt 檔，再從檔案匯入 */
    $('mDl').onclick = function () {
      if (!S) return toast('沒有角色');
      expCode(function (code) {
        $('mCode').value = code;
        try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([code], { type: 'text/plain' })); a.download = '萬界存檔_' + (S.player.name || '角色') + '_' + new Date().toISOString().slice(0, 10) + '.txt'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); toast('已下載存檔檔'); }
        catch (e) { toast('無法下載，請改用「複製」'); }
      }, $('mPic').checked);
    };
    $('mUp').onclick = function () { $('mFile').click(); };
    $('mFile').onchange = function () { var f = this.files && this.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { $('mCode').value = String(r.result || '').trim(); doImp(r.result); }; r.readAsText(f); this.value = ''; };
    $('mReset').onclick = function () {
      if (!confirm('確定刪除這個對話的角色？')) return;
      ST.del(key()); clearTimeout(bakT); post({ t: 'bak', conv: conv, code: '' }); S = null; RW.clear(); render(); arm(); post({ t: 'brief', data: null, conv: conv }); closeModal(); openCreate();
    };
    renderCloud();
  }
  /* 把讀到的存檔（存檔碼、沿用、雲端）套用到這個對話。另一張卡的一律拒絕 */
  function applySave(s, msg) {
    if (otherCard(s)) { toast(OTHER_MSG); return false; }
    s = impFix(E.migrate(s)); s.conv = conv; s.runSig = curRun; s.uSeen = userCnt; S = s; RW.clear(); save(); render(); closeModal(); toast(msg + s.player.name); resume();
    return true;
  }

  /* ---------- 雲端存檔（P1：手動上傳／下載／清單）---------- */
  /* 同步碼一組通用所有卡；雲端紀錄依卡片 roleId 分開，伺服器只給同一張卡的（不能跨卡讀檔）。
     這個對話在雲端的鍵＝conv:<平台對話編號>（不用 @ 分流後的本機鍵，換裝置時才對得上） */
  var CL = window.LTCloud ? LTCloud.create({ game: 'sim', store: ST, role: function () { return curRole; } }) : null;
  function ck() { return 'conv:' + rawConv; }
  function cloudLabel(s) { return ((s.pack && s.pack.name) || '') + '・' + s.player.name + '・' + E.timeLabel(s); }
  function when(t) { try { return new Date(t).toLocaleString('zh-TW', { hour12: false }); } catch (e) { return ''; } }
  function copyText(v, okMsg) {
    var ok = function () { toast(okMsg); };
    var old = function () {
      try { var ta = document.createElement('textarea'); ta.value = v; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var r = document.execCommand('copy'); ta.remove(); if (r) ok(); else toast('無法自動複製，請手動抄下'); }
      catch (e) { toast('無法自動複製，請手動抄下'); }
    };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(v).then(ok, old); return; } } catch (e) {}
    old();
  }
  function renderCloud() {
    var box = $('mCloud'); if (!box) return;
    if (!CL) { box.innerHTML = ''; return; }
    CL.load().then(function (c) {
      if (!$('mCloud')) return;
      if (!c) {
        box.innerHTML = '<h4>雲端存檔 <small>（測試中）</small></h4>' +
          '<p class="small">開啟後會得到一組同步碼。換電腦或手機時，輸入同一組同步碼，就能讀回這張卡的進度。</p>' +
          '<p><button class="btn" id="cOn">開啟雲端存檔</button></p>' +
          '<p><input id="cIn" maxlength="24" placeholder="已經有同步碼？貼在這裡" style="width:14em"> <button class="btn sm" id="cSet">使用這組同步碼</button></p>';
        $('cOn').onclick = function () {
          var nc = LTCloud.genCode();
          setCloud(nc).then(function () { renderCloud(); toast('已開啟。請把同步碼複製或抄下來，換裝置時要用'); cloudCheck(); });
        };
        $('cSet').onclick = function () {
          var nc = LTCloud.norm($('cIn').value);
          if (!nc) return toast('同步碼格式不對（16 個英數字）');
          setCloud(nc).then(function () {
            renderCloud();
            CL.list().then(function (r) { toast(r.ok ? '已設定同步碼，這張卡在雲端有 ' + (r.body.items || []).length + ' 份存檔' : LTCloud.msg(r.err)); if (r.ok) cloudList(); cloudCheck(); });
          });
        };
        return;
      }
      box.innerHTML = '<h4>雲端存檔 <small>（測試中）</small></h4>' +
        '<p>同步碼：<b id="cCode" style="letter-spacing:1px">' + esc(LTCloud.fmt(c)) + '</b> <button class="btn sm" id="cCopy">複製</button><br><span class="small">同步碼像鑰匙，不要給別人。只能讀到這張卡的雲端存檔。</span></p>' +
        '<p><label class="ck"><input type="checkbox" id="cAuto"' + (cloudAutoOn ? ' checked' : '') + '> 自動上傳（存檔後約 10 秒、離開頁面時）</label><span class="small" id="cSt">' + esc(cloudStText()) + '</span></p>' +
        '<p><button class="btn" id="cUp">上傳這個對話</button> <button class="btn" id="cDown">從雲端載入這個對話</button> <button class="btn sm" id="cList">雲端清單</button></p>' +
        '<div id="cListBox"></div>' +
        '<p><button class="btn sm" id="cOff">在這台裝置移除同步碼</button></p>';
      $('cCopy').onclick = function () { copyText(LTCloud.fmt(c), '已複製同步碼'); };
      $('cAuto').onchange = function () { cloudAutoOn = this.checked; ST.set('cloud.auto', cloudAutoOn ? 1 : 0); updCloud(); if (cloudAutoOn) cloudSoon(true); else { clearTimeout(cs.t); cs.t = 0; if (cs.st === 'wait') cloudMark(''); } };
      $('cUp').onclick = function () { cloudUp(); };
      $('cDown').onclick = function () { cloudLoad(ck()); };
      $('cList').onclick = cloudList;
      $('cOff').onclick = function () {
        if (!confirm('只會移除這台裝置記住的同步碼，雲端上的存檔還在。之後要用，再輸入同一組同步碼就好。確定移除？')) return;
        setCloud('').then(function () { renderCloud(); toast('已移除這台裝置的同步碼'); });
      };
    });
  }
  var cloudBusy = false;
  function cloudUp() {
    if (!S) return toast('這個對話還沒有角色');
    if (!rawConv) return toast('讀不到對話編號，不能上傳');
    if (otherCard(S)) return toast(OTHER_MSG);
    if (cloudBusy) return; cloudBusy = true;
    var k = ck(), label = cloudLabel(S), sa = S.savedAt;
    var put = function (code, base) {
      return CL.put(k, { mode: MODE, base: base, label: label, uSeen: userCnt, data: code }).then(function (r) {
        if (r.ok) { CL.setVer(k, r.body.ver); syncAt(k, curRole, sa); cs.sig = code; cs.sigKey = k; cs.remote = null; clearTimeout(cs.t); cs.t = 0; cloudMark('ok'); toast('已上傳到雲端：' + label); return; }
        if (r.err === 'conflict') {
          var rm = r.body && r.body.remote;
          if (!rm) return put(code, 0);   /* 雲端那份已被刪掉：當新存檔 */
          if (confirm('雲端已經有這個對話比較新的進度：\n' + (rm.label || '') + '（' + when(rm.updated) + '）\n\n要用這台裝置的進度覆蓋它嗎？')) return put(code, rm.ver);
          toast('沒有上傳。可以先「從雲端載入這個對話」');
          return;
        }
        toast(LTCloud.msg(r.err));
      });
    };
    CL.ver(k).then(function (base) {
      expCode(function (code) { put(code, base).then(function () { cloudBusy = false; }, function () { cloudBusy = false; }); }, true);
    }, function () { cloudBusy = false; });
  }
  function cloudLoad(k, noAsk) {
    if (cloudBusy) return; cloudBusy = true;
    var done = function () { cloudBusy = false; };
    CL.get(k).then(function (r) {
      if (!r.ok) { toast(r.err === 'not_found' ? (k === ck() ? '雲端沒有這個對話的存檔' : '雲端沒有這份存檔') : LTCloud.msg(r.err)); return done(); }
      var b = r.body;
      if (b.mode && b.mode !== MODE) { toast(OTHER_MSG); return done(); }
      ST.importCodeZ(b.data).then(function (s) {
        if (!s || !s.player || !s.pack) throw 0;
        if (otherCard(s)) { toast(OTHER_MSG); return done(); }
        if (S && !noAsk && !confirm('要用雲端的進度取代目前面板裡的角色嗎？\n雲端：' + (b.label || s.player.name) + '（' + when(b.updated) + '）')) return done();
        clearTimeout(cs.t); cs.t = 0;
        if (k === ck()) CL.setVer(k, b.ver);
        if (applySave(s, '已從雲端載入：') && k === ck()) { clearTimeout(cs.t); cs.t = 0; cs.pre = null; syncAt(k, curRole, S.savedAt); cs.remote = null; cloudMark('ok'); }   /* 剛載入的就是雲端那份，不用再傳回去 */
        done();
      }).catch(function () { toast('雲端存檔無法讀取'); done(); });
    });
  }
  /* 雲端清單：box 預設是選單裡的 cListBox；pick＝挑一份接到這個對話（建立世界畫面、沒有角色時用，不顯示刪除） */
  function cloudList(boxId, pick) {
    boxId = typeof boxId === 'string' ? boxId : 'cListBox';
    var box = $(boxId); if (!box) return;
    box.innerHTML = '<p class="small">讀取中…</p>';
    CL.list().then(function (r) {
      if (!$(boxId)) return;
      if (!r.ok) { box.innerHTML = '<p class="small">' + esc(LTCloud.msg(r.err)) + '</p>'; return; }
      var it = r.body.items || [];
      if (!it.length) { box.innerHTML = '<p class="small">這張卡在雲端還沒有存檔。</p>'; return; }
      box.innerHTML = '<table class="cloudList">' + it.map(function (x, i) {
        return '<tr><td>' + esc(x.label || x.key) + (x.key === ck() ? ' <small>（這個對話）</small>' : '') + '<br><small>' + esc(when(x.updated)) + '・' + Math.max(1, Math.round(x.size / 1024)) + ' KB</small></td>' +
          '<td style="white-space:nowrap"><button class="btn sm' + (pick ? ' pri' : '') + '" data-cl="' + i + '">載入</button>' + (pick ? '' : ' <button class="btn sm" data-cd="' + i + '">刪除</button>') + '</td></tr>';
      }).join('') + '</table><p class="small">「載入」會把那份進度接到這個對話。</p>';
      box.onclick = function (e) {
        var t = e.target, i;
        if (t.dataset.cl !== undefined) cloudLoad(it[+t.dataset.cl].key, !!pick);
        else if (t.dataset.cd !== undefined) {
          i = +t.dataset.cd;
          if (!confirm('刪除雲端存檔「' + (it[i].label || it[i].key) + '」？刪除後不能復原。')) return;
          CL.del(it[i].key).then(function (d) { if (!d.ok) return toast(LTCloud.msg(d.err)); if (it[i].key === ck()) CL.setVer(ck(), 0); toast('已刪除雲端存檔'); cloudList(boxId, pick); });
        }
      };
    });
  }
  /* ---------- 雲端存檔 P2：自動上傳、衝突、同步碼備份到 LunaTalk 頁面 ---------- */
  var cs = { st: '', t: 0, sig: '', sigKey: '', remote: null, busy: false, msg: '', pre: null }, cloudAutoOn = true;
  if (CL) ST.get('cloud.auto').then(function (v) { if (v === 0) cloudAutoOn = false; });
  /* 同步碼寫進面板儲存，並請載入器另存一份在 LunaTalk 頁面（瀏覽器封鎖面板儲存時，重新整理還找得回來） */
  function setCloud(c) { clearTimeout(cs.t); cs.t = 0; cs.pre = null; cs.sig = ''; cs.sigKey = ''; cs.remote = null; cs.st = ''; return CL.setCode(c).then(function () { post({ t: 'cloud', code: CL.code() }); updCloud(); }); }
  /* 載入器每次通報對話時帶來頁面那份：面板沒有就用它；面板有、頁面沒有或不同，就把面板的寫過去 */
  function cloudHost(h) {
    if (!CL || DEMO) return;
    CL.load().then(function (c) {
      var hc = LTCloud.norm(h);
      if (!c && hc) { CL.setCode(hc).then(updCloud); return; }
      if (c && hc !== c) post({ t: 'cloud', code: c });
      updCloud();
    });
  }
  function cloudReady() { return !!(CL && CL.code() && rawConv && curRole && !DEMO && S && S.phase === 'play' && !otherCard(S)); }
  function cloudStText() {
    if (!CL || !CL.code()) return '';
    return { '': cloudAutoOn ? '' : '（自動上傳已關閉）', wait: '有新進度，稍後上傳', up: '上傳中…', ok: '已同步', err: '上次上傳失敗：' + cs.msg + '（下次存檔會再試）', conflict: '雲端和這台的進度不一樣，自動上傳暫停（按頂欄雲朵選擇）' }[cs.st] || '';
  }
  function updCloud() {
    var b = $('tCloud'); if (!b) return;
    if (!CL || DEMO || !CL.code()) { b.hidden = true; return; }
    b.hidden = false;
    b.textContent = { wait: '☁ …', up: '☁ ↑', ok: '☁ ✓', err: '☁ ✕', conflict: '☁ ⚠' }[cs.st] || '☁';
    b.title = '雲端存檔：' + (cloudStText() || (cloudAutoOn ? '自動上傳已開啟' : '自動上傳已關閉'));
    b.classList.toggle('warn', cs.st === 'conflict' || cs.st === 'err');
    var t = $('cSt'); if (t) t.textContent = cloudStText();
  }
  function cloudMark(st, msg) { cs.st = st; cs.msg = msg || ''; updCloud(); }
  /* 存檔後排一次上傳（10 秒內的多次存檔合併成一次）。now＝馬上 */
  function cloudSoon(now) {
    if (!cloudAutoOn || !cloudReady() || cs.st === 'conflict') return;
    clearTimeout(cs.t);
    if (cs.st !== 'up') cloudMark('wait');
    cs.t = setTimeout(function () { cloudAuto(); }, now ? 50 : (window.LT_CLOUD_DELAY || 10000));   /* LT_CLOUD_DELAY：測試用 */
    if (!now) cloudPrep();
  }
  /* 這台上次和雲端同步時的存檔時間（依卡片、對話記）：重新整理後用來判斷有沒有還沒上傳的進度 */
  function atKey(k, role) { return 'cloud.at.' + (role || curRole || '') + '.' + k; }
  function syncAt(k, role, sa) { if (sa) ST.set(atKey(k, role), sa); }
  /* 先把要上傳的內容準備好（壓縮、版本號）：離開頁面時來不及做這些，只能直接送。
     keepalive 有 64KB 上限，附立繪太大就準備不附立繪的版本，之後正常上傳會再補 */
  function cloudPrep() {
    if (!cloudReady()) return;
    var snap = S, sa = S.savedAt, k = ck(), role = curRole, label = cloudLabel(S), uc = userCnt;
    var keep = function (code) {
      CL.ver(k, role).then(function (base) {
        if (S === snap && S.savedAt === sa && k === ck()) cs.pre = { k: k, role: role, label: label, uc: uc, sa: sa, code: code, base: base };
      });
    };
    cs.pre = null;
    expCode(function (code) { if (code.length < 58000) keep(code); else expCode(keep, false, snap); }, true, snap);
  }
  /* 上傳結果（自動上傳、離開頁面時送出共用） */
  function cloudDone(r, k, role, code, sa) {
    if (r.ok) { CL.setVer(k, r.body.ver, role); syncAt(k, role, sa); if (k === ck()) { cs.sig = code; cs.sigKey = k; cloudMark('ok'); } return; }
    if (k !== ck()) return;
    if (r.err === 'conflict') { cs.remote = r.body.remote; cloudMark('conflict'); return; }
    cloudMark('err', LTCloud.msg(r.err));
  }
  /* 實際上傳。抓住當下的存檔、對話與卡片，換對話途中送出也不會寫錯位置 */
  function cloudAuto(keep) {
    clearTimeout(cs.t); cs.t = 0;
    if (!cloudReady()) return;
    if (cs.busy) { cs.t = setTimeout(function () { cloudAuto(); }, 3000); return; }
    var snap = S, sa = S.savedAt, k = ck(), role = curRole, label = cloudLabel(S), uc = userCnt;
    cs.busy = true; cs.pre = null; cloudMark('up');
    var fin = function () { cs.busy = false; };
    expCode(function (code) {
      if (code === cs.sig && k === cs.sigKey) { fin(); if (k === ck()) cloudMark('ok'); return; }
      CL.ver(k, role).then(function (base) {
        var go = function (b0) { return CL.put(k, { mode: MODE, base: b0, label: label, uSeen: uc, data: code }, { role: role, keep: keep }); };
        return go(base).then(function (r) {
          if (!r.ok && r.err === 'conflict' && r.body && !r.body.remote) return go(0);   /* 雲端那份被刪了：當新存檔 */
          return r;
        });
      }).then(function (r) {
        fin();
        cloudDone(r, k, role, code, sa);
      }, function () { fin(); if (k === ck()) cloudMark('err', LTCloud.msg('net')); });
    }, true, snap);
  }
  /* 換對話：上一個對話還有沒送的進度就先送，再清狀態 */
  function cloudSwitch() {
    if (cs.t && cs.st === 'wait' && cloudReady()) cloudAuto();
    else clearTimeout(cs.t);
    cs.t = 0; cs.sig = ''; cs.sigKey = ''; cs.remote = null; cs.st = ''; cs.pre = null; updCloud();
  }
  /* 讀到本機存檔後：雲端那份的版本和這台上次同步的不同（別的裝置玩過）→ 問要用哪一份 */
  function cloudCheck() {
    if (!CL || DEMO || !rawConv || !curRole) return;
    CL.load().then(function (c) {
      if (!c || !S || S.phase !== 'play') return;
      var k = ck();
      CL.list().then(function (r) {
        if (!r.ok || k !== ck() || !S) return;
        var x = (r.body.items || []).filter(function (i) { return i.key === k; })[0];
        if (!x) { cloudMark(''); if (cloudAutoOn) cloudSoon(true); return; }
        CL.ver(k).then(function (base) {
          if (k !== ck()) return;
          if (x.ver === base) {
            /* 雲端沒被別台動過；這台若有還沒傳上去的進度（上次離開前沒送到），現在補傳 */
            ST.get(atKey(k)).then(function (a) {
              if (k !== ck() || !S) return;
              if (cloudAutoOn && S.savedAt && (a || 0) < S.savedAt) cloudSoon(true); else cloudMark('ok');
            });
            return;
          }
          cs.remote = x; cloudMark('conflict');
          if ($('modal').hidden || !$('modal').dataset.lock) openConflict();   /* 鎖住的視窗（建立世界等）不打斷 */
        });
      });
    });
  }
  /* 雲端與這台不同時的選擇視窗：抓回雲端那份，和這台並排比較（存檔時間、遊戲內時間、回合數），標出較新、進度較多的一份 */
  function openConflict() {
    var rm = cs.remote; if (!rm) return openMenu();
    var k = ck();
    modal('<h3>雲端和這台的進度不一樣</h3><p class="small">讀取雲端那份來比較…</p>');
    CL.get(k).then(function (r) {
      if (k !== ck()) return;
      if (!r.ok) return conflictView(rm, null, null);
      ST.importCodeZ(r.body.data).then(function (cl) { conflictView(rm, r.body, cl && cl.player && cl.pack ? cl : null); }, function () { conflictView(rm, r.body, null); });
    });
  }
  function absMin(t) { return t ? (((t.y * 12 + t.m) * 31 + t.d) * 24 + t.hh) * 60 + t.mm : 0; }
  function conflictView(rm, body, cl) {
    if ($('modal').hidden) return;   /* 讀取途中玩家關掉了 */
    var me = S, tag = function (on, txt) { return on ? ' <span class="cfTag">' + txt + '</span>' : ''; };
    /* 較新：比最後存檔時間（雲端那份沒有就用上傳時間）；進度較多：比回合數，同回合再比遊戲內時間 */
    var tMe = me && me.savedAt || 0, tCl = (cl && cl.savedAt) || (body && body.updated) || rm.updated || 0;
    var newer = tMe && tCl ? (tMe > tCl ? 'me' : tCl > tMe ? 'cl' : '') : '';
    /* 進度：比這份存檔套用過的回合數（uSeen 是對話的訊息數，打開對話就會更新，不能拿來比） */
    var uMe = me && me.turns != null ? me.turns | 0 : -1, uCl = cl && cl.turns != null ? cl.turns | 0 : -1;
    var gMe = me ? absMin(me.time) : 0, gCl = cl ? absMin(cl.time) : 0;
    var more = uMe >= 0 && uCl >= 0 && uMe !== uCl ? (uMe > uCl ? 'me' : 'cl') : (cl && me && gMe !== gCl ? (gMe > gCl ? 'me' : 'cl') : '');
    var row = function (h, a, b) { return '<tr><th>' + h + '</th><td>' + a + '</td><td>' + b + '</td></tr>'; };
    var nm = function (x) { return x ? esc(x.player.name) + (x.pack && x.pack.name ? '<br><small>' + esc(x.pack.name) + '</small>' : '') : '—'; };
    var tbl = '<table class="cfTbl"><tr><th></th><th>☁ 雲端' + tag(newer === 'cl', '較新') + tag(more === 'cl', '進度較多') + '</th><th>💻 這台' + tag(newer === 'me', '較新') + tag(more === 'me', '進度較多') + '</th></tr>' +
      row('角色', nm(cl), nm(me)) +
      row('最後存檔', esc(when(tCl)) + (cl && cl.savedAt ? '' : (tCl ? '<br><small>（上傳時間）</small>' : '')), tMe ? esc(when(tMe)) : '不明') +
      row('遊戲內時間', cl ? esc(E.timeLabel(cl)) : esc(rm.label || '—'), me ? esc(E.timeLabel(me)) : '—') +
      row('玩過的回合', uCl >= 0 ? uCl + ' 回合' : '—', uMe >= 0 ? uMe + ' 回合' : '—') +
      row('地點', cl ? esc(cl.place || '未定') : '—', me ? esc(me.place || '未定') : '—') +
      row('狀態', cl ? esc(cl.hurt || '') : '—', me ? esc(me.hurt || '') : '—') +
      row('紀事', cl ? (cl.log || []).length + ' 條' : '—', me ? (me.log || []).length + ' 條' : '—') + '</table>';
    var hint = newer ? (newer === 'cl' ? '雲端那份比較新（別的裝置後來又玩過）。' : '這台的比較新（雲端那份是比較早上傳的）。') : '分不出哪一份比較新，請看下面的內容決定。';
    if (newer && more && newer !== more) hint += '不過<b>' + (more === 'cl' ? '雲端' : '這台') + '</b>那份玩得比較多，可能是另一份被回溯過，請確認。';
    modal('<h3>雲端和這台的進度不一樣</h3><p>這個對話在別的裝置玩過。' + hint + '</p>' + tbl +
      '<p><button class="btn' + (newer !== 'me' ? ' pri' : '') + '" id="cfCloud">用雲端的進度</button> <button class="btn' + (newer === 'me' ? ' pri' : '') + '" id="cfMine">用這台的進度（覆蓋雲端）</button></p>' +
      '<p><button class="btn sm" id="cfLater">先不要決定</button> <span class="small">不決定的話，這個對話暫停自動上傳。沒選的那份不會留下。</span></p>');
    var ver = body && body.ver || rm.ver;
    $('cfCloud').onclick = function () { closeModal(); cloudLoad(ck(), true); };
    $('cfMine').onclick = function () { var k = ck(); CL.setVer(k, ver).then(function () { cs.remote = null; cs.st = ''; closeModal(); cloudSoon(true); toast('會用這台的進度覆蓋雲端'); }); };
    $('cfLater').onclick = closeModal;
  }
  /* 離開頁面、切到背景：有排著的上傳就立刻送 */
  /* 頁面可能馬上被關掉：用事先準備好的內容直接送（keepalive），不再壓縮或讀版本號。沒準備好才退回一般流程 */
  function cloudFlush() {
    if (!(cs.t && cs.st === 'wait')) return;
    var p = cs.pre;
    if (!p || cs.busy || !S || p.sa !== S.savedAt || p.k !== ck() || !cloudReady()) { cloudAuto(true); return; }
    clearTimeout(cs.t); cs.t = 0; cs.pre = null; cs.busy = true; cloudMark('up');
    var go = function (b0) { return CL.put(p.k, { mode: MODE, base: b0, label: p.label, uSeen: p.uc, data: p.code }, { role: p.role, keep: true }); };
    go(p.base).then(function (r) {
      if (!r.ok && r.err === 'conflict' && r.body && !r.body.remote) return go(0);
      return r;
    }).then(function (r) { cs.busy = false; cloudDone(r, p.k, p.role, p.code, p.sa); },
      function () { cs.busy = false; if (p.k === ck()) cloudMark('err', LTCloud.msg('net')); });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') cloudFlush(); });
  window.addEventListener('pagehide', cloudFlush);

  /* 建立世界畫面、「這個對話還沒有角色」用：列出這張卡所有雲端存檔，挑一份接到這個對話（換裝置開新對話時用）。back＝返回原本的畫面 */
  function openCloudPick(back) {
    modal('<h3>從雲端載入</h3><div id="cPickBox" class="cloud"></div><p><button class="btn" id="cpBack">返回</button></p>', !!$('modal').dataset.lock);
    $('cpBack').onclick = back;
    CL.load().then(function (c) {
      var box = $('cPickBox'); if (!box) return;
      if (!c) {
        box.innerHTML = '<p class="small">這台裝置還沒有同步碼。在原本的裝置打開 ☰ →「雲端存檔」複製同步碼，貼在這裡。</p>' +
          '<p><input id="cIn" maxlength="24" placeholder="同步碼" style="width:14em"> <button class="btn sm" id="cSet">使用這組同步碼</button></p>';
        $('cSet').onclick = function () {
          var nc = LTCloud.norm($('cIn').value);
          if (!nc) return toast('同步碼格式不對（16 個英數字）');
          setCloud(nc).then(function () { openCloudPick(back); });
        };
        return;
      }
      box.innerHTML = '<div id="cPickList"></div>';
      cloudList('cPickList', true);
    });
  }
  function openNoSave() {
    ST.get('last.' + MODE).then(function (last) {
      if (last && last.role && curRole && last.role !== curRole) last = null; /* 另一張卡留下的，不提供沿用 */
      modal('<h3>這個對話還沒有角色</h3><p>這是已經開始的對話，但面板裡沒有它的存檔。</p>' +
        (last ? '<p><button class="btn pri" id="nsLast">沿用最近的角色：' + esc(last.name) + (last.world ? '（' + esc(last.world) + '）' : '') + '</button></p>' : '') +
        '<p id="nsCloud"></p>' +
        '<p><button class="btn" id="nsImp">匯入存檔碼</button> <button class="btn" id="nsNew">重新建立世界</button></p>');
      /* 換裝置：這台有同步碼 → 查雲端有沒有這個對話的進度；沒有同步碼 → 提供輸入 */
      if (CL && rawConv) CL.load().then(function (c) {
        var p = $('nsCloud'); if (!p) return;
        if (!c) { p.innerHTML = '<button class="btn" id="nsCode">從雲端載入（輸入同步碼）</button>'; $('nsCode').onclick = function () { openCloudPick(openNoSave); }; return; }
        CL.list().then(function (r) {
          var p2 = $('nsCloud'); if (!p2 || !r.ok) return;
          var x = (r.body.items || []).filter(function (i) { return i.key === ck(); })[0];
          if (x) { p2.innerHTML = '<button class="btn pri" id="nsCl">從雲端載入：' + esc(x.label || '這個對話') + '（' + esc(when(x.updated)) + '）</button>'; $('nsCl').onclick = function () { cloudLoad(ck()); }; }
          else if ((r.body.items || []).length) { p2.innerHTML = '<button class="btn" id="nsCl">從雲端清單挑一份（' + r.body.items.length + ' 份）</button>'; $('nsCl').onclick = function () { openCloudPick(openNoSave); }; }
        });
      });
      if (last) $('nsLast').onclick = function () {
        ST.get('conv:' + last.conv).then(function (s) { if (!s) return toast('找不到最近的存檔'); applySave(s, '已沿用：'); });
      };
      $('nsImp').onclick = openMenu;
      $('nsNew').onclick = openCreate;
    });
  }

  /* ---------- 開局表單 ---------- */
  var F = SIM.FORM, FL = SIM.formLists(MODE === 'adult'), cf = null;
  function sel(id, list, val, custom) {
    var inList = list.indexOf(val) >= 0;
    return '<select id="' + id + '">' + list.map(function (x) { return '<option' + (x === val ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') +
      '<option value="__c"' + (!inList && val ? ' selected' : '') + '>自訂…</option></select>' +
      '<input id="' + id + 'C" placeholder="自訂內容" value="' + esc(inList ? '' : val || '') + '"' + (!inList && val ? '' : ' hidden') + ' maxlength="30">';
  }
  function openCreate() {
    cf = cf || { type: F.types[0], core: '', name: '', gender: '男', age: '', who: '', gen: 'ai', look: '', ability: '', scene: F.scenes[0], tone: F.tones[0], traits: [], prefer: MODE === 'adult' ? F.prefers[0] : '' };
    var h = '<div class="cc"><h3>建立你的世界</h3>' +
      (CL && !DEMO ? '<p class="small">在別的裝置玩過、想接著玩？<button class="btn sm" id="cfCloud" type="button">從雲端載入</button></p>' : '') +
      '<div class="fld"><label>世界類型</label>' + sel('cfType', F.types, cf.type) + '</div>' +
      '<div class="fld"><label>世界核心設定 <small>（作品名、時代、你想要的世界觀；可留空讓 AI 決定）</small></label><textarea id="cfCore" rows="2" maxlength="300" placeholder="例如：銀河英雄傳說，萊因哈特崛起前的帝國">' + esc(cf.core) + '</textarea></div>' +
      '<div class="row3"><div class="fld"><label>角色名</label><input id="cfName" maxlength="12" value="' + esc(cf.name) + '"></div>' +
      '<div class="fld"><label>性別</label><div class="chips" id="cfGender">' + F.genders.map(function (g) { return '<button data-g="' + g + '"' + (cf.gender === g ? ' class="on"' : '') + '>' + g + '</button>'; }).join('') + '</div></div>' +
      '<div class="fld"><label>年齡 <small>（可空）</small></label><input id="cfAge" type="number" min="1" max="999" value="' + esc(cf.age) + '"></div></div>' +
      '<div class="fld"><label>初始身份 <small>（可空）</small></label><input id="cfWho" maxlength="40" value="' + esc(cf.who) + '" list="cfWhoL" placeholder="例如：特殊能力者、情報官、落魄貴族"><datalist id="cfWhoL">' + F.ids.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist></div>' +
      '<div class="fld"><label>角色生成方式</label><div class="chips" id="cfGen"><button data-gen="ai"' + (cf.gen === 'ai' ? ' class="on"' : '') + '>交給 AI 生成</button><button data-gen="detail"' + (cf.gen === 'detail' ? ' class="on"' : '') + '>我要詳細定製</button></div></div>' +
      (cf.gen === 'detail' ? '<div class="fld"><label>外表</label><input id="cfLook" maxlength="80" value="' + esc(cf.look) + '" placeholder="髮色、身材、穿著、特徵"></div>' +
        '<div class="fld"><label>能力與個性</label><textarea id="cfAbility" rows="2" maxlength="200">' + esc(cf.ability) + '</textarea></div>' : '') +
      '<div class="row2"><div class="fld"><label>開局場景</label>' + sel('cfScene', F.scenes, cf.scene) + '</div>' +
      '<div class="fld"><label>故事基調</label>' + sel('cfTone', FL.tones, cf.tone) + '</div></div>' +
      '<div class="fld"><label>世界特性（可多選） <button class="btn sm" id="cfAll" type="button">' + (cf.traits.length === FL.traits.length ? '全部取消' : '一鍵全選') + '</button></label><div class="chips" id="cfTraits">' + FL.traits.map(function (t) { return '<button data-t="' + esc(t) + '"' + (cf.traits.indexOf(t) >= 0 ? ' class="on"' : '') + '>' + esc(t) + '</button>'; }).join('') + '</div></div>' +
      (MODE === 'adult' ? '<div class="fld"><label>對象偏好 <small>（主要感情與親密對象）</small></label><div class="chips" id="cfPrefer">' + F.prefers.map(function (x) { return '<button data-pf="' + x + '"' + (cf.prefer === x ? ' class="on"' : '') + '>' + x + '</button>'; }).join('') + '</div></div>' : '') +
      (window.LTModelUI && !DEMO ? '<div class="fld"><label>AI 模型 <small>（建立世界最吃模型，建議先選好；之後也能在頂欄換）</small></label><button class="btn sm" id="cfModel" type="button"></button></div>' : '') +
      '<div class="nav"><span class="small">送出後 AI 會先設計世界，確認後才開始。</span><button class="btn" data-a="min" title="回平台聊天畫面">回聊天</button><button class="btn pri" id="cfGo">建立世界</button></div></div>';
    modal(h, true);
    var body = $('mBody');
    ['cfType', 'cfScene', 'cfTone'].forEach(function (id) { $(id).onchange = function () { $(id + 'C').hidden = this.value !== '__c'; }; });
    body.onclick = function (e) {
      var g = e.target.closest('[data-g]'); if (g) { keepForm(); cf.gender = g.dataset.g; openCreate(); return; }
      var gn = e.target.closest('[data-gen]'); if (gn) { keepForm(); cf.gen = gn.dataset.gen; openCreate(); return; }
      var pf = e.target.closest('[data-pf]'); if (pf) { keepForm(); cf.prefer = pf.dataset.pf; openCreate(); return; }
      if (e.target.id === 'cfAll') { keepForm(); cf.traits = cf.traits.length === FL.traits.length ? [] : FL.traits.slice(); openCreate(); return; }
      var t = e.target.closest('[data-t]'); if (t) { keepForm(); var i = cf.traits.indexOf(t.dataset.t); if (i >= 0) cf.traits.splice(i, 1); else cf.traits.push(t.dataset.t); openCreate(); }
    };
    if ($('cfCloud')) $('cfCloud').onclick = function () { keepForm(); openCloudPick(openCreate); };
    if ($('cfModel')) { cfModelTxt(); $('cfModel').onclick = function () { LTModelUI.open(); }; }
    $('cfGo').onclick = function () {
      keepForm();
      if (!cf.name) return toast('請輸入角色名');
      if (!cf.type) return toast('請選世界類型');
      startWorld();
    };
  }
  function pick(id) { var s = $(id); if (!s) return ''; return s.value === '__c' ? $(id + 'C').value.trim() : s.value; }
  function keepForm() {
    if (!$('cfName')) return;
    cf.type = pick('cfType'); cf.core = $('cfCore').value.trim(); cf.name = $('cfName').value.trim(); cf.age = $('cfAge').value.trim();
    cf.who = $('cfWho').value.trim(); cf.scene = pick('cfScene'); cf.tone = pick('cfTone');
    if ($('cfLook')) cf.look = $('cfLook').value.trim();
    if ($('cfAbility')) cf.ability = $('cfAbility').value.trim();
  }
  function startWorld() {
    S = E.create(JSON.parse(JSON.stringify(cf)), conv, MODE); S.uSeen = userCnt; RW.clear();
    S.runSig = curRun; S.awaitWorld = Date.now();
    save(); render();
    post({ t: 'fill', text: SIM.worldMsg(S.form, S.adult), send: true, keep: true });
    waitWorld();
  }
  function waitWorld() {
    modal('<div class="cc"><h3>正在建立世界…</h3><p class="small">AI 正在設計「' + esc(S.form.core || S.form.type) + '」的資源、屬性、人物數值與開局人物。通常十幾秒到一分鐘。</p>' +
      '<p class="small">AI 沒反應或回覆錯誤時，可以先按「回聊天」到平台換模型，再回來按「重新送出」。</p>' +
      '<div class="nav"><button class="btn" data-a="min">回聊天</button><button class="btn" id="wwRe">重新送出</button><button class="btn" id="wwDef">改用預設通用包</button></div></div>', true);
    $('wwRe').onclick = resendWorld;
    $('wwDef').onclick = useDefault;
  }
  function resendWorld() { S.awaitWorld = Date.now(); delete S.draft; save(); post({ t: 'fill', text: SIM.worldMsg(S.form, S.adult), send: true, keep: true }); waitWorld(); }
  function useDefault() {
    S.pack = PK.fallback(S.form, S.adult); E.resetValues(S);
    S.draft = { me: { who: S.form.who, look: S.form.look }, npcs: [], hook: '', warns: ['使用預設通用包'] };
    S.awaitWorld = 0; save(); openConfirm();
  }
  function worldFail(why) {
    if (!S || S.phase !== 'setup') return;
    modal('<div class="cc"><h3>世界沒有建好</h3><p>' + esc(why) + '。</p><p class="small">可以再請 AI 試一次，或先用預設通用包開始（資源「金錢」、屬性「等級」、人物數值「好感」），之後再用「✏ 修改」調整。</p>' +
      '<div class="nav"><button class="btn" data-a="min">回聊天</button><button class="btn" id="wfRe">再試一次</button><button class="btn pri" id="wfDef">用預設通用包</button></div></div>', true);
    $('wfRe').onclick = resendWorld; $('wfDef').onclick = useDefault;
  }

  /* ---------- 確認畫面 ---------- */
  function openConfirm() {
    var pk = S.pack, d = S.draft || { me: {}, npcs: [] }, me = d.me || {};
    function row(kind, i, name, extra, del) {
      return '<div class="er" data-k="' + kind + '" data-i="' + i + '"><input class="en" value="' + esc(name) + '" maxlength="10">' + (extra || '') +
        (del ? '<button class="ex" data-del="' + kind + ':' + i + '" title="刪除">×</button>' : '') + '</div>';
    }
    var h = '<div class="cc cf"><h3>確認世界</h3>' +
      (d.warns && d.warns.length ? '<p class="small warn">⚠ ' + esc(d.warns.join('；')) + '</p>' : '') +
      '<div class="fld"><label>世界名稱</label><input id="cwName" maxlength="24" value="' + esc(pk.name) + '"></div>' +
      '<div class="grid2"><div><h4>資源 <small>（頂欄）</small></h4>' + pk.res.map(function (r, i) { return row('res', i, r.name, '<input class="ev" type="number" value="' + (me.res && me.res[r.key] != null ? me.res[r.key] : r.init) + '" title="初始值">', pk.res.length > 1); }).join('') + '</div>' +
      '<div><h4>屬性</h4>' + pk.stats.map(function (s, i) {
        var cur = me.stats && me.stats[s.key] != null ? me.stats[s.key] : (s.kind === 'ladder' ? s.steps[s.init] : s.init);
        return row('stat', i, s.name, s.kind === 'ladder' ? '<input class="ev wide" value="' + esc(s.steps.join('、')) + '" title="階級，用頓號分隔"><input class="ev" value="' + esc(cur) + '" title="目前階級">' : '<input class="ev" type="number" value="' + esc(cur) + '" title="初始值"><small>' + s.min + '～' + s.max + '</small>', pk.stats.length > 1);
      }).join('') + '</div>' +
      '<div><h4>人物數值</h4>' + pk.npcStats.map(function (s, i) { return row('nst', i, s.name, '', s.key !== 'favor'); }).join('') +
      (pk.adultStats.length ? pk.adultStats.map(function (s, i) { return row('ast', i, s.name, '<small class="adt">成人</small>', true); }).join('') : '') + '</div>' +
      '<div><h4>勢力聲望</h4>' + (pk.factions.length ? pk.factions.map(function (f, i) { return row('fac', i, f.name, '', true); }).join('') : '<p class="small">無</p>') + '</div></div>' +
      '<div class="row2"><div class="fld"><label>狀態等級（輕→重，最後一級再受重創會死亡）</label><input id="cwHurt" value="' + esc(pk.hurt.join('、')) + '"></div>' +
      '<div class="fld"><label>物品分類</label><input id="cwCats" value="' + esc(pk.itemCats.join('、')) + '"></div></div>' +
      '<div class="row2"><div class="fld"><label>能力欄名稱</label><input id="cwSkill" maxlength="6" value="' + esc(pk.skillName) + '"></div>' +
      '<div class="fld"><label>關係選項</label><input id="cwRels" value="' + esc(pk.rels.join('、')) + '"></div></div>' +
      '<h4>我的角色</h4><div class="row3"><div class="fld"><label>身份</label><input id="cwWho" maxlength="40" value="' + esc(me.who || S.form.who || '') + '"></div>' +
      '<div class="fld"><label>年齡</label><input id="cwAge" type="number" value="' + esc(me.age || S.form.age || '') + '"></div>' +
      '<div class="fld"><label>開局地點</label><input id="cwPlace" maxlength="30" value="' + esc(me.place || '') + '"></div></div>' +
      '<div class="fld"><label>外表</label><input id="cwLook" maxlength="80" value="' + esc(me.look || S.form.look || '') + '"></div>' +
      ((me.skills || []).length ? '<p class="small">' + esc(pk.skillName) + '：' + esc(me.skills.map(function (k) { return k.name; }).join('、')) + '</p>' : '') +
      ((me.items || []).length ? '<p class="small">隨身物品：' + esc(me.items.map(function (k) { return k.name; }).join('、')) + '</p>' : '') +
      '<h4>開局人物</h4>' + ((d.npcs || []).length ? (d.npcs || []).map(function (n, i) {
        return '<div class="er"><span class="en2"><b>' + esc(n.name) + '</b> <small>' + esc([n.who, n.age ? n.age + '歲' : ''].filter(Boolean).join('・')) + '</small></span><button class="ex" data-del="npc:' + i + '" title="不要這個人">×</button></div>';
      }).join('') : '<p class="small">無（開場時由 AI 安排）</p>') +
      '<div class="fld"><label>開局事件</label><textarea id="cwHook" rows="2" maxlength="200">' + esc(d.hook || '') + '</textarea></div>' +
      '<div class="nav"><button class="btn" data-a="min">回聊天</button><button class="btn" id="cwRe">重新生成</button><button class="btn" id="cwDef">改用預設通用包</button><button class="btn pri" id="cwGo">開始</button></div></div>';
    modal(h, true);
    $('mBody').onclick = function (e) {
      var x = e.target.closest('[data-del]'); if (!x) return;
      readConfirm();
      var p = x.dataset.del.split(':'), i = +p[1];
      if (p[0] === 'res') pk.res.splice(i, 1);
      else if (p[0] === 'stat') pk.stats.splice(i, 1);
      else if (p[0] === 'nst') pk.npcStats.splice(i, 1);
      else if (p[0] === 'ast') pk.adultStats.splice(i, 1);
      else if (p[0] === 'fac') pk.factions.splice(i, 1);
      else if (p[0] === 'npc') d.npcs.splice(i, 1);
      E.resetValues(S); save(); openConfirm();
    };
    $('cwRe').onclick = function () { if (confirm('請 AI 重新設計這個世界？')) resendWorld(); };
    $('cwDef').onclick = function () { if (confirm('改用預設通用包？')) useDefault(); };
    $('cwGo').onclick = function () {
      readConfirm();
      var pre = RW.snap();
      E.commitDraft(S);
      closeModal(); save(); render();
      var om = SIM.openMsg(S); RW.sent(om, pre);
      post({ t: 'fill', text: om, send: true, keep: true });
    };
  }
  function splitList(v) { return String(v || '').split(/[、,，\/\s]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  /* 把確認畫面的輸入寫回世界包與草稿 */
  function readConfirm() {
    var pk = S.pack, d = S.draft || (S.draft = { me: {}, npcs: [] }), me = d.me || (d.me = {});
    pk.name = $('cwName').value.trim().slice(0, 24) || pk.name;
    me.res = me.res || {}; me.stats = me.stats || {};
    [].forEach.call(document.querySelectorAll('#mBody .er[data-k]'), function (el) {
      var k = el.dataset.k, i = +el.dataset.i, nm = el.querySelector('.en').value.trim().slice(0, 10), ev = el.querySelectorAll('.ev');
      if (k === 'res' && pk.res[i]) { if (nm) pk.res[i].name = nm; me.res[pk.res[i].key] = Math.max(0, Math.round(num(ev[0].value, pk.res[i].init))); }
      else if (k === 'stat' && pk.stats[i]) {
        var s = pk.stats[i]; if (nm) s.name = nm;
        if (s.kind === 'ladder') { var st = splitList(ev[0].value).slice(0, SIM.LIMITS.ladder); if (st.length >= 2) s.steps = st; me.stats[s.key] = ev[1].value.trim(); }
        else me.stats[s.key] = Math.max(s.min, Math.min(s.max, num(ev[0].value, s.init)));
      }
      else if (k === 'nst' && pk.npcStats[i] && nm) pk.npcStats[i].name = nm;
      else if (k === 'ast' && pk.adultStats[i] && nm) pk.adultStats[i].name = nm;
      else if (k === 'fac' && pk.factions[i] && nm) pk.factions[i].name = nm;
    });
    var hu = splitList($('cwHurt').value).slice(0, 6); if (hu.length >= 2) pk.hurt = hu;
    var ca = splitList($('cwCats').value).slice(0, SIM.LIMITS.itemCats); if (ca.length) { if (ca.indexOf('雜物') < 0) { if (ca.length >= SIM.LIMITS.itemCats) ca.pop(); ca.push('雜物'); } pk.itemCats = ca; }
    pk.skillName = $('cwSkill').value.trim().slice(0, 6) || pk.skillName;
    var rl = splitList($('cwRels').value).slice(0, SIM.LIMITS.rels); if (rl.length >= 2) { if (rl.indexOf('陌生') < 0) rl.unshift('陌生'); pk.rels = rl; }
    me.who = $('cwWho').value.trim(); me.age = $('cwAge').value.trim(); me.place = $('cwPlace').value.trim(); me.look = $('cwLook').value.trim();
    d.hook = $('cwHook').value.trim();
  }

  /* ---------- 手動修改 ---------- */
  function openEdit() {
    if (!S || S.phase !== 'play') return toast('世界還沒開始');
    var pk = S.pack;
    var h = '<div class="cc ed"><h3>✏ 手動修改</h3><p class="small">AI 漏記或記錯時在這裡修正；改動會寫進紀事。</p>' +
      '<div class="row2"><div class="fld"><label>地點</label><input id="edPlace" maxlength="30" value="' + esc(S.place) + '"></div>' +
      '<div class="fld"><label>狀態</label><select id="edHurt">' + pk.hurt.map(function (x) { return '<option' + (x === S.hurt ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="grid2"><div><h4>資源</h4>' + pk.res.map(function (r) { return '<div class="er"><span class="en2">' + esc(r.name) + '</span><input class="ev" type="number" data-res="' + r.key + '" value="' + S.res[r.key] + '"></div>'; }).join('') + '</div>' +
      '<div><h4>屬性</h4>' + pk.stats.map(function (d) {
        return '<div class="er"><span class="en2">' + esc(d.name) + '</span>' + (d.kind === 'ladder' ? '<select data-stat="' + d.key + '">' + d.steps.map(function (st, i) { return '<option value="' + i + '"' + (i === (S.stats[d.key] | 0) ? ' selected' : '') + '>' + esc(st) + '</option>'; }).join('') + '</select>' :
          '<input class="ev" type="number" data-stat="' + d.key + '" value="' + S.stats[d.key] + '" min="' + d.min + '" max="' + d.max + '">') + '</div>';
      }).join('') + '</div>' +
      (pk.factions.length ? '<div><h4>聲望</h4>' + pk.factions.map(function (f) { return '<div class="er"><span class="en2">' + esc(f.name) + '</span><input class="ev" type="number" data-rep="' + f.key + '" value="' + (S.rep[f.key] | 0) + '"></div>'; }).join('') + '</div>' : '') + '</div>' +
      '<h4>物品</h4><table class="et"><tr><th>名稱</th><th>分類</th><th>數量</th><th></th></tr>' + S.items.map(function (it, i) {
        return '<tr><td>' + esc(it.name) + '</td><td><select data-icat="' + i + '">' + pk.itemCats.map(function (c) { return '<option' + (c === it.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></td><td><input type="number" min="0" data-in="' + i + '" value="' + it.n + '"></td><td><small>0＝刪除</small></td></tr>';
      }).join('') + '<tr><td><input id="edNewItem" placeholder="新增物品" maxlength="20"></td><td><select id="edNewCat">' + pk.itemCats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></td><td><input id="edNewN" type="number" min="1" value="1"></td><td></td></tr></table>' +
      '<h4>人物</h4><table class="et"><tr><th>名字</th><th>在場</th><th>關係</th>' + PK.allNpcStats(pk).map(function (d) { return '<th>' + esc(d.name) + '</th>'; }).join('') + '<th>刪除</th></tr>' +
      Object.keys(S.npcs).map(function (n) {
        var v = S.npcs[n];
        return '<tr data-npc="' + esc(n) + '"><td>' + esc(n) + '</td><td><input type="checkbox" class="nHere"' + (S.scene.indexOf(n) >= 0 ? ' checked' : '') + '></td><td><select class="nRel">' + pk.rels.map(function (r) { return '<option' + (r === v.rel ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></td>' +
          PK.allNpcStats(pk).map(function (d) { return '<td><input type="number" class="nSt" data-k="' + d.key + '" min="' + d.min + '" max="' + d.max + '" value="' + ((v.st && v.st[d.key]) | 0) + '"></td>'; }).join('') +
          '<td><input type="checkbox" class="nDel"></td></tr>';
      }).join('') + '</table><p class="small">在場最多 4 位，多勾的會被忽略。</p>' +
      (S.quests.length ? '<h4>任務</h4>' + S.quests.map(function (q, i) { return '<label class="ck"><input type="checkbox" data-qd="' + i + '"' + (q.done ? ' checked' : '') + '> ' + esc(q.name) + ' <small>（勾選＝已完成）</small></label>'; }).join('') : '') +
      '<div class="nav"><button class="btn" data-a="close">取消</button><button class="btn pri" id="edSave">儲存修改</button></div></div>';
    modal(h);
    $('edSave').onclick = saveEdit;
  }
  function saveEdit() {
    var pk = S.pack, ch = [], q = function (s) { return document.querySelectorAll('#mBody ' + s); };
    var pl = $('edPlace').value.trim(); if (pl !== S.place) { ch.push('地點→' + pl); S.place = pl; }
    var hu = $('edHurt').value; if (hu !== S.hurt) { ch.push('狀態→' + hu); S.hurt = hu; }
    [].forEach.call(q('[data-res]'), function (el) { var k = el.dataset.res, v = Math.max(0, Math.round(num(el.value, S.res[k]))); if (v !== S.res[k]) { ch.push(pk.res.filter(function (r) { return r.key === k; })[0].name + '→' + v); S.res[k] = v; } });
    [].forEach.call(q('[data-stat]'), function (el) {
      var d = E.statDef(S, el.dataset.stat), v = num(el.value, S.stats[d.key]);
      if (d.kind !== 'ladder') v = Math.max(d.min, Math.min(d.max, v)); else v = v | 0;
      if (v !== S.stats[d.key]) { S.stats[d.key] = v; ch.push(d.name + '→' + E.statLabel(S, d)); }
    });
    [].forEach.call(q('[data-rep]'), function (el) { var k = el.dataset.rep, v = Math.round(num(el.value, 0)); if (v !== (S.rep[k] | 0)) { S.rep[k] = v; ch.push('聲望調整'); } });
    [].forEach.call(q('[data-icat]'), function (el) { var it = S.items[+el.dataset.icat]; if (it && it.cat !== el.value) { it.cat = el.value; ch.push(it.name + '改分類'); } });
    var del = [];
    [].forEach.call(q('[data-in]'), function (el) { var i = +el.dataset.in, it = S.items[i], v = Math.max(0, Math.round(num(el.value, it.n))); if (v !== it.n) { ch.push(it.name + '×' + v); it.n = v; if (!v) del.push(i); } });
    del.sort(function (a, b) { return b - a; }).forEach(function (i) { S.items.splice(i, 1); });
    var ni = $('edNewItem').value.trim(); if (ni) { E.addItem(S, { name: ni, cat: $('edNewCat').value, n: $('edNewN').value, from: '手動加入' }, true); ch.push('加入' + ni); }
    var scene = [];
    [].forEach.call(q('[data-npc]'), function (tr) {
      var n = tr.dataset.npc, v = S.npcs[n]; if (!v) return;
      if (tr.querySelector('.nDel').checked) { delete S.npcs[n]; ch.push('刪除人物' + n); return; }
      if (tr.querySelector('.nHere').checked) scene.push(n);
      var r = tr.querySelector('.nRel').value; if (r !== v.rel) { v.rel = r; ch.push(n + '：' + r); }
      [].forEach.call(tr.querySelectorAll('.nSt'), function (el) { var d = PK.allNpcStats(pk).filter(function (x) { return x.key === el.dataset.k; })[0], val = Math.max(d.min, Math.min(d.max, Math.round(num(el.value, 0)))); if (val !== (v.st[d.key] | 0)) { v.st[d.key] = val; ch.push(n + d.name + '→' + val); } });
    });
    scene = scene.slice(0, 4);
    if (scene.join() !== S.scene.join()) { S.scene = scene; ch.push('在場人物調整'); }
    [].forEach.call(q('[data-qd]'), function (el) { var x = S.quests[+el.dataset.qd]; if (x && x.done !== el.checked) { x.done = el.checked; ch.push('任務' + x.name + (x.done ? '完成' : '重開')); } });
    if (S.dead && S.hurt !== '死亡') S.dead = false;
    if (ch.length) E.log(S, '（手動修改）' + ch.slice(0, 6).join('、') + (ch.length > 6 ? '…' : ''));
    closeModal(); save(); render(); toast(ch.length ? '已儲存 ' + ch.length + ' 項修改' : '沒有變動');
  }

  /* ---------- 待收下 ---------- */
  $('pending').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pend]'); if (!b || !S) return;
    E.resolvePending(S, +b.dataset.pend, b.dataset.ok === '1'); save(); render();
  });

  /* ---------- 結局 ---------- */
  function checkEnd() {
    if (!S || !S.dead) return;
    var d = S.dead;
    modal('<div class="end"><h3>角色死亡</h3><p>' + esc(S.player.name) + '，死於' + esc(d.at) + (d.age ? '，享年 ' + d.age + ' 歲' : '') + '。<br>' + esc(d.why) + '</p>' +
      '<p class="small">可以匯出存檔留念；如果覺得是 AI 判斷錯誤，可以用「手動修改」把狀態改回來。</p>' +
      '<div class="nav"><button class="btn" id="endExp">匯出存檔</button><button class="btn" id="endCopy" hidden>複製</button><button class="btn" id="endFix">手動修改</button><button class="btn" data-a="min">回聊天</button><button class="btn pri" id="endNew">刪除角色，重新開始</button></div>' +
      '<textarea id="endCode" rows="3" hidden style="width:100%;margin-top:8px;background:var(--bg);color:var(--ink);border:1px solid var(--line)"></textarea></div>', true);
    $('endExp').onclick = function () { var t = $('endCode'); t.hidden = false; $('endCopy').hidden = false; expCode(function (code) { t.value = code; t.select(); }, true); };
    $('endCopy').onclick = function () { copyBox($('endCode')); };
    $('endFix').onclick = function () { closeModal(); S.hurt = S.pack.hurt[S.pack.hurt.length - 1]; S.dead = false; openEdit(); };
    $('endNew').onclick = function () {
      if (!confirm('刪除這個角色？建議另開新對話再建立世界。')) return;
      ST.del(key()); clearTimeout(bakT); post({ t: 'bak', conv: conv, code: '' }); S = null; RW.clear(); closeModal(); render(); arm(); post({ t: 'brief', data: null, conv: conv }); openCreate();
    };
  }

  /* ---------- 展示模式（直接開網址時） ---------- */
  var demoN = 0;
  var DEMO_WORLD = { type: 'world', pack: {
    name: '銀河英雄傳說・帝國情報本部', art: 'retro sci-fi anime, 1980s space opera, military uniforms, cinematic lighting',
    calendar: { era: '宇宙曆', start: 796 },
    res: [{ key: 'mark', name: '帝國馬克', init: 800, cap: 2000 }],
    stats: [{ key: 'rank', name: '軍階', kind: 'ladder', steps: ['少尉', '中尉', '上尉', '少校', '中校', '上校', '准將'], init: '上尉' }, { key: 'clear', name: '情報權限', kind: 'num', min: 1, max: 5, init: 3, cap: 1 }, { key: 'merit', name: '功績', kind: 'num', min: 0, max: 1000, init: 120, cap: 50 }],
    hurt: ['無', '輕傷', '重傷', '瀕死'], itemCats: ['文件', '裝備', '通訊', '私人物品'], skillName: '特殊技能',
    factions: [{ key: 'noble', name: '門閥貴族' }, { key: 'commoner', name: '平民派' }],
    npcStats: [{ key: 'favor', name: '好感', min: -100, max: 100, cap: 10 }, { key: 'trust', name: '信任', min: 0, max: 100, cap: 10 }],
    adultStats: [{ key: 'lust', name: '性欲值', min: 0, max: 100, cap: 10 }],
    rels: ['陌生', '同事', '友好', '心腹', '戀人', '政敵', '仇敵'] },
    me: { age: 28, who: '情報本部上尉分析官', look: '深褐色短髮，琥珀色瞳孔，筆挺的帝國軍黑色制服', look_en: 'man in his late twenties, short dark brown hair, amber eyes, black imperial military uniform with silver epaulettes',
      skills: [{ name: '情報解析', desc: '從碎片情報推演真相' }, { name: '人心洞察', desc: '看穿微表情與謊言' }],
      res: { mark: 800 }, stats: { rank: '上尉', clear: 3, merit: 120 },
      items: [{ name: '軍用數據板', cat: '裝備', desc: '可讀取三級權限檔案' }, { name: '情報權限卡', cat: '文件', desc: '三級權限' }, { name: '私人通訊器', cat: '通訊' }],
      place: '奧丁星・情報本部第七分析室', time: { y: 796, m: 4, d: 12, hh: 9, mm: 47 } },
    npcs: [{ name: '艾莉卡', who: '少校情報官・伯爵家次女', age: 26, sex: '女', where: '第七分析室', desc: '高傲冷豔，對平民出身者既輕視又好奇', rel: '同事', st: { favor: 15, trust: 10, lust: 32 }, look: 'young woman, golden hair in an elegant bun, lake-blue eyes, black imperial officer uniform' },
      { name: '奧托', who: '中校情報室主任・舊貴族派', age: 35, sex: '男', where: '第七分析室', desc: '表面紳士，暗中排擠你', rel: '政敵', st: { favor: -20, trust: 0, lust: 68 }, look: 'balding middle-aged man, slight paunch, black imperial uniform, false smile' }],
    hook: '軍務尚書辦公室要求你下午兩點前交出同盟軍第十三艦隊的分析報告，奧托卻丟來三百頁舊檔案刁難你。' };
  function demoHandle(m) {
    if (m.t === 'fill' && m.send) {
      hist.push({ r: 'u', t: m.text });
      renderStream(); setBusy(true);
      setTimeout(function () {
        if (/^【建立世界】/.test(m.text)) {
          hist.push({ r: 'a', b: [] }); setBusy(false); renderStream();
          onEvents({ id: 'demoW', text: JSON.stringify({ protocol: 'sim/v1', events: [DEMO_WORLD] }) });
          return;
        }
        hist.push({ r: 'a', b: [
          { k: 'st', t: E.timeLabel(S) + '｜' + (S.place || '某處') },
          { k: 'p', t: '（展示模式：這裡會是 AI 的回覆。）全息星圖在半空中緩緩旋轉，伊謝爾倫要塞的藍色光點像一顆冰冷的眼珠。' },
          { k: 'd', t: '【艾莉卡】「啊呀，上尉，這麼早就來了？」' },
          { k: 'btn', s: '當場拒絕奧托的無理要求', t: '1.【積極】當場拒絕奧托' },
          { k: 'btn', s: '表面接下檔案，暗中只做主要報告', t: '2.【佛系】表面接下，暗中處理' },
          { k: 'btn', s: '全部接下，之後再申請延期', t: '3.【消極】全部接下再說' },
          { k: 'btn', s: '藉口去檔案館查資料，先離開辦公室', t: '4.【轉移】先去檔案館' }
        ] });
        setBusy(false); renderStream();
        if (/^【開局】/.test(m.text)) return;
        demoN++;
        var ev = demoN === 1 ? [{ type: 'nstat', name: '艾莉卡', key: 'favor', n: 3 }, { type: 'item', name: '同盟軍加密通訊', cat: '文件', desc: '艾莉卡丟給你的截獲電文', from: '艾莉卡' }, { type: 'time', add: '30分' }]
          : demoN === 2 ? [{ type: 'go', place: '情報本部檔案館' }, { type: 'scene', names: ['魏斯'] }, { type: 'npc', name: '魏斯', who: '檔案館管理員', age: 60, sex: '男', where: '檔案館', desc: '退役老兵，話少', look: 'old man with gray beard, worn imperial uniform' }, { type: 'res', key: 'mark', n: -50, why: '買通管理員' }, { type: 'quest', name: '第十三艦隊報告', stage: '蒐集中', note: '下午兩點前交' }]
          : [{ type: 'stat', key: 'merit', n: 30, why: '報告獲上級肯定' }, { type: 'hurt', lv: '輕傷', why: '在走廊被人撞倒' }];
        onEvents({ id: 'demo' + demoN, text: JSON.stringify({ protocol: 'sim/v1', events: ev }) });
      }, 700);
    } else if (m.t === 'min') toast('展示模式：在 LunaTalk 裡會回到平台聊天');
  }

  render(); renderStream();
  if (DEMO) { document.title += '（展示模式）'; onConv('demo', 0); }
  else post({ t: 'hello' });
})();
