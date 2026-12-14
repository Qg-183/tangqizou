/* ============================================================
 * game.js —— 微信小游戏入口《烫起走》
 *
 * 玩法：横屏山城跑酷。火锅红汤在身后涨，撞一次就涨一截，被追上即死。
 *       死亡后只要有复活次数就直接复活（复活券可加一次），用完即结算。
 *       跑道上开宝箱——箱里是辣椒或道具，辣椒是钱，在山城集市买皮肤和开局道具。
 *
 * 分层：js/run_world.js  纯逻辑（可在 node 里跑测试）
 *       js/run_draw.js   纯绘制（含皮肤造型）
 *       js/run_ui.js     界面状态机（含商城）
 *       js/run_data.js   数据表（皮肤 / 商城 / 题库 / 难度曲线）
 * ============================================================ */

var D  = require('./js/run_data.js');
var W  = require('./js/run_world.js');
var R  = require('./js/run_draw.js');
var U  = require('./js/run_ui.js');
var CL = require('./js/run_cloud.js');
var V  = require('./js/run_voice.js');
/* 畅游重庆：独立写实街景跑酷模式。整段通过 gameMode 分发，
 * 不改动任何原有跑酷逻辑——原版本的文件、状态、存档全部照旧。 */
var CQ = require('./js/scenic/cq_main.js');
/* 山城寻宝：独立场景探索玩法。同样通过 gameMode 分发，不碰跑酷逻辑。 */
var TR = require('./js/treasure/t_main.js');

var P = D.PHYS;

/* 当前模式：'run'=原跑酷（默认）/ 'scenic'=畅游重庆 / 'treasure'=山城寻宝 */
var gameMode = 'run';

/* ---------------- 画布 ---------------- */
var canvas = wx.createCanvas();
var ctx = canvas.getContext('2d');

var info = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
var dpr = Math.min(2, info.pixelRatio || 1);

canvas.width  = Math.round(info.windowWidth  * dpr);
canvas.height = Math.round(info.windowHeight * dpr);

var CW = canvas.width, CH = canvas.height;
var scale = Math.min(CW / P.W, CH / P.H);
var offX = (CW - P.W * scale) / 2;
var offY = (CH - P.H * scale) / 2;

R.bindContext(ctx);

function beginFrame(){
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#17120E';
  ctx.fillRect(0, 0, CW, CH);
  ctx.setTransform(scale, 0, 0, scale, offX, offY);
}

function toLogic(clientX, clientY){
  var px = clientX * dpr, py = clientY * dpr;
  return { x: (px - offX) / scale, y: (py - offY) / scale };
}

/* ---------------- 存档（v2：皮肤 + 辣椒 + 道具） ---------------- */

function safeGet(key){
  try { return wx.getStorageSync(key); } catch (e) { return null; }
}
function safeSet(key, val){
  try { wx.setStorageSync(key, val); } catch (e) {}
}

function freshSave(oldBest){
  var s = {
    v: 2,
    best: isNaN(oldBest) ? 0 : oldBest,
    peppers: 0,
    skins: ['cq'],
    equipped: 'cq',
    items: {},
    nick: '',
    face: '',
    voiceOn: true,
    // 每日挑战：日期 + 当天最好成绩 + 是否已完成（跑过一局就算完成）
    daily: { date: '', best: 0, done: false },
    // 成就：{ 成就id: 解锁时间戳 }，有 key 就是已解锁
    ach: {},
    /* 商城每日账（复活卡）：日期 + 今日已买张数 + 折扣用没用掉。
     * 跨天不看定时器，是 read 的时候发现日子变了就清零，见 run_data 的 rollShopDay。 */
    shopDay: 0, reviveBought: 0, discountUsed: false,
    /* 已买的永久行头/特效（辣椒斗篷、尾迹、光环、灯河）：买了就一直在身上 */
    goods: {},
    /* 在首页/结算页买的复活次数先存在这里，下一局开局一次性并进去 */
    reviveBank: 0,
    // 成就判定要的累计统计。只进不退，清档才会归零。
    stats: {
      runs: 0, jumps: 0, slides: 0, zips: 0, chests: 0,
      portals: 0, gates: 0, shopSpent: 0,
      itemUse: {},   // { mask: 3, ... }
      styles: {},    // { steady: 1, ... }
      days: [],      // 完成每日挑战的日期，最多留 60 条
      streets: 0     // 单局走过最多的街数
    }
  };
  for (var i=0;i<D.SHOP_ITEMS.length;i++){
    // 永久商品不进消耗品库存：它们记在 goods 里，买一次就一直在
    if (!D.SHOP_ITEMS[i].good) s.items[D.SHOP_ITEMS[i].id] = { n: 0, on: true, lv: 1 };
  }
  return s;
}

function loadSave(){
  var raw = safeGet(D.STORE_KEY);
  if (raw){
    try {
      var s = JSON.parse(raw);
      if (s && s.v === 2){
        if (s.voiceOn !== false) s.voiceOn = true;   // 老存档没有这个字段，默认开着
        // 逐个补新字段：老存档进来不能因为缺字段就崩
        if (!s.daily) s.daily = { date: '', best: 0, done: false };
        if (!s.ach) s.ach = {};
        /* 商城每日账是后加的：老存档整块都缺，缺哪个补哪个。
         * shopDay 补 0 而不是今天——这样第一次打开商城一定会走一次重置逻辑。 */
        if (s.shopDay == null) s.shopDay = 0;
        if (s.reviveBought == null) s.reviveBought = 0;
        if (s.discountUsed == null) s.discountUsed = false;
        if (!s.goods) s.goods = {};
        if (s.reviveBank == null) s.reviveBank = 0;
        for (var id in s.items){ if (s.items[id].lv == null) s.items[id].lv = 1; }
        // stats 是后加的：老存档整块都缺，缺哪个补哪个，不要用一个空对象顶掉已有的
        if (!s.stats) s.stats = {};
        var st = s.stats;
        var num = ['runs','jumps','slides','zips','chests','portals','gates','shopSpent','streets'];
        for (var k=0;k<num.length;k++){ if (st[num[k]] == null) st[num[k]] = 0; }
        if (!st.itemUse) st.itemUse = {};
        if (!st.styles) st.styles = {};
        if (!st.days) st.days = [];
        return s;
      }
    } catch (e) {}
  }
  // 老版本只有最高分，搬过来别让玩家觉得被清档了
  var oldBest = parseInt(safeGet(D.ECON.OLD_BEST_KEY), 10);
  return freshSave(oldBest);
}

