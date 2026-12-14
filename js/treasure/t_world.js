/* ============================================================
 * t_world.js —— 《山城寻宝 · 密室逃脱》逻辑层（纯逻辑，不碰 canvas / wx）
 *
 * 职责：
 *   1. 房间状态：玩家位置 px/pz + 视角 yaw（轮盘走动、拖拽转身）、
 *      调查物件要走近（REACH）、拾取线索
 *   2. 线索拿取规则：direct/calc 直接给；hidden 要放大镜或已翻到；
 *      lock 要先用钥匙解锁所在物件；keyFrom 指向藏钥匙的物件
 *   3. 保险柜密码判定：4 位，对则通关发奖（防重复），错则响警报扣体力
 *   4. 限时关：超时本关重来
 *   5. 关卡完成 → 解锁下一关；图鉴 / 排行积分 / 体力 / 存档往返
 *
 * 运行时状态 S（每次进关重建，进度在 SAVE 里）：
 *   S.lv        当前关卡数据引用
 *   S.yaw       视角朝向（弧度，0=面向北墙/-z）
 *   S.props[]   物件运行时 { id,kind,pos,wall,name,deco,clue,clue2,locked,unlocked,
 *                            key,found(线索已拿到),seen(已调查过) }
 *   S.clues[]   线索运行时 { id,kind,digits,got,hidden,needLens,unlocked }
 *   S.digits[]  已推出的密码位（4 个，未知为 null）
 *   S.known     已知位数
 *   S.code      玩家当前输入的密码串
 *   S.solved    本关是否已通关（开柜成功）
 *   S.failed    本关是否因超时/体力耗尽失败
 *   S.timeLeft  限时关剩余秒（0=不限时）
 *   S.events    本帧事件（t_ui 消费后清空）
 *   S.msg       瞬时提示 {text,t}
 *   S.hint      提示卡高亮的物件 id
 * ============================================================ */
var DATA = require('./t_data.js');
var MODELS = require('./t_models.js');

/* 出生点/传送门安全半径：确保不被 solid 家具卡住 */
var PLAYER_PAD = 0.34;
function isFree(colliders, x, z){
  for (var i=0;i<colliders.length;i++)
    if (MODELS.__hits(colliders[i], x, z, PLAYER_PAD)) return false;
  return true;
}
/* 若指定点被挡，就近挪到一个合法站位（保证关卡永远进得去） */
function findFreeSpot(colliders, ROOM, x0, z0){
  if (isFree(colliders, x0, z0)) return { x:x0, z:z0 };
  var BX=ROOM.X-0.6, BZ=ROOM.Z-0.6;
  for (var r=0.6; r<=3.2; r+=0.6){
    for (var a=0;a<12;a++){
      var ang=a/12*Math.PI*2;
      var x=Math.max(-BX,Math.min(BX, x0+Math.cos(ang)*r));
      var z=Math.max(-BZ,Math.min(BZ, z0+Math.sin(ang)*r));
      if (isFree(colliders, x, z)) return { x:x, z:z };
    }
  }
  return { x:x0, z:z0 };
}

/* ---------------- 存档（跨关持久，v2） ---------------- */
function freshSave(){
  var s = {
    v: 2,
    coins: 0, exp: 0, level: 1,
    stamina: DATA.STAMINA.MAX, staminaAt: Date.now(),
    items: {},
    levels: {},          // { lv1:{ solved, clues:{id:1}, digits, rewarded } }
    unlocked: 1          // 已解锁关卡数（含第11关占位，最多 11）
  };
  for (var i=0;i<DATA.ITEMS.length;i++) s.items[DATA.ITEMS[i].id] = 0;
  s.items.hint = 2;      // 新手送两张提示卡，第一次就摸到道具是真能用
  s.items.lens = 1;      // 送一个放大镜，hidden 线索不至于卡死
  return s;
}

function lvSave(save, lvId){
  if (!save.levels[lvId]) save.levels[lvId] = { solved:false, clues:{}, rewarded:false };
  return save.levels[lvId];
}

/* 寻宝积分：金币 + 等级×100 + 通关数×60 */
function rankScore(save){
  var solved = 0;
  for (var id in save.levels) if (save.levels[id].solved) solved++;
  return save.coins + save.level * 100 + solved * 60;
}

