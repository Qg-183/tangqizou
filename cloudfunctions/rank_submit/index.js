/* ============================================================
 * 云函数 rank_submit —— 提交本局成绩（含昵称/头像），返回我的全服排名
 *
 * 为什么走云函数而不是客户端直连数据库：
 *   客户端拿不到自己的 openid（要 openid 才能定位"我那一行"），
 *   而且全服榜的写入必须防刷——云函数里能拿到可信的 OPENID。
 *
 * 首次调用时集合可能还不存在，这里会自动建，省掉一堆手动步骤。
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

async function ensureCollection(name){
  var col = db.collection(name);
  try {
    await col.limit(1).get();
  } catch (e) {
    if (!isNoCollection(e)) throw e;
    try { await db.createCollection(name); } catch (e2) { /* 并发下可能已被别人建好 */ }
  }
  return db.collection(name);
}

exports.main = async function(event){
  var openid = cloud.getWXContext().OPENID;
  if (!openid) return { ok: false, msg: 'no openid' };

  var best = Math.max(0, parseInt(event.best, 10) || 0);
  var dist = Math.max(0, parseInt(event.dist, 10) || 0);
  var nick = String(event.nick || '').slice(0, 12);
  var face = String(event.face || '').slice(0, 16);

  var col = await ensureCollection(RANK_COL);
  var now = Date.now();

  var got = await col.where({ _openid: openid }).limit(1).get();
  if (got.data && got.data.length){
    var doc = got.data[0];
    var upd = { updatedAt: now };
    if (best > (doc.best || 0)) upd.best = best;
    if (dist > (doc.dist || 0)) upd.dist = dist;
    if (nick && nick !== doc.nick) upd.nick = nick;
    if (face && face !== doc.face) upd.face = face;
    /* 只有真的变高了才更新 updatedAt 之外的字段，避免人人都在刷写 */
    if (best > (doc.best || 0) || dist > (doc.dist || 0) ||
        (nick && nick !== doc.nick) || (face && face !== doc.face)){
      await col.doc(doc._id).update({ data: upd });
    }
  } else {
    await col.add({
      data: { nick: nick || '辣椒侠', face: face || 'chili', best: best, dist: dist, updatedAt: now }
    });
  }

  /* 我的排名 = 比我分高的人数 + 1 */
  var mine = await col.where({ _openid: openid }).limit(1).get();
  var myBest = (mine.data && mine.data[0] && mine.data[0].best) || best;
  var higher = await col.where({ best: _.gt(myBest) }).count();

  return { ok: true, best: myBest, rank: higher.total + 1 };
};