function saveSave(){
  safeSet(D.STORE_KEY, JSON.stringify(SAVE));
}

var SAVE = loadSave();

/* ---------------- 排行榜 ---------------- */

var RANK = { useOdc: false, odc: null, shared: null, list: [], sub: '' };

function initRank(){
  if (wx.getOpenDataContext){
    try {
      var odc = wx.getOpenDataContext();
      if (odc && odc.canvas){
        RANK.odc = odc;
        RANK.shared = odc.canvas;
        RANK.useOdc = true;
        try { odc.postMessage({ type: 'init' }); } catch (e) {}   // 预热 openid，方便高亮"我"
      }
    } catch (e) {}
  }
  if (!RANK.useOdc){
    RANK.list = [];
    RANK.sub = wx.__DEMO_RANK ? '演示数据 · 真机为微信好友榜' : '本地记录 · 好友榜需在微信中查看';
  }
}

/* 把最高分写进微信云存储——好友榜读的就是这份数据。
   只在破纪录时写一次，省调用；浏览器预览没有这个 API，自动跳过。 */
function pushScore(){
  if (!wx.setUserCloudStorage || SAVE.best <= 0) return;
  try {
    wx.setUserCloudStorage({
      KVDataList: [{ key: D.CLOUD_KEY, value: String(SAVE.best) }]
    });
  } catch (e) {}
}

/* 排行榜来源优先级：全服榜（云） → 微信好友榜（开放数据域） → 本地榜。
   云不可用时自动降级，玩家完全无感。 */
function refreshCloudRank(){
  if (!ui.cloud) return;
  CL.fetchTop(function(r){
    if (!ui.cloud) return;
    if (!r){
      ui.cloud.sub = '全服榜连不上 · 检查网络或云环境';
      return;
    }
    ui.cloud.list = r.list || [];
    ui.cloud.me = r.me || null;
    ui.cloud.total = r.total || 0;
    ui.cloud.sub = '共 ' + (r.total || 0) + ' 人上榜 · 实时更新';
  });
}

function cloudSay(text){
  if (!ui.cloud) return;
  ui.cloud.msg = text;
  ui.cloud.msgT = 1.8;
}

function showRank(){
  if (CL.isOn()){
    ui.rankSource = 'cloud';
    ui.useOdc = false;
    ui.cloud = { list: [], me: null, total: 0, sub: '正在读取全服榜…', msg: null, msgT: 0 };
    U.openRank(ui);                 // 按钮布局依赖 rankSource，必须先定来源再开页
    refreshCloudRank();
    /* 实时订阅：榜上有人刷新成绩会立刻推过来，不用重开面板 */
    CL.watchTop(function(list){
      if (ui.overlay !== 'rank' || !ui.cloud) return;
      ui.cloud.list = list;
    });
    return;
  }

  if (RANK.useOdc){
    ui.rankSource = 'odc';
    ui.useOdc = true;
    U.openRank(ui);
    try { RANK.odc.postMessage({ type: 'show', key: D.CLOUD_KEY }); } catch (e) {}
    return;
  }

  ui.rankSource = 'local';
  ui.useOdc = false;
  U.openRank(ui);
  var list = [];
  if (SAVE.best > 0) list.push({ name: '我', score: SAVE.best, me: true });
  if (wx.__DEMO_RANK && wx.__DEMO_RANK.length){
    for (var i=0;i<wx.__DEMO_RANK.length;i++) list.push(wx.__DEMO_RANK[i]);
  }
  list.sort(function(a, b){ return b.score - a.score; });
  ui.rank = { list: list, sub: RANK.sub };
}

function closeRank(){
  CL.unwatch();
  if (S.phase === 'over'){ U.openOver(ui, S); }
  else if (S.phase === 'play'){
    /* 跑动中打开过榜（比如从暂停页进）时不能退回开场页，
       不然一关榜就是一条新命，退回跑动本身才是对的。 */
    ui.overlay = null;
    ui.btns = [];
  }
  else { U.openStart(ui, S); }
}

/* 改昵称：微信 2022 年后不给真实昵称，只能让玩家自己取。
   有键盘能力就弹键盘，没有就随机换一个（预览环境走这条）。 */
var nickDone = null;
function bindKeyboard(){
  if (!wx.onKeyboardConfirm) return;
  try {
    wx.onKeyboardConfirm(function(res){
      var fn = nickDone;
      nickDone = null;
      if (fn) fn(res && res.value);
    });
    /* 用户直接收键盘（没点确认）时清掉回调，免得下次输入套用旧闭包 */
    if (wx.onKeyboardComplete) wx.onKeyboardComplete(function(){ nickDone = null; });
  } catch (e) {}
}

function applyProfile(){
  if (!CL.isOn()) return;
  saveSave();
  CL.pushSave(SAVE, true);
  CL.submitScore(SAVE.best, Math.floor(S.dist || 0), SAVE.nick, SAVE.face, function(){
    refreshCloudRank();
  });
}

function editNick(){
  var done = function(v){
    v = String(v || '').replace(/\s+/g, '').slice(0, 12);
    if (!v){
      cloudSay('昵称不能是空的');
      return;
    }
    SAVE.nick = v;
    applyProfile();
    cloudSay('昵称改成「' + v + '」');
  };

  if (wx.showKeyboard){
    try {
      nickDone = done;
      wx.showKeyboard({ defaultValue: SAVE.nick, maxLength: 12, multiple: false, confirmType: 'done' });
      return;
    } catch (e) { nickDone = null; }
  }
  SAVE.nick = CL.randomNick();
  applyProfile();
  cloudSay('这个环境不支持输入，先给你换一个');
}

function editFace(){
  var faces = CL.FACES;
  var i = faces.indexOf(SAVE.face);
  SAVE.face = faces[(i + 1) % faces.length];
  applyProfile();
  cloudSay('换了个头像');
}

/* ---------------- 状态 ---------------- */

var S = W.create();
S.best = SAVE.best;
S.skin = D.skinById(SAVE.equipped);

var ui = U.makeUi();
ui.useOdc = false;
ui.save = SAVE;

/* ---------------- 语音 ----------------
 * 声音只有一个作用：让你觉得这条街上有人在跟你说话。
 * 所以宁可少说——冷却、优先级、留白三闸门都在 run_voice 里卡着。
 */
var VM = V.create(wx, { volume: 0.9 });
V.setEnabled(VM, SAVE.voiceOn);

