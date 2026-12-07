/* 開局表單的選項與送出文字 */
window.SIM = window.SIM || {};
SIM.FORM = {
  types: ['影視同人', '動漫同人', '小說同人', '遊戲同人', '歷史', '現代都市', '末日廢土', '奇幻冒險', '科幻太空', '修仙武俠', '懸疑恐怖', '校園', '原創世界'],
  scenes: ['工作場所', '家中', '學校', '街頭', '戰場', '旅途中', '危機現場', '宴會', '牢房', '醒來時一無所知'],
  tones: ['權力鬥爭', '冒險探索', '生存求生', '日常戀愛', '懸疑推理', '輕鬆搞笑', '黑暗殘酷', '熱血成長', '經營發展'],
  traits: ['角色有獨立生活', '多角色並行', '關係網絡複雜', '深度劇情', '隨機事件豐富', '世界會自己變化', '死亡是真的', '後宮向', '慢節奏'],
  ids: ['普通人', '特殊能力者', '穿越者', '重生者', '原作角色', '反派', '大人物的部下', '一無所有的流浪者'],
  genders: ['男', '女', '其他'],
  /* 成人版專屬 */
  adultTones: ['情慾糾葛', '權力與慾望', '後宮經營'],
  adultTraits: ['親密描寫細膩', '暴力血腥寫實', '多角關係'],
  prefers: ['女性', '男性', '皆可']
};
/* 依卡別取選項清單 */
SIM.formLists = function (adult) {
  var F = SIM.FORM;
  return { tones: adult ? F.tones.concat(F.adultTones) : F.tones, traits: adult ? F.traits.concat(F.adultTraits) : F.traits };
};

/* 【建立世界】訊息：只要 world 事件，不寫正文 */
SIM.worldMsg = function (f, adult) {
  var L = [
    '【建立世界】',
    '世界類型：' + f.type,
    '世界核心設定：' + (f.core || '（由你決定）'),
    '我的角色：' + f.name + '／' + f.gender + (f.age ? '／' + f.age + '歲' : ''),
    '初始身份：' + (f.who || '（由你決定）'),
    '角色生成方式：' + (f.gen === 'detail' ? '我要詳細定製角色' : '由你生成'),
  ];
  if (f.gen === 'detail') {
    if (f.look) L.push('外表：' + f.look);
    if (f.ability) L.push('能力與個性：' + f.ability);
  }
  L.push('開局場景：' + f.scene, '故事基調：' + f.tone, '世界特性：' + (f.traits.length ? f.traits.join('、') : '（無）'));
  if (adult) { L.push('成人向：開'); if (f.prefer) L.push('對象偏好：' + f.prefer + '（主要感情與親密對象以此為主）'); }
  L.push('（這一回合只輸出一個 sim 區塊，裡面只有一個 world 事件；不要寫正文、時空列與行動按鈕。）');
  return L.join('\n');
};

/* 確認後的【開局】訊息 */
SIM.openMsg = function (S) {
  var t = '【開局】世界設定已確認，請從這裡寫開場' + (S.hook ? '：' + S.hook : '。');
  t += '\n（我的資料、物品、在場人物已在面板上，不要重複給予；';
  if (!S.player.look_en) t += '本回合 sim 區塊要包含 me 事件，用英文寫我的外貌與穿著；';
  t += '行動按鈕依序是積極、佛系、消極、轉移或推託四種傾向。）';
  return t;
};
