/* node test/engine.test.js */
global.window = global;
require('../js/json.js'); require('../js/pack.js'); require('../js/engine.js');
var E = SIM.engine, PK = SIM.pack, assert = require('assert'), n = 0;
function t(name, f) { f(); n++; console.log('✓', name); }

var form = { type: '影視同人', core: '銀河英雄傳說', name: '齊格飛', gender: '男', age: '28', who: '特殊能力者', gen: 'ai', scene: '工作場所', tone: '權力鬥爭', traits: [], adult: true };
var WORLD = { type: 'world', pack: {
  name: '銀英傳', calendar: { era: '宇宙曆', start: 796 },
  res: [{ key: 'mark', name: '帝國馬克', init: 800, cap: 2000 }, { key: 'BAD KEY!', name: '補給', init: 5 }],
  stats: [{ key: 'rank', name: '軍階', kind: 'ladder', steps: ['少尉', '中尉', '上尉', '少校'], init: '上尉' }, { key: 'clear', name: '權限', kind: 'num', min: 1, max: 5, init: 3, cap: 1 }],
  hurt: ['無', '輕傷', '重傷', '瀕死'], itemCats: ['文件', '裝備'], skillName: '特殊技能',
  factions: [{ key: 'noble', name: '門閥貴族' }],
  npcStats: [{ key: 'trust', name: '信任', min: 0, max: 100 }],
  adultStats: [{ key: 'lust', name: '性欲值' }],
  rels: ['同事', '政敵'] },
  me: { age: 28, who: '上尉分析官', res: { mark: 500 }, stats: { rank: '上尉', clear: 3 }, items: [{ name: '數據板', cat: '裝備' }], place: '奧丁', time: { y: 796, m: 4, d: 12, hh: 9, mm: 47 }, skills: [{ name: '情報解析' }] },
  npcs: [{ name: '艾莉卡', who: '少校', rel: '同事', st: { favor: 15, lust: 32 } }, { name: '奧托', rel: '政敵', st: { favor: -20 } }],
  hook: '報告兩點前要交' };

function fresh(mode, adult) {
  var f = JSON.parse(JSON.stringify(form)); f.adult = adult;
  var s = E.create(f, 'c1', mode); E.applyWorld(s, JSON.parse(JSON.stringify(WORLD))); E.commitDraft(s); return s;
}