/* 放一句语音，成功则同步出字幕气泡（谁说话对应不同位置） */
function speak(id){
  var d = D.voiceById(id);
  if (!d) return false;
  if (!V.say(VM, id)) return false;
  if (d.who === 'narrator'){
    ui.narr = { text: d.text, t: Math.min(4.6, d.dur + 1.0) };
  } else {
    S.bubble = { text: d.text };
    S.bubbleT = Math.min(3.2, d.dur + 0.8);
  }
  return true;
}

function toggleVoice(){
  SAVE.voiceOn = !SAVE.voiceOn;
  V.setEnabled(VM, SAVE.voiceOn);
  saveSave();
  if (SAVE.voiceOn) speak('chest');     // 打开时立刻给个反馈，证明真的响了
  else { ui.narr = null; S.bubble = null; }
  buzz(false);
}

var inputLock = 0;
var lastTs = 0;

function buzz(heavy){
  if (!wx.vibrateShort) return;
  try { wx.vibrateShort({ type: heavy ? 'heavy' : 'light' }); } catch (e) {}
}

/* ---------------- 流程 ---------------- */

function toStart(){
  gameMode = 'run';
  CQ.exit();
  TR.exit();
  W.stopRng();
  S = W.create();
  S.best = SAVE.best;
  S.skin = D.skinById(SAVE.equipped);
  U.openStart(ui, S);
  ui.useOdc = false;
}

/* 进入畅游重庆：写实街景模式自管资源与状态，这里只切换模式标记。 */
function enterScenic(){
  try {
    CQ.enter(wx);
    gameMode = 'scenic';
    ui.overlay = null;
    ui.narr = null;
    inputLock = 0;
  } catch (e) {
    gameMode = 'run';
    CQ.exit();
    ui.narr = { text: '街景加载出问题了，先耍跑酷嘛。', t: 4 };
  }
}

/* 进入山城寻宝：场景探索玩法自管状态与存档，这里只切模式标记。
 * 把当前装备皮肤传进去，让寻宝里的小人穿着和跑酷同一套行头。 */
function enterTreasure(){
  try {
    TR.enter(wx, { toggleVoice: toggleVoice, isVoiceOn: function(){ return SAVE.voiceOn; } },
             D.skinById(SAVE.equipped));
    gameMode = 'treasure';
    ui.overlay = null;
    ui.narr = null;
    inputLock = 0;
  } catch (e) {
    gameMode = 'run';
    TR.exit();
    ui.narr = { text: '寻宝场景加载出问题了，先耍跑酷嘛。', t: 4 };
  }
}

function beginRun(daily){
  // 商城道具开局带入：开着且还有库存的，自动消耗一张
  var loadout = {};
  var consumed = [];
  for (var id in SAVE.items){
    var st = SAVE.items[id];
    if (st.n > 0 && st.on){
      // 注意 key 必须保留 i_ 前缀：start() 里读的是 loadout.i_mask。
      // 老代码 here 写的是 id.slice(2)，截成 'mask'，导致开局道具从来没生效过。
      loadout[id] = st.lv || 1;   // 值就是等级：0 没买，1 基础，2 强化
      st.n--;
      consumed.push(id);
    }
  }
  if (consumed.length) saveSave();

  if (daily){
    // 每日挑战：今天的种子只算一次，跨天自动重置当天成绩
    var ds = W.todayStr();
    if (!SAVE.daily || SAVE.daily.date !== ds){
      SAVE.daily = { date: ds, best: 0, done: false };
      saveSave();
    }
    W.seedRng(W.dailySeed(ds));
    ui.mode = 'daily';
  } else {
    W.stopRng();
    ui.mode = 'solo';
  }

  W.start(S, loadout);
  applyGoods();
  S.skin = D.skinById(SAVE.equipped);
  S.best = SAVE.best;
  ui.overlay = null;
  ui.narr = null;
  ui.deadT = 0;
  inputLock = 0.2;
  buzz(false);
}

/* 开局把存档里的"永久商品"和"预付的复活次数"接到本局上。
 * 必须放在 W.start 之后：start() 会把整份状态重置回默认值。 */
function applyGoods(){
  S.goods = SAVE.goods || null;
  var bank = SAVE.reviveBank || 0;
  if (bank > 0){
    S.revivesLeft = Math.min(D.REVIVE.MAX, (S.revivesLeft || 1) + bank);
    SAVE.reviveBank = 0;
    saveSave();
  }
}

/* ---------------- 组队赛跑「搭个伴」 ----------------
 * 队友是谁：先在榜单上找一位——全服榜（云）→ 微信好友榜（开放数据域拿不到名单，
 * 只有预览环境的演示数据）→ 都没有就从本地名字池抽一个。
 * 拿不到好友名单时这里会退成一个"影子队友"，界面上也照实写，
 * 不假装是联网对战。
 */
function pickMate(){
  var pool = [];
  var list = (ui && ui.cloud && ui.cloud.list) || [];
  for (var i=0;i<list.length;i++){
    if (!list[i].me && list[i].nick) pool.push(list[i].nick);
  }
  if (wx.__DEMO_RANK){
    for (i=0;i<wx.__DEMO_RANK.length;i++){
      if (wx.__DEMO_RANK[i] && wx.__DEMO_RANK[i].name) pool.push(wx.__DEMO_RANK[i].name);
    }
  }
  var name = pool.length
    ? pool[Math.floor(Math.random() * pool.length)]
    : D.MATE_NAMES[Math.floor(Math.random() * D.MATE_NAMES.length)];

  // 队友穿另一套行头：两个一模一样的人并排跑，看不出谁是谁
  var sk = D.MATE_SKINS[Math.floor(Math.random() * D.MATE_SKINS.length)];
  if (sk === SAVE.equipped){
    sk = D.MATE_SKINS[(D.MATE_SKINS.indexOf(sk) + 1) % D.MATE_SKINS.length];
  }
  return { name: name, skin: sk };
}

function beginDuo(){
  var loadout = {};
  var consumed = [];
  for (var id in SAVE.items){
    var st = SAVE.items[id];
    if (st.n > 0 && st.on){
      loadout[id] = st.lv || 1;   // 同 beginRun：key 保留 i_ 前缀
      st.n--;
      consumed.push(id);
    }
  }
  if (consumed.length) saveSave();

  W.stopRng();   // 组队不走每日种子：队友是影子 AI，播种反而两边对不上
  var mate = pickMate();
  W.startDuo(S, loadout, mate);
  applyGoods();
  S.skin = D.skinById(SAVE.equipped);
  S.best = SAVE.best;
  ui.mode = 'duo';
  ui.overlay = null;
  ui.narr = null;
  ui.deadT = 0;
  inputLock = 0.2;
  buzz(false);
}

