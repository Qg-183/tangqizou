/* ============================================================
 * run_world.js —— 跑酷世界模拟（纯逻辑，不碰 canvas，可在 node 里直接测）
 *
 * 坐标约定：
 *   世界坐标 wx（像素，向右增长），屏幕 x = wx - S.worldX + PX
 *   垂直坐标直接用屏幕 y：地面在 GY，玩家 py 是脚底所在的 y
 *
 * 追击模型（本作的核心）：
 *   没有血条。汤距 gap（米）本身就是命。
 *   不撞 → gap 以 RESTORE 速率自然恢复，最多到 GAP_MAX
 *   撞一次 → gap 直接掉 HIT_NEAR，同时减速导致连续被撞
 *   gap <= 0 → 被烫到，死亡
 * ============================================================ */

var D = require('./run_data.js');
var P = D.PHYS;

var GAP_MAX = P.GAP_MAX;
var GAP_START = 3.4;
var RESTORE = 1.35;      // 米/秒（危险期结束后才恢复；12 种障碍稀释了密度，回汤同步放缓）
var HIT_NEAR = 1.15;     // 撞一次拉近多少米（满槽能扛 5 次）
var P_NEAR = 1.7;        // gap 低于这个值开始报警
var NO_RESTORE = 3.2;    // 撞完之后这段时间不恢复：连撞才会真的死
var DF = D.DIFF;
var DUO = D.DUO;
var ZIP = D.ZIP;
var GATE = D.GATE;
var ROUTE = D.ROUTE;
var PORTAL = D.PORTAL;
var TRAP = D.TRAP;
var TRAPS = D.TRAPS;

/* 车道编号：0 = 横跨整条路（单机模式所有障碍都是 0），-1 = 左道（玩家），+1 = 右道（队友）。
 * 判定只看"这个障碍在不在我的道上"，与几何完全无关——
 * 单机模式 ob.lane 恒为 0，所以老逻辑一行都不用改。 */
var PLAYER_LANE = -1;
var MATE_LANE = 1;

function laneHits(obLane, myLane){
  // lane 缺省 = 0 = 横跨整条路：老代码/新造的障碍不用补这个字段
  return !obLane || obLane === myLane;
}

function clamp(v, a, b){ return v < a ? a : (v > b ? b : v); }

/* ---------------- 可播种随机（每日挑战用） ----------------
 * 每日挑战的承诺是"同一天，所有人跑同一套障碍"。
 * 但只把 Math.random 换成播种随机还不够——如果障碍、宝箱、滑索、门洞、传送门
 * 共用一条随机流，玩家速度不同（撞车会减速）→ 各种物件的触发时机不同 →
 * 随机数被消耗的顺序不同 → 第 N 个障碍就变成了别的东西。
 *
 * 所以分成五条独立的流：障碍 / 宝箱 / 滑索 / 门洞 / 传送门。
 * 这样障碍的类型序列只由"这是第几个障碍"决定，跟宝箱什么时候刷、玩家跑多快无关。
 *
 * 只播种生成路径：障碍/陷阱、宝箱掉落、滑索与门洞间隔、传送门落点。
 * 表现层（粒子、队友表情、台词抽签、名字）仍然用 Math.random——
 * 那些不同步也不影响公平，强行播种反而会让同一局看起来一模一样，像录像。
 */
var STREAM = {
  ob:   { on: false, s: 1 },
  ch:   { on: false, s: 2 },
  zip:  { on: false, s: 3 },
  gate: { on: false, s: 4 },
  pt:   { on: false, s: 5 }
};

