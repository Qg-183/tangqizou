/* ============================================================
 * game.js —— 微信小游戏入口
 * 逻辑层：电梯调度 / 客人判定 / 计时计分
 * 绘制层：js/scenes.js（场景与楼体）+ js/ui.js（操作界面）
 * ============================================================ */

var P  = require('./js/scenes.js');
var U  = require('./js/ui.js');
var D  = require('./js/data.js');

var FLOORS = D.FLOORS;
var GUEST_DEFS = D.GUEST_DEFS;
var CAP = D.CAP;
var TOTAL_TIME = D.TOTAL_TIME;
var PATIENCE = D.PATIENCE;

/* ---------------- 画布与适配 ---------------- */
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

P.bindContext(ctx);

function beginFrame(){
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#E7E1D2';
  ctx.fillRect(0, 0, CW, CH);
  ctx.setTransform(scale, 0, 0, scale, offX, offY);
}

/* 屏幕坐标（CSS px）→ 逻辑画布坐标 */
function toLogic(clientX, clientY){
  var px = clientX * dpr, py = clientY * dpr;
  return { x: (px - offX) / scale, y: (py - offY) / scale };
}

/* ---------------- 状态 ---------------- */
var S = {};
var ui = U.makeUi();

function initState(){
  S = {
    phase: 'ready',
    time: TOTAL_TIME,
    score: 0,
    carFloorF: 1,
    target: 1,
    dwell: true,
    moveFrom: 1, moveT: 0, moveDur: 0,
    doorOpen: 1,
    doorMax: 1,
    doorFlash: 0,
    car: [],
    guests: GUEST_DEFS.map(function(g){
      return {
        id: g.id, name: g.name, color: g.color, quote: g.quote, belief: g.belief,
        truth: g.truth, follow: g.follow, teach: g.teach, from: g.from, mutter: g.mutter,
        kind: g.kind, seed: g.seed,
        phase: 'wait', patience: PATIENCE, followUsed: false, warned: [],
        talking: false, talkT: 0, greetT: 0
      };
    }),
    log: [],
    toast: null,
    scorePop: 0,
    fullWarn: 0,
    teachDone: false,
    doorStage: 0,
    peekT: 0,
    bub: [],
    bubQ: [],
    figures: [],
    sceneT: 0,
    mutterCD: 5,
    shake: 0
  };
  P.setState(S);
}

/* ---------------- 日志与气泡 ---------------- */
function pushLog(text, kind){
  S.log.unshift({ t: text, k: kind || '' });
  if (S.log.length > 3) S.log.pop();
}

function pushBubble(name, text, color, ax){
  S.bubQ.push({ name: name, text: text, color: color, ax: ax, t: 0, hold: 0 });
  if (S.bubQ.length > 5) S.bubQ.shift();
}

function say(g, text, kind){
  pushLog('<b>' + g.name + '：</b>' + text, kind);
  pushBubble(g.name, text, g.color, P.metrics().SW / 2);
  // 说话时角色会张嘴比划：时长 = 打字时间 + 收尾
  g.talkT = text.length / 26 + 1.1;
  g.talking = true;
}

function updateBubbles(dt){
  for (var i=S.bub.length-1; i>=0; i--){
    var b = S.bub[i];
    b.t += dt;
    var full = Math.min(b.text.length, Math.floor(b.t * 26));
    if (full >= b.text.length){
      b.hold += dt;
      if (b.hold > 2.4) S.bub.splice(i, 1);
    }
  }
  while (S.bub.length < 2 && S.bubQ.length){
    var nb = S.bubQ.shift();
    nb.t = 0; nb.hold = 0;
    S.bub.push(nb);
  }
}

/* ---------------- 客人 ---------------- */
function aliveCount(){
  var n = 0;
  for (var i=0;i<S.guests.length;i++){
    var p = S.guests[i].phase;
    if (p === 'wait' || p === 'ride') n++;
  }
  return n;
}

/* 这一层等电梯的人，按「还可以忍多久」从少到多排队。
 * 轿厢满了的时候，等最久的人先上——不然玩家会因为随机顺序觉得自己被坑。 */
function queueAt(f){
  var q = [];
  for (var i=0;i<S.guests.length;i++){
    var g = S.guests[i];
    if (g.phase === 'wait' && g.from === f) q.push(g);
  }
  q.sort(function(a, b){ return a.patience - b.patience; });
  return q;
}

