/* ============================================================
 * openDataContext/index.js —— 微信开放数据域（好友排行榜）
 *
 * 好友成绩只能在这里读到：主域通过 postMessage 通知，本域用
 * wx.getFriendCloudStorage 拉取后画到 sharedCanvas 上，
 * 主域再把 sharedCanvas 原样贴到自己的画布上（1:1，不缩放）。
 *
 * 版式必须和主域 js/run_ui.js 的本地榜完全一致：
 *   逻辑画布 960×540，卡片 (240, 40, 480, 396)，标题 y=86 / 副标题 y=108，
 *   榜单行 y = 152 + i×38，最多 7 行。
 * 不一致的后果是开放数据域和主域各画一套版式，按钮和卡片对不上。
 *
 * 注意：本文件运行在独立环境，不能 require 主域的任何模块。
 * ============================================================ */

var sharedCanvas = wx.getSharedCanvas();
var ctx = sharedCanvas.getContext('2d');

var W = 960, H = 540;
/* 浏览器预览可以按 ?dpr=2 出高清截图，此时共享画布也跟着放大，
   主域贴回主画布才不会糊。真机上没有 window.__ODC_RS__，RS 恒为 1。 */
var RS = 1;
try {
  if (typeof window !== 'undefined' && window.__ODC_RS__ >= 1){
    RS = Math.min(3, window.__ODC_RS__);
  }
} catch (e) {}
sharedCanvas.width = W * RS;
sharedCanvas.height = H * RS;
if (RS !== 1) ctx.scale(RS, RS);

var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';
var INK = '#2A2622';
var INK2 = '#5A5048';
var INK3 = '#8C8378';
var CARD = '#F6F1E6';
var RED = '#D8402A';

var CLOUD_KEY = 'score';
var MAX = 7;

/* 与主域排行榜卡片同一套几何 */
var CARD_X = 240, CARD_Y = 40, CARD_W = 480, CARD_H = 396;
/* 卡片右上角关闭叉的矩形，与主域 run_ui.js 的 CLOSE_X/Y/W/H 必须一致 */
var CLOSE_X = 650, CLOSE_Y = 48, CLOSE_W = 48, CLOSE_H = 48;
var ROW_Y0 = 152, ROW_H = 38;

var list = [];          // [{nick, score, avatar, me}]
var avatars = {};       // url -> Image
var loading = false;
var shown = false;

var myOpenId = '';

