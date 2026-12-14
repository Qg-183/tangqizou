/* ============================================================
 * test_treasure.js —— 《山城寻宝 · 密室逃脱》逻辑层回归测试（纯 node）
 *
 * 覆盖：进关 / 视角 / 调查拿线索 / 放大镜门槛 / 锁链(钥匙→解锁→线索) /
 *       密码判定(对通关/错扣体力) / 防重复发奖 / 解锁下一关 /
 *       限时失败 / 存档往返 / 排行积分 / 体力 / 10 关全部可通关
 *
 *     node test_treasure.js
 * ============================================================ */
var DATA = require('./js/treasure/t_data.js');
var TW = require('./js/treasure/t_world.js');

var pass = 0, fails = [];
function ok(name, cond, info){
  if (cond){ pass++; console.log('  ok   ' + name + (info ? '   [' + info + ']' : '')); }
  else { fails.push(name); console.log('  FAIL ' + name + (info ? '   [' + info + ']' : '')); }
}

/* 找到某关里挂了某条线索的物件 id */
function propOfClue(S, clueId){
  for (var i=0;i<S.props.length;i++){ var p=S.props[i]; if (p.clue===clueId||p.clue2===clueId) return p.id; }
  return null;
}
/* 把一关所有能拿的线索都翻一遍（含放大镜/钥匙链），返回是否集齐 4 位。
 * 大房间有走近门槛（REACH），测试里先把人挪到物件旁边再调查——
 * 移动本身另有专门用例校验，这里只验交互规则。 */
function nearProp(S, p){
  // 站到离物件 1.5 米处（房内合法位置）
  var d = Math.hypot(p.pos[0]-S.px, p.pos[2]-S.pz) || 1;
  var k = 1.5/d;
  S.px = p.pos[0] - (p.pos[0]-S.px)*k;
  S.pz = p.pos[2] - (p.pos[2]-S.pz)*k;
  S.px = Math.max(-DATA.ROOM.X+0.6, Math.min(DATA.ROOM.X-0.6, S.px));
  S.pz = Math.max(-DATA.ROOM.Z+0.6, Math.min(DATA.ROOM.Z-0.6, S.pz));
}
function nearPropId(S, pid){
  for (var i=0;i<S.props.length;i++) if (S.props[i].id===pid){ nearProp(S,S.props[i]); return; }
}
function solveAll(S, save){
  var guard = 0;
  while (S.known < 4 && guard++ < 200){
    var needLens = S.clues.some(function(c){ return !c.got && c.kind==='hidden'; });
    if (needLens && !S.lensOn && (save.items.lens||0) > 0) TW.useItem(S, save, 'lens');
    var advanced = false;
    for (var i=0;i<S.props.length;i++){
      var p = S.props[i];
      if (p.kind === 'safe') continue;
      nearProp(S, p);
      if (p.locked && !p.unlocked){
        for (var j=0;j<S.props.length;j++){ if (S.props[j].key){ nearProp(S,S.props[j]); TW.inspect(S, save, S.props[j].id); break; } }
        if ((save.items.key||0) > 0){ TW.inspect(S, save, p.id); advanced = true; }
      }
      var before = S.known;
      TW.inspect(S, save, p.id);
      if (S.known > before) advanced = true;
    }
    if (!advanced) break;
  }
  return S.known >= 4;
}

console.log('\n=== 1. 关卡结构 ===');
ok('共 11 关', DATA.LEVELS.length === 11);
ok('第 11 关是敬请期待', DATA.LEVELS[10].comingSoon === true);
ok('前 10 关都有 4 位密码与保险柜', DATA.LEVELS.slice(0,10).every(function(L){
  return L.safe.length===4 && L.props.some(function(p){return p.kind==='safe';});
}));

console.log('\n=== 2. 进关 / 视角 ===');
var save = TW.freshSave();
var S = TW.enter(save, 'lv1');
ok('进关拿到运行时状态', !!S && S.props.length > 0 && !S.comingSoon);
ok('初始 4 位都未知', S.known === 0);
TW.turn(S, 0.5); ok('转身改变 yaw', Math.abs(S.yaw - 0.5) < 1e-9);
TW.setYaw(S, -1.2); ok('设定 yaw', S.yaw === -1.2);
(function(){
  var cs = TW.enter(save, 'lv11');
  ok('敬请期待关不建房间', cs.comingSoon === true);
})();

console.log('\n=== 3. 调查拿线索（direct/calc） ===');
save = TW.freshSave(); S = TW.enter(save, 'lv1');
(function(){
  var cl = S.clues[0];
  var pid = propOfClue(S, cl.id);
  ok('线索挂在物件上', !!pid);
  nearPropId(S, pid);
  TW.inspect(S, save, pid);
  ok('direct 线索拿到', cl.got === true);
  ok('对应位被填上', S.digits[cl.digits[0][0]] === cl.digits[0][1]);
  var k0 = S.known;
  TW.inspect(S, save, pid);
  ok('重复调查不重复计数', S.known === k0);
})();

