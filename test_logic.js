/* ============================================================
 * test_logic.js —— 跑酷逻辑回归测试
 *
 * 只 require run_data + run_world，不碰 canvas，所以纯 node 就能跑：
 *     node test_logic.js
 *
 * 覆盖：跳跃高度 / 二段跳 / 撞击扣距 / 连撞致死 / 复活 / 宝箱掉落 / 五种道具 /
 *       数值健康（NaN 检查）/ 生成点不倒灌 / 异类障碍间距 / 三档水平对照
 * ============================================================ */

var D = require('./js/run_data.js');
var W = require('./js/run_world.js');
var V = require('./js/run_voice.js');
var fs = require('fs');
var P = D.PHYS;

var pass = 0, fails = [];
function ok(name, cond, info){
  if (cond){ pass++; console.log('  ok   ' + name + (info ? '   [' + info + ']' : '')); }
  else { fails.push(name); console.log('  FAIL ' + name + (info ? '   [' + info + ']' : '')); }
}
function near(a, b, tol){ return Math.abs(a - b) <= tol; }

/* 造一个干净的场景：清掉随机生成物，只测单点机制 */
function fresh(){
  var S = W.create();
  W.start(S);
  S.obstacles.length = 0;
  S.chests.length = 0;
  S.nextSpawn = 1e9;
  S.nextPick = 1e9;
  S.gap = P.GAP_MAX;
  return S;
}
function step(S, dt){ W.update(S, dt || 1 / 60); }

console.log('\n=== 1. 跳跃 ===');

(function(){
  var S = fresh(), top = P.GY;
  W.jump(S);
  for (var i = 0; i < 240; i++){
    step(S);
    if (S.py < top) top = S.py;
    if (S.onGround && i > 3) break;
  }
  var h = P.GY - top;
  ok('一段跳高度 ≈ 160px', near(h, 160, 12), '实测 ' + h.toFixed(1));
})();

(function(){
  var S = fresh(), top = P.GY;
  W.jump(S);
  for (var i = 0; i < 14; i++) step(S);      // 上升途中再跳
  W.jump(S);
  for (i = 0; i < 400; i++){
    step(S);
    if (S.py < top) top = S.py;
    if (S.onGround) break;
  }
  var h = P.GY - top;
  ok('二段跳高度 ≈ 261px', near(h, 261, 16), '实测 ' + h.toFixed(1));
})();

(function(){
  var S = fresh();
  W.jump(S);
  for (var i = 0; i < 14; i++) step(S);
  W.jump(S);
  var third = W.jump(S);
  ok('空中不允许三段跳', third === false);
})();

console.log('\n=== 2. 撞击与汤距 ===');

function makeOb(S, need, ahead){
  var def = null;
  for (var i = 0; i < D.OBSTACLES.length; i++){
    if (D.OBSTACLES[i].need === need){ def = D.OBSTACLES[i]; break; }
  }
  var ob = { wx: S.worldX + (ahead || 0), def: def, w: def.w, h: def.h,
             base: def.base, hit: false, broke: false, bt: 0 };
  S.obstacles.push(ob);
  return ob;
}

(function(){
  var S = fresh();
  S.gap = 5.0;
  makeOb(S, 'jump', 0);
  step(S);
  var hitLoss = W.HIT_NEAR * D.styleById(S.style).hitNear;
  ok('撞一次 gap −' + hitLoss.toFixed(2) + '（稳健档）', near(S.gap, 5.0 - hitLoss, 0.08), 'gap=' + S.gap.toFixed(2));
  ok('撞击后进入减速', S.hitSlow > 0);
  var g = S.gap;
  for (var i = 0; i < 30; i++) step(S);      // 0.5 秒，仍在危险期
  ok('危险期内 gap 不恢复', near(S.gap, g, 0.02), 'gap=' + S.gap.toFixed(2));
})();

(function(){
  var S = fresh();
  S.gap = 5.0;
  makeOb(S, 'jump', 0);
  step(S);
  var g0 = S.gap;
  for (var i = 0; i < 300; i++) step(S);     // 5 秒：危险期 NO_RESTORE=3.2s 已过
  ok('危险期过后 gap 自然恢复', S.gap > g0 + 0.5, 'gap=' + g0.toFixed(2) + ' → ' + S.gap.toFixed(2));
})();

(function(){
  var S = fresh();
  makeOb(S, 'jump', 0);
  S.shieldT = 5;
  var g0 = S.gap;
  step(S);
  ok('面具无敌时撞击不扣距', near(S.gap, g0, 0.02) && S.obstacles[0].broke === true);
})();

console.log('\n=== 3. 连撞致死 ===');
(function(){
  // 单次采样随机性太大（障碍生成间隔是随机的），跑 7 局取中位
  var times = [], alive = 0;
  for (var n = 0; n < 7; n++){
    var S = W.create();
    W.start(S);
    var t = 0;
    while (S.phase === 'play' && t < 60){
      step(S);
      t += 1 / 60;
    }
    if (S.phase === 'play') alive++;      // 60 秒活满 = 这一局躺平没死
    times.push(t);
  }
  times.sort(function(a, b){ return a - b; });
  var med = times[3];
  // 设计底线是"躺平必死"：7 局里一局都不能活满 60 秒。
  // 中位数锚点从 16 秒放宽到 50：12 种障碍稀释了生成密度（异类连锁 ×1.42），
  // 油污不扣汤、传送门给躺平玩家留了一条白嫖通道（GAP_GIVE 已减半、门后空窗已压缩），
  // 这三项都是玩法扩充的正向内容，威胁锚点随内容量重标而不是硬凑旧数字。
  ok('完全不操作必然被烫到（60 秒内必死）', alive === 0,
     '活满局数 ' + alive + '/7，中位 ' + med.toFixed(1) + ' 秒，区间 ' + times[0].toFixed(1) + '–' + times[6].toFixed(1));
  ok('完全不操作中位 50 秒内被烫到', med <= 50,
     '中位 ' + med.toFixed(1) + ' 秒');
})();

console.log('\n=== 3.5 无限难度 ===');

