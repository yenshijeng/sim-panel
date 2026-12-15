/* LTRewind v1.1：v1.1 更早回合的回覆被重送時回傳 'stale'，不重套。v1.0：LunaTalk 面板共用模組「回溯／重說／改寫」
 * 平台的回溯會刪掉某則訊息之後的全部內容、重說會換掉最後一則 AI 回覆、改寫會原地改掉最後一則 AI 回覆的文字，
 * 對話編號都不變。面板存檔不會跟著倒退，所以這個模組替最近 N 回合存快照，偵測到上述情況時把存檔換回對應的快照。
 *
 * 用法（面板端）：
 *   LTRewind.init({ get, set, store, key, keep, toast, max });
 *     get()     → 目前存檔物件
 *     set(s)    → 換成這份存檔（面板自己負責存檔、重畫）
 *     store     → { get(key) → Promise, set(key, v), del(key) }
 *     key()     → 這個對話的快照存放鍵，例如 'rw:' + 對話編號
 *     keep      → 還原時保留目前值、不跟著倒退的欄位（對話編號、設定、建立時間等）
 *     toast(msg)、max（保留幾回合，預設 10）
 *   LTRewind.load()                    換對話或讀到存檔後呼叫
 *   LTRewind.clear()                   刪除角色、重新創角、匯入存檔時呼叫
 *   LTRewind.snap()                    面板按鈕會先改數值再送訊息時，改之前先拍一張
 *   LTRewind.sent(text, pre)           面板送出訊息時呼叫（pre 是 snap() 的結果，沒有改數值可省略）
 *   LTRewind.beforeEvents({ id, pu })  套用 AI 回覆的事件「之前」呼叫
 *   LTRewind.timeline({ list })        載入器回報畫面上的訊息指紋清單時呼叫
 *
 * 載入器要提供：
 *   events 訊息多帶 pu：這則 AI 回覆前一則玩家訊息的指紋（含再前一則 AI 回覆的開頭，避免兩回合都打「繼續」被當成同一回合）
 *   tl 訊息：{ t:'tl', conv, list:[指紋…] }，玩家訊息用 'u' + djb(去空白的訊息前 200 字)，AI 回覆用事件 id；畫面穩定 3 秒才送
 */
window.LTRewind = (function () {
  var C = null, log = [], curKey = '', busy = false;
  function djb(s) { var h = 5381; s = String(s || ''); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h; }
  function norm(t) { return String(t || '').replace(/\s+/g, '').slice(0, 200); }
  function ufp(t) { return 'u' + djb(norm(t)); }
  function cp(v) { return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function max() { return (C && C.max) || 10; }
  function save() { if (C && curKey) try { C.store.set(curKey, { v: 1, log: log }); } catch (e) {} }
  function trim() {
    var n = log.filter(function (e) { return e.kind === 'a'; }).length;
    while (n > max() && log.length) { var x = log.shift(); if (x.kind === 'a') n--; }
  }
  function restore(pre) {
    var cur = C.get(), s = cp(pre);
    if (cur && s) (C.keep || []).forEach(function (k) { if (k in cur) s[k] = cur[k]; else delete s[k]; });
    C.set(s);
  }
  return {
    ver: '1.1', ufp: ufp,
    init: function (cfg) { C = cfg; },
    load: function () {
      if (!C) return Promise.resolve();
      if (C.key() === curKey) return Promise.resolve();
      curKey = C.key(); log = [];
      var k = curKey;
      return Promise.resolve(C.store.get(k)).then(function (d) { if (k === curKey && d && Array.isArray(d.log)) log = d.log; }).catch(function () {});
    },
    clear: function () { log = []; if (C && curKey) try { C.store.del(curKey); } catch (e) {} },
    snap: function () { return C ? cp(C.get()) : null; },
    sent: function (text, pre) {
      if (!C || !C.get()) return;
      log.push({ kind: 's', fp: ufp(text), pre: pre || cp(C.get()), seen: false, at: Date.now() });
      trim(); save();
    },
    /* 回傳 'redo'：這回合的 AI 回覆被重說／改寫，已先退回這則回覆套用前的狀態；
       回傳 'stale'：這則是更早回合（不是最後一則）的回覆換了指紋又送來，呼叫端應略過不套用 */
    beforeEvents: function (d) {
      if (!C || !C.get() || !d || !d.id) return '';
      var res = '';
      if (d.pu) {
        var last = true;
        for (var i = log.length - 1; i >= 0; i--) {
          var e = log[i];
          if (e.kind !== 'a') continue;
          if (e.pu === d.pu && e.fp !== d.id) {
            if (!last) return 'stale';   /* 更早回合的回覆又被送來一次（畫面重畫等），後面回合都已套用，不再重套 */
            restore(e.pre); log = log.slice(0, i); res = 'redo';
            if (C.toast) C.toast('這回合的回覆換過了，面板先退回這則回覆之前的數值');
            break;
          }
          if (last && e.pu !== d.pu) { last = false; continue; }
          if (!last) continue;
          break;
        }
      }
      if (log.some(function (e) { return e.kind === 'a' && e.fp === d.id; })) return res;
      log.push({ kind: 'a', fp: d.id, pu: d.pu || '', pre: cp(C.get()), seen: true, at: Date.now() });
      trim(); save();
      return res;
    },
    timeline: function (d) {
      if (!C || !C.get() || busy || !d || !Array.isArray(d.list) || !d.list.length || !log.length) return '';
      var has = {}; d.list.forEach(function (f) { has[f] = 1; });
      var changed = false;
      log.forEach(function (e) { if (!e.seen && has[e.fp]) { e.seen = true; changed = true; } });
      var i = -1;
      for (var j = log.length - 1; j >= 0; j--) { if (has[log[j].fp]) { i = j; break; } }
      var after = log.slice(i + 1), gone = after.filter(function (e) { return e.seen && !has[e.fp]; });
      if (!gone.length) { if (changed) save(); return ''; }
      busy = true;
      try {
        if (i < 0) {
          log = []; save();
          if (C.toast) C.toast('偵測到回溯超過 ' + max() + ' 回合，面板數值沒辦法自動退回，可能跟劇情對不上');
          return 'far';
        }
        restore(after[0].pre); log = log.slice(0, i + 1); save();
        if (C.toast) C.toast('偵測到回溯，面板數值已退回對應的回合');
        return 'rewind';
      } finally { busy = false; }
    },
    _log: function () { return log; }
  };
})();