t('世界包驗證：壞 key 改名、補雜物、補好感、補陌生', function () {
  var r = PK.normalize(WORLD.pack, false).pack;
  assert.strictEqual(r.res[1].key, 'badkey');
  assert.ok(r.itemCats.indexOf('雜物') >= 0);
  assert.strictEqual(r.npcStats[0].key, 'favor');
  assert.strictEqual(r.rels[0], '陌生');
  assert.strictEqual(r.adultStats.length, 0, '全年齡不保留成人數值');
  assert.strictEqual(r.stats[0].init, 2, 'ladder init 用名稱找索引');
});
t('世界包超量截斷並警告', function () {
  var big = { res: [1, 2, 3, 4, 5, 6].map(function (i) { return { key: 'r' + i, name: 'R' + i }; }) };
  var r = PK.normalize(big, false); assert.strictEqual(r.pack.res.length, 4); assert.ok(r.warns.length);
});
t('世界包不是物件 → 預設通用包', function () {
  var r = PK.normalize('亂寫', false); assert.strictEqual(r.pack.res[0].name, '金錢'); assert.ok(r.warns.length);
});
t('全年齡卡：即使表單勾成人，也不啟用', function () {
  var s = fresh('all', true); assert.strictEqual(s.adult, false); assert.strictEqual(s.pack.adultStats.length, 0);
  assert.strictEqual(s.npcs['艾莉卡'].st.lust, undefined);
});
t('R18 卡一律成人向（不需勾選）：成人數值寫入 NPC', function () {
  var s = fresh('adult', false); assert.strictEqual(s.adult, true); assert.strictEqual(s.npcs['艾莉卡'].st.lust, 32);
});
t('commitDraft：初始值、時間、在場、物品', function () {
  var s = fresh('all', false);
  assert.strictEqual(s.res.mark, 500); assert.strictEqual(E.statLabel(s, s.pack.stats[0]), '上尉');
  assert.strictEqual(E.timeLabel(s), '宇宙曆796年4月12日 09:47');
  assert.deepStrictEqual(s.scene, ['艾莉卡', '奧托']); assert.strictEqual(s.items[0].name, '數據板');
  assert.strictEqual(s.phase, 'play'); assert.strictEqual(s.player.skills[0].name, '情報解析');
});
t('資源截斷與不得為負', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'res', key: 'mark', n: 99999 }]); assert.strictEqual(s.res.mark, 2500);
  E.apply(s, [{ type: 'res', key: 'mark', n: -2000 }, { type: 'res', key: 'mark', n: -2000 }]); assert.strictEqual(s.res.mark, 0);
});
t('別名：favor、stones', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'favor', name: '艾莉卡', n: 50 }, { type: 'stones', n: 10 }]);
  assert.strictEqual(s.npcs['艾莉卡'].st.favor, 25); assert.strictEqual(s.res.mark, 510);
});
t('屬性：ladder 一次最多一階、to 指定；num 截斷', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'stat', key: 'rank', n: 5 }]); assert.strictEqual(E.statLabel(s, s.pack.stats[0]), '少校');
  E.apply(s, [{ type: 'stat', key: 'rank', to: '少尉' }]); assert.strictEqual(E.statLabel(s, s.pack.stats[0]), '少尉');
  E.apply(s, [{ type: 'stat', key: 'clear', n: 9 }]); assert.strictEqual(s.stats.clear, 4);
});
t('時間推進：跨日、跨月、跨年加歲', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'time', add: '20小時' }]); assert.strictEqual(E.timeLabel(s), '宇宙曆796年4月13日 05:47');
  s.time = { y: 796, m: 12, d: 30, hh: 23, mm: 0 }; E.apply(s, [{ type: 'time', add: '2日' }]);
  assert.strictEqual(s.time.y, 797); assert.strictEqual(s.player.age, 29);
});
t('死亡：瀕死再受重創', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'hurt', lv: '瀕死' }]); assert.ok(!s.dead);
  E.apply(s, [{ type: 'hurt', lv: '重傷' }]); assert.ok(s.dead);
  var r = E.apply(s, [{ type: 'res', key: 'mark', n: 5 }]); assert.strictEqual(s.res.mark, 500, '死後不再套用');
});
t('在場最多 4 位，送 AI 只附在場', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'scene', names: ['甲', '乙', '丙', '丁', '戊'] }]);
  assert.strictEqual(s.scene.length, 4); var c = E.compact(s); assert.strictEqual(c['在場'].length, 4);
  assert.ok(c['人物動向'].some(function (x) { return x.indexOf('艾莉卡') === 0; }));
});
t('技能進待收下、收下後入帳', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'skill', name: '政治平衡術', desc: '' }]); assert.strictEqual(s.pending.length, 1);
  E.resolvePending(s, 0, true); assert.strictEqual(s.player.skills.length, 2);
});
t('事件 key 用原始寫法或中文名稱也能對上', function () {
  var s0 = fresh('all', false); E.apply(s0, [{ type: 'res', key: 'BAD KEY!', n: 3 }, { type: 'stat', key: '權限', n: 1 }, { type: 'nstat', name: '奧托', key: '信任', n: 5 }]);
  assert.strictEqual(s0.res.badkey, 8); assert.strictEqual(s0.stats.clear, 4); assert.strictEqual(s0.npcs['奧托'].st.trust, 5);
});
t('聲望用名稱也能對上', function () {
  var s = fresh('all', false);
  E.apply(s, [{ type: 'rep', key: '門閥貴族', n: 30 }]); assert.strictEqual(s.rep.noble, 10);
});
t('建立世界階段不套用一般事件', function () {
  var s = E.create(form, 'c', 'all'); var r = E.apply(s, [{ type: 'res', key: 'money', n: 10 }]);
  assert.strictEqual(s.res.money, 100); assert.strictEqual(r.msg, '');
});
t('stripAdult 拿掉成人數值', function () {
  var s = fresh('adult', true); PK.stripAdult(s); assert.strictEqual(s.adult, false); assert.strictEqual(s.npcs['艾莉卡'].st.lust, undefined);
});
t('brief 給原生狀態卡', function () {
  var b = E.brief(fresh('all', false)); assert.strictEqual(b.place, '奧丁'); assert.ok(b.res[0].indexOf('帝國馬克') === 0);
});
var W = JSON.stringify({ protocol: 'sim/v1', events: [WORLD] });
t('JSON 修復：Sonnet 實際犯的錯（結尾多一個 }）', function () {
  var bad = W.replace(/\}\]\}$/, '}}]}');
  assert.throws(function () { JSON.parse(bad); });
  var j = SIM.parseBlock(bad); assert.ok(j); assert.strictEqual(j.events[0].type, 'world'); assert.strictEqual(j.events[0].hook, '報告兩點前要交');
});
t('JSON 修復：少一個收尾、被截斷、全形引號、多逗號', function () {
  assert.ok(SIM.parseBlock(W.slice(0, -2)));                       /* 少 ]} */
  var cut = SIM.parseBlock(W.slice(0, W.indexOf('"hook"') - 1));  /* 截在 hook 前 */
  assert.ok(cut && cut.events[0].npcs.length === 2);
  assert.ok(SIM.parseBlock('{"protocol":"sim/v1","events":[{"type":"go","place":"港口",},]}'));
  assert.ok(SIM.parseBlock('```sim\n{"events":[{"type":"go","place":"港口"}]}\n```'));
  assert.ok(SIM.parseBlock('{"events":[{"type":"go","place":"字串裡的 } 和 ] 不影響"}]}').events[0].place.indexOf('}') > 0);
});
t('狀態等級沒有健康級時自動補「無」', function () {
  var r = PK.normalize({ hurt: ['輕傷', '中傷', '重傷', '垂危'] }, false).pack; assert.deepStrictEqual(r.hurt, ['無', '輕傷', '中傷', '重傷', '垂危']);
  var r2 = PK.normalize({ hurt: ['正常', '受傷', '重傷', '垂危'] }, false).pack; assert.strictEqual(r2.hurt[0], '正常');
});
t('開局在場：位置不同的人不算在場', function () {
  var w = JSON.parse(JSON.stringify(WORLD)); w.npcs.push({ name: '萊因哈特', where: '軍務省' }, { name: '基爾', where: '奧丁・第七分析室' });
  var s = E.create(form, 'c', 'all'); E.applyWorld(s, w); E.commitDraft(s);
  assert.ok(s.scene.indexOf('萊因哈特') < 0); assert.ok(s.scene.indexOf('基爾') >= 0); assert.ok(s.npcs['萊因哈特']);
});
t('六個模型的真實世界包（2026-12-06）都能讀出完整資料', function () {
  var fs = require('fs'), path = require('path'), dir = path.join(__dirname, 'samples');
  fs.readdirSync(dir).filter(function (f) { return /\.txt$/.test(f); }).forEach(function (f) {
    var j = SIM.parseBlock(fs.readFileSync(path.join(dir, f), 'utf8')); assert.ok(j, f + ' 解析失敗');
    var w = j.events.filter(function (e) { return e.type === 'world'; })[0]; assert.ok(w, f + ' 沒有 world');
    var s = E.create(form, 'c', 'all'); E.applyWorld(s, w); E.commitDraft(s);
    assert.ok(s.place, f + ' 沒有地點'); assert.ok(s.player.skills.length, f + ' 沒有能力');
    assert.ok(Object.keys(s.npcs).length >= 2, f + ' 人物太少'); assert.ok(s.scene.length >= 1, f + ' 沒有在場人物');
    assert.ok(s.hook, f + ' 沒有開局事件'); assert.ok(s.pack.rels.every(function (r) { return r.indexOf('[object') < 0; }), f + ' 關係壞掉');
    assert.ok(/^(無|無恙|正常)/.test(s.hurt), f + ' 開局狀態不是健康：' + s.hurt);
  });
});
t('物件提早收尾＋重複 key（DS 4.1F）：合併而不是覆蓋', function () {
  var bad = '{"events":[{"type":"world","me":{"age":21,"who":"甲"},"npcs":[{"name":"A","who":"科長"}],"hook":"h"},"me":{"look":"x"},"npcs":[{"name":"A","rel":"同僚"}]}}';
  var w = SIM.parseBlock(bad).events[0];
  assert.strictEqual(w.me.who, '甲'); assert.strictEqual(w.me.look, 'x'); assert.strictEqual(w.npcs[0].who, '科長'); assert.strictEqual(w.npcs[0].rel, '同僚');
});
t('資源單次上限不超過初始值（或100）的 5 倍', function () {
  var r = PK.normalize({ res: [{ key: 'm', name: '錢', init: 800, cap: 50000 }] }, false).pack; assert.strictEqual(r.res[0].cap, 4000);
});
t('關係名稱不在清單就補進去（上限 10）', function () {
  var s = fresh('all', false); E.apply(s, [{ type: 'npc', name: '芮娜', rel: '上司' }]);
  assert.strictEqual(s.npcs['芮娜'].rel, '上司'); assert.ok(s.pack.rels.indexOf('上司') >= 0);
  E.apply(s, [{ type: 'rel', name: '奧托', rel: '宿敵' }]); assert.strictEqual(s.npcs['奧托'].rel, '宿敵');
});
t('沒有 scene 事件時：位置寫到別處就離場、新人物在同地點就進場', function () {
  var s = fresh('all', false); s.place = '未標記浮島——傾倒石柱群'; s.scene = ['艾莉卡', '奧托'];
  E.apply(s, [{ type: 'npc', name: '奧托', where: '未標記浮島的迫降坡地', next: '拆桅杆' }, { type: 'npc', name: '提燈人', where: '石柱群旁的石階' }]);
  assert.deepStrictEqual(s.scene, ['艾莉卡', '提燈人']);
  E.apply(s, [{ type: 'npc', name: '提燈人', where: '坡地' }, { type: 'scene', names: ['艾莉卡', '提燈人'] }]);
  assert.deepStrictEqual(s.scene, ['艾莉卡', '提燈人'], '有 scene 事件就以它為準');
});
t('人物計畫寫了時刻，時間過了要在人物動向標出來', function () {
  var s = fresh('all', false); s.scene = [];
  E.apply(s, [{ type: 'npc', name: '奧托', where: '軍務省', next: '10:10 交報告' }]);
  assert.ok(!/時間已過/.test(JSON.stringify(E.compact(s))));
  E.apply(s, [{ type: 'time', add: '30分' }]);
  assert.ok(/奧托＠軍務省；10:10 交報告（時間已過/.test(JSON.stringify(E.compact(s))));
});
console.log('\n全部通過：' + n + ' 項');