/* ---------------- 进关 ---------------- */
function enter(save, lvId){
  var lv = DATA.levelById(lvId);
  if (!lv) return null;
  if (lv.comingSoon) return { lv: lv, comingSoon: true, events:[], msg:null };
  var ls = lvSave(save, lvId);

  var props = [], clueById = {};
  for (var c=0;c<lv.clues.length;c++){
    clueById[lv.clues[c].id] = {
      id:lv.clues[c].id, kind:lv.clues[c].kind, digits:lv.clues[c].digits,
      text:lv.clues[c].text, got:!!ls.clues[lv.clues[c].id],
      hidden: lv.clues[c].kind==='hidden', needLens:!!lv.clues[c].needLens,
      locked: lv.clues[c].kind==='lock'
    };
  }
  for (var i=0;i<lv.props.length;i++){
    var p = lv.props[i];
    props.push({
      id:p.id, kind:p.kind, pos:p.pos, wall:p.wall, name:p.name||'', deco:p.deco||'',
      clue:p.clue||null, clue2:p.clue2||null,
      locked:!!p.locked, unlocked:!!ls['u_'+p.id], key:p.key||null,
      seen:!!ls['s_'+p.id]
    });
  }

  var colliders = MODELS.__colliders(lv);
  var spawn = findFreeSpot(colliders, DATA.ROOM, 0, DATA.ROOM.Z - 2.2);

  var S = {
    lv: lv, ls: ls, comingSoon:false,
    yaw: 0, pitch: 0,
    // 出生点：南墙门口（避开 solid 家具），面向北墙传送门方向
    px: spawn.x, pz: spawn.z,
    colliders: colliders,
    portalOpen: false, portalUsed: false,
    near: null,                 // 最近可调查物件 id（HUD 提示用）
    props: props,
    clues: lv.clues.map(function(cl){ return clueById[cl.id]; }),
    digits: [null,null,null,null],
    known: 0,
    code: '',
    solved: !!ls.solved,
    failed: false,
    timeLeft: lv.time || 0,
    events: [], msg: null, hint: null, hintT: 0,
    mapOn: false, lensOn: false,
    time: 0,
    // 镜头用：走过多少路 / 本帧是否在走（只影响观感，不参与任何规则）
    walkPhase: 0, moving: false
  };
  // 已拿到的线索回填 digits
  for (var k=0;k<S.clues.length;k++) if (S.clues[k].got) applyDigits(S, S.clues[k]);
  regenStamina(save, Date.now());
  return S;
}

function applyDigits(S, cl){
  var dg = cl.digits || [];
  for (var i=0;i<dg.length;i++){
    var pos = dg[i][0], val = dg[i][1];
    if (S.digits[pos] === null){ S.digits[pos] = val; S.known++; }
    else S.digits[pos] = val;   // 重复线索以最新为准，known 不重复加
  }
  // known 重新数一遍，避免重复位多加
  var n = 0; for (var p=0;p<4;p++) if (S.digits[p] !== null) n++;
  S.known = n;
}

function say(S, text, t){ S.msg = { text: text, t: (t || 2.6) }; }

/* ---------------- 每帧 ----------------
 * joy: {dx,dy} 轮盘方向（dx 右正、dy 上正=沿面向前进）；可选 */