/* mulberry32：32 位状态，分布够均匀，五行实现 */
function nextIn(st){
  if (!st.on) return Math.random();
  st.s = (st.s + 0x6D2B79F5) >>> 0;
  var t = st.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function rnd(){ return nextIn(STREAM.ob); }    // 障碍 / 陷阱
function rndCh(){ return nextIn(STREAM.ch); }  // 宝箱
function rndZip(){ return nextIn(STREAM.zip); }
function rndGate(){ return nextIn(STREAM.gate); }
function rndPt(){ return nextIn(STREAM.pt); }

function seedRng(seed){
  var b = seed >>> 0 || 1;
  STREAM.ob.on = true;   STREAM.ob.s = b;
  STREAM.ch.on = true;   STREAM.ch.s = (b ^ 0x9E3779B9) >>> 0 || 2;
  STREAM.zip.on = true;  STREAM.zip.s = (b ^ 0x85EBCA6B) >>> 0 || 3;
  STREAM.gate.on = true; STREAM.gate.s = (b ^ 0xC2B2AE35) >>> 0 || 4;
  STREAM.pt.on = true;   STREAM.pt.s = (b ^ 0x27D4EB2F) >>> 0 || 5;
}

function stopRng(){
  for (var k in STREAM) STREAM[k].on = false;
}

/* 是否处在"可复现"状态。障碍间距要用它决定按什么速度折算。 */
function rngOn(){ return STREAM.ob.on; }

/* 日期 → 种子。同一天同种子，跨天必变。
 * 用 UTC+8 的日期而不是本地时区，否则边境时区会错开一天。 */
function dailySeed(dateStr){   // 'YYYY-MM-DD'
  var n = parseInt(String(dateStr).replace(/-/g, ''), 10);
  return (n * 2654435761) >>> 0;
}

/* 北京时间日期串。实现放在 run_data（UI 也要用，不能反向依赖世界模块）。 */
function todayStr(now){ return D.todayStr(now); }

/* 队友的独立状态：他跑在自己的道上，有自己的落点与动作，
 * 但他不消耗汤——汤是全队共用的那一锅。 */
function newMate(){
  return {
    wx: 0,               // 队友的世界坐标（与玩家的 S.worldX 各自独立）
    vx: 0,               // 队友自己这一帧的推进速度（他判断障碍用的是这个，不是玩家的）
    py: P.GY,
    vy: 0,
    onGround: true,
    sliding: false,
    slideT: 0,
    jumps: 0,
    airVx: 0,            // 起跳瞬间的水平速度（空中按这个走，不随地面减速）
    hitT: 0,             // 挨烫后的表现计时
    react: 0,            // 反应延迟：看见障碍到做动作之间的那点时间
    pending: null,       // 正在等反应的那个障碍（避免每帧重新掷骰子）
    skinId: 'bangbang'
  };
}

function newDuo(){
  return {
    on: false,
    name: '',
    count: 0,            // 倒计时剩余秒数
    mate: newMate(),
    rope: 0,             // 绳子张力 0..1（>1 表示已经绷到极限）
    hitMsg: '',
    hitMsgT: 0,
    mateDist: 0,
    mateHits: 0,         // 队友挨烫次数（结算与测试用）
    maxGap: 0            // 本局绳子绷得最紧的一次
  };
}

function create(){
  return {
    phase: 'ready',        // ready / play / dead / over
    t: 0,
    dtLeft: 0,

    worldX: 0,
    dist: 0,
    speed: P.SPEED0,
    gap: GAP_START,

    py: P.GY,
    vy: 0,
    onGround: true,
    jumps: 0,
    sliding: false,
    slideT: 0,
    landT: 0,              // 落地缓冲计时：压身 + 扬尘，跳跃手感才有"重量"
    airFlip: 0,            // 二段跳空翻相位：空中身体转一下，把"这是第二次跳"画出来
    tallHinted: 0,         // 超高障碍的"空中再点一下"教学提示只发一次（每局重置）

    hitSlow: 0,
    noRestoreT: 0,
    hurtT: 0,
    shieldT: 0,            // 变脸面具
    dashT: 0,              // 铜梁龙灯
    doubleT: 0,            // 綦江版画（双倍分）
    scoreF: 0,             // 分数累加器（吃双倍时不能最后一次性乘）
    invulnT: 0,            // 复活后的短暂无敌

    score: 0,
    pick: 0,               // 开过的宝箱数（每箱 10 分）
    combo: 0,

    obstacles: [],
    chests: [],
    traps: [],             // 陷阱（油污/钉板/塌坑/落锤）：与障碍共用生成游标
    fx: [],                // 粒子

    zips: [],              // 滑索（起点世界坐标）
    nextZip: ZIP.FIRST,
    zip: null,             // 正在滑的索：{ wx, len }
    gates: [],             // 穿楼门洞（纯装饰，无判定）
    nextGate: GATE.FIRST,
    portals: [],           // 传送门
    nextPortal: PORTAL.FIRST,

    routeIdx: 0,           // 当前在第几条街
    lastRoute: null,       // 上一条街的名字（换街时做对比，避免同名连报）

    stunT: 0,              // 眩晕：这段时间按不动跳和铲
    slickT: 0,             // 打滑：速度被压低
    slickTMax: 0,
    slickK: 1,             // 打滑时的速度系数

    nextSpawn: 0,
    nextPick: 0,

    soupT: 0,
    bubbles: [],
    shake: 0,
    flashHit: 0,
    toast: null,
    toastT: 0,
    bubble: null,          // 角色头顶的说话气泡（与语音同步出现）
    bubbleT: 0,
    vq: [],                // 待播语音（世界层只说"该说哪句"，播不播由 run_voice 定）

    reviveUsed: false,
    revivesLeft: 1,        // 复活次数（复活卡可以让它变成 2/3）
    chili: 0,              // 本局开宝箱攒的辣椒 = 货币，结算入账
    /* 已买的永久商品（辣椒斗篷 / 尾迹 / 光环 / 灯河）：只给绘制层读，
     * 不参与任何判定。由 game.js 在开局后塞进来，取的是存档里那份引用。 */
    goods: null,

    /* —— 成就用的本局计数 ——
     * 这些字段只增不减，结算时一次性读，跑动中不参与任何判定。
     * 单独放一组而不是复用 combo/wok：那两个会被撞清零，拿来算成就会凭空少。 */
    hits: 0,               // 撞了几次障碍（无敌撞碎不算）
    trapsHit: {},          // 踩过哪几种陷阱，key 是陷阱 id
    nJump: 0,
    nSlide: 0,
    nZip: 0,
    nearT: 0,              // 汤距低于 0.3 米累计活了几秒
    revived: false,
    portalsTaken: 0,
    gatesTaken: 0,
    nextMile: DF.MILESTONE,
    style: 'steady',           // 跑法：steady / greedy / nimble
    wok: 0,                    // 锅气层数：连开箱累积，撞一次清零
    wokIdle: 0,                // 多久没开箱了（断连计时）
    wokT: 0,                   // 爆炒剩余时间
    wokPop: 0,                 // 爆炒触发时的闪光计时（纯表现，逻辑不看）
    duo: newDuo(),             // 组队赛跑：两车道 + 队友 + 倒计时
    best: 0,
    deathAt: 0,
    zoneIdx: 0
  };
}

/* ---------------- 生成 ---------------- */

function pickObstacle(dist){
  var pool = [];
  for (var i=0;i<D.OBSTACLES.length;i++){
    var o = D.OBSTACLES[i], w = 0;
    if (o.tier === 1) w = dist < 720 ? 3 : 1;
    else if (o.tier === 2) w = dist < 200 ? 0 : (dist < 1000 ? 2 : 3);
    else w = dist < 450 ? 0 : (dist < 900 ? 2 : (dist > DF.TIER3_DIST ? 5 : 4));
    /* 超高障碍（要二段跳的龙门吊/石牌坊）晚一点登场：
     * 前 900 米先让人把单跳、滑铲跑熟，二段跳是"第三课"，
     * 一上来就考试不是教学是劝退。登场后权重压在普通 tier3 之下，
     * 它是节奏点缀，不是主菜。 */
    if (o.tall) w = dist < 1200 ? 0 : (dist > DF.TIER3_DIST ? 2 : 1);
    for (var k=0;k<w;k++) pool.push(o);
  }
  if (!pool.length) pool = [D.OBSTACLES[0]];
  return pool[Math.floor(rnd() * pool.length)];
}

/* 组队模式下障碍落在哪条道。比例是按"玩家那道别变难"倒推的：
 * 玩家道 62% 保住原来的节奏，队友道 26% 是他的功课，
 * 12% 横跨两道——这一段两个人得同时起跳，是全场最容易掉链子的地方。 */
function pickLane(S){
  if (!S.duo || !S.duo.on) return 0;
  var r = rnd();
  if (r < 0.62) return PLAYER_LANE;
  if (r < 0.88) return MATE_LANE;
  return 0;
}

/* 陷阱与障碍走同一个生成游标：这样两者天然不会叠在一起，
 * 也不会出现"跳完陷阱立刻撞障碍"的物理死局。
 * 代价是陷阱不会额外增加密度——这是故意的，密度已经卡在反应极限上了。 */
function pickTrap(dist){
  var pool = [];
  for (var i=0;i<TRAPS.length;i++){
    var t = TRAPS[i], w = 0;
    if (t.tier === 1) w = dist < 700 ? 3 : 1;
    else if (t.tier === 2) w = dist < 300 ? 0 : (dist < 1200 ? 2 : 3);
    else w = dist < 800 ? 0 : (dist > DF.TIER3_DIST ? 4 : 2);
    for (var k=0;k<w;k++) pool.push(t);
  }
  if (!pool.length) pool = [TRAPS[0]];
  return pool[Math.floor(rnd() * pool.length)];
}

function spawnNext(S){
  var wx = S.nextSpawn;
  var minAhead = S.worldX + 240;
  if (wx < minAhead) wx = minAhead;

  /* 组队不生成陷阱：队友的脑子只认障碍，摆一个他必踩的坑给他，
   * 那不是难度，是让玩家的队友替他挨罚。 */
  var useTrap = !(S.duo && S.duo.on) && S.dist > TRAP.FIRST_M && rnd() < TRAP.RATE;
  var def = useTrap ? pickTrap(S.dist) : pickObstacle(S.dist);
  /* 视觉相位统一取一次：陷阱和障碍都要用它。
   * 如果只在陷阱分支里取，两条分支消耗的随机数个数就差一个，
   * 之后的赛道会整体错位——这正是"同种子跑出不同赛道"的根源。 */
  var phase = rnd() * 6;

  if (useTrap){
    S.traps.push({
      wx: wx,
      def: def,
      w: def.w,
      h: def.h,
      base: def.base,
      lane: pickLane(S),
      hit: false,
      broke: false,
      bt: 0,
      t: phase
    });
  } else {
    S.obstacles.push({
      wx: wx,
      def: def,
      w: def.w,
      h: def.h,
      base: def.base,
      lane: pickLane(S),
      hit: false,
      broke: false,
      bt: 0
    });
  }

  // 生成间隔随距离收紧，但收紧到下限就停：
  // 再密就出「跳完一个立刻撞下一个」的物理死局，跟难度无关，是设计错误。
  var secBase = Math.max(DF.SEC_BASE_MIN, DF.SEC_BASE0 - S.dist * 0.0001);
  var secRand = Math.max(DF.SEC_RAND_MIN, DF.SEC_RAND0 - S.dist * 0.00007);
  var sec = secBase + rnd() * secRand;
  if (S.dist > 900) sec *= 0.93;
  if (S.dist > 1600) sec *= 0.93;
  // 上一个要跳、这个要滑（或反过来）时多留一段：
  // 否则会出现"人在空中，脚下冒出必须滑铲的车厢"这种没法处理的死局
  var secMul = 1;
  if (S.lastNeed && S.lastNeed !== def.need) secMul = 1.42;
  /* 二段跳的超高障碍（tall）要额外留空：它的起跳提前量 0.52s、滞空约 1.25s，
   * 是一条普通跳轨道的两倍。撞它的现场几乎都是"刚从上一个障碍落地，
   * 脚下就进了这坎的判定区"——玩家没拿到"落地→站稳→再跳"的时间。
   * 前一项是任何障碍都要留（落地缓冲）；它自己要留（起跳窗口）。
   * 两条规则取最大而不是相乘：相乘会稀到 3 倍间隔，赛道就没节奏了。 */
  if (def.tall) secMul = Math.max(secMul, 2.0);
  if (S.lastTall) secMul = Math.max(secMul, 1.55);
  sec *= secMul;

  S.lastTall = def.tall ? 1 : 0;
  S.lastNeed = def.need;
  /* 间距按哪个速度折算：
   * 普通局用实时速度，障碍按"时间"均匀出现，撞车减速后不会反而更密；
   * 每日挑战用基准速度，这样间距只由"第几个、离多远"决定，
   * 玩家跑多快都不改变赛道本身——不然两个人同一天跑出来的路就不一样了。 */
  var gapSpeed = rngOn() ? P.SPEED0 : S.speed;
  S.nextSpawn = wx + Math.max(gapSpeed * sec + 70, 320);
}

/* ---------------- 宝箱 ----------------
 * 跑道上不直接摆辣椒：币和道具都从宝箱里开出来。
 * 低箱贴地（跑过就开，只出小额辣椒），高箱悬浮（必须跳，出道具或大额辣椒）。
 * 回汤的道具只在高箱里，直着跑白拿不到——"不操作必死"的底线不破。
 */

function rollLoot(table){
  var r = rndCh() * 100, acc = 0;
  for (var i=0;i<table.length;i++){
    acc += table[i].w;
    if (r <= acc) return table[i];
  }
  return table[table.length - 1];
}

function rollItemDef(){
  var r = rndCh(), acc = 0;
  for (var i=0;i<D.ITEMS.length;i++){
    acc += D.ITEMS[i].rare;
    if (r <= acc) return D.ITEMS[i];
  }
  return D.ITEMS[0];
}

function addChest(S, wx, high){
  S.chests.push({
    wx: wx,
    hy: high ? D.CHEST.HIGH_HY : 18,   // 低箱坐在路面上（箱体半高 18）
    high: high,
    lane: (S.duo && S.duo.on) ? PLAYER_LANE : 0,   // 箱子只摆在玩家那道，队友不抢
    got: false,
    t: rndCh() * 6
  });
}

function spawnChests(S, fromWx){
  var pt = rollLoot(D.CHEST.PATTERNS);
  if (pt.n === 2){
    addChest(S, fromWx, false);
    addChest(S, fromWx + 72, false);
  } else {
    addChest(S, fromWx, pt.high);
  }
}

/* ---------------- 滑索 ----------------
 * 起点摆在跑道上，跑近自动抓住——不做成"要跳起来抓"的理由：
 * 汤追着的时候让人为一根绳子再做一次精准起跳，只会把爽点变成劝退点。
 * 索上是一个强化段而不是安全屋：汤照样逼近（只是回得快），落地照样要面对障碍。
 */
function spawnZip(S){
  if (S.duo && S.duo.on) return;   // 组队不生成：队友不会用索，摆了只会把他甩在原地
  // 别让缆线从门洞楼体里穿过去：靠得太近就往后挪
  for (var i=0;i<S.gates.length;i++){
    var g = S.gates[i];
    if (Math.abs(g.wx - S.nextZip) < ZIP.LEN / 2 + GATE.W / 2 + 500){
      S.nextZip += 900;
      return;
    }
  }
  S.zips.push({ wx: S.nextZip, taken: false });
  S.nextZip = S.nextZip + ZIP.GAP0 + rndZip() * ZIP.GAP_RAND;
}

function grabZip(S, z){
  S.zip = { wx: z.wx, len: ZIP.LEN };
  z.taken = true;
  S.nZip++;
  S.sliding = false;
  S.slideT = 0;
  S.jumps = 0;
  S.onGround = false;
  S.vy = 0;
  S.toast = { text: '抓住滑索咯——飞起！', color:'#7EE0B8' };
  S.toastT = 1.4;
  say(S, 'zip');
  burst(S, playerX(S), P.GY - ZIP.HY, 12, '#7EE0B8', 260);
}

function releaseZip(S){
  S.zip = null;
  S.vy = -330;                 // 顺势一小跳，落地手感不硬
  S.onGround = false;
  S.jumps = 1;
  S.scoreF += 30;
  recalcScore(S);
  burst(S, playerX(S), P.GY - 80, 10, '#7EE0B8', 240);
}

/* ---------------- 穿楼门洞 ----------------
 * 每 2 千多米铺一个，跑过就回收。纯视觉：不改判定、不摆障碍，
 * 它只负责一件事——让玩家在同一个跑法里看见不一样的街。 */
/* 街界上立着牌坊（600 米一道）。门洞、传送门这类大体量结构不能摆在街界附近，
 * 否则两座东西叠在一起，牌坊上的街名直接被楼挡住——"指引"就失效了。 */
function nearBoundary(wx, pad){
  var LEN_PX = ROUTE.LEN / P.M_PER_PX;
  var nb = Math.round(wx / LEN_PX) * LEN_PX;
  return Math.abs(wx - nb) < pad;
}

function spawnGate(S){
  // 与滑索错开：门洞楼体不能压在缆线下面
  for (var i=0;i<S.zips.length;i++){
    var z = S.zips[i];
    if (Math.abs(z.wx - S.nextGate) < ZIP.LEN / 2 + GATE.W / 2 + 500){
      S.nextGate += 900;
      return;
    }
  }
  // 与街名牌坊错开
  if (nearBoundary(S.nextGate, GATE.W / 2 + 460)){
    S.nextGate += 900;
    return;
  }
  S.gates.push({ wx: S.nextGate });
  S.nextGate = S.nextGate + GATE.GAP0 + rndGate() * GATE.GAP_RAND;
}

/* ---------------- 街与街之间的切换 ----------------
 * 距离只是一个数，但玩家要知道"我跑到哪儿了"。所以每跨一条街就报一次名字。
 * 换街本身不改变任何规则——它只负责让画面、招牌、配色变一次，
 * 让人有"又推进了一段"的感觉。 */
function syncRoute(S){
  var ri = Math.floor(S.dist / ROUTE.LEN);
  if (ri === S.routeIdx) return false;
  S.routeIdx = ri;
  var rt = D.routeOf(ri);
  if (S.lastRoute !== rt.name){
    S.lastRoute = rt.name;
    S.toast = { text: '进入 ' + rt.name + ' · ' + rt.sub, color:'#8AD8FF' };
    S.toastT = 1.6;
    say(S, 'street');
  }
  return true;
}

/* ---------------- 传送门 ---------------- */
function spawnPortal(S){
  // 组队不生成：一道门会把两个人分到两条街上
  if (S.duo && S.duo.on){
    S.nextPortal = S.worldX + P.AHEAD + PORTAL.GAP0;
    return;
  }
  // 门框不能压在索道或门洞下面，否则画面三层糊在一起
  var wx = S.nextPortal;
  for (var i=0;i<S.zips.length;i++){
    if (Math.abs(S.zips[i].wx - wx) < ZIP.LEN / 2 + PORTAL.W / 2 + 400){ S.nextPortal = wx + 900; return; }
  }
  for (i=0;i<S.gates.length;i++){
    if (Math.abs(S.gates[i].wx - wx) < GATE.W / 2 + PORTAL.W / 2 + 400){ S.nextPortal = wx + 900; return; }
  }
  // 也别压在街名牌坊上
  if (nearBoundary(wx, PORTAL.W / 2 + 420)){ S.nextPortal = wx + 900; return; }
  var kind = (rndPt() < 0.6) ? 'street' : 'short';
  /* 落点在这里就定下来，存进门里：门楣上写的"还有多少米、去哪条街"
   * 必须和玩家真穿过去之后的实际结果一致，两边同一份 roll。 */
  var pt = { wx: wx, kind: kind, used: false, roll: rndPt(), t: rndPt() * 6 };
  pt.plan = D.portalPlan(wx * P.M_PER_PX, kind, pt.roll);
  S.portals.push(pt);
  S.nextPortal = wx + PORTAL.GAP0 + rndPt() * PORTAL.GAP_RAND;
}

/* 把 [a, b] 区间里已经摆好的东西全撤掉。
 * 传送是"位置跳变"，如果不清理，玩家会直接落地在一个已经存在的障碍里面——
 * 那是 bug，不是难度。 */
function cullRange(S, a, b){
  var i;
  for (i=S.obstacles.length-1; i>=0; i--){
    if (S.obstacles[i].wx > a && S.obstacles[i].wx < b) S.obstacles.splice(i, 1);
  }
  for (i=S.chests.length-1; i>=0; i--){
    if (S.chests[i].wx > a && S.chests[i].wx < b) S.chests.splice(i, 1);
  }
  for (i=S.traps.length-1; i>=0; i--){
    if (S.traps[i].wx > a && S.traps[i].wx < b) S.traps.splice(i, 1);
  }
  for (i=S.zips.length-1; i>=0; i--){
    if (S.zips[i].wx > a && S.zips[i].wx < b) S.zips.splice(i, 1);
  }
  for (i=S.gates.length-1; i>=0; i--){
    if (S.gates[i].wx > a && S.gates[i].wx < b) S.gates.splice(i, 1);
  }
  for (i=S.portals.length-1; i>=0; i--){
    if (S.portals[i].wx > a && S.portals[i].wx < b) S.portals.splice(i, 1);
  }
}

function takePortal(S, pt){
  pt.used = true;
  S.portalsTaken++;

  var plan = pt.plan || D.portalPlan(S.dist, pt.kind, pt.roll);
  var skipM = plan.m;
  var fallAt = S.worldX + skipM / P.M_PER_PX;
  S.worldX = fallAt;
  S.dist = S.worldX * P.M_PER_PX;

  // 落点清干净，生成游标全部推到落点之后。
  // nextSpawn 只推到 CLEAR_AHEAD 略后：原来推 +980（37 米空窗），
  // 躺平玩家撞进门就能在空窗里把汤回满——运气局 60 秒死不了就是这么来的。
  cullRange(S, S.worldX - 360, S.worldX + PORTAL.CLEAR_AHEAD);
  S.nextSpawn  = Math.max(S.nextSpawn,  S.worldX + 700);
  S.nextPick   = Math.max(S.nextPick,   S.worldX + 760);
  S.nextZip    = Math.max(S.nextZip,    S.worldX + 1500);
  S.nextGate   = Math.max(S.nextGate,   S.worldX + 1200);
  S.nextPortal = Math.max(S.nextPortal, S.worldX + 2400);

  say(S, plan.kind === 'street' ? 'portal_street' : 'portal_short');
  S.gap = Math.min(GAP_MAX, S.gap + PORTAL.GAP_GIVE);
  S.invulnT = Math.max(S.invulnT, PORTAL.INVULN);
  S.scoreF += 40;
  S.sliding = false;
  S.slideT = 0;
  S.zip = null;                       // 门里不带着索走
  if (plan.kind === 'street') S.doubleT = Math.max(S.doubleT, PORTAL.DOUBLE);

  syncRoute(S);                       // 先同步街号，再让传送门的提示压在上面
  S.toast = {
    text: (plan.kind === 'street')
      ? ('穿过门 · ' + plan.name + '，双倍分 ' + PORTAL.DOUBLE + ' 秒')
      : ('抄了近道 · ' + Math.round(skipM) + ' 米，汤退一步'),
    color: plan.kind === 'street' ? '#B8A6FF' : '#8AD8FF'
  };
  S.toastT = 2.0;
  burst(S, playerX(S), P.GY - 80, 20, plan.kind === 'street' ? '#B8A6FF' : '#8AD8FF', 340);
  burst(S, playerX(S), P.GY - 40, 12, '#F0D98A', 260);
}

/* ---------------- 陷阱 ----------------
 * 与障碍同一套几何判定，差别只在"没过去之后发生什么"：
 * 障碍扣汤，陷阱给你挂状态。所以这里不做通用的 onHit，
 * 而是单独一条路径，免得两边互相污染。
 */
function onTrap(S, tr){
  tr.hit = true;
  // 无敌类状态照样免罚：这几秒里"我什么都不怕"的爽感不能打折
  if (S.shieldT > 0 || S.dashT > 0 || S.invulnT > 0 || S.wokT > 0){
    tr.broke = true;
    tr.bt = 0.5;
    burst(S, playerX(S), P.GY - 60, 12, '#F0D98A', 300);
    return;
  }

  var d = tr.def;
  var st = D.styleById(S.style);
  S.trapsHit[d.id] = 1;   // 成就「该来的都来」数的是踩过几种，不是踩了几次
  say(S, d.id);          // 陷阱 id 与语音 id 同名：oil / nail / hole / press
  if (d.gap > 0) S.gap -= d.gap * st.hitNear;
  if (d.slowT > 0){
    S.slickT = Math.max(S.slickT, d.slowT);
    S.slickTMax = Math.max(S.slickTMax, S.slickT);
    S.slickK = Math.min(S.slickK, d.slowK);
  }
  if (d.stun > 0) S.stunT = Math.max(S.stunT, d.stun);

  S.hitSlow = Math.max(S.hitSlow, 0.75);
  S.noRestoreT = Math.max(S.noRestoreT, 1.2);
  S.hurtT = 0.42;
  S.shake = 0.5;
  S.flashHit = 0.85;
  S.combo = 0;
  S.wok = 0;
  S.toast = { text: d.msg, color:'#FF7A52' };
  S.toastT = 1.2;
  say(S, 'hit');
  burst(S, playerX(S), P.GY - 34, 12, '#E8A03C', 250);
  if (S.gap <= 0){ S.gap = 0; die(S); }
}

/* 世界层不碰音频：只把"这一帧该说哪句"塞进队列，
 * 由主循环取走交给 run_voice。这样 node 里跑逻辑测试完全不受影响。 */
function say(S, id){
  if (!S.vq) S.vq = [];
  if (S.vq.length < 4) S.vq.push(id);
}

function openChest(S, ch, dz){
  var loot = rollLoot(ch.high ? D.CHEST.HIGH : D.CHEST.LOW);
  var x = projXLane((S.duo && S.duo.on) ? PLAYER_LANE : 0, dz), y = projY(dz, ch.hy);
  var st = D.styleById(S.style);
  S.pick++;                             // 每箱 10 分
  S.combo++;

  // 收益倍率：跑法（贪婪翻倍）× 沸腾（贴着汤跑再翻倍）
  var mult = st.loot * (S.gap < D.BOIL.GAP ? D.BOIL.LOOT_MULT : 1);
  if (S.gap < D.BOIL.GAP) say(S, 'boil');

  // 锅气：开一箱攒一层；爆炒期间不再累积，否则会自己续上无限无敌
  S.wokIdle = 0;
  if (S.wokT <= 0){
    S.wok = Math.min(D.WOK.MAX, S.wok + 1);
    if (S.wok >= D.WOK.BURST){
      // 这里不清零：让玩家看见五格攒满的那一瞬，爆炒结束才泄掉
      S.wokT = D.WOK.BURST_T;
      S.wokPop = 1;
      S.toast = { text: '爆炒！' + D.WOK.BURST_T + ' 秒无敌，箱子自己飞过来', color:'#F0D98A' };
      S.toastT = 1.4;
      say(S, 'burst');
      burst(S, playerX(S), P.GY - 70, 18, '#F0D98A', 340);
    }
  }

  if (loot.k === 'coin'){
    var n = Math.max(1, Math.round(loot.n * mult));
    S.chili += n;
    burst(S, x, y, n >= 8 ? 14 : 7, '#E8A03C', 220);
    if (n >= 5 && !S.toast){
      S.toast = { text: '宝箱 · 辣椒 +' + n + (mult > 1 ? '（×' + mult.toFixed(1) + '）' : ''), color:'#F0D98A' };
      S.toastT = 1.0;
    }
  } else {
    applyItem(S, rollItemDef(), x, y);
  }
  if (S.combo === 5){
    say(S, 'chest5');                 // 第五个箱：旁白忍不住核一句手气
  } else if (S.combo % 4 === 0 && !S.toast){
    S.toast = { text: '连开 ' + S.combo + ' 箱', color:'#F0D98A' };
    S.toastT = 0.9;
    say(S, 'combo');
  } else {
    say(S, 'chest');
  }
  recalcScore(S);
}

/* ---------------- 状态切换 ---------------- */
function reset(S){
  var best = S.best;
  var style = S.style;          // 跑法是玩家在开场选的，重开一局不该被重置
  var st = create();
  for (var k in st) S[k] = st[k];
  S.best = best;
  S.style = style || 'steady';
  // 开局先铺几个，别让第一屏是空的
  S.nextSpawn = 980;
  spawnNext(S);
  spawnNext(S);
  S.nextPick = 760;
  return S;
}

function start(S, loadout){
  reset(S);
  S.phase = 'play';
  S.toast = { text: D.LINES.start[Math.floor(Math.random()*D.LINES.start.length)], color:'#F0D98A' };
  S.toastT = 1.6;
  // 起跑时只让一个人说话：角色喊"烫起走"，或者旁白招呼一声
  say(S, Math.random() < 0.55 ? 'start' : 'n_start');
  // 商城道具开局带入：买的时候标了开关，进这局的自动消耗
  // 值是等级（1 基础 / 2 强化），没有这个 key 就是没买
  if (loadout){
    var lv = function(k){ return loadout[k] || 0; };
    if (lv('i_mask'))   S.shieldT = lv('i_mask') >= 2 ? 8 : 5;
    if (lv('i_dragon')) S.dashT   = lv('i_dragon') >= 2 ? 4.5 : 3;
    if (lv('i_double')) S.doubleT = lv('i_double') >= 2 ? 12 : 8;
    if (lv('i_tripe'))  S.gap = Math.min(GAP_MAX, S.gap + (lv('i_tripe') >= 2 ? 3.6 : 2.4));
    if (lv('i_revive')) S.revivesLeft = lv('i_revive') >= 2 ? 3 : 2;
  }
}

/* ---------------- 组队赛跑 ----------------
 * 和单跑的区别只有三处：多一个跑者、障碍分道、以及起跑前有 3 秒倒计时。
 * 倒计时不是装饰：它把"起跑"这件事从自动发生的变成一次仪式，
 * 两个人站定、汤在身后烧开、数完三下才准动——这 3 秒就是这个模式的身份。
 */
function startDuo(S, loadout, opt){
  start(S, loadout);

  var d = newDuo();
  d.on = true;
  d.name = (opt && opt.name) || D.MATE_NAMES[Math.floor(Math.random() * D.MATE_NAMES.length)];
  d.mate.skinId = (opt && opt.skinId) || 'bangbang';
  d.mate.wx = S.worldX;
  d.count = DUO.COUNT;

  // 已经铺好的障碍要重新分道：start() 是按单跑语义生成的，全是横跨整条路
  var probe = { duo: d };
  for (var i=0;i<S.obstacles.length;i++) S.obstacles[i].lane = pickLane(probe);
  for (i=0;i<S.chests.length;i++) S.chests[i].lane = PLAYER_LANE;

  S.duo = d;
  S.phase = 'countdown';
  S.speed = 0;
  S.toast = null;
  S.toastT = 0;
  // 起跑那句留给倒计时结束：这里只报数
  if (S.vq) S.vq.length = 0;
  say(S, 'cd' + Math.round(DUO.COUNT));
  return S;
}

/* ---------------- 队友 ----------------
 * 队友不是"另一个玩家"，他是这条跑道上的另一个人：
 * 会看障碍、会犹豫、会失误——失误率写死在 DUO.MATE_MISS 里，
 * 所以一次完美的队伍成绩永远有他的一份运气。
 */

function mateJump(S){
  var m = S.duo.mate;
  if (m.onGround){
    m.vy = P.JUMP_V;
    m.onGround = false;
    m.jumps = 1;
    m.sliding = false;
    m.slideT = 0;
    m.airVx = m.vx;      // 起跳时的水平速度带在身上，空中不再塌
    return true;
  }
  /* 二段跳：玩家有，他也得有。
   * 一个跳跃滞空 0.74 秒、要飞出去 440px，而障碍间隔只有 600px 上下，
   * 不给他二段跳的话，"连着两个要跳的坎"对他是物理死局——
   * 那不是他笨，是规则没给他留活路。 */
  if (m.jumps < 2){
    m.vy = P.JUMP2_V;
    m.jumps = 2;
    return true;
  }
  return false;
}

function mateSlide(S){
  var m = S.duo.mate;
  if (!m.onGround || m.sliding) return false;
  m.sliding = true;
  m.slideT = P.SLIDE_T;
  return true;
}

/* 队友挨烫：他自己没有血条，扣的是全队共用的那锅汤 */
function mateHit(S, ob){
  var m = S.duo.mate;
  /* 队友用自己的命中标记：横跨两道的障碍两个人都会撞上，
   * 共用一个 hit 的话谁先撞谁把另一个"挡"掉了。 */
  ob.mHit = true;
  m.hitT = 0.5;
  S.gap -= DUO.MATE_HIT * D.styleById(S.style).hitNear;
  S.noRestoreT = Math.max(S.noRestoreT, 0.9);
  S.shake = Math.max(S.shake, 0.22);
  S.duo.hitMsg = '队友遭烫了';
  S.duo.hitMsgT = 1.1;
  S.duo.mateHits++;
  say(S, 'duo_hit');
  burst(S, mateX(S), P.GY - 80, 8, '#D8402A', 200);
  if (S.gap <= 0){ S.gap = 0; die(S); }
}

/* 判定区半宽：障碍半宽 + 跑者半深。
 * 和碰撞判定里的 span = w/2 + 18 必须一致，否则算出来的时机和实际不符。 */
var REACH = 18;

/* 这个障碍"该在还剩几秒进判定区的时候动"——按物理反算，不猜。
 *
 * 为什么不能用常量：判定区宽度是固定的，可穿过去要多久完全看速度。
 *   低速 330px/s 穿过一列 266px 的车厢要 0.8 秒，高速 720px/s 只要 0.37 秒。
 * 而滞空时间是死的（0.74 秒）、滑铲也是死的（0.62 秒），
 * 一份写死的提前量必然有一头崩：快了撞在上升段，慢了落在判定区里。
 * 之前 0.30 / 0.36 / 0.54 全试过，失误率在 21%~47% 之间乱跳，就是这个原因。
 *
 * 返回的是"进判定区那一刻距现在"的可接受区间 [lo, hi]（秒）。
 * 落在区间里就能过；具体取哪一点，调用处还会往前偏一点，见 mateThink。
 */
function mateWindow(ob, spd){
  var tz = (ob.w + REACH * 2) / spd;        // 从进判定区到出判定区
  if (ob.def.need === 'jump'){
    var A = -P.JUMP_V, B = P.GRAV * 0.5;    // 离地高度 y(t) = A·t − B·t²
    var H = ob.h - 6;                       // 和碰撞判定同一个门槛
  /* 超高障碍（tall）：单跳顶点 167 够不着 200 上下，窗口按"二段跳轨迹"算。
   * 二段跳在轨迹顶点才点（mateThink 里等 vy 回到 0 附近才补第二下），
   * 所以整条轨迹是：0 → 顶点 h1（用时 tu ≈ 0.37s）→ 以第二段初速 v2 再冲。
   * 第二段离地高度 y2(τ) = h1 + v2·τ − B·τ²，解 y2 = H 得 τ 区间 [u1,u2]；
   * 起跳时刻的窗口 = [tu + u1, tu + u2 − tz]：进区时已拉高、出区时还没落下。 */
  if (ob.def.tall){
    var h1 = A * A / (4 * B);             // 一段顶点 ≈ 167
    if (H > h1) {                         // 门槛比一段顶点高才走二段跳算式
      var tu = A / (2 * B);               // 升到一段顶点用时 ≈ 0.37s
      var v2 = -P.JUMP2_V, disc2 = v2 * v2 - 4 * B * (H - h1);
      if (disc2 < 0) return null;         // 二段顶点也够不着，谁也没办法
      var sq2 = Math.sqrt(disc2);
      var u1 = (v2 - sq2) / (2 * B), u2 = (v2 + sq2) / (2 * B);
      if (tu + u2 - tz <= tu + u1) return { lo: tu + u1, hi: tu + u1, tz: tz, two: 1 };
      return { lo: tu + u1, hi: tu + u2 - tz, tz: tz, two: 1 };
    }
  }
    var disc = A * A - 4 * B * H;
    if (disc < 0) return null;              // 这个高度跳不过去，谁也没办法
    var sq = Math.sqrt(disc);
    var t1 = (A - sq) / (2 * B);            // 升到障碍高
    var t2 = (A + sq) / (2 * B);            // 落回障碍高
    /* 必须在"还在空中"的时候走完整个判定区：进区不早于 t1，出区不晚于 t2。
     * 若 t2 − tz < t1，窗口被压没了——这一下必撞，只能按最早时机尽力一跳 */
    if (t2 - tz <= t1) return { lo: t1, hi: t1, tz: tz };
    return { lo: t1, hi: t2 - tz, tz: tz };
  }
  var sd = P.SLIDE_T;
  if (sd - tz <= 0) return { lo: 0, hi: 0, tz: tz };  // 太宽了，一铲盖不住
  return { lo: 0, hi: sd - tz, tz: tz };
}

/* 队友的脑子：找自己道上最近的障碍，等一小会儿再动。
 * pending 让"犹豫"看得见——他不会在障碍进视野的同一帧就起跳。
 *
 * 时序是这样拆的：
 *   1. 认下障碍（pending）→ 摇一次反应时间、掷一次失误骰子，各一次
 *   2. 还早 → 什么都不做，继续跑（这段不计入反应时间）
 *   3. 等到「再等下去就赶不上窗口」→ 开始等反应
 *   4. 反应等完 → 起跳 / 滑铲
 * 反应时间因此只影响"他看起来犹豫了多久"，不影响准头——
 * 准头交给物理算，犹豫交给骰子，两件事分开才调得动。 */
function mateThink(S, dt){
  var m = S.duo.mate;
  var best = null, bd = 1e9;
  for (var i=0;i<S.obstacles.length;i++){
    var ob = S.obstacles[i];
    if (ob.mHit || ob.broke) continue;
    if (!laneHits(ob.lane, MATE_LANE)) continue;
    var d = ob.wx - ob.w / 2 - m.wx;
    if (d < -60 || d > 760) continue;
    if (d < bd){ bd = d; best = ob; }
  }
  if (!best){ m.pending = null; return; }

  /* 速度必须按队友自己的算，不能按玩家的。
   * 被绳子拽着追人的时候他比玩家快得多，用玩家的速度算，
   * 他会"以为还有 0.3 秒其实只剩 0.18 秒"——难度看着没变，他却一路撞。 */
  var spd = m.vx > 120 ? m.vx : S.speed;
  if (spd < 1) return;

  if (m.pending !== best){
    m.pending = best;
    m.react = DUO.MATE_REACT * (0.65 + Math.random() * 0.8);
    // 骰子在这里掷一次，不是每帧掷——每帧掷会把 9% 放大成必然失误
    if (Math.random() < DUO.MATE_MISS) best.mskip = 1;
    return;
  }
  if (best.mDone) return;          // 已经为这个障碍做过动作，别再补一次

  /* 超高障碍的第二跳：第一跳已经起跳（tallAct 标记），
   * 现在等轨迹顶点——vy 接近 0 时补第二下，正好接 mateWindow 的算式。
   * 这段不重新掷反应时间：犹豫一次就够了，空中那下是本能。 */
  if (best.tallAct){
    if (m.onGround){ best.mDone = 1; return; }        // 没等到顶点就落地了（被减速等），这坎只能认
    if (m.jumps < 2 && m.vy > -80) mateJump(S);        // vy>-80≈顶点附近，二段跳拉满
    if (m.jumps >= 2) best.mDone = 1;                  // 两下都点齐了，功课做完
    return;
  }

  var win = mateWindow(best, spd);
  if (!win) return;                // 物理上过不去，不白费动作
  var te = (bd - REACH) / spd;     // 还有多久进判定区
  /* 窗口中点最稳，但这里故意往前挪一点：
   * 队友可能在空中被减速（玩家在前面挨一下、绳子反向拽），
   * 一旦慢下来，同样是 0.2 秒的路程要跑 0.5 秒——晚起跳的人就会落在判定区里。
   * 早一点跳，余量留在落地那一头，正好挡住这种掉速。 */
  var teStar = Math.min(win.hi, win.lo + 0.035 + (win.hi - win.lo) * 0.3);
  // 动作要落在 te = teStar，所以现在就得开始等反应了
  if (te - m.react > teStar) return;

  m.react -= dt;
  if (m.react > 0) return;
  if (best.mskip){ best.mDone = 1; return; }

  var acted = false;
  if (best.def.need === 'jump') acted = mateJump(S);
  else if (te > -0.12) acted = mateSlide(S);
  /* 做成了就记在障碍自己身上：下一个障碍来了才会再动一次，
   * 否则空中的每一帧都会再叫一次 mateJump，二段跳瞬间被烧光 */
  if (acted){
    if (win.two) best.tallAct = 1;   // 二段跳障碍：先不结算，等顶点补第二下
    else best.mDone = 1;
  }
  else m.react = 0.08;             // 没做成（在空中 / 正在铲）隔一会儿再试，别每帧硬按
}

/* 还压在横梁底下吗？队友滑铲收尾要用它——
 * 铲一次 0.62 秒，一列 230px 的车厢在 700px/s 时 0.38 秒就过完了，
 * 可要是前面玩家挨了一下、全场速度掉到 200，穿过它要 1.3 秒，
 * 铲到一半就站起来，人还卡在车厢里。这种时候他不起来，就贴着地爬过去。 */
function mateUnderBeam(S, m){
  for (var i=0;i<S.obstacles.length;i++){
    var ob = S.obstacles[i];
    if (ob.def.need !== 'slide' || ob.mHit || ob.broke) continue;
    if (!laneHits(ob.lane, MATE_LANE)) continue;
    if (Math.abs(ob.wx - m.wx) < ob.w / 2 + 26) return true;
  }
  return false;
}

function mateUpdate(S, dt, playerVx){
  var d = S.duo, m = d.mate;

  // 位置：跟着玩家的速度跑，但允许 ±5% 起伏，两个人不会像绑在一条钢条上
  var err = m.wx - S.worldX;
  var mvx = playerVx * (1 + DUO.MATE_JIT * Math.sin(S.t * 0.8 + 1.7));
  if (m.hitT > 0) mvx *= 0.4;
  /* 绳子拉拽限速：追人是"加速度"，不是弹弓。
   * 不限的话落后 400px 一帧就补回 400px/s，他会以两倍速冲进障碍。 */
  var pullMax = playerVx * 0.55;
  if (err > DUO.ROPE) mvx -= Math.min(pullMax, (err - DUO.ROPE) * DUO.PULL);
  else if (err < -DUO.ROPE) mvx += Math.min(pullMax, (-err - DUO.ROPE) * DUO.PULL);
  if (mvx < 0) mvx = 0;
  /* 空中保留起跳惯性：跳起来之后不跟着地面一起减速。
   * 不这么做的话，玩家在前面撞一下（hitSlow），队友的速度当场掉到三分之一，
   * 人是跳起来了，可穿过判定区要的时间翻三倍，落下来正好压在障碍上——
   * 看起来像他菜，其实是队友在替玩家的失误挨罚。 */
  if (!m.onGround && m.airVx > mvx) mvx = m.airVx;
  m.vx = mvx;
  m.wx += mvx * dt;

  // 垂直物理与玩家同一套参数：两个人跳过同一个坎，看起来才是一路人
  if (!m.onGround){
    m.vy += P.GRAV * dt;
    m.py += m.vy * dt;
    if (m.py >= P.GY){ m.py = P.GY; m.vy = 0; m.onGround = true; m.jumps = 0; }
  }
  if (m.sliding){
    m.slideT -= dt;
    if (!m.onGround) m.sliding = false;
    else if (m.slideT <= 0 && !mateUnderBeam(S, m)) m.sliding = false;
  }
  if (m.hitT > 0) m.hitT -= dt;
  if (d.hitMsgT > 0) d.hitMsgT -= dt;

  mateThink(S, dt);

  // 碰撞：队友用他自己的纵深位置判定，所以绳子把谁拉开，谁就先吃亏
  var pHalf = 18;
  for (var i=0;i<S.obstacles.length;i++){
    var ob = S.obstacles[i];
    if (ob.mHit || ob.broke) continue;
    if (!laneHits(ob.lane, MATE_LANE)) continue;
    var dz = ob.wx - m.wx;
    var span = ob.w / 2 + pHalf;
    if (dz > span || dz < -span) continue;
    var cleared = (ob.def.need === 'jump')
      ? (P.GY - m.py) > ob.h - 6
      : m.sliding;
    if (!cleared) mateHit(S, ob);
    if (S.phase !== 'play') return;
  }

  // 绳子张力：给绘制和 HUD 用（逻辑已经通过上面的速度修正生效）
  d.rope = Math.min(1.6, Math.abs(m.wx - S.worldX) / DUO.ROPE);
  d.mateDist = m.wx * P.M_PER_PX;
  if (d.rope > d.maxGap) d.maxGap = d.rope;
}

/* ---------------- 操作 ---------------- */

function jump(S){
  if (S.phase !== 'play') return false;
  if (S.stunT > 0) return false;      // 被落锤砸晕的那 0.7 秒，按了也不动
  if (S.zip) return false;            // 索上不能跳：抓着缆呢
  if (S.onGround){
    S.vy = P.JUMP_V;
    S.onGround = false;
    S.jumps = 1;
    S.sliding = false;
    S.slideT = 0;
    S.nJump++;
    puff(S, playerX(S), P.GY, 6, '#D8CBB2');
    return true;
  }
  if (S.jumps < 2){
    S.vy = P.JUMP2_V * D.styleById(S.style).jump2;
    S.jumps = 2;
    S.airFlip = 1;                  // 空翻相位从 1 走到 0，绘制层拿它转身体
    S.nJump++;                      // 二段跳也算一次：成就数的是"跳了多少下"
    puff(S, playerX(S), S.py, 7, '#F0D98A');
    return true;
  }
  return false;
}

function slide(S){
  if (S.phase !== 'play') return false;
  if (S.stunT > 0) return false;
  if (S.zip){
    // 索上滑铲 = 提前松手：想早点落地抢开下面的宝箱，代价是放弃索上的恢复
    releaseZip(S);
    return true;
  }
  if (!S.onGround){
    // 空中下滑：快速落地，手感上比干等强
    S.vy = Math.max(S.vy, 620);
    return true;
  }
  if (S.sliding) return false;
  S.sliding = true;
  S.slideT = P.SLIDE_T * D.styleById(S.style).slide;
  S.nSlide++;                        // 只数真的铲下去，索上松手 / 空中快速落地不算
  /* 扬尘从两只脚底下起，不从人身正中起。
   * 原来从 (playerX, P.GY) 打一团，粒子往上飘，正好糊在衣服上——
   * 站起来的那一帧看是"踩起的尘"，趴下去的那一帧就成了胸口一块脏斑。
   * 分到 ±16 两侧、起点压到地面、初速往下多给一点，尘才从身底下甩出去。 */
  puff(S, playerX(S) - 16, P.GY + 2, 3, '#C9BCA2', 1);
  puff(S, playerX(S) + 16, P.GY + 2, 3, '#C9BCA2', 1);
  return true;
}

/* ---------------- 粒子 ---------------- */

function puff(S, x, y, n, color, downBias){
  /* downBias：尘往哪个方向甩。默认仍往上飘（落地、撞墙这类原地扬尘），
   * 滑铲那一下传 1，改成往地面两侧压着散——尘贴地才有"刮过去"的速度感。 */
  for (var i=0;i<n;i++){
    S.fx.push({
      x: x, y: y,
      vx: (downBias ? (Math.random() - 0.5) * 220 : -60 - Math.random() * 160),
      vy: (downBias ? 20 + Math.random() * 70 : -40 - Math.random() * 130),
      r: 2 + Math.random() * 4,
      life: 0, max: 0.3 + Math.random() * 0.4,
      c: color
    });
  }
}

function burst(S, x, y, n, color, spd){
  for (var i=0;i<n;i++){
    var a = Math.random() * Math.PI * 2, v = (spd || 260) * (0.35 + Math.random());
    S.fx.push({
      x: x, y: y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 90,
      r: 2 + Math.random() * 5,
      life: 0, max: 0.4 + Math.random() * 0.5,
      c: color
    });
  }
}

/* ---------------- 碰撞 ---------------- */

/* 伪 3D 投影（跑道前方距离 z → 屏幕坐标）。
 * 只给粒子/特效用：逻辑判定本身全是纵向的，不需要投影。 */
function pscale(z){ return P.CAM_F / (P.CAM_F + Math.max(0, z)); }
/* 车道上的投影：组队模式下两个人各自站在一条道上，
 * 挨烫的火花要炸在本人身上，不能两个人共用一个屏幕中心。 */
function projXLane(lane, z){
  return P.W / 2 + (lane || 0) * P.ROAD_HALF * DUO.LANE * pscale(z);
}
function playerX(S){ return (S.duo && S.duo.on) ? projXLane(PLAYER_LANE, 0) : P.W / 2; }
function mateX(S){ return projXLane(MATE_LANE, 0); }
function projY(z, hy){
  var s = pscale(z);
  return P.HORIZON + (P.GY - P.HORIZON) * s - hy * s;
}

function onHit(S, ob){
  ob.hit = true;
  if (S.shieldT > 0 || S.dashT > 0 || S.invulnT > 0 || S.wokT > 0){
    ob.broke = true; ob.bt = 0.5;
    burst(S, playerX(S), P.GY - 60, 12, '#F0D98A', 300);
    return;
  }
  var st = D.styleById(S.style);
  S.hits++;
  S.gap -= HIT_NEAR * st.hitNear;
  S.hitSlow = P.HIT_SLOW;
  S.noRestoreT = NO_RESTORE;
  S.hurtT = 0.46;
  S.shake = 0.55;
  S.flashHit = 1;
  S.combo = 0;
  S.wok = 0;            // 锅气断了：这是"贴着跑"最直接的代价
  S.wokIdle = 0;
  S.toast = { text: D.LINES.hit[Math.floor(Math.random()*D.LINES.hit.length)], color:'#FF8A5C' };
  S.toastT = 1.0;
  say(S, 'hit');
  burst(S, playerX(S), S.py - 50, 10, '#D8402A', 240);
  if (S.gap <= 0){ S.gap = 0; die(S); }
}

function die(S){
  if (S.phase !== 'play') return;
  S.phase = 'dead';
  S.deathAt = S.dist;
  S.speed = 0;
  burst(S, playerX(S), P.GY - 50, 22, '#D8402A', 340);
  say(S, 'dead');
}

/* ---------------- 复活 ---------------- */

function revive(S){
  if (S.revivesLeft <= 0) return false;
  S.revivesLeft--;
  S.reviveUsed = S.revivesLeft <= 0;
  S.revived = true;
  S.phase = 'play';
  S.gap = 3.0;
  S.noRestoreT = 0;
  S.invulnT = 1.7;
  S.zip = null;          // 索上死的，复活就回到地面——不能带着挂索状态继续飞
  S.stunT = 0;
  S.slickT = 0;
  S.slickTMax = 0;
  S.slickK = 1;
  S.hitSlow = 0;
  S.vy = -520;
  S.py = P.GY;
  S.onGround = false;
  S.toast = { text: D.LINES.revive[Math.floor(Math.random()*D.LINES.revive.length)], color:'#7EE0B8' };
  S.toastT = 1.5;
  say(S, 'revive');
  burst(S, playerX(S), P.GY - 60, 18, '#F0D98A', 300);
  return true;
}

function giveUp(S){
  S.phase = 'over';
  S.deathAt = S.dist;
  if (S.score > S.best) S.best = S.score;
}

/* ---------------- 主更新 ---------------- */

function update(S, dt){
  S.t += dt;
  S.soupT += dt;

  /* ---- 起跑倒计时 ----
   * 整个世界在这里冻住：不推进、不生成、不判定、道具计时也不走。
   * "动不了"必须是真的动不了——如果只是挡住输入，速度还在跑，
   * 那就成了"看不见但已经在跑"，倒计时就白设了。 */
  if (S.phase === 'countdown'){
    var dd = S.duo;
    var before = Math.ceil(dd.count);
    dd.count -= dt;
    if (dd.count <= 0){
      dd.count = 0;
      S.phase = 'play';
      // 把倒计时耗掉的时间从速度曲线上抹掉，起跑速度不受这三秒影响
      S.t = Math.max(0, S.t - DUO.COUNT);
      S.speed = P.SPEED0;
      S.toast = { text: D.LINES.start[Math.floor(Math.random()*D.LINES.start.length)], color:'#F0D98A' };
      S.toastT = 1.5;
      say(S, 'start');
    } else if (Math.ceil(dd.count) !== before){
      say(S, 'cd' + Math.ceil(dd.count));
    }
    return;
  }

  // 视觉量即使死了也继续走，不然画面会僵住
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.2);
  if (S.flashHit > 0) S.flashHit = Math.max(0, S.flashHit - dt * 2.6);
  if (S.toastT > 0) S.toastT -= dt;
  if (S.bubbleT > 0){
    S.bubbleT -= dt;
    if (S.bubbleT <= 0) S.bubble = null;
  }
  if (S.hurtT > 0) S.hurtT -= dt;
  if (S.landT > 0) S.landT -= dt;
  if (S.airFlip > 0) S.airFlip = Math.max(0, S.airFlip - dt * 2.2);   // 空翻约 0.45 秒转完
  if (S.shieldT > 0) S.shieldT -= dt;
  if (S.dashT > 0) S.dashT -= dt;
  if (S.doubleT > 0) S.doubleT -= dt;
  if (S.invulnT > 0) S.invulnT -= dt;
  if (S.stunT > 0) S.stunT -= dt;
  if (S.slickT > 0){
    S.slickT -= dt;
    if (S.slickT <= 0){ S.slickT = 0; S.slickK = 1; S.slickTMax = 0; }
  }

  for (var i=S.fx.length-1; i>=0; i--){
    var f = S.fx[i];
    f.life += dt;
    if (f.life > f.max){ S.fx.splice(i, 1); continue; }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.vy += 900 * dt;
  }

  // 汤里的气泡：背后视角的汤从屏幕下缘追上来，气泡撒在下半屏，
  // 画的时候只画汤面以下的那些（安全时汤在屏幕外，气泡自然也看不见）。
  if (S.bubbles.length < 16 && Math.random() < dt * 14){
    S.bubbles.push({
      x: Math.random() * P.W,
      y: P.H * 0.42 + Math.random() * P.H * 0.6,
      r: 2 + Math.random() * 6,
      vy: -30 - Math.random() * 60,
      life: 0, max: 0.8 + Math.random() * 1.0
    });
  }
  for (var b=S.bubbles.length-1; b>=0; b--){
    var bb = S.bubbles[b];
    bb.life += dt; bb.y += bb.vy * dt;
    if (bb.life > bb.max) S.bubbles.splice(b, 1);
  }

  if (S.phase !== 'play') return;

  // 速度：先按时间 ramp 到 SPEED_MAX；之后由距离接棒——
  // 每 1000 米再 +18，直到硬顶。距离没有终点，难度也就永不封盘。
  var base = Math.min(P.SPEED_MAX, P.SPEED0 + S.t * P.SPEED_RAMP);
  var extra = Math.max(0, (S.dist - 600) / 1000) * DF.SPEED_PER_1000M;
  S.speed = Math.min(P.SPEED_HARD, base + extra);

  var vx = S.speed;
  if (S.hitSlow > 0){
    S.hitSlow -= dt;
    vx = S.speed * 0.26;
  }
  if (S.dashT > 0) vx = S.speed * 1.55;
  if (S.zip) vx = S.speed * ZIP.SPEED;    // 索上比冲刺更快一点：这一段就是要爽
  if (S.slickT > 0) vx *= S.slickK;       // 踩了油污：脚下打滑，速度上不去

  /* 绳子：队友被甩在后面超过一个绳长，你会被拽住。
   * 这是"组队"唯一真正的约束——不能一个人闷头冲，得等。 */
  if (S.duo.on){
    var lerr = S.duo.mate.wx - S.worldX;
    if (lerr < -DUO.ROPE){
      var over = Math.min(1, (-lerr - DUO.ROPE) / DUO.ROPE);
      vx *= 1 - (1 - DUO.LEAD_SLOW) * over;
    }
  }

  S.worldX += vx * dt;
  S.dist = S.worldX * P.M_PER_PX;
  // 换街：每 600 米报一次街名。这是"路线有很多条"唯一需要玩家感知的地方
  syncRoute(S);
  // 分数逐帧累加：吃版画时当场翻倍，而不是结算时乘一个系数
  S.scoreF += (vx * dt * P.M_PER_PX) * (S.doubleT > 0 ? 2 : 1);
  recalcScore(S);

  // 队友：他自己的位置、动作、和撞上他那个道上的东西
  if (S.duo.on){
    mateUpdate(S, dt, vx);
    if (S.phase !== 'play') return;
  }

  // 里程碑：每 500 米发一次辣椒，既是奖励也告诉玩家"这个游戏没有终点"
  if (S.dist >= S.nextMile){
    var reached = Math.round(S.nextMile);
    S.nextMile += DF.MILESTONE;
    S.chili += DF.MILESTONE_CHILI;
    if (!S.toast){
      S.toast = { text: reached + ' 米 · 辣椒 +' + DF.MILESTONE_CHILI, color:'#F0D98A' };
      S.toastT = 1.4;
      if (reached === 1000) say(S, 'mile');
      else if (reached === 3000) say(S, 'km3');
      else if (reached === 5000) say(S, 'km5');
    }
  }

  // 锅气：爆炒倒计时、断连衰减
  if (S.wokT > 0){
    S.wokT -= dt;
    if (S.wokT <= 0){ S.wokT = 0; S.wok = 0; }   // 爆炒结束，锅气泄掉
  }
  if (S.wok > 0){
    S.wokIdle += dt;
    if (S.wokIdle > D.WOK.BREAK_T) S.wok = 0;   // 长时间没开箱，锅气散掉
  }

  // 汤：撞完之后有一段危险期，这段时间不给恢复。
  // 这样"偶尔撞一下"能缓过来，"一路撞过去"必死——两者结果拉开。
  // 爆炒期间例外：汤会被推着后退，这是那三秒最直接的回报。
  // 另外两道闸门，堵的是"躺平不死"的平衡漏洞：
  // 1) 打滑 / 眩晕期间恢复只剩 30%——摔了一跤爬不起来，汤当然追得更近；
  // 2) 恢复按跑速打折（480px/s 以下掐到 25%）——你得跑起来，汤才追不上你。
  //    没有这两条，不操作的玩家会靠"撞击减速→撞得少→慢慢回汤"苟过一分钟
  //    （实测 7 局里 3 局活满 60 秒），汤距威胁名存实亡。
  var st = D.styleById(S.style);
  var spdK = Math.max(0.25, Math.min(1, (S.speed - 480) / 320));
  var restoreK = (S.slickT > 0 || S.stunT > 0 ? 0.3 : 1) * spdK;
  if (S.wokT > 0){
    S.gap = Math.min(GAP_MAX, S.gap + 3.2 * dt);
  } else if (S.noRestoreT > 0){
    S.noRestoreT -= dt;
  } else if (S.hitSlow <= 0){
    S.gap = Math.min(GAP_MAX, S.gap + RESTORE * st.restore * restoreK * dt);
  }
  if (S.gap < P_NEAR && !S.toast){
    // 靠近时偶尔喊一句
    if (Math.random() < dt * 1.4){
      S.toast = { text: D.LINES.near[Math.floor(Math.random()*D.LINES.near.length)], color:'#FF7A52' };
      S.toastT = 0.9;
      say(S, 'near');
    }
  }

  // 成就「擦边」：汤距低于 0.3 米还活着的时间。撞一次不清零——
  // 那 5 秒本来就是"在死线边上跑"，被撞断反而说明不够擦边。
  if (S.gap < 0.3) S.nearT += dt;

  // 垂直物理
  if (S.zip){
    // 挂索：脚底吊在缆高上，有一点点上下晃（缆绳的弹性），别的物理全部停摆
    S.py = P.GY - ZIP.HY + Math.sin(S.t * 5.2) * 5;
    S.vy = 0;
    S.jumps = 0;
  } else if (!S.onGround){
    S.vy += P.GRAV * dt;
    S.py += S.vy * dt;
    if (S.py >= P.GY){
      S.py = P.GY;
      S.vy = 0;
      S.onGround = true;
      S.jumps = 0;
      S.landT = 0.18;               // 落地压身 0.18 秒：蹲一下再起身
      S.airFlip = 0;                // 空翻必须在落地前结束
      puff(S, playerX(S), P.GY, 5, '#D8CBB2');
    }
  }

  // 滑铲计时
  if (S.sliding){
    S.slideT -= dt;
    if (S.slideT <= 0 || !S.onGround) S.sliding = false;
  }

  // 生成：在视野尽头之外先把障碍摆好，不要等它进画面才凭空出现
  var guard = 0;
  while (S.worldX + P.AHEAD > S.nextSpawn && guard++ < 3){
    spawnNext(S);
  }
  if (S.worldX > S.nextPick){
    spawnChests(S, S.worldX + P.AHEAD * 0.6);
    S.nextPick = S.worldX + D.CHEST.SPAWN_GAP0 + Math.random() * D.CHEST.SPAWN_RAND;
  }

  // 滑索与门洞：和障碍一样提前铺在视野外
  if (S.worldX + P.AHEAD > S.nextZip) spawnZip(S);
  if (S.worldX + P.AHEAD > S.nextGate) spawnGate(S);
  if (S.worldX + P.AHEAD > S.nextPortal) spawnPortal(S);

  // 抓索：起点扫过脚边就自动挂上去（不管在地上还是在半空，低门槛）
  for (var zi=0; zi<S.zips.length; zi++){
    var z = S.zips[zi];
    if (z.taken) continue;
    var zdz = z.wx - S.worldX;
    if (zdz < ZIP.GRAB_R && zdz > -ZIP.GRAB_R){
      grabZip(S, z);
      break;
    }
  }

  // 穿门：跑进门槛就传送，一道门只用一次
  for (var pi=0; pi<S.portals.length; pi++){
    var pt = S.portals[pi];
    if (pt.used) continue;
    var pdz = pt.wx - S.worldX;
    if (pdz < PORTAL.TRIGGER && pdz > -PORTAL.TRIGGER){
      takePortal(S, pt);
      break;
    }
  }

  // 索上：汤恢复加成；滑到头自动松手
  if (S.zip){
    S.gap = Math.min(GAP_MAX, S.gap + ZIP.RESTORE * dt);
    if (S.worldX >= S.zip.wx + S.zip.len) releaseZip(S);
  }

  // 回收已经跑过去的
  var leftEdge = S.worldX - 320;
  for (var o=S.obstacles.length-1; o>=0; o--){
    if (S.obstacles[o].wx + S.obstacles[o].w / 2 < leftEdge) S.obstacles.splice(o, 1);
  }
  for (var c=S.chests.length-1; c>=0; c--){
    if (S.chests[c].wx < leftEdge || S.chests[c].got) S.chests.splice(c, 1);
  }
  for (o=S.zips.length-1; o>=0; o--){
    if (S.zips[o].wx + ZIP.LEN < leftEdge) S.zips.splice(o, 1);
  }
  for (o=S.gates.length-1; o>=0; o--){
    if (S.gates[o].wx + GATE.W < leftEdge){
      // 门洞是纯装饰，没有判定；这里只是趁回收时记一笔"穿过去了"，
      // 给成就「穿楼过洞」用。传送门跳过去的也算穿过。
      if (S.worldX > S.gates[o].wx) S.gatesTaken++;
      S.gates.splice(o, 1);
    }
  }
  for (o=S.traps.length-1; o>=0; o--){
    if (S.traps[o].wx + S.traps[o].w / 2 < leftEdge) S.traps.splice(o, 1);
  }
  for (o=S.portals.length-1; o>=0; o--){
    if (S.portals[o].wx + PORTAL.W < leftEdge) S.portals.splice(o, 1);
  }

  // 碰撞：障碍。背后视角没有"左右躲"这回事，
  // 判定变成纵向的：障碍的纵深区间扫过玩家时，看玩家此刻的高度状态。
  //   贴地障碍 → 脚底离地高过障碍才算跳过
  //   悬空横梁 → 必须在滑铲（站着、跳起来都撞梁）
  // 挂索时整段跳过：人在 138 高的空中，脚下这些东西物理上碰不到
  var pHalf = 18;   // 玩家沿跑道的半深
  /* 第一次撞见超高障碍（头顶双箭头那种）：在它进近景时给一句怎么过的提示。
   * 只提示一次——二段跳本来就是老玩家会的能力，这里点破的是
   * "有些坎单跳够不着、要在空中再点一下"这个新规则。 */
  if (!S.tallHinted){
    for (var th=0; th<S.obstacles.length; th++){
      var oth = S.obstacles[th];
      if (!oth.def.tall || oth.hit || oth.broke) continue;
      if (!laneHits(oth.lane, PLAYER_LANE)) continue;
      var thz = oth.wx - S.worldX;
      if (thz > 120 && thz < 460){
        S.tallHinted = 1;
        S.toast = { text: '石梯坎太高——空中再点一下跳，翻过去！', color:'#F0C860' };
        S.toastT = 1.6;
        break;
      }
    }
  }
  if (!S.zip){
  for (var oi=0; oi<S.obstacles.length; oi++){
    var ob = S.obstacles[oi];
    if (ob.hit) continue;
    if (ob.broke){ ob.bt -= dt; continue; }
    if (!laneHits(ob.lane, PLAYER_LANE)) continue;   // 队友道上的东西不归玩家管
    var dz = ob.wx - S.worldX;
    var span = ob.w / 2 + pHalf;
    if (dz > span || dz < -span) continue;
    var cleared;
    if (ob.def.need === 'jump') cleared = (P.GY - S.py) > ob.h - 6;
    else cleared = S.sliding;
    if (!cleared){
      onHit(S, ob);
      if (S.phase !== 'play') return;
    }
  }

  /* 陷阱：判定与障碍完全同构（跳过 / 铲过），只是没过去之后挂状态。
     放在障碍之后判：同一帧里如果先撞障碍、人被烫死，就不该再吃一次陷阱。 */
  for (var ti=0; ti<S.traps.length; ti++){
    var tr = S.traps[ti];
    if (tr.hit) continue;
    if (tr.broke){ tr.bt -= dt; continue; }
    if (!laneHits(tr.lane, PLAYER_LANE)) continue;
    var tdz = tr.wx - S.worldX;
    var tspan = tr.w / 2 + pHalf;
    if (tdz > tspan || tdz < -tspan) continue;
    var tok;
    if (tr.def.need === 'jump') tok = (P.GY - S.py) > tr.h - 6;
    else tok = S.sliding;
    if (!tok){
      onTrap(S, tr);
      if (S.phase !== 'play') return;
    }
  }
  }

  // 宝箱：用（前方距离，离地高度）做圆判定——低箱跑过就开，高箱要跳。
  // 爆炒期间判定放宽：高箱也会自己「飞」进手里，那三秒不用管位置。
  // 挂索时同理：人从空中扫过整条索，索下这段的箱子跟着顺走。
  var burstOn = S.wokT > 0;
  var zipOn = !!S.zip;
  var reachZ = burstOn ? D.WOK.ABSORB_R : (zipOn ? 150 : 130);
  for (var ci=0; ci<S.chests.length; ci++){
    var ch = S.chests[ci];
    if (ch.got) continue;
    var cdz = ch.wx - S.worldX;
    if (cdz < -70 || cdz > reachZ) continue;
    var phC = S.sliding ? P.P_SLIDE_H / 2 : P.P_H / 2;
    var pcC = (P.GY - S.py) + phC;        // 玩家中心离地多高
    var dhC = (burstOn || zipOn) ? 0 : ch.hy - pcC;  // 爆炒/挂索时忽略高度差
    var rr = (burstOn || zipOn) ? D.WOK.ABSORB_R : 62;
    if (cdz * cdz + dhC * dhC < rr * rr){
      ch.got = true;
      openChest(S, ch, cdz);
    }
  }

  // 被烫到
  if (S.gap <= 0) die(S);
}