function boardAt(f){
  var q = queueAt(f);
  var added = 0, SW = P.metrics().SW;
  for (var i=0;i<q.length;i++){
    if (S.car.length >= CAP) break;
    var g = q[i];
    g.phase = 'ride';
    S.car.push(g);
    if (added < 2) pushBubble(g.name, g.quote, g.color, SW/2 + added*40 - 20);
    added++;
  }
  if (q.length > added){
    S.fullWarn = 0.9;
    pushLog('轿厢满了，还有 ' + (q.length - added) + ' 人没上得来。', 'bad');
  }
  return added;
}

function askFollow(g){
  if (S.phase !== 'play' || g.followUsed) return;
  g.followUsed = true;
  S.time -= 3;
  say(g, g.follow, 'good');
  pushLog('（追问花掉 3 秒）', 'bad');
}

function praise(){
  return D.PRAISE[Math.floor(Math.random() * D.PRAISE.length)];
}

function complain(f){
  var tpl = D.COMPLAIN[Math.floor(Math.random() * D.COMPLAIN.length)];
  return tpl.replace('{f}', f);
}

function buzz(heavy){
  if (!wx.vibrateShort) return;
  try { wx.vibrateShort({ type: heavy ? 'heavy' : 'light' }); } catch (e) {}
}

function addWalker(g, dir, label, lc){
  var m = P.metrics();
  S.figures.push({
    x: m.SX + m.SW/2 - 40, base: m.GY + 8, vx: dir * (46 + Math.random()*18),
    color: g.color, kind: g.kind, seed: g.seed || 0,
    label: label, lc: lc, life: 0, max: 2.1
  });
}

/* ---------------- 到站结算 ---------------- */
function arrive(){
  var f = S.target;
  var riders = S.car.slice();
  var before = S.car.length;
  // 门一开，等这层的人朝电梯招手
  for (var wi=0; wi<S.guests.length; wi++){
    var wg = S.guests[wi];
    if (wg.phase === 'wait' && wg.from === f) wg.greetT = 1.5;
  }
  var added = boardAt(f);
  // 有人要下（真到站，或者自以为到站）就全开；纯粹路过的楼层只开一条缝
  var willExit = false;
  for (var ri=0; ri<riders.length; ri++){
    if (riders[ri].truth === f || riders[ri].belief.indexOf(f) !== -1){ willExit = true; break; }
  }
  S.dwell = true;
  S.doorFlash = 0.9;
  S.doorStage = 0;          // 先开到一半，停一下，再全开
  S.peekT = 0;
  S.doorMax = (willExit || added > 0) ? 1 : 0.16;
  if (willExit || added > 0) buzz(false);

  if (added > 0) pushLog('门开了，' + added + ' 位客人上车。', '');

  if (riders.length === 0){
    if (added === 0) pushLog(f + 'F 没有人等电梯。', '');
    return;
  }

  var resolved = false, okN = 0, lostN = 0;
  for (var i=0;i<riders.length;i++){
    var g = riders[i];
    if (g.truth === f){
      g.phase = 'ok';
      S.score += 10;
      okN++;
      S.car.splice(S.car.indexOf(g), 1);
      say(g, praise(), 'good');
      addWalker(g, -1, '✓', '#1D7A66');
      buzz(false);
      resolved = true;
    } else if (g.belief.indexOf(f) !== -1){
      if (!S.teachDone){
        /* 第一次送错，不算数。
         * 与其在开场页写三行规则让人读，不如让他先错一次：
         * 客人不下车，站在门口把"我说的 1 楼是哪一层"讲清楚。 */
        S.teachDone = true;
        // 这一次打断一下：把排队的气泡清空，让"他说什么 + 那到底是哪层"连在一起看
        S.bub.length = 0;
        S.bubQ.length = 0;
        if (g.warned.indexOf(f) === -1) g.warned.push(f);
        if (g.teach) say(g, g.teach, '');
        var tf = FLOORS[g.truth - 1];
        pushBubble('提示', '他要的是 ' + tf.n + 'F ' + tf.name + '。这次不算错。',
                   '#C58A2B', P.metrics().SW / 2);
        resolved = true;
      } else {
        g.phase = 'lost';
        S.score -= 5;
        lostN++;
        S.car.splice(S.car.indexOf(g), 1);
        say(g, complain(f), 'bad');
        addWalker(g, 1, '？', '#C0492B');
        buzz(true);
        S.shake = 0.35;
        pushLog('（' + g.name + ' 在 ' + f + 'F 走丢了，-5 分）', 'bad');
        resolved = true;
      }
    } else {
      if (g.warned.indexOf(f) === -1){
        g.warned.push(f);
        say(g, '师傅，这不是我说的那层哦。', '');
      }
    }
  }
  if (!resolved && before > 0 && added === 0) pushLog(f + 'F 不是他们要去的楼层。', '');

  if (okN > 0){
    S.toast = { text: okN > 1 ? ('送达 ' + okN + ' 人  +' + (okN*10)) : '送达  +10', color:'#1D7A66', t:1.5 };
  } else if (lostN > 0){
    S.toast = { text: '走丢 ' + lostN + ' 人  −' + (lostN*5), color:'#C0492B', t:1.5 };
  }
  if (okN > 0 || lostN > 0) S.scorePop = 1;
  checkEnd();
}

