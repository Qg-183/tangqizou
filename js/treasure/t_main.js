/* ============================================================
 * t_main.js —— 《山城寻宝 · 密室逃脱》总控
 *
 * 对 game.js 只暴露 enter / exit / step / draw / touch / active。
 * 接口形状与 cq_main 一致：game.js 用同一套 gameMode 分发接进来，
 * 跑酷主玩法、存档、商城一行不动。
 *
 * 页面流：wall(照片墙) → room(第一人称房间) → safe(密码键盘) → solved/failed。
 * 房间操作：左右拖画面=转身；点物件=pickProp 命中后 inspect。
 * 寻宝存档独立挂在 wx.getStorageSync(STORE_KEY)；金币皮肤仍读主存档。
 * ============================================================ */
var DATA = require('./t_data.js');
var TW = require('./t_world.js');
var DR = require('./t_draw.js');
var UI = require('./t_ui.js');

var wxRef = null;
var hooks = null;
var TS = null;          // 寻宝存档
var U = null;           // UI 运行态
var imgs = {};          // area -> Image
var imgLoaded = 0, imgTotal = 0;
var T = 0;
var drag = null;        // { x0, y0, yaw0, moved }
var lastInput = null;   // 最近一次触摸，供 move/end

/* ---------------- 存档 ---------------- */
function loadTS(){
  var raw = null;
  try { raw = wxRef.getStorageSync(DATA.STORE_KEY); } catch (e){}
  if (raw){ try { return TW.loadFromPlain(JSON.parse(raw)); } catch (e){} }
  return TW.freshSave();
}
function saveTS(){
  if (!TS) return;
  try { wxRef.setStorageSync(DATA.STORE_KEY, JSON.stringify(TW.saveToPlain(TS))); } catch (e){}
}

/* ---------------- 图片预加载 ---------------- */
function loadImages(){
  imgs = {}; imgLoaded = 0;
  var list = [];
  for (var i=0;i<DATA.LEVELS.length;i++){
    var lv = DATA.LEVELS[i];
    if (!lv.area || imgs[lv.area]) continue;
    imgs[lv.area] = null;
    list.push(lv);
  }
  imgTotal = list.length;
  if (!wxRef.createImage){ imgLoaded = imgTotal; return; }
  for (var j=0;j<list.length;j++){
    (function(lv){
      var im = wxRef.createImage();
      im.onload = function(){ imgs[lv.area] = im; imgLoaded++; DR.setImages(imgs); };
      im.onerror = function(){ imgLoaded++; };
      im.src = lv.img;
      imgs[lv.area] = im;   // 先占位，onload 后 width 才有值
    })(list[j]);
  }
  DR.setImages(imgs);
}
function imagesReady(){ return imgLoaded >= imgTotal; }

/* ---------------- 生命周期 ---------------- */
function enter(wx, hks, startSkin){
  wxRef = wx;
  hooks = hks || {};
  DR.bindContext(wx.__ctx || null);   // 真正的 ctx 由 draw 传入，这里不强依赖
  TS = loadTS();
  loadImages();
  U = {
    page: 'wall',
    modal: null,
    S: null,
    imgs: imgs,
    skin: startSkin || null,
    nextLvName: null,
    clueView: null, deco: null,
    input: '',
    joy: { dx:0, dy:0 },        // 移动轮盘当前方向
    _padPress: null,            // 密码键按下反馈 { key, t }
    // 命中缓存
    _wallRects: [], _navRects: [], _itemRects: [], _clueSlots: [],
    _toSafeBtn: null, _padKeys: [], _padDisp: [], _closeBtn: null,
    _solvedBtn: null, _failedBtn: null,
    _codexBack: null, _bagBack: null, _rankBack: null, _bagRects: []
  };
  drag = null;
  return U;
}
function exit(){ U = null; TS = null; drag = null; }
function active(){ return !!U; }

/* 进某一关 */
function openLevel(lvId){
  var lv = DATA.levelById(lvId);
  if (!lv) return;
  if (lv.comingSoon){ U.modal = 'coming'; return; }
  if (lvId !== 'lv1' && TS.unlocked < (DATA.LEVELS.indexOf(lv)+1)){
    toastWall('这一关还没解锁，先通过上一关。');
    return;
  }
  // 首次进（未通关）扣体力；已通关重玩不扣
  var done = TS.levels[lvId] && TS.levels[lvId].solved;
  if (!done && !TW.spendStamina(TS)){
    toastWall('体力不足，歇一会儿再来（每 2 分钟回 1 点）。');
    return;
  }
  U.S = TW.enter(TS, lvId);
  U.S.skin = U.skin;
  U.page = 'room';
  U.modal = null;
  U.input = '';
  U.joy = { dx:0, dy:0 };
  drag = null;
  saveTS();
}

