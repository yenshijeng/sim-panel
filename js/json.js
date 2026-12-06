/* AI 寫的 JSON 修復：括號多一個、少一個、被截斷、全形引號、結尾多逗號 */
window.SIM = window.SIM || {};
SIM.repairJson = function (src) {
  var s = String(src || ''), out = '', stack = [], inStr = false, esc = false;
  var start = s.indexOf('{'); if (start < 0) return s;
  s = s.slice(start);
  for (var i = 0; i < s.length; i++) {
    var c = s[i];
    if (inStr) {
      out += c;
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '{' || c === '[') { stack.push(c); out += c; continue; }
    if (c === '}' || c === ']') {
      var want = c === '}' ? '{' : '[';
      if (!stack.length) continue;                       /* 多出來的收尾：丟掉 */
      if (stack[stack.length - 1] !== want) {
        /* 收錯種類：先補上該收的，再看這個能不能對上 */
        var k = stack.lastIndexOf(want);
        if (k < 0) continue;
        while (stack.length - 1 > k) out += stack.pop() === '{' ? '}' : ']';
      }
      stack.pop(); out += c;
      if (!stack.length) break;                          /* 根物件結束，後面的都不要 */
      continue;
    }
    out += c;
  }
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, '');
  while (stack.length) out += stack.pop() === '{' ? '}' : ']';
  return out.replace(/,\s*([}\]])/g, '$1');
};
SIM.parseBlock = function (text) {
  var txt = String(text || '').replace(/^\s*```\w*\s*/, '').replace(/```\s*$/, ''), j = null;
  var tries = [
    function () { return JSON.parse(txt); },
    function () { var m = txt.match(/\{[\s\S]*\}/); return JSON.parse(m[0]); },
    function () { return JSON.parse(SIM.repairJson(txt)); },
    function () { return JSON.parse(SIM.repairJson(txt.replace(/[“”]/g, '"'))); }
  ];
  for (var i = 0; i < tries.length && !j; i++) { try { j = tries[i](); } catch (e) { j = null; } }
  if (j && !Array.isArray(j.events) && j.type) j = { events: [j] };
  return j && Array.isArray(j.events) ? j : null;
};