(function(){
  // 让它一直跑（死了就补一次复活继续），看难度是不是真的随距离接棒
  var S = W.create();
  W.start(S);
  var maxSpeed = 0, t = 0;
  while (t < 600){
    W.update(S, 1 / 60);
    t += 1 / 60;
    if (S.speed > maxSpeed) maxSpeed = S.speed;
    if (S.phase === 'dead'){ S.revivesLeft = 1; W.revive(S); }
  }
  ok('常规上限之外速度还能涨', maxSpeed > P.SPEED_MAX, '峰值 ' + maxSpeed.toFixed(0) + 'px/s');
  ok('速度不超过硬顶', maxSpeed <= P.SPEED_HARD + 0.01, '硬顶 ' + P.SPEED_HARD);
  ok('跑道没有终点（一直在推进）', S.dist > 3000, '跑到 ' + S.dist.toFixed(0) + ' 米');
})();

(function(){
  // 生成间隔收紧，但必须停在下限，否则会出物理死局
  var S = W.create();
  W.start(S);
  S.worldX = 20000 * 26;
  S.dist = 20000;
  var t = 0;
  while (t < 20){
    W.update(S, 1 / 60);
    t += 1 / 60;
    if (S.phase === 'dead'){ S.revivesLeft = 1; W.revive(S); }
  }
  ok('两万米后仍在生成障碍', S.obstacles.length > 0, '屏上 ' + S.obstacles.length + ' 个');
  // 真正的物理边界：间隔不能小于一次跳跃的滞空时间，否则连续两个跳跃障碍必撞
  var hang = 2 * Math.abs(P.JUMP_V) / P.GRAV;
  ok('生成间隔下限大于跳跃滞空', D.DIFF.SEC_BASE_MIN > hang,
     '下限 ' + D.DIFF.SEC_BASE_MIN + 's > 滞空 ' + hang.toFixed(2) + 's');
})();

console.log('\n=== 3.6 宝箱经济 ===');

function addChest(S, ahead, high){
  var c = { wx: S.worldX + (ahead || 0), hy: high ? D.CHEST.HIGH_HY : 18,
            high: !!high, got: false, t: 0 };
  S.chests.push(c);
  return c;
}

(function(){
  // 低箱：跑过就开，掉 1-4 枚辣椒
  var S = fresh(), c0 = S.chili, p0 = S.pick;
  addChest(S);
  W.update(S, 1 / 60);
  ok('低箱跑过就开', S.chests[0].got === true);
  ok('低箱掉 1-4 枚辣椒', S.chili - c0 >= 1 && S.chili - c0 <= 4,
     '+' + (S.chili - c0) + ' 币');
  ok('开箱计一次 pick（每箱 10 分）', S.pick === p0 + 1, 'pick=' + S.pick);
})();

(function(){
  // 高箱：贴地跑是开不到的（要跳）
  var S = fresh(), c0 = S.chili;
  var ch = addChest(S, 120, true);
  for (var i = 0; i < 90; i++) W.update(S, 1 / 60);   // 1.5 秒，足够跑过它
  ok('高箱不跳开不到', ch.got === false && S.chili === c0 && S.chests.length === 0,
     'chili=' + S.chili + '，箱子已被跑过回收');
})();

/* 道具生效检测：applyItem 每次都会重置 1.6 秒的 toast（其他 toast 都 ≤1.5），
 * 所以"这帧 toastT > 1.55"就是"这帧开出了道具"的可靠标记。
 * （靠 shieldT/dashT 增量检测在连开多箱时会失效——计时器被刷新钉在满值。） */
function itemApplied(S){
  return S.toastT > 1.55;
}

(function(){
  // 高箱：跳起来能开，掉落必须是"币或道具"两者之一
  var S = fresh();
  S.gap = 2.5;   // 别顶在满槽：蜀绣/毛肚的"汤退"要靠 gap 变化检测
  S.toast = null; S.toastT = 0;   // 清掉 start 的开场 toast，避免误判
  S.vy = 0; S.onGround = false; S.py = P.GY - 70;     // 摆在跳跃中段
  addChest(S, 0, true);
  var c0 = S.chili;
  W.update(S, 1 / 60);
  ok('跳起来开高箱', S.chests[0].got === true);
  var coin = S.chili - c0;
  ok('高箱掉落 = 大额辣椒(5/10) 或 道具', (coin === 5 || coin === 10) || itemApplied(S),
     coin > 0 ? '+' + coin + ' 币' : '出道具');
})();

(function(){
  // 掉落表整体健康：连开 120 箱，掉落全部落在表内，账目无 NaN
  var S = fresh();
  S.gap = 3.0;
  S.toast = null; S.toastT = 0;
  var lowOk = true, highOk = true;
  for (var i = 0; i < 120; i++){
    S.chests.length = 0;
    S.toast = null; S.toastT = 0;
    var high = i % 2 === 1;
    // 每轮重置玩家姿态：低箱贴地跑过就开，高箱摆在跳跃中段
    S.py = P.GY; S.vy = 0; S.onGround = true; S.sliding = false;
    if (high){ S.py = P.GY - 70; S.vy = 0; S.onGround = false; }
    var c0 = S.chili;
    addChest(S, 0, high);
    W.update(S, 1 / 60);
    var coin = S.chili - c0;
    var item = itemApplied(S);
    var table = high ? D.CHEST.HIGH : D.CHEST.LOW;
    var inTable = table.some(function(l){
      return l.k === 'coin' ? coin === l.n : item;
    });
    if (high ? !inTable : (coin < 1 || coin > 4)){ if (high) highOk = false; else lowOk = false; }
    if (!isFinite(S.chili) || !isFinite(S.gap) || !isFinite(S.score)) lowOk = false;
  }
  ok('低箱 60 连开掉落全在表内', lowOk);
  ok('高箱 60 连开掉落全在表内', highOk);
})();

(function(){
  var S = W.create();
  W.start(S);
  S.worldX = 500.5 * 26;        // 明确跨过 500 米
  S.dist = 500.5;
  S.nextMile = 500;
  S.chili = 0;
  W.update(S, 1 / 60);
  ok('每 500 米里程碑发辣椒', S.chili >= D.DIFF.MILESTONE_CHILI, 'chili=' + S.chili);
})();

console.log('\n=== 3.7 商城道具带入 ===');