function onDead(){
  // 先让"被烫到"这一秒自己演完，再决定复活还是结算
  ui.deadT = 0;
}

/* 死亡后不再答题：还有复活次数就直接原地复活（包括无敌帧、台词和 toast），
   次数用光才进结算。复活券把次数从 1 抬到 2/3，加成意义照旧。 */
function afterDead(){
  if (S.revivesLeft > 0 && W.revive(S)){
    ui.deadT = 0;
    inputLock = 0.35;
    buzz(true);
    return;
  }
  finishRun();
}

/* 一局结束的入档：最高分、辣椒（每日挑战 ×3）、每日挑战记录。
 * finishRun 和 exitRun 都走这里——两条路各写一遍迟早会走偏，
 * 之前辣椒结算就出现过"退出拿不到三倍"这种不对称。 */
function creditRun(){
  var wasBest = SAVE.best;
  var daily = (ui.mode === 'daily');
  var chili = Math.round(S.chili || 0);
  if (daily) chili = Math.round(chili * D.ECON.DAILY_MULT);

  if (S.score > SAVE.best) SAVE.best = S.score;
  SAVE.peppers += chili;

  // 结算页要看的三件事：到手多少辣椒、差纪录多少米、今天的最好成绩
  S.chiliGained = chili;
  S.bestBefore = wasBest;

  if (daily){
    var ds = D.todayStr();
    if (!SAVE.daily || SAVE.daily.date !== ds) SAVE.daily = { date: ds, best: 0, done: false };
    var prev = SAVE.daily.best;
    var d = Math.round(S.dist || 0);
    S.dailyPrev = prev;
    S.dailyNew = d > prev;
    if (d > prev) SAVE.daily.best = d;
    SAVE.daily.done = true;
    S.dailyBest = SAVE.daily.best;
  }

  // —— 累计统计：成就判定的数据源 ——
  // 全部在结算时一次性累加，跑动中不写存档（每帧写 localStorage 会卡）。
  var st = SAVE.stats;
  st.runs++;
  st.jumps   += (S.nJump || 0);
  st.slides  += (S.nSlide || 0);
  st.zips    += (S.nZip || 0);
  st.chests  += (S.pick || 0);
  st.portals += (S.portalsTaken || 0);
  st.gates   += (S.gatesTaken || 0);
  st.streets = Math.max(st.streets || 0, (S.routeIdx || 0) + 1);
  st.styles[S.style || 'steady'] = 1;
  var used = S.itemsUsed || {};
  for (var k in used) st.itemUse[k] = (st.itemUse[k] || 0) + used[k];
  if (daily && SAVE.daily.date){
    if (st.days.indexOf(SAVE.daily.date) < 0) st.days.push(SAVE.daily.date);
    if (st.days.length > 60) st.days = st.days.slice(-60);   // 只留两个月，存档不能无限长
  }

  saveSave();
  if (SAVE.best > wasBest) pushScore();   // 破纪录才推云，好友榜靠这条数据

  // 成就最后判：它要读上面刚累加完的 stats
  S.achNew = checkAch();
  return wasBest;
}

/* 扫一遍成就表，把新达成的解锁掉。
 * 顺序依赖：必须在 stats 累加之后、saveSave 之前调用一次——
 * 所以 creditRun 里先写存档再检查，检查内部发现新成就再补写一次。
 * 成就只在这里解锁，不在跑动中解锁：跑动中的弹窗会挡住障碍，是负体验。 */
function checkAch(){
  var got = [];
  for (var i=0;i<D.ACH.length;i++){
    var a = D.ACH[i];
    if (SAVE.ach[a.id]) continue;      // 已解锁的不再判，也不会重复给辣椒
    var ok = false;
    try { ok = !!a.test(S, SAVE.stats, SAVE); } catch (e) { ok = false; }
    if (ok){
      SAVE.ach[a.id] = Date.now();
      SAVE.peppers += (a.reward || 0);
      got.push(a);
    }
  }
  if (got.length){
    saveSave();
    buzz(false);
  }
  return got;
}

function finishRun(){
  W.giveUp(S);
  var wasBest = creditRun();
  /* 全服榜每局都提交：云函数内部只升不降，重复提交不会把分数改低。
     顺便把存档推上去，换手机能接着玩。 */
  if (CL.isOn()){
    CL.submitScore(SAVE.best, Math.floor(S.dist || 0), SAVE.nick, SAVE.face, null);
    CL.pushSave(SAVE, true);
  }
  ui.overLine = D.LINES.over[Math.floor(Math.random() * D.LINES.over.length)];
  U.openOver(ui, S);
  // 只说一句：破纪录优先，否则按跑了多远分档。两条一起喊会糊成一片
  if (S.score > wasBest) speak('best');
  else speak(S.dist < 300 ? 'over_low' : (S.dist < 800 ? 'over_mid' : 'over_high'));
}

/* 中途退出：按「收工」结算，不按「阵亡」结算。
 * 本局最高分与辣椒照常入档，然后回主菜单；不弹结算页——
 * 玩家是自己要走的，再甩一屏数字只会让人觉得被拦了一道。 */
function exitRun(){
  W.giveUp(S);
  creditRun();
  toStart();
  // 有声就说一句道别；静音时退回字幕——点了退出却一点动静都没有，会以为没生效
  if (!speak('exit')) ui.narr = { text: '收工咯，这局的成绩已经跟你记起咯。', t: 3.4 };
}

/* ---------------- 商城 ---------------- */

function shopTab(tab){
  ui.shop.tab = tab;
  U.buildShopBtns(ui);
}

/* 打开商城统一走这里：复活卡的"跨天重置"就挂在这一步。
 * 玩家可能挂后台三天再点进集市，那一刻就是新的一天——不需要定时器。 */
function openShop(tab){
  D.rollShopDay(SAVE);
  saveSave();
  U.openShop(ui, SAVE);
  if (tab){ ui.shop.tab = tab; U.buildShopBtns(ui); }
}

function buySkin(id){
  var sk = D.skinById(id);
  if (SAVE.skins.indexOf(id) >= 0){
    if (SAVE.equipped === id){
      U.shopSay(ui, '身上穿的就是这套');
    } else {
      SAVE.equipped = id;
      saveSave();
      U.shopSay(ui, '换上了「' + sk.name + '」');
    }
    return;
  }
  if (SAVE.peppers < sk.price){
    U.shopSay(ui, '辣椒不够，回跑道多开几个宝箱');
    return;
  }
  SAVE.peppers -= sk.price;
  SAVE.stats.shopSpent += sk.price;
  SAVE.skins.push(id);
  SAVE.equipped = id;
  saveSave();
  buzz(false);
  U.shopSay(ui, '买下「' + sk.name + '」，直接穿上！');
}

