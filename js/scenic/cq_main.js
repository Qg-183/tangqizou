/* ============================================================
 * cq_main.js —— 《畅游重庆》总控
 *
 * 对 game.js 只暴露 enter / exit / step / draw / touch / loading。
 * 用写实街景贴图做全屏背景 + Canvas 2D 透视跑酷层，
 * 直接画在主画布上——不需要 WebGL、不需要离屏画布、不需要 three。
 * 原跑酷的画布、循环、存档一律不动。
 * ============================================================ */
var DATA = require('./cq_data.js');
var SCENE = require('./cq_scene.js');
var RENDER = require('./cq_render.js');
var UI = require('./cq_ui.js');

var R = null;         // 渲染资源（图片等）
var S = null;         // 漫游状态
var drawQueue = [];   // 打卡时要播的语音 id（由 game.js 消费）
var wxRef = null;
var lastDt = 0.016;   // render 用：step 里记录本帧 dt，draw 时取

function enter(wx){
  wxRef = wx;
  if (!R) R = RENDER.create(wx);
  S = SCENE.create();
  drawQueue.length = 0;
  return S;
}

function exit(){
  S = null;
}

function active(){ return !!S; }

/* 图片是否全部加载完（未就绪时 draw 画进度条，逻辑也暂缓） */
function loading(){ return !R || !RENDER.ready(R); }

function step(dt){
  lastDt = dt || 0.016;
  if (!S) return;
  if (!RENDER.ready(R)) return;   // 加载中不推进，避免加载时白跑掉里程
  SCENE.update(S, dt);
  var ev = S.events;
  for (var i=0;i<ev.length;i++){
    if (ev[i].type === 'check' && ev[i].mark.voice){
      drawQueue.push(ev[i].mark.voice);   // 打卡语音
    } else if (ev[i].type === 'area'){
      drawQueue.push('street');           // 换地区的过门音
    }
  }
  ev.length = 0;
}

/* 直接把街景 + 跑酷层 + UI 画到主画布。
 * ctx 应已 setTransform 到 960×540 逻辑系。 */
function draw(ctx, dt){
  if (!S) return;
  RENDER.render(ctx, R, S, dt || lastDt);
  if (!RENDER.ready(R)) return;   // 加载画面已经画了，不再叠 UI
  UI.draw(ctx, S);
}

/* 触摸：返回键 / 结算按钮 / 左右横移 / 下半屏加速
 * 返回 true 表示这次点击已被本模式消费。 */
function touch(x, y, phase){
  if (!S) return false;
  if (phase === 'end'){
    SCENE.setRun(S, false);
    return true;
  }
  if (UI.hitBack(x, y)) return 'back';
  if (S.done){
    if (UI.hitAgain(x, y)) return 'again';
    if (UI.hitHome(x, y)) return 'home';
    return true;
  }
  if (UI.hitAgain(x, y) || UI.hitHome(x, y)) return true;

  // 下半屏按住 = 加速
  if (y > RENDER.H * 0.62){ SCENE.setRun(S, true); }
  // 左右横移
  if (x < RENDER.W / 2) SCENE.steer(S, -1);
  else SCENE.steer(S, 1);
  return true;
}

function takeVoices(){
  var v = drawQueue.slice();
  drawQueue.length = 0;
  return v;
}

function state(){ return S; }

module.exports = {
  enter: enter, exit: exit, active: active, loading: loading,
  step: step, draw: draw, touch: touch,
  takeVoices: takeVoices, state: state
};