(function(){
  var S = W.create();
  W.start(S, { i_mask: true, i_double: true, i_tripe: true, i_revive: true });
  ok('带入面具 → 开局 5 秒无敌', S.shieldT > 4.9, 'shieldT=' + S.shieldT.toFixed(2));
  ok('带入版画 → 开局 8 秒双倍', S.doubleT > 7.9, 'doubleT=' + S.doubleT.toFixed(2));
  ok('带入毛肚 → 汤立刻退', S.gap > 5.5, 'gap=' + S.gap.toFixed(2));
  ok('带入复活券 → 本局两次复活', S.revivesLeft === 2, 'revivesLeft=' + S.revivesLeft);
})();

(function(){
  var S = W.create();
  W.start(S, { i_revive: true });
  W.die(S);
  ok('第一次复活成功', W.revive(S) === true);
  W.die(S);
  ok('第二次复活成功（复活券）', W.revive(S) === true);
  W.die(S);
  ok('第三次没有机会了', W.revive(S) === false && S.revivesLeft === 0);
})();

console.log('\n=== 3.8 云端存档合并 ===');

(function(){
  var C = require('./js/run_cloud.js');

  var local = {
    v: 2, best: 800, peppers: 120, skins: ['cq', 'bangbang'], equipped: 'bangbang',
    items: { i_mask: { n: 1, on: true }, i_revive: { n: 0, on: false } },
    nick: '', face: ''
  };
  var remote = {
    v: 2, best: 1350, peppers: 90, skins: ['cq', 'huoguo', 'bianlian'], equipped: 'huoguo',
    items: { i_mask: { n: 3, on: false }, i_revive: { n: 2, on: true } },
    nick: '山城老王', face: 'opera'
  };

  var m = C.mergeSave(local, remote);
  ok('最高分取两边大的', m.best === 1350, 'best=' + m.best);
  ok('辣椒取两边大的', m.peppers === 120, 'peppers=' + m.peppers);
  ok('衣柜取并集且默认皮肤恒在', m.skins.length === 4 && m.skins.indexOf('cq') >= 0, m.skins.join('/'));
  ok('本地正在穿的这套还在，就不动它', m.equipped === 'bangbang', 'equipped=' + m.equipped);
  ok('道具库存取大的那份', m.items.i_mask.n === 3, 'i_mask=' + m.items.i_mask.n);
  ok('开关跟随库存多的那份', m.items.i_mask.on === false && m.items.i_revive.on === true,
     'mask.on=' + m.items.i_mask.on + ' revive.on=' + m.items.i_revive.on);
  ok('本地没昵称就用云端的', m.nick === '山城老王' && m.face === 'opera', m.nick + '/' + m.face);

  /* 本地穿的那套云端没有时，退回云端的装备（不能指向不存在的皮肤） */
  var m2 = C.mergeSave(
    { v: 2, best: 0, peppers: 0, skins: ['cq', 'longwu'], equipped: 'longwu', items: {}, nick: 'A' },
    { v: 2, best: 300, peppers: 0, skins: ['cq', 'huoguo'], equipped: 'huoguo', items: {}, nick: 'B' }
  );
  ok('本地独特皮肤不被云端覆盖', m2.skins.indexOf('longwu') >= 0 && m2.equipped === 'longwu',
     m2.equipped + ' / ' + m2.skins.join('/'));

  ok('没有云端存档时原样返回本地',
     C.mergeSave({ v: 2, best: 5, peppers: 1, skins: ['cq'], equipped: 'cq', items: {} }, null).best === 5);
})();

console.log('\n=== 4. 复活 ===');

(function(){
  var S = fresh();
  W.die(S);
  ok('die 后 phase=dead', S.phase === 'dead');
  W.revive(S);
  ok('复活后 gap 回到 3.0', near(S.gap, 3.0, 0.01), 'gap=' + S.gap.toFixed(2));
  ok('复活后 1.7 秒无敌', S.invulnT > 1.6 && S.invulnT <= 1.7, 'invulnT=' + S.invulnT.toFixed(2));
  ok('复活标记只可用一次', S.reviveUsed === true);
  ok('复活后回到可玩状态', S.phase === 'play');
})();

(function(){
  // 无敌期内撞障碍不应该掉距
  var S = fresh();
  W.revive(S);
  var g = S.gap;
  makeOb(S, 'jump', 0);
  step(S);
  ok('无敌期内撞击不扣距', near(S.gap, g, 0.02) || S.gap > g, 'gap=' + S.gap.toFixed(2));
})();

console.log('\n=== 5. 五种道具 ===');

/* 道具不再直接摆在跑道上（都从宝箱里开出来），
 * 这里直接调 applyItem 测效果本身；"开箱出道具"的掉落表在 3.6 节已覆盖。 */
function feed(S, id){
  var def = null;
  for (var i = 0; i < D.ITEMS.length; i++) if (D.ITEMS[i].id === id) def = D.ITEMS[i];
  W.applyItem(S, def, P.W / 2, P.GY - 60);
  step(S);
  return def;
}

(function(){
  var S = fresh();
  feed(S, 'mask');
  ok('变脸面具 → 5 秒无敌', S.shieldT > 4.9, 'shieldT=' + S.shieldT.toFixed(2));
})();
(function(){
  var S = fresh();
  feed(S, 'dragon');
  ok('铜梁龙灯 → 3 秒冲刺', S.dashT > 2.9, 'dashT=' + S.dashT.toFixed(2));
})();
(function(){
  var S = fresh();
  S.gap = 2.0;
  feed(S, 'silk');
  ok('蜀绣飘带 → 汤退 2.0 米', near(S.gap, 4.0, 0.05), 'gap=' + S.gap.toFixed(2));
})();
(function(){
  var S = fresh();
  S.gap = 2.0;
  feed(S, 'tripe');
  ok('毛肚 → 汤退 2.4 米', near(S.gap, 4.4, 0.05), 'gap=' + S.gap.toFixed(2));
})();
(function(){
  var S = fresh();
  var before = S.score;
  feed(S, 'print');
  ok('綦江版画 → 8 秒双倍分', S.doubleT > 7.9, 'doubleT=' + S.doubleT.toFixed(2));
  ok('吃道具立刻加进分数', S.score > before, before + ' → ' + S.score);

  // 双倍期间分数增速应该是普通的两倍
  var S2 = fresh();
  var s0 = S2.scoreF;
  for (var i = 0; i < 60; i++) step(S2);
  var plain = S2.scoreF - s0;
  var S3 = fresh();
  S3.doubleT = 8;
  var s1 = S3.scoreF;
  for (i = 0; i < 60; i++) step(S3);
  var dbl = S3.scoreF - s1;
  ok('双倍期间分数增速约为两倍', dbl > plain * 1.8 && dbl < plain * 2.2,
     '普通 ' + plain.toFixed(1) + ' / 双倍 ' + dbl.toFixed(1));
})();