function checkEnd(){
  if (aliveCount() === 0) endGame(true);
}

function endGame(cleared){
  if (S.phase === 'end') return;
  S.phase = 'end';

  var total = S.guests.length, ok = 0, lost = 0;
  for (var i=0;i<S.guests.length;i++){
    if (S.guests[i].phase === 'ok') ok++;
    if (S.guests[i].phase === 'lost') lost++;
  }
  ui.overlay = 'end';
  ui.endData = {
    cleared: cleared,
    ok: ok,
    lost: lost,
    total: total,
    rate: Math.round(ok / total * 100),
    score: S.score
  };
}

/* ---------------- 开始 ---------------- */
function startGame(){
  initState();
  S.phase = 'play';
  ui.overlay = null;
  ui.endData = null;
  pushLog('电梯停在一楼，门开着。点楼层，去接客人。', '');
  arrive();
  S.doorFlash = 0.8;
}

/* ---------------- 电梯 ---------------- */
var FLOOR_SEC = 0.26;   // 每层行进时长
var MOVE_PAD  = 0.30;   // 起步加速 + 制动减速的固定补偿

/* 位移不再按速度积分，而是记录一段「行程」用缓动推进：
 * 好处是中途改目标不会出现速度突变，启停也有重量。 */
function startMove(f){
  S.target = f;
  S.moveFrom = S.carFloorF;
  S.moveT = 0;
  S.moveDur = Math.abs(f - S.carFloorF) * FLOOR_SEC + MOVE_PAD;
  S.dwell = false;
}

function goFloor(f){
  if (S.phase !== 'play') return;
  if (S.dwell && f === S.target && Math.abs(S.carFloorF - f) < 0.02) return;
  if (!S.dwell && f === S.target) return;      // 已经在去这一层了
  startMove(f);
}

/* ---------------- 主循环 ---------------- */
var lastTs = 0;