function itemAction(id){
  var def = null;
  for (var i=0;i<D.SHOP_ITEMS.length;i++){
    if (D.SHOP_ITEMS[i].id === id) def = D.SHOP_ITEMS[i];
  }
  if (!def) return;
  var st = SAVE.items[id] || { n: 0, on: true };
  if (st.n > 0){
    // 有库存时点击 = 切换"开局带入"开关
    st.on = !st.on;
    SAVE.items[id] = st;
    saveSave();
    U.shopSay(ui, st.on ? '下一局会带上「' + def.name + '」' : '「' + def.name + '」先收着');
    return;
  }
  if (SAVE.peppers < def.price){
    U.shopSay(ui, '辣椒不够');
    return;
  }
  SAVE.peppers -= def.price;
  st.n = 1;
  st.on = true;
  SAVE.items[id] = st;
  saveSave();
  buzz(false);
  U.shopSay(ui, '买下「' + def.name + '」，开局自动带入');
}

/* 道具强化：把已有道具从 1 级升到 2 级。
 * 不做"再买一张"——那是数量，强化是质量，两件事分开算账更清楚。 */
function itemUpgrade(id){
  var def = null;
  for (var i=0;i<D.SHOP_ITEMS.length;i++){
    if (D.SHOP_ITEMS[i].id === id) def = D.SHOP_ITEMS[i];
  }
  if (!def || !def.lv2) return;
  var st = SAVE.items[id];
  if (!st || st.n <= 0){ U.shopSay(ui, '先买一个，再谈强化'); return; }
  if ((st.lv || 1) >= 2){ U.shopSay(ui, '「' + def.name + '」已经强化满咯'); return; }
  if (SAVE.peppers < def.lv2.price){
    U.shopSay(ui, '强化要 ' + def.lv2.price + ' 辣椒，还差点');
    return;
  }
  SAVE.peppers -= def.lv2.price;
  SAVE.stats.shopSpent += def.lv2.price;
  st.lv = 2;
  saveSave();
  buzz(false);
  U.shopSay(ui, '「' + def.name + '」升到 2 级：' + def.lv2.desc);
  U.buildShopBtns(ui);     // 重建按钮，强化条要跟着消失
}

/* ---------------- 复活卡 ----------------
 * 一天三张、首张 6 折。买下立刻生效：本局复活次数 +1（最多 3 次）。
 * 在首页/结算页买的（那时这一局已经结束或还没开跑）次数先记进 reviveBank，
 * 由 applyGoods 带进下一局——否则刚加上的次数会被 W.start 的重置抹掉，
 * 就成了"花了辣椒什么都没发生"。 */
function buyRevive(){
  D.rollShopDay(SAVE);                   // 先结账，报价才是今天的价
  var o = D.reviveOffer(SAVE, SAVE.peppers, S.revivesLeft);
  if (!o.can){ U.shopSay(ui, o.reason); return; }
  SAVE.peppers -= o.price;
  SAVE.stats.shopSpent += o.price;
  SAVE.reviveBought = (SAVE.reviveBought || 0) + 1;
  if (o.off) SAVE.discountUsed = true;
  S.revivesLeft = Math.min(D.REVIVE.MAX, (S.revivesLeft || 1) + 1);
  SAVE.reviveBank = Math.min(D.REVIVE.MAX - 1, (SAVE.reviveBank || 0) + 1);
  saveSave();
  buzz(false);
  U.buildShopBtns(ui);                   // 价格、库存、按钮灰化都要跟着变
  U.shopSay(ui, o.off
    ? '首张 ' + o.price + ' 辣椒（省 ' + o.save + '）· 本局 ' + S.revivesLeft + ' 次复活'
    : '复活卡到手 · 本局 ' + S.revivesLeft + ' 次复活');
}

/* ---------------- 永久商品 ----------------
 * 辣椒斗篷 / 尾迹 / 光环 / 灯河：买就永久拥有，没有库存、没有开关、
 * 也不需要"装备"这一步——买完当帧就挂在身上。 */
function buyGood(id){
  var def = null;
  for (var i=0;i<D.SHOP_ITEMS.length;i++){
    if (D.SHOP_ITEMS[i].id === id) def = D.SHOP_ITEMS[i];
  }
  if (!def) return;
  if (!SAVE.goods) SAVE.goods = {};
  if (SAVE.goods[id]){ U.shopSay(ui, '「' + def.name + '」已经在你身上了'); return; }
  if (SAVE.peppers < def.price){
    U.shopSay(ui, '辣椒不够');
    return;
  }
  SAVE.peppers -= def.price;
  SAVE.stats.shopSpent += def.price;
  SAVE.goods[id] = 1;
  S.goods = SAVE.goods;                  // 立刻生效：不用装备也不用重开一局
  saveSave();
  buzz(false);
  U.buildShopBtns(ui);
  U.shopSay(ui, '买下「' + def.name + '」，马上就上身');
}

/* ---------------- 触摸 ---------------- */

/* 背后视角的操作：上滑跳、下滑铲。
 * 快速点按也留着（点上半屏跳、下半屏铲），单手玩不别扭。 */
var touch0 = null;

