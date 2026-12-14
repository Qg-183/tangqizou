/* ============================================================
 * cq_render.js —— 《畅游重庆》写实街景表现层（纯 Canvas 2D，不依赖 three）
 *
 * 视觉构成（从后到前）：
 *   1. 全屏写实街景照片：当前地区那张，铺满画面，随前进缓慢横向漂移，
 *      换地区时交叉淡入下一张 —— 这是"真实彩色场景"的主体。
 *   2. 跑酷路面：底部一个透视梯形，分道线向玩家流动，营造纵深。
 *   3. 街边店铺招牌：两侧带透视缩放的招牌从远处飘近，强化"沿街跑"的感觉。
 *   4. 打卡地标牌：走到某地区时路边一块写名字的牌子。
 *
 * 图片异步加载：create() 发起加载，ready() 判是否全部就绪，
 * 未就绪时 draw 画加载进度条。真机用 wx.createImage，预览用 shim。
 * ============================================================ */
var DATA = require('./cq_data.js');
var CFG = DATA.CFG;

var W = 960, H = 540;

function create(wx){
  var R = {
    wx: wx,
    imgs: {},          // id -> Image
    loaded: 0,
    total: DATA.AREAS.length,
    failed: {},
    phase: 0,          // 背景漂移相位
    shopSeed: 0
  };
  for (var i=0;i<DATA.AREAS.length;i++){
    (function(a){
      var im = wx.createImage();
      im.onload = function(){ R.loaded++; };
      im.onerror = function(){ R.failed[a.id] = true; R.loaded++; };
      im.src = a.img;
      R.imgs[a.id] = im;
    })(DATA.AREAS[i]);
  }
  return R;
}

function ready(R){ return R.loaded >= R.total; }

/* 稳定伪随机，保证招牌位置每次进都一样 */
function rand(seed){
  var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawCover(ctx, img, alpha){
  /* 把照片等比缩放铺满 960×540（cover），不拉伸变形 */
  if (!img || !img.width) return;
  var scale = Math.max(W / img.width, H / img.height);
  var dw = img.width * scale, dh = img.height * scale;
  var dx = (W - dw) / 2, dy = (H - dh) / 2;
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.globalAlpha = 1;
}

/* 画一张街景：随前进做小幅横向漂移，让静态照片有动感。
 * 漂移幅度控制在 ±14px，太大就露馅（看出是平移照片）。 */
function drawBackdrop(ctx, R, S, area, alpha){
  var img = R.imgs[area.id];
  if (!img || !img.width || R.failed[area.id]){
    // 加载失败给个渐变底色，不让屏幕花掉
    var g = ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,'#7fa8c8'); g.addColorStop(1,'#c9b89a');
    ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(0,0,W,H); ctx.globalAlpha = 1;
    return;
  }
  var scale = Math.max(W / img.width, H / img.height) * 1.06; // 略放大留漂移余量
  var dw = img.width * scale, dh = img.height * scale;
  var dx = (W - dw) / 2, dy = (H - dh) / 2;
  var drift = Math.sin(R.phase * 0.5) * 14 - S.x * 1.4;  // 前进漂移 + 横移视差
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx + drift, dy, dw, dh);
  ctx.globalAlpha = 1;
}

/* 透视路面：底部梯形，分道线向玩家流动。
 * 越靠近底部越宽，制造"人在路上往前跑"的纵深感。 */
