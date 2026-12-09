/* 存檔：IndexedDB（lt-store），失敗時退回 localStorage */
window.SIM = window.SIM || {};
SIM.store = (function () {
  var DB = 'lt-store', OS = 'kv', GAME = 'sim', dbp = null;
  /* 記憶體快取：瀏覽器封鎖第三方儲存時（IndexedDB 與 localStorage 都不能用），同一頁面內仍不會掉存檔 */
  var mem = {};
  function cp(v) { return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      try {
        var r = indexedDB.open(DB, 1);
        r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(OS)) r.result.createObjectStore(OS); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function k(key) { return GAME + ':' + key; }
  function lsGet(key) { try { var t = localStorage.getItem(k(key)); return t ? JSON.parse(t) : null; } catch (e) { return null; } }
  function lsSet(key, v) { try { localStorage.setItem(k(key), JSON.stringify(v)); } catch (e) {} }
  function get(key) {
    if (Object.prototype.hasOwnProperty.call(mem, key)) return Promise.resolve(cp(mem[key]));
    return open().then(function (db) {
      return new Promise(function (res) {
        var q = db.transaction(OS, 'readonly').objectStore(OS).get(k(key));
        q.onsuccess = function () { res(q.result === undefined ? null : q.result); };
        q.onerror = function () { res(lsGet(key)); };
      });
    }).catch(function () { return lsGet(key); });
  }
  function set(key, v) {
    mem[key] = cp(v);
    return open().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(OS, 'readwrite');
        tx.objectStore(OS).put(JSON.parse(JSON.stringify(v)), k(key));
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { lsSet(key, v); res(false); };
      });
    }).catch(function () { lsSet(key, v); return false; });
  }
  function del(key) {
    delete mem[key];
    return open().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(OS, 'readwrite');
        tx.objectStore(OS).delete(k(key));
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { try { localStorage.removeItem(k(key)); } catch (e) {} return false; });
  }
  /* 檢查儲存空間能不能用：IndexedDB 或 localStorage 任一可寫入讀回即可 */
  var okp = null;
  function probe() {
    if (okp) return okp;
    var t = String(Date.now());
    okp = open().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction(OS, 'readwrite'); tx.objectStore(OS).put(t, k('_probe'));
          tx.oncomplete = function () { res(true); }; tx.onerror = function () { res(false); };
        } catch (e) { res(false); }
      });
    }).catch(function () { return false; }).then(function (ok) {
      if (ok) return true;
      try { localStorage.setItem(k('_probe'), t); return localStorage.getItem(k('_probe')) === t; } catch (e) { return false; }
    });
    return okp;
  }
  /* 匯出碼：JSON → UTF-8 → base64 */
  /* 匯出時拿掉圖片資料（匯入後會重新排隊畫圖），存檔碼才不會太長 */
  function exportCode(obj) { return btoa(unescape(encodeURIComponent(JSON.stringify(obj, function (k, v) { return k === 'data' || k === 'prev' ? undefined : v; })))); }
  function importCode(code) { return JSON.parse(decodeURIComponent(escape(atob(String(code).trim())))); }
  /* 壓縮版存檔碼（SZ1.開頭）：JSON → UTF-8 → deflate-raw → base64，約只剩舊格式的 1/5～1/10。
     瀏覽器不支援 CompressionStream 時退回舊格式；匯入兩種都認 */
  var ZP = 'SZ1.';
  function b64(u8) { var s = '', i, n = 0x8000; for (i = 0; i < u8.length; i += n) s += String.fromCharCode.apply(null, u8.subarray(i, i + n)); return btoa(s); }
  function unb64(t) { var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function pipe(u8, T) { return new Response(new Blob([u8]).stream().pipeThrough(new T('deflate-raw'))).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function exportCodeZ(obj) {
    var j = JSON.stringify(obj, function (k, v) { return k === 'data' || k === 'prev' ? undefined : v; });
    if (typeof CompressionStream === 'undefined') return Promise.resolve(exportCode(obj));
    return pipe(new TextEncoder().encode(j), CompressionStream).then(function (u) { return ZP + b64(u); }).catch(function () { return exportCode(obj); });
  }
  function importCodeZ(code) {
    var c = String(code || '').replace(/\s+/g, '');
    if (c.indexOf(ZP) !== 0) return Promise.resolve().then(function () { return importCode(c); });
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('這個瀏覽器不能讀壓縮存檔碼'));
    return pipe(unb64(c.slice(ZP.length)), DecompressionStream).then(function (u) { return JSON.parse(new TextDecoder().decode(u)); });
  }
  return { get: get, set: set, del: del, probe: probe, exportCode: exportCode, importCode: importCode, exportCodeZ: exportCodeZ, importCodeZ: importCodeZ };
})();
