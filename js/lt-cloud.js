/* lt-cloud v0.2（P2：可指定 role、離開頁面時 keepalive 上傳）：雲端存檔用戶端（共用模組，正本在 sim-panel；P3 會讓修仙、異世界迷宮等面板沿用）
 * 後端：Cloudflare Worker lt-save（https://lt-save.chicofy.workers.dev），規格見專案「共用模組/雲端存檔_規格_v0.1.md」
 * 身分：同步碼（16 碼 Crockford Base32），只放在 header X-Sync-Code，伺服器只存雜湊
 * 不能跨卡讀檔：每個請求都帶 role（卡片 roleId），伺服器只讀寫同一張卡的紀錄
 * 用法：var C = LTCloud.create({ game: 'sim', store: SIM.store, role: function () { return curRole; } });
 */
window.LTCloud = (function () {
  var API = 'https://lt-save.chicofy.workers.dev';
  var ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var ERR = {
    bad_code: '同步碼格式不對',
    forbidden: '雲端只接受正式面板的連線',
    too_large: '存檔太大，雲端收不下（可以改用存檔碼）',
    too_many: '這張卡的雲端存檔已經 50 份，請先刪掉幾份',
    slow_down: '操作太頻繁，請等一分鐘再試',
    quota: '雲端今天的免費額度用完了，明天會恢復；本機存檔不受影響',
    server: '雲端發生錯誤，請稍後再試',
    not_found: '雲端沒有這份存檔',
    net: '連不上雲端（網路或瀏覽器擋住了），本機存檔不受影響',
    timeout: '雲端回應太慢，請稍後再試',
    no_code: '還沒有設定同步碼',
    no_role: '讀不到這張卡的編號，暫時不能用雲端存檔'
  };
  function genCode() {
    var u = new Uint8Array(16), s = '';
    crypto.getRandomValues(u);
    for (var i = 0; i < 16; i++) s += ABC[u[i] & 31];
    return s;
  }
  /* 玩家輸入：去掉空白與連字號、轉大寫；I/L 當 1、O 當 0（Crockford 規則）。不合格回空字串 */
  function norm(t) {
    var c = String(t || '').toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
    return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(c) ? c : '';
  }
  function fmt(c) { return c ? c.replace(/(.{4})(?=.)/g, '$1-') : ''; }
  function msg(e) { return ERR[e] || ('雲端錯誤：' + e); }

  function create(o) {
    var game = o.game, ST = o.store, roleOf = o.role, code = '', loaded = null;
    function load() {
      if (!loaded) loaded = ST.get('cloud.code').then(function (c) { code = norm(c); return code; }).catch(function () { return ''; });
      return loaded;
    }
    function setCode(c) { code = norm(c); loaded = Promise.resolve(code); return code ? ST.set('cloud.code', code) : ST.del('cloud.code'); }
    /* 回傳 {ok:true, body} 或 {ok:false, err, status, body} */
    /* o.role：指定卡片（換對話前補送上一個對話用）；o.keep：離開頁面時用 keepalive，資料小於 60KB 才有效 */
    function req(method, path, q, body, o) {
      o = o || {};
      return load().then(function () {
        var role = o.role || roleOf();
        if (path !== '/v1/ping') {
          if (!code) return { ok: false, err: 'no_code' };
          if (!role) return { ok: false, err: 'no_role' };
        }
        var url = API + path, qs = [];
        if (q) { q.game = game; q.role = role; for (var k in q) qs.push(k + '=' + encodeURIComponent(q[k])); url += '?' + qs.join('&'); }
        var h = { 'X-Sync-Code': code };
        var init = { method: method, headers: h, cache: 'no-store' };
        if (body) { body.game = game; body.role = role; h['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); if (o.keep && init.body.length < 60000) init.keepalive = true; }
        var ac = typeof AbortController !== 'undefined' ? new AbortController() : null, to = 0;
        if (ac) { init.signal = ac.signal; to = setTimeout(function () { ac.abort(); }, 12000); }
        return fetch(url, init).then(function (r) {
          clearTimeout(to);
          return r.json().catch(function () { return {}; }).then(function (j) {
            return r.ok ? { ok: true, body: j } : { ok: false, err: j.error || ('http_' + r.status), status: r.status, body: j };
          });
        }, function (e) { clearTimeout(to); return { ok: false, err: e && e.name === 'AbortError' ? 'timeout' : 'net' }; });
      });
    }
    /* 本機記住每份雲端存檔上次同步的版本號（衝突判斷用）。依卡片分開記 */
    function vk(key, role) { return 'cloud.ver.' + (role || roleOf() || '') + '.' + key; }
    return {
      load: load,
      code: function () { return code; },
      setCode: setCode,
      ping: function () { return req('GET', '/v1/ping'); },
      list: function () { return req('GET', '/v1/list', {}); },
      get: function (key) { return req('GET', '/v1/save', { key: key }); },
      put: function (key, d, o) { return req('POST', '/v1/save', null, { key: key, mode: d.mode || '', base: d.base | 0, label: d.label || '', uSeen: d.uSeen | 0, data: d.data }, o); },
      del: function (key) { return req('DELETE', '/v1/save', { key: key }); },
      ver: function (key, role) { return ST.get(vk(key, role)).then(function (v) { return v | 0; }); },
      setVer: function (key, v, role) { return v ? ST.set(vk(key, role), v) : ST.del(vk(key, role)); }
    };
  }
  return { create: create, genCode: genCode, norm: norm, fmt: fmt, msg: msg, API: API };
})();