function onTouch(e){
  var t = e.touches && e.touches[0];
  if (!t) return;
  var p = toLogic(t.clientX, t.clientY);

  // 畅游重庆：整个触摸流由 3D 模式接管，原跑酷的触摸逻辑一行不改
  if (gameMode === 'scenic'){
    var cqAct = CQ.touch(p.x, p.y, 'down');
    if (cqAct === 'back' || cqAct === 'home'){ toStart(); return; }
    if (cqAct === 'again'){ enterScenic(); return; }
    return;
  }

  // 山城寻宝：触摸流由寻宝模式接管（摇杆 move/end 走 onTouchMove/onTouchEnd）
  if (gameMode === 'treasure'){
    var trAct = TR.touch(p.x, p.y, 'down');
    if (trAct === 'back'){ toStart(); return; }
    return;
  }

  if (ui.overlay){
    var r = U.hitTest(p.x, p.y, S, ui);

    if (r.type === 'start'){ beginRun(); return; }
    if (r.type === 'duo'){ beginDuo(); return; }
    if (r.type === 'daily'){ beginRun(true); return; }
    if (r.type === 'scenic'){ enterScenic(); return; }
    if (r.type === 'treasure'){ enterTreasure(); return; }
    if (r.type === 'again'){
      // 从哪来回哪去：每日挑战输了再点"再来一次"，还是同一条赛道
      if (ui.mode === 'duo') beginDuo();
      else if (ui.mode === 'daily') beginRun(true);
      else beginRun();
      return;
    }
    if (r.type === 'home'){ toStart(); return; }
    if (r.type === 'rank'){ showRank(); return; }
    if (r.type === 'editNick'){ editNick(); return; }
    if (r.type === 'editFace'){ editFace(); return; }
    if (r.type === 'shop'){ openShop(); return; }
    if (r.type === 'voice'){ toggleVoice(); return; }

    /* 主菜单顶栏的「更换」和底部导航的「成就」：都进集市，只是落在不同页签。
       复用同一个商城，不新增页面，也不新增任何购买逻辑。 */
    if (r.type === 'changeSkin' || r.type === 'navAch'){
      openShop(r.type === 'navAch' ? 'ach' : null);
      return;
    }
    /* 底部导航「玩法」：只是收放左边那张规则卷轴，纯界面开关，不改任何规则。 */
    if (r.type === 'navRules'){ ui.rulesOn = !ui.rulesOn; buzz(false); return; }
    /* 底部导航「语音」：和原来那个独立语音按钮完全等价。 */
    if (r.type === 'navVoice'){ toggleVoice(); return; }
    if (r.type === 'navSet'){ U.openHomeSet(ui, SAVE); return; }
    if (r.type === 'homeVoice'){
      toggleVoice();
      U.openHomeSet(ui, SAVE);       // 重开一次，文案跟着开关走
      return;
    }
    if (r.type === 'homeRules'){
      ui.rulesOn = !ui.rulesOn;
      U.openHomeSet(ui, SAVE);
      return;
    }
    if (r.type === 'closeHomeSet'){ U.openStart(ui, S); return; }
    if (r.type === 'closeRank' || r.type === 'closeRankX'){ closeRank(); return; }
    if (r.type === 'resume' || r.type === 'closeSettings'){ ui.overlay = null; inputLock = 0.2; return; }
    if (r.type === 'setVoice'){
      toggleVoice();
      U.openSettings(ui, SAVE);      // 重开一次，按钮文案跟着变
      return;
    }
    if (r.type === 'exitAsk'){ U.openExitConfirm(ui); return; }
    if (r.type === 'exitNo'){ U.openSettings(ui, SAVE); return; }
    if (r.type === 'exitYes'){ exitRun(); return; }
    if (r.type === 'closeShop'){
      if (S.phase === 'over'){ U.openOver(ui, S); } else { U.openStart(ui, S); }
      return;
    }
    if (r.type === 'tab:skin'){ shopTab('skin'); return; }
    if (r.type === 'tab:item'){ shopTab('item'); return; }
    if (r.type === 'tab:ach'){ shopTab('ach'); return; }
    if (r.type.indexOf('skin:') === 0){ buySkin(r.type.slice(5)); return; }
    if (r.type.indexOf('item:') === 0){ itemAction(r.type.slice(5)); return; }
    if (r.type.indexOf('itemup:') === 0){ itemUpgrade(r.type.slice(7)); return; }
    if (r.type === 'revive'){ buyRevive(); return; }
    if (r.type.indexOf('good:') === 0){ buyGood(r.type.slice(5)); return; }

    if (r.type.indexOf('style:') === 0){
      var sid = r.type.slice(6);
      S.style = sid;
      ui.style = sid;
      buzz(false);
      return;
    }
    return;
  }

  // 屏幕按键：按下即触发（不等抬手），别的区域照旧走滑动手势
  if (S.phase === 'play'){
    // 设置钮先判：它在右上角，离跳/铲很远，放在前面不会抢走动作键的触摸
    var sb = R.settingsBtn();
    if (p.x >= sb.x && p.x <= sb.x + sb.w && p.y >= sb.y && p.y <= sb.y + sb.h){
      U.openSettings(ui, SAVE);
      touch0 = null;
      return;
    }
    var pb = R.playBtns();
    for (var bi=0; bi<pb.length; bi++){
      var bdx = p.x - pb[bi].x, bdy = p.y - pb[bi].y;
      if (bdx * bdx + bdy * bdy < pb[bi].r * pb[bi].r){
        if (pb[bi].id === 'jump'){ if (W.jump(S)) buzz(false); }
        else { if (W.slide(S)) buzz(false); }
        touch0 = null;      // 吞掉这次触摸，不当滑动手势处理
        return;
      }
    }
  }

  touch0 = { x: p.x, y: p.y };
}

function onTouchEnd(e){
  var t = e.changedTouches && e.changedTouches[0];
  if (!t || !touch0) {
    // 寻宝摇杆抬手：即便没记录 touch0 也要把 end 转给 TR 归零
    if (gameMode === 'treasure' && t){
      var pp = toLogic(t.clientX, t.clientY);
      TR.touch(pp.x, pp.y, 'end');
    }
    return;
  }
  var p = toLogic(t.clientX, t.clientY);
  var st = touch0;
  touch0 = null;

  // 山城寻宝：抬手归零摇杆
  if (gameMode === 'treasure'){ TR.touch(p.x, p.y, 'end'); return; }

  // 3D 模式：手指离开就停止加速
  if (gameMode === 'scenic'){ CQ.touch(p.x, p.y, 'end'); return; }

  if (ui.overlay || inputLock > 0) return;

  var dy = p.y - st.y;
  if (dy < -36){                        // 上滑 → 跳
    if (W.jump(S)) buzz(false);
  } else if (dy > 36){                  // 下滑 → 铲
    if (W.slide(S)) buzz(false);
  } else if (p.y < P.H * 0.62){         // 点按兜底：上 62% 跳，下面铲
    if (W.jump(S)) buzz(false);
  } else {
    if (W.slide(S)) buzz(false);
  }
}

/* 寻宝摇杆拖动：只有 treasure 模式需要持续 move。 */
function onTouchMove(e){
  if (gameMode !== 'treasure') return;
  var t = e.touches && e.touches[0];
  if (!t) return;
  var p = toLogic(t.clientX, t.clientY);
  TR.touch(p.x, p.y, 'move');
}

if (wx.onTouchEnd) wx.onTouchEnd(onTouchEnd);
if (wx.onTouchMove) wx.onTouchMove(onTouchMove);

/* ---------------- 主循环 ---------------- */

