/* 存檔：IndexedDB（lt-store），失敗時退回 localStorage */
window.SIM = window.SIM || {};
SIM.store = (function () {
  var DB = 'lt-store', OS = 'kv', GAME = 'sim', dbp = null;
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
    return open().then(function (db) {
      return new Promise(function (res) {
        var q = db.transaction(OS, 'readonly').objectStore(OS).get(k(key));
        q.onsuccess = function () { res(q.result === undefined ? null : q.result); };
        q.onerror = function () { res(lsGet(key)); };
      });
    }).catch(function () { return lsGet(key); });
  }
  function set(key, v) {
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
    return open().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(OS, 'readwrite');
        tx.objectStore(OS).delete(k(key));
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { try { localStorage.removeItem(k(key)); } catch (e) {} return false; });
  }
  /* 匯出碼：JSON → UTF-8 → base64 */
  /* 匯出時拿掉圖片資料（匯入後會重新排隊畫圖），存檔碼才不會太長 */
  function exportCode(obj) { return btoa(unescape(encodeURIComponent(JSON.stringify(obj, function (k, v) { return k === 'data' || k === 'prev' ? undefined : v; })))); }
  function importCode(code) { return JSON.parse(decodeURIComponent(escape(atob(String(code).trim())))); }
  return { get: get, set: set, del: del, exportCode: exportCode, importCode: importCode };
})();