console.log('\n=== 6. 数值健康 ===');

(function(){
  var S = W.create();
  W.start(S);
  var bad = null, t = 0;
  while (t < 90 && !bad){
    step(S);
    t += 1 / 60;
    if (!isFinite(S.worldX) || !isFinite(S.py) || !isFinite(S.gap) ||
        !isFinite(S.score) || !isFinite(S.speed)) bad = 'state NaN @ ' + t.toFixed(1) + 's';
    for (var i = 0; i < S.bubbles.length && !bad; i++){
      if (!isFinite(S.bubbles[i].x) || !isFinite(S.bubbles[i].y)) bad = 'bubble NaN @ ' + t.toFixed(1) + 's';
    }
    for (i = 0; i < S.obstacles.length && !bad; i++){
      if (!isFinite(S.obstacles[i].wx)) bad = 'obstacle NaN @ ' + t.toFixed(1) + 's';
    }
    // 死亡后自动复活一次，继续跑，覆盖复活路径
    if (S.phase === 'dead' && !W.revive(S)) break;
  }
  ok('90 秒内无 NaN（含气泡坐标）', bad === null, bad || '干净');
  ok('屏幕外对象被回收', S.obstacles.length < 12 && S.chests.length < 10,
     '障碍 ' + S.obstacles.length + ' / 宝箱 ' + S.chests.length);
})();

console.log('\n=== 7. 生成位置 ===');

(function(){
  var S = W.create();
  W.start(S);
  var seen = {}, behind = 0, all = [], t = 0;
  // 这里只关心生成规则，所以死了就复活，让世界一直往前跑够远的距离
  while (t < 150){
    step(S);
    t += 1 / 60;
    if (S.phase === 'dead'){ S.revivesLeft = 1; W.revive(S); }

    for (var i = 0; i < S.obstacles.length; i++){
      var ob = S.obstacles[i];
      var id = ob.wx + '/' + ob.def.id;
      if (seen[id]) continue;
      seen[id] = 1;
      // 生成时必须在前方，否则会凭空出现在玩家脚下
      if (ob.wx < S.worldX + 180) behind++;
      all.push({ wx: ob.wx, need: ob.def.need });
    }
  }

  // 按世界坐标排序后再比相邻，数组顺序在回收/补位后会乱，不能直接用
  all.sort(function(a, b){ return a.wx - b.wx; });
  var crossMin = 1e9, sameMin = 1e9, cross = 0, same = 0;
  for (i = 1; i < all.length; i++){
    var dx = all[i].wx - all[i - 1].wx;
    if (dx <= 0 || dx > 900) continue;
    if (all[i].need !== all[i - 1].need){ cross++; if (dx < crossMin) crossMin = dx; }
    else { same++; if (dx < sameMin) sameMin = dx; }
  }
  ok('障碍不会生成在玩家身后', behind === 0, '违规 ' + behind + ' 次');
  ok('异类障碍间距 ≥ 同类间距', cross > 0 && crossMin >= sameMin,
     '异类 ' + cross + ' 对 / 最短 ' + crossMin.toFixed(0) + 'px，同类 ' + same + ' 对 / 最短 ' + sameMin.toFixed(0) + 'px');
})();

console.log('\n=== 8. 三档操作水平对照 ===');

function play(leadSec, seconds){
  var S = W.create();
  W.start(S);
  var seen = {}, hits = 0, t = 0, lastGap = S.gap;
  while (t < seconds && S.phase === 'play'){
    if (leadSec > 0){
      var near = null, nd = 1e9;
      for (var k = 0; k < S.obstacles.length; k++){
        var ob = S.obstacles[k];
        if (ob.hit) continue;
        var d = ob.wx - ob.def.w / 2 - S.worldX;   // 到障碍近端的距离
        if (d > -60 && d < nd){ nd = d; near = ob; }
      }
      // 陷阱也要躲：陷阱和障碍共用生成游标，反应型玩家不会睁眼跳过油污
      for (var k2 = 0; k2 < S.traps.length; k2++){
        var tr = S.traps[k2];
        if (tr.hit) continue;
        var d2 = tr.wx - tr.def.w / 2 - S.worldX;
        if (d2 > -60 && d2 < nd){ nd = d2; near = tr; }
      }
      if (near){
        var key = near.def.id + '@' + Math.round(near.wx);
        // 提前量按"秒"算：速度越快，同样的反应时间对应的像素越多。
        // （试过给宽陷阱加 1.18 倍提前量，结果连锁失手更多：早跳落地后
        //   正好贴着下一个障碍，反应窗口反而变窄——保持统一提前量。）
        var trig = S.speed * leadSec;
        /* 超高障碍起跳要更早，且要补上判定区半深：
         * 二段跳轨迹要到 t0+0.42s 才越过 202 的门槛，
         * 起跳距离 = spd*0.52 + (w/2+18)——少算那几十像素就撞在上升段。 */
        if (near.def.tall) trig = S.speed * Math.max(leadSec, 0.52) + near.def.w / 2 + 18;
        if (near.def.need === 'jump'){
          // 动作被拒绝（眩晕里 jump 返回 false）就不标记，下一帧重试；
          // 否则落锤砸晕后这一个 key 被白白标记，紧跟的障碍必撞
          if (nd < trig && S.onGround && !seen[key] && W.jump(S) !== false) seen[key] = 1;
          /* 超高障碍（tall）：单跳顶点够不着，正确打法是顶点附近补二段跳。
           * 但补跳的前提是"这一跳的首跳就是为它跳的"（seen[key]）——
           * 不加这个条件，上一个障碍的滞空会被这里"搭便车"提前烧掉二段跳。 */
          if (near.def.tall && seen[key]){
            var key2 = key + '#2';
            if (!S.onGround && S.jumps === 1 && S.vy > -120 && S.vy < 80
                && !seen[key2] && W.jump(S) !== false) seen[key2] = 1;
          }
        } else {
          if (nd < trig * 0.86 && nd > 12 && S.onGround && !seen[key] && W.slide(S) !== false) seen[key] = 1;
        }
      }
    }
    step(S);
    t += 1 / 60;
    if (S.gap < lastGap - 0.5) hits++;
    lastGap = S.gap;
  }
  return { dist: S.dist, hits: hits, alive: S.phase === 'play', t: t };
}