function toastWall(text){ U._wallToast = { text:text, t:3 }; }

/* ---------------- 事件消费 ---------------- */
function drainEvents(){
  var ev = U.S ? U.S.events : [];
  for (var i=0;i<ev.length;i++){
    var e = ev[i];
    if (e.type === 'clue'){
      U.clueView = { name: clueName(U.S, e.id), text: e.text };
      U.modal = 'clue';
      buzz(false);
    } else if (e.type === 'deco'){
      U.deco = { name:e.name, info:e.info };
      U.modal = 'deco';
    } else if (e.type === 'openSafe'){
      U.modal = 'safe'; U.input = '';
    } else if (e.type === 'getkey' || e.type === 'unlock' || e.type === 'item'){
      buzz(false);
    } else if (e.type === 'solved'){
      // 下一关名（若解锁了）
      var idx = DATA.LEVELS.indexOf(U.S.lv);
      U.nextLvName = (idx>=0 && idx+1<DATA.LEVELS.length) ? DATA.LEVELS[idx+1].name : null;
      U.modal = 'solved';
      buzz(true);
      saveTS();
    } else if (e.type === 'failed'){
      U.modal = 'failed';
      buzz(true);
    } else if (e.type === 'alarm'){
      buzz(true);
    } else if (e.type === 'portal'){
      // 穿过传送门：进下一关；已是最后一关则回照片墙
      buzz(true);
      var pi = DATA.LEVELS.indexOf(U.S.lv);
      var next = DATA.LEVELS[pi+1];
      if (next && !next.comingSoon){ openLevel(next.id); }
      else { U.page='wall'; U.S=null; }
    } else if (e.type === 'level'){
      toast('升到 ' + e.level + ' 级');
    }
  }
  ev.length = 0;
}
function clueName(S, id){
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    if (p.clue===id||p.clue2===id) return p.name;
  }
  return '线索';
}
function toast(text){ if (U.S) TW.say(U.S, text, 2.6); }
function buzz(heavy){
  if (!wxRef || !wxRef.vibrateShort) return;
  try { wxRef.vibrateShort({ type: heavy?'heavy':'light' }); } catch(e){}
}

/* ---------------- 每帧 ---------------- */
function step(dt){
  if (!U) return;
  T += dt;
  if (U._wallToast && U._wallToast.t>0){ U._wallToast.t-=dt; if (U._wallToast.t<=0) U._wallToast=null; }
  if (U._padPress && U._padPress.t>0){
    U._padPress.t -= dt;
    if (U._padPress.t<=0) U._padPress = null;
  }
  if (U.S && U.page==='room' && !U.modal){
    TW.update(U.S, TS, dt, U.joy);
    drainEvents();
  }
}

/* ---------------- 绘制 ---------------- */
function draw(ctx, rankList){
  if (!U) return;
  DR.bindContext(ctx);
  // 房间：先画 3D 场景，再叠 HUD
  if (U.page==='room' && U.S && !U.S.comingSoon){
    DR.renderRoom(U.S, T);
  }
  UI.draw(ctx, U, TS, T, rankList || DATA.RANK_SEED);
  if (U._wallToast){
    /* 提示条压在 y=414：上面是主视野，下面 452 起是道具条、498 起是导航，
       这一条刚好落在两者之间的空档里，任何一页都不会盖住按钮。 */
    ctx.font='600 14px '+DR.FONT;
    var tw=ctx.measureText(U._wallToast.text).width;
    var bx=(960-tw)/2-16;
    ctx.fillStyle='rgba(20,16,12,0.9)'; DR.rr(ctx,bx,414,tw+32,32,9); ctx.fill();
    ctx.strokeStyle='rgba(240,217,138,0.45)'; ctx.lineWidth=1; ctx.stroke();
    ctx.fillStyle='#F0D98A'; ctx.textAlign='center';
    ctx.fillText(U._wallToast.text, 480, 435); ctx.textAlign='left';
  }
}

/* ---------------- 触摸 ----------------
 * 房间页两种拖拽：轮盘区=移动（joy），场景区=转身（look）；
 * 抬手时若没拖动过且命中物件，当作"点击调查"。
 * 返回 'back' 让 game.js 回主菜单。 */