var WALK_SPEED = 3.4;           // 米/秒
var REACH = 3.2;                // 调查距离（米）
function update(S, save, dt, joy){
  if (!S || S.comingSoon) return;
  S.time += dt;
  if (S.hintT > 0){ S.hintT -= dt; if (S.hintT <= 0) S.hint = null; }
  if (S.msg && S.msg.t > 0){ S.msg.t -= dt; if (S.msg.t <= 0) S.msg = null; }

  // 轮盘移动：分解到「面向/右向」两个基向量；先夹房间边界，再轴分离滑动避开家具
  S.moving = false;
  if (joy && (joy.dx || joy.dy) && !S.failed){
    var s=Math.sin(S.yaw), c=Math.cos(S.yaw);
    // 面向 = (s,0,-c)（yaw=0 朝北 -z）；右向 = (c,0,s)
    var vx = (s*joy.dy + c*joy.dx);
    var vz = (-c*joy.dy + s*joy.dx);
    var m = Math.hypot(joy.dx, joy.dy);
    var k = WALK_SPEED * dt * Math.min(1, m);
    var BX = DATA.ROOM.X - 0.55, BZ = DATA.ROOM.Z - 0.55;
    var nx = Math.max(-BX, Math.min(BX, S.px + vx*k));
    var nz = Math.max(-BZ, Math.min(BZ, S.pz + vz*k));
    var ox = S.px, oz = S.pz;
    if (S.colliders && S.colliders.length){
      var mv = MODELS.__move(S.colliders, [S.px, S.pz], [nx, nz], PLAYER_PAD);
      S.px = mv.x; S.pz = mv.z;
    } else { S.px = nx; S.pz = nz; }
    var walked = Math.hypot(S.px-ox, S.pz-oz);
    if (walked > 1e-4){ S.moving = true; S.walkPhase = (S.walkPhase||0) + walked*3.6; }
  }

  // 最近可调查物件（HUD 提示 + 交互门槛）
  var best=null, bd=1e9;
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    var d=Math.hypot(p.pos[0]-S.px, p.pos[2]-S.pz);
    if (d<bd){ bd=d; best=p; }
  }
  S.near = (best && bd<=REACH) ? best.id : null;

  // 传送门：通关后激活；走进触发半径即进下一关
  if (S.solved && !S.portalOpen){ S.portalOpen = true; }
  if (S.portalOpen && !S.portalUsed){
    var pd = Math.hypot(DATA.PORTAL.x - S.px, DATA.PORTAL.z - S.pz);
    if (pd < DATA.PORTAL.r){
      S.portalUsed = true;
      S.events.push({ type:'portal', lv:S.lv.id });
    }
  }

  // 限时：未通关才倒计时
  if (!S.solved && !S.failed && S.timeLeft > 0){
    S.timeLeft -= dt;
    if (S.timeLeft <= 0){ S.timeLeft = 0; failLevel(S, save, '时间到！这间密室的线索被重新藏好了。'); }
  }
  regenStamina(save, Date.now());
}

function turn(S, dyaw){ if (S && !S.comingSoon) S.yaw += dyaw; }
function setYaw(S, y){ if (S && !S.comingSoon) S.yaw = y; }

/* ---------------- 调查物件 ----------------
 * 返回 { ok, kind, text }，UI 据此弹线索/科普。 */
function inspect(S, save, propId){
  var p = null;
  for (var i=0;i<S.props.length;i++) if (S.props[i].id === propId) p = S.props[i];
  if (!p) return { ok:false };

  // 走近门槛：大房间里隔空点物件会破坏探索感，用轮盘走过去再调查
  var d = Math.hypot(p.pos[0]-S.px, p.pos[2]-S.pz);
  if (d > REACH){
    say(S, '太远了——用左下轮盘走到「' + (p.name || '那个物件') + '」跟前再点。', 2.6);
    return { ok:false, far:true };
  }

  // 保险柜：不在这里开，走 inputCode
  if (p.kind === 'safe'){
    say(S, '保险柜要 4 位密码。线索齐了没？已知 ' + S.known + '/4 位。', 2.6);
    S.events.push({ type:'openSafe' });
    return { ok:true, kind:'safe' };
  }

  // 上锁且没解锁的物件：要万能钥匙
  if (p.locked && !p.unlocked){
    if ((save.items.key || 0) > 0){
      save.items.key--;
      p.unlocked = true; S.ls['u_'+p.id] = 1;
      S.events.push({ type:'unlock', id:p.id });
      say(S, '用万能钥匙打开了「' + p.name + '」。');
    } else {
      say(S, '「' + p.name + '」上了锁，得有「万能钥匙」才开得开。', 3);
    }
    return { ok:true, kind:'locked' };
  }

  // 藏钥匙的物件：调查后把钥匙放进背包
  if (p.key){
    save.items.key = (save.items.key || 0) + 1;
    p.key = null;
    S.events.push({ type:'getkey', id:p.id });
    say(S, '在「' + p.name + '」里找到一把万能钥匙！');
    return { ok:true, kind:'key' };
  }

  // 线索物件
  var gave = false;
  if (p.clue) gave |= giveClue(S, save, p.clue, p);
  if (p.clue2) gave |= giveClue(S, save, p.clue2, p);
  p.seen = true; S.ls['s_'+p.id] = 1;

  if (gave) return { ok:true, kind:'clue' };
  // 纯装饰
  if (p.deco){ S.events.push({ type:'deco', name:p.name || '', info:p.deco }); return { ok:true, kind:'deco' }; }
  say(S, '这里没什么特别的。');
  return { ok:true, kind:'none' };
}