console.log('\n=== 4. 放大镜门槛（hidden） ===');
save = TW.freshSave(); S = TW.enter(save, 'lv2');
(function(){
  var hid = S.clues.filter(function(c){ return c.kind==='hidden'; })[0];
  var pid = propOfClue(S, hid.id);
  nearPropId(S, pid);
  save.items.lens = 0; S.lensOn = false;
  TW.inspect(S, save, pid);
  ok('没放大镜拿不到 hidden', hid.got === false);
  save.items.lens = 1;
  TW.useItem(S, save, 'lens');
  ok('放大镜生效 lensOn', S.lensOn === true);
  TW.inspect(S, save, pid);
  ok('有放大镜后能拿到 hidden', hid.got === true);
})();

console.log('\n=== 5. 锁链：钥匙→解锁→线索 ===');
save = TW.freshSave(); S = TW.enter(save, 'lv4');
(function(){
  var lk = S.clues.filter(function(c){ return c.kind==='lock'; })[0];
  var hostId = propOfClue(S, lk.id);
  var host = null; for (var i=0;i<S.props.length;i++) if (S.props[i].id===hostId) host=S.props[i];
  ok('lock 线索所在物件上锁', host && host.locked);
  nearProp(S, host);
  TW.inspect(S, save, hostId);
  ok('没钥匙开不了锁', host.unlocked === false && lk.got === false);
  var keyProp = null; for (i=0;i<S.props.length;i++) if (S.props[i].key) keyProp = S.props[i];
  ok('屋里有一处藏钥匙', !!keyProp);
  nearProp(S, keyProp);
  TW.inspect(S, save, keyProp.id);
  ok('调查钥匙物件得到万能钥匙', (save.items.key||0) >= 1);
  nearProp(S, host);
  TW.inspect(S, save, hostId);
  ok('用万能钥匙解锁', host.unlocked === true);
  TW.inspect(S, save, hostId);
  ok('解锁后拿到 lock 线索', lk.got === true);
})();

console.log('\n=== 5b. 走近门槛（大房间） ===');
save = TW.freshSave(); S = TW.enter(save, 'lv1');
(function(){
  // 出生点在门口，远处墙上的物件应点不到
  var far = null;
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    if (p.clue && Math.hypot(p.pos[0]-S.px, p.pos[2]-S.pz) > TW.REACH){ far=p; break; }
  }
  if (far){
    var r = TW.inspect(S, save, far.id);
    ok('太远调查被拦并提示走近', r.ok===false && r.far===true);
    nearProp(S, far);
    var r2 = TW.inspect(S, save, far.id);
    ok('走近后可以调查', r2.ok===true);
  } else ok('该关出生点附近无远物件（跳过）', true);
  // 轮盘移动：面向北（yaw=0），推上 = z 减小。
  // 先站到出生区空地（碰撞接入后，从家具旁边硬走会被挡住，测不了走位）
  S.px = 0; S.pz = DATA.ROOM.Z - 3; S.yaw = 0;
  var z0 = S.pz;
  TW.update(S, save, 0.5, { dx:0, dy:1 });
  ok('推轮盘向前会走位', S.pz < z0 - 0.5);
  // 撞到家具停下不穿模：一直往北走到圆台前应停住，不会穿进桌内
  for (var k2=0;k2<80;k2++) TW.update(S, save, 0.05, { dx:0, dy:1 });
  var rt=null; for (k2=0;k2<S.lv.props.length;k2++) if (S.lv.props[k2].kind==='roundtable') rt=S.lv.props[k2];
  if (rt){ var bb=require('./js/treasure/t_models.js').__aabb(rt, DATA.ROOM);
    ok('撞大家具被挡不穿模', S.pz > bb.mn[2] - 0.01 || S.px !== 0); }
  // 边界夹取：一直往后退不会穿墙
  S.px = 0; S.pz = DATA.ROOM.Z - 3;
  for (var k=0;k<200;k++) TW.update(S, save, 0.05, { dx:0, dy:-1 });
  ok('后退被南墙夹住', S.pz <= DATA.ROOM.Z-0.5);
})();

console.log('\n=== 5c. 传送门：通关才开、走过触发 ===');
(function(){
  save = TW.freshSave(); save.stamina=99;
  S = TW.enter(save, 'lv1');
  ok('未通关传送门关闭', S.portalOpen === false);
  solveAll(S, save);
  TW.inputCode(S, save, S.lv.safe);
  ok('通关后传送门开启', S.portalOpen === true);
  // 还没走到门：不应触发 portal 事件
  S.events.length = 0;
  TW.update(S, save, 0.016, null);
  ok('没走进不触发', !S.events.some(function(e){return e.type==='portal';}));
  // 走到门前
  S.px = DATA.PORTAL.x; S.pz = DATA.PORTAL.z + 0.5;
  TW.update(S, save, 0.016, null);
  ok('走进传送半径触发 portal', S.events.some(function(e){return e.type==='portal';}));
  ok('触发后不重复', (S.events.length=0, TW.update(S,save,0.016,null), !S.events.some(function(e){return e.type==='portal';})));
})();

