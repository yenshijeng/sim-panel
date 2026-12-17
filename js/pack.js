/* 世界包（world/v1）：預設通用包、驗證、成人數值過濾 */
window.SIM = window.SIM || {};
SIM.LIMITS = { res: 4, stats: 6, factions: 4, npcStats: 3, adultStats: 2, itemCats: 6, rels: 10, ladder: 12 };

SIM.DEFAULT_PACK = {
  name: '自訂世界',
  art: 'detailed anime illustration, cinematic lighting',
  calendar: { era: '', start: 1 },
  res: [{ key: 'money', name: '金錢', init: 100, cap: 500 }],
  stats: [{ key: 'lv', name: '等級', kind: 'num', min: 1, max: 99, init: 1, cap: 1 }],
  hurt: ['無', '輕傷', '重傷', '瀕死'],
  itemCats: ['裝備', '消耗品', '重要物品', '雜物'],
  skillName: '能力',
  factions: [],
  npcStats: [{ key: 'favor', name: '好感', min: -100, max: 100, init: 0, cap: 10 }],
  adultStats: [
    { key: 'intim', name: '親密', min: 0, max: 100, init: 0, cap: 10 },
    { key: 'lust', name: '性欲值', min: 0, max: 100, init: 0, cap: 10 }
  ],
  rels: ['陌生', '相識', '友好', '信任', '戀人', '對手', '仇敵']
};

