/* ============================================================
 * run_cloud.js —— 云开发客户端封装（全服榜 + 云端存档）
 *
 * 设计底线：**云是增强，不是依赖**。
 * 任何一步失败（没配置环境、没开通云开发、网络断了、集合没建）
 * 都只是把能力降一级，游戏本身照常能玩：
 *
 *   全服实时榜（云） → 微信好友榜（开放数据域） → 本地榜
 *   云端存档（云）   → 本地存档（wx.setStorageSync）
 *
 * 云函数负责拿可信 openid（客户端拿不到自己的 openid），
 * 实时刷新走客户端 watch（需要 rank 集合「所有人可读」）。
 * ============================================================ */

var CFG = require('./cloud_config.js');

var st = {
  on: false,
  why: '',
  db: null,
  watcher: null,
  myOpenId: ''
};

var pushTimer = null;
var lastPush = '';

/* ---------------- 初始化 ---------------- */

function init(){
  if (st.on) return true;
  /* 预览环境用假的 wx.cloud 演示全服榜（?cloud=mock），不连真云端 */
  if (typeof wx !== 'undefined' && wx.__CLOUD_MOCK && wx.cloud){
    try {
      wx.cloud.init({ env: 'mock' });
      st.db = wx.cloud.database();
      st.on = true;
      st.why = '';
      return true;
    } catch (e) {}
  }
  if (typeof wx === 'undefined' || !wx.cloud){
    st.why = '当前环境没有云开发能力';
    return false;
  }
  if (!CFG.ENV){
    st.why = 'cloud_config.js 里还没填环境 ID';
    return false;
  }
  try {
    wx.cloud.init({ env: CFG.ENV, traceUser: true });
    st.db = wx.cloud.database();
    st.on = true;
    st.why = '';
  } catch (e) {
    st.on = false;
    st.why = '初始化失败：' + (e && e.message ? e.message : e);
  }
  return st.on;
}

function isOn(){ return st.on; }
function why(){ return st.why; }
function myOpenId(){ return st.myOpenId; }

function call(name, data, cb){
  if (!st.on){ cb(null); return; }
  try {
    wx.cloud.callFunction({
      name: name,
      data: data || {},
      success: function(res){ cb(res && res.result ? res.result : null); },
      fail: function(){ cb(null); }
    });
  } catch (e) { cb(null); }
}

/* ---------------- 昵称与头像 ---------------- */

/* 微信 2022 年后不再给真实昵称头像（统一"微信用户"+灰头像），
   所以全服榜用玩家自取昵称 + 内置的重庆风头像。 */
var FACES = ['chili', 'hotpot', 'rail', 'pole', 'opera', 'ropeway'];

function randomNick(){
  var n = 100 + Math.floor(Math.random() * 9000);
  return '辣椒' + n;
}

function randomFace(){
  return FACES[Math.floor(Math.random() * FACES.length)];
}

/* ---------------- 成绩提交 ---------------- */

function submitScore(best, dist, nick, face, cb){
  call('rank_submit', { best: best, dist: dist, nick: nick, face: face }, function(r){
    if (r && r.ok && r.rank){ /* 记下我的排名，结算页可以直接显示 */ }
    cb && cb(r);
  });
}

/* ---------------- 全服榜 ---------------- */

function fetchTop(cb){
  call('rank_top', { limit: CFG.TOP_N }, function(r){
    if (r && r.ok){
      if (r.openid) st.myOpenId = r.openid;
      cb(r);
    } else {
      cb(null);
    }
  });
}

/* 实时订阅：有人在榜上刷新成绩，onChange 会立刻被调用。
   需要 rank 集合权限为「所有用户可读」。 */
function watchTop(onChange){
  if (!st.on || !CFG.LIVE || !st.db) return false;
  unwatch();
  try {
    st.watcher = st.db.collection(CFG.RANK_COL)
      .orderBy('best', 'desc')
      .limit(CFG.TOP_N)
      .watch({
        onChange: function(snap){
          if (!snap || !snap.docs) return;
          var list = [];
          for (var i=0;i<snap.docs.length;i++){
            var d = snap.docs[i];
            list.push({
              nick: d.nick || '玩家',
              face: d.face || 'chili',
              best: d.best || 0,
              dist: d.dist || 0,
              me: !!(st.myOpenId && d._openid === st.myOpenId)
            });
          }
          onChange(list);
        },
        onError: function(){ unwatch(); }
      });
    return true;
  } catch (e) {
    st.watcher = null;
    return false;
  }
}

function unwatch(){
  if (!st.watcher) return;
  try { st.watcher.close(); } catch (e) {}
  st.watcher = null;
}

/* ---------------- 云端存档 ---------------- */

function pullSave(cb){
  call('save_sync', { op: 'pull' }, function(r){
    cb(r && r.ok ? (r.data || '') : null);
  });
}

/* 防抖：跑动中存档会频繁变（吃辣椒、买道具），
   攒 2 秒再推一次，避免把云函数调用打满。 */
function pushSave(save, now){
  if (!st.on) return;
  var payload;
  try { payload = JSON.stringify(save); } catch (e) { return; }
  if (payload === lastPush) return;

  if (pushTimer){ clearTimeout(pushTimer); pushTimer = null; }
  var fire = function(){
    pushTimer = null;
    lastPush = payload;
    call('save_sync', { op: 'push', data: payload }, function(){});
  };
  if (now) fire();
  else pushTimer = setTimeout(fire, 2000);
}

/* ---------------- 存档合并 ----------------
 * 本地和云端都可能有进度（比如先在旧手机玩过），不能简单覆盖：
 *   best / peppers 取大、skins 取并集、items 取库存大的那份、
 *   equipped 若本地这套在合并后的衣柜里就留本地，否则用云端的。 */
function mergeSave(local, remote){
  if (!remote) return local;
  var out = local;
  out.best = Math.max(local.best || 0, remote.best || 0);
  out.peppers = Math.max(local.peppers || 0, remote.peppers || 0);

  var skins = [];
  var add = function(id){ if (id && skins.indexOf(id) < 0) skins.push(id); };
  (local.skins || []).forEach(add);
  (remote.skins || []).forEach(add);
  if (skins.indexOf('cq') < 0) skins.unshift('cq');
  out.skins = skins;

  var eq = local.equipped || 'cq';
  if (skins.indexOf(eq) < 0) eq = (skins.indexOf(remote.equipped) >= 0 ? remote.equipped : 'cq');
  out.equipped = eq;

  var items = {};
  var ids = {};
  var k;
  for (k in (local.items || {})) ids[k] = 1;
  for (k in (remote.items || {})) ids[k] = 1;
  for (k in ids){
    var a = (local.items || {})[k] || { n: 0, on: true };
    var b = (remote.items || {})[k] || { n: 0, on: true };
    items[k] = { n: Math.max(a.n || 0, b.n || 0), on: !!(a.n >= b.n ? a.on : b.on) };
  }
  out.items = items;

  if (!out.nick && remote.nick) out.nick = remote.nick;
  if (!out.face && remote.face) out.face = remote.face;
  return out;
}

module.exports = {
  init: init,
  isOn: isOn,
  why: why,
  myOpenId: myOpenId,
  FACES: FACES,
  randomNick: randomNick,
  randomFace: randomFace,
  submitScore: submitScore,
  fetchTop: fetchTop,
  watchTop: watchTop,
  unwatch: unwatch,
  pullSave: pullSave,
  pushSave: pushSave,
  mergeSave: mergeSave
};
