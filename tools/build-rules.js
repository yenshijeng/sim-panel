/* 產生兩張卡的版面規則：loader/rules_all.json（全年齡）、loader/rules_adult.json（R18）
 * 用法：node tools/build-rules.js */
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..');
var src = fs.readFileSync(path.join(root, 'loader/loader.js'), 'utf8');
if (src.indexOf("var MODE='all';") < 0) throw new Error('loader.js 找不到 MODE 宣告');

function rules(mode) {
  var code = src.replace("var MODE='all';", "var MODE='" + mode + "';");
  if (code.indexOf('</script') >= 0) throw new Error('載入器原始碼不能含有 </script');
  return [
    {
      id: 'sim-panel', name: '自訂世界面板載入器（' + (mode === 'adult' ? 'R18' : '全年齡') + '）', find: '[[SIM_PANEL]]',
      replace: '<span hidden></span><script type="text/plain" id="sim-src">' + code + '</script>' +
        '<img src="data:," alt="" style="display:none" onerror="this.onerror=null;eval(document.getElementById(\'sim-src\').textContent)">',
      enabled: true
    },
    { id: 'sim-state', name: '面板狀態摺疊', find: '/\\[\\[SIM\\]\\][\\s\\S]*?\\[\\[\\/SIM\\]\\]/g', replace: '🧭 已附面板狀態', enabled: true },
    { id: 'sim-tail', name: '隱藏面板提醒句', find: '/（以上是面板狀態[\\s\\S]*?）/g', replace: '', enabled: true },
    { id: 'sim-ev', name: '藏起 AI 的 sim 事件區塊', find: '/```sim\\s*([\\s\\S]*?)```/g', replace: '<div class="sim-ev" style="display:none">$1</div>', enabled: true }
  ];
}
['all', 'adult'].forEach(function (m) {
  var out = path.join(root, 'loader/rules_' + m + '.json');
  fs.writeFileSync(out, JSON.stringify(rules(m), null, 2));
  console.log('寫入', path.relative(root, out), fs.statSync(out).size, 'bytes');
});