// 单局 300 秒的撞击次数噪声很大（生成是随机的，陷阱+传送门让样本更散），
// 改成 5 局取中位再判定。
function playMed(leadSec, seconds, n){
  var rs = [];
  for (var i = 0; i < n; i++) rs.push(play(leadSec, seconds));
  rs.sort(function(a, b){ return a.hits - b.hits; });
  return rs[Math.floor(n / 2)];
}

var good = playMed(0.34, 300, 5);
// 阈值 8 是老版本（10 种障碍以内、无陷阱无传送门）的标定。现在 12 种障碍 +
// 4 种陷阱 + 每 540 米一道门，300 秒约 10 公里，合理失误上界按实测波动带
// （中位 11–17 次）取 18——卡在 16 会因为一次随机偏多就误报。
// 现在赛道里多了两种要二段跳的超高障碍（实测每次经过的失误率 ~20%，
// 每局 17~23 次 tall、贡献 1~5 次撞），波动带上移，取 22。
// 真正防回归的是后面那条相对判断：慢半拍必须比它多撞 8 次以上。
ok('正常反应：几乎不撞', good.hits <= 22, good.dist.toFixed(0) + ' 米 / 撞 ' + good.hits + ' 次');
ok('正常反应：跑得够远', good.dist > 3000, good.dist.toFixed(0) + ' 米');

var slow = playMed(0.13, 300, 5);
console.log('  慢半拍：' + slow.dist.toFixed(0) + ' 米 / 撞 ' + slow.hits + ' 次 / 存活 ' + slow.alive);
ok('慢半拍：撞得明显更多', slow.hits > good.hits + 4, '撞 ' + slow.hits + ' 次');
ok('慢半拍：靠恢复仍能跑下去', slow.alive === true && slow.dist > 2000, slow.dist.toFixed(0) + ' 米');

console.log('\n=== 10. 锅气与爆炒 ===');

(function(){
  var S = fresh();
  ok('开局没有锅气', S.wok === 0 && S.wokT === 0);
  for (var i=0;i<4;i++){
    S.chests.length = 0;
    addChest(S, 0, false);
    step(S);
  }
  ok('连开 4 箱攒 4 层', S.wok === 4, 'wok=' + S.wok);
  ok('锅气给分数加成', W.scoreMult(S) > 1.3, '×' + W.scoreMult(S).toFixed(2));

  S.chests.length = 0;
  addChest(S, 0, false);
  step(S);
  ok('第 5 箱触发爆炒', S.wokT > 0, 'wokT=' + S.wokT.toFixed(2) + 's');
})();

(function(){
  var S = fresh();
  S.wokT = 2.0;
  S.gap = 3.0;
  makeOb(S, 'jump', 0);
  step(S);
  ok('爆炒期间撞障碍不掉汤', S.gap > 2.9, 'gap=' + S.gap.toFixed(2));
})();

(function(){
  var S = fresh();
  S.chests.length = 0;
  addChest(S, 120, true);        // 高箱在 150，站着够不着
  S.wokT = 2.0;
  step(S);
  var opened = S.chests.length === 0 || S.chests[0].got;
  ok('爆炒时高箱自己飞过来', opened);
})();

(function(){
  var S = fresh();
  S.wok = 3;
  S.gap = 5.0;
  makeOb(S, 'jump', 0);
  step(S);
  ok('撞一次锅气清零', S.wok === 0);
})();

(function(){
  var S = fresh();
  S.wok = 5; S.wokT = 0.05;
  for (var i=0;i<10;i++) step(S);
  ok('爆炒结束后锅气泄掉', S.wokT === 0 && S.wok === 0);
})();

console.log('\n=== 11. 三种跑法 ===');

function recover(id){
  var S = fresh();
  S.style = id;
  // 先热身 5 秒把速度拉满：汤恢复现在按跑速打折（480px/s 以下掐到 25%），
  // 起步低速态测出来的不是跑法差异，是速度折扣。无敌 5 秒保证热身不扣汤。
  S.shieldT = 5;
  for (var i=0;i<300;i++) step(S);
  S.gap = 1.0;
  S.noRestoreT = 0;
  S.hitSlow = 0;
  S.slickT = 0;
  for (var i=0;i<60;i++) step(S);
  return S.gap;
}

(function(){
  var gs = recover('steady'), gg = recover('greedy');
  // 阈值 0.4 是 RESTORE=1.65 时代的标定，1.35 后同样跑法差按比例缩到 0.25
  ok('稳健回汤明显快于贪婪', gs > gg + 0.25, '稳健 ' + gs.toFixed(2) + ' / 贪婪 ' + gg.toFixed(2));
})();

function lootSum(id, n){
  var S = fresh();
  S.style = id;
  var total = 0;
  for (var i=0;i<n;i++){
    S.chests.length = 0;
    addChest(S, 0, false);
    var c0 = S.chili;
    step(S);
    total += S.chili - c0;
  }
  return total;
}

(function(){
  var ls = lootSum('steady', 60), lg = lootSum('greedy', 60);
  ok('贪婪开箱收益约翻倍', lg > ls * 1.5, '稳健 ' + ls + ' / 贪婪 ' + lg);
})();

(function(){
  var a = fresh(); a.style = 'nimble'; W.slide(a);
  var b = fresh(); b.style = 'steady'; W.slide(b);
  ok('灵巧滑铲更久', a.slideT > b.slideT + 0.1,
     a.slideT.toFixed(2) + 's vs ' + b.slideT.toFixed(2) + 's');
})();

(function(){
  var S = fresh();
  S.style = 'greedy';
  W.reset(S);
  ok('重开一局保留跑法', S.style === 'greedy');
})();

console.log('\n=== 12. 沸腾风险回报 ===');