/* 给一条线索；hidden 要放大镜、lock 要物件已解锁，否则拿不到 */
function giveClue(S, save, clueId, p){
  var cl = null;
  for (var i=0;i<S.clues.length;i++) if (S.clues[i].id === clueId) cl = S.clues[i];
  if (!cl || cl.got) return false;

  if (cl.kind === 'hidden' && !S.lensOn && (save.items.lens || 0) <= 0){
    say(S, '这里好像藏着什么——用「放大镜」照一照才看得见。', 3);
    return false;
  }
  if (cl.kind === 'hidden'){
    // 消耗放大镜一次（数量>0 才扣），或本帧已 lensOn
    if ((save.items.lens || 0) > 0 && !S.lensOn) save.items.lens--;
  }
  if (cl.kind === 'lock' && p.locked && !p.unlocked){
    say(S, '「' + p.name + '」锁着，里面的线索拿不到——先解锁。', 3);
    return false;
  }

  cl.got = true; S.ls.clues[cl.id] = 1;
  applyDigits(S, cl);
  S.events.push({ type:'clue', id:cl.id, text:cl.text, digits:cl.digits, known:S.known });
  say(S, '线索：' + cl.text, 3.4);
  if (S.known >= 4) say(S, '4 位都齐了！去保险柜输入密码。', 3.2);
  return true;
}

/* ---------------- 保险柜输入 ---------------- */
function inputCode(S, save, code){
  if (S.solved) return { ok:false, why:'这关已经通过了' };
  code = String(code || '');
  if (code.length !== DATA.CODE_LEN) return { ok:false, why:'密码要 4 位' };
  if (code === S.lv.safe){
    S.solved = true; S.ls.solved = true;
    S.portalOpen = true;   // 通关瞬间传送门就开启，不用等下一帧
    claimReward(S, save);
    S.events.push({ type:'solved', lv:S.lv.id });
    say(S, '保险柜开了！走到房间尽头的白色传送门，穿过去进下一关。', 4);
    return { ok:true, solved:true };
  }
  // 错误：响警报扣体力
  var cost = S.lv.alarm || 1;
  save.stamina = Math.max(0, save.stamina - cost);
  S.events.push({ type:'alarm', cost:cost, stamina:save.stamina });
  say(S, '密码不对，警报响了！体力 -' + cost + '（正确密码的每一位都能在这间屋里找到）', 3.2);
  if (save.stamina <= 0) failLevel(S, save, '体力耗尽了，先歇会儿再来。');
  return { ok:false, wrong:true };
}

/* 通关发奖：rewarded 标记先写再发，保证只发一次 */
function claimReward(S, save){
  if (S.ls.rewarded) return;
  S.ls.rewarded = true;
  var r = S.lv.reward || {};
  save.coins += (r.coins || 0); save.exp += (r.exp || 0);
  levelCheck(S, save);
  // 解锁下一关
  var idx = DATA.LEVELS.indexOf(S.lv);
  if (idx >= 0 && idx + 1 < DATA.LEVELS.length && save.unlocked < idx + 2){
    save.unlocked = idx + 2;
    S.events.push({ type:'unlockNext', lv: DATA.LEVELS[idx+1].id });
  }
  S.events.push({ type:'reward', lv:S.lv.id, coins:r.coins||0, exp:r.exp||0 });
}

function levelCheck(S, save){
  var lv = 1 + Math.floor(save.exp / 100);
  if (lv > save.level){ save.level = lv; S.events.push({ type:'level', level:lv }); }
}

function failLevel(S, save, why){
  S.failed = true;
  S.events.push({ type:'failed', why:why });
  say(S, why, 3.4);
}

