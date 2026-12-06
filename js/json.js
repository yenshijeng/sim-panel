/* AI 寫的 JSON 修復
 * 處理：括號多一個或少一個、收錯種類、被截斷、物件提早收尾（後面接著寫 key）、
 *       重複的 key（改名後合併）、全形引號、結尾多逗號、根物件後面的多餘字元 */
window.SIM = window.SIM || {};
(function () {
  /* 切成記號：{ } [ ] : , 字串 其他字面值 */
  function tokens(s) {
    var out = [], i = 0, n = s.length;
    while (i < n) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if ('{}[]:,'.indexOf(c) >= 0) { out.push({ t: c }); i++; continue; }
      if (c === '"') {
        var j = i + 1, esc = false;
        while (j < n) { var d = s[j]; if (esc) esc = false; else if (d === '\\') esc = true; else if (d === '"') break; j++; }
        out.push({ t: 's', v: s.slice(i, Math.min(j + 1, n)) + (j >= n ? '"' : '') });
        i = j + 1; continue;
      }
      var k = i; while (k < n && !/[\s{}\[\]:,"]/.test(s[k])) k++;
      out.push({ t: 'l', v: s.slice(i, k) }); i = k;
    }
    return out;
  }
  function keyText(raw) { try { return JSON.parse(raw); } catch (e) { return raw.slice(1, -1); } }

  SIM.repairJson = function (src) {
    var s = String(src || ''), start = s.indexOf('{');
    if (start < 0) return s;
    var tk = tokens(s.slice(start)), out = [], stack = [], lastClosed = null;
    function top() { return stack[stack.length - 1]; }
    function dropTrailingComma() { if (out.length && out[out.length - 1] === ',') out.pop(); }
    function close(fr) { dropTrailingComma(); out.push(fr.t === '{' ? '}' : ']'); if (fr.t === '{') lastClosed = fr; }
    for (var i = 0; i < tk.length; i++) {
      var x = tk[i], fr = top();
      if (x.t === '{' || x.t === '[') { stack.push({ t: x.t, keys: {} }); out.push(x.t); continue; }
      if (x.t === '}' || x.t === ']') {
        var want = x.t === '}' ? '{' : '[';
        if (!stack.length) continue;
        var k = -1; for (var q = stack.length - 1; q >= 0; q--) if (stack[q].t === want) { k = q; break; }
        if (k < 0) continue;                                   /* 沒有對應的開頭：丟掉 */
        while (stack.length - 1 > k) close(stack.pop());       /* 中間沒收的先補上 */
        close(stack.pop());
        if (!stack.length) break;                              /* 根物件結束 */
        continue;
      }
      if (x.t === 's' && tk[i + 1] && tk[i + 1].t === ':') {
        /* 這是 key */
        if (fr && fr.t === '[') {
          /* 陣列裡出現 key：前面的物件收太早了，把它重新打開 */
          dropTrailingComma();
          if (out[out.length - 1] === '}' && lastClosed) { out.pop(); stack.push(lastClosed); out.push(','); }
          else { out.push(','); out.push('{'); stack.push({ t: '{', keys: {} }); }
          fr = top();
        }
        if (fr) {
          var name = keyText(x.v), nm = name, c = 1;
          while (fr.keys[nm]) nm = name + '__dup' + (c++);
          fr.keys[nm] = 1;
          out.push(JSON.stringify(nm));
        } else out.push(x.v);
        continue;
      }
      if (x.t === ',') { if (out.length && out[out.length - 1] !== ',' && out[out.length - 1] !== '{' && out[out.length - 1] !== '[') out.push(','); continue; }
      out.push(x.t === ':' ? ':' : x.v);
    }
    while (stack.length) close(stack.pop());
    return out.join('');
  };

  /* 重複 key 合併：物件合併、以 name 對齊的陣列逐項合併、其他以後寫的為準 */
  function mergeDup(o) {
    if (Array.isArray(o)) { o.forEach(mergeDup); return o; }
    if (!o || typeof o !== 'object') return o;
    Object.keys(o).forEach(function (k) {
      var m = /^(.*)__dup\d+$/.exec(k); if (!m) return;
      var base = m[1], a = o[base], b = o[k];
      if (Array.isArray(a) && Array.isArray(b)) {
        b.forEach(function (it) {
          var hit = it && it.name ? a.filter(function (x) { return x && x.name === it.name; })[0] : null;
          if (hit) Object.assign(hit, it); else a.push(it);
        });
      } else if (a && b && typeof a === 'object' && typeof b === 'object') Object.assign(a, b);
      else o[base] = b;
      delete o[k];
    });
    Object.keys(o).forEach(function (k) { mergeDup(o[k]); });
    return o;
  }

  SIM.parseBlock = function (text) {
    var txt = String(text || '').replace(/^\s*```\w*\s*/, '').replace(/```\s*$/, ''), j = null;
    var tries = [
      function () { return JSON.parse(txt); },
      function () { return mergeDup(JSON.parse(SIM.repairJson(txt))); },
      function () { return mergeDup(JSON.parse(SIM.repairJson(txt.replace(/[“”]/g, '"')))); }
    ];
    for (var i = 0; i < tries.length && !j; i++) { try { j = tries[i](); } catch (e) { j = null; } }
    if (j && !Array.isArray(j.events) && j.type) j = { events: [j] };
    return j && Array.isArray(j.events) ? j : null;
  };
})();