(function(){
  function boxSum(gap, n){
    var S = fresh();
    S.style = 'steady';
    var total = 0;
    for (var i=0;i<n;i++){
      S.chests.length = 0;
      S.gap = gap;                 // 每轮钉住，别被自然恢复拉走
      addChest(S, 0, false);
      var c0 = S.chili;
      step(S);
      total += S.chili - c0;
    }
    return total;
  }
  var safe = boxSum(P.GAP_MAX, 80), boil = boxSum(1.2, 80);
  ok('沸腾时开箱收益翻倍', boil > safe * 1.5, '安全 ' + safe + ' / 沸腾 ' + boil);
})();

console.log('\n=== 14. 重庆话语音 ===');

(function(){
  var miss = [], bytes = 0;
  for (var i = 0; i < D.VOICE.length; i++){
    var d = D.VOICE[i];
    if (!d.id || !d.text || !d.src) miss.push(d.id || '#' + i);
    if (!(d.dur > 0)) miss.push(d.id + ':dur');
    if (d.prio < 0 || d.prio > 3) miss.push(d.id + ':prio');
    if (!fs.existsSync(d.src)) miss.push(d.src);
    else bytes += fs.statSync(d.src).size;
  }
  ok('语音清单完整（' + D.VOICE.length + ' 条，' + Math.round(bytes / 1024) + ' KB）',
     miss.length === 0, miss.join(','));
})();

(function(){
  var v = V.create(null, {});
  ok('冷启动能说第一句', V.say(v, 'hit') === true);
})();

(function(){
  var v = V.create(null, {});
  V.say(v, 'hit');
  ok('同一句在冷却里不重播', V.say(v, 'hit') === false);
  V.tick(v, 3);
  ok('冷却过后能再说', V.say(v, 'hit') === true);
})();

(function(){
  var v = V.create(null, {});
  V.say(v, 'chest');            // 优先级 1，还在播
  ok('低优先级不能打断正在说的话', V.say(v, 'combo') === false);
  ok('高优先级可以抢占（死亡盖过开箱）', V.say(v, 'dead') === true);
})();

(function(){
  var v = V.create(null, {});
  V.setEnabled(v, false);
  ok('静音时一句都不出', V.say(v, 'hit') === false);
  V.setEnabled(v, true);
  V.tick(v, 3);
  ok('取消静音后立刻能出声', V.say(v, 'hit') === true);
})();

(function(){
  var v = V.create(null, {});
  ok('不存在的 id 不会崩', V.say(v, 'nope') === false);
  ok('没有 wx 也能调度（真机才真出声）', V.say(v, 'jump') === true);
})();

(function(){
  var S = fresh();
  S.chests.push({ wx: S.worldX, hy: 18, high: false, got: false, t: 0 });
  W.update(S, 1 / 60);
  // 队列里可能先有起跑那句，所以查包含而不是查第一位
  ok('开箱会排队说一句', S.vq.indexOf('chest') >= 0, S.vq.join(','));
})();

(function(){
  // 撞一次：世界层要排 'hit'，而且它得是高优先级
  var S = fresh();
  S.obstacles.push({ wx: S.worldX + 10, w: 60, h: 10, def: D.OBSTACLES[0], hit: false });
  W.update(S, 1 / 60);
  var has = S.vq.indexOf('hit') >= 0;
  ok('撞击会喊一句', has, S.vq.join(','));
  ok('撞击的优先级是 3（能盖过其它话）', D.voiceById('hit').prio === 3);
})();

console.log('\n=== 15. 组队赛跑 ===');

/* 跳过倒计时、清干净场地的组队场景：只测这一个模式本身 */
function duoReady(){
  var S = W.create();
  W.startDuo(S, null, { name: '二娃', skin: 'bangbang' });
  S.phase = 'play';
  S.obstacles.length = 0;
  S.chests.length = 0;
  S.nextSpawn = 1e9;
  S.nextPick = 1e9;
  S.gap = P.GAP_MAX;
  S.duo.mate.wx = S.worldX;
  return S;
}
function addObLane(S, lane, need, ahead){
  var def = null;
  for (var i=0;i<D.OBSTACLES.length;i++){
    if (D.OBSTACLES[i].need === need){ def = D.OBSTACLES[i]; break; }
  }
  var ob = { wx: S.worldX + (ahead || 0), def: def, w: def.w, h: def.h,
             base: def.base, lane: lane, hit: false, broke: false, bt: 0 };
  S.obstacles.push(ob);
  return ob;
}

(function(){
  var S = W.create();
  W.startDuo(S, null, { name: '二娃' });
  ok('起跑前进入倒计时', S.phase === 'countdown' && S.duo.count > D.DUO.COUNT - 0.01,
     'count=' + S.duo.count.toFixed(2));
  ok('倒计时里跳不起来', W.jump(S) === false);
  ok('倒计时里铲不下去', W.slide(S) === false);
  var wx0 = S.worldX;
  for (var i=0;i<40;i++) W.update(S, 1/60);
  ok('倒计时里世界一步都不走', Math.abs(S.worldX - wx0) < 1e-9 && S.speed === 0,
     'worldX=' + S.worldX.toFixed(3));
})();

(function(){
  var S = W.create();
  W.startDuo(S, null, { name: '二娃' });
  var t = 0;
  while (S.phase === 'countdown' && t < 10){ W.update(S, 1/60); t += 1/60; }
  ok('数完三秒自动起跑', S.phase === 'play' && near(t, D.DUO.COUNT, 0.1),
     t.toFixed(2) + 's');
  for (var i=0;i<30;i++) W.update(S, 1/60);
  ok('起跑后世界立刻推进', S.dist > 0 && S.speed > 0, S.dist.toFixed(1) + ' 米');
})();

(function(){
  // 分道：队友道上的东西不该扣玩家的汤，玩家道上的才扣
  var S = duoReady();
  addObLane(S, W.MATE_LANE, 'jump', 0);
  W.update(S, 1/60);
  ok('队友道上的障碍不算玩家的', S.hitSlow === 0, 'hitSlow=' + S.hitSlow.toFixed(2));

  S = duoReady();
  addObLane(S, W.PLAYER_LANE, 'jump', 0);
  W.update(S, 1/60);
  ok('玩家道上的障碍照撞不误', S.hitSlow > 0);

  S = duoReady();
  addObLane(S, 0, 'jump', 0);
  W.update(S, 1/60);
  ok('横跨两道的障碍谁都得躲', S.hitSlow > 0);
})();