function step(dt){
  // 畅游重庆：3D 模式自己推进，语音时钟照走
  if (gameMode === 'scenic'){
    CQ.step(dt);
    var cv = CQ.takeVoices();
    for (var ci=0; ci<cv.length; ci++) speak(cv[ci]);
    V.tick(VM, dt);
    return;
  }
  // 山城寻宝：玩法自己推进，语音时钟照走
  if (gameMode === 'treasure'){
    TR.step(dt);
    V.tick(VM, dt);
    return;
  }
  if (inputLock > 0) inputLock = Math.max(0, inputLock - dt);
  if (ui.pressT > 0) ui.pressT = Math.max(0, ui.pressT - dt);
  if (ui.cloud && ui.cloud.msgT > 0) ui.cloud.msgT = Math.max(0, ui.cloud.msgT - dt);

  // 设置与退出确认弹出时世界要停住：玩家在操作界面，锅还在后面涨就太不讲理了。
  var halted = ui.overlay === 'settings' || ui.overlay === 'exitAsk';

  var wasPlay = S.phase === 'play';
  if (!halted) W.update(S, dt);

  if (wasPlay && S.phase === 'dead') onDead();

  if (S.phase === 'dead' && ui.overlay === null){
    ui.deadT += dt;
    if (ui.deadT > 0.85) afterDead();
  }

  // 语音：时钟照走（暂停世界时也该继续倒计时），队列每帧清空
  V.tick(VM, dt);
  if (ui.narr && ui.narr.t > 0){
    ui.narr.t -= dt;
    if (ui.narr.t <= 0) ui.narr = null;
  }
  if (S.vq && S.vq.length){
    for (var qi=0; qi<S.vq.length; qi++) speak(S.vq[qi]);
    S.vq.length = 0;
  }
}

function render(){
  beginFrame();
  if (gameMode === 'scenic'){
    CQ.draw(ctx);
    U.drawNarr(ctx, ui);
    return;
  }
  if (gameMode === 'treasure'){
    TR.draw(ctx);
    U.drawNarr(ctx, ui);
    return;
  }
  R.paint(S, { noHud: !!ui.overlay, noRunner: ui.overlay === 'start' });

  if (ui.overlay === 'rank' && ui.useOdc && RANK.shared){
    try {
      ctx.drawImage(RANK.shared, 0, 0, P.W, P.H);
      U.drawRankButtons(ctx, S, ui);
    } catch (e) {
      U.draw(ctx, S, ui);
    }
  } else {
    U.draw(ctx, S, ui);
  }

  // 字幕画在所有界面之上：静音键按下去、或者戴耳机听不清的时候，
  // 这句话还得在屏幕上。
  U.drawNarr(ctx, ui);
}

function loop(ts){
  if (!lastTs) lastTs = ts;
  var dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  step(dt);
  render();

  requestAnimationFrame(loop);
}

wx.onTouchStart(onTouch);

/* ---------------- 启动 ---------------- */

initRank();
bindKeyboard();

/* 昵称/头像：微信拿不到真实资料，第一次进游戏先发一个 */
if (!SAVE.nick) SAVE.nick = CL.randomNick();
if (!SAVE.face) SAVE.face = CL.randomFace();
saveSave();

/* 云端存档：本地和云端都可能有进度，取并集而不是覆盖 */
CL.init();
if (CL.isOn()){
  CL.pullSave(function(raw){
    var remote = null;
    if (raw){
      try {
        var o = JSON.parse(raw);
        if (o && o.v === 2) remote = o;
      } catch (e) {}
    }
    if (remote){
      var mergedBefore = JSON.stringify(remote);
      SAVE = CL.mergeSave(SAVE, remote);
      saveSave();
      S.best = SAVE.best;
      S.skin = D.skinById(SAVE.equipped);
      ui.save = SAVE;
      if (JSON.stringify(SAVE) !== mergedBefore) CL.pushSave(SAVE, true);
    } else {
      CL.pushSave(SAVE, true);      // 云端还没有存档，把本地的推上去（含昵称/头像）
    }
    pushScore();                                     // 好友榜
    if (SAVE.best > 0) CL.submitScore(SAVE.best, 0, SAVE.nick, SAVE.face, null);  // 全服榜
  });
} else {
  pushScore();
}

U.openStart(ui, S);

/* 切后台前把存档推上去：手机随时可能被杀进程 */
if (wx.onHide){
  try { wx.onHide(function(){
    CL.pushSave(SAVE, true);
    V.setEnabled(VM, false);    // 切后台立刻闭嘴
  }); } catch (e) {}
}
if (wx.onShow){
  try { wx.onShow(function(){ V.setEnabled(VM, SAVE.voiceOn); }); } catch (e) {}
}

/* 预热常用的几句：第一次触发是撞车或者濒死，那会儿不能有加载延迟 */
V.warm(VM, ['start', 'n_start', 'chest', 'hit', 'near', 'dead']);

requestAnimationFrame(loop);

