/* 自動配圖：排隊＋供應者鏈（js/imggen.js：HF Z-Image → Cloudflare Worker → Pollinations），失敗退回剪影／名字首字
 * 畫風取自世界包的 art 欄位（AI 開局時用英文寫）
 * 網址仍用 Pollinations 格式當「工作描述」，舊存檔不用重畫 */
window.SIM = window.SIM || {};
SIM.ART = {
  base: 'high detail, safe for work, fully clothed, no text, no watermark',
  portrait: 'single person, upper body portrait, facing viewer, simple blurred background',
  item: 'single object, game item icon, centered, dark plain background'
};
/* 裸露與性行為字眼：兩張卡都拿掉（作者 12-14 定案：成人版的圖可以性感，但不露點、不畫性行為）。
   全年齡卡補「穿著整齊」；成人版補「有穿衣服」，泳裝、內衣、貼身衣物這類性感字眼保留 */
SIM.ART.nude = /\b(completely |fully |half[- ]?|semi[- ]?|partially )?(nude|nudity|naked|unclothed|undressed|topless|bottomless|shirtless|nsfw)\b|\b(bare|exposed|visible|uncovered) (breasts?|chest|nipples?|body|skin|torso|buttocks|butt|genitals?)\b|\b(breasts?|nipples?|genitals?|buttocks) (exposed|visible|bare|uncovered)\b|\b(nipples?|areolae?|genitals?|pubic( hair)?|vulva|penis|vagina)\b|\b(see[- ]?through|transparent|sheer)\b(?= (silk|gauze|fabric|cloth|clothes|clothing|dress|robes?|gown|veil|garment|top|blouse|shirt|skirt))|\b(wearing nothing|without (any )?cloth(es|ing)|no cloth(es|ing)|clothes (off|removed)|robe (slipping|falling) off\w*( (her|his|the) shoulders?)?)\b|裸體主義|天體|全裸|半裸|赤裸|赤身裸體|赤身|裸體|裸露|裸身|裸|露點|露胸|露乳|乳頭|乳暈|下體|私處|一絲不掛|脫光|不穿衣服?|沒穿衣服|透明|透視|半透|\b(nudes|nudist|nudists|nudism|naturist|naturists|naturism)\b|\b(sex|sexual|sexually|intercourse|erotic|erotica|explicit|porn\w*|hentai|lewd|uncensored|r-?18|orgasm\w*|masturbat\w*|aroused|cum|semen|ejaculat\w*)\b|做愛|性交|色情|情色/gi;
SIM.ART.clean = function (t, item) {
  t = String(t || ''); SIM.ART.nude.lastIndex = 0;
  if (!SIM.ART.nude.test(t)) return t;
  SIM.ART.nude.lastIndex = 0;
  t = t.replace(SIM.ART.nude, '').replace(/\s*,(\s*,)+/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,，、]+|[\s,，、]+$/g, '');
  return item ? t : (t ? t + ', ' : '') + 'fully clothed, modest clothing covering the body';
};
/* 成人版：一樣刪裸露與性行為字眼；偏年輕的字眼也刪掉並補「成年人」，避免畫成看起來未成年的人物 */
SIM.ART.young = /\b(loli\w*|shota\w*|child|children|childlike|childish|kids?|toddler|infant|baby[- ]?faced|teen|teens|teenage|teenager|teenaged|adolescent|underage|minor|preteen|pubescent|schoolgirl|schoolboy|school uniform|little (girl|boy)|young (girl|boy)|girl|girls|boy|boys|(\d|1[0-7])[- ]?(years?|yrs?)[- ]old)\b|蘿莉|正太|幼女|幼童|女童|男童|兒童|小孩|少女|少年|未成年|小學生|國中生|中學生|高中生|女學生|男學生/gi;
SIM.ART.adultClean = function (t, item) {
  t = String(t || ''); SIM.ART.nude.lastIndex = 0;
  var bad = SIM.ART.nude.test(t); SIM.ART.nude.lastIndex = 0;
  if (bad) t = t.replace(SIM.ART.nude, '');
  SIM.ART.young.lastIndex = 0;
  var yg = !item && SIM.ART.young.test(t); SIM.ART.young.lastIndex = 0;
  if (yg) t = t.replace(SIM.ART.young, '');
  if (!bad && !yg) return t;
  t = t.replace(/\s*,(\s*,)+/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,，、]+|[\s,，、]+$/g, '');
  if (item) return t;
  return (yg ? 'adult, ' : '') + t + (bad ? (t ? ', ' : '') + 'clothed, no nudity' : '');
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
    /* 全年齡版：裸露字眼刪掉、補穿著整齊。成人版：裸露與性行為字眼、偏年輕字眼刪掉，性感字眼保留（12-14 起，之前成人版完全不過濾） */
    var cl = S.adult ? SIM.ART.adultClean : SIM.ART.clean;
    var p = S.player, style = cl(S.pack.art || '', 1);
    if (p.look_en) {
      var pr = [style, SIM.ART.base, SIM.ART.portrait, (p.gender === '女' ? 'woman' : p.gender === '男' ? 'man' : 'person') + ', ' + cl(p.look_en)].filter(Boolean).join(', ');
      need(p, 'img', url(pr, 512, 768, hash(p.name)), 'player', 384);
    }
    Object.keys(S.npcs).forEach(function (n) {
      var v = S.npcs[n]; if (!v.look) return;
      var pr = [style, SIM.ART.base, SIM.ART.portrait, cl(v.look)].filter(Boolean).join(', ');
      need(v, 'img', url(pr, 512, 768, hash(n)), 'npc:' + n, 384);
    });
    S.items.forEach(function (it) {
      if (!it.look) return;
      var pr = [style, SIM.ART.base, SIM.ART.item, cl(it.look, 1)].filter(Boolean).join(', ');
      need(it, 'img', url(pr, 384, 384, hash(it.name)), 'item:' + it.name, 192);
    });
    pump();
  }
  /* obj[key] = { url, st: pend|ok|fail, tries, at } ；網址變了（例如突破換造型）就重畫 */
  /* 舊版的錯：圖片缺資料（匯入存檔碼後 NPC 圖被拿掉）或上次沒畫完（重新整理前還在排隊）時，
     先把狀態改成 pend，下一行又因為「已經是 pend」直接 return，結果永遠不會排進隊伍、也不會重畫 */
  function need(obj, key, u, tag, w) {
    var c = obj[key];
    if (c && c.url === u) {
      if (c.st === 'ok' && c.v === VER && (c.data || c.src)) return;
      if (c.st === 'fail' && c.tries >= MAXTRY) return;
      if (c.st !== 'pend') { c.st = 'pend'; c.tries = 0; c.lim = 0; c.at = 0; }
    } else obj[key] = c = { url: u, st: 'pend', tries: 0, at: 0, prev: c && c.st === 'ok' && c.v === VER ? (c.data || c.src || '') : (c && c.prev && c.prev.indexOf('data:') === 0 ? c.prev : '') };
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