function step(dt){
  S.sceneT += dt;

  if (S.phase === 'play'){
    S.time -= dt;
    if (S.time <= 0){ S.time = 0; endGame(false); }

    // 电梯门：有人上下时先开到 55% 停一下（让客人探头看一眼），再全开
    var want;
    if (!S.dwell) want = 0;
    else if (S.doorStage === 0) want = Math.min(0.55, S.doorMax);
    else want = S.doorMax;
    var rate = S.dwell ? 5.0 : 4.2;
    S.doorOpen += (want - S.doorOpen) * Math.min(1, dt * rate);
    if (S.dwell && S.doorStage === 0 && S.doorOpen > want - 0.03){
      S.peekT += dt;
      if (S.peekT > 0.16) S.doorStage = 1;
    }
    if (S.dwell && S.doorOpen > S.doorMax - 0.005) S.doorOpen = S.doorMax;
    if (S.doorOpen < 0.005) S.doorOpen = 0;

    // 运行（门基本关上才走）—— 余弦缓动，起步加速、到站减速
    if (!S.dwell && S.doorOpen < 0.12 && S.moveDur > 0){
      S.moveT += dt;
      var p = S.moveT / S.moveDur;
      if (p >= 1){
        S.carFloorF = S.target;
        arrive();
      } else {
        var e = 0.5 - 0.5 * Math.cos(Math.PI * p);
        S.carFloorF = S.moveFrom + (S.target - S.moveFrom) * e;
      }
    }

    // 耐心
    for (var i=0;i<S.guests.length;i++){
      var g = S.guests[i];
      if (g.talkT > 0){
        g.talkT -= dt;
        if (g.talkT <= 0) g.talking = false;
      }
      if (g.greetT > 0) g.greetT = Math.max(0, g.greetT - dt);
      if (g.phase === 'wait' || g.phase === 'ride'){
        g.patience -= dt;
        if (g.patience <= 0){
          if (g.phase === 'ride'){
            g.phase = 'lost';
            S.car.splice(S.car.indexOf(g), 1);
            S.score -= 5;
            pushLog('<b>' + g.name + '</b> 等不及，自己走了。', 'bad');
            checkEnd();
          } else {
            g.phase = 'gone';
            pushLog('<b>' + g.name + '</b> 等不到电梯，走楼梯了。', 'bad');
            checkEnd();
          }
        }
      }
    }

    // 走丢小人
    for (var k=S.figures.length-1; k>=0; k--){
      var fg = S.figures[k];
      fg.life += dt;
      fg.x += fg.vx * dt;
      if (fg.life > fg.max) S.figures.splice(k, 1);
    }

    // 轿厢闲聊
    if (!S.dwell && S.car.length > 0){
      S.mutterCD -= dt;
      if (S.mutterCD <= 0){
        S.mutterCD = 6 + Math.random()*3;
        var who = S.car[Math.floor(Math.random() * S.car.length)];
        var ms = who.mutter || [];
        if (ms.length){
          var line = ms[Math.floor(Math.random() * ms.length)];
          var idx = S.car.indexOf(who);
          var SW = P.metrics().SW;
          pushBubble(who.name, line, who.color, SW/2 + (idx - (S.car.length-1)/2) * 66);
        }
      }
    }

    if (S.doorFlash > 0) S.doorFlash = Math.max(0, S.doorFlash - dt * 1.6);
    if (S.toast && S.toast.t > 0) S.toast.t -= dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 1.4);
    if (S.scorePop > 0) S.scorePop = Math.max(0, S.scorePop - dt * 3.2);
    if (S.fullWarn > 0) S.fullWarn = Math.max(0, S.fullWarn - dt * 2.2);
    if (ui.pressT > 0) ui.pressT = Math.max(0, ui.pressT - dt);
  }

  updateBubbles(dt);
}

function render(){
  beginFrame();

  // 遮罩打开时，背景仍画出来（有点"暂停在门口"的感觉）
  P.paint(S.sceneT);
  U.draw(ctx, S, FLOORS, ui);
}

function loop(ts){
  if (!lastTs) lastTs = ts;
  var dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  step(dt);
  render();

  requestAnimationFrame(loop);
}

/* ---------------- 触摸 ---------------- */
function onTouch(e){
  var t = e.touches && e.touches[0];
  if (!t) return;
  var p = toLogic(t.clientX, t.clientY);
  var r = U.hitTest(p.x, p.y, S, ui);

  if (r.type === 'start'){ startGame(); return; }
  if (r.type === 'again'){ startGame(); return; }
  if (r.type === 'closeHelp'){ ui.overlay = null; return; }
  if (r.type === 'help'){ ui.overlay = 'help'; return; }
  if (r.type === 'floor'){ ui.pressF = r.f; ui.pressT = 0.14; goFloor(r.f); return; }
  if (r.type === 'ask'){
    var g = S.car[r.index];
    if (g) askFollow(g);
    return;
  }
}

wx.onTouchStart(onTouch);

/* ---------------- 调试钩子（仅网页预览壳使用） ---------------- */
if (wx.__DEBUG__){
  wx.__game = {
    getS: function(){ return S; },
    getUi: function(){ return ui; },
    start: startGame,
    go: goFloor,
    arrive: function(f){ S.target = f; S.carFloorF = f; S.dwell = false; S.doorOpen = 0; arrive(); }
  };
}

/* ---------------- 启动 ---------------- */
initState();
requestAnimationFrame(loop);