/* ---------------- 调试钩子 ---------------- */
if (wx.__DEBUG__){
  wx.__game = {
    getS: function(){ return S; },
    getUi: function(){ return ui; },
    getSave: function(){ return SAVE; },
    start: beginRun,
    duo: beginDuo,
    home: toStart,
    /* 畅游重庆调试：进入 / 直接跳到某地区 / 打卡全部 / 拿到状态 */
    scenic: enterScenic,
    scenicState: function(){ return CQ.state(); },
    scenicEra: function(i){
      var st = CQ.state();
      if (!st) return;
      var seg = 150;
      // 地区 i 路段 [i*seg,(i+1)*seg)，打卡点在中点，停这里好截图
      st.z = Math.min(st.marks.length * seg, (i + 0.5) * seg);
      st.areaIdx = i;
      st.nextMark = 0;   // 重新扫打卡判定
    },
    scenicCheckAll: function(){
      var st = CQ.state();
      if (!st) return;
      for (var i=0;i<st.marks.length;i++) st.checked[st.marks[i].id] = true;
      st.checkedCount = st.marks.length;
    },
    jump: function(){ W.jump(S); },
    slide: function(){ W.slide(S); },
    kill: function(){ W.die(S); },
    over: function(){ finishRun(); },
    rank: showRank,
    editNick: editNick,
    editFace: editFace,
    shop: function(){ openShop(); },
    buyRevive: buyRevive,
    reviveOffer: function(){ return D.reviveOffer(SAVE, SAVE.peppers, S.revivesLeft); },
    say: speak,
    /* 只出字幕不出声：截图时用，绕开冷却（正常跑动早就把 chest 说过一遍了） */
    fake: function(id){
      var d = D.voiceById(id);
      if (!d) return;
      if (d.who === 'narrator') ui.narr = { text: d.text, t: 6 };
      else { S.bubble = { text: d.text }; S.bubbleT = 6; }
    },
    /* 山城寻宝调试：进入 / 拿状态 / 挪人 / 直接收集 / 切页 / 领奖 */
    treasure: enterTreasure,
    tState: function(){ return TR.state(); },
    tSave: function(){ return TR._save(); },
    /* 密室逃脱调试：切页 / 进关 / 转身 / 调查物件 / 一键通关 / 输密码 */
    tPage: function(pg){ var u = TR.state(); if (u) u.page = pg; },
    tOpenLevel: function(id){ return TR._openLevel(id); },
    tTurn: function(dyaw){ var u = TR.state(); if (u && u.S) require('./js/treasure/t_world.js').turn(u.S, dyaw); },
    tInspect: function(pid){
      var u = TR.state(); if (!u || !u.S) return;
      var TRW = require('./js/treasure/t_world.js');
      TRW.inspect(u.S, TR._save(), pid);
      u.modal = null;   // 调试截图/自测不想被线索弹窗挡住
      if (u.S) u.S.events.length = 0;
    },
    /* 一键把某关 4 位线索翻齐（供截图/自测），不弹窗 */
    tSolve: function(lvId){
      var TRW = require('./js/treasure/t_world.js');
      var TRD = require('./js/treasure/t_data.js');
      var sv = TR._save();
      var S = TRW.enter(sv, lvId);
      if (!S || S.comingSoon) return false;
      sv.items.lens = 99; sv.items.key = 99; S.lensOn = true;
      function near(p){
        var x=p.pos[0], z=p.pos[2];
        if (p.wall==='w') x+=1.4; else if (p.wall==='e') x-=1.4;
        else if (p.wall==='n') z+=1.4; else if (p.wall==='s') z-=1.4;
        else { var m=Math.hypot(x,z)||1; x*= (1-1.2/m); z*=(1-1.2/m); }
        S.px=Math.max(-TRD.ROOM.X+0.6,Math.min(TRD.ROOM.X-0.6,x));
        S.pz=Math.max(-TRD.ROOM.Z+0.6,Math.min(TRD.ROOM.Z-0.6,z));
      }
      var guard = 0;
      while (S.known < 4 && guard++ < 300){
        var adv = false;
        for (var i=0;i<S.props.length;i++){
          var p = S.props[i];
          if (p.kind === 'safe' || p.kind==='rug') continue;
          near(p);
          if (p.locked && !p.unlocked) TRW.inspect(S, sv, p.id);
          var b = S.known; TRW.inspect(S, sv, p.id);
          if (S.known > b) adv = true;
        }
        if (!adv) break;
      }
      // 把运行时状态塞回当前 UI（供截图）
      var u = TR.state();
      // 顺手通关：让传送门开启，截"通关后白光门"。清掉事件与弹窗，
      // 免得 doCapture 的 tTick→drainEvents 又把 solved 弹窗画回来。
      TRW.inputCode(S, sv, S.lv.safe);
      S.events.length = 0;
      if (u){ u.S = S; u.page = 'room'; u.modal = null; }
      return S.known >= 4;
    },
    tInput: function(code){ TR._setInput(code); },
    tTick: function(sec){
      var n = Math.ceil((sec || 0.05) / 0.016);
      for (var i=0;i<n;i++) step(0.016);
      render();
    },
    /* 只推进不渲染：autoplay 全流程自测用（3D 场景每帧全量重绘很贵） */
    tStep: function(sec){
      var n = Math.ceil((sec || 0.05) / 0.016);
      for (var i=0;i<n;i++) step(0.016);
    },
    vm: function(){ return VM; },
    /* 按逻辑坐标（960×540）点一下，走的是真实触摸那条路。
       冒烟测试拿它验「排行榜那颗叉真的能关掉」，不靠肉眼。 */
    tap: function(lx, ly){
      onTouch({ touches: [{
        clientX: (lx * scale + offX) / dpr,
        clientY: (ly * scale + offY) / dpr
      }] });
    },
    mute: function(on){ V.setEnabled(VM, on === undefined ? !VM.on : !!on); },
    /* 截图/调试用：在指定纵深摆一个指定障碍，逐个核对画法 */
    spawn: function(id, dz){
      var def = null;
      for (var i=0;i<D.OBSTACLES.length;i++) if (D.OBSTACLES[i].id === id) def = D.OBSTACLES[i];
      if (!def) return false;
      S.obstacles.push({ wx: S.worldX + (dz || 400), def: def, w: def.w, h: def.h,
                         base: def.base, lane: 0, hit: false, broke: false, bt: 0 });
      return true;
    },
    /* 截图用：摆一道传送门（kind = 'short' | 'street'） */
    portal: function(kind, dz){
      var wx = S.worldX + (dz || 900);
      var k = kind || 'short';
      var pt = { wx: wx, kind: k, used: false, roll: 0.42, t: 0 };
      pt.plan = D.portalPlan(wx * P.M_PER_PX, k, pt.roll);
      S.portals.push(pt);
      return pt.plan;
    },
    /* 截图用：摆一个陷阱（id = oil | nail | hole | press） */
    trap: function(id, dz){
      var def = null;
      for (var i=0;i<D.TRAPS.length;i++) if (D.TRAPS[i].id === id) def = D.TRAPS[i];
      if (!def) return false;
      S.traps.push({ wx: S.worldX + (dz || 400), def: def, w: def.w, h: def.h,
                     base: def.base, lane: 0, hit: false, broke: false, bt: 0, t: 0 });
      return true;
    },
    /* 截图用：直接跳到某条街的某个里程，清空整条路，只看街景与牌坊 */
    route: function(m){
      S.worldX = m * 26;
      S.dist = m;
      S.obstacles = []; S.traps = []; S.chests = [];
      S.portals = []; S.zips = []; S.gates = []; S.zip = null;
      S.nextSpawn = S.worldX + 1600;
      S.nextPick = S.worldX + 1200;
      S.nextZip = S.worldX + 3400;
      S.nextGate = S.worldX + 3400;
      S.nextPortal = S.worldX + 3400;
      return D.routeAt(m).name;
    },
    tick: function(sec){
      var n = Math.ceil(sec / 0.016);
      for (var i=0;i<n;i++) step(0.016);
      render();
    }
  };
}
