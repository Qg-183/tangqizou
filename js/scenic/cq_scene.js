/* ============================================================
 * cq_scene.js —— 《畅游重庆》漫游逻辑（纯逻辑，不依赖渲染 / wx）
 *
 * 玩家沿 Z 轴自动往前跑，左右横移到打卡点那一侧触发介绍。
 * 背景贴图按当前地区显示，走到下一个地区时交叉淡入。
 * 走满 10 个地区收工结算。
 *
 * 状态 S 全是普通数字/数组，可在 node 里单测：
 *   S.z        已走过的距离
 *   S.x        横向位置（-ROAD_HALF ~ +ROAD_HALF）
 *   S.areaIdx  当前地区序号
 *   S.checked  已打卡地区 id 集合
 *   S.card     当前介绍条 { mark, t } 或 null
 *   S.done     是否走完全程
 *   S.events   本帧事件，供上层消费后清空
 * ============================================================ */
var DATA = require('./cq_data.js');
var CFG = DATA.CFG;

function create(){
  return {
    z: 0,
    x: 0,
    targetX: 0,
    speed: CFG.WALK_SPEED,
    running: false,
    areaIdx: 0,
    marks: DATA.order(),
    nextMark: 0,
    checked: {},
    checkedCount: 0,
    card: null,
    done: false,
    time: 0,
    events: []
  };
}

/* 横移输入：dir = -1 左 / +1 右，一次切换一条带。
 * 用 targetX 做平滑，避免手指一戳人就瞬移。 */
function steer(S, dir){
  if (S.done) return;
  var lanes = CFG.LANE_X;
  var idx = 0, best = 1e9, i;
  for (i=0;i<lanes.length;i++){
    var d = Math.abs(lanes[i] - S.targetX);
    if (d < best){ best = d; idx = i; }
  }
  idx = Math.max(0, Math.min(lanes.length - 1, idx + dir));
  S.targetX = lanes[idx];
}

function setRun(S, on){ S.running = !!on; }

/* 当前所处地区：地区 i 的路段是 [i*SEGMENT, (i+1)*SEGMENT)，
 * 打卡点在中点 (i+0.5)*SEGMENT。这样背景与地标牌始终同一个地区。 */
function areaAt(S){
  var idx = Math.floor(S.z / CFG.SEGMENT);
  return Math.max(0, Math.min(S.marks.length - 1, idx));
}

function update(S, dt){
  if (S.done){
    if (S.card) { S.card.t -= dt; if (S.card.t <= 0) S.card = null; }
    return;
  }
  S.time += dt;

  // 前进 + 横移（向目标带平滑靠拢）
  S.speed = S.running ? CFG.RUN_SPEED : CFG.WALK_SPEED;
  S.z += S.speed * dt;
  var dx = S.targetX - S.x;
  var step = CFG.LATERAL * dt;
  if (Math.abs(dx) <= step) S.x = S.targetX;
  else S.x += (dx > 0 ? step : -step);

  // 打卡判定：走到地区附近，且人在打卡点那一侧
  while (S.nextMark < S.marks.length){
    var m = S.marks[S.nextMark];
    var dz = m.z - S.z;
    if (dz > CFG.CHECK_RADIUS) break;          // 还没到
    var wantSide = m.side * Math.abs(CFG.LANE_X[2]); // ±6
    if (!S.checked[m.id] && Math.abs(S.x - wantSide) <= CFG.CHECK_SIDE){
      S.checked[m.id] = true;
      S.checkedCount++;
      S.card = { mark: m, t: CFG.CARD_TIME };
      S.events.push({ type:'check', mark:m, count:S.checkedCount });
    }
    // 过了这个点（不管有没有打到）就不再追
    if (dz < -CFG.CHECK_RADIUS) S.nextMark++;
    else break;
  }

  // 地区切换
  var ai = areaAt(S);
  if (ai !== S.areaIdx){
    S.areaIdx = ai;
    S.events.push({ type:'area', area:DATA.AREAS[ai], idx:ai });
  }

  // 介绍条倒计时
  if (S.card){ S.card.t -= dt; if (S.card.t <= 0) S.card = null; }

  // 走完全程
  var total = S.marks.length * CFG.SEGMENT;
  if (S.z >= total + CFG.SEGMENT * 0.5){
    S.done = true;
    S.events.push({ type:'finish', checked:S.checkedCount, total:S.marks.length, time:S.time });
  }
}

/* 给地区补上世界坐标。create 里已经写好，这里保留兼容旧调用。 */
function layout(S){
  for (var i=0;i<S.marks.length;i++){
    S.marks[i].z = (i + 0.5) * CFG.SEGMENT;
  }
  return S;
}

function progress(S){
  var total = S.marks.length * CFG.SEGMENT + CFG.SEGMENT * 0.5;
  return Math.min(1, S.z / total);
}

module.exports = {
  create: function(){ return layout(create()); },
  update: update,
  steer: steer,
  setRun: setRun,
  areaAt: areaAt,
  progress: progress,
  layout: layout
};
