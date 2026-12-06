/* js/imggen.js — 生圖供應者清單：依序嘗試，各自冷卻
 * SIM.gen.blob(pollinationsUrl) → Promise<Blob>（blob.provider = 'hf' | 'worker' | 'poll'）
 * 失敗 reject {kind:'limit', wait:毫秒}（晚點再排）或 {kind:'fail'}
 */
window.SIM = window.SIM || {};
SIM.gen = (function () {
  var WORKER = 'https://throbbing-brook-b9fe.chicofy.workers.dev';   /* 作者自架的 Cloudflare Worker */
  var cool = {};              /* 供應者名稱 → 可再嘗試的時間戳 */

  function parse(u) {
    var m = String(u).match(/\/prompt\/([^?]+)\?(.*)$/), q = new URLSearchParams(m ? m[2] : '');
    return { prompt: decodeURIComponent(m ? m[1] : ''), w: +q.get('width') || 512, h: +q.get('height') || 768, seed: +q.get('seed') || 0 };
  }
  function limit(ms) { return { kind: 'limit', wait: ms }; }
  function timeout(p, ms) { return Promise.race([p, new Promise(function (_, r) { setTimeout(function () { r({ kind: 'fail' }); }, ms); })]); }

  /* ① Hugging Face Space：Tongyi-MAI/Z-Image-Turbo（匿名，用玩家自己的 ZeroGPU 額度，每天約 3 張） */
  var ZI = 'https://tongyi-mai-z-image-turbo.hf.space';
  var ZI_SIZES = [[1024, 1024], [896, 1152], [864, 1152], [832, 1248], [720, 1280], [1152, 896], [1152, 864], [1248, 832], [1280, 720]];
  function ziSize(w, h) {
    var r = w / h, best = ZI_SIZES[0];
    ZI_SIZES.forEach(function (s) { if (Math.abs(s[0] / s[1] - r) < Math.abs(best[0] / best[1] - r)) best = s; });
    var g = best[0] / best[1], lab = { '1': '1:1', '0.78': '7:9', '0.75': '3:4', '0.67': '2:3', '0.56': '9:16', '1.29': '9:7', '1.33': '4:3', '1.5': '3:2', '1.78': '16:9' }[String(Math.round(g * 100) / 100)];
    return best[0] + 'x' + best[1] + ' ( ' + lab + ' )';
  }
  function hfZImage(j) {
    var body = { data: [j.prompt, ziSize(j.w, j.h), j.seed, 8, 3, false, []] };
    return fetch(ZI + '/gradio_api/call/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw limit(30 * 60000); return r.json(); })
      .then(function (x) { return fetch(ZI + '/gradio_api/call/generate/' + x.event_id); })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        /* 成功：event: complete，data 裡有圖片網址；失敗多半是 ZeroGPU 額度用完（data: null） */
        var m = /event: complete[\s\S]*?"url": "([^"]+)"/.exec(t);
        if (!m) throw limit(60 * 60000);              /* 一小時後再試這家 */
        return fetch(m[1]);                            /* 暫存網址會被清掉，一定要馬上下載 */
      })
      .then(function (r) { if (!r.ok) throw { kind: 'fail' }; return r.blob(); });
  }

  /* ② 作者自架的 Cloudflare Worker（Workers AI，全體玩家共用每天 10,000 neurons） */
  function worker(j) {
    var u = WORKER + '/img?p=' + encodeURIComponent(j.prompt) + '&w=' + j.w + '&h=' + j.h + '&s=' + j.seed;
    return fetch(u).then(function (r) {
      if (r.ok) return r.blob();
      return r.text().then(function (t) {
        if (/slow down/.test(t)) throw limit(61000);     /* 每 IP 限流：一分鐘後再試 */
        if (r.status === 429 && /neuron|quota|limit|exceed/i.test(t)) {   /* 今日額度用完 → 等到 UTC 午夜 */
          var d = new Date(), mid = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
          throw limit(mid - Date.now() + 60000);
        }
        throw limit(10 * 60000);                          /* 內容被擋、模型忙線等：十分鐘後再試這家 */
      });
    });
  }

  /* ③ Pollinations 舊端點（匿名：每 IP 45 秒 1 張、約 768×768 像素上限、右下角有浮水印） */
  function pollinations(j) {
    var u = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(j.prompt) +
      '?width=' + j.w + '&height=' + j.h + '&seed=' + j.seed + '&nologo=true&model=flux';
    return fetch(u).then(function (r) {
      if (r.ok) return r.blob();
      /* 402 FREE_LIMIT / 429 / 503 SERVICE_UNAVAILABLE 都是「晚點再來」；失敗的嘗試也會重算 45 秒 */
      return r.text().then(function (t) {
        var s = /Retry after (\d+)s/.exec(t);
        throw limit(Math.max(46, s ? +s[1] + 1 : 46) * 1000);
      });
    });
  }

  var LIST = [
    { name: 'hf', run: hfZImage, ms: 90000 },
    { name: 'worker', run: worker, ms: 60000, on: function () { return !!WORKER; } },
    { name: 'poll', run: pollinations, ms: 120000 }
  ];

  function blob(u) {
    var j = parse(u), now = Date.now();
    var ready = LIST.filter(function (p) { return (!p.on || p.on()) && !(cool[p.name] > now); });
    if (!ready.length) {
      var soon = Math.min.apply(null, LIST.filter(function (p) { return !p.on || p.on(); }).map(function (p) { return cool[p.name] || now; }));
      return Promise.reject(limit(Math.max(5000, soon - now)));
    }
    var i = 0;
    function next() {
      var p = ready[i++];
      if (!p) return Promise.reject(limit(46000));
      return timeout(p.run(j), p.ms).then(function (b) {
        if (!b || !/^image\//.test(b.type)) throw { kind: 'fail' };
        if (p.name === 'poll') cool.poll = Date.now() + 46000; /* 成功也要等 45 秒才能下一張 */
        b.provider = p.name;
        return b;
      }).catch(function (e) {
        cool[p.name] = Date.now() + (e && e.kind === 'limit' ? e.wait : 5 * 60000);
        return next();
      });
    }
    return next();
  }
  return { blob: blob, cool: cool, setWorker: function (u) { WORKER = u; } };
})();