function drawRoad(ctx, S){
  var horizon = H * 0.58;      // 地平线
  var bottomW = W * 1.15;      // 底部路宽
  var topW = W * 0.10;         // 地平线处路宽
  var cx = W/2 - S.x * 6;      // 横移时路面跟着偏

  // 路面半透明深色，别盖住照片里的真实街道太多
  ctx.fillStyle = 'rgba(28,26,24,0.20)';
  ctx.beginPath();
  ctx.moveTo(cx - topW/2, horizon);
  ctx.lineTo(cx + topW/2, horizon);
  ctx.lineTo(cx + bottomW/2, H);
  ctx.lineTo(cx - bottomW/2, H);
  ctx.closePath();
  ctx.fill();

  // 分道线：从地平线到底部，按 z 相位流动
  ctx.strokeStyle = 'rgba(255,236,170,0.42)';
  ctx.lineWidth = 2;
  var k, t, y, halfW, lx;
  for (k=-1;k<=1;k+=2){
    ctx.beginPath();
    for (y=horizon; y<=H+20; y+=8){
      t = (y - horizon) / (H - horizon);       // 0 远 → 1 近
      halfW = topW/2 + (bottomW/2 - topW/2) * t * t;
      lx = cx + k * halfW * 0.34;
      if (y === horizon) ctx.moveTo(lx, y); else ctx.lineTo(lx, y);
    }
    ctx.stroke();
  }
  // 横向流动短线（速度感）
  ctx.strokeStyle = 'rgba(255,236,170,0.30)';
  ctx.lineWidth = 2.5;
  var dash = (S.z * 1.6) % 1;
  for (var i=0;i<7;i++){
    t = ((i + dash) / 7);
    t = t * t;                                  // 近处间距拉开
    y = horizon + (H - horizon) * t;
    halfW = topW/2 + (bottomW/2 - topW/2) * t;
    ctx.globalAlpha = 0.15 + t * 0.6;
    ctx.beginPath();
    ctx.moveTo(cx - halfW*0.9, y);
    ctx.lineTo(cx + halfW*0.9, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/* 街边店铺招牌：两侧各若干块，从远处（小、淡）飘到近处（大、亮）。
 * 招牌文字用地区配色 + 通用重庆店名，纯装饰，强化"看得见店铺"。 */
var SHOP_NAMES = ['火锅','小面','茶馆','抄手','串串','凉糕','豆花','烧烤','锅贴','酸辣粉'];
function drawShops(ctx, S){
  var horizon = H * 0.58;
  var n = 8;
  for (var i=0;i<n;i++){
    // 每块招牌沿 z 循环推进
    var seed = i * 3.7;
    /* 相位均匀铺开再加一点抖动：原来纯随机，同侧（i 与 i+2）的两块招牌
       有机会落在同一个屏幕位置，两块牌子连字一起叠住。
       按 i/n 铺开以后，同侧相邻两块至少差 1/4 个循环，永远错开。 */
    var prog = ((S.z * 0.010 + i / n + rand(seed) * 0.06) % 1);   // 0 远 → 1 近
    var side = (i % 2 === 0) ? -1 : 1;
    var ease = prog * prog;                         // 透视：近处加速
    var y = horizon + (H*0.92 - horizon) * ease;
    var scale = 0.12 + ease * 1.0;
    var alpha = Math.min(1, prog * 3) * (1 - Math.max(0, (prog-0.85)/0.15));
    if (alpha <= 0.01) continue;

    var bw = 54 * scale, bh = 22 * scale;
    var baseX = W/2 - S.x * 6;
    var x = baseX + side * (W*0.12 + ease * W*0.44);

    ctx.globalAlpha = alpha * 0.72;
    // 招牌底板
    ctx.fillStyle = rand(seed+1) > 0.5 ? '#9e2f22' : '#1f5c6e';
    ctx.fillRect(x - bw/2, y - bh/2, bw, bh);
    ctx.strokeStyle = 'rgba(255,220,150,0.8)';
    ctx.lineWidth = Math.max(0.5, scale);
    ctx.strokeRect(x - bw/2, y - bh/2, bw, bh);
    // 招牌字
    ctx.fillStyle = '#fff3d8';
    ctx.font = '700 ' + Math.max(6, Math.round(11*scale)) + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(SHOP_NAMES[i % SHOP_NAMES.length], x, y + 4*scale);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

/* 打卡地标牌：走到地区附近时，路边立一块写名字的牌。 */
function drawMarkSign(ctx, S){
  for (var i=0;i<S.marks.length;i++){
    var m = S.marks[i];
    var dz = m.z - S.z;
    if (dz < -CFG.CHECK_RADIUS || dz > 90) continue;
    var t = 1 - Math.max(0, dz) / 90;              // 0 远 → 1 近
    var ease = t * t;
    var y = H*0.58 + (H*0.80 - H*0.58) * ease;
    var scale = 0.4 + ease * 0.9;
    var x = W/2 - S.x*6 + m.side * (W*0.10 + ease*W*0.30);
    var bw = 96*scale, bh = 34*scale;
    ctx.globalAlpha = Math.min(1, t*2.2);
    ctx.fillStyle = 'rgba(30,24,18,0.82)';
    ctx.fillRect(x-bw/2, y-bh/2, bw, bh);
    ctx.strokeStyle = '#F0D98A'; ctx.lineWidth = Math.max(1, 1.6*scale);
    ctx.strokeRect(x-bw/2, y-bh/2, bw, bh);
    ctx.fillStyle = '#F0D98A';
    ctx.font = '700 ' + Math.max(8, Math.round(15*scale)) + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.name, x, y + 5*scale);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

/* 加载进度 */
function drawLoading(ctx, R){
  ctx.fillStyle = '#1d2340'; ctx.fillRect(0,0,W,H);
  ctx.fillStyle = '#F4EFE4';
  ctx.font = '700 26px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('山城街景加载中…', W/2, H/2 - 20);
  var p = R.total ? R.loaded / R.total : 0;
  ctx.fillStyle = 'rgba(244,239,228,0.22)';
  ctx.fillRect(W/2-150, H/2+10, 300, 10);
  ctx.fillStyle = '#F0D98A';
  ctx.fillRect(W/2-150, H/2+10, 300*p, 10);
  ctx.font = '500 14px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillStyle = 'rgba(244,239,228,0.75)';
  ctx.fillText(R.loaded + ' / ' + R.total, W/2, H/2+46);
  ctx.textAlign = 'left';
}

function render(ctx, R, S, dt){
  R.phase += dt * (S.running ? 2.2 : 1.2);

  if (!ready(R)){ drawLoading(ctx, R); return; }

  var cur = DATA.AREAS[S.areaIdx];
  // 背景：当前地区为主；跨地区交界处，下一张交叉淡入
  drawBackdrop(ctx, R, S, cur, 1);
  var nextIdx = S.areaIdx + 1;
  if (nextIdx < DATA.AREAS.length){
    var nextArea = DATA.AREAS[nextIdx];
    var zInArea = S.z - S.areaIdx * CFG.SEGMENT;   // 本地区路段内已走距离 [0,SEGMENT)
    var fade = (zInArea - CFG.SEGMENT*0.72) / (CFG.SEGMENT*0.28);
    if (fade > 0){
      fade = Math.min(1, fade);
      drawBackdrop(ctx, R, S, nextArea, fade);
    }
  }

  // 顶部/底部压暗渐变，让 HUD 与介绍条文字可读
  var tg = ctx.createLinearGradient(0,0,0,120);
  tg.addColorStop(0,'rgba(0,0,0,0.42)'); tg.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle = tg; ctx.fillRect(0,0,W,120);

  drawRoad(ctx, S);
  drawShops(ctx, S);
  drawMarkSign(ctx, S);
}

module.exports = {
  create: create,
  render: render,
  ready: ready,
  W: W, H: H
};