/* ---------------- 分数 ----------------
 * 分数只在一处算：锅气每层 +8%，爆炒期间再叠 50%。
 * 之前分数在 update / applyItem / 开箱三个地方各写一遍，加倍率必然漏一处，
 * 所以统一收成一个函数——什么时候改倍率，改这里就够了。
 */
function scoreMult(S){
  return 1 + S.wok * D.WOK.SCORE_PER + (S.wokT > 0 ? 0.5 : 0);
}

function recalcScore(S){
  S.score = Math.floor(S.scoreF * scoreMult(S)) + S.pick * 10;
}

function applyItem(S, def, x, y){
  if (def.id === 'mask') S.shieldT = 5;
  else if (def.id === 'dragon') S.dashT = 3;
  else if (def.id === 'silk') S.gap = Math.min(GAP_MAX, S.gap + 2.0);
  else if (def.id === 'tripe') S.gap = Math.min(GAP_MAX, S.gap + 2.4);
  else if (def.id === 'print') S.doubleT = 8;
  // 记一笔"这个道具用过"，结算时累加进 SAVE.stats.itemUse（成就用）
  if (!S.itemsUsed) S.itemsUsed = {};
  S.itemsUsed[def.id] = (S.itemsUsed[def.id] || 0) + 1;
  // 加进累加器，不能只改 S.score（它每帧由 scoreF 重算，会被覆盖掉）；
  // 同时立刻重算一次 score，这样吃到的当帧 HUD 数字就跳，不用等下一帧。
  S.scoreF += 30;
  recalcScore(S);
  S.toast = { text: '开箱 · ' + def.name + '：' + def.desc, color:'#7EE0B8' };
  S.toastT = 1.6;
  burst(S, x, y, 14, '#7EE0B8', 260);
}

/* ---------------- 查询 ---------------- */
function isNear(S){ return S.gap < P_NEAR; }

module.exports = {
  create: create,
  reset: reset,
  start: start,
  startDuo: startDuo,
  jump: jump,
  slide: slide,
  update: update,
  die: die,
  revive: revive,
  giveUp: giveUp,
  isNear: isNear,
  applyItem: applyItem,
  recalcScore: recalcScore,
  scoreMult: scoreMult,
  laneHits: laneHits,
  mateJump: mateJump,
  mateSlide: mateSlide,
  seedRng: seedRng,
  stopRng: stopRng,
  dailySeed: dailySeed,
  todayStr: todayStr,
  rnd: rnd,
  spawnNext: spawnNext,   // 导出只为测试：验证"同种子同赛道"时直接驱动生成器
  GAP_MAX: GAP_MAX,
  P_NEAR: P_NEAR,
  RESTORE: RESTORE,
  HIT_NEAR: HIT_NEAR,
  NO_RESTORE: NO_RESTORE,
  PLAYER_LANE: PLAYER_LANE,
  MATE_LANE: MATE_LANE,
  DUO: DUO,
  DF: DF
};