console.log('\n=== 6. 保险柜密码判定 ===');
save = TW.freshSave(); S = TW.enter(save, 'lv1');
(function(){
  solveAll(S, save);
  ok('集齐 4 位', S.known === 4);
  var wrong = S.lv.safe === '0000' ? '1111' : '0000';
  var st0 = save.stamina;
  var r = TW.inputCode(S, save, wrong);
  ok('错密码返回 wrong', r.ok === false && r.wrong === true);
  ok('错密码扣体力', save.stamina < st0);
  ok('错密码没通关', S.solved === false);
  r = TW.inputCode(S, save, '12');
  ok('位数不足被拒', r.ok === false && !r.wrong);
  r = TW.inputCode(S, save, S.lv.safe);
  ok('对密码通关', r.ok === true && r.solved === true && S.solved === true);
  var coins = save.coins;
  r = TW.inputCode(S, save, S.lv.safe);
  ok('通关后不能再刷', r.ok === false);
  ok('通关发奖入账', coins >= S.lv.reward.coins);
})();

console.log('\n=== 7. 解锁下一关 + 防重复发奖 ===');
(function(){
  save = TW.freshSave();
  var u0 = save.unlocked;
  S = TW.enter(save, 'lv1');
  solveAll(S, save); TW.inputCode(S, save, S.lv.safe);
  ok('通关解锁下一关', save.unlocked === u0 + 1);
  var coins1 = save.coins;
  var S2 = TW.enter(save, 'lv1');
  solveAll(S2, save); TW.inputCode(S2, save, S2.lv.safe);
  ok('重进已通关不重复发奖', save.coins === coins1);
})();

console.log('\n=== 8. 限时失败 ===');
(function(){
  save = TW.freshSave();
  S = TW.enter(save, 'lv7');
  ok('限时关带倒计时', S.timeLeft === 60);
  for (var i=0;i<4000;i++) TW.update(S, save, 0.02);
  ok('超时本关失败', S.failed === true);
  ok('失败事件已发', S.events.some(function(e){ return e.type==='failed'; }));
})();

console.log('\n=== 9. 存档往返 ===');
(function(){
  save = TW.freshSave();
  S = TW.enter(save, 'lv1');
  solveAll(S, save); TW.inputCode(S, save, S.lv.safe);
  var json = JSON.stringify(TW.saveToPlain(save));
  var back = TW.loadFromPlain(JSON.parse(json));
  ok('金币/等级往返一致', back.coins === save.coins && back.level === save.level);
  ok('通关进度往返一致', back.levels.lv1.solved === true && back.unlocked === save.unlocked);
  ok('坏档回退新档', TW.loadFromPlain({ v: 99 }).coins === 0);
  ok('空档回退新档', TW.loadFromPlain(null).unlocked === 1);
})();

console.log('\n=== 10. 排行榜积分 ===');
(function(){
  save = TW.freshSave();
  var a = TW.rankScore(save);
  save.coins += 50;
  ok('金币越多积分越高', TW.rankScore(save) > a);
  save.levels.lv1 = { solved:true, clues:{}, rewarded:true };
  ok('通关也涨积分', TW.rankScore(save) > a + 50);
})();

console.log('\n=== 11. 体力 ===');
(function(){
  save = TW.freshSave();
  var max = DATA.STAMINA.MAX, used = 0;
  while (TW.spendStamina(save)) used++;
  ok('体力够花 ' + max + ' 次', used === max);
  ok('花完扣不动', TW.spendStamina(save) === false);
  save.staminaAt = Date.now() - 4*60*1000;
  TW.regenStamina(save, Date.now());
  ok('随时间回复体力', save.stamina >= 2);
})();

console.log('\n=== 12. 图鉴 ===');
(function(){
  save = TW.freshSave();
  save.levels.lv1 = { solved:true, clues:{}, rewarded:true };
  var cx = TW.codex(save);
  ok('图鉴 11 关', cx.length === 11);
  ok('已通关项点亮', cx[0].solved === true);
  ok('未解锁项标 locked', cx[cx.length-1].locked === true);
})();

console.log('\n=== 13. 全部 10 关都能通关（端到端） ===');
(function(){
  var bad = [];
  for (var i=0;i<10;i++){
    var sv = TW.freshSave(); sv.stamina = 99;
    var st = TW.enter(sv, DATA.LEVELS[i].id);
    if (!solveAll(st, sv)){ bad.push(DATA.LEVELS[i].id + ' 翻不出 4 位'); continue; }
    var r = TW.inputCode(st, sv, st.lv.safe);
    if (!(r.ok && r.solved)) bad.push(DATA.LEVELS[i].id + ' 正确密码开不了柜');
  }
  ok('10 关全部可解可通关', bad.length === 0, bad.join(' / '));
})();

console.log('\n=== 结果 ===');
console.log('  通过 ' + pass + ' 项，失败 ' + fails.length + ' 项');
if (fails.length){
  for (var i=0;i<fails.length;i++) console.log('  ✗ ' + fails[i]);
  process.exit(1);
}
