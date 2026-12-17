/* 通用數值引擎：讀世界包，套用 sim/v1 事件 */
window.SIM = window.SIM || {};
SIM.engine = (function () {
  var P = function () { return SIM.pack; };
  /* AI 有時把文字欄寫成物件（例如 {"name":"機體裝備","desc":…}），直接轉字串會變成「[object Object]」：先取裡面的名稱 */
  function txt(v) { return v && typeof v === 'object' ? (v.name != null ? v.name : v.label != null ? v.label : v.title != null ? v.title : v.text != null ? v.text : v.value != null ? v.value : '') : v; }
  function str(v, n) { v = txt(v); return String(v == null ? '' : v).trim().slice(0, n || 60); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function clamp(v, lo, hi) { v = num(v); return Math.max(lo, Math.min(hi, v)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- 時間 ---------- */
  function timeLabel(s) {
    var t = s.time, era = s.pack.calendar.era;
    return (era ? era : '') + t.y + '年' + t.m + '月' + t.d + '日 ' + pad(t.hh) + ':' + pad(t.mm);
  }
  function absMin(t) { return (((t.y * 12 + t.m) * 31 + t.d) * 24 + t.hh) * 60 + t.mm; }
  function stamp(s) { var t = s.time; return (s.pack.calendar.era || '') + t.y + '年' + t.m + '月' + t.d + '日'; }
  function log(s, text) { s.log.push({ t: stamp(s), s: text }); if (s.log.length > 200) s.log = s.log.slice(-200); }
  var DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function norm(t) {
    while (t.mm >= 60) { t.mm -= 60; t.hh++; }
    while (t.hh >= 24) { t.hh -= 24; t.d++; }
    while (t.d > DIM[(t.m - 1) % 12]) { t.d -= DIM[(t.m - 1) % 12]; t.m++; if (t.m > 12) { t.m = 1; t.y++; } }
    while (t.m > 12) { t.m -= 12; t.y++; }
  }
  /* 「2時」「30分」「3日」「1週」「2月」「1年」；單次最多一年 */
  function parseTime(str) {
    var m = String(str || '').match(/(\d+(?:\.\d+)?)\s*(個)?\s*(小時|時辰|時|分鐘|分|日|天|週|星期|周|月|年)/);
    if (!m) return null;
    var n = Math.max(0, parseFloat(m[1])), u = m[3];
    if (u === '分鐘' || u === '分') return Math.min(n, 1440);
    if (u === '時辰') return Math.min(n * 120, 60 * 24 * 7);
    if (u === '小時' || u === '時') return Math.min(n * 60, 60 * 24 * 30);
    if (u === '日' || u === '天') return Math.min(n, 365) * 1440;
    if (u === '週' || u === '星期' || u === '周') return Math.min(n * 7, 365) * 1440;
    if (u === '月') return Math.min(n, 12) * 30 * 1440;
    return 365 * 1440;
  }
  function advance(s, minutes) {
    var t = s.time, y0 = t.y, m0 = t.m;
    var days = Math.floor(minutes / 1440), rest = minutes - days * 1440;
    t.mm += Math.round(rest); norm(t);
    for (var i = 0; i < days; i++) { t.d++; norm(t); }
    /* 跨年（按出生月日不追蹤，簡化成跨過一月一日就加一歲） */
    var yrs = t.y - y0; if (yrs > 0 && s.player.age) s.player.age += yrs;
    return t.y !== y0 || t.m !== m0;
  }

  /* ---------- 屬性 ---------- */
  /* key 對不上時，用整理過的 key 或中文名稱再找一次（AI 常寫成名稱） */
  function sk(k) { return String(k || '').toLowerCase().replace(/[^a-z0-9_]/g, ''); }
  function find(list, key) { var k = sk(key); return list.filter(function (x) { return x.key === key; })[0] || list.filter(function (x) { return k && x.key === k; })[0] || list.filter(function (x) { return x.name === key; })[0]; }
  function statDef(s, key) { return find(s.pack.stats, key); }
  function statLabel(s, d) {
    var v = s.stats[d.key];
    if (d.kind === 'ladder') return d.steps[Math.max(0, Math.min(d.steps.length - 1, v | 0))] || '';
    return String(v);
  }
  function resDef(s, key) { return find(s.pack.res, key); }
  function hurtIdx(s) { return s.pack.hurt.indexOf(s.hurt); }

  /* ---------- 建立 ---------- */
  function create(form, conv, mode) {
    var adult = mode === 'adult'; /* R18 卡一律成人向；全年齡卡一律不開 */
    var pack = P().fallback(form, adult);
    var s = {
      ver: 1, mode: mode || 'all', adult: adult, phase: 'setup', conv: conv || '', created: Date.now(),
      form: form, pack: pack, hook: '',
      player: { name: form.name, gender: form.gender, age: num(form.age, 0) || 0, who: form.who || '', look: form.look || '', outfit: '', look_en: '', skills: [] },
      res: {}, stats: {}, hurt: pack.hurt[0], time: { y: pack.calendar.start || 1, m: 1, d: 1, hh: 8, mm: 0 },
      place: '', rep: {}, items: [], npcs: {}, scene: [], quests: [], lore: [], log: [], pending: [],
      opt: { art: true }, dead: false, seq: 0
    };
    resetValues(s);
    return s;
  }
  function resetValues(s) {
    var p = s.pack; s.res = {}; s.stats = {}; s.rep = {};
    p.res.forEach(function (r) { s.res[r.key] = r.init; });
    p.stats.forEach(function (d) { s.stats[d.key] = d.init; });
    p.factions.forEach(function (f) { s.rep[f.key] = f.init; });
    s.hurt = p.hurt[0];
  }

  /* world 事件：只在建立世界階段。回傳 { warns, npcs } 給確認畫面 */
  function applyWorld(s, e) {
    /* 有些模型把 me、npcs、hook 寫進 pack 裡面，拉出來 */
    var pk = e.pack && typeof e.pack === 'object' ? e.pack : {};
    ['me', 'npcs', 'hook'].forEach(function (k) { if (e[k] == null && pk[k] != null) { e[k] = pk[k]; delete pk[k]; } });
    var r = P().normalize(pk, s.adult);
    s.pack = r.pack; resetValues(s);
    s.draft = { me: e.me || {}, npcs: Array.isArray(e.npcs) ? e.npcs.slice(0, 8) : [], hook: str(e.hook, 200), warns: r.warns };
    return s.draft;
  }
  /* 確認畫面按「開始」：把草稿寫進存檔 */
  function commitDraft(s) {
    var d = s.draft || { me: {}, npcs: [] }, me = d.me || {}, p = s.player;
    if (me.age) p.age = Math.round(num(me.age, p.age));
    if (me.who) p.who = str(me.who, 40);
    if (me.look) p.look = str(me.look, 80);
    if (me.look_en) p.look_en = str(me.look_en, 240);
    p.skills = (Array.isArray(me.skills) ? me.skills : []).slice(0, 6).map(function (k) { return { name: str(k.name, 16), desc: str(k.desc, 80) }; }).filter(function (k) { return k.name; });
    var rs = me.res || {}; s.pack.res.forEach(function (r) { if (rs[r.key] != null) s.res[r.key] = Math.max(0, Math.round(num(rs[r.key]))); });
    var ss = me.stats || {}; s.pack.stats.forEach(function (dd) {
      if (ss[dd.key] == null) return;
      if (dd.kind === 'ladder') { var i = dd.steps.indexOf(String(ss[dd.key])); s.stats[dd.key] = i >= 0 ? i : clamp(Math.round(num(ss[dd.key])), 0, dd.steps.length - 1); }
      else s.stats[dd.key] = clamp(num(ss[dd.key]), dd.min, dd.max);
    });
    (Array.isArray(me.items) ? me.items : []).slice(0, 10).forEach(function (it) { addItem(s, { name: it.name, cat: it.cat, n: it.n, desc: it.desc, from: '開局', look: it.look }, true); });
    if (me.place) s.place = str(me.place, 30);
    var t = me.time || {};
    s.time = { y: Math.round(num(t.y, s.pack.calendar.start || 1)), m: clamp(Math.round(num(t.m, 1)), 1, 12), d: clamp(Math.round(num(t.d, 1)), 1, 31), hh: clamp(Math.round(num(t.hh, 8)), 0, 23), mm: clamp(Math.round(num(t.mm, 0)), 0, 59) };
    (d.npcs || []).forEach(function (n) { applyNpc(s, n, true); });
    /* 在場：明寫 here 為準；沒寫就比對位置（開局地點最後一段和人物位置有共同的兩字詞） */
    var near = function (w) { return nearPlace(s, w); };
    var cand = (d.npcs || []).filter(function (n) { return n && n.name; });
    s.scene = cand.filter(function (n) { return n.here === true || (n.here !== false && near(n.where)); })
      .map(function (n) { return str(n.name, 12); }).slice(0, 4);
    if (!s.scene.length && cand.length && cand[0].here !== false) s.scene = [str(cand[0].name, 12)];
    s.hook = d.hook || '';
    s.phase = 'play'; s.turns = 0;   /* 套用過的回合數，app.js 每套用一次 AI 事件 +1 */
    delete s.draft;
    log(s, '踏入「' + s.pack.name + '」。');
    return s;
  }

  /* 位置比對：地點分段（多段時去掉第一段大地名）與人物位置有共同的兩字詞 */
  function segs(t) { return String(t || '').split(/[·・，,、\s()（）\/｜|\-—–]+/).filter(Boolean); }
  function bigr(t) { var o = {}; for (var i = 0; i + 1 < t.length; i++) o[t.substr(i, 2)] = 1; return o; }
  function nearPlace(s, w) {
    if (!w || !s.place) return true;
    var ps = segs(s.place), pb = bigr(ps.length > 1 ? ps.slice(1).join('') : (ps[0] || ''));
    return segs(w).some(function (x) { return Object.keys(bigr(x)).some(function (b) { return pb[b]; }); });
  }
  /* 關係名稱不在清單裡就補進去（上限 10 個） */
  function relOk(s, r) {
    r = str(r, 10); if (!r) return '';
    if (s.pack.rels.indexOf(r) < 0) { if (s.pack.rels.length >= 10) return ''; s.pack.rels.push(r); }
    return r;
  }

  /* ---------- 死亡 ---------- */
  function die(s, why) {
    if (s.dead) return;
    s.dead = { why: why, at: timeLabel(s), age: s.player.age };
    s.hurt = '死亡';
    log(s, '死亡：' + why);
  }

  /* ---------- 物品、人物 ---------- */
  function addItem(s, e, quiet) {
    var name = str(e.name, 20); if (!name) return null;
    var cat = s.pack.itemCats.indexOf(e.cat) >= 0 ? e.cat : '雜物';
    var n = Math.max(1, Math.min(99, parseInt(e.n, 10) || 1));
    var it = s.items.filter(function (x) { return x.name === name; })[0];
    if (it) { it.n += n; if (e.desc && !it.desc) it.desc = str(e.desc, 80); }
    else s.items.push({ name: name, cat: cat, n: n, desc: str(e.desc, 80), from: str(e.from, 20), look: e.look ? str(e.look, 200) : '' });
    if (!quiet) log(s, '得到' + name + (n > 1 ? '×' + n : '') + (e.from ? '（' + e.from + '）' : '') + '。');
    return name;
  }
  function addSkill(s, e) {
    var name = str(e.name, 16); if (!name || s.player.skills.some(function (k) { return k.name === name; })) return null;
    s.player.skills.push({ name: name, desc: str(e.desc, 80) });
    log(s, '獲得' + s.pack.skillName + '「' + name + '」。');
    return name;
  }
  function npc(s, name, quiet) {
    name = str(name, 12); if (!name || name === s.player.name) return null;
    if (!s.npcs[name]) name = akaOf(s, name) || name;   /* 用舊名提到改過名的人物：對到新名字 */
    if (!s.npcs[name]) {
      var st = {}; P().allNpcStats(s.pack).forEach(function (d) { st[d.key] = d.init; });
      s.npcs[name] = { who: '', age: '', sex: '', where: '', next: '', desc: '', look: '', rel: '陌生', st: st, met: stamp(s) };
      if (!quiet) log(s, '結識' + name + '。');
    }
    return s.npcs[name];
  }
  /* 曾用名：改名後舊名記在 aka，之後事件用舊名也對得到 */
  function akaOf(s, name) {
    var ks = Object.keys(s.npcs || {});
    for (var i = 0; i < ks.length; i++) if ((s.npcs[ks[i]].aka || []).indexOf(name) >= 0) return ks[i];
    return '';
  }
  function realName(s, name) { name = str(name, 12); return s.npcs[name] ? name : (akaOf(s, name) || name); }
  function blank(v) { return v === undefined || v === null || v === '' || v === '待補'; }
  /* 人物改名／合併：舊名那筆移到新名；新名已經有一筆就合併成一筆（好感取高；其他人物數值以新那筆為準，新那筆還是初始值就沿用舊的；
     文字欄位新那筆優先、缺的用舊那筆補；關係是陌生就沿用舊的）。回傳 'rename'、'merge' 或 '' */
  function renameNpc(s, from, to) {
    from = str(from, 12); to = String(to || '').replace(/[\s【】「」]/g, '').slice(0, 12);
    if (!from || !to || from === to || to === s.player.name) return '';
    var a = s.npcs[from]; if (!a) return '';
    var b = s.npcs[to], how = b ? 'merge' : 'rename';
    if (!b) s.npcs[to] = a;
    else {
      Object.keys(a).forEach(function (k) { if (k !== 'aka' && k !== 'st' && blank(b[k]) && !blank(a[k])) b[k] = a[k]; });
      b.st = b.st || {};
      P().allNpcStats(s.pack).forEach(function (d) {
        var av = a.st && a.st[d.key], bv = b.st[d.key];
        if (av == null) return;
        if (d.key === 'favor') b.st[d.key] = Math.max(av | 0, bv | 0);
        else if (bv == null || bv === d.init) b.st[d.key] = av;
      });
      if ((!b.rel || b.rel === '陌生') && a.rel) b.rel = a.rel;
      if (a.met) b.met = a.met;   /* 結識時間用早的那筆 */
      b.upd = Math.max(a.upd || 0, b.upd || 0);
      if (b.gone && !a.gone) delete b.gone;
    }
    var p = s.npcs[to], aka = (p.aka || []).concat(b ? (a.aka || []) : [], [from]);
    p.aka = aka.filter(function (x, i) { return x && x !== to && aka.indexOf(x) === i; }).slice(-6);
    delete s.npcs[from];
    var si = s.scene.indexOf(from);
    if (si >= 0) { if (s.scene.indexOf(to) >= 0) s.scene.splice(si, 1); else s.scene[si] = to; }
    (s.items || []).forEach(function (it) { if (it.from === from) it.from = to; });
    log(s, how === 'merge' ? '「' + from + '」就是' + to + '，兩筆人物資料已合併。' : from + '改稱' + to + '。');
    return how;
  }
  function applyNpc(s, e, quiet) {
    var p = npc(s, e.name, quiet); if (!p) return null;
    ['who', 'where', 'desc'].forEach(function (k) { if (e[k]) p[k] = str(e[k], 60); });
    if (e.next || e.plan) {
      p.next = str(e.next || e.plan, 80);
      /* 計畫開頭寫了時刻（16:05）就記下到期時間；比現在早就算隔天 */
      var mt = /^\s*(\d{1,2})[:：](\d{2})/.exec(p.next), now = s.time ? absMin(s.time) : 0;
      if (mt && s.time) { var due = now - s.time.hh * 60 - s.time.mm + (+mt[1]) * 60 + (+mt[2]); if (due < now - 5) due += 1440; p.due = due; }
      else delete p.due;
    }
    if (e.age) p.age = str(e.age, 8);
    if (e.sex === '男' || e.sex === '女') p.sex = e.sex;
    if (e.look) p.look = str(e.look, 240);
    if (e.gone) p.gone = str(e.gone, 20);
    if (e.rel) { var rr = relOk(s, e.rel); if (rr) p.rel = rr; }
    if (e.st && typeof e.st === 'object') P().allNpcStats(s.pack).forEach(function (d) { if (e.st[d.key] != null) p.st[d.key] = clamp(num(e.st[d.key]), d.min, d.max); });
    s.seq = (s.seq || 0) + 1; p.upd = s.seq;
    return p;
  }

  /* ---------- 事件套用 ---------- */
  function apply(s, events) {
    var notes = [], skipped = 0;
    if (s.phase !== 'play') return { msg: '', skipped: 0 };
    (events || []).forEach(function (e) {
      if (!e || !e.type || s.dead) return;
      var t = String(e.type);
      /* 常見別名 */
      if (t === 'favor') { t = 'nstat'; e.key = 'favor'; }
      if (t === 'stones' || t === 'money' || t === 'gold') { t = 'res'; if (!e.key) e.key = s.pack.res[0].key; }
      if (t === 'art') t = 'skill';
      switch (t) {
        case 'go':
          if (e.place) { s.place = str(e.place, 30); notes.push('📍' + s.place); }
          break;
        case 'time':
          var mins = parseTime(e.add); if (mins) advance(s, mins);
          break;
        case 'res':
          var rd = resDef(s, e.key) || (s.pack.res.length === 1 ? s.pack.res[0] : null); if (!rd) { skipped++; break; }
          var n = Math.round(clamp(e.n, -rd.cap, rd.cap));
          if (n < 0 && s.res[rd.key] + n < 0) n = -s.res[rd.key];
          s.res[rd.key] += n;
          if (n) { notes.push(rd.name + (n > 0 ? '+' : '') + n); log(s, rd.name + (n > 0 ? '+' : '') + n + (e.why ? '（' + e.why + '）' : '')); }
          break;
        case 'stat':
          var sd = statDef(s, e.key); if (!sd) { skipped++; break; }
          var before = statLabel(s, sd);
          if (sd.kind === 'ladder') {
            var step = e.to != null ? sd.steps.indexOf(String(e.to)) : -1;
            var nv = step >= 0 ? step : (s.stats[sd.key] | 0) + Math.round(clamp(e.n, -1, 1));
            s.stats[sd.key] = Math.max(0, Math.min(sd.steps.length - 1, nv));
          } else {
            var dn = clamp(e.n, -sd.cap, sd.cap);
            s.stats[sd.key] = clamp(Math.round((s.stats[sd.key] + dn) * 10) / 10, sd.min, sd.max);
          }
          var after = statLabel(s, sd);
          if (after !== before) { notes.push(sd.name + '：' + after); log(s, sd.name + '：' + before + ' → ' + after + (e.why ? '（' + e.why + '）' : '')); }
          break;
        case 'hurt':
          var lv = String(e.lv || ''), H = s.pack.hurt, worst = H.length - 1, li = H.indexOf(lv);
          if (lv === '死亡' || (hurtIdx(s) === worst && li >= worst - 1)) die(s, e.why || '傷重不治');
          else if (li >= 0) { s.hurt = lv; notes.push('狀態：' + lv); log(s, '狀態：' + lv + (e.why ? '（' + e.why + '）' : '')); }
          break;
        case 'item':
          var nm = addItem(s, e); if (nm) notes.push('得到' + nm);
          break;
        case 'use':
          var it = s.items.filter(function (i) { return i.name === e.name; })[0];
          if (!it) { log(s, '（帳上沒有' + e.name + '，略過）'); break; }
          var u = Math.max(1, parseInt(e.n, 10) || 1); it.n -= u;
          if (it.n <= 0) s.items.splice(s.items.indexOf(it), 1);
          notes.push('用掉' + e.name); log(s, '用掉' + e.name + (u > 1 ? '×' + u : '') + '。');
          break;
        case 'skill':
          if (e.name && !s.player.skills.some(function (k) { return k.name === e.name; })) s.pending.push({ kind: 'skill', e: e });
          break;
        case 'npc':
          if (e.was && e.name && str(e.was, 12) !== str(e.name, 12)) {
            var rw = renameNpc(s, e.was, e.name); if (rw) notes.push(str(e.was, 12) + '→' + str(e.name, 12));
          }
          if (e.name) e.name = realName(s, e.name);
          e._new = !s.npcs[str(e.name, 12)];
          applyNpc(s, e);
          break;
        case 'nstat':
          var q = npc(s, e.name); if (!q) break;
          var nd = find(P().allNpcStats(s.pack), e.key);
          if (!nd) { skipped++; break; }
          var f = Math.round(clamp(e.n, -nd.cap, nd.cap));
          q.st[nd.key] = clamp((q.st[nd.key] || 0) + f, nd.min, nd.max);
          if (f) notes.push(e.name + nd.name + (f > 0 ? '+' : '') + f);
          break;
        case 'scene':
          var names = (Array.isArray(e.names) ? e.names : []).map(function (x) { return realName(s, x); }).filter(function (x) { return x && x !== s.player.name; });
          names.forEach(function (x) { npc(s, x); });
          s.scene = names.slice(0, 4);
          break;
        case 'rel':
          var r2 = npc(s, e.name); if (!r2) break; e.rel = relOk(s, e.rel); if (!e.rel) break;
          if (r2.rel !== e.rel) { r2.rel = e.rel; notes.push(e.name + '：' + e.rel); log(s, '與' + e.name + '的關係變為「' + e.rel + '」。'); }
          break;
        case 'rep':
          var fd = find(s.pack.factions, e.key) || find(s.pack.factions, e.name);
          if (!fd) { skipped++; break; }
          var rv = Math.round(clamp(e.n, -10, 10)); s.rep[fd.key] = (s.rep[fd.key] || 0) + rv;
          if (rv) notes.push(fd.name + '聲望' + (rv > 0 ? '+' : '') + rv);
          break;
        case 'quest':
          if (!e.name) break;
          var qq = s.quests.filter(function (x) { return x.name === e.name; })[0];
          if (!qq) { qq = { name: str(e.name, 30), stage: '', note: '', done: false }; s.quests.push(qq); log(s, '新任務：' + qq.name); }
          if (e.stage) qq.stage = str(e.stage, 30);
          if (e.note) qq.note = str(e.note, 120);
          if (e.done && !qq.done) { qq.done = true; log(s, '完成任務：' + qq.name); notes.push('完成：' + qq.name); }
          break;
        case 'lore':
          if (!e.name) break;
          var lo = s.lore.filter(function (x) { return x.name === e.name; })[0];
          if (lo) lo.text = str(e.text, 200) || lo.text; else s.lore.push({ name: str(e.name, 30), text: str(e.text, 200) });
          break;
        case 'me':
          if (e.look) s.player.look_en = str(e.look, 240);
          break;
        case 'world':
          break; /* 遊戲中途出現就略過 */
        default: skipped++; log(s, '（不認識的事件 ' + t + '，略過）');
      }
    });
    /* 沒有 scene 事件時，用人物事件推算在場：here 明寫為準；位置寫到別處就離場 */
    if (!(events || []).some(function (e) { return e && e.type === 'scene'; })) {
      (events || []).forEach(function (e) {
        if (!e || e.type !== 'npc' || !e.name) return;
        var nm = str(e.name, 12), i = s.scene.indexOf(nm), p = s.npcs[nm];
        if (!p) return;
        var on = p.gone ? false : e.here === true ? true : e.here === false ? false : e.where ? nearPlace(s, e.where) : (e._new ? true : null);
        if (on === false && i >= 0) s.scene.splice(i, 1);
        else if (on === true && i < 0 && (e.here === true || e._new) && s.scene.length < 4) s.scene.push(nm);
        delete e._new;
      });
    }
    var msg = notes.slice(0, 4).join('、');
    if (s.pending.length) msg += (msg ? '；' : '') + '有 ' + s.pending.length + ' 樣東西待收下';
    if (s.dead) msg = '角色死亡';
    return { msg: msg, skipped: skipped };
  }

  function resolvePending(s, idx, accept) {
    var p = s.pending[idx]; if (!p) return;
    s.pending.splice(idx, 1);
    if (!accept) { log(s, '沒有收下' + (p.e.name || '') + '。'); return; }
    if (p.kind === 'item') addItem(s, p.e); else addSkill(s, p.e);
  }

  /* ---------- 送給 AI ---------- */
  function npcLine(s, n) {
    var v = s.npcs[n]; if (!v) return n;
    var st = P().allNpcStats(s.pack).map(function (d) { return d.name + (v.st[d.key] | 0); }).join('、');
    return n + (v.aka && v.aka.length ? '（曾用名' + v.aka.join('、') + '）' : '') + '：' + [v.who, v.age ? v.age + '歲' : '', v.rel, st, v.desc].filter(Boolean).join('，');
  }
  function compact(s) {
    var p = s.player;
    var o = {
      '世界': s.pack.name,
      '我': [p.name, p.gender, p.age ? p.age + '歲' : '', p.who].filter(Boolean).join('/'),
      '屬性': s.pack.stats.map(function (d) { return d.name + ' ' + statLabel(s, d); }).join('、'),
      '狀態': s.hurt, '地點': s.place || '未定', '時間': timeLabel(s)
    };
    s.pack.res.forEach(function (r) { o[r.name] = s.res[r.key]; });
    if (s.pack.factions.length) o['聲望'] = s.pack.factions.map(function (f) { return f.name + (s.rep[f.key] | 0); }).join('、');
    /* 在場人物：一回合最多 4 位，附完整資料 */
    var here = s.scene.filter(function (n) { return s.npcs[n] && !s.npcs[n].gone; }).slice(0, 4);
    if (here.length) o['在場'] = here.map(function (n) { return npcLine(s, n); });
    /* 不在場：最近更新的 8 位，只附位置與下一步 */
    var rec = Object.keys(s.npcs).filter(function (n) { return !s.npcs[n].gone && here.indexOf(n) < 0; })
      .sort(function (a, b) { return (s.npcs[b].upd || 0) - (s.npcs[a].upd || 0); }).slice(0, 8)
      .map(function (n) { var v = s.npcs[n]; return n + '＠' + (v.where || '不明') + (v.next ? '；' + v.next : '') + (v.due && absMin(s.time) > v.due ? '（時間已過，這回合交代結果並更新）' : ''); });
    if (rec.length) o['人物動向'] = rec;
    if (s.adult) { o['成人向'] = '開'; if (s.form && s.form.prefer) o['對象偏好'] = s.form.prefer; }
    if (s.dead) o['狀態'] = '已死亡';
    if (s.fix) o['上回合更正'] = s.fix;
    return o;
  }
  /* 被提到才附：不在場的人物、物品、能力 */
  function pool(s) {
    var out = [], here = s.scene || [];
    Object.keys(s.npcs).forEach(function (n) {
      if (here.indexOf(n) >= 0) return;
      out.push({ a: [n].concat(s.npcs[n].aka || []), c: '相關人物', k: 'npc:' + n, l: npcLine(s, n) });
    });
    s.items.forEach(function (it) {
      out.push({ a: [it.name], c: '相關物品', k: 'item:' + it.name, l: it.name + '×' + it.n + '（' + it.cat + '）' + (it.desc ? '：' + it.desc : '') });
    });
    s.player.skills.forEach(function (k) {
      out.push({ a: [k.name], c: '相關' + s.pack.skillName, k: 'skill:' + k.name, l: k.name + (k.desc ? '：' + k.desc : '') });
    });
    return out;
  }
  /* 原生聊天精簡狀態卡用 */
  function brief(s) {
    if (!s || s.phase !== 'play') return null;
    return {
      name: s.player.name, time: timeLabel(s), place: s.place || '未定', hurt: s.hurt,
      res: s.pack.res.map(function (r) { return r.name + ' ' + s.res[r.key]; }),
      stats: s.pack.stats.map(function (d) { return d.name + ' ' + statLabel(s, d); }),
      scene: (s.scene || []).slice(0, 4).map(function (n) { var v = s.npcs[n] || {}; return n + (v.rel ? '（' + v.rel + ' ' + ((v.st && v.st.favor) | 0) + '）' : ''); }),
      quests: s.quests.filter(function (q) { return !q.done; }).slice(0, 3).map(function (q) { return q.name; })
    };
  }

  /* 12-17 以前：AI 把物品分類、狀態等級寫成物件時，存檔裡留下「[objec」。原名救不回來，換回預設值 */
  function fixObj(s) {
    var p = s.pack, D = SIM.DEFAULT_PACK, bad = function (x) { return /^\[obje/.test(String(x)); };
    if (!p) return;
    if ((p.itemCats || []).some(bad)) {
      var keep = p.itemCats.filter(function (x) { return !bad(x); });
      D.itemCats.forEach(function (c) { if (keep.indexOf(c) < 0 && keep.length < 6) keep.push(c); });
      if (keep.indexOf('雜物') < 0) keep.push('雜物');
      p.itemCats = keep;
      (s.items || []).forEach(function (it) { if (keep.indexOf(it.cat) < 0) it.cat = '雜物'; });
    }
    if ((p.hurt || []).some(bad)) {
      var i = Math.max(0, p.hurt.indexOf(s.hurt));
      p.hurt = D.hurt.slice(); s.hurt = p.hurt[Math.min(i, p.hurt.length - 1)];
    }
    (p.stats || []).forEach(function (d) { if (d.kind === 'ladder' && (d.steps || []).some(bad)) d.steps = d.steps.map(function (x, j) { return bad(x) ? '第' + (j + 1) + '級' : x; }); });
    (s.items || []).forEach(function (it) { if (bad(it.name)) it.name = '不明物品'; });
  }
  function migrate(s) {
    if (!s.pending) s.pending = [];
    if (!s.scene) s.scene = [];
    if (!s.opt) s.opt = { art: true };
    if (s.dead === undefined) s.dead = false;
    fixObj(s);
    return s;
  }

  return {
    timeLabel: timeLabel, statLabel: statLabel, statDef: statDef, hurtIdx: hurtIdx, parseTime: parseTime, advance: advance,
    create: create, applyWorld: applyWorld, commitDraft: commitDraft, resetValues: resetValues,
    apply: apply, resolvePending: resolvePending, addItem: addItem, npc: npc, log: log, renameNpc: renameNpc,
    compact: compact, pool: pool, brief: brief, migrate: migrate, npcLine: npcLine, die: die
  };
})();
