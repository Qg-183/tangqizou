/* ============================================================
 * 云函数 save_sync —— 云端存档（按 openid 隔离）
 *
 * 为什么整包存成 JSON 字符串而不是拆字段：
 *   存档结构会随版本变（v2 加了皮肤和道具），拆字段每次都要改表结构；
 *   整包存 + 客户端负责迁移，云函数只当保险箱。
 *
 * op: 'pull' 取存档，'push' 写存档（默认 pull）
 * ============================================================ */

var cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

var db = cloud.database();
var SAVE_COL = 'saves';

function isNoCollection(err){
  var s = (err && (err.errCode || err.code) || 0) + '';
  var m = (err && err.errMsg) || (err && err.message) || '';
  return s === '-502005' || m.indexOf('collection not exists') >= 0 || m.indexOf('DATABASE_COLLECTION_NOT_EXIST') >= 0;
}

async function ensureCollection(){
  try { await db.collection(SAVE_COL).limit(1).get(); }
  catch (e) {
    if (!isNoCollection(e)) throw e;
    try { await db.createCollection(SAVE_COL); } catch (e2) {}
  }
  return db.collection(SAVE_COL);
}

exports.main = async function(event){
  var openid = cloud.getWXContext().OPENID;
  if (!openid) return { ok: false, msg: 'no openid' };

  var col = await ensureCollection();
  var op = event.op || 'pull';

  if (op === 'push'){
    var data = String(event.data || '');
    if (!data || data.length > 20000) return { ok: false, msg: 'bad data' };
    var now = Date.now();
    var got = await col.where({ _openid: openid }).limit(1).get();
    if (got.data && got.data.length){
      await col.doc(got.data[0]._id).update({ data: { data: data, updatedAt: now } });
    } else {
      await col.add({ data: { data: data, updatedAt: now } });
    }
    return { ok: true, updatedAt: now };
  }

  var res = await col.where({ _openid: openid }).limit(1).get();
  if (res.data && res.data.length){
    return { ok: true, data: res.data[0].data || '', updatedAt: res.data[0].updatedAt || 0 };
  }
  return { ok: true, data: '', updatedAt: 0 };
};