SIM.pack = (function () {
  /* AI 有時把文字欄寫成物件（例如 {"name":"機體裝備","desc":…}），直接轉字串會變成「[object Object]」：先取裡面的名稱 */
  function txt(v) { return v && typeof v === 'object' ? (v.name != null ? v.name : v.label != null ? v.label : v.title != null ? v.title : v.text != null ? v.text : v.value != null ? v.value : '') : v; }
  function str(v, n) { v = txt(v); return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n || 12); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function okKey(k, used, i, pre) {
    k = String(k || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);
    if (!k || used[k]) k = pre + (i + 1);
    while (used[k]) k += '_';
    used[k] = 1; return k;
  }
  function arr(v) { return Array.isArray(v) ? v : []; }

  function numStat(o, i, used, pre, defMin, defMax) {
    var min = num(o.min, defMin), max = num(o.max, defMax);
    if (max <= min) { min = defMin; max = defMax; }
    var init = Math.max(min, Math.min(max, num(o.init, min < 0 ? 0 : min)));
    var cap = Math.max(1, Math.round(num(o.cap, Math.max(1, Math.ceil((max - min) / 10)))));
    return { key: okKey(o.key, used, i, pre), name: str(o.name, 8) || '數值' + (i + 1), kind: 'num', min: min, max: max, init: init, cap: cap };
  }

  /* 把 AI 給的世界包整理成面板能用的樣子；回傳 { pack, warns } */
  function normalize(raw, adult) {
    var D = SIM.DEFAULT_PACK, L = SIM.LIMITS, w = [], p = {};
    raw = raw && typeof raw === 'object' ? raw : (w.push('世界包不是物件，改用預設通用包'), {});
    p.name = str(raw.name, 24) || D.name;
    p.art = str(raw.art, 160) || D.art;
    var cal = raw.calendar || {};
    p.calendar = { era: str(cal.era, 8), start: Math.round(num(cal.start, 1)) };

    var used = {};
    p.res = arr(raw.res).slice(0, L.res).map(function (o, i) {
      var init = Math.max(0, Math.round(num(o.init, 0)));
      /* 單次上限不超過「初始值或 100」的 5 倍，避免 AI 一次灑幾萬 */
      var cap = Math.max(1, Math.round(num(o.cap, Math.max(10, init || 100))));
      cap = Math.min(cap, Math.max(init, 100) * 5);
      return { key: okKey(o.key, used, i, 'r'), name: str(o.name, 8) || '資源' + (i + 1), init: init, cap: cap };
    });
    if (arr(raw.res).length > L.res) w.push('資源超過 ' + L.res + ' 種，只取前 ' + L.res + ' 種');
    if (!p.res.length) { p.res = JSON.parse(JSON.stringify(D.res)); }

    used = {};
    p.stats = arr(raw.stats).slice(0, L.stats).map(function (o, i) {
      if (o.kind === 'ladder' && arr(o.steps).length >= 2) {
        var steps = arr(o.steps).slice(0, L.ladder).map(function (s) { return str(s, 10); }).filter(Boolean);
        var init = steps.indexOf(str(o.init, 10)); if (init < 0) init = Math.max(0, Math.min(steps.length - 1, Math.round(num(o.init, 0))));
        return { key: okKey(o.key, used, i, 's'), name: str(o.name, 8) || '階級' + (i + 1), kind: 'ladder', steps: steps, init: init };
      }
      return numStat(o, i, used, 's', 0, 100);
    });
    if (arr(raw.stats).length > L.stats) w.push('屬性超過 ' + L.stats + ' 項，只取前 ' + L.stats + ' 項');
    if (!p.stats.length) p.stats = JSON.parse(JSON.stringify(D.stats));

    var hurt = arr(raw.hurt).map(function (s) { return str(s, 6); }).filter(Boolean).slice(0, 6);
    p.hurt = hurt.length >= 2 ? hurt : D.hurt.slice();
    /* 第一級要是健康狀態；AI 常從「輕傷」開始寫 */
    if (!/^(無|無恙|無礙|無傷|正常|健康|健在|良好|完好|安好|健全)$/.test(p.hurt[0])) { p.hurt.unshift('無'); if (p.hurt.length > 6) p.hurt.splice(5, 1); }

    var cats = arr(raw.itemCats).map(function (s) { return str(s, 6); }).filter(Boolean).slice(0, L.itemCats);
    p.itemCats = cats.length ? cats : D.itemCats.slice();
    if (p.itemCats.indexOf('雜物') < 0) { if (p.itemCats.length >= L.itemCats) p.itemCats.pop(); p.itemCats.push('雜物'); }

    p.skillName = str(raw.skillName, 6) || D.skillName;

    used = {};
    p.factions = arr(raw.factions).slice(0, L.factions).map(function (o, i) {
      return { key: okKey(o.key, used, i, 'f'), name: str(o.name, 10) || '勢力' + (i + 1), init: Math.round(num(o.init, 0)) };
    });

    used = {};
    p.npcStats = arr(raw.npcStats).slice(0, L.npcStats).map(function (o, i) { return numStat(o, i, used, 'n', -100, 100); });
    if (!p.npcStats.some(function (s) { return s.key === 'favor'; })) {
      if (p.npcStats.length >= L.npcStats) p.npcStats.pop();
      p.npcStats.unshift({ key: 'favor', name: '好感', kind: 'num', min: -100, max: 100, init: 0, cap: 10 });
      used.favor = 1;
    }
    /* 成人數值：只有 R18 卡才保留 */
    if (adult) {
      var ad = arr(raw.adultStats).length ? arr(raw.adultStats) : D.adultStats;
      p.adultStats = ad.slice(0, L.adultStats).map(function (o, i) { var s = numStat(o, i, used, 'a', 0, 100); s.adult = true; return s; });
    } else p.adultStats = [];

    var rels = arr(raw.rels).map(function (s) { return str(s && typeof s === 'object' ? (s.name || s.label || s.text) : s, 10); }).filter(Boolean).slice(0, L.rels);
    p.rels = rels.length >= 2 ? rels : D.rels.slice();
    if (p.rels.indexOf('陌生') < 0) p.rels.unshift('陌生');
    return { pack: p, warns: w };
  }

  function fallback(form, adult) {
    var r = normalize(JSON.parse(JSON.stringify(SIM.DEFAULT_PACK)), adult).pack;
    if (form) r.name = str(form.core || form.type, 24) || r.name;
    return r;
  }
  /* 全部 NPC 數值（含成人） */
  function allNpcStats(p) { return (p.npcStats || []).concat(p.adultStats || []); }
  /* 匯入全年齡卡時去掉成人數值 */
  function stripAdult(S) {
    if (!S || !S.pack) return S;
    var keys = (S.pack.adultStats || []).map(function (s) { return s.key; });
    S.pack.adultStats = []; S.adult = false;
    Object.keys(S.npcs || {}).forEach(function (n) { keys.forEach(function (k) { if (S.npcs[n].st) delete S.npcs[n].st[k]; }); });
    return S;
  }
  return { normalize: normalize, fallback: fallback, allNpcStats: allNpcStats, stripAdult: stripAdult };
})();
