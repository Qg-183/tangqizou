/* ============================================================
 * 云函数 rank_top —— 拉全服前 N 名 + 我的排名
 *
 * 客户端也可以直连数据库读榜（实时订阅走的就是客户端 watch），
 * 但"我排第几"要数一遍比我高的人，放在云函数里一次算完，
 * 也顺便把榜单裁剪成固定条数，避免把全表推给客户端。
 * ============================================================ */

var cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

var db = cloud.database();
var _ = db.command;

var RANK_COL = 'rank';

function isNoCollection(err){
  var s = (err && (err.errCode || err.code) || 0) + '';
  var m = (err && err.errMsg) || (err && err.message) || '';
  return s === '-502005' || m.indexOf('collection not exists') >= 0 || m.indexOf('DATABASE_COLLECTION_NOT_EXIST') >= 0;
}

exports.main = async function(event){
  var openid = cloud.getWXContext().OPENID;
  var limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 20));
  var col = db.collection(RANK_COL);

  var list = [];
  var total = 0;
  try {
    var res = await col.orderBy('best', 'desc').orderBy('updatedAt', 'asc').limit(limit).get();
    total = (await col.count()).total;
    for (var i = 0; i < res.data.length; i++){
      var d = res.data[i];
      list.push({
        nick: d.nick || '玩家',
        face: d.face || 'chili',
        best: d.best || 0,
        dist: d.dist || 0,
        me: d._openid === openid
      });
    }
  } catch (e) {
    if (isNoCollection(e)) return { ok: true, list: [], me: null, total: 0 };
    throw e;
  }

  var me = null;
  try {
    var mine = await col.where({ _openid: openid }).limit(1).get();
    if (mine.data && mine.data.length){
      var m = mine.data[0];
      var higher = await col.where({ best: _.gt(m.best || 0) }).count();
      me = { rank: higher.total + 1, best: m.best || 0, nick: m.nick || '', face: m.face || '' };
    }
  } catch (e2) { me = null; }

  return { ok: true, list: list, me: me, total: total, openid: openid };
};
