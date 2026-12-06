/* 自動配圖：排隊＋供應者鏈（js/imggen.js：HF Z-Image → Cloudflare Worker → Pollinations），失敗退回剪影／名字首字
 * 畫風取自世界包的 art 欄位（AI 開局時用英文寫）
 * 網址仍用 Pollinations 格式當「工作描述」，舊存檔不用重畫 */
window.SIM = window.SIM || {};
SIM.ART = {
  base: 'high detail, safe for work, fully clothed, no text, no watermark',
  portrait: 'single person, upper body portrait, facing viewer, simple blurred background',
  item: 'single object, game item icon, centered, dark plain background'
};
SIM.img = (function () {
  var GAP = 3000, TIMEOUT = 300000, MAXTRY = 3, MAXLIMIT = 200, VER = 2;
  var q = [], busy = false, last = 0, onDone = null;
  function hash(s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h % 1000000; }
  function url(prompt, w, h, seed) {
    return 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) +
      '?width=' + w + '&height=' + h + '&seed=' + seed + '&nologo=true&model=flux';
  }
  /* 依存檔找出需要配圖的對象，加入排隊 */
  function sync(S) {
    if (!S || !S.opt || S.opt.art === false || S.phase !== 'play') return;
    var p = S.player, style = S.pack.art || '';
    if (p.look_en) {
      var pr = [style, SIM.ART.base, SIM.ART.portrait, (p.gender === '女' ? 'woman' : p.gender === '男' ? 'man' : 'person') + ', ' + p.look_en].filter(Boolean).join(', ');
      need(p, 'img', url(pr, 512, 768, hash(p.name)), 'player', 384);
    }
    Object.keys(S.npcs).forEach(function (n) {
      var v = S.npcs[n]; if (!v.look) return;
      var pr = [style, SIM.ART.base, SIM.ART.portrait, v.look].filter(Boolean).join(', ');
      need(v, 'img', url(pr, 512, 768, hash(n)), 'npc:' + n, 384);
    });
    S.items.forEach(function (it) {
      if (!it.look) return;
      var pr = [style, SIM.ART.base, SIM.ART.item, it.look].filter(Boolean).join(', ');
      need(it, 'img', url(pr, 384, 384, hash(it.name)), 'item:' + it.name, 192);
    });
    pump();
  }
  /* obj[key] = { url, st: pend|ok|fail, tries, at } ；網址變了（例如突破換造型）就重畫 */
  function need(obj, key, u, tag, w) {
    var c = obj[key];
    if (c && c.st === 'ok' && (c.v !== VER || (!c.data && !c.src))) { c.st = 'pend'; c.tries = 0; c.lim = 0; }
    if (c && c.url === u && (c.st === 'ok' || c.st === 'pend' || (c.st === 'fail' && c.tries >= MAXTRY))) return;
    if (!c || c.url !== u) obj[key] = c = { url: u, st: 'pend', tries: 0, at: 0, prev: c && c.st === 'ok' && c.v === VER ? (c.data || c.src || '') : (c && c.prev && c.prev.indexOf('data:') === 0 ? c.prev : '') };
    else c.st = 'pend';
    c.w = w || 256;
    if (!q.some(function (j) { return j.c === c; })) q.push({ c: c, tag: tag });
  }
  function pump() {
    if (busy || !q.length) return;
    var now = Date.now(), k = -1;
    for (var i = 0; i < q.length; i++) if (!q[i].c.at || now >= q[i].c.at) { k = i; break; }
    if (k < 0) { setTimeout(pump, 15000); return; }
    if (k > 0) q.unshift(q.splice(k, 1)[0]);
    var wait = Math.max(0, last + GAP - now);
    busy = true;
    setTimeout(function () {
      var job = q.shift(); if (!job) { busy = false; return; }
      last = Date.now();
      var c = job.c, done = false, shrink = '', att = c.url + '&_a=' + ((c.tries || 0) * 100 + (c.lim || 0));
      var t = setTimeout(function () { fin('fail'); }, TIMEOUT);
      function fin(r) {
        if (done) return; done = true; clearTimeout(t);
        if (r === 'ok') { c.st = 'ok'; c.v = VER; c.src = att; if (shrink) { c.data = shrink; c.src = ''; } }
        else if (r === 'limit') {          /* 額度用完的佔位圖：不算失敗，晚點再排 */
          c.lim = (c.lim || 0) + 1;
          if (c.lim <= MAXLIMIT) { c.st = 'pend'; c.at = Date.now() + (c.wait || GAP); q.push(job); } else c.st = 'fail';
        } else { c.tries++; c.st = 'fail'; if (c.tries < MAXTRY) { c.at = Date.now() + 60000 * c.tries; c.st = 'pend'; q.push(job); } }
        busy = false;
        if (onDone) onDone(job.tag, r === 'ok');
        pump();
      }
      var prov = '';
      SIM.gen.blob(c.url).then(function (b) {
        prov = b.provider;
        return createImageBitmap(b);
      }).then(function (bmp) {
        if (prov === 'poll' && isLimitPic(bmp)) { c.wait = 46000; fin('limit'); return; }
        /* 縮小存成 JPEG 放進存檔：之後不用再要圖，重新整理也還在 */
        try {
          var w = c.w || 256, h = Math.round(w * bmp.height / bmp.width), cv = document.createElement('canvas');
          cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
          shrink = cv.toDataURL('image/jpeg', 0.85);
        } catch (e) {}
        c.by = prov;          /* 哪家畫的：hf／worker／poll（poll 有浮水印） */
        fin('ok');
      }).catch(function (e) {
        if (e && e.kind === 'limit') { c.wait = e.wait; fin('limit'); } else fin('fail');
      });
    }, wait);
  }
  /* Pollinations 額度用完時回傳一張米白底的「Free limit reached」圖：四個角落都是米白色 */
  function isLimitPic(bmp) {
    try {
      var cv = document.createElement('canvas'); cv.width = 32; cv.height = 48;
      var g = cv.getContext('2d'); g.drawImage(bmp, 0, 0, 32, 48);
      var pts = [[1, 1], [30, 1], [1, 46], [30, 46], [16, 2], [16, 45]], cream = 0;
      pts.forEach(function (p) { var d = g.getImageData(p[0], p[1], 1, 1).data; if (d[0] > 238 && d[1] > 232 && d[2] > 205 && d[0] - d[2] > 6) cream++; });
      return cream >= 5;
    } catch (e) { return false; }
  }
  /* 顯示用：成功的網址；還沒好就回傳上一張（換造型時不閃成空白） */
  function src(c) { return c && c.st === 'ok' && c.v === VER ? (c.data || c.src || '') : (c && c.prev) || ''; }
  /* 重新整理頁面時，把先前放棄的圖重新排進去 */
  function retryFailed(S) {
    function r(c) { if (c && c.st === 'fail') { c.st = 'pend'; c.tries = 0; c.lim = 0; c.at = 0; } }
    if (!S || !S.player) return; r(S.player.img);
    Object.keys(S.npcs).forEach(function (n) { r(S.npcs[n].img); });
    S.items.forEach(function (i) { r(i.img); });
  }
  function pending() { return q.length + (busy ? 1 : 0); }
  return { sync: sync, retryFailed: retryFailed, src: src, pending: pending, onDone: function (f) { onDone = f; }, hash: hash };
})();