function joyVec(x, y){
  var j = UI.L.joy;
  var dx=(x-j.cx)/j.r, dy=-(y-j.cy)/j.r;
  var mag=Math.hypot(dx,dy);
  if (mag>1){ dx/=mag; dy/=mag; }
  if (mag<0.16) return { dx:0, dy:0 };
  return { dx:dx, dy:dy };
}
function touch(x, y, phase){
  if (!U) return false;
  if (phase === 'end'){
    if (drag && drag.kind==='joy'){ U.joy={dx:0,dy:0}; }
    if (drag && !drag.moved && drag.tapPropId && U.page==='room' && !U.modal){
      // 抬手才算点击调查（避免拖拽误触）
      var ir = TW.inspect(U.S, TS, drag.tapPropId);
      if (ir && ir.far){ /* 太远提示已在逻辑层 say，drainEvents 会带出 msg */ }
      drainEvents();
      saveTS();
    }
    drag = null; lastInput = null;
    return true;
  }
  if (phase === 'move'){
    if (U.page==='room' && drag && !U.modal){
      if (drag.kind==='joy'){
        U.joy = joyVec(x, y);
      } else {
        var dx = x - drag.x0;
        if (Math.abs(dx) > 6) drag.moved = true;
        TW.setYaw(U.S, drag.yaw0 + dx * 0.005);   // 往右拖 = 向右看（视角跟着手指转）
      }
    }
    return true;
  }

  // down
  var r = UI.hitTest(x, y, U, TS);
  if (r.act==='joy'){
    drag = { kind:'joy', moved:true };
    U.joy = joyVec(x, y);
    return true;
  }
  switch (r.act){
    case 'exit': return 'back';
    case 'toWall':
      U.page='wall'; U.modal=null; U.S=null; U.joy={dx:0,dy:0}; saveTS(); return true;
    case 'backToRoom':
      // 照片墙页也能半路打开图鉴/背包/排行，这时还没有房间状态，回墙而不是空房间
      U.page = U.S ? 'room' : 'wall'; return true;
    case 'page':
      U.page=r.page; return true;
    case 'gear':
      if (hooks.toggleVoice){ hooks.toggleVoice(); toast(hooks.isVoiceOn && hooks.isVoiceOn()?'语音：开':'语音：关'); }
      return true;
    case 'enterLv':
      openLevel(r.lv); return true;
    case 'openSafe':
      if (U.S){ U.modal='safe'; U.input=''; } return true;
    case 'useItem': {
      if (U.S){ var res=TW.useItem(U.S, TS, r.id); if (!res.ok) toast(res.why); drainEvents(); saveTS(); }
      return true;
    }
    case 'closeModal': U.modal=null; return true;
    case 'solvedNext': {
      // 关掉领奖弹窗，回房间；传送门已开启，玩家自己走过去进下一关
      U.modal=null;
      return true;
    }
    case 'failedBack': U.modal=null; U.page='wall'; U.S=null; return true;
    case 'padKey': {
      if (r.key==='C') U.input='';
      else if (r.key==='OK'){
        var res2=TW.inputCode(U.S, TS, U.input);
        drainEvents(); saveTS();
        if (res2.ok && res2.solved){ /* solved 事件已开弹窗 */ }
        else if (res2.wrong){ U.input=''; }
      } else if (U.input.length<4){ U.input += r.key; }
      // 按下反馈：键盘上那一格会沉下去 2px，手指够快也看得见自己点了啥
      U._padPress = { key:r.key, t:0.18 };
      // 同步给逻辑层读
      if (U.S) U.S.input = U.input;
      return true;
    }
    case 'sceneTap': {
      if (U.page==='room' && U.S && !U.modal){
        var pid = DR.pickProp(U.S, r.x, r.y);
        drag = { kind:'look', x0:x, y0:y, yaw0:U.S.yaw, moved:false, tapPropId:pid };
      } else {
        drag = { kind:'look', x0:x, y0:y, yaw0:U.S?U.S.yaw:0, moved:false, tapPropId:null };
      }
      return true;
    }
    default:
      drag = { kind:'look', x0:x, y0:y, yaw0:U.S?U.S.yaw:0, moved:false, tapPropId:null };
      return true;
  }
}

function state(){ return U; }

module.exports = {
  enter: enter, exit: exit, active: active,
  step: step, draw: draw, touch: touch,
  state: state, imagesReady: imagesReady,
  // 调试钩子
  _openLevel: openLevel,
  _save: function(){ return TS; },
  _setInput: function(v){ if (U){ U.input=v; if(U.S)U.S.input=v; } }
};