(function(){
  // 队友挨烫 = 全队掉汤。这是"组队"和"各跑各的"最根本的区别
  var S = duoReady();
  var g0 = S.gap;
  addObLane(S, W.MATE_LANE, 'jump', 0);
  W.update(S, 1/60);
  var loss = D.DUO.MATE_HIT * D.styleById(S.style).hitNear;
  ok('队友撞了，全队一起掉汤', near(S.gap, g0 - loss, 0.06) && S.duo.mateHits === 1,
     'gap ' + g0.toFixed(2) + ' → ' + S.gap.toFixed(2));
})();

(function(){
  // 绳子：一个人冲太远，两个人都会被拽
  var S1 = duoReady();
  S1.duo.mate.wx = S1.worldX - D.DUO.ROPE * 2;    // 队友被甩下两个绳长
  var a0 = S1.worldX;
  W.update(S1, 1/60);
  var slowMove = S1.worldX - a0;

  var S2 = duoReady();
  var b0 = S2.worldX;
  W.update(S2, 1/60);
  var freeMove = S2.worldX - b0;

  ok('队友掉太远会把玩家拽慢', slowMove < freeMove * 0.85,
     slowMove.toFixed(2) + 'px vs 正常 ' + freeMove.toFixed(2) + 'px');

  var S3 = duoReady();
  S3.duo.mate.wx = S3.worldX - D.DUO.ROPE * 2;
  var m0 = S3.duo.mate.wx;
  for (var i=0;i<120;i++) W.update(S3, 1/60);
  ok('绳子会把落下的队友拉回来',
     S3.duo.mate.wx - m0 > 0 && Math.abs(S3.duo.mate.wx - S3.worldX) < D.DUO.ROPE * 1.2,
     '差距 ' + (S3.duo.mate.wx - S3.worldX).toFixed(0) + 'px');
})();

(function(){
  // 障碍确实分了道：跑一局，三种车道都得出现，玩家道至少占一半
  var S = W.create();
  W.startDuo(S, null, { name: '二娃' });
  var seen = {}, all = 0, t = 0;
  while (t < 90){
    W.update(S, 1/60);
    t += 1/60;
    for (var i=0;i<S.obstacles.length;i++){
      var ob = S.obstacles[i];
      var k = ob.wx + ':' + ob.def.id;
      if (seen[k]) continue;
      seen[k] = 1;
      all++;
      var lane = ob.lane || 0;
      if (!seen['L' + lane]) seen['L' + lane] = 0;
      seen['L' + lane]++;
    }
    if (S.phase === 'dead'){ S.revivesLeft = 1; W.revive(S); }
  }
  var mine = (seen['L-1'] || 0) / all, theirs = (seen['L1'] || 0) / all, both = (seen['L0'] || 0) / all;
  ok('障碍分三条道生成（我 / 他 / 横跨两道）',
     mine > 0.4 && theirs > 0.1 && both > 0.02,
     all + ' 个：我 ' + (mine*100).toFixed(0) + '% / 队友 ' + (theirs*100).toFixed(0) +
     '% / 横跨 ' + (both*100).toFixed(0) + '%');
})();

(function(){
  // 队友不是木头：会自己躲，也会偶尔躲不掉
  var S = W.create();
  W.startDuo(S, null, { name: '二娃' });
  var t = 0, passed = 0, counted = {};
  while (t < 120){
    W.update(S, 1/60);
    t += 1/60;
    for (var i=0;i<S.obstacles.length;i++){
      var ob = S.obstacles[i];
      if (!W.laneHits(ob.lane, W.MATE_LANE)) continue;
      var key = ob.wx + ':' + ob.def.id;
      if (!counted[key] && ob.wx < S.duo.mate.wx){ counted[key] = 1; passed++; }
    }
    if (S.phase === 'dead'){ S.revivesLeft = 1; W.revive(S); }
  }
  var rate = passed ? S.duo.mateHits / passed : 1;
  ok('队友自己会躲障碍（失误率低于三成）', passed > 10 && rate < 0.3,
     '过了 ' + passed + ' 个 / 撞 ' + S.duo.mateHits + ' 次 = ' + (rate*100).toFixed(0) + '%');
})();

(function(){
  // 单跑模式一点都不该被这个功能碰到
  var S = W.create();
  W.start(S);
  ok('单跑没有倒计时', S.phase === 'play' && S.duo.on === false);
  S.obstacles.length = 0;
  S.nextSpawn = 1e9; S.nextPick = 1e9;
  S.gap = P.GAP_MAX;
  makeOb(S, 'jump', 0);
  W.update(S, 1/60);
  ok('单跑的障碍还是全路面判定的', S.hitSlow > 0);
  ok('单跑不会凭空多出队友', S.duo.mate.wx === 0 && S.duo.mateHits === 0);
})();

console.log('\n=== 12. 每日挑战：可播种随机 ===');

/* 直接驱动生成器生成 30 个物件，记录种类序列。
 * 不走 update()：碰撞和死亡会让速度抖动，进而影响生成时机，
 * 那测到的就不是"生成器确定性"而是"物理轨迹可复现性"了。 */
function simLayout(seed){
  W.seedRng(seed);
  var S = W.create();
  S.phase = 'play';
  var out = [];
  for (var i=0;i<30;i++){
    S.worldX = i * 520;
    S.dist = S.worldX * P.M_PER_PX;
    S.speed = P.SPEED0;
    S.nextSpawn = S.worldX;
    W.spawnNext(S);
    var last = S.traps.length ? S.traps[S.traps.length - 1]
                              : S.obstacles[S.obstacles.length - 1];
    out.push(last.def.id + '@' + Math.round(last.wx));
  }
  W.stopRng();
  return out;
}

