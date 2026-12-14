/* ============================================================
 * run_ui.js —— 界面状态机与遮罩（不碰 wx，只画）
 *
 * overlay: null | 'start' | 'over' | 'rank' | 'shop' | 'settings' | 'exitAsk'
 * 横屏 960×540。所有按钮统一进 ui.btns，绘制与命中判定共用同一份矩形。
 * 商城只负责画和报按钮 id，真正的扣辣椒 / 写存档在 game.js 里做。
 * ============================================================ */

var D = require('./run_data.js');
var R = require('./run_draw.js');
/* 主菜单美术层：山城夜景背景、书法 LOGO、卷轴面板、金浮雕按钮、原创图标、熊猫吉祥物。
   全部是纯绘制，不读写存档、不碰 wx，所以接进来不会改变任何玩法与存档格式。 */
var ART = require('./home_art.js');
var P = D.PHYS;

var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';
var INK = '#2A2622';
var INK2 = '#5A5048';
var INK3 = '#8C8378';
var GOLD = '#F0D98A';
var CREAM = '#F4EFE4';
var RED = '#D8402A';
var MINT = '#1D7A66';
var CARD = '#F6F1E6';

/* 排行榜卡片 (240, 40, 480, 396) 右上角那个「×」的矩形。
   开放数据域自己画整张卡片，叉得两边各画一份，坐标必须逐像素一致，
   否则会出现「看得见点不到」或者两个叉叠成重影。 */
/* 48×48：真机上 40 太抠，手指边缘按空会被误判成"叉点不动"。
   四周还各留 10px 容差（见 hitTest 的 closeHit），点叉附近一圈都算关榜。 */
var CLOSE_X = 650, CLOSE_Y = 48, CLOSE_W = 48, CLOSE_H = 48;

/* 跑动中「设置」面板的卡片与叉。世界在这层打开时是停住的，
   所以外面点一下就当"继续跑"，不会误触到画面里的操作。 */
var SET_X = 320, SET_Y = 118, SET_W = 320, SET_H = 308;
var SET_CLOSE_X = 604, SET_CLOSE_Y = 126, SET_CLOSE_W = 36, SET_CLOSE_H = 36;

/* 退出确认卡片。退出会结算本局，属于"收不回来"的操作，
   所以必须过一次二次确认——单手跑动中误触右上角是很容易发生的。 */
var ASK_X = 296, ASK_Y = 160, ASK_W = 368, ASK_H = 212;

function makeUi(){
  return {
    overlay: 'start',
    btns: [],
    deadT: 0,
    rank: null,
    rankSource: 'local',   // 'cloud' | 'odc' | 'local'
    cloud: null,           // { list, me, sub, total }
    shop: null,
    narr: null,
    style: 'steady',       // 上次选的跑法，局间保留
    mode: 'solo',          // 'solo' | 'duo'，结算页的"再跑一次"跟着它走
    pressId: null,
    pressT: 0,
    rulesOn: true,         // 主菜单左侧规则卷轴是否展开（底部「玩法」可收放）
    T: 0,
    save: null
  };
}

