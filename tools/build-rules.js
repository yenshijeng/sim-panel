/* 產生兩張卡的版面規則：loader/rules_all.json（全年齡）、loader/rules_adult.json（R18）
 * 用法：node tools/build-rules.js */
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..');
/* 版面規則只放一小段：設定 MODE 後載入 GitHub Pages 上的 loader/loader.js（每 10 分鐘換一次快取參數）。
   之後改載入器只要 push，不必重送版面規則。 */
var LOADER = 'https://yenshijeng.github.io/sim-panel/loader/loader.js';
function rules(mode) {
  var js = "this.onerror=null;window.SIM_MODE='" + mode + "';if(!window.SIMP&&!document.getElementById('sim-ld')){var s=document.createElement('script');s.id='sim-ld';s.src='" + LOADER + "?v='+Math.floor(Date.now()/600000);s.onload=function(){s.remove()};s.onerror=function(){s.remove()};document.head.appendChild(s)}";
  return [
    {
      id: 'sim-panel', name: '自訂世界面板載入器（' + (mode === 'adult' ? 'R18' : '全年齡') + '）', find: '[[SIM_PANEL]]',
      replace: '<span hidden></span><img src="data:," alt="" style="display:none" onerror="' + js + '">',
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