/* ---------------- 道具生效 ---------------- */
function useItem(S, save, id){
  var it = DATA.itemById(id);
  if (!it) return { ok:false, why:'没有这个道具' };
  if (S.solved) return { ok:false, why:'这关已经通过了' };
  if ((save.items[id] || 0) <= 0) return { ok:false, why:'「' + it.name + '」用完了，去别的关或宝箱里再翻翻' };

  if (it.kind === 'lens'){
    // 放大镜：本关内所有 hidden 线索现形（不立即给，需再去点物件），持续一段时间
    save.items[id]--;
    S.lensOn = true;
    S.events.push({ type:'item', id:id });
    say(S, '放大镜举起——暗处的反光都现形了，去点那些物件。', 3);
    return { ok:true };
  }
  if (it.kind === 'hint'){
    var target = null;
    for (var i=0;i<S.props.length;i++){
      var p = S.props[i];
      if (p.kind === 'safe') continue;
      if (p.clue && !clueGot(S, p.clue)){ target = p; break; }
      if (p.clue2 && !clueGot(S, p.clue2)){ target = p; break; }
    }
    if (!target) return { ok:false, why:'明面上的线索都翻到了——试试放大镜' };
    save.items[id]--;
    S.hint = target.id; S.hintT = 8;
    var cl = clueOf(S, target.clue && !clueGot(S,target.clue) ? target.clue : target.clue2);
    S.events.push({ type:'item', id:id, target:target.id });
    say(S, '提示：去调查「' + target.name + '」' + (cl && cl.digits && cl.digits[0] ? '，那里能给第 ' + (cl.digits[0][0]+1) + ' 位。' : '。'), 3.6);
    return { ok:true };
  }
  if (it.kind === 'map'){
    save.items[id]--;
    S.mapOn = true;
    S.events.push({ type:'item', id:id });
    return { ok:true };
  }
  if (it.kind === 'key'){
    var locked = null;
    for (i=0;i<S.props.length;i++) if (S.props[i].locked && !S.props[i].unlocked){ locked = S.props[i]; break; }
    if (!locked) return { ok:false, why:'这屋没有上锁的物件' };
    say(S, '钥匙收在身上——去「' + locked.name + '」点一下就用。', 3.2);
    return { ok:true };
  }
  return { ok:false, why:'这个道具暂时用不上' };
}
function clueGot(S, id){ for (var i=0;i<S.clues.length;i++) if (S.clues[i].id===id) return S.clues[i].got; return true; }
function clueOf(S, id){ for (var i=0;i<S.clues.length;i++) if (S.clues[i].id===id) return S.clues[i]; return null; }

/* ---------------- 体力 ---------------- */
function regenStamina(save, now){
  var per = 120 * 1000;
  var base = save.staminaAt || now;
  if (save.stamina >= DATA.STAMINA.MAX){ save.staminaAt = now; return; }
  var add = Math.floor((now - base) / per);
  if (add > 0){ save.stamina = Math.min(DATA.STAMINA.MAX, save.stamina + add); save.staminaAt = base + add * per; }
}
function spendStamina(save){
  if (save.stamina < DATA.STAMINA.COST_PER_RUN) return false;
  save.stamina -= DATA.STAMINA.COST_PER_RUN;
  if (!save.staminaAt) save.staminaAt = Date.now();
  return true;
}

/* ---------------- 图鉴：各关通关情况 ---------------- */
function codex(save){
  var out = [];
  for (var i=0;i<DATA.LEVELS.length;i++){
    var lv = DATA.LEVELS[i];
    var ls = save.levels[lv.id] || {};
    out.push({ lv:lv, solved:!!ls.solved, locked: i >= save.unlocked });
  }
  return out;
}

/* ---------------- 存档序列化 ---------------- */
function saveToPlain(save){ return JSON.parse(JSON.stringify(save)); }
function loadFromPlain(raw){
  var base = freshSave();
  if (!raw || typeof raw !== 'object' || raw.v !== 2) return base;
  base.coins = raw.coins | 0; base.exp = raw.exp | 0; base.level = Math.max(1, raw.level|0);
  base.stamina = (raw.stamina == null) ? DATA.STAMINA.MAX : raw.stamina;
  base.staminaAt = raw.staminaAt || Date.now();
  base.unlocked = Math.max(1, Math.min(DATA.LEVELS.length, raw.unlocked|0));
  if (raw.items) for (var k in base.items) base.items[k] = raw.items[k] | 0;
  if (raw.levels) for (var id in raw.levels) base.levels[id] = raw.levels[id];
  return base;
}

module.exports = {
  freshSave: freshSave, enter: enter, update: update, turn: turn, setYaw: setYaw,
  WALK_SPEED: WALK_SPEED, REACH: REACH,
  inspect: inspect, inputCode: inputCode, claimReward: claimReward, useItem: useItem,
  spendStamina: spendStamina, regenStamina: regenStamina,
  rankScore: rankScore, codex: codex,
  saveToPlain: saveToPlain, loadFromPlain: loadFromPlain,
  say: say
};