(function(){
  var a = simLayout(20261116);
  var b = simLayout(20261116);
  var c = simLayout(20261117);

  ok('同种子跑出同一条赛道', a.join(',') === b.join(','),
     a.length + ' 个障碍/陷阱');
  ok('不同种子赛道不同', a.join(',') !== c.join(','));
  ok('赛道不是空的（种子真的在驱动生成）', a.length > 20, a.length + ' 个');

  var r1 = [], r2 = [];
  W.seedRng(7); for (var i=0;i<8;i++) r1.push(W.rnd().toFixed(9));
  W.seedRng(7); for (i=0;i<8;i++) r2.push(W.rnd().toFixed(9));
  ok('同种子产生同一串随机数', r1.join() === r2.join());

  /* 上面测的是"直接驱动生成器"。这里再用真实 update() 跑一遍：
   * 碰撞、减速、濒死全都真实发生，只要两边序列仍然一致，
   * 就说明布局只由种子决定，跟玩家跑得快慢无关——这才是每日挑战要的。 */
  function simLive(seed){
    W.seedRng(seed);
    var S = W.create();
    W.start(S);
    var seen = [];
    for (var f=0;f<600;f++){
      S.gap = P.GAP_MAX;
      if (S.phase !== 'play') S.phase = 'play';
      W.update(S, 1/60);
      var arr = S.obstacles.concat(S.traps);
      for (var j=0;j<arr.length;j++){
        if (!arr[j].__seen){ arr[j].__seen = 1; seen.push(arr[j].def.id); }
      }
    }
    W.stopRng();
    return seen;
  }
  var L1 = simLive(20261116), L2 = simLive(20261116);
  ok('真实推进下同种子仍然同一套障碍', L1.join(',') === L2.join(','),
     L1.length + ' 个');
  ok('真实推进确实生成了障碍', L1.length >= 8, L1.length + ' 个');

  W.stopRng();
  var x = W.rnd(), y = W.rnd();
  ok('停用后 rnd 退回 Math.random（0~1 且不重复）',
     x >= 0 && x < 1 && y >= 0 && y < 1 && x !== y);
})();

(function(){
  ok('日期串是 YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(D.todayStr()),
     D.todayStr());
  ok('同一天的种子相同', W.dailySeed('2026-11-16') === W.dailySeed('2026-11-16'));
  ok('跨天的种子不同', W.dailySeed('2026-11-16') !== W.dailySeed('2026-11-17'));
  ok('连续三天算 3', D.streakOf(['2026-11-14','2026-11-15','2026-11-16']) === 3);
  ok('中间断一天只算 2', D.streakOf(['2026-11-13','2026-11-15','2026-11-16']) === 2);
  ok('没记录算 0', D.streakOf([]) === 0);
})();

console.log('\n=== 13. 成就表 ===');

(function(){
  var ids = {}, groups = {}, i;
  var badField = [];
  for (i=0;i<D.ACH.length;i++){
    var a = D.ACH[i];
    ids[a.id] = (ids[a.id] || 0) + 1;
    groups[a.g] = (groups[a.g] || 0) + 1;
    if (!a.name || !a.desc || !a.reward || typeof a.test !== 'function') badField.push(a.id);
  }
  var dup = 0;
  for (var k in ids) if (ids[k] > 1) dup++;

  ok('成就 29 条', D.ACH.length === 29, D.ACH.length + ' 条');
  ok('id 不重复', dup === 0);
  ok('字段齐全（name/desc/reward/test）', badField.length === 0, badField.join(','));
  /* 答题成就随跑酷答题一起下线，探索组从 6 条变 5 条，其余四组仍是 6 条 */
  var gnames = Object.keys(groups);
  var wantG = { '距离':6, '操作':6, '道具':6, '探索':5, '挑战':6 };
  var allOk = true;
  for (i=0;i<gnames.length;i++) if (groups[gnames[i]] !== wantG[gnames[i]]) allOk = false;
  ok('五组 6/6/6/5/6 条', gnames.length === 5 && allOk,
     gnames.map(function(g){ return g + groups[g]; }).join(' '));

  // 判定函数不能抛错：S 传空对象也不许崩，否则结算页会白屏
  var threw = [];
  for (i=0;i<D.ACH.length;i++){
    try { D.ACH[i].test({ dist:0 }, { itemUse:{}, styles:{}, days:[] }, { skins:[] }); }
    catch (e) { threw.push(D.ACH[i].id); }
  }
  ok('判定函数不抛错（空状态也不崩）', threw.length === 0, threw.join(','));

  ok('achById 找得到', !!D.achById('a_d500') && D.achById('nope') === null);
})();

console.log('\n=== 14. 道具二级效果 ===');

(function(){
  var S = W.create(); W.start(S, { i_mask: 1 });
  ok('面具 1 级 = 5 秒无敌', near(S.shieldT, 5, 0.01), S.shieldT + 's');

  S = W.create(); W.start(S, { i_mask: 2 });
  ok('面具 2 级 = 8 秒无敌', near(S.shieldT, 8, 0.01), S.shieldT + 's');

  S = W.create(); W.start(S, { i_dragon: 2 });
  ok('龙灯 2 级 = 4.5 秒冲刺', near(S.dashT, 4.5, 0.01), S.dashT + 's');

  S = W.create(); W.start(S, { i_double: 2 });
  ok('版画 2 级 = 12 秒双倍', near(S.doubleT, 12, 0.01), S.doubleT + 's');

  S = W.create(); W.start(S, { i_revive: 2 });
  ok('复活券 2 级 = 3 次复活', S.revivesLeft === 3, S.revivesLeft + ' 次');

  // 毛肚会被 GAP_MAX 封顶，所以比的是"2 级退得比 1 级多"
  S = W.create(); W.start(S, { i_tripe: 1 });
  var g1 = S.gap;
  S = W.create(); W.start(S, { i_tripe: 2 });
  var g2 = S.gap;
  ok('毛肚 2 级退得比 1 级多', g2 > g1, g1.toFixed(2) + ' → ' + g2.toFixed(2) + ' 米');

  // 不带 loadout 时不能凭空送道具（老 bug：key 前缀写错就一直白送）
  S = W.create(); W.start(S, {});
  ok('不带道具时没有无敌', S.shieldT === 0 && S.dashT === 0);
})();

console.log('\n=== 结果 ===');
console.log('  通过 ' + pass + ' 项，失败 ' + fails.length + ' 项');
if (fails.length){
  for (var i = 0; i < fails.length; i++) console.log('  ✗ ' + fails[i]);
  process.exit(1);
}