function rr(ctx, x, y, w, h, r){
  r = Math.min(r, Math.min(w, h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx, text, maxW, font){
  ctx.font = font;
  var out = [], cur = '';
  for (var i=0;i<text.length;i++){
    var nx = cur + text.charAt(i);
    if (ctx.measureText(nx).width > maxW && cur.length){
      out.push(cur);
      cur = text.charAt(i);
    } else {
      cur = nx;
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

function ellip(ctx, text, maxW){
  if (ctx.measureText(text).width <= maxW) return text;
  var t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

/* ---------------- 打开各个页面 ---------------- */

/* 主菜单布局常量。绘制与命中共用这一份，改坐标只改这里。
   960×540 竖切成两半：左边卷轴放规则 + 熊猫，右边竖排功能入口，底部一条导航。 */
var HOME = {
  logoX: 46, logoY: 40, logoS: 0.98,
  skinPlate: { x: 476, y: 18, w: 300, h: 38 },
  chiliPlate:{ x: 476, y: 62, w: 438, h: 34 },
  scroll:    { x: 52, y: 158, w: 398, h: 246 },
  panda:     { x: 104, y: 492, s: 1.22 },
  nav:       { x: 476, y: 486, w: 438, h: 42, itemW: 109.5 }
};

function openStart(ui, S){
  ui.overlay = 'start';
  ui.shop = null;
  // 每日挑战的副标题：今天跑过没有、最好多少米，进页面就能看见，
  // 不用点进去才知道"今天是不是新的赛道"
  var today = D.todayStr();
  var dly = (ui.save && ui.save.daily) || null;
  var dsub;
  if (!dly || dly.date !== today) dsub = '今日新赛道 · 辣椒 ×3';
  else if (dly.best > 0) dsub = '今日最好 ' + Math.round(dly.best) + ' 米';
  else dsub = '今日已跑 · 再来一次';

  ui.btns = [
    /* 起跑拆成两个按钮：单人和组队是两套规则，摆在同一个按钮里藏起来没人找得到。
       「一锅汤追你们两个」这句原话并进副标题，不丢。
       版式上这两颗是全场最大的：核心入口必须先被看见。 */
    { id:'start', x:476, y:104, w:214, h:66, label:'单人跑', sub:'独自挑战 · 越跑越烫',
      kind:'mGold', icon:'run', plate:'gold', iconSize:30 },
    { id:'duo',   x:700, y:104, w:214, h:66, label:'搭个伴', sub:'两人同跑 · 一锅汤追两个',
      kind:'mGold', icon:'duo', plate:'gold', iconSize:30 },
    // 每日挑战独占一行：它是"再来一局"的理由，不能跟集市、排行榜挤在一起当普通入口
    { id:'daily', x:476, y:178, w:438, h:56, label:'每日挑战', sub:dsub,
      kind:'mGold', icon:'trophy', plate:'gold', iconSize:26, arrow:true },
    { id:'shop',  x:476, y:242, w:214, h:52, label:'山城集市', sub:'辣椒换装 · 道具',
      kind:'mDark', icon:'shop', iconSize:24 },
    { id:'rank',  x:700, y:242, w:214, h:52, label:'排行榜', sub:'看看谁跑得远',
      kind:'mDark', icon:'rank', iconSize:24 },
    // 山城寻宝：密室逃脱玩法，占整行。用琥珀色和上面的跑酷入口分开——这是另一锅玩法
    { id:'treasure', x:476, y:302, w:438, h:56, label:'山城寻宝 · 密室逃脱',
      sub:'推开十扇门 · 破译保险柜', kind:'mGold', icon:'gift', plate:'amber',
      iconSize:26, arrow:true },
    // 顶栏「更换」：直接进集市，落在皮肤页——和「集市」同一个页面，不新增购买逻辑
    { id:'changeSkin', x:HOME.skinPlate.x + HOME.skinPlate.w + 8, y:HOME.skinPlate.y,
      w:438 - HOME.skinPlate.w - 8, h:HOME.skinPlate.h, label:'更换',
      kind:'mDark', icon:'change', iconSize:18, small:true }
  ];
  // 跑法三选一：改的是同一批参数的不同侧面，不是数值膨胀
  for (var i=0;i<D.STYLES.length;i++){
    ui.btns.push({ id:'style:' + D.STYLES[i].id,
                   x:476 + i * 146, y:382, w:140, h:44,
                   styleId: D.STYLES[i].id });
  }
  /* 底部导航：四项全部落到既有功能，不做空壳入口。
     玩法=收放左侧卷轴（纯界面开关）、成就=集市里的成就墙、语音=原来的语音开关、
     设置=主菜单设置小面板。原来的「语音 开」按钮就收在这一条里，功能一个没少。 */
  var navItems = [
    { id:'navRules', label:'玩法', icon:'book' },
    { id:'navAch',   label:'成就', icon:'medal' },
    { id:'navVoice', label:'语音', icon:'speaker' },
    { id:'navSet',   label:'设置', icon:'gear' }
  ];
  for (var n=0;n<navItems.length;n++){
    ui.btns.push({ id:navItems[n].id, nav:true, icon:navItems[n].icon,
                   label:navItems[n].label,
                   x:HOME.nav.x + n * HOME.nav.itemW, y:HOME.nav.y,
                   w:HOME.nav.itemW, h:HOME.nav.h });
  }
}

/* 主菜单的设置面板：只放"改完马上生效、改坏了也不丢东西"的几项。
   跑动中那个设置面板带「退出本局」，摆在主菜单上是多余的。 */
function openHomeSet(ui, save){
  ui.overlay = 'homeSet';
  /* 高度按"最后一个按钮 + 24px 内边距"收口。原来固定 288，
     按钮只到 358，底下空出 60 多像素，面板看着是歪的。 */
  ui.homeSetCard = { x:316, y:132, w:328, h:250 };
  var voiceOn = !save || save.voiceOn !== false;
  ui.btns = [
    { id:'homeVoice', x:352, y:200, w:256, h:46,
      label:'语音：' + (voiceOn ? '开' : '关'), kind:'ghost' },
    { id:'changeSkin', x:352, y:256, w:256, h:46, label:'更换皮肤', kind:'ghost' },
    { id:'homeRules',  x:352, y:312, w:256, h:46,
      label: ui.rulesOn ? '收起玩法说明' : '展开玩法说明', kind:'ghost' },
    { id:'closeHomeSet', x:602, y:142, w:34, h:34, label:'×', kind:'close', dark:true }
  ];
}

function openOver(ui, S){
  ui.overlay = 'over';
  ui.btns = [
    /* 两排按钮整体上提 14px：语音字幕固定在 P.H-42 起画，
       原来第二排压在 466–510，和字幕（498–530）会叠在一起。 */
    { id:'again', x:360, y:384, w:190, h:52, label:'再跑一次', kind:'primary' },
    { id:'shop',  x:590, y:384, w:190, h:52, label:'山城集市', kind:'ghost' },
    { id:'rank',  x:360, y:448, w:190, h:44, label:'排行榜', kind:'ghost' },
    { id:'home',  x:590, y:448, w:190, h:44, label:'回首页', kind:'ghost' }
  ];
}

function openRank(ui){
  ui.overlay = 'rank';
  /* 卡片右上角的叉。位置与 openDataContext/index.js 里的 CLOSE_* 必须一致：
     真机上开放数据域的画布会盖在按钮之上，叉必须两边都画一份才看得见。 */
  var xb = { id:'closeRankX', x:CLOSE_X, y:CLOSE_Y, w:CLOSE_W, h:CLOSE_H, label:'×', kind:'close' };
  if (ui.rankSource === 'cloud'){
    /* 云榜能改昵称换头像，多两个按钮；三颗按钮等宽居中 */
    ui.btns = [
      { id:'editFace', x:254, y:452, w:140, h:44, label:'换头像', kind:'ghost' },
      { id:'editNick', x:410, y:452, w:140, h:44, label:'改昵称', kind:'ghost' },
      { id:'closeRank', x:566, y:452, w:140, h:44, label:'返回', kind:'ghost' },
      xb
    ];
  } else {
    ui.btns = [{ id:'closeRank', x:400, y:452, w:160, h:44, label:'返回', kind:'ghost' }, xb];
  }
}

/* 商城「道具」页的纵向排布：复活卡独占一条横卡，下面两排 5 列小卡
 * （第一排是原有消耗品，第二排是新增的行头/特效）。三块加起来压到 506，
 * 底下那句操作反馈（P.H-24）还是露得出来。 */
var SHOP_REVIVE = { x:36, y:72, w:888, h:64 };
var SHOP_ITEM_Y = 142, SHOP_ITEM_H = 200;
var SHOP_GOOD_Y = 350, SHOP_GOOD_H = 156;

function buildShopBtns(ui){
  var tab = ui.shop.tab;
  ui.btns = [
    { id:'tab:skin', x:250, y:34, w:130, h:40, label:'换装', kind: tab === 'skin' ? 'primary' : 'ghost' },
    { id:'tab:item', x:396, y:34, w:130, h:40, label:'道具', kind: tab === 'item' ? 'primary' : 'ghost' },
    { id:'tab:ach',  x:542, y:34, w:130, h:40, label:'成就', kind: tab === 'ach' ? 'primary' : 'ghost' },
    { id:'closeShop', x:868, y:34, w:56, h:40, label:'返回', kind:'ghost' }
  ];
  var i;
  if (tab === 'skin'){
    for (i=0;i<D.SKINS.length;i++){
      var s = D.SKINS[i];
      var col = i % 4, row = Math.floor(i / 4);
      ui.btns.push({ id:'skin:' + s.id, x:40 + col * 225, y:94 + row * 208, w:210, h:200, skin:s });
    }
    return;
  }
  if (tab !== 'item') return;

  /* 道具页分两类：消耗品（一次一张）和行头（买断永久）。
   * 复活卡两边都不是——它有每日限购和折扣，单独占一整行，
   * 挤进 168px 的小卡里，价格/库存/角标三行字会打架。 */
  var cons = [], goods = [];
  for (i=0;i<D.SHOP_ITEMS.length;i++){
    var d0 = D.SHOP_ITEMS[i];
    if (d0.id === D.REVIVE.ID) continue;
    if (d0.good) goods.push(d0); else cons.push(d0);
  }
  ui.btns.push({ id:'revive', reviveCard:true,
                 x:SHOP_REVIVE.x, y:SHOP_REVIVE.y, w:SHOP_REVIVE.w, h:SHOP_REVIVE.h });
  /* 消耗品只剩 4 件（复活卡搬去上面那条），4 张卡左对齐会空出一格，
     所以整排按格宽居中——少一件的时候宁可居中，也不要留一个黑洞。 */
  var consX0 = Math.max(36, (P.W - (cons.length * 178 - 10)) / 2);
  /* 强化按钮先入列：hitTest 是正序遍历，谁在前谁优先命中——
   * 强化条压在卡片下沿，如果卡片先入列，点上去永远只会切换开关。 */
  for (i=0;i<cons.length;i++){
    var it0 = cons[i];
    var own0 = (ui.save && ui.save.items[it0.id]) || null;
    if (own0 && own0.n > 0 && (own0.lv || 1) < 2){
      ui.btns.push({ id:'itemup:' + it0.id, upFor: it0,
                     x:consX0 + i * 178 + 8, y:SHOP_ITEM_Y + 166, w:152, h:30 });
    }
  }
  for (i=0;i<cons.length;i++){
    ui.btns.push({ id:'item:' + cons[i].id, item: cons[i],
                   x:consX0 + i * 178, y:SHOP_ITEM_Y, w:168, h:SHOP_ITEM_H });
  }
  for (i=0;i<goods.length;i++){
    ui.btns.push({ id:'good:' + goods[i].id, good: goods[i],
                   x:36 + i * 178, y:SHOP_GOOD_Y, w:168, h:SHOP_GOOD_H });
  }
}

function openShop(ui, save){
  ui.overlay = 'shop';
  ui.save = save;
  ui.shop = { tab: 'skin', msg: null, msgT: 0 };
  buildShopBtns(ui);
}

function shopSay(ui, text){
  if (ui.shop){ ui.shop.msg = text; ui.shop.msgT = 1.8; }
}

/* ---------------- 跑动中的设置 / 退出 ----------------
 * 原来游戏里没有"中途不玩了"的出口：死了才有结算页，活着只能一直跑。
 * 这里补一个出口，但把它做成两步——先开设置，再点退出，再确认一次，
 * 免得跑动中手滑点到右上角就没了这一局。
 */
function openSettings(ui, save){
  ui.overlay = 'settings';
  ui.settingsSave = save || null;
  var voiceOn = !save || save.voiceOn !== false;
  ui.btns = [
    { id:'resume',     x:370, y:196, w:220, h:52, label:'继续跑', kind:'primary' },
    { id:'setVoice',   x:370, y:260, w:220, h:46, label: voiceOn ? '语音：开' : '语音：关', kind:'ghost' },
    { id:'exitAsk',    x:370, y:318, w:220, h:46, label:'退出本局', kind:'danger' },
    { id:'closeSettings', x:SET_CLOSE_X, y:SET_CLOSE_Y, w:SET_CLOSE_W, h:SET_CLOSE_H, label:'×', kind:'close' }
  ];
}

function openExitConfirm(ui){
  ui.overlay = 'exitAsk';
  ui.btns = [
    { id:'exitNo',  x:322, y:310, w:150, h:48, label:'再跑一会儿', kind:'ghost' },
    { id:'exitYes', x:488, y:310, w:150, h:48, label:'确定退出',   kind:'danger' }
  ];
}

/* ---------------- 绘制工具 ---------------- */

function drawBtn(ctx, b, ui, S){
  // 没有 label 的是自绘按钮（比如开场的跑法卡片），这里不能替它画壳子
  if (!b.label) return;
  var pressed = ui.pressId === b.id && ui.pressT > 0;
  var dy = pressed ? 2 : 0;

  /* 主菜单的两套金浮雕按钮。走 home_art 的 goldPlate：
     外阴影 + 竖渐变 + 金属高光 + 双道压边，按下时整体下沉 2px。 */
  if (b.kind === 'mGold' || b.kind === 'mDark'){
    ART.setCtx(ctx);
    var plate = b.kind === 'mGold' ? (b.plate || 'gold') : 'dark';
    var rad = b.small ? 10 : 12;
    ART.goldPlate(b.x, b.y, b.w, b.h, rad, plate, pressed, false);

    var onDark = (plate === 'dark');
    var ix = b.x + (b.sub ? 22 : 18);
    var tx = ix + (b.icon ? (b.iconSize || 24) + 14 : 0);
    if (b.icon) ART.drawIcon(b.icon, ix + (b.iconSize || 24) / 2, b.y + dy + b.h / 2,
                             b.iconSize || 24, onDark ? '#F0D98A' : '#6B4A12');

    ctx.textAlign = 'left';
    var cy = b.y + dy + b.h / 2;
    if (b.sub){
      ctx.fillStyle = onDark ? '#F7EFE0' : '#3A2A0C';
      ctx.font = (b.small ? '800 14px ' : '800 20px ') + FONT;
      ctx.fillText(b.label, tx, cy - 3);
      ctx.fillStyle = onDark ? 'rgba(240,217,138,.62)' : 'rgba(58,42,12,.68)';
      ctx.font = '600 10.5px ' + FONT;
      // 副标题超宽时截断，宁可少一个字也不要压到箭头和边框上
      ctx.fillText(ellip(ctx, b.sub, b.w - (tx - b.x) - (b.arrow ? 46 : 20)), tx, cy + 14);
    } else {
      ctx.fillStyle = onDark ? '#F7EFE0' : '#3A2A0C';
      ctx.font = (b.icon ? '800 17px ' : '800 19px ') + FONT;
      ctx.fillText(b.label, tx, cy + 6);
    }

    // 右侧指示箭头：告诉玩家"这一格点进去还有东西"
    if (b.arrow){
      ctx.strokeStyle = onDark ? 'rgba(240,217,138,.72)' : 'rgba(90,60,16,.62)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var ax = b.x + b.w - 26, ay = b.y + dy + b.h / 2;
      ctx.beginPath();
      ctx.moveTo(ax - 3, ay - 6); ctx.lineTo(ax + 3, ay); ctx.lineTo(ax - 3, ay + 6);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.textAlign = 'left';
    return;
  }

  /* 底部导航：一条半透明木条上的四个图标位，选中的那格抬起并发光。
     「语音」格直接反映开关状态，和原来那个独立的语音按钮是同一件事。 */
  if (b.nav){
    var voiceOff = b.id === 'navVoice' && ui.save && ui.save.voiceOn === false;
    var act = (b.id === 'navRules' && ui.rulesOn) || voiceOff;
    ART.setCtx(ctx);
    ART.goldPlate(b.x + 3, b.y, b.w - 6, b.h, 10, act ? 'amber' : 'dark', pressed, false);
    var ic = act ? '#4A2E08' : '#F0D98A';
    var iconName = b.id === 'navVoice' ? (voiceOff ? 'mute' : 'speaker') : b.icon;
    ART.drawIcon(iconName, b.x + b.w / 2, b.y + dy + 15, 19, ic);
    ctx.textAlign = 'center';
    ctx.fillStyle = act ? '#4A2E08' : 'rgba(247,239,224,.86)';
    ctx.font = '700 10.5px ' + FONT;
    ctx.fillText(b.label, b.x + b.w / 2, b.y + dy + 34);
    ctx.textAlign = 'left';
    return;
  }

  if (b.kind === 'primary'){
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    rr(ctx, b.x + 2, b.y + 4, b.w, b.h, 12); ctx.fill();
    var g = ctx.createLinearGradient(0, b.y + dy, 0, b.y + dy + b.h);
    g.addColorStop(0, '#F5DE96');
    g.addColorStop(1, '#DDB85C');
    ctx.fillStyle = g;
    rr(ctx, b.x, b.y + dy, b.w, b.h, 12); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    rr(ctx, b.x + 3, b.y + dy + 3, b.w - 6, b.h * 0.42, 9); ctx.fill();

    ctx.textAlign = 'center';
    if (b.sub){
      // 带副标题的按钮（每日挑战）：主标题上移、副标题压在下面一行，
      // 这样"今日新赛道 · 辣椒 ×3"不用点进去就能看见
      ctx.fillStyle = INK;
      ctx.font = '700 19px ' + FONT;
      ctx.fillText(b.label, b.x + b.w/2, b.y + dy + b.h/2 - 2);
      ctx.fillStyle = 'rgba(58,42,12,.66)';
      ctx.font = '600 11px ' + FONT;
      ctx.fillText(b.sub, b.x + b.w/2, b.y + dy + b.h/2 + 16);
    } else {
      ctx.fillStyle = INK;
      ctx.font = '700 20px ' + FONT;
      ctx.fillText(b.label, b.x + b.w/2, b.y + dy + b.h/2 + 7);
    }
    ctx.textAlign = 'left';
  } else if (b.kind === 'close'){
    /* 卡片右上角的叉压的不是同一种底：浅色卡片要用深色叉，
       深色卡片要用浅色叉。原来一套配色通吃，放暗卡上等于隐形——
       这就是「找不到关闭」的根源，两套都留着按 b.dark 分。 */
    if (b.dark){
      ctx.fillStyle = 'rgba(240,217,138,.10)';
      rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.fill();
      ctx.strokeStyle = 'rgba(240,217,138,.46)';
      ctx.lineWidth = 1.6;
      rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.stroke();
      ctx.fillStyle = '#F5DFA0';
    } else {
      ctx.fillStyle = 'rgba(42,38,34,.06)';
      rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.fill();
      ctx.strokeStyle = 'rgba(42,38,34,.24)';
      ctx.lineWidth = 1.4;
      rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.stroke();
      ctx.fillStyle = INK;
    }

    ctx.font = '700 24px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('×', b.x + b.w/2, b.y + dy + b.h/2 + 8.5);
    ctx.textAlign = 'left';
  } else if (b.kind === 'danger'){
    /* 退出这类"收不回来"的操作给红色，跟旁边的浅色按钮拉开距离，
       避免在暗背景上一整排按钮长得一模一样、点错。 */
    var dg = ctx.createLinearGradient(0, b.y + dy, 0, b.y + dy + b.h);
    dg.addColorStop(0, '#E05A3E');
    dg.addColorStop(1, '#B93220');
    ctx.fillStyle = dg;
    rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(255,226,206,.34)';
    ctx.lineWidth = 1.2;
    rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.stroke();

    ctx.fillStyle = '#FFF3E6';
    ctx.font = '700 15px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w/2, b.y + dy + b.h/2 + 5.5);
    ctx.textAlign = 'left';
  } else if (b.kind === 'ghost'){
    // 这些按钮永远压在暗掉的游戏画面上，必须用浅色，不然等于隐形
    ctx.fillStyle = 'rgba(244,239,228,.14)';
    rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(244,239,228,.46)';
    ctx.lineWidth = 1.5;
    rr(ctx, b.x, b.y + dy, b.w, b.h, 11); ctx.stroke();

    ctx.fillStyle = CREAM;
    ctx.font = '600 15px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w/2, b.y + dy + b.h/2 + 5.5);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = 'rgba(244,239,228,.66)';
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w/2, b.y + dy + b.h/2 + 5);
    ctx.textAlign = 'left';
  }
}

function card(ctx, x, y, w, h){
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  rr(ctx, x + 3, y + 6, w, h, 20); ctx.fill();
  ctx.fillStyle = CARD;
  rr(ctx, x, y, w, h, 20); ctx.fill();
  var hl = ctx.createLinearGradient(0, y, 0, y + 58);
  hl.addColorStop(0, 'rgba(255,255,255,.72)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  rr(ctx, x + 2, y + 2, w - 4, 58, 18); ctx.fill();
}

function dim(ctx, a){
  ctx.fillStyle = 'rgba(18,14,12,' + a + ')';
  ctx.fillRect(0, 0, P.W, P.H);
}

/* 漆金深底卡：结算这类"要压住游戏画面"的卡片用它。
   和寻宝、畅游的弹窗同一套材质（深棕漆 + 金框 + 四角铜扣）。 */
function darkCard(ctx, x, y, w, h, r){
  r = r || 20;
  ctx.fillStyle = 'rgba(0,0,0,.46)';
  rr(ctx, x + 2, y + 7, w, h, r); ctx.fill();
  var g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(48,33,20,.98)');
  g.addColorStop(0.55, 'rgba(26,18,12,.98)');
  g.addColorStop(1, 'rgba(12,9,6,.99)');
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();

  var hl = ctx.createLinearGradient(0, y, 0, y + h * 0.34);
  hl.addColorStop(0, 'rgba(255,238,196,.14)');
  hl.addColorStop(1, 'rgba(255,238,196,0)');
  rr(ctx, x + 1.5, y + 1.5, w - 3, h * 0.34, r); ctx.fillStyle = hl; ctx.fill();

  ctx.strokeStyle = 'rgba(240,217,138,.68)';
  ctx.lineWidth = 1.7;
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.stroke();
  ctx.strokeStyle = 'rgba(240,217,138,.16)';
  ctx.lineWidth = 1;
  rr(ctx, x + 6, y + 6, w - 12, h - 12, Math.max(4, r - 4)); ctx.stroke();

  // 四角铜扣
  var ins = 12, rad = 2.8;
  var pts = [[x+ins,y+ins],[x+w-ins,y+ins],[x+ins,y+h-ins],[x+w-ins,y+h-ins]];
  for (var i=0;i<4;i++){
    var sg = ctx.createRadialGradient(pts[i][0]-1, pts[i][1]-1, 0.6, pts[i][0], pts[i][1], rad);
    sg.addColorStop(0, '#FFE9B0'); sg.addColorStop(0.6, '#C89A48'); sg.addColorStop(1, '#6B4A12');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], rad, 0, Math.PI*2); ctx.fill();
  }
}

/* ---------------- 开场 ---------------- */

/* 渲染倍率：和 run_draw 里同一个算法。离屏烘焙要按物理像素画，
   否则背景会被放大一倍、边缘发虚。 */
function renderScale(ctx){
  try {
    return Math.min(2, Math.max(1, Math.min(ctx.canvas.width / P.W, ctx.canvas.height / P.H)));
  } catch (e){ return 1; }
}

function drawStart(ctx, S, ui){
  /* 整张山城夜景背景：洪崖洞、千厮门大桥、轻轨穿楼、两江、
     索道与灯笼是每帧的轻量动态层，剩下全部烘焙一次。 */
  ART.setCtx(ctx);
  ART.paintMenuBackground(ctx, P.W, P.H, ui.T, renderScale(ctx));

  /* 调试开关：只看背景，用来核对洪崖洞/桥/索道的位置和界面留白。
     正常游玩时 ui.__bgOnly 永远是 undefined，这一行等于不存在。 */
  if (ui.__bgOnly){ ctx.textAlign = 'left'; return; }

  // 左上：书法 LOGO + 印章
  ART.drawLogo(HOME.logoX, HOME.logoY, HOME.logoS, ui.T);

  // 顶部：当前皮肤 / 辣椒余额 / 历史最好
  drawHomeStatus(ctx, ui);

  // 左侧：规则卷轴（底部导航的「玩法」可收放，收起后按钮原位不动）
  if (ui.rulesOn) drawRulesScroll(ctx, ui);

  // 左下：抱着火锅的熊猫
  ART.drawPanda(HOME.panda.x, HOME.panda.y, HOME.panda.s, ui.T);

  /* 核心入口先给一圈暖光：单人和组队那一排是玩家真正要按的地方，
     后面几排是"顺便看看"的，用光把它们分成两层。 */
  var coreGlow = ctx.createRadialGradient(695, 137, 20, 695, 137, 250);
  coreGlow.addColorStop(0, 'rgba(232,160,60,.20)');
  coreGlow.addColorStop(0.55, 'rgba(216,84,42,.07)');
  coreGlow.addColorStop(1, 'rgba(232,160,60,0)');
  ctx.fillStyle = coreGlow;
  ctx.fillRect(430, 76, 540, 150);

  /* 跑法小标题：上一张卡片到 y=358 结束，标题原来写在 368，
     字形顶端正好顶在卡底边上，看起来像被压掉半个字。
     压到 375，上下各留 6px，再收一档字号。 */
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(240,217,138,.72)';
  ctx.font = '700 11px ' + FONT;
  ctx.fillText('选个跑法', 480, 375);
  ctx.strokeStyle = 'rgba(240,217,138,.22)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(541, 376); ctx.lineTo(914, 376); ctx.stroke();

  drawStylePicker(ctx, S, ui);

  for (var b=0;b<ui.btns.length;b++) drawBtn(ctx, ui.btns[b], ui, S);

  ctx.textAlign = 'left';
}

/* 跑法三选一：同一套参数的不同偏重，让每局的起手不一样。
   命中矩形由 openStart 写进 ui.btns，这里按同一份坐标画。 */
function drawStylePicker(ctx, S, ui){
  var curStyle = (S && S.style) || ui.style || 'steady';
  for (var i=0;i<ui.btns.length;i++){
    var b = ui.btns[i];
    if (!b.styleId) continue;
    var on = b.styleId === curStyle;
    var pressed = ui.pressId === b.id && ui.pressT > 0;
    var dy = pressed ? 2 : 0;

    ART.setCtx(ctx);
    ART.goldPlate(b.x, b.y, b.w, b.h, 10, on ? 'amber' : 'dark', pressed, false);

    var sty = null;
    for (var k=0;k<D.STYLES.length;k++) if (D.STYLES[k].id === b.styleId) sty = D.STYLES[k];
    if (!sty) continue;

    ctx.textAlign = 'center';
    ctx.fillStyle = on ? '#42280A' : '#F7EFE0';
    ctx.font = '800 14px ' + FONT;
    ctx.fillText(sty.name, b.x + b.w / 2, b.y + dy + 20);
    ctx.fillStyle = on ? 'rgba(66,40,10,.72)' : 'rgba(240,217,138,.60)';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText(sty.tag, b.x + b.w / 2, b.y + dy + 35);

    // 选中态右上角点一颗小灯，一眼看出当前是哪个
    if (on){
      ctx.fillStyle = 'rgba(255,250,220,.92)';
      ctx.beginPath();
      ctx.arc(b.x + b.w - 10, b.y + dy + 10, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.textAlign = 'left';
}

/* 顶部状态条：皮肤胶囊 + 更换，下面一条辣椒/最佳。
   两处都压在夜景上，所以用深木色底板打底，字才读得清。 */
function drawHomeStatus(ctx, ui){
  var save = ui.save;
  var sp = HOME.skinPlate;
  var cp = HOME.chiliPlate;

  ART.setCtx(ctx);
  ART.statusPlate(sp.x, sp.y, sp.w, sp.h, sp.h / 2);
  ART.statusPlate(cp.x, cp.y, cp.w, cp.h, cp.h / 2);

  var cur = save ? D.skinById(save.equipped) : D.skinById('cq');

  /* 皮肤缩略图：直接复用跑动里画角色的那一套，不另画一个小人，
     两处长得一样才像同一个角色。 */
  if (cur && R.drawSkinAvatar){
    ctx.save();
    ctx.translate(sp.x + 27, sp.y + sp.h / 2 - 3);
    ctx.scale(0.30, 0.30);
    try { R.drawSkinAvatar(cur, 0, 0, 1); } catch (e){}
    ctx.restore();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(247,239,224,.52)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText('当前皮肤', sp.x + 50, sp.y + 15);
  ctx.fillStyle = '#F0D98A';
  ctx.font = '800 14px ' + FONT;
  ctx.fillText(cur ? cur.name : '重庆妹儿', sp.x + 50, sp.y + 31);

  // 辣椒 = 钱。图标画在左边，数字跟着它走。
  ART.drawIcon('chili', cp.x + 22, cp.y + cp.h / 2, 19, '#E8543A');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F0D98A';
  ctx.font = '800 15px ' + FONT;
  ctx.fillText('× ' + (save ? save.peppers : 0), cp.x + 38, cp.y + cp.h / 2 + 5);

  if (save){
    // 分隔竖线 + 历史最好：主菜单就能看到自己的目标，不用点进排行榜
    ctx.strokeStyle = 'rgba(240,217,138,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cp.x + 116, cp.y + 8);
    ctx.lineTo(cp.x + 116, cp.y + cp.h - 8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(247,239,224,.72)';
    ctx.font = '600 12px ' + FONT;
    ctx.fillText('最佳 ' + Math.round(save.best || 0) + ' 米', cp.x + 128, cp.y + cp.h / 2 + 4);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(247,239,224,.46)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText('辣椒就是钱 · 跑得越远攒得越多', cp.x + cp.w - 16, cp.y + cp.h / 2 + 3.5);
  ctx.textAlign = 'left';
}

/* 左侧规则卷轴。原文案一字不改，只是换了载体：
   仿古纸、金边、木轴，标题前加一枚书册图标。 */
function drawRulesScroll(ctx, ui){
  var sc = HOME.scroll;
  ART.setCtx(ctx);
  ART.scrollPanel(sc.x, sc.y, sc.w, sc.h);

  var ix = sc.x + 22, iw = sc.w - 44;

  // 标题
  ART.drawIcon('book', ix + 9, sc.y + 26, 18, '#8A6420');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B4A12';
  ctx.font = '800 16px ' + FONT;
  ctx.fillText('游戏规则', ix + 24, sc.y + 32);

  ctx.strokeStyle = 'rgba(176,132,52,.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ix, sc.y + 44);
  ctx.lineTo(ix + iw, sc.y + 44);
  ctx.stroke();

  /* 规则正文。k:'hot' 的两句是「没有血条」那条核心提示，
     朱红加粗居中——整套玩法就靠这两句立住。 */
  var rules = [
    { t: '锅开了，红汤在身后涨——就追在你脚跟后面。', k: 'n' },
    { t: '看头顶的箭头：↑ 单跳，⇈ 连跳两下，↓ 滑铲钻过梁下。', k: 'n' },
    { t: '—— 没有血条。', k: 'hot' },
    { t: '屏幕下缘的汤涨多高，你就有多危险。', k: 'hot' },
    { t: '路上摆的是宝箱——开出辣椒或道具，辣椒是钱，拿去集市换装。', k: 'n' },
    { t: '跑道没有终点，越远越烫。', k: 'n' }
  ];

  var y = sc.y + 62;
  for (var i=0;i<rules.length;i++){
    var rl = rules[i];
    var hot = rl.k === 'hot';
    ctx.font = (hot ? '800 13px ' : '400 12px ') + FONT;
    ctx.fillStyle = hot ? RED : '#4A3A28';
    ctx.textAlign = hot ? 'center' : 'left';
    var lines = wrap(ctx, rl.t, iw - 2, (hot ? '800 13px ' : '400 12px ') + FONT);
    for (var j=0;j<lines.length;j++){
      ctx.fillText(lines[j], hot ? ix + iw / 2 : ix, y);
      y += 19;
    }
    y += hot ? 5 : 4;
  }

  /* 操作图例：压在卷轴下沿，和正文之间留一道细线隔开 */
  var ly = sc.y + sc.h - 54;
  ctx.fillStyle = 'rgba(120,88,44,.10)';
  rr(ctx, ix, ly, iw, 34, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(176,132,52,.26)';
  ctx.lineWidth = 1;
  rr(ctx, ix, ly, iw, 34, 9); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#7A5A2E';
  ctx.font = '700 10.5px ' + FONT;
  /* 浏览器里没有触摸时（电脑），提示改成键盘；小程序里 __TOUCH 是 undefined，
     按触摸处理，所以真机文案不变。 */
  if (typeof wx !== 'undefined' && wx.__TOUCH === false){
    ctx.fillText('↑ / W = 跳（空中再按 = 二段跳）　↓ / S = 滑铲', ix + iw / 2, ly + 21);
  } else {
    ctx.fillText('上滑或「跳」键 = 跳 · 下滑或「铲」键 = 滑铲', ix + iw / 2, ly + 21);
  }
  ctx.textAlign = 'left';
}

/* 主菜单设置小面板：压暗背景 + 深色卡，按钮一律深底金字 */
function drawHomeSet(ctx, S, ui){
  drawStart(ctx, S, ui);

  /* 背景里还摊着一整卷亮米色的玩法说明，0.62 压不住它，
     两个面板会并排抢注意力。压到 0.74，规则卷轴退成底纹。 */
  ctx.fillStyle = 'rgba(8,6,14,.74)';
  ctx.fillRect(0, 0, P.W, P.H);

  var cd = ui.homeSetCard || { x: 316, y: 132, w: 328, h: 250 };
  ctx.fillStyle = 'rgba(0,0,0,.42)';
  rr(ctx, cd.x + 2, cd.y + 6, cd.w, cd.h, 18); ctx.fill();
  var g = ctx.createLinearGradient(0, cd.y, 0, cd.y + cd.h);
  g.addColorStop(0, 'rgba(48,32,22,.97)');
  g.addColorStop(1, 'rgba(22,14,10,.98)');
  ctx.fillStyle = g;
  rr(ctx, cd.x, cd.y, cd.w, cd.h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(240,217,138,.46)';
  ctx.lineWidth = 1.4;
  rr(ctx, cd.x, cd.y, cd.w, cd.h, 18); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F0D98A';
  ctx.font = '800 18px ' + FONT;
  ctx.fillText('设 置', cd.x + cd.w / 2, cd.y + 40);
  ctx.fillStyle = 'rgba(247,239,224,.42)';
  ctx.font = '600 10.5px ' + FONT;
  ctx.fillText('改完立刻生效，不影响存档', cd.x + cd.w / 2, cd.y + 58);
  ctx.textAlign = 'left';

  for (var i=0;i<ui.btns.length;i++) drawBtn(ctx, ui.btns[i], ui, S);
}

/* ---------------- 结算 ---------------- */

function drawOver(ctx, S, ui){
  dim(ctx, 0.70);

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(244,239,228,.55)';
  ctx.font = '600 13px ' + FONT;
  ctx.fillText(ui.overLine || D.LINES.over[0], P.W/2, 78);

  // 结算卡：漆金深底，和寻宝弹窗同一套材质
  darkCard(ctx, 280, 100, 400, 272, 20);

  ctx.fillStyle = 'rgba(244,239,228,.50)';
  ctx.font = '600 12px ' + FONT;
  ctx.fillText('本局得分', P.W/2, 140);

  ctx.fillStyle = '#FFE9B0';
  ctx.font = '800 58px ' + FONT;
  ctx.fillText(String(S.score), P.W/2, 196);

  if (S.score >= S.best && S.score > 0){
    /* 新纪录：一枚朱红小印压在分数右侧，比一行红字更有"盖了章"的仪式感 */
    ctx.save();
    ctx.translate(P.W/2 + 116, 172);
    ctx.rotate(-0.12);
    ctx.fillStyle = 'rgba(214,74,48,.94)';
    rr(ctx, -32, -11, 64, 23, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,232,208,.62)'; ctx.lineWidth = 1;
    rr(ctx, -32, -11, 64, 23, 5); ctx.stroke();
    ctx.fillStyle = '#FFF3E6';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('新纪录', 0, 4.5);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,211,106,.72)';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText('刷新了自己的最好成绩', P.W/2, 220);
  } else {
    // 比"最佳 1200"更具体：差多少分，一眼知道离目标多远
    var need = Math.max(0, Math.round(S.best - S.score));
    ctx.fillStyle = 'rgba(244,239,228,.44)';
    ctx.font = '600 12px ' + FONT;
    ctx.fillText('最佳 ' + S.best + ' · 还差 ' + need + ' 分', P.W/2, 220);
  }

  // 三项数据：中间用细竖线隔开，读起来像票据上的三栏
  var items = [
    ['跑了', Math.floor(S.dist) + ' 米'],
    ['辣椒币', '+' + (S.chili || 0)],
    ['复活', (S.revivesLeft || 0) + ' 次剩余']
  ];
  for (var i=0;i<items.length;i++){
    var cx = P.W/2 + (i - 1) * 118;
    ctx.fillStyle = 'rgba(244,239,228,.40)';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText(items[i][0], cx, 258);
    ctx.fillStyle = CREAM;
    ctx.font = '700 15px ' + FONT;
    ctx.fillText(items[i][1], cx, 280);
    if (i < 2){
      ctx.strokeStyle = 'rgba(240,217,138,.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx + 59, 250); ctx.lineTo(cx + 59, 284); ctx.stroke();
    }
  }

  // 本局入账的辣椒。每日挑战是三倍，这里要把倍率写出来，
  // 否则玩家只会觉得"今天运气好"，学不到"每日挑战值得跑"。
  if (S.chili > 0){
    var gain = (S.chiliGained != null) ? S.chiliGained : S.chili;
    var mult = (ui.mode === 'daily') ? '（×' + D.ECON.DAILY_MULT + ' 每日挑战）' : '';
    var txt = '+' + gain + ' 辣椒' + mult + ' 已入袋';
    ctx.font = '700 13px ' + FONT;
    var tw = ctx.measureText(txt).width;
    var pw = tw + 58, px = P.W/2 - pw/2;
    rr(ctx, px, 300, pw, 26, 13);
    ctx.fillStyle = 'rgba(240,217,138,.14)'; ctx.fill();
    ctx.strokeStyle = 'rgba(240,217,138,.44)'; ctx.lineWidth = 1;
    rr(ctx, px, 300, pw, 26, 13); ctx.stroke();
    R.drawChiliCoin(px + 19, 313, 0.95);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFD36A';
    ctx.fillText(txt, px + 36, 318);
    ctx.textAlign = 'center';
  }

  // 组队结算：两个人的成绩都要报出来，一个人跑多远不算数
  if (S.duo && S.duo.on){
    var md = Math.round(S.duo.mateDist || 0);
    var pd = Math.floor(S.dist);
    var lo = Math.min(md, pd);
    ctx.fillStyle = 'rgba(244,239,228,.46)';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText('搭个伴 · ' + S.duo.name + ' 跑了 ' + md + ' 米 · 队友挨烫 ' + (S.duo.mateHits || 0) + ' 次', P.W/2, 344);
    ctx.fillStyle = '#7EE0B8';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('队伍成绩看慢的那个：' + lo + ' 米', P.W/2, 362);
  } else if (ui.mode === 'daily'){
    // 每日挑战刚跑完：报今天的最好成绩，刷新了要说出来
    ctx.fillStyle = '#7EE0B8';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('每日挑战 ✓ 今日最好 ' + Math.round(S.dailyBest || S.dist || 0) + ' 米'
                 + (S.dailyNew ? ' · 刷新' : ''), P.W/2, 344);
    ctx.fillStyle = 'rgba(244,239,228,.40)';
    ctx.font = '600 10.5px ' + FONT;
    ctx.fillText('同一条赛道，明天换新的', P.W/2, 362);
  } else {
    // 普通局：把"今天还有件事没做"摆在眼前，这是复玩最便宜的钩子
    var dly = ui.save && ui.save.daily;
    var done = !!(dly && dly.date === D.todayStr());
    ctx.fillStyle = done ? '#7EE0B8' : 'rgba(244,239,228,.44)';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText(done
      ? ('今日挑战已完成 · 最好 ' + Math.round(dly.best || 0) + ' 米')
      : '今日挑战还没跑 · 回首页试试，辣椒三倍', P.W/2, 344);
  }

  // 新解锁的成就：只报数量 + 第一个名字，全列出来会把卡片塞爆
  if (S.achNew && S.achNew.length){
    ctx.fillStyle = '#E8B85C';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('成就解锁 ' + S.achNew.length + ' 个 · '
                 + S.achNew[0].name + (S.achNew.length > 1 ? ' 等' : ''), P.W/2, 386);
  }

  for (var b=0;b<ui.btns.length;b++) drawBtn(ctx, ui.btns[b], ui, S);
  ctx.textAlign = 'left';
}

/* ---------------- 排行榜 ---------------- */

function drawRank(ctx, S, ui){
  if (ui.rankSource === 'cloud'){ drawRankCloud(ctx, S, ui); return; }
  if (ui.useOdc){ drawRankButtons(ctx, S, ui); return; }

  dim(ctx, 0.72);
  card(ctx, 240, 40, 480, 396);

  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 22px ' + FONT;
  ctx.fillText('排行榜', P.W/2, 86);

  ctx.fillStyle = INK3;
  ctx.font = '600 11px ' + FONT;
  ctx.fillText(ui.rank && ui.rank.sub ? ui.rank.sub : '好友榜', P.W/2, 108);

  var list = (ui.rank && ui.rank.list) || [];

  if (!list.length){
    ctx.fillStyle = INK3;
    ctx.font = '400 13px ' + FONT;
    ctx.fillText('还没有人上榜', P.W/2, 250);
    ctx.font = '400 12px ' + FONT;
    ctx.fillText('跑一局，你就是第一个', P.W/2, 276);
  } else {
    for (var i=0;i<Math.min(7, list.length);i++){
      var it = list[i];
      var y = 152 + i * 38;
      var me = !!it.me;

      if (me){
        ctx.fillStyle = 'rgba(240,217,138,.32)';
        rr(ctx, 262, y - 21, 436, 34, 8); ctx.fill();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = i < 3 ? '#C58A2B' : INK3;
      ctx.font = '700 14px ' + FONT;
      ctx.fillText(String(i + 1), 282, y);

      ctx.textAlign = 'left';
      ctx.fillStyle = INK;
      ctx.font = (me ? '700 14px ' : '600 14px ') + FONT;
      ctx.fillText(ellip(ctx, it.name || '玩家', 200), 306, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = me ? RED : INK2;
      ctx.font = '700 15px ' + FONT;
      ctx.fillText(String(it.score), 686, y);
      ctx.textAlign = 'left';
    }
  }

  for (var b=0;b<ui.btns.length;b++) drawBtn(ctx, ui.btns[b], ui, S);
  ctx.textAlign = 'left';
}

/* 全服榜（云开发）：头像用内置六款，昵称玩家自取。
   卡片几何与本地榜、开放数据域完全一致，切换来源时不会跳版。 */
function drawRankCloud(ctx, S, ui){
  var c = ui.cloud || { list: [], me: null, sub: '', total: 0 };

  dim(ctx, 0.72);
  card(ctx, 240, 40, 480, 396);

  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 22px ' + FONT;
  ctx.fillText('全服榜', P.W/2, 86);

  ctx.fillStyle = INK3;
  ctx.font = '600 11px ' + FONT;
  ctx.fillText(c.sub || '全服最高分 · 实时更新', P.W/2, 108);

  /* 操作反馈（改昵称 / 换头像）只在页面上闪 1.8 秒 */
  if (c.msg && c.msgT > 0){
    ctx.fillStyle = '#C58A2B';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText(c.msg, P.W/2, 124);
  }

  var list = c.list || [];

  if (!list.length){
    ctx.fillStyle = INK3;
    ctx.font = '400 13px ' + FONT;
    ctx.fillText('还没有人上榜', P.W/2, 250);
    ctx.font = '400 12px ' + FONT;
    ctx.fillText('跑一局，你就是全服第一个', P.W/2, 276);
  } else {
    for (var i=0;i<Math.min(7, list.length);i++){
      var it = list[i];
      var y = 152 + i * 38;

      if (it.me){
        ctx.fillStyle = 'rgba(240,217,138,.32)';
        rr(ctx, 262, y - 21, 436, 34, 8); ctx.fill();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = i < 3 ? '#C58A2B' : INK3;
      ctx.font = '700 14px ' + FONT;
      ctx.fillText(String(i + 1), 282, y);

      R.drawFaceIcon(it.face || 'chili', 312, y - 5, 12);

      ctx.textAlign = 'left';
      ctx.fillStyle = INK;
      ctx.font = (it.me ? '700 14px ' : '600 14px ') + FONT;
      ctx.fillText(ellip(ctx, it.nick || '玩家', 180), 336, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = it.me ? RED : INK2;
      ctx.font = '700 15px ' + FONT;
      ctx.fillText(String(it.best || 0), 686, y);
      ctx.textAlign = 'left';
    }

    /* 自己不在前七名时单独报一句，别让人以为没上榜 */
    if (c.me && c.me.rank > 7){
      ctx.textAlign = 'center';
      ctx.fillStyle = INK3;
      ctx.font = '600 11px ' + FONT;
      ctx.fillText('我的排名 #' + c.me.rank + ' · 最高 ' + c.me.best + ' 分', P.W/2, 414);
      ctx.textAlign = 'left';
    }
  }

  for (var b=0;b<ui.btns.length;b++) drawBtn(ctx, ui.btns[b], ui, S);
  ctx.textAlign = 'left';
}

/* 开放数据域自己画整页榜单时，主域只把按钮补上去
   （开放数据域收不到触摸，按钮必须留在主域）。
   右上角那个叉例外：它压在卡片上，开放数据域会连着卡片一起画，
   主域再画一遍就成了重影，所以这里跳过。 */
function drawRankButtons(ctx, S, ui){
  for (var b=0;b<ui.btns.length;b++){
    if (ui.btns[b].id === 'closeRankX') continue;
    drawBtn(ctx, ui.btns[b], ui, S);
  }
}

/* ---------------- 商城 ---------------- */

function drawShop(ctx, S, ui){
  /* 0.62 时背景的楼和"烫起走"LOGO 会从卡片缝里透出来，
     在卡片中间读成一串多余的字。压到 0.74，城市还在，字退到后面去。 */
  dim(ctx, 0.74);
  var sh = ui.shop;
  var save = ui.save || { peppers:0, skins:[], equipped:'cq', items:{} };

  // 标题与余额
  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = '800 24px ' + FONT;
  ctx.fillText('山城集市', 60, 62);
  ctx.fillStyle = 'rgba(244,239,228,.5)';
  ctx.font = '600 11px ' + FONT;
  ctx.fillText(sh.tab === 'skin' ? '用辣椒换一身重庆行头'
    : (sh.tab === 'ach' ? '跑出来的记号，三十件'
                        : '开局道具用一张少一张 · 下面的行头买了就一直在'), 60, 82);

  // 余额放在 tab 与返回按钮之间的空档里，别和返回按钮叠
  R.drawChiliCoin(P.W - 260, 52, 1.35);
  ctx.fillStyle = GOLD;
  ctx.font = '700 19px ' + FONT;
  ctx.fillText('× ' + save.peppers, P.W - 242, 58);

  // 顶栏按钮先画，卡片区域再画（卡片要盖在下面的场景上）
  for (var b=0;b<ui.btns.length;b++){
    var bb = ui.btns[b];
    // 卡片走 drawSkinCard / drawItemCard / drawReviveCard / drawGoodCard
    if (bb.skin || bb.item || bb.good || bb.reviveCard) continue;
    drawBtn(ctx, bb, ui, S);
  }

  if (sh.tab === 'skin'){
    for (var i=0;i<ui.btns.length;i++){
      if (ui.btns[i].skin) drawSkinCard(ctx, ui.btns[i], save);
    }
  } else if (sh.tab === 'ach'){
    drawAchGrid(ctx, save);
  } else {
    for (var j=0;j<ui.btns.length;j++){
      var bt = ui.btns[j];
      if (bt.item) drawItemCard(ctx, bt, save);
      else if (bt.reviveCard) drawReviveCard(ctx, bt, save, S, ui.T);
      else if (bt.good) drawGoodCard(ctx, bt, save, ui.T);
    }
  }

  // 操作反馈
  if (sh.msg && sh.msgT > 0){
    var a = Math.min(1, sh.msgT / 0.35);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '700 15px ' + FONT;
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillText(sh.msg, P.W/2 + 1, P.H - 24 + 1);
    ctx.fillStyle = GOLD;
    ctx.fillText(sh.msg, P.W/2, P.H - 24);
    ctx.globalAlpha = 1;
  }

  ctx.textAlign = 'left';
}

function drawSkinCard(ctx, b, save){
  var s = b.skin;
  var owned = save.skins.indexOf(s.id) >= 0;
  var equipped = save.equipped === s.id;
  var afford = save.peppers >= s.price;

  var x = b.x, y = b.y, w = b.w, h = b.h;

  // 卡底要够实：后面是游戏画面，太透会把小人糊掉
  ctx.fillStyle = equipped ? 'rgba(44,34,18,.90)' : 'rgba(24,20,18,.82)';
  rr(ctx, x, y, w, h, 14); ctx.fill();

  /* 展示底座：一团暖光 + 一道弧形台面。小人不再是"贴在卡上"，
     而是站在光里的一块展台上——这是皮肤值钱的地方。 */
  var g = ctx.createRadialGradient(x+w/2, y+90, 8, x+w/2, y+90, 88);
  g.addColorStop(0, equipped ? 'rgba(255,214,120,.28)' : 'rgba(255,214,120,.13)');
  g.addColorStop(1, 'rgba(255,214,120,0)');
  rr(ctx, x+1, y+1, w-2, h-2, 13);
  ctx.fillStyle = g; ctx.fill();

  ctx.save();
  ctx.translate(x+w/2, y+146);
  ctx.scale(1, 0.30);
  var pg = ctx.createRadialGradient(0, 0, 2, 0, 0, w*0.34);
  pg.addColorStop(0, equipped ? 'rgba(255,232,168,.42)' : 'rgba(255,232,168,.20)');
  pg.addColorStop(1, 'rgba(120,88,40,0)');
  ctx.fillStyle = pg;
  ctx.beginPath(); ctx.arc(0, 0, w*0.34, 0, Math.PI*2); ctx.fill();
  ctx.restore();

  // 小人
  R.drawSkinAvatar(s, x + w/2, y + 82, 0.86);

  ctx.textAlign = 'center';
  ctx.fillStyle = equipped ? '#FFE9B0' : '#F4EFE4';
  ctx.font = '700 15px ' + FONT;
  ctx.fillText(s.name, x + w/2, y + 157);

  /* 副标题原来贴着名字基线（y+166），两行字的下缘直接压在一起。
     往下让 9px，同时收窄到卡片内边距，长文案走省略号。 */
  ctx.fillStyle = 'rgba(244,239,228,.58)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText(ellip(ctx, s.from + ' · ' + s.desc, w - 20), x + w/2, y + 170);

  // 状态条：已装备 / 点击装备 / 辣椒价格，三种状态一眼分清
  var tw = 108, th = 19, tx = x + w/2 - tw/2, tyy = y + h - 24;
  if (equipped){
    ctx.fillStyle = 'rgba(240,217,138,.92)';
    rr(ctx, tx, tyy, tw, th, 9.5); ctx.fill();
    ctx.fillStyle = '#3A2A0C';
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('✓ 已装备', x + w/2, tyy + 13.5);
  } else if (owned){
    ctx.fillStyle = 'rgba(244,239,228,.10)';
    rr(ctx, tx, tyy, tw, th, 9.5); ctx.fill();
    ctx.strokeStyle = 'rgba(244,239,228,.42)';
    ctx.lineWidth = 1.1; rr(ctx, tx, tyy, tw, th, 9.5); ctx.stroke();
    ctx.fillStyle = CREAM;
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('点击装备', x + w/2, tyy + 13.5);
  } else {
    ctx.fillStyle = afford ? 'rgba(240,217,138,.16)' : 'rgba(0,0,0,.28)';
    rr(ctx, tx, tyy, tw, th, 9.5); ctx.fill();
    ctx.strokeStyle = afford ? 'rgba(240,217,138,.68)' : 'rgba(244,239,228,.18)';
    ctx.lineWidth = 1.1; rr(ctx, tx, tyy, tw, th, 9.5); ctx.stroke();
    R.drawChiliCoin(tx + 13, tyy + th/2, 0.72);
    ctx.textAlign = 'left';
    ctx.fillStyle = afford ? GOLD : 'rgba(244,239,228,.38)';
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('× ' + s.price + (afford ? ' 点我买' : ' 辣椒不够'), tx + 22, tyy + 13.5);
    ctx.textAlign = 'center';
  }

  // 卡框：装备中用暖金粗边，未拥有用暗边，中间状态给一道淡金
  ctx.strokeStyle = equipped ? 'rgba(240,217,138,.92)'
                  : (owned ? 'rgba(240,217,138,.40)' : 'rgba(244,239,228,.20)');
  ctx.lineWidth = equipped ? 2.4 : 1.3;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
}

function drawItemCard(ctx, b, save){
  var it = b.item;
  var st = save.items[it.id] || { n:0, on:false };
  var afford = save.peppers >= it.price;
  var x = b.x, y = b.y, w = b.w, h = b.h;
  var on = st.n > 0 && st.on;

  ctx.fillStyle = on ? 'rgba(20,42,34,.88)' : 'rgba(24,20,18,.82)';
  rr(ctx, x, y, w, h, 14); ctx.fill();

  // 启用中：左侧一条竖光，扫一眼就知道哪几件带进局了
  if (on){
    var sg = ctx.createLinearGradient(x, 0, x + 44, 0);
    sg.addColorStop(0, 'rgba(126,224,184,.22)');
    sg.addColorStop(1, 'rgba(126,224,184,0)');
    ctx.fillStyle = sg;
    rr(ctx, x+1, y+1, 44, h-2, 13); ctx.fill();
  }

  // 顶部徽记：取「取材」二字的头一个字，做成一枚铜章，不用另画图标
  var mcx = x + w/2, mcy = y + 30;
  var mg = ctx.createRadialGradient(mcx-4, mcy-6, 2, mcx, mcy, 20);
  mg.addColorStop(0, on ? 'rgba(126,224,184,.30)' : 'rgba(255,222,150,.22)');
  mg.addColorStop(1, 'rgba(20,16,12,.10)');
  ctx.fillStyle = mg;
  ctx.beginPath(); ctx.arc(mcx, mcy, 19, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = on ? 'rgba(126,224,184,.70)' : 'rgba(240,217,138,.50)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(mcx, mcy, 19, 0, Math.PI*2); ctx.stroke();
  ctx.fillStyle = on ? '#9BE8C8' : GOLD;
  ctx.font = '700 18px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText(it.from.charAt(0), mcx, mcy + 7);

  ctx.fillStyle = '#F4EFE4';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText(ellip(ctx, it.name.replace('开局·', ''), w - 20), mcx, y + 66);

  ctx.fillStyle = 'rgba(244,239,228,.52)';
  ctx.font = '600 9px ' + FONT;
  ctx.fillText('取材 · ' + it.from, mcx, y + 80);

  // 分隔线
  ctx.strokeStyle = 'rgba(244,239,228,.12)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x+14, y+88); ctx.lineTo(x+w-14, y+88); ctx.stroke();

  // 描述
  ctx.fillStyle = 'rgba(244,239,228,.74)';
  ctx.font = '400 11px ' + FONT;
  var dl = wrap(ctx, (st.lv || 1) >= 2 && it.lv2 ? it.lv2.desc : it.desc, w - 28, '400 11px ' + FONT);
  for (var i=0;i<Math.min(2, dl.length);i++){
    ctx.fillText(dl[i], mcx, y + 106 + i * 16);
  }

  // 状态行
  if (st.n > 0){
    ctx.fillStyle = '#7EE0B8';
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('库存 ' + st.n + ' · ' + (st.on ? '开局带入：开' : '已关闭'), mcx, y + 146);
  } else {
    ctx.fillStyle = 'rgba(244,239,228,.38)';
    ctx.font = '600 10.5px ' + FONT;
    ctx.fillText('还没买过 · 用一张少一张', mcx, y + 146);
  }

  // 底部动作区
  if (st.n > 0){
    var lv = st.lv || 1;
    if (lv < 2){
      var canUp = save.peppers >= it.lv2.price;
      // 强化条必须和 buildShopBtns 里的 itemup 热区逐像素对齐（y+166, h=30）
      ctx.fillStyle = canUp ? 'rgba(240,217,138,.16)' : 'rgba(0,0,0,.24)';
      rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.fill();
      ctx.strokeStyle = canUp ? 'rgba(240,217,138,.72)' : 'rgba(244,239,228,.18)';
      ctx.lineWidth = 1.2;
      rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.stroke();
      ctx.fillStyle = canUp ? GOLD : 'rgba(244,239,228,.34)';
      ctx.font = '700 11.5px ' + FONT;
      ctx.fillText('↑ 强化 2 级 · ' + it.lv2.price + ' 辣椒', mcx, y + 185);
    } else {
      ctx.fillStyle = 'rgba(126,224,184,.16)';
      rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(126,224,184,.45)';
      ctx.lineWidth = 1.2;
      rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.stroke();
      ctx.fillStyle = '#9BE8C8';
      ctx.font = '700 12px ' + FONT;
      ctx.fillText('✓ 已强化 · ' + (st.on ? '启用中' : '已关闭'), mcx, y + 185);
    }
  } else {
    ctx.fillStyle = afford ? 'rgba(240,217,138,.18)' : 'rgba(0,0,0,.24)';
    rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.fill();
    ctx.strokeStyle = afford ? 'rgba(240,217,138,.72)' : 'rgba(244,239,228,.18)';
    ctx.lineWidth = 1.2;
    rr(ctx, x + 8, y + 166, w - 16, 30, 8); ctx.stroke();
    R.drawChiliCoin(x + w/2 - 44, y + 181, 0.95);
    ctx.textAlign = 'left';
    ctx.fillStyle = afford ? GOLD : 'rgba(244,239,228,.36)';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('× ' + it.price + (afford ? ' 购买' : ' 辣椒不够'), x + w/2 - 30, y + 186);
    ctx.textAlign = 'center';
  }

  // 卡框
  ctx.strokeStyle = on ? 'rgba(126,224,184,.82)' : 'rgba(244,239,228,.22)';
  ctx.lineWidth = on ? 2 : 1.3;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
}

/* ---------------- 复活卡（独立卡位） ----------------
 * 这一张卡一整天都在变，所以三件事必须一眼看清：
 *   今天还能买几张（今日 2/3）、这一张多少钱（折扣角标 + 省多少）、
 *   按下去会发生什么（买一张 / 灰掉并给出理由）。
 * 报价一律走 D.reviveOffer：界面算一遍、game.js 扣款再算一遍，
 * 两边各写一份必然会有一天"按钮写 72、扣了 120"。 */
function drawReviveCard(ctx, b, save, S, T){
  var left = S ? (S.revivesLeft || 0) : 0;
  var o = D.reviveOffer(save, save.peppers, left);
  var x = b.x, y = b.y, w = b.w, h = b.h;

  // 卡底：暗红，跟旁边那排木色卡片拉开距离——它是"命"，不是杂货
  var g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, 'rgba(62,22,16,.95)');
  g.addColorStop(1, 'rgba(28,19,15,.90)');
  ctx.fillStyle = g;
  rr(ctx, x, y, w, h, 14); ctx.fill();
  ctx.fillStyle = 'rgba(216,64,42,.20)';
  rr(ctx, x, y, w, 3, 2); ctx.fill();

  // 左手图标：一枚带火苗的小票
  var icx = x + 40, icy = y + h / 2;
  var ig = ctx.createRadialGradient(icx, icy, 2, icx, icy, 27);
  ig.addColorStop(0, 'rgba(255,196,120,.30)');
  ig.addColorStop(1, 'rgba(255,150,80,0)');
  ctx.fillStyle = ig;
  ctx.beginPath(); ctx.arc(icx, icy, 27, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(icx, icy);
  ctx.rotate(-0.12);
  ctx.fillStyle = '#F0D98A';
  rr(ctx, -13, -16, 26, 32, 5); ctx.fill();
  ctx.fillStyle = '#B8321E';
  rr(ctx, -9.5, -12.5, 19, 25, 3); ctx.fill();
  ctx.fillStyle = '#FFD898';
  ctx.beginPath();
  ctx.moveTo(0, -7.5);
  ctx.quadraticCurveTo(4.6, -1.5, 3.4, 3.2);
  ctx.quadraticCurveTo(2, 7.6, -2.4, 6.2);
  ctx.quadraticCurveTo(-6, 4.4, -3.2, 0.4);
  ctx.quadraticCurveTo(-0.6, -2.6, 0, -7.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFE9B0';
  ctx.font = '800 17px ' + FONT;
  ctx.fillText('复活卡', x + 74, y + 32);

  // 库存胶囊：今日 2/3
  var stTxt = '今日 ' + o.bought + '/' + o.limit;
  ctx.font = '700 11px ' + FONT;
  var stw = ctx.measureText(stTxt).width + 20;
  ctx.fillStyle = o.full ? 'rgba(216,64,42,.24)' : 'rgba(240,217,138,.16)';
  rr(ctx, x + 148, y + 16, stw, 22, 11); ctx.fill();
  ctx.strokeStyle = o.full ? 'rgba(216,64,42,.62)' : 'rgba(240,217,138,.52)';
  ctx.lineWidth = 1;
  rr(ctx, x + 148, y + 16, stw, 22, 11); ctx.stroke();
  ctx.fillStyle = o.full ? '#F19A82' : GOLD;
  ctx.fillText(stTxt, x + 158, y + 31);

  // 说明：本局几次、买下加多少
  ctx.fillStyle = 'rgba(244,239,228,.62)';
  ctx.font = '600 11px ' + FONT;
  ctx.fillText('本局复活 ' + left + '/' + D.REVIVE.MAX + ' 次 · 买一张立刻 +1（最多 3 次）',
               x + 74, y + 56);

  // 折扣角标：只有当天第一张才挂
  if (o.off){
    var bx = x + 438, by = y + 10, bw = 112, bh = 52;
    var bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, '#FFEDB0');
    bg.addColorStop(1, '#D8A63E');
    ctx.fillStyle = bg;
    rr(ctx, bx, by, bw, bh, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(92,58,10,.42)';
    ctx.lineWidth = 1.2;
    rr(ctx, bx, by, bw, bh, 9); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#4A2A06';
    ctx.font = '800 16px ' + FONT;
    ctx.fillText('今日 ' + Math.round(D.REVIVE.OFF * 10) + ' 折', bx + bw / 2, by + 25);
    ctx.font = '700 11.5px ' + FONT;
    ctx.fillStyle = '#7A3E10';
    ctx.fillText('省 ' + o.save + ' 辣椒', bx + bw / 2, by + 42);
    ctx.textAlign = 'left';
  }

  // 价格按钮：买得起是红亮，买不了是灰底 + 一句为什么
  var btnW = 210, btnH = 44;
  var btnX = x + w - btnW - 22, btnY = y + (h - btnH) / 2;
  ctx.fillStyle = o.can ? 'rgba(0,0,0,.26)' : 'rgba(255,255,255,.05)';
  rr(ctx, btnX + 1, btnY + 2, btnW, btnH, 11); ctx.fill();
  if (o.can){
    var bg2 = ctx.createLinearGradient(btnX, btnY, btnX, btnY + btnH);
    bg2.addColorStop(0, '#E8542F');
    bg2.addColorStop(1, '#B93220');
    ctx.fillStyle = bg2;
    rr(ctx, btnX, btnY, btnW, btnH, 11); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(90,82,74,.34)';
    rr(ctx, btnX, btnY, btnW, btnH, 11); ctx.fill();
  }
  ctx.strokeStyle = o.can ? 'rgba(255,226,190,.42)' : 'rgba(244,239,228,.16)';
  ctx.lineWidth = 1.2;
  rr(ctx, btnX, btnY, btnW, btnH, 11); ctx.stroke();

  if (o.can){
    R.drawChiliCoin(btnX + 54, btnY + btnH / 2, 1.05);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFF3E6';
    ctx.font = '800 16px ' + FONT;
    ctx.fillText('× ' + o.price, btnX + 70, btnY + 28);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,243,230,.86)';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText('买一张', btnX + btnW - 16, btnY + 27);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(244,239,228,.46)';
    ctx.font = '700 13px ' + FONT;
    ctx.fillText(o.reason, btnX + btnW / 2, btnY + 27);
  }
  ctx.textAlign = 'left';

  ctx.strokeStyle = 'rgba(216,90,60,.5)';
  ctx.lineWidth = 1.3;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
}

/* ---------------- 行头 / 特效卡 ----------------
 * 卡片上半部分是这件东西的小模型（和跑动里同一套画法），
 * 下半部分是名字、一句话说明、买断价。买了就永久拥有，
 * 所以状态只有两种：已拥有 / 还没买——没有库存，也没有开关。 */
function drawGoodCard(ctx, b, save, T){
  var it = b.good;
  var owned = !!(save.goods && save.goods[it.id]);
  var afford = save.peppers >= it.price;
  var x = b.x, y = b.y, w = b.w, h = b.h;
  var cx = x + w / 2;
  var ph = (it.id.charCodeAt(1) % 7) * 0.42;      // 每张卡动画错开，四张一起摆不整齐

  ctx.fillStyle = owned ? 'rgba(46,34,18,.92)' : 'rgba(24,20,18,.84)';
  rr(ctx, x, y, w, h, 14); ctx.fill();

  var g = ctx.createRadialGradient(cx, y + 52, 6, cx, y + 52, 76);
  g.addColorStop(0, owned ? 'rgba(255,214,120,.24)' : 'rgba(255,214,120,.12)');
  g.addColorStop(1, 'rgba(255,214,120,0)');
  rr(ctx, x + 1, y + 1, w - 2, h - 2, 13);
  ctx.fillStyle = g; ctx.fill();

  R.drawGoodPreview(it.preview, cx, y + 52, 1.0, (T || 0) + ph);

  ctx.textAlign = 'center';
  ctx.fillStyle = owned ? '#FFE9B0' : '#F4EFE4';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText(it.name, cx, y + 112);

  ctx.fillStyle = 'rgba(244,239,228,.56)';
  ctx.font = '600 9.5px ' + FONT;
  ctx.fillText(ellip(ctx, it.desc, w - 16), cx, y + 126);

  var tw = w - 16, tx = x + 8, tyy = y + 130, th = 21;
  if (owned){
    ctx.fillStyle = 'rgba(126,224,184,.16)';
    rr(ctx, tx, tyy, tw, th, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(126,224,184,.5)';
    ctx.lineWidth = 1.1;
    rr(ctx, tx, tyy, tw, th, 8); ctx.stroke();
    ctx.fillStyle = '#9BE8C8';
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('✓ 已拥有 · 生效中', cx, tyy + 14.5);
  } else {
    ctx.fillStyle = afford ? 'rgba(240,217,138,.16)' : 'rgba(0,0,0,.26)';
    rr(ctx, tx, tyy, tw, th, 8); ctx.fill();
    ctx.strokeStyle = afford ? 'rgba(240,217,138,.66)' : 'rgba(244,239,228,.16)';
    ctx.lineWidth = 1.1;
    rr(ctx, tx, tyy, tw, th, 8); ctx.stroke();
    R.drawChiliCoin(tx + 16, tyy + th / 2, 0.7);
    ctx.textAlign = 'left';
    ctx.fillStyle = afford ? GOLD : 'rgba(244,239,228,.36)';
    ctx.font = '700 11px ' + FONT;
    ctx.fillText('× ' + it.price + (afford ? ' 买断' : ' 辣椒不够'), tx + 27, tyy + 14.5);
    ctx.textAlign = 'center';
  }

  ctx.strokeStyle = owned ? 'rgba(240,217,138,.78)' : 'rgba(244,239,228,.20)';
  ctx.lineWidth = owned ? 2 : 1.3;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
}

/* 成就墙上的一枚小奖章：解锁金色，未解锁只剩轮廓 */
function drawMedalIcon(ctx, cx, cy, r, on){
  var g = ctx.createRadialGradient(cx-r*0.3, cy-r*0.35, r*0.15, cx, cy, r);
  if (on){ g.addColorStop(0, '#FFF4D2'); g.addColorStop(1, '#C89A48'); }
  else { g.addColorStop(0, 'rgba(244,239,228,.14)'); g.addColorStop(1, 'rgba(244,239,228,.06)'); }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = on ? 'rgba(90,64,20,.45)' : 'rgba(244,239,228,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.stroke();
  // 中间一颗小星
  ctx.beginPath();
  for (var k=0;k<10;k++){
    var a = -Math.PI/2 + k*Math.PI/5, rr2 = (k%2) ? r*0.28 : r*0.58;
    var px = cx + Math.cos(a)*rr2, py = cy + Math.sin(a)*rr2;
    if (k===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
  }
  ctx.closePath();
  ctx.fillStyle = on ? '#4A3010' : 'rgba(244,239,228,.26)';
  ctx.fill();
}

/* 成就墙：30 格 5 列，一屏放完，不用滚。
 * 没解锁的只给名字和条件（留个念想），解锁的加金框和打勾。 */
function drawAchGrid(ctx, save){
  var got = save.ach || {};
  var total = D.ACH.length;
  var done = 0, i;
  for (i=0;i<total;i++) if (got[D.ACH[i].id]) done++;

  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('已解锁 ' + done + ' / ' + total, P.W/2, 88);

  // 进度条：整面墙的完成度，比一行数字更想让人刷满
  var pbw = 300, pbx = P.W/2 - pbw/2, pby = 93;
  ctx.fillStyle = 'rgba(244,239,228,.14)';
  rr(ctx, pbx, pby, pbw, 4, 2); ctx.fill();
  if (done > 0){
    var pg = ctx.createLinearGradient(pbx, 0, pbx + pbw, 0);
    pg.addColorStop(0, '#E0AF52');
    pg.addColorStop(1, '#FFE9B0');
    rr(ctx, pbx, pby, Math.max(4, pbw * done / total), 4, 2);
    ctx.fillStyle = pg; ctx.fill();
  }

  for (i=0;i<total;i++){
    var a = D.ACH[i];
    var col = i % 5, row = Math.floor(i / 5);
    var x = 36 + col * 178, y = 104 + row * 70, w = 168, h = 62;
    var on = !!got[a.id];

    ctx.fillStyle = on ? 'rgba(240,217,138,.16)' : 'rgba(24,20,18,.55)';
    rr(ctx, x, y, w, h, 10); ctx.fill();
    if (on){
      var gg = ctx.createLinearGradient(x, y, x+w, y+h);
      gg.addColorStop(0, 'rgba(255,232,168,.16)');
      gg.addColorStop(1, 'rgba(255,232,168,0)');
      rr(ctx, x+1, y+1, w-2, h-2, 9);
      ctx.fillStyle = gg; ctx.fill();
    }
    ctx.strokeStyle = on ? 'rgba(240,217,138,.82)' : 'rgba(244,239,228,.14)';
    ctx.lineWidth = on ? 1.8 : 1;
    rr(ctx, x, y, w, h, 10); ctx.stroke();

    drawMedalIcon(ctx, x + 19, y + 21, 8.5, on);

    ctx.textAlign = 'left';
    ctx.fillStyle = on ? GOLD : 'rgba(244,239,228,.48)';
    ctx.font = '700 12px ' + FONT;
    ctx.fillText(ellip(ctx, a.name, w - 58), x + 33, y + 25);

    ctx.fillStyle = on ? 'rgba(244,239,228,.78)' : 'rgba(244,239,228,.34)';
    ctx.font = '400 10px ' + FONT;
    var dl = wrap(ctx, a.desc, w - 20, '400 10px ' + FONT);
    ctx.fillText(dl[0] || '', x + 10, y + 42);
    if (dl[1]) ctx.fillText(ellip(ctx, dl[1], w - 20), x + 10, y + 55);

    // 奖励：解锁了用绿字，没解锁也留着，让人知道值多少
    var rw = 46, rh = 16, rx = x + w - rw - 8, ry = y + 8;
    ctx.fillStyle = on ? 'rgba(126,224,184,.18)' : 'rgba(0,0,0,.24)';
    rr(ctx, rx, ry, rw, rh, 8); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = on ? '#7EE0B8' : 'rgba(244,239,228,.28)';
    ctx.font = '700 9.5px ' + FONT;
    ctx.fillText('+' + a.reward, rx + rw/2, ry + 11.5);

    if (on){
      // 右下角一枚小勾，扫一眼就知道这格已经收了
      ctx.fillStyle = 'rgba(126,224,184,.85)';
      ctx.beginPath(); ctx.arc(x+w-14, y+h-13, 8, 0, Math.PI*2); ctx.fill();
      ctx.strokeStyle = '#0E2416'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x+w-18, y+h-13); ctx.lineTo(x+w-15, y+h-10); ctx.lineTo(x+w-10, y+h-17);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.textAlign = 'left';
  }
  ctx.textAlign = 'left';
}

/* ---------------- 设置与退出确认 ---------------- */

function drawSettings(ctx, S, ui){
  dim(ctx, 0.58);
  card(ctx, SET_X, SET_Y, SET_W, SET_H);

  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '800 24px ' + FONT;
  ctx.fillText('设置', SET_X + SET_W/2, SET_Y + 44);
  ctx.fillStyle = INK3;
  ctx.font = '400 12px ' + FONT;
  ctx.fillText('锅在等你，随时可以回去', SET_X + SET_W/2, SET_Y + 66);

  // 底部小字：说明退出后成绩怎么算，别让人以为白跑
  ctx.fillStyle = INK3;
  ctx.font = '400 11.5px ' + FONT;
  ctx.fillText('退出会把本局成绩和辣椒结算进档', SET_X + SET_W/2, SET_Y + SET_H - 16);

  for (var i=0;i<ui.btns.length;i++) drawBtn(ctx, ui.btns[i], ui, S);
}

function drawExitConfirm(ctx, S, ui){
  dim(ctx, 0.66);
  card(ctx, ASK_X, ASK_Y, ASK_W, ASK_H);

  ctx.textAlign = 'center';
  ctx.fillStyle = RED;
  ctx.font = '800 22px ' + FONT;
  ctx.fillText('真要走？', ASK_X + ASK_W/2, ASK_Y + 48);

  ctx.fillStyle = INK2;
  ctx.font = '400 13px ' + FONT;
  ctx.fillText('本局跑出的最高分和辣椒会照常入档，', ASK_X + ASK_W/2, ASK_Y + 80);
  ctx.fillText('然后回到主菜单。', ASK_X + ASK_W/2, ASK_Y + 102);

  for (var i=0;i<ui.btns.length;i++) drawBtn(ctx, ui.btns[i], ui, S);
}

/* ---------------- 主绘制 ---------------- */

function draw(ctx, S, ui){
  ui.T += 1 / 60;
  if (ui.pressT > 0) ui.pressT -= 1 / 60;
  if (ui.shop && ui.shop.msgT > 0) ui.shop.msgT -= 1 / 60;

  if (ui.overlay === 'start') drawStart(ctx, S, ui);
  else if (ui.overlay === 'homeSet') drawHomeSet(ctx, S, ui);
  else if (ui.overlay === 'over') drawOver(ctx, S, ui);
  else if (ui.overlay === 'rank') drawRank(ctx, S, ui);
  else if (ui.overlay === 'shop') drawShop(ctx, S, ui);
  else if (ui.overlay === 'settings') drawSettings(ctx, S, ui);
  else if (ui.overlay === 'exitAsk') drawExitConfirm(ctx, S, ui);
}

/* ---------------- 旁白字幕 ----------------
 * 语音在说，屏幕上得有字——听不清、戴耳机、静音键按下去的时候，
 * 这句话不能凭空消失。位置分两种：跑动贴画面下缘，弹窗时上移到卡片上方。
 */
function drawNarr(ctx, ui){
  var n = ui.narr;
  if (!n || n.t <= 0) return;
  /* 商城刚买完东西时底下会弹一句反馈，位置和字幕撞车，让反馈优先 */
  if (ui.overlay === 'shop' && ui.shop && ui.shop.msg && ui.shop.msgT > 0) return;

  var a = Math.max(0, Math.min(1, n.t * 2.4));
  ctx.save();
  ctx.globalAlpha = a;

  ctx.font = '600 14px ' + FONT;
  var tw = ctx.measureText(n.text).width;
  var w = tw + 56, h = 32;
  var x = (P.W - w) / 2;
  // 跑动时贴着画面下缘：脚下那个位置是角色的脚，不能拿字幕去盖。
  // 弹窗时同样贴下缘——卡片都是从 y=40 起排的，把字幕放"卡片上方"会正好压在标题上。
  // 商城例外：卡片排到 y=502，字幕再往下压 8px 才不会盖住最后一行。
  var y = ui.overlay === 'shop' ? P.H - 34 : P.H - 42;
  /* 汤涨上来时最底边被汤距条占着（drawHud 最后一步画，横跨 P.H-32~P.H-6）。
     字幕是整屏最后一层，不躲就把它整条盖掉——而那一句「锅开了咯，快跑噻」
     恰好是同一时刻在喊的话，两条挤在一处谁都读不清。往上一格，各归各位。 */
  if (!ui.overlay && R.hudState && R.hudState.soup) y -= 34;

  ctx.fillStyle = 'rgba(14,11,8,.76)';
  rr(ctx, x, y, w, h, h / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(240,217,138,.28)';
  ctx.lineWidth = 1;
  rr(ctx, x, y, w, h, h / 2); ctx.stroke();

  // 小喇叭：一眼看出这句话是"有人说的"
  var sx = x + 22, sy = y + h / 2;
  ctx.fillStyle = '#F0D98A';
  ctx.beginPath();
  ctx.moveTo(sx - 6, sy - 4); ctx.lineTo(sx - 2, sy - 4);
  ctx.lineTo(sx + 3, sy - 8); ctx.lineTo(sx + 3, sy + 8);
  ctx.lineTo(sx - 2, sy + 4); ctx.lineTo(sx - 6, sy + 4);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,217,138,.75)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(sx + 4, sy, 5.5, -0.7, 0.7); ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F3EBD9';
  ctx.fillText(n.text, x + 36, y + h / 2 + 5);
  ctx.restore();
}

/* ---------------- 命中判定 ---------------- */

function hitTest(x, y, S, ui){
  for (var i=0;i<ui.btns.length;i++){
    var b = ui.btns[i];
    /* 「×」实际矩形只有 48px，但触摸点落在它四周 10px 内也算命中——
       真机拇指按住叉的边缘时中心点常常偏出矩形，这正是"看得见点不到"的由来。 */
    var pad = b.kind === 'close' ? 10 : 0;
    if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad){
      ui.pressId = b.id;
      ui.pressT = 0.12;
      return { type: b.id, idx: b.idx };
    }
  }
  /* 排行榜：点卡片外的空白处也关掉。手机上一时找不到按钮时，
     本能反应就是点旁边空白，这条路不能是死路。 */
  if (ui.overlay === 'rank' && (x < 240 || x > 720 || y < 40 || y > 436)) return { type: 'closeRank' };
  /* 设置面板：点卡片外空白 = 继续跑。跑动中被汤追着的时候，
     玩家下意识会点旁边想回到画面，这是"取消"最自然的落点。 */
  if (ui.overlay === 'settings' &&
      (x < SET_X || x > SET_X + SET_W || y < SET_Y || y > SET_Y + SET_H)) return { type: 'resume' };
  /* 主菜单的设置小面板同样：点外面就收起来，回家路径不能是死路。 */
  if (ui.overlay === 'homeSet'){
    var hc = ui.homeSetCard || { x: 316, y: 132, w: 328, h: 288 };
    if (x < hc.x || x > hc.x + hc.w || y < hc.y || y > hc.y + hc.h) return { type: 'closeHomeSet' };
  }
  return { type: 'none' };
}

module.exports = {
  makeUi: makeUi,
  openStart: openStart,
  openHomeSet: openHomeSet,
  openOver: openOver,
  openRank: openRank,
  openShop: openShop,
  openSettings: openSettings,
  openExitConfirm: openExitConfirm,
  buildShopBtns: buildShopBtns,
  shopSay: shopSay,
  draw: draw,
  drawNarr: drawNarr,
  drawRankButtons: drawRankButtons,
  hitTest: hitTest,
  wrap: wrap,
  ellip: ellip
};