function rr(x, y, w, h, r){
  r = Math.min(r, Math.min(w, h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellip(text, maxW){
  if (ctx.measureText(text).width <= maxW) return text;
  var t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

/* ---------------- 拉数据 ---------------- */

function loadAvatars(){
  for (var i=0;i<list.length;i++){
    var url = list[i].avatar;
    if (!url || avatars[url]) continue;
    var img = wx.createImage();
    img.onload = (function(u, im){
      return function(){ avatars[u] = im; draw(); };
    })(url, img);
    img.onerror = function(){};
    img.src = url;
  }
}

function fetch(){
  if (loading) return;
  loading = true;
  draw();

  wx.getFriendCloudStorage({
    keyList: [CLOUD_KEY],
    success: function(res){
      var arr = res && res.data ? res.data : [];
      var out = [];
      for (var i=0;i<arr.length;i++){
        var d = arr[i];
        var best = 0;
        var kv = d.KVDataList || [];
        for (var k=0;k<kv.length;k++){
          if (kv[k].key === CLOUD_KEY){
            var n = parseInt(kv[k].value, 10);
            if (!isNaN(n) && n > best) best = n;
          }
        }
        if (best <= 0) continue;
        out.push({
          nick: d.nickname || '玩家',
          score: best,
          avatar: d.avatarUrl || '',
          me: !!(myOpenId && d.openid === myOpenId)
        });
      }
      out.sort(function(a, b){ return b.score - a.score; });
      list = [];
      for (var j=0;j<out.length && j<MAX;j++) list.push(out[j]);
      loading = false;
      loadAvatars();
      draw();
    },
    fail: function(){
      loading = false;
      draw();
    }
  });
}

/* ---------------- 绘制（几何与主域 drawRank 对齐） ---------------- */

function draw(){
  if (!shown) return;

  ctx.clearRect(0, 0, W, H);

  // 遮罩：盖住主域的跑酷画面
  ctx.fillStyle = 'rgba(18,14,12,.72)';
  ctx.fillRect(0, 0, W, H);

  // 卡片：投影 + 底色 + 顶部高光（和 run_ui.js 的 card() 一致）
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  rr(CARD_X + 3, CARD_Y + 6, CARD_W, CARD_H, 20); ctx.fill();
  ctx.fillStyle = CARD;
  rr(CARD_X, CARD_Y, CARD_W, CARD_H, 20); ctx.fill();
  var hl = ctx.createLinearGradient(0, CARD_Y, 0, CARD_Y + 58);
  hl.addColorStop(0, 'rgba(255,255,255,.72)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  rr(CARD_X + 2, CARD_Y + 2, CARD_W - 4, 58, 18); ctx.fill();

  // 标题
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 22px ' + FONT;
  ctx.fillText('排行榜', W/2, 86);

  ctx.fillStyle = INK3;
  ctx.font = '600 11px ' + FONT;
  ctx.fillText('微信好友 · 最高分', W/2, 108);

  /* 卡片右上角的叉：必须在这里画一份。
     真机上开放数据域的画布会盖在主域按钮之上，主域那颗「×」看不见，
     只剩一个「返回」压在暗背景里，玩家会以为这页关不掉。
     坐标与主域 run_ui.js 的 CLOSE_X/Y/W/H 逐像素一致，点击仍归主域命中。 */
  ctx.fillStyle = 'rgba(42,38,34,.06)';
  rr(CLOSE_X, CLOSE_Y, CLOSE_W, CLOSE_H, 11); ctx.fill();
  ctx.strokeStyle = 'rgba(42,38,34,.24)';
  ctx.lineWidth = 1.4;
  rr(CLOSE_X, CLOSE_Y, CLOSE_W, CLOSE_H, 11); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = '700 24px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText('×', CLOSE_X + CLOSE_W/2, CLOSE_Y + CLOSE_H/2 + 8.5);

  if (loading){
    ctx.fillStyle = INK3;
    ctx.font = '400 13px ' + FONT;
    ctx.fillText('正在读取好友成绩…', W/2, 250);
    ctx.textAlign = 'left';
    return;
  }

  if (!list.length){
    ctx.fillStyle = INK3;
    ctx.font = '400 13px ' + FONT;
    ctx.fillText('还没有好友上榜', W/2, 250);
    ctx.font = '400 12px ' + FONT;
    ctx.fillText('玩一局就会出现在这里', W/2, 276);
    ctx.textAlign = 'left';
    return;
  }

  for (var i=0;i<list.length;i++){
    var it = list[i];
    var y = ROW_Y0 + i * ROW_H;

    if (it.me){
      ctx.fillStyle = 'rgba(240,217,138,.32)';
      rr(262, y - 21, 436, 34, 8); ctx.fill();
    }

    // 名次
    ctx.textAlign = 'center';
    ctx.fillStyle = i < 3 ? '#C58A2B' : INK3;
    ctx.font = '700 14px ' + FONT;
    ctx.fillText(String(i + 1), 282, y);

    // 头像（好友头像只能在这里画，主域拿不到）
    var ax = 312, ay = y - 5, ar = 12;
    var img = avatars[it.avatar];
    ctx.save();
    ctx.beginPath();
    ctx.arc(ax, ay, ar, 0, Math.PI * 2);
    ctx.clip();
    if (img){
      try { ctx.drawImage(img, ax - ar, ay - ar, ar * 2, ar * 2); }
      catch (e) { ctx.fillStyle = '#D8D2C4'; ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2); }
    } else {
      ctx.fillStyle = '#D8D2C4';
      ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(42,38,34,.10)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();

    // 昵称
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.font = (it.me ? '700 14px ' : '600 14px ') + FONT;
    ctx.fillText(ellip(it.nick, 180), 336, y);

    // 分数
    ctx.textAlign = 'right';
    ctx.fillStyle = it.me ? RED : INK2;
    ctx.font = '700 15px ' + FONT;
    ctx.fillText(String(it.score), 686, y);
  }

  ctx.textAlign = 'left';
}

/* ---------------- 消息 ---------------- */

wx.onMessage(function(msg){
  if (!msg) return;
  if (msg.type === 'show'){
    shown = true;
    if (msg.key) CLOUD_KEY = msg.key;
    fetch();
  } else if (msg.type === 'hide'){
    shown = false;
  } else if (msg.type === 'init'){
    // 预热：拿到自己的 openid，方便高亮"我"那一行
    if (wx.getUserInfo){
      wx.getUserInfo({
        openIdList: ['selfOpenId'],
        success: function(res){
          if (res && res.data && res.data[0]) myOpenId = res.data[0].openId || '';
        }
      });
    }
  }
});

draw();
