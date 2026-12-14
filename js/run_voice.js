/* ============================================================
 * run_voice.js —— 语音调度（纯逻辑，可在 node 里测）
 *
 * 不直接依赖 wx：创建时把 { createInnerAudioContext } 传进来，
 * 传 null 也能跑——只走调度逻辑不出声，测试就是靠这个。
 *
 * 三条规则，都是为了"有人说话"而不是"一直在叫"：
 *   1. 冷却：同一条台词 cd 秒内不再播（撞击 2.2 秒，濒死 11 秒）
 *   2. 抢占：高优先级可打断低优先级（死亡 > 连开箱）
 *   3. 留白：低优先级之间至少隔 gap 秒，避免两句话糊在一起
 * ============================================================ */

var D = require('./run_data.js');

function create(api, opts){
  var v = {
    on: true,
    t: 0,                  // 逻辑时钟，tick 推进（不用 Date.now，方便测试）
    last: {},              // id -> 上次播放时刻
    lastAny: -99,          // 上一次任何播放的时刻
    cache: {},             // id -> InnerAudioContext（懒创建）
    broken: {},            // 播放失败的条目，不再重试
    cur: null,             // { id, prio, endAt }
    api: (api && api.createInnerAudioContext) ? api : null,
    vol: (opts && opts.volume) || 0.9,
    gap: 0.32,             // 低优先级之间的最小间隔
    stats: { played: 0, skipped: 0, failed: 0 }
  };
  return v;
}

function ctxOf(v, id){
  if (!v.api) return null;
  if (v.cache[id]) return v.cache[id];
  var d = D.voiceById(id);
  if (!d) return null;

  var a = null;
  try { a = v.api.createInnerAudioContext(); } catch (e) { return null; }
  if (!a) return null;

  try {
    a.src = d.src;
    a.volume = d.who === 'narrator' ? v.vol * 0.92 : v.vol;
    // iOS 静音键 / 来电打断都交给系统，不跟系统设置对着干
    if (a.obeyMuteSwitch !== undefined) a.obeyMuteSwitch = true;
  } catch (e) {}

  if (a.onError){
    try {
      a.onError(function(){
        // 某条音频坏了就只坏这一条，不要每帧都 try 出一次异常
        v.broken[id] = 1;
        v.stats.failed++;
        if (v.cur && v.cur.id === id) v.cur = null;
      });
    } catch (e) {}
  }

  v.cache[id] = a;
  return a;
}

function stopCur(v){
  var c = v.cur;
  if (!c) return;
  var a = v.cache[c.id];
  if (a && a.stop){ try { a.stop(); } catch (e) {} }
  v.cur = null;
}

function remaining(v){
  if (!v.cur) return 0;
  return Math.max(0, v.cur.endAt - v.t);
}

/* 返回 true 表示"这句话放出来了"，false 是被冷却/优先级/静音挡掉 */
function say(v, id){
  var d = D.voiceById(id);
  if (!d) return false;

  if (!v.on){ v.stats.skipped++; return false; }
  if (v.broken[id]){ v.stats.skipped++; return false; }

  var lastT = v.last[id];
  if (lastT !== undefined && v.t - lastT < d.cd){ v.stats.skipped++; return false; }

  // 正在说话：同优先级也别插嘴，只有更高优先级才抢
  if (v.cur && v.t < v.cur.endAt && d.prio <= v.cur.prio){
    v.stats.skipped++;
    return false;
  }

  // 留白：最高优先级（撞击/濒死/死亡）不等，其他要排队等前一句说完
  if (d.prio < 3 && v.t - v.lastAny < v.gap){ v.stats.skipped++; return false; }

  if (v.cur && v.t < v.cur.endAt) stopCur(v);

  var a = ctxOf(v, id);
  if (a){
    try {
      if (a.stop) a.stop();          // 回到 0 位，否则复播会接在上次位置
      if (a.play) a.play();
    } catch (e) {
      v.stats.failed++;
    }
  }

  v.last[id] = v.t;
  v.lastAny = v.t;
  v.cur = { id: id, prio: d.prio, endAt: v.t + d.dur + 0.12 };
  v.stats.played++;
  return true;
}

function tick(v, dt){
  v.t += dt;
  if (v.cur && v.t >= v.cur.endAt) v.cur = null;
}

/* 注意这里是"开关"不是"静音"：传 true 才出声。
   之前叫 setMute 但内部赋给 v.on，语义正好反着，一次全哑。 */
function setEnabled(v, enabled){
  v.on = !!enabled;
  if (!v.on) stopCur(v);
}

function warm(v, ids){
  /* 预热：提前建好 InnerAudioContext，第一次触发不会因为加载而吞字。
     只建对象不 play，iOS 上不会出声。 */
  for (var i=0;i<ids.length;i++) ctxOf(v, ids[i]);
  return v;
}

module.exports = {
  create: create,
  say: say,
  tick: tick,
  setEnabled: setEnabled,
  remaining: remaining,
  warm: warm
};
