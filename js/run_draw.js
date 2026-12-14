/* ============================================================
 * run_draw.js —— 全部绘制（不碰 wx 对象，只依赖标准 2D context）
 *
 * 没有一张图片素材：天空、楼群、障碍、玩家、火锅汤全部程序化绘制。
 * 地标样式由「该物体所在的世界坐标属于哪个 zone」决定，
 * 所以地标交界处自然是左边旧景、右边新景，不需要额外的淡入淡出。
 * ============================================================ */

var D = require('./run_data.js');
var P = D.PHYS;

var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';

var C = {
  ink:   '#2A2622',
  ink2:  '#5A5048',
  gold:  '#F0D98A',
  cream: '#F4EFE4',
  red:   '#D8402A',
  redD:  '#8E1F12',
  redL:  '#FF7043',
  teal:  '#1D7A66',
  mint:  '#7EE0B8',
  stone: '#9A9186',
  dark:  '#1A2028'
};

var ctx = null;
var MAIN_CV = null;

var GC = {};
/* 渲染倍率：画布物理像素 / 960 逻辑像素。
   手机 dpr=2、高清截图 dpr=2 时都是 2，离屏缓存要按这个倍率画，
   否则楼群会先按 1 倍画进缓存、再被放大，边缘发糊。 */
var RS = 1;
function bindContext(c){
  ctx = c; MAIN_CV = c.canvas; GC = {}; TCV = {}; TCV_N = 0;
  RS = Math.min(2, Math.max(1, Math.min(c.canvas.width / P.W, c.canvas.height / P.H)));
}
function cachedGrad(key, make){
  if (!GC[key]) GC[key] = make();
  return GC[key];
}
function metrics(){ return { W: P.W, H: P.H, GY: P.GY, PX: P.PX }; }

/* ---------------- 基础工具 ---------------- */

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

function fillRR(x, y, w, h, r, col){
  ctx.fillStyle = col;
  rr(x, y, w, h, r);
  ctx.fill();
}

function hex2rgb(h){
  h = h.replace('#', '');
  if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
  return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
}
function rgb2hex(r, g, b){
  function p(v){ v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }
  return '#' + p(r) + p(g) + p(b);
}
function shade(hex, k){
  var c = hex2rgb(hex);
  if (k >= 0) return rgb2hex(c[0] + (255-c[0])*k, c[1] + (255-c[1])*k, c[2] + (255-c[2])*k);
  return rgb2hex(c[0]*(1+k), c[1]*(1+k), c[2]*(1+k));
}
function mix(a, b, t){
  var x = hex2rgb(a), y = hex2rgb(b);
  return rgb2hex(x[0]+(y[0]-x[0])*t, x[1]+(y[1]-x[1])*t, x[2]+(y[2]-x[2])*t);
}

/* 稳定的伪随机：同一个整数永远给同一个值 */
function hash(i){
  var v = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return v - Math.floor(v);
}

function capsule(x1, y1, x2, y2, w1, w2, col){
  var dx = x2 - x1, dy = y2 - y1;
  var len = Math.sqrt(dx*dx + dy*dy) || 0.001;
  var nx = -dy / len, ny = dx / len;
  ctx.beginPath();
  ctx.moveTo(x1 + nx*w1, y1 + ny*w1);
  ctx.lineTo(x2 + nx*w2, y2 + ny*w2);
  ctx.lineTo(x2 - nx*w2, y2 - ny*w2);
  ctx.lineTo(x1 - nx*w1, y1 - ny*w1);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x1, y1, w1, 0, Math.PI*2); ctx.fill();
  ctx.beginPath();
  ctx.arc(x2, y2, w2, 0, Math.PI*2); ctx.fill();
}

/* ---------------- 天空 ---------------- */

/* 夜空基色：深蓝紫。各 zone 的原色往它身上调，
   这样一条街跑到另一条街天在变，但整片夜色是同一个夜。 */
var NIGHT_TOP = '#0A0F24';
var NIGHT_MID = '#1A2450';

function drawSky(S){
  var z = D.zoneAt(S.dist);
  // 低空的暖色直接写进同一条渐变里：全屏填充每帧只做一次
  var g = cachedGrad('sky_' + z.id, function(){
    var gg = ctx.createLinearGradient(0, 0, 0, P.HORIZON);
    gg.addColorStop(0, mix(NIGHT_TOP, z.sky[0], 0.18));
    gg.addColorStop(0.42, mix(NIGHT_MID, z.sky[1], 0.26));
    gg.addColorStop(0.74, mix('#3A3A6E', z.sky[1], 0.34));
    gg.addColorStop(0.90, 'rgba(255,138,72,.30)');
    gg.addColorStop(1, 'rgba(255,160,90,.52)');
    return gg;
  });
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, P.W, P.HORIZON + 4);

  /* 城市光污染：中心一团暖橙，把天际线托起来。
     没有这层，深蓝夜空会显得像块塑料板。 */
  var glow = cachedGrad('cityGlow', function(){
    var rg = ctx.createRadialGradient(P.W * 0.52, P.HORIZON - 10, 8,
                                      P.W * 0.52, P.HORIZON - 10, P.W * 0.62);
    rg.addColorStop(0, 'rgba(255,158,86,.30)');
    rg.addColorStop(0.45, 'rgba(214,96,72,.12)');
    rg.addColorStop(1, 'rgba(120,60,120,0)');
    return rg;
  });
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, P.W, P.HORIZON + 4);
}

/* 月亮：挪到天际线左侧的空档里（右上是状态区，月亮放那儿永远看不见）。
   位置固定，不随街道移动——它是"这座城市今晚的天"，不是场景道具。 */
function drawMoon(S){
  var mx = P.W * 0.115, my = P.HORIZON * 0.42, r = 13;
  var halo = cachedGrad('moonHalo', function(){
    var rg = ctx.createRadialGradient(mx, my, r * 0.6, mx, my, r * 6);
    rg.addColorStop(0, 'rgba(255,238,196,.34)');
    rg.addColorStop(0.4, 'rgba(255,222,170,.12)');
    rg.addColorStop(1, 'rgba(255,210,150,0)');
    return rg;
  });
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(mx, my, r * 6, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#FFF3D2';
  ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(232,214,168,.5)';
  ctx.beginPath(); ctx.arc(mx - 4, my - 2.6, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(mx + 4.4, my + 4, 2.8, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- 远景：山脊天际线 ---------------- */

function drawRidge(S){
  var off = (S.worldX * 0.05) % 400;
  // 两层远山：后层淡紫灰、前层深青，中间隔一道雾，才有纵深
  for (var lay=0; lay<2; lay++){
    var k = lay === 0 ? 1 : 0.62;
    ctx.fillStyle = lay === 0 ? 'rgba(52,44,88,.42)' : 'rgba(20,26,46,.62)';
    ctx.beginPath();
    ctx.moveTo(-40, P.HORIZON + 12);
    for (var i=0;i<26;i++){
      var x = -40 + i * 20 - off * (lay === 0 ? 1 : 1.35);
      var h = (26 + Math.sin((i + S.dist * 0.004) * 0.7) * 20 + hash(i) * 14) * k;
      ctx.lineTo(x, P.HORIZON + 4 - h);
    }
    ctx.lineTo(P.W + 40, P.HORIZON + 2 - 18 * k);
    ctx.lineTo(P.W + 40, P.HORIZON + 12);
    ctx.lineTo(-40, P.HORIZON + 12);
    ctx.closePath();
    ctx.fill();
  }
  // 山腰一道雾：把远山和楼群分开
  var mist = cachedGrad('ridgeMist', function(){
    var gg = ctx.createLinearGradient(0, P.HORIZON - 34, 0, P.HORIZON + 6);
    gg.addColorStop(0, 'rgba(150,160,220,0)');
    gg.addColorStop(0.6, 'rgba(150,160,220,.14)');
    gg.addColorStop(1, 'rgba(150,160,220,0)');
    return gg;
  });
  ctx.fillStyle = mist;
  ctx.fillRect(0, P.HORIZON - 34, P.W, 40);
}


/* ---------------- 天空里的东西：星、索道 ---------------- */

var STARS = [];

/* 调试用：按名字跳过某一层，用来做整帧对照 */
var SKIP = {};

function drawSkyProps(S){
  if (!STARS.length){
    for (var si=0; si<26; si++){
      STARS.push({
        x: hash(si * 3.1) * P.W,
        y: hash(si * 7.7) * P.HORIZON * 0.58,
        a: (0.10 + hash(si * 1.7) * 0.30).toFixed(2),
        r: hash(si * 5.3) > 0.82 ? 2.2 : 1.6
      });
    }
  }
  for (var i=0;i<STARS.length;i++){
    // 星星自己会喘气：整片天空都在轻轻呼吸，不是死图
    var tw = 0.72 + 0.28 * Math.sin(S.t * 1.6 + i * 1.7);
    ctx.globalAlpha = tw;
    ctx.fillStyle = 'rgba(255,244,220,' + STARS[i].a + ')';
    ctx.fillRect(STARS[i].x, STARS[i].y, STARS[i].r, STARS[i].r);
  }
  ctx.globalAlpha = 1;

  drawQiansimenBridge(S);

  // 过江索道：一条缆线横在地平线上空，一个慢慢挪过去的轿厢
  var y0 = P.HORIZON * 0.20, y1 = P.HORIZON * 0.60;
  ctx.strokeStyle = 'rgba(150,168,210,.40)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-20, y0);
  ctx.quadraticCurveTo(P.W * 0.5, (y0 + y1) / 2 + 12, P.W + 20, y1);
  ctx.stroke();
  // 缆线在夜空里的一点反光
  ctx.strokeStyle = 'rgba(220,232,255,.16)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-20, y0 - 1);
  ctx.quadraticCurveTo(P.W * 0.5, (y0 + y1) / 2 + 11, P.W + 20, y1 - 1);
  ctx.stroke();

  var p2 = (((S.worldX * 0.00022) % 1) + 1) % 1;
  var cx = -50 + p2 * (P.W + 100);
  var q = cx / (P.W + 40);
  var cy = y0 + (y1 - y0) * q + Math.sin(Math.max(0, Math.min(1, q)) * Math.PI) * 12;

  ctx.strokeStyle = 'rgba(150,168,210,.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 7); ctx.stroke();

  // 轿厢：朱红箱体 + 一圈暖窗光，夜里是个亮点
  ctx.fillStyle = '#B8311E';
  rr(cx - 8, cy + 7, 16, 12, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,150,.85)';
  rr(cx - 5.5, cy + 9.5, 11, 6, 2); ctx.fill();
  // 轿厢的灯晕：远看就是一颗悬在江上的星
  ctx.fillStyle = 'rgba(255,196,120,.18)';
  ctx.beginPath(); ctx.arc(cx, cy + 12, 13, 0, Math.PI * 2); ctx.fill();
}

/* 千厮门大桥剪影：A 形塔 + 扇形拉索 + 桥面灯带。
   它横在天际线后面，是一条压在楼群之上的弧——重庆最好认的那条线。 */
function drawQiansimenBridge(S){
  var deckY = P.HORIZON - 46;
  var x0 = -30, x1 = P.W * 0.62;
  var t1 = P.W * 0.17, t2 = P.W * 0.44;     // 两座塔的 x
  var tH = 74;                               // 塔高

  // 桥面：一条略弯的暗带，带一层暖色灯沿
  ctx.strokeStyle = 'rgba(46,40,72,.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x0, deckY + 8);
  ctx.quadraticCurveTo((x0 + x1) / 2, deckY - 5, x1, deckY + 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,198,120,.30)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x0, deckY + 5);
  ctx.quadraticCurveTo((x0 + x1) / 2, deckY - 8, x1, deckY - 1);
  ctx.stroke();

  // 两座 A 形塔
  var towers = [{ x: t1, h: tH }, { x: t2, h: tH * 0.82 }];
  for (var i=0;i<towers.length;i++){
    var tw = towers[i];
    var ty = deckY - tw.h;
    ctx.strokeStyle = 'rgba(58,50,88,.92)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(tw.x - 9, deckY + 2); ctx.lineTo(tw.x, ty);
    ctx.moveTo(tw.x + 9, deckY + 2); ctx.lineTo(tw.x, ty);
    ctx.stroke();
    // 塔顶航空灯
    ctx.fillStyle = 'rgba(255,86,60,.9)';
    ctx.beginPath(); ctx.arc(tw.x, ty - 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,86,60,.22)';
    ctx.beginPath(); ctx.arc(tw.x, ty - 2, 7, 0, Math.PI * 2); ctx.fill();

    // 扇形拉索：从塔顶往桥面两侧撒
    ctx.strokeStyle = 'rgba(150,160,205,.22)';
    ctx.lineWidth = 0.9;
    for (var c2=1; c2<=5; c2++){
      var dx = c2 * 17;
      ctx.beginPath(); ctx.moveTo(tw.x, ty + 4); ctx.lineTo(tw.x - dx, deckY + c2 * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tw.x, ty + 4); ctx.lineTo(tw.x + dx, deckY - c2 * 0.4); ctx.stroke();
    }
  }

  // 桥面车流：几粒慢慢挪的暖光，桥才像在通车
  for (var v=0; v<7; v++){
    var vx = x0 + (((S.t * (14 + v * 4) + v * 137) % (x1 - x0 + 40)) - 20);
    ctx.fillStyle = v % 2 ? 'rgba(255,224,160,.75)' : 'rgba(255,120,90,.6)';
    ctx.fillRect(vx, deckY + 4 + (v % 3), 5, 1.6);
  }
}

/* ---------------- 中景：按 zone 生成楼 ---------------- */

var TOWER_GAP = 100;

function towerAt(i){
  // 横屏视野更宽，楼要比竖屏高一档；但上限不能顶到屏幕，
  // 否则整条天际线变成一堵墙，山脊和天空全被吃掉。
  return 90 + hash(i * 3.7) * 230;
}

/* 楼群离屏缓存：
   横屏后同屏能看到十来栋楼，逐栋逐层重画（每栋十几个 fillRect + 翘檐路径）
   会吃掉整帧七成以上时间。楼本身是静态的，按 (地标段, 序号, 宽, 高) 画一次
   存成小画布，之后每帧只做一次 drawImage。
   缓存满了淘汰最久没用的那一张，而不是整表清空：
   一屏就看到十来栋，整表清空等于下一帧把它们全部重建一遍——
   实测同样的里程，整表清空要建 238 张小画布，逐个淘汰只要 110 张左右。 */
var TCV = {}, TCV_N = 0, TCV_MAX = 26, TCV_PAD = 18;
var TCV_USE = {}, TCV_TICK = 0;        // key → 最近一次用到的帧号（LRU）
var TCV_CREATED = 0, TCV_CLEARS = 0;   // 调试计数：建了几张、淘汰了几次

function evictTower(){
  var oldest = null, ot = Infinity;
  for (var k in TCV_USE){
    if (TCV_USE[k] < ot){ ot = TCV_USE[k]; oldest = k; }
  }
  if (oldest){
    delete TCV[oldest];
    delete TCV_USE[oldest];
    if (TCV_N > 0) TCV_N--;
  } else {
    TCV = {}; TCV_N = 0;
  }
}

function makeOffscreen(w, h){
  var cv = null;
  try {
    // 浏览器/预览环境优先用 DOM 画布；小游戏环境没有 document，才走 wx.createCanvas
    if (typeof document !== 'undefined' && document.createElement) cv = document.createElement('canvas');
    else if (typeof wx !== 'undefined' && wx.createCanvas) cv = wx.createCanvas();
  } catch (e){ cv = null; }
  // 兜底：某些环境的 wx.createCanvas 会把主画布再返回一次，绝不能改它的尺寸
  if (!cv || cv === MAIN_CV) return null;
  cv.width = w; cv.height = h;
  return cv;
}

function drawTowerCached(zid, i, sx, baseY, w, h){
  var bw = Math.round(w), bh = Math.round(h);
  var key = zid + ':' + i + ':' + bw + ':' + bh;
  var cv = TCV[key];
  var pw = bw + TCV_PAD * 2, ph = bh + TCV_PAD * 2;   // 逻辑尺寸

  if (!cv){
    TCV_CREATED++;
    if (TCV_N >= TCV_MAX){ evictTower(); TCV_CLEARS++; }
    cv = makeOffscreen(Math.round(pw * RS), Math.round(ph * RS));
    if (cv){
      var octx = cv.getContext('2d');
      if (octx){
        var keep = ctx;
        ctx = octx;
        ctx.save();
        ctx.scale(RS, RS);                      // 缓存按物理像素画，画完按逻辑尺寸贴回
        ctx.translate(TCV_PAD, TCV_PAD + bh);   // 局部坐标：楼底在 y=0，左边在 x=0
        paintTowerStyle(zid, 0, 0, w, h, i);
        ctx.restore();
        ctx = keep;
        TCV[key] = cv; TCV_N++;
      } else {
        cv = null;
      }
    }
    if (!cv){                                   // 拿不到离屏画布，退回直绘
      paintTowerStyle(zid, sx, baseY, w, h, i);
      return;
    }
  }
  TCV_USE[key] = TCV_TICK;
  ctx.drawImage(cv, Math.round(sx) - TCV_PAD, Math.round(baseY - bh) - TCV_PAD, pw, ph);
}

function paintTowerStyle(zid, x, baseY, w, h, i){
  if (zid === 'hongya')       drawDiaojiao(x, baseY, w, h, i);
  else if (zid === 'jiefang') drawGlassTower(x, baseY, w, h, i);
  else if (zid === 'liziba')  drawRailBlock(x, baseY, w, h, i);
  else if (zid === 'shibati') drawOldHouse(x, baseY, w, h, i);
  else                        drawPierBlock(x, baseY, w, h, i);
}

function drawTowers(S){
  // 背后视角里楼群退到了地平线上，成了一条压着路面尽头的天际线。
  // 依然按地标段换风格，只是整排都压矮——再高就把山脊和索道全吃了。
  var par = 0.10;
  var shift = S.worldX * par;
  var first = Math.floor((shift - 120) / TOWER_GAP);
  var last = Math.ceil((shift + P.W + 120) / TOWER_GAP);
  var baseY = P.HORIZON + 3;

  // 楼脚的一条暗色堤岸：楼是压在实地上的，不是漂在天上
  ctx.fillStyle = 'rgba(12,14,26,.72)';
  ctx.fillRect(0, baseY - 2, P.W, 9);
  // 堤岸上的一条暖光：对岸灯带映在江面之前，先把楼脚托起来
  ctx.fillStyle = 'rgba(255,178,104,.14)';
  ctx.fillRect(0, baseY - 3, P.W, 1.6);

  for (var i=first; i<=last; i++){
    var wx = i * TOWER_GAP;                 // 视差世界坐标
    var sx = wx - shift;
    var h = 26 + towerAt(i) * 0.16;         // 比原来高一档，天际线更有城的样子
    if (i % 7 === 0) h *= 1.85;             // 隔几栋冒一栋高的，天际线才有起伏
    var w = TOWER_GAP - 14 - hash(i * 7.1) * 12;
    // 这一栋楼属于哪个地标段，就按那个段的风格画
    // （生成街没有自己的楼型，用它 base 母街的：8 种楼型轮着来已经够变了）
    var z = D.zoneAt((S.worldX + i * 40) * P.M_PER_PX);
    drawTowerCached(z.base, i, sx, baseY, w, h);
    // 楼顶航空灯：隔一栋亮一颗，天际线才有"城市在呼吸"的感觉
    if (hash(i * 9.3) > 0.55){
      var blink = 0.35 + 0.65 * Math.abs(Math.sin(S.t * 1.4 + i));
      ctx.fillStyle = 'rgba(255,78,54,' + (0.55 * blink).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(sx + w / 2, baseY - h - 2, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 楼群整体的空气透视：越远越偏蓝紫，压一层薄雾把楼和天空糊在一起
  var hazeH = cachedGrad('towerHaze', function(){
    var gg = ctx.createLinearGradient(0, P.HORIZON - 96, 0, P.HORIZON + 4);
    gg.addColorStop(0, 'rgba(96,104,168,0)');
    gg.addColorStop(0.55, 'rgba(96,104,168,.16)');
    gg.addColorStop(1, 'rgba(120,110,170,.26)');
    return gg;
  });
  ctx.fillStyle = hazeH;
  ctx.fillRect(0, P.HORIZON - 96, P.W, 104);
}

/* 洪崖洞：层层叠叠的吊脚楼 + 翘檐 + 红灯笼 */
function drawDiaojiao(x, baseY, w, h, i){
  var floors = Math.max(2, Math.floor(h / 30));
  var fh = h / floors;
  // 整栋先垫一层深木色底：楼层之间露缝时是暗的，不是天空
  ctx.fillStyle = '#2A1A12';
  ctx.fillRect(x - 3, baseY - h, w + 6, h);

  for (var f=0; f<floors; f++){
    var fy = baseY - (f + 1) * fh;
    var inset = (f % 2) * 4;
    // 木墙：每层都往暖处提一点，愈上愈亮（灯在下层摊位，上层是窗）
    ctx.fillStyle = mix('#4E3018', '#8A5C30', 0.25 + hash(i + f) * 0.42);
    ctx.fillRect(x + inset, fy, w - inset * 2, fh - 1);
    // 木墙上的竖向木柱：吊脚楼是一根根立起来的
    ctx.fillStyle = 'rgba(34,18,8,.35)';
    for (var pc=0; pc<Math.floor(w / 18); pc++){
      ctx.fillRect(x + inset + pc * 18, fy, 1.6, fh - 1);
    }

    // 窗：暖黄纸窗 + 窗内更深的一格，看着像有人在家
    var wn = Math.max(1, Math.floor((w - 10) / 22));
    for (var k=0;k<wn;k++){
      if (hash(i * 13 + f * 7 + k) < 0.34) continue;
      var wx0 = x + inset + 5 + k * 22;
      var wy0 = fy + Math.max(4, fh * 0.22);
      var wh0 = Math.max(6, fh * 0.52);
      ctx.fillStyle = 'rgba(255,206,120,.80)';
      ctx.fillRect(wx0, wy0, 12, wh0);
      ctx.fillStyle = 'rgba(255,236,180,.55)';
      ctx.fillRect(wx0, wy0, 12, wh0 * 0.32);
      // 窗棂
      ctx.fillStyle = 'rgba(60,32,12,.55)';
      ctx.fillRect(wx0 + 5.4, wy0, 1.2, wh0);
    }

    // 翘檐：两端上挑，中间一道亮沿，是吊脚楼最好认的轮廓
    ctx.fillStyle = '#2E1A0E';
    ctx.beginPath();
    ctx.moveTo(x - 7 + inset, fy + 3);
    ctx.lineTo(x + w + 7 - inset, fy + 3);
    ctx.lineTo(x + w + 2 - inset, fy - 3);
    ctx.lineTo(x + 4 + inset, fy - 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,196,110,.30)';
    ctx.fillRect(x - 2 + inset, fy + 2.4, w + 4 - inset * 2, 1.2);
    // 檐角上挑的两笔
    ctx.strokeStyle = '#2E1A0E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 7 + inset, fy + 2); ctx.lineTo(x - 12 + inset, fy - 3);
    ctx.moveTo(x + w + 7 - inset, fy + 2); ctx.lineTo(x + w + 12 - inset, fy - 3);
    ctx.stroke();
  }

  // 檐下的红灯笼串：每层挂两只，只画亮的，暗的很脏
  for (var lf=0; lf<floors; lf++){
    if (hash(i * 3.3 + lf) < 0.45) continue;
    var ly = baseY - (lf + 1) * fh + 3;
    for (var lb=0; lb<2; lb++){
      var lx = x + (lb === 0 ? w * 0.22 : w * 0.78);
      ctx.fillStyle = '#C8341F';
      ctx.beginPath(); ctx.ellipse(lx, ly, 3.2, 4.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,190,110,.85)';
      ctx.beginPath(); ctx.ellipse(lx, ly, 1.5, 2.4, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 屋顶一只大灯笼
  if (hash(i * 5.5) > 0.45){
    var lx2 = x + w * 0.5, ly2 = baseY - h - 8;
    ctx.fillStyle = '#C8341F';
    ctx.beginPath(); ctx.ellipse(lx2, ly2 + 6, 5.5, 7, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(255,170,100,.95)';
    ctx.beginPath(); ctx.ellipse(lx2, ly2 + 6, 2.6, 3.4, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(255,150,80,.16)';
    ctx.beginPath(); ctx.arc(lx2, ly2 + 6, 14, 0, Math.PI*2); ctx.fill();
  }
}

/* 解放碑：玻璃幕墙 + 顶部方尖 */
function drawGlassTower(x, baseY, w, h, i){
  // 玻璃幕墙渐变：现在只在离屏缓存未命中时画一次，不必缓存渐变对象
  var g = ctx.createLinearGradient(0, 0, Math.round(w), 0);
  g.addColorStop(0, '#3E4C68');
  g.addColorStop(0.35, '#2E3A54');
  g.addColorStop(1, '#222C42');
  ctx.save();
  ctx.translate(x, baseY - h);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // 幕墙格
  ctx.strokeStyle = 'rgba(150,178,220,.13)';
  ctx.lineWidth = 1;
  for (var yy = baseY - h + 14; yy < baseY; yy += 20){
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke();
  }
  // 亮着的窗：两档亮度，一片暖黄里夹几格冷白，写字楼的灯不是同一个色温
  for (var r=0;r<Math.floor(h/20);r++){
    for (var c2=0;c2<Math.floor(w/16);c2++){
      var rv = hash(i*17 + r*5 + c2);
      if (rv > 0.74){
        ctx.fillStyle = rv > 0.92 ? 'rgba(198,226,255,.60)' : 'rgba(255,214,140,.62)';
        ctx.fillRect(x + 3 + c2*16, baseY - h + 14 + r*20, 8, 9);
      } else if (rv > 0.62){
        ctx.fillStyle = 'rgba(255,196,120,.24)';
        ctx.fillRect(x + 3 + c2*16, baseY - h + 14 + r*20, 8, 9);
      }
    }
  }
  // 顶
  if (hash(i * 2.3) > 0.55){
    ctx.fillStyle = '#3A465C';
    ctx.beginPath();
    ctx.moveTo(x + w/2 - 7, baseY - h);
    ctx.lineTo(x + w/2, baseY - h - 22);
    ctx.lineTo(x + w/2 + 7, baseY - h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,86,60,.85)';
    ctx.beginPath(); ctx.arc(x + w/2, baseY - h - 23, 1.9, 0, Math.PI * 2); ctx.fill();
  }
}

/* 李子坝：楼中间插一条轨道梁 */
function drawRailBlock(x, baseY, w, h, i){
  ctx.fillStyle = mix('#4A4E60', '#666C80', hash(i) * 0.6);
  ctx.fillRect(x, baseY - h, w, h);

  for (var r=0;r<Math.floor(h/26);r++){
    for (var c2=0;c2<Math.floor(w/20);c2++){
      var lit = hash(i*11 + r*3 + c2) > 0.5;
      ctx.fillStyle = lit ? 'rgba(255,206,130,.56)' : 'rgba(26,30,42,.55)';
      ctx.fillRect(x + 4 + c2*20, baseY - h + 8 + r*26, 10, 12);
    }
  }
  // 穿楼的那条梁
  var beamY = baseY - h * 0.42;
  ctx.fillStyle = '#2E3848';
  ctx.fillRect(x - 6, beamY, w + 12, 13);
  ctx.fillStyle = '#4E586C';
  ctx.fillRect(x - 6, beamY, w + 12, 5);
  // 梁里透出的车厢窗光：轻轨正从楼里穿过去
  ctx.fillStyle = 'rgba(255,214,150,.50)';
  for (var cw=0; cw<Math.floor((w + 12) / 15); cw++){
    ctx.fillRect(x - 4 + cw * 15, beamY + 3, 8, 4);
  }
}

/* 十八梯：低矮老房 + 坡屋顶 */
function drawOldHouse(x, baseY, w, h, i){
  h = Math.min(h, 96);
  ctx.fillStyle = mix('#5E4830', '#7E6242', hash(i) * 0.7);
  ctx.fillRect(x, baseY - h, w, h);

  ctx.fillStyle = '#2E2014';
  ctx.beginPath();
  ctx.moveTo(x - 6, baseY - h);
  ctx.lineTo(x + w/2, baseY - h - 20);
  ctx.lineTo(x + w + 6, baseY - h);
  ctx.closePath(); ctx.fill();
  // 屋脊一条冷光：瓦片在夜里反着天光
  ctx.strokeStyle = 'rgba(150,170,220,.30)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - 4, baseY - h - 0.5);
  ctx.lineTo(x + w/2, baseY - h - 19);
  ctx.lineTo(x + w + 4, baseY - h - 0.5);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,196,110,.62)';
  for (var k=0;k<Math.floor(w/22);k++){
    if (hash(i*9 + k) < 0.4) continue;
    ctx.fillRect(x + 6 + k*22, baseY - h + 16, 12, 14);
  }
}

/* 朝天门：码头仓库 + 塔吊 */
function drawPierBlock(x, baseY, w, h, i){
  ctx.fillStyle = mix('#36424C', '#4E5C66', hash(i) * 0.6);
  ctx.fillRect(x, baseY - h, w, h);
  ctx.fillStyle = 'rgba(18,24,32,.55)';
  for (var k=0;k<Math.floor(w/16);k++){
    ctx.fillRect(x + 4 + k*16, baseY - h + 8, 9, h - 16);
  }
  // 仓库的灯窗
  ctx.fillStyle = 'rgba(255,200,120,.45)';
  for (var wq=0; wq<Math.floor(w/16); wq++){
    if (hash(i * 6.1 + wq) < 0.55) continue;
    ctx.fillRect(x + 4 + wq*16, baseY - h + 12, 9, 6);
  }
  if (hash(i * 4.4) > 0.55){
    ctx.strokeStyle = 'rgba(240,217,138,.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w/2, baseY - h);
    ctx.lineTo(x + w/2, baseY - h - 34);
    ctx.lineTo(x + w/2 + 26, baseY - h - 26);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,190,.9)';
    ctx.beginPath(); ctx.arc(x + w/2, baseY - h - 34, 1.8, 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------------- 透视投影 ----------------
 * 背后视角：z 是跑道前方距离，scale(z) = CAM_F/(CAM_F+z)。
 * 地面上高度 hy 的点：y = 地平线 + (玩家脚下 - 地平线)*scale - hy*scale。
 * 与 run_world.js 里的 projX/projY 是同一套公式（那边只给粒子用）。 */

function pScale(z){ return P.CAM_F / (P.CAM_F + Math.max(z, -P.CAM_F * 0.55)); }
function pGroundY(z){ return P.HORIZON + (P.GY - P.HORIZON) * pScale(z); }
function pRoadHalf(z){ return P.ROAD_HALF * pScale(z); }

/* ---------------- 车道 ----------------
 * 组队模式把一条路分成左右两道：玩家 -1（左），队友 +1（右）。
 * 偏移量必须跟着透视缩放，否则远处的障碍会飘到马路外面去。
 * 单机模式所有障碍 lane=0，offset 恒为 0，画面与原来一模一样。 */
var PL = -1, ML = 1;          // 玩家道 / 队友道

function laneOff(lane, z){
  return (lane || 0) * P.ROAD_HALF * D.DUO.LANE * pScale(z);
}

/* ---------------- 地面：地平面 + 透视跑道 ---------------- */

/* 路面之外的滨江步道台面宽度（世界单位，与 ROAD_HALF 同量纲）。
 * 这个是整个近景的"地板"：路两侧各铺这么宽的石板台，
 * 台面之外才是江。取 180 是因为在透视下它正好让近处铺满屏幕、
 * 中景逐渐收窄、把江露在 y≈200~450 那一段——参考图的构图就是这个节奏。 */
var PLAT_W = 180;

function drawGround(S){
  var z = D.zoneAt(S.dist);

  /* 地平面（路两侧的地）：从地平线的暖光过渡到镜头前的暗。
   * 注意这一层的实际用途：台面之外露出来的区域全靠它。
   * 它必须是"水"，不能是"空"——台面是滨江步道，外侧就是江，
   * 用一个中性的深色渐变兜底时，近处路缘外会变成一片纯黑的虚空，
   * 步道就像是浮在什么都没有的地方。所以直接接上江面的深蓝，
   * 让台面读作"架在江上的步道"。 */
  var g = cachedGrad('plane_' + z.id, function(){
    var gg = ctx.createLinearGradient(0, P.HORIZON, 0, P.H);
    gg.addColorStop(0, mix('#2C3E60', shade(z.wall, -0.30), 0.40));
    gg.addColorStop(0.28, '#1B2C4C');
    gg.addColorStop(1, '#0C1424');
    return gg;
  });
  ctx.fillStyle = g;
  ctx.fillRect(0, P.HORIZON, P.W, P.H - P.HORIZON);

  /* 江面紧贴地平面之后画：人行道和路面随后会压在上面，
     所以江只在路缘外侧露出来，不需要手工裁剪边界。 */
  drawRiverSide(S);

  /* 路面是沿纵深采样出来的多边形，不是屏幕坐标的直线插值：
     按 y 线性插值会让近处收得太快，整条路看着像架在空中的窄木栈道。 */
  var N = 18, zNear = -240;
  function edgePath(halfFn){
    ctx.beginPath();
    for (var i=N; i>=0; i--){
      var zz = zNear + (P.AHEAD - zNear) * i / N;
      var x = P.W/2 - halfFn(zz);
      var y = pGroundY(zz);
      if (i === N) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (i=0; i<=N; i++){
      var z2 = zNear + (P.AHEAD - zNear) * i / N;
      ctx.lineTo(P.W/2 + halfFn(z2), pGroundY(z2));
    }
    ctx.closePath();
  }

  /* 滨江步道台面：从路缘一直铺到屏幕边。这一层是整个近景的地板，
     参考图里近处左右两侧全是这种被灯笼照亮的石板台，没有一处是黑的。 */
  function platHalf(zz){ return pRoadHalf(zz) + PLAT_W * pScale(zz); }

  // 台面主体：暖灰石材，比路面亮一档，靠灯笼的暖色吃进去
  var pg = cachedGrad('plat_' + z.id, function(){
    var gg = ctx.createLinearGradient(0, pGroundY(P.AHEAD), 0, P.H);
    gg.addColorStop(0, mix('#5E6280', shade(z.wall, 0.10), 0.40));
    gg.addColorStop(0.40, '#767A90');
    gg.addColorStop(1, '#8A8A9C');
    return gg;
  });
  ctx.fillStyle = pg;
  edgePath(platHalf);
  ctx.fill();

  /* 台面的石板拼缝：横向按世界坐标等距，纵向按台面宽度三分。
     只画横向缝会像楼板，加上纵向缝才是一块块石板铺出来的。 */
  var PGAP = 130;
  var pf = Math.floor(S.worldX / PGAP) + 1;
  for (var pk=0; pk<16; pk++){
    var pz = (pf + pk) * PGAP - S.worldX;
    if (pz < -40) continue;
    var ps = pScale(pz);
    if (ps < 0.08) continue;
    var pyy = pGroundY(pz);
    var phw = platHalf(pz);
    /* 石板缝要比路面那道更明显：台面是近景的主要面积，
       缝太淡的话一整片就是块均匀的灰板，看不出是石头铺的。 */
    ctx.strokeStyle = 'rgba(226,232,252,' + (0.18 * ps + 0.05).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, 2.8 * ps);
    ctx.beginPath();
    ctx.moveTo(P.W/2 - phw, pyy); ctx.lineTo(P.W/2 + phw, pyy);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(12,14,24,' + (0.26 * ps + 0.06).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, 1.6 * ps);
    ctx.beginPath();
    ctx.moveTo(P.W/2 - phw, pyy + Math.max(0.8, 1.8 * ps));
    ctx.lineTo(P.W/2 + phw, pyy + Math.max(0.8, 1.8 * ps));
    ctx.stroke();
  }
  // 纵向缝：从路缘往外按等分比例铺开，跟着透视一起收
  for (var pv=1; pv<=3; pv++){
    var frac = pv / 4;
    ctx.strokeStyle = 'rgba(214,222,244,.055)';
    ctx.lineWidth = 1;
    for (var psd=-1; psd<=1; psd+=2){
      ctx.beginPath();
      for (i=0; i<=N; i++){
        var pzv = zNear + (P.AHEAD - zNear) * i / N;
        var psv = pScale(pzv);
        var pxv = P.W/2 + psd * (pRoadHalf(pzv) + PLAT_W * psv * frac);
        if (i === 0) ctx.moveTo(pxv, pGroundY(pzv)); else ctx.lineTo(pxv, pGroundY(pzv));
      }
      ctx.stroke();
    }
  }

  // 路面本体：滨江步道的青石板，冷灰里透一点暖
  var rg = cachedGrad('road_' + z.id, function(){
    var gg = ctx.createLinearGradient(0, pGroundY(P.AHEAD), 0, P.H);
    gg.addColorStop(0, mix('#3A4058', shade(z.wall, -0.02), 0.42));
    gg.addColorStop(0.45, '#3C4256');
    gg.addColorStop(1, '#4E5266');
    return gg;
  });
  ctx.fillStyle = rg;
  edgePath(function(zz){ return pRoadHalf(zz); });
  ctx.fill();

  /* 灯笼光斑：路两侧台面上一圈圈暖光，顺着纵深一节一节铺开。
     不加这层，台面就是一条从近到远完全均匀的灰带——
     看不出灯立在哪、也看不出这条步道有多长。
     画在路面之后，光自然溢到路缘上，像灯笼真的照着脚下。 */
  var poolG = cachedGrad('platPool', function(){
    var pg2 = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    pg2.addColorStop(0, 'rgba(255,188,112,.30)');
    pg2.addColorStop(0.42, 'rgba(255,158,84,.15)');
    pg2.addColorStop(1, 'rgba(255,140,60,0)');
    return pg2;
  });
  var POOL_GAP = 220;
  var poFirst = Math.floor((S.worldX - 240) / POOL_GAP);
  var poLast = Math.ceil((S.worldX + P.AHEAD * 0.52) / POOL_GAP);
  for (var po=poFirst; po<=poLast; po++){
    var podz = po * POOL_GAP - S.worldX;
    var pos = pScale(podz);
    if (pos < 0.10) continue;
    var poy = pGroundY(podz);
    /* 光斑压在台面中间偏路缘：灯笼是挑臂往路中间伸的，
       光自然落在靠路那半边，贴到墙根就不对了。 */
    for (var posd=-1; posd<=1; posd+=2){
      var pox = P.W/2 + posd * (pRoadHalf(podz) + PLAT_W * 0.44 * pos);
      var porx = PLAT_W * 0.56 * pos;
      ctx.save();
      ctx.translate(pox, poy);
      ctx.scale(porx, porx * 0.30);
      ctx.fillStyle = poolG;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, 6.2832);
      ctx.fill();
      ctx.restore();
    }
  }

  /* 台面外沿的一道矮护墙：拦在江边，也把台面和江面切开。
     高度只有 26，压得低——太高会把中景的楼群和江吃光。 */
  for (var sd=-1; sd<=1; sd+=2){
    ctx.fillStyle = '#33364E';
    ctx.beginPath();
    for (i=N; i>=0; i--){
      var zw1 = zNear + (P.AHEAD - zNear) * i / N;
      var xw1 = P.W/2 + sd * platHalf(zw1);
      if (i === N) ctx.moveTo(xw1, pGroundY(zw1)); else ctx.lineTo(xw1, pGroundY(zw1));
    }
    for (i=0; i<=N; i++){
      var zw2 = zNear + (P.AHEAD - zNear) * i / N;
      var xw2 = P.W/2 + sd * platHalf(zw2);
      ctx.lineTo(xw2, pGroundY(zw2) - 26 * pScale(zw2));
    }
    ctx.closePath(); ctx.fill();
    // 墙头压一条暖亮边：灯笼照在石沿上
    ctx.strokeStyle = 'rgba(255,206,150,.30)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (i=0; i<=N; i++){
      var zw3 = zNear + (P.AHEAD - zNear) * i / N;
      var xw3 = P.W/2 + sd * platHalf(zw3);
      var yw3 = pGroundY(zw3) - 26 * pScale(zw3);
      if (i === 0) ctx.moveTo(xw3, yw3); else ctx.lineTo(xw3, yw3);
    }
    ctx.stroke();
  }

  /* 滨江栏杆：台面边沿一排石栏杆，一眼就是"江边的步道"。
     由近到远按纵深采样，柱子间距跟着透视收，不会挤成一片。 */
  var RAIL_GAP = 92;
  var rFirst = Math.floor((S.worldX - 120) / RAIL_GAP);
  var rLast = Math.ceil((S.worldX + P.AHEAD * 0.62) / RAIL_GAP);
  for (var ri=rFirst; ri<=rLast; ri++){
    var rz = ri * RAIL_GAP - S.worldX;
    if (rz < 30) continue;
    var rs = pScale(rz);
    if (rs < 0.06) continue;
    var ry = pGroundY(rz) - 26 * rs;
    for (var rside=-1; rside<=1; rside+=2){
      var rx = P.W/2 + rside * platHalf(rz);
      // 望柱
      ctx.fillStyle = 'rgba(84,92,120,.92)';
      ctx.fillRect(rx - 2.6 * rs, ry - 28 * rs, 5.2 * rs, 28 * rs);
      // 柱头
      ctx.fillStyle = 'rgba(196,208,236,.78)';
      ctx.fillRect(rx - 3.4 * rs, ry - 30 * rs, 6.8 * rs, 3.2 * rs);
    }
  }
  // 栏杆的把扶手：连起来才像栏杆，不是一排孤零零的桩
  for (var rside2=-1; rside2<=1; rside2+=2){
    ctx.strokeStyle = 'rgba(150,162,196,.66)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (i=0; i<=N; i++){
      var zr = zNear + (P.AHEAD * 0.62 - zNear) * i / N;
      var xr = P.W/2 + rside2 * platHalf(zr);
      var yr = pGroundY(zr) - 26 * pScale(zr) - 24 * pScale(zr);
      if (i === 0) ctx.moveTo(xr, yr); else ctx.lineTo(xr, yr);
    }
    ctx.stroke();
  }

  // 路缘：沿路面边缘走一遍多边形描边，近处自然变粗
  ctx.strokeStyle = 'rgba(16,13,10,.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (i=N; i>=0; i--){
    var zc = zNear + (P.AHEAD - zNear) * i / N;
    var xc = P.W/2 - pRoadHalf(zc), yc = pGroundY(zc);
    if (i === N) ctx.moveTo(xc, yc); else ctx.lineTo(xc, yc);
  }
  ctx.stroke();
  ctx.beginPath();
  for (i=N; i>=0; i--){
    var zc2 = zNear + (P.AHEAD - zNear) * i / N;
    var xc2 = P.W/2 + pRoadHalf(zc2), yc2 = pGroundY(zc2);
    if (i === N) ctx.moveTo(xc2, yc2); else ctx.lineTo(xc2, yc2);
  }
  ctx.stroke();

  /* 石板缝：等距的世界坐标横线，透视收缩自带速度感。
     换成浅色的缝而不是黑线——黑线像枕木，浅缝才像青石板拼的步道。 */
  var GAP = 150;
  var first = Math.floor(S.worldX / GAP) + 1;
  for (var k=0; k<18; k++){
    var wz = (first + k) * GAP;
    var dz = wz - S.worldX;
    if (dz < -30) continue;
    var s = pScale(dz);
    var y = pGroundY(dz);
    var hw = pRoadHalf(dz);
    ctx.strokeStyle = 'rgba(196,206,236,' + (0.13 * s + 0.03).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, 3.4 * s);
    ctx.beginPath();
    ctx.moveTo(P.W/2 - hw, y);
    ctx.lineTo(P.W/2 + hw, y);
    ctx.stroke();
    // 石板下沿一道暗线：缝里有阴影，石板才有厚度
    ctx.strokeStyle = 'rgba(10,12,22,' + (0.20 * s + 0.04).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(P.W/2 - hw, y + Math.max(0.6, 1.6 * s));
    ctx.lineTo(P.W/2 + hw, y + Math.max(0.6, 1.6 * s));
    ctx.stroke();
  }

  /* 石板竖缝：沿纵深方向的几条，错开排布，路面才是"一块块铺出来的" */
  for (var vl=1; vl<5; vl++){
    ctx.strokeStyle = 'rgba(196,206,236,.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (i=0; i<=N; i++){
      var zv = zNear + (P.AHEAD - zNear) * i / N;
      var sv = pScale(zv);
      var frac = (vl % 2 === 0) ? 0.5 : 0.28 + (vl * 0.11);
      var xv = P.W/2 + (frac * 2 - 1) * pRoadHalf(zv);
      if (i === 0) ctx.moveTo(xv, pGroundY(zv)); else ctx.lineTo(xv, pGroundY(zv));
    }
    ctx.stroke();
  }

  // 中线虚段；组队模式下它是"两条道的分界线"，得看得见
  ctx.fillStyle = (S.duo && S.duo.on) ? 'rgba(255,226,170,.30)' : 'rgba(255,236,200,.12)';
  var dashGap = 220;
  var f2 = Math.floor(S.worldX / dashGap) + 1;
  for (k=0; k<11; k++){
    var wz2 = (f2 + k) * dashGap;
    var dz2 = wz2 - S.worldX;
    if (dz2 < 6) continue;
    var s2 = pScale(dz2);
    var y2 = pGroundY(dz2);
    var hw2 = 5 * s2;
    if (hw2 < 0.6) continue;
    ctx.fillRect(P.W/2 - hw2/2, y2 - 26*s2, hw2, 52*s2);
  }

  // 路人脚下的暖光：路面中间被灯笼照亮一条，别让整条路是均匀的灰
  var lane = cachedGrad('roadWarm', function(){
    var gg = ctx.createLinearGradient(0, P.HORIZON, 0, P.H);
    gg.addColorStop(0, 'rgba(255,170,100,0)');
    gg.addColorStop(0.72, 'rgba(255,170,100,.05)');
    gg.addColorStop(1, 'rgba(255,180,110,.12)');
    return gg;
  });
  ctx.fillStyle = lane;
  edgePath(function(zz){ return pRoadHalf(zz) * 0.94; });
  ctx.fill();

  // 地平线上一条极窄的暖光缝：城市灯火的余光，让路面"接"到楼群脚下
  var haze = cachedGrad('haze', function(){
    var gg = ctx.createLinearGradient(0, P.HORIZON - 10, 0, P.HORIZON + 34);
    gg.addColorStop(0, 'rgba(255,170,100,.26)');
    gg.addColorStop(0.5, 'rgba(255,150,90,.10)');
    gg.addColorStop(1, 'rgba(255,170,100,0)');
    return gg;
  });
  ctx.fillStyle = haze;
  ctx.fillRect(0, P.HORIZON - 10, P.W, 44);
}

/* ---------------- 江面与吊脚楼店铺 ----------------
 * 跑酷的主角是路，但"这是重庆"靠的是路外那半屏。
 * 左边一条江 + 对岸灯带，右边一排吊脚楼商铺，两层都压在路面之后、
 * 障碍之前，越靠边越会被路面遮住——所以只在路缘外侧画，绝不越界。
 */

/* 江面：只在地平线以下露一条带。
 * 为什么不是铺满下半屏——参考图的构图是"路两侧全是吊脚楼街道，
 * 江只在中景远处桥下露一条"。江铺太近会把两岸建筑挤掉，
 * 画面就变成"一条路浮在江上"，那不是山城，那是水上栈道。
 * 所以江退到远端，剩下的近景交给台面、栏杆和两侧的吊脚楼。 */
var RIVER_H = 104;

function drawRiverSide(S){
  var top = P.HORIZON + 4;
  var bot = top + RIVER_H;

  ctx.save();
  // 水面本体：深青蓝，越靠下越暗（近处背光）
  var wg = cachedGrad('riverBank', function(){
    var gg = ctx.createLinearGradient(0, top, 0, bot);
    gg.addColorStop(0, 'rgba(46,70,112,.94)');
    gg.addColorStop(0.5, 'rgba(28,46,80,.96)');
    gg.addColorStop(1, 'rgba(18,28,50,.98)');
    return gg;
  });
  ctx.fillStyle = wg;
  ctx.fillRect(0, top, P.W, RIVER_H);

  /* 对岸的灯带：一长排高低不一的亮块，压在水面上沿。
     这是"江对岸有城"的唯一凭据，所以必须满屏铺。 */
  for (var i=0;i<64;i++){
    var bx = (i / 64) * P.W * 1.05;
    var bh = 2.2 + hash(i * 3.7) * 5;
    var by = top - bh + 2;
    var warm = hash(i * 1.9) > 0.32;
    ctx.fillStyle = warm ? 'rgba(255,196,120,.86)' : 'rgba(150,206,255,.66)';
    ctx.fillRect(bx, by, 2.6 + hash(i * 2.3) * 3, bh);
  }
  /* 对岸灯带在水里的倒影：这条江唯一的光源就在对岸，
     所以倒影必须是"从岸上往下拉"的竖亮带，不是随机点。 */
  for (i=0;i<52;i++){
    var lx = (i / 52) * P.W * 1.02;
    var lw = 1.6 + hash(i * 3.1) * 3.6;
    var lh = 12 + hash(i * 5.7) * (RIVER_H * 0.62);
    var lg2 = ctx.createLinearGradient(0, top + 2, 0, top + 2 + lh);
    var warm3 = hash(i * 1.3) > 0.34;
    var c0 = warm3 ? '255,200,132' : '156,212,255';
    lg2.addColorStop(0, 'rgba(' + c0 + ',.48)');
    lg2.addColorStop(0.5, 'rgba(' + c0 + ',.17)');
    lg2.addColorStop(1, 'rgba(' + c0 + ',0)');
    ctx.fillStyle = lg2;
    ctx.fillRect(lx, top + 2, lw, lh);
  }
  // 水面碎光：一条条短横光，越往下越散
  for (i=0;i<90;i++){
    var rx = hash(i * 5.1) * P.W * 1.02;
    var ry = top + 3 + hash(i * 7.3) * RIVER_H * 0.92;
    var rw = 1.4 + hash(i * 3.3) * 6.0;
    var ra = 0.16 + hash(i * 1.7) * 0.32;
    var warm2 = hash(i * 4.9) > 0.34;
    ctx.fillStyle = warm2 ? 'rgba(255,198,126,' + ra.toFixed(3) + ')'
                          : 'rgba(140,200,255,' + (ra * 0.66).toFixed(3) + ')';
    ctx.fillRect(rx, ry, rw, 1.1 + hash(i * 2.9) * 1.4);
  }
  // 水面几道缓波：极淡的横线，让江不是一块色板
  for (i=0;i<5;i++){
    var wy = top + 8 + i * (RIVER_H / 6);
    ctx.fillStyle = 'rgba(180,206,255,' + (0.045 - i * 0.006).toFixed(3) + ')';
    ctx.fillRect(0, wy, P.W, 1.1 + i * 0.22);
  }

  /* 江上的船：夜里的一条航标灯 + 船身剪影。
     水面全空的时候只有渐变，看着像贴图；有船才有尺度、才有"这是江"。 */
  var boats = [
    { k: 0.52, ox: 0.16 },
    { k: 0.32, ox: 0.62 }
  ];
  for (var bi=0; bi<boats.length; bi++){
    var bt = boats[bi];
    // 船在江面上缓慢横移，sin 让它来回稳当地飘
    var bw2 = 30 * bt.k * 2.4;
    var bx2 = P.W * bt.ox + Math.sin(S.t * 0.18 + bi * 2.1) * 40;
    var by2 = top + RIVER_H * (0.42 + bi * 0.30);
    // 船身
    ctx.fillStyle = 'rgba(16,22,38,.92)';
    ctx.beginPath();
    ctx.moveTo(bx2 - bw2, by2);
    ctx.quadraticCurveTo(bx2 - bw2 * 0.5, by2 + 7 * bt.k, bx2, by2 + 7 * bt.k);
    ctx.quadraticCurveTo(bx2 + bw2 * 0.5, by2 + 7 * bt.k, bx2 + bw2, by2);
    ctx.closePath(); ctx.fill();
    // 驾驶舱
    ctx.fillStyle = 'rgba(22,28,46,.94)';
    ctx.fillRect(bx2 - bw2 * 0.26, by2 - 9 * bt.k, bw2 * 0.52, 9 * bt.k);
    // 舱里的灯
    ctx.fillStyle = 'rgba(255,214,150,.78)';
    ctx.fillRect(bx2 - bw2 * 0.16, by2 - 7 * bt.k, bw2 * 0.32, 3.2 * bt.k);
    // 航标灯：一红一绿，夜里在江面上一闪一闪
    var blink2 = 0.3 + 0.7 * Math.abs(Math.sin(S.t * 1.1 + bi * 3.3));
    ctx.fillStyle = 'rgba(255,86,60,' + (0.8 * blink2).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(bx2 + bw2 * 0.3, by2 - 11 * bt.k, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(90,255,180,' + (0.7 * (1 - blink2)).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(bx2 - bw2 * 0.3, by2 - 11 * bt.k, 1.4, 0, Math.PI * 2); ctx.fill();
    // 船下的水面被压出一道暗影
    ctx.fillStyle = 'rgba(4,8,18,.34)';
    ctx.beginPath();
    ctx.ellipse(bx2, by2 + 8 * bt.k, bw2 * 1.1, 2.4 * bt.k, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* 吊脚楼街道：路两侧各一排，一栋接一栋。
 * 参考图的构图关键就在这儿——路是夹在两排吊脚楼中间的一条缝，
 * 楼一排到底，江只从中景楼与楼的间隙里透出来。
 * 全部沿纵深采样，楼跟着路一起收透视；内侧那面永远背光，所以只画剪影轮廓。
 */
function drawShopRow(S){
  var SEG = 108;
  var first = Math.floor((S.worldX - 80) / SEG);
  var last = Math.ceil((S.worldX + P.AHEAD * 0.60) / SEG);
  var list = [];
  for (var i=first; i<=last; i++){
    var dz = i * SEG - S.worldX;
    if (dz < 20) continue;
    list.push({ dz: dz, i: i });
  }
  list.sort(function(a, b){ return b.dz - a.dz; });   // 远的先画

  /* ---- 连排楼背：把商铺之间的竖缝填上 ----
   * 商铺是一栋一栋按 SEG 间距摆的，栋与栋之间天然留缝。
   * 缝后面原本什么都没有，透出来的是地面渐变 ——
   * 画面上就是两排楼中间一条条深蓝竖缝，看着楼都悬在空中。
   * 所以先在商铺的位置上铺一层"连成一片的楼背"，
   * 再让带窗带檐的商铺压上去：缝隙里看到的是隔壁楼的墙，不是夜空。
   *
   * 楼背按 SEG 分段画、每段屋顶水平。若改成按采样点连线，
   * 相邻点的高差会连成斜线，整条带就成了山脉剪影。 */
  var HSEG = 200;                        // 楼背高度（世界单位），略高于商铺
  var BACKW = 150;                       // 楼背进深（世界单位），够盖住商铺的宽
  for (var fsd=-1; fsd<=1; fsd+=2){
    var fillG = cachedGrad('shopFill' + fsd, function(){
      var gg = ctx.createLinearGradient(0, 200, 0, P.H);
      gg.addColorStop(0, '#5C3E2A');
      gg.addColorStop(0.45, '#452C1E');
      gg.addColorStop(1, '#2C1C14');
      return gg;
    });
    for (var fi=last; fi>=first; fi--){
      var fz0 = fi * SEG - S.worldX, fz1 = (fi + 1) * SEG - S.worldX;
      if (fz1 < 10) continue;
      /* 近端裁掉：z < -40 那一段的楼背已经退到镜头旁边，
         画出来只是屏幕左右下角各一片暗色，既不是楼也不像影，
         还会把台面压暗。这一段本来也没有商铺，一起不要。 */
      if (fz1 < 60) continue;
      /* 远端的 z 夹在 -240：再往后透视缩放已经趋近极限，
         强行算会得到一个巨大的 x 偏移，把楼背甩出画面外。 */
      if (fz0 < -240) fz0 = -240;
      var fs0 = pScale(fz0), fs1 = pScale(fz1);
      if (fs1 < 0.055) continue;
      var fy0 = pGroundY(fz0), fy1 = pGroundY(fz1);
      // 屋顶取远端的 y，两端共用 —— 屋顶是平的，段间才有台阶
      var ftop = fy0 - HSEG * fs0;
      var fx0 = P.W/2 + fsd * (pRoadHalf(fz0) + PLAT_W * 0.38 * fs0);
      var fx1 = P.W/2 + fsd * (pRoadHalf(fz1) + PLAT_W * 0.38 * fs1);
      var fw0 = BACKW * fs0, fw1 = BACKW * fs1;

      ctx.fillStyle = fillG;
      ctx.beginPath();
      ctx.moveTo(fx0, ftop);
      ctx.lineTo(fx0 + fsd * fw0, ftop);
      ctx.lineTo(fx1 + fsd * fw1, ftop);
      ctx.lineTo(fx1, ftop);
      /* 墙脚收到自己的地面 y，再往外拐 60px 让底边藏到地面以下。
         不能一路压到 fy+300：最近那一段会从屏幕底部往上糊成一大片，
         把近景的路面和台面全盖掉（截图里就是两侧两堵墙压到脚边）。
         也不能按 fy 直接收口：那样底边是斜线，下角会切出三角楔子。 */
      ctx.lineTo(fx1, fy1 + 26);
      ctx.lineTo(fx1 + fsd * fw1, fy1 + 26);
      ctx.lineTo(fx0 + fsd * fw0, fy0 + 26);
      ctx.lineTo(fx0, fy0 + 26);
      ctx.closePath();
      ctx.fill();

      // 楼背上的窗：只画靠路那一小段，深处被商铺挡住看不见
      if (fs1 > 0.12){
        for (var fc=0; fc<2; fc++){
          var frnd = hash(fi * 4.3 + fc * 9.1 + fsd * 6.6);
          if (frnd < 0.34) continue;
          ctx.fillStyle = frnd > 0.68 ? 'rgba(255,198,122,.50)' : 'rgba(198,168,150,.22)';
          var fwx = fx1 + fsd * (14 + fc * 26) * fs1;
          ctx.fillRect(fwx - (fsd < 0 ? 10 * fs1 : 0),
                       ftop + (fy1 - ftop) * (0.16 + hash(frnd * 13) * 0.30),
                       10 * fs1, 13 * fs1);
        }
      }
    }
  }

  for (var sd=-1; sd<=1; sd+=2){
  for (var k=0; k<list.length; k++){
    var dz2 = list[k].dz, idx = list[k].i;
    var s = pScale(dz2);
    if (s < 0.07) continue;
    var gy = pGroundY(dz2);
    // 左侧楼体右边缘贴台面内侧，右侧楼体左边缘贴台面内侧
    var bw = (96 + hash(idx * 2.7) * 34) * s;
    var dx = pRoadHalf(dz2) + PLAT_W * 0.40 * s;
    var rx = (sd > 0) ? (P.W / 2 + dx) : (P.W / 2 - dx - bw);
    var bh = (108 + hash(idx * 4.1) * 74) * s;          // 楼层总高
    var floors = bh / s > 130 ? 3 : 2;
    var fh = bh / floors;

    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.46 + s * 1.4);      // 太远的商铺淡掉，别糊成一片

    /* 台基：吊脚楼是架在坡上的，楼底必须有一截石头地基。
       这一截不能是纯黑方块——纯黑在夜景里就是一个洞，
       所以做成上亮下暗的石砌台，再压一道暖光顶边。 */
    var baseH = 18 * s;
    var baseG = ctx.createLinearGradient(0, gy - baseH, 0, gy + 2 * s);
    baseG.addColorStop(0, '#4A4C60');
    baseG.addColorStop(0.55, '#33354A');
    baseG.addColorStop(1, '#20222E');
    ctx.fillStyle = baseG;
    ctx.fillRect(rx - 4 * s, gy - baseH, bw + 8 * s, baseH + 2 * s);
    // 顶边一条暖光：灯笼照在石台上
    ctx.fillStyle = 'rgba(255,196,124,.32)';
    ctx.fillRect(rx - 4 * s, gy - baseH, bw + 8 * s, 2 * s);
    // 石缝：横一道、竖几道，石头才有块面
    ctx.fillStyle = 'rgba(14,16,26,.42)';
    ctx.fillRect(rx - 4 * s, gy - baseH * 0.5, bw + 8 * s, 1.4 * s);
    for (var bs=0; bs<Math.floor(bw / (16 * s)); bs++){
      ctx.fillRect(rx + bs * 16 * s, gy - baseH, 1.4 * s, baseH);
    }

    // 楼体木墙
    var wallG = ctx.createLinearGradient(rx, gy - bh - baseH, rx + bw, gy);
    wallG.addColorStop(0, '#63421F');
    wallG.addColorStop(0.55, '#4A2E18');
    wallG.addColorStop(1, '#33200F');
    ctx.fillStyle = wallG;
    ctx.fillRect(rx, gy - bh - baseH, bw, bh);

    /* 侧面暗部：楼是立体的，朝路那一面背光最深。
       没有这一层，一排楼就是一张张平贴的纸片。 */
    var sideW = bw * 0.14;
    var sideX = (sd > 0) ? rx : (rx + bw - sideW);
    var sideG = ctx.createLinearGradient(sideX, 0, sideX + sideW * (sd > 0 ? 1 : -1), 0);
    sideG.addColorStop(0, 'rgba(12,6,2,.55)');
    sideG.addColorStop(1, 'rgba(12,6,2,0)');
    ctx.fillStyle = sideG;
    ctx.fillRect(sideX, gy - bh - baseH, sideW, bh);
    // 顶面一道高光，楼顶就"亮"起来了
    ctx.fillStyle = 'rgba(255,180,110,.10)';
    ctx.fillRect(rx, gy - bh - baseH, bw, 2.2 * s);

    // 每层：一排暖窗 + 上挑的飞檐
    for (var f=0; f<floors; f++){
      var fy = gy - baseH - (f + 1) * fh;
      // 窗（左右两侧用不同的随机种子，两排楼才不会像镜像复制的）
      var cols = Math.max(1, Math.floor(bw / (20 * s)));
      for (var c2=0; c2<cols; c2++){
        if (hash(idx * 7 + f * 3 + c2 + sd * 17.3) < 0.24) continue;
        var wx2 = rx + (c2 + 0.5) * (bw / cols) - 6 * s;
        var wy2 = fy + fh * 0.26;
        ctx.fillStyle = 'rgba(255,206,124,.82)';
        ctx.fillRect(wx2, wy2, 12 * s, fh * 0.42);
        ctx.fillStyle = 'rgba(60,30,12,.5)';
        ctx.fillRect(wx2 + 5.4 * s, wy2, 1.4 * s, fh * 0.42);
      }
      // 飞檐：一道深色板 + 两端上挑
      ctx.fillStyle = '#241408';
      ctx.beginPath();
      ctx.moveTo(rx - 7 * s, fy + 4 * s);
      ctx.lineTo(rx + bw + 7 * s, fy + 4 * s);
      ctx.lineTo(rx + bw + 2 * s, fy - 4 * s);
      ctx.lineTo(rx + 2 * s, fy - 4 * s);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#241408';
      ctx.lineWidth = Math.max(1, 2.2 * s);
      ctx.beginPath();
      ctx.moveTo(rx - 7 * s, fy + 3 * s); ctx.lineTo(rx - 13 * s, fy - 4 * s);
      ctx.moveTo(rx + bw + 7 * s, fy + 3 * s); ctx.lineTo(rx + bw + 13 * s, fy - 4 * s);
      ctx.stroke();
      // 檐下灯珠
      ctx.fillStyle = 'rgba(255,196,110,.75)';
      for (var lb=0; lb<Math.floor(bw / (26 * s)); lb++){
        ctx.fillRect(rx + 8 * s + lb * 26 * s, fy + 5 * s, 2.4 * s, 2.4 * s);
      }
    }

    // 店面一层：木格门 + 挑出的灯箱招牌（这是最"重庆"的一层）
    if (s > 0.20){
      var doorY = gy - baseH;
      // 木格门
      ctx.fillStyle = '#1E1208';
      ctx.fillRect(rx + 8 * s, doorY - 34 * s, bw - 16 * s, 34 * s);
      ctx.fillStyle = 'rgba(255,196,116,.34)';
      for (var dm=0; dm<Math.floor((bw - 16 * s) / (14 * s)); dm++){
        ctx.fillRect(rx + 10 * s + dm * 14 * s, doorY - 32 * s, 10 * s, 16 * s);
      }
      // 门楣上的红底金字号
      ctx.fillStyle = '#B8311E';
      ctx.fillRect(rx + 4 * s, doorY - 42 * s, bw - 8 * s, 10 * s);
      ctx.fillStyle = 'rgba(240,205,138,.9)';
      ctx.fillRect(rx + 8 * s, doorY - 39 * s, (bw - 16 * s) * 0.62, 4 * s);
    }

    // 招牌灯箱：竖着挂在楼角，朝路的那一侧才看得见
    if (s > 0.32){
      // 右侧楼挂在左边（朝路），左侧楼挂在右边（朝路）
      var sx2 = (sd > 0) ? (rx + 6 * s) : (rx + bw - 24 * s);
      var sy2 = gy - bh - baseH + 6 * s;
      ctx.fillStyle = '#C8341F';
      ctx.fillRect(sx2, sy2, 18 * s, 52 * s);
      ctx.strokeStyle = 'rgba(240,200,120,.7)';
      ctx.lineWidth = Math.max(0.8, 1.2 * s);
      ctx.strokeRect(sx2 + 2 * s, sy2 + 2 * s, 14 * s, 48 * s);
      // 灯笼
      ctx.fillStyle = 'rgba(255,220,150,.92)';
      for (var sd2=0; sd2<3; sd2++){
        ctx.beginPath();
        ctx.arc(sx2 + 9 * s, sy2 + 12 * s + sd2 * 15 * s, 3.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 门前的火锅：一口锅 + 一簇蒸汽，最地道的招牌
    if (s > 0.34 && hash(idx * 5.3) > 0.42){
      var px2 = (sd > 0) ? (rx + bw * 0.24) : (rx + bw * 0.76);
      var py2 = gy - 4 * s;
      ctx.fillStyle = '#3A3A42';
      ctx.beginPath();
      ctx.ellipse(px2, py2, 15 * s, 5.4 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#C8341F';
      ctx.beginPath();
      ctx.ellipse(px2, py2 - 1.6 * s, 11 * s, 3.6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // 蒸汽
      ctx.strokeStyle = 'rgba(255,230,200,.16)';
      ctx.lineWidth = Math.max(1, 2 * s);
      for (var st3=0; st3<2; st3++){
        ctx.beginPath();
        var baseX = px2 - 4 * s + st3 * 9 * s;
        ctx.moveTo(baseX, py2 - 4 * s);
        for (var sg=1; sg<=3; sg++){
          ctx.lineTo(baseX + Math.sin(S.t * 1.6 + sg + idx) * 4 * s,
                     py2 - 4 * s - sg * 9 * s);
        }
        ctx.stroke();
      }
    }

    ctx.restore();
  }
  }
}

/* ---------------- 近景：路两侧的灯笼石柱（纵深一排，往前飞） ---------------- */

function drawNearLayer(S){
  var seg = 430;
  var first = Math.floor((S.worldX + 60) / seg);
  var last = Math.ceil((S.worldX + P.AHEAD * 0.75) / seg);
  var list = [];
  for (var i=first; i<=last; i++){
    var dz = i * seg - S.worldX;
    if (dz < 30) continue;
    list.push(dz);
  }
  list.sort(function(a, b){ return b - a; });   // 远的先画
  for (var k=0; k<list.length; k++){
    var d = list[k];
    /* 两侧都立一根：参考图里路两边各排一列灯笼，
       光从两侧压到路面上，中间那条道才是被照亮的。
       只交替立一侧的话，路总有一半是黑的。 */
    for (var sd3=-1; sd3<=1; sd3+=2){
    var s = pScale(d);
    var gy = pGroundY(d);
    var x = P.W/2 + sd3 * (pRoadHalf(d) + 34 * s);
    var top = gy - 150 * s;

    // 石柱：下粗上细，夜里是一根深色的剪影
    ctx.fillStyle = 'rgba(44,48,68,.95)';
    ctx.beginPath();
    ctx.moveTo(x - 5 * s, gy);
    ctx.lineTo(x - 3 * s, top);
    ctx.lineTo(x + 3 * s, top);
    ctx.lineTo(x + 5 * s, gy);
    ctx.closePath(); ctx.fill();
    // 柱身一道冷光边，看得出是圆柱不是纸片
    ctx.fillStyle = 'rgba(160,178,220,.20)';
    ctx.fillRect(x - 4.4 * s, top, 1.6 * s, gy - top);

    // 挑臂：往路中间伸出去，灯笼挂在路上方才照得到路
    var ax = x - sd3 * 26 * s;
    ctx.strokeStyle = 'rgba(44,48,68,.95)';
    ctx.lineWidth = Math.max(1, 3.4 * s);
    ctx.beginPath();
    ctx.moveTo(x, top + 6 * s);
    ctx.quadraticCurveTo(x - sd3 * 16 * s, top - 2 * s, ax, top + 8 * s);
    ctx.stroke();

    // 灯笼：朱红纱身 + 金色上下箍 + 里面那点火
    var ly = top + 20 * s;
    var lgrad = ctx.createRadialGradient(ax - 2 * s, ly - 2 * s, 0.6 * s, ax, ly, 11 * s);
    lgrad.addColorStop(0, '#FF9B5E');
    lgrad.addColorStop(0.5, '#D8361F');
    lgrad.addColorStop(1, '#8E1F12');
    ctx.fillStyle = lgrad;
    ctx.beginPath();
    ctx.ellipse(ax, ly, 8.8 * s, 10.6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // 上下金箍
    ctx.fillStyle = '#E8C378';
    ctx.fillRect(ax - 3 * s, ly - 11.6 * s, 6 * s, 2.4 * s);
    ctx.fillRect(ax - 3 * s, ly + 9.2 * s, 6 * s, 2.4 * s);
    // 灯芯的亮团
    ctx.fillStyle = 'rgba(255,226,150,.92)';
    ctx.beginPath();
    ctx.ellipse(ax, ly, 3.4 * s, 4.6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // 流苏
    ctx.strokeStyle = '#C8341F';
    ctx.lineWidth = Math.max(0.8, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(ax, ly + 11.6 * s);
    ctx.lineTo(ax, ly + 16 * s);
    ctx.stroke();

    /* 灯晕：一圈叠一层，越外越淡。只用一圈硬边圆会像贴了个盘子 */
    var halo = ctx.createRadialGradient(ax, ly, 2 * s, ax, ly, 34 * s);
    halo.addColorStop(0, 'rgba(255,176,96,.34)');
    halo.addColorStop(0.45, 'rgba(255,150,80,.13)');
    halo.addColorStop(1, 'rgba(255,140,70,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(ax, ly, 34 * s, 0, Math.PI * 2); ctx.fill();

    // 灯下的光斑投在路面上：这是"照明"，也是夜里唯一的暖色地板
    var pool = ctx.createRadialGradient(ax, gy, 2 * s, ax, gy, 72 * s);
    pool.addColorStop(0, 'rgba(255,186,110,.20)');
    pool.addColorStop(0.5, 'rgba(255,160,90,.08)');
    pool.addColorStop(1, 'rgba(255,150,80,0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(ax, gy, 72 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  }
}

/* ---------------- 穿楼门洞 ----------------
 * 一栋骑在马路上的建筑，路从它肚子里穿过。纯装饰无判定。
 * 五个地标段各有各的门脸：李子坝的门洞里还有一列轻轨横穿楼体。
 * 近端面永远不画——相机是从门洞里钻过去的，画了反而挡眼。 */

function drawGates(S){
  /* 一栋骑在马路上的楼：地面 → 洞口顶（净高 OPEN）→ 楼顶（TOP）。
   * 画的是"近端立面"：一块压在洞口上的楼板 + 两条墙腿，洞下面才是路。
   * 洞里再铺一层暗、尽头透出一块亮的外街，人才看得出这条路穿得过去。 */
  for (var i=0;i<S.gates.length;i++){
    var g = S.gates[i];
    var dzC = g.wx - S.worldX;
    var zF = dzC + D.GATE.W / 2;
    var zNr = dzC - D.GATE.W / 2;            // 近端真实深度
    var zN = Math.max(zNr, -CAM_MINZ);
    if (zF < -CAM_MINZ || zN > P.AHEAD) continue;

    var sF = pScale(zF), sN = pScale(zN);
    var z = D.zoneAt(S.dist);
    var cx = P.W / 2;
    var gyF = pGroundY(zF), gyN = pGroundY(zN);
    var OPEN = 215, TOP = 470, LEG = 54;

    var mtF = gyF - OPEN * sF, mtN = gyN - OPEN * sN;   // 洞口顶
    var stN = gyN - TOP * sN;                           // 楼顶
    var halfN = (P.ROAD_HALF + LEG) * sN, mwN = P.ROAD_HALF * sN;
    var mwF = P.ROAD_HALF * sF;

    /* ---- 洞里 ---- */
    // 洞里那段路面压暗：近处还看得见，往里就沉下去了
    ctx.fillStyle = 'rgba(12,10,8,.55)';
    ctx.beginPath();
    ctx.moveTo(cx - mwN, gyN); ctx.lineTo(cx + mwN, gyN);
    ctx.lineTo(cx + mwF, gyF); ctx.lineTo(cx - mwF, gyF);
    ctx.closePath(); ctx.fill();

    /* 远处洞口：洞外那条街。
       不能铺一块纯色——纯色从洞里看出去就像一堵封死的白墙。
       做成"远处街景"：暖雾打底 + 一排远景楼影 + 街面灯光 + 地面暖光。 */
    var holeG = ctx.createLinearGradient(0, mtF, 0, gyF);
    holeG.addColorStop(0, mix(z.sky[1], '#FFB070', 0.30));
    holeG.addColorStop(0.45, mix(z.sky[1], '#FF9A55', 0.44));
    holeG.addColorStop(1, mix(z.sky[0], '#E8843C', 0.34));
    ctx.fillStyle = holeG;
    ctx.fillRect(cx - mwF, mtF, mwF * 2, gyF - mtF);

    /* 洞外远景的楼影：一排高低不一的暖色块，把"远处还有一座城"说出来。
       必须是暖色——洞里的暗靠"洞外亮"来反衬，用冷色就变成另一块暗区。 */
    var skyN = 9;
    for (var sk=0; sk<skyN; sk++){
      var skw = (mwF * 2) / skyN;
      var skh = (18 + hash(sk * 3.3 + g.wx * 0.01) * 46) * sF;
      var skG = ctx.createLinearGradient(0, gyF - skh, 0, gyF);
      skG.addColorStop(0, 'rgba(122,74,52,.62)');
      skG.addColorStop(1, 'rgba(88,52,38,.72)');
      ctx.fillStyle = skG;
      ctx.fillRect(cx - mwF + sk * skw + skw * 0.12, gyF - skh, skw * 0.76, skh);
      // 楼里的窗：稀疏的暖点，远处才有"住户"
      ctx.fillStyle = 'rgba(255,214,150,.62)';
      for (var skl=0; skl<3; skl++){
        if (hash(sk * 5.1 + skl * 2.7) < 0.4) continue;
        ctx.fillRect(cx - mwF + sk * skw + skw * 0.30,
                     gyF - skh * (0.26 + skl * 0.22), 2.6 * sF, 2.2 * sF);
      }
    }
    // 洞外尽头一片暖光雾：把远景楼影和街面糊在一起，才有纵深空气感
    var farHaze = ctx.createLinearGradient(0, mtF, 0, gyF);
    farHaze.addColorStop(0, 'rgba(255,160,90,.10)');
    farHaze.addColorStop(0.7, 'rgba(255,150,84,.26)');
    farHaze.addColorStop(1, 'rgba(255,170,100,.16)');
    ctx.fillStyle = farHaze;
    ctx.fillRect(cx - mwF, mtF, mwF * 2, gyF - mtF);
    // 洞外街面：一条亮带 + 几粒灯火，洞口尽头才"通"得出去
    ctx.fillStyle = 'rgba(255,224,168,.80)';
    ctx.fillRect(cx - mwF, gyF - 7 * sF, mwF * 2, 6 * sF);
    ctx.fillStyle = 'rgba(255,244,212,.86)';
    for (var hl=0; hl<12; hl++){
      ctx.fillRect(cx - mwF + hash(hl * 2.1) * mwF * 2, gyF - 4 * sF, 2.6 * sF, 2.2 * sF);
    }

    // 李子坝：洞口深处一列轻轨横穿楼体，一节一节从楼里钻出来
    if (z.base === 'liziba'){
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - mwF, mtF, mwF * 2, gyF - mtF);
      ctx.clip();
      var railY = mtF + (gyF - mtF) * 0.42;
      ctx.fillStyle = '#3C4652';
      ctx.fillRect(cx - mwF, railY + 24 * sF, mwF * 2, 9 * sF);
      var period = 1500;
      var tp = (((S.worldX * 0.7 + g.wx) % period) + period) % period - period / 2;
      for (var car=0; car<3; car++){
        var carX = cx + (tp + car * 300) * sF;
        var cw = 285 * sF, chh = 24 * sF;
        if (carX + cw / 2 < cx - mwF || carX - cw / 2 > cx + mwF) continue;
        ctx.fillStyle = '#2E8B6A';
        ctx.fillRect(carX - cw / 2, railY - chh, cw, chh);
        ctx.fillStyle = 'rgba(255,232,170,.65)';
        for (var wn=0; wn<5; wn++){
          ctx.fillRect(carX - cw / 2 + (wn + 0.5) * cw / 5 - 10 * sF, railY - chh + 5 * sF, 18 * sF, 9 * sF);
        }
        ctx.fillStyle = '#1E5A44';
        ctx.fillRect(carX - cw / 2, railY - 4 * sF, cw, 4 * sF);
      }
      ctx.restore();
    }

    // 洞顶与两侧内壁：近大远小，最暗的一层把纵深撑起来
    ctx.fillStyle = '#0B0908';
    ctx.beginPath();
    ctx.moveTo(cx - mwN, mtN); ctx.lineTo(cx - mwF, mtF);
    ctx.lineTo(cx + mwF, mtF); ctx.lineTo(cx + mwN, mtN);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#080706';
    ctx.beginPath();
    ctx.moveTo(cx - mwN, mtN); ctx.lineTo(cx - mwF, mtF);
    ctx.lineTo(cx - mwF, gyF); ctx.lineTo(cx - mwN, gyN);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + mwN, mtN); ctx.lineTo(cx + mwF, mtF);
    ctx.lineTo(cx + mwF, gyF); ctx.lineTo(cx + mwN, gyN);
    ctx.closePath(); ctx.fill();

    /* ---- 近端立面 ---- */
    if (zNr > -40){
      var slabTop = stN, slabBot = mtN, slabH = slabBot - slabTop;
      var slabL = cx - halfN, slabW = halfN * 2;

      /* 楼板不是一块涂色的砖：它是一叠吊脚楼压在洞口上。
         画成一整片纯色会像一堵挡在路上的墙（上一版就是这样）。
         所以按楼层横切：深木底 → 每层一排密窗 → 层间一道飞檐。 */
      var slabG = ctx.createLinearGradient(slabL, slabTop, slabL + slabW, slabBot);
      slabG.addColorStop(0, '#4A2E18');
      slabG.addColorStop(0.5, '#3A2413');
      slabG.addColorStop(1, '#2C1A0D');
      ctx.fillStyle = slabG;
      ctx.fillRect(slabL, slabTop, slabW, slabH);

      // 竖向木柱：把整片墙切成一段段开间
      var bayW = 52 * sN;
      var bays = Math.max(2, Math.round(slabW / bayW));
      ctx.fillStyle = 'rgba(26,14,7,.55)';
      for (var bq=0; bq<=bays; bq++){
        ctx.fillRect(slabL + bq * (slabW / bays) - 1.4 * sN, slabTop, 2.8 * sN, slabH);
      }

      // 楼层：每层一排亮窗，层间一道飞檐
      var fRows = Math.max(2, Math.round(slabH / (58 * sN)));
      var rowH = slabH / fRows;
      for (var fr=0; fr<fRows; fr++){
        var fy0 = slabTop + fr * rowH;
        /* 窗：每一层的窗格数、宽窄、亮灭都不一样。
           等距等宽排一墙亮窗会像现代办公楼，山城的老楼不是那样。 */
        var rowBays = Math.max(2, Math.round(bays + (hash(fr * 6.1 + g.wx * 0.01) - 0.5) * 3));
        for (var bc=0; bc<rowBays; bc++){
          var rnd = hash(g.wx * 0.01 + fr * 4.7 + bc * 2.3);
          if (rnd < 0.30) continue;                     // 这一格是暗的（没亮灯 / 是柱子）
          var bx0 = slabL + (bc + 0.5) * (slabW / rowBays);
          var bw0 = Math.min(22 * sN, slabW / rowBays * (0.34 + rnd * 0.26));
          var bh0 = rowH * (0.30 + hash(bc * 3.9 + fr) * 0.16);
          var lit2 = rnd > 0.55;
          ctx.fillStyle = lit2 ? 'rgba(255,206,130,.84)' : 'rgba(180,150,110,.34)';
          ctx.fillRect(bx0 - bw0 / 2, fy0 + rowH * 0.26, bw0, bh0);
          // 窗棂：一道横档，窗户才有"格"
          ctx.fillStyle = 'rgba(44,22,10,.56)';
          ctx.fillRect(bx0 - bw0 / 2, fy0 + rowH * 0.26 + bh0 * 0.46, bw0, 1.2 * sN);
          // 窗台一道暗影
          ctx.fillStyle = 'rgba(20,10,4,.34)';
          ctx.fillRect(bx0 - bw0 / 2, fy0 + rowH * 0.26 + bh0, bw0, 1.6 * sN);
        }
        // 层间飞檐：一条深檐 + 两端挑出上翘
        if (fr < fRows - 1){
          var evY = fy0 + rowH;
          ctx.fillStyle = '#1E1108';
          ctx.beginPath();
          ctx.moveTo(slabL - 6 * sN, evY + 4 * sN);
          ctx.lineTo(slabL + slabW + 6 * sN, evY + 4 * sN);
          ctx.lineTo(slabL + slabW + 1 * sN, evY - 3 * sN);
          ctx.lineTo(slabL - 1 * sN, evY - 3 * sN);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#1E1108';
          ctx.lineWidth = Math.max(1, 2.4 * sN);
          ctx.beginPath();
          ctx.moveTo(slabL - 6 * sN, evY + 3 * sN); ctx.lineTo(slabL - 13 * sN, evY - 4 * sN);
          ctx.moveTo(slabL + slabW + 6 * sN, evY + 3 * sN);
          ctx.lineTo(slabL + slabW + 13 * sN, evY - 4 * sN);
          ctx.stroke();
          // 檐下灯珠
          ctx.fillStyle = 'rgba(255,196,110,.72)';
          for (var lq=0; lq<bays; lq++){
            ctx.fillRect(slabL + (lq + 0.5) * (slabW / bays) - 1.2 * sN, evY + 5 * sN, 2.4 * sN, 2.4 * sN);
          }
        }
      }

      // 楼顶一道屋脊 + 两端翘角，压住整片墙的上沿
      ctx.fillStyle = '#1A0E06';
      ctx.beginPath();
      ctx.moveTo(slabL - 12 * sN, slabTop + 2 * sN);
      ctx.lineTo(slabL + slabW + 12 * sN, slabTop + 2 * sN);
      ctx.lineTo(slabL + slabW + 4 * sN, slabTop - 9 * sN);
      ctx.lineTo(slabL - 4 * sN, slabTop - 9 * sN);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1A0E06';
      ctx.lineWidth = Math.max(1, 3 * sN);
      ctx.beginPath();
      ctx.moveTo(slabL - 12 * sN, slabTop + 1 * sN); ctx.lineTo(slabL - 24 * sN, slabTop - 12 * sN);
      ctx.moveTo(slabL + slabW + 12 * sN, slabTop + 1 * sN);
      ctx.lineTo(slabL + slabW + 24 * sN, slabTop - 12 * sN);
      ctx.stroke();
      // 屋脊上的暖光：灯笼照在瓦上
      ctx.fillStyle = 'rgba(255,180,100,.22)';
      ctx.fillRect(slabL - 4 * sN, slabTop - 9 * sN, slabW + 8 * sN, 2 * sN);

      /* 两条墙腿：从楼底落到地面，洞口就夹在中间。
         不能是纯黑竖条——纯黑在画面里就是两条"缝"。
         做成木构架：木柱 + 格窗 + 门槛石。 */
      var legW2 = halfN - mwN;
      for (var lsd2=-1; lsd2<=1; lsd2+=2){
        var lx0b = (lsd2 < 0) ? (cx - halfN) : (cx + mwN);
        var legG2 = ctx.createLinearGradient(lx0b, 0, lx0b + legW2, 0);
        legG2.addColorStop(0, lsd2 < 0 ? '#3E2814' : '#2C1A0C');
        legG2.addColorStop(1, lsd2 < 0 ? '#2C1A0C' : '#3E2814');
        ctx.fillStyle = legG2;
        ctx.fillRect(lx0b, mtN, legW2, gyN - mtN);

        // 竖向木柱：分三开间
        var lcols = 3;
        for (var lc2=0; lc2<=lcols; lc2++){
          ctx.fillStyle = 'rgba(20,10,4,.62)';
          ctx.fillRect(lx0b + lc2 * (legW2 / lcols) - 1.6 * sN, mtN, 3.2 * sN, gyN - mtN);
        }
        // 两个层次的格窗
        for (var lr2=0; lr2<2; lr2++){
          var lry = mtN + (gyN - mtN) * (0.18 + lr2 * 0.30);
          var lrh = (gyN - mtN) * 0.20;
          for (var lc3=0; lc3<lcols; lc3++){
            var lcx = lx0b + (lc3 + 0.5) * (legW2 / lcols);
            var lrnd = hash(g.wx * 0.01 + lr2 * 5.3 + lc3 * 3.1 + lsd2);
            if (lrnd < 0.34) continue;
            ctx.fillStyle = 'rgba(255,200,120,' + (0.40 + lrnd * 0.34).toFixed(2) + ')';
            ctx.fillRect(lcx - (legW2 / lcols) * 0.26, lry, (legW2 / lcols) * 0.52, lrh);
            ctx.fillStyle = 'rgba(40,20,8,.52)';
            ctx.fillRect(lcx - (legW2 / lcols) * 0.26, lry + lrh * 0.48, (legW2 / lcols) * 0.52, 1.2 * sN);
          }
        }
        // 门槛石：一道亮边把墙腿和地面接起来
        ctx.fillStyle = 'rgba(190,200,224,.20)';
        ctx.fillRect(lx0b, gyN - 4 * sN, legW2, 4 * sN);
      }

      /* 洞口边沿一条暗线，把洞从墙里切出来
      ctx.strokeStyle = 'rgba(8,6,5,.8)';
      ctx.lineWidth = Math.max(1.5, 3 * sN);
      ctx.beginPath();
      ctx.moveTo(cx - mwN, mtN); ctx.lineTo(cx - mwN, gyN);
      ctx.moveTo(cx + mwN, mtN); ctx.lineTo(cx + mwN, gyN);
      ctx.stroke();

      /* 招牌：洞口正上方一块横匾，写地标名。
         不要铺满整屏——参考图里这块只是楼身上的一枚招牌，
         铺满就成了拦在路上的广告牌，把整条路的纵深都截断了。 */
      var signW = Math.min(halfN * 0.72, 260 * sN), signH = 38 * sN;
      var signY = stN + (mtN - stN) * 0.16;
      // 匾底：木纹深棕 + 金色双线框
      var signG = ctx.createLinearGradient(0, signY, 0, signY + signH);
      signG.addColorStop(0, '#4A2214');
      signG.addColorStop(1, '#2A120A');
      ctx.fillStyle = signG;
      ctx.fillRect(cx - signW / 2, signY, signW, signH);
      ctx.strokeStyle = 'rgba(240,200,120,.62)';
      ctx.lineWidth = Math.max(1, 1.6 * sN);
      ctx.strokeRect(cx - signW / 2, signY, signW, signH);
      ctx.strokeStyle = 'rgba(240,200,120,.26)';
      ctx.strokeRect(cx - signW / 2 + 3 * sN, signY + 3 * sN, signW - 6 * sN, signH - 6 * sN);
      if (signH > 15){
        ctx.fillStyle = '#F0D98A';
        ctx.font = '700 ' + Math.max(10, 20 * sN).toFixed(1) + 'px ' + FONT;
        ctx.textAlign = 'center';
        ctx.fillText(z.name, cx, signY + signH * 0.70);
        ctx.textAlign = 'left';
      }
    }
  }
}

/* ---------------- 滑索 ----------------
 * 两根杆 + 一条带垂度的缆 + 起点的抓取光环。
 * 挂索后把手画在玩家头顶（drawZipHandle，在人物之后画，压在人手上）。 */

var ZIP_POLE_H = 275;   // 缆高：挂索的人（脚 150 + 身长 + 抓把的手）刚好吊在缆下
var ZIP_LAT = -112;     // 索道架在偏左的车道上：整条线一个横向偏移，人与缆才对得齐

/* 挂索时人的屏幕 x：整条索一个横向偏移，从起点抓上到终点松手都不换线 */
function playerScreenX(S){
  if (S.duo && S.duo.on) return P.W / 2 + laneOff(PL, 0);
  return P.W / 2 + (S.zip ? ZIP_LAT : 0);
}

function drawZips(S){
  for (var i=0;i<S.zips.length;i++){
    var z = S.zips[i];
    var dzS = z.wx - S.worldX;
    var dzE = z.wx + D.ZIP.LEN - S.worldX;
    if (dzE < -CAM_MINZ || dzS > P.AHEAD) continue;

    /* 缆按纵深采样成折线：远端深、近端浅，透视自然收进去；
       不能拿两个屏幕点连直线，那样远处会飘出路外。 */
    var N = 12, pts = [];
    for (var k=0; k<=N; k++){
      var t = k / N;
      var dz = dzS + (dzE - dzS) * t;
      if (dz < -CAM_MINZ) continue;
      var sk = pScale(dz);
      var sag = Math.sin(t * Math.PI) * 16 * sk;      // 中段垂一点
      pts.push({
        x: P.W / 2 + ZIP_LAT * sk,
        y: pGroundY(dz) - ZIP_POLE_H * sk + sag
      });
    }
    if (pts.length > 1){
      ctx.strokeStyle = 'rgba(38,28,18,.8)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (var m=1; m<pts.length; m++) ctx.lineTo(pts[m].x, pts[m].y);
      ctx.stroke();
    }

    // 两根立杆：底座 + 杆身 + 顶上一个小横担，远看就知道是索道桩
    var pole = function(dz){
      if (dz < -CAM_MINZ) return;
      var sk = pScale(dz);
      var gy = pGroundY(dz);
      var x = P.W / 2 + ZIP_LAT * sk;
      var top = gy - ZIP_POLE_H * sk;
      ctx.strokeStyle = 'rgba(24,18,12,.92)';
      ctx.lineWidth = Math.max(1.6, 9 * sk);
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x, top); ctx.stroke();
      ctx.lineWidth = Math.max(1.2, 5 * sk);
      ctx.beginPath(); ctx.moveTo(x - 13 * sk, top + 5 * sk); ctx.lineTo(x + 13 * sk, top + 5 * sk); ctx.stroke();
      // 底座
      ctx.fillStyle = 'rgba(20,16,12,.9)';
      ctx.fillRect(x - 9 * sk, gy - 5 * sk, 18 * sk, 5 * sk);
      // 杆顶一盏小红灯
      ctx.fillStyle = '#D8402A';
      ctx.beginPath(); ctx.arc(x, top - 4 * sk, 3.2 * sk, 0, Math.PI * 2); ctx.fill();
    };
    pole(dzS);
    pole(dzE);

    // 没抓之前：从缆上垂下来一条提带，握把停在站立伸手够得着的高度
    if (!z.taken && dzS > 30){
      var s0 = pScale(dzS);
      var gy0 = pGroundY(dzS);
      var hx = P.W / 2 + ZIP_LAT * s0;
      var topY = gy0 - ZIP_POLE_H * s0;
      var hy = gy0 - 128 * s0;
      ctx.strokeStyle = '#5E4A2E';
      ctx.lineWidth = Math.max(1.5, 3 * s0);
      ctx.beginPath(); ctx.moveTo(hx, topY + 4 * s0); ctx.lineTo(hx, hy - 10 * s0); ctx.stroke();
      ctx.fillStyle = '#C9A062';
      ctx.fillRect(hx - 8 * s0, hy - 10 * s0, 16 * s0, 10 * s0);
      var pul = 0.5 + Math.sin(S.t * 4 + z.wx * 0.01) * 0.5;
      ctx.strokeStyle = 'rgba(240,200,96,' + (0.3 + pul * 0.35).toFixed(2) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(hx, gy0, (34 + pul * 6) * s0, (11 + pul * 2) * s0, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (dzS < 900){
        var lbF = Math.max(9, 12 * s0);
        ctx.font = '700 ' + lbF.toFixed(1) + 'px ' + FONT;
        var lbW = ctx.measureText('滑索').width + 14 * s0;
        ctx.fillStyle = 'rgba(18,14,11,.78)';
        rr(hx - lbW / 2, hy - 34 * s0, lbW, 16 * s0, 8 * s0); ctx.fill();
        ctx.strokeStyle = 'rgba(240,200,96,.55)';
        ctx.lineWidth = 1;
        rr(hx - lbW / 2, hy - 34 * s0, lbW, 16 * s0, 8 * s0); ctx.stroke();
        ctx.fillStyle = 'rgba(240,217,138,.95)';
        ctx.textAlign = 'center';
        ctx.fillText('滑索', hx, hy - 22.5 * s0);
        ctx.textAlign = 'left';
      }
    }
  }
}

/* 挂索中：滑轮 + 提绳 + 握把，画在人物之后，手正好抓在把上 */
function drawZipHandle(S){
  if (!S.zip) return;
  var hx = playerScreenX(S);
  var cableY = P.GY - ZIP_POLE_H;         // 缆的高度
  var barY = cableY + 9;                  // 握把就吊在缆下一个手掌的位置

  // 滑轮组：两个轮子骑在缆上，中间一块小铁板
  ctx.fillStyle = '#3A2E1C';
  ctx.beginPath(); ctx.arc(hx - 6, cableY - 2, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx + 6, cableY - 2, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4A3A22';
  ctx.fillRect(hx - 9, cableY + 1, 18, 7);
  // 短提绳 + 横握把：手抓的就是这一根
  ctx.strokeStyle = '#5E4A2E';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(hx, cableY + 6); ctx.lineTo(hx, barY - 3); ctx.stroke();
  // 横握把：加宽一点，手抓在两头才像真的
  ctx.fillStyle = '#C9A062';
  ctx.fillRect(hx - 18, barY - 5, 36, 8);
  ctx.fillStyle = 'rgba(255,236,190,.4)';
  ctx.fillRect(hx - 18, barY - 5, 36, 2.5);

  // 缆绳继续往前：从滑轮沿纵深采样到索头，速度感全在这一段
  var dzE = S.zip.wx + S.zip.len - S.worldX;
  if (dzE > 0){
    ctx.strokeStyle = 'rgba(38,28,18,.8)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(hx, cableY);
    for (var k=1; k<=10; k++){
      var t = k / 10;
      var dz = dzE * t;
      var sk = pScale(dz);
      var sag = Math.sin(t * Math.PI) * 14 * sk;
      ctx.lineTo(P.W / 2 + ZIP_LAT * sk, pGroundY(dz) - ZIP_POLE_H * sk + sag);
    }
    ctx.stroke();
  }
}

/* ---------------- 陷阱 ----------------
 * 陷阱全部贴地画：它们是路面上的东西，不是立在路上的箱体。
 * 每条陷阱用一块"远端 → 近端"的四边形铺在路面上，透视自己会收进去，
 * 与障碍的立体箱体形成两种完全不同的观感——一眼就能分出哪个是坎、哪个是坑。
 */

function groundQuad(zF, zN, frac, lane, col){
  var sF = pScale(zF);
  var zNc = Math.max(zN, -CAM_MINZ);
  var sN = pScale(zNc);
  var cxF = P.W / 2 + laneOff(lane, zF);
  var cxN = P.W / 2 + laneOff(lane, zNc);
  var gF = pGroundY(zF), gN = pGroundY(zNc);
  var hwF = P.ROAD_HALF * frac * sF, hwN = P.ROAD_HALF * frac * sN;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(cxF - hwF, gF); ctx.lineTo(cxF + hwF, gF);
  ctx.lineTo(cxN + hwN, gN); ctx.lineTo(cxN - hwN, gN);
  ctx.closePath(); ctx.fill();
}

function drawTraps(S){
  var list = [];
  for (var i=0;i<S.traps.length;i++){
    var tr = S.traps[i];
    if (tr.broke) continue;
    var dz = tr.wx - S.worldX;
    if (dz < -160 || dz > P.AHEAD) continue;
    list.push({ tr: tr, dz: dz });
  }
  list.sort(function(a, b){ return b.dz - a.dz; });   // 远的先画
  for (var k=0;k<list.length;k++) drawTrapBox(list[k].tr, list[k].dz, S);
}

function drawTrapBox(tr, dz, S){
  var d = tr.def;
  var lane = tr.lane || 0;
  var zF = dz + d.w / 2;
  var zN = Math.max(dz - d.w / 2, -CAM_MINZ);
  var sN = pScale(zN), sF = pScale(zF);
  var gyN = pGroundY(zN), gyF = pGroundY(zF);
  var cx = P.W / 2 + laneOff(lane, dz);
  var i, t, zz, sk;

  if (d.id === 'oil'){
    /* 油污：早先用"一块矩形 + 外圈一条亮边"画，结果四周露出一圈等宽的
       浅紫边，一眼就像贴上去的贴纸。改成 5 层由外到内逐层加深的四边形：
       最外圈只有 26% 不透明、只比芯宽一点点，叠到芯上就成了羽化边，
       方角在视觉上被吃掉。芯仍然是黑的，油光与油泡照旧浮在上面。
       油光位置用世界坐标算死，不随帧跳，看着才像地上的东西。 */
    for (i=0;i<5;i++){
      var f = i / 4;                                   // 0 = 最外圈，1 = 芯
      var pad = (1 - f) * 14;
      /* 芯不要压成纯黑：夜景里纯黑就是一个"洞"，会盖住石板和路。
         最深处停在 0.62，还透得出底下的路面。 */
      groundQuad(zF + pad, zN - pad, 0.40 + 0.08 * f, lane,
                 'rgba(26,22,40,' + (0.16 + 0.46 * f).toFixed(2) + ')');
    }
    for (i=0;i<4;i++){
      t = (i + 0.5) / 4;
      zz = zF + (zN - zF) * t;
      sk = pScale(zz);
      var ox = cx + (hash(tr.wx * 0.013 + i * 2.3) - 0.5) * 2 * P.ROAD_HALF * 0.30 * sk;
      ctx.fillStyle = (i % 2) ? 'rgba(126,96,196,.22)' : 'rgba(96,150,196,.18)';
      ctx.beginPath();
      ctx.ellipse(ox, pGroundY(zz) - 1, 30 * sk, 7 * sk, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 两个正在冒的油泡：让这摊东西看着是"活的"
    var pb = 0.5 + Math.sin(S.t * 3.4 + tr.wx) * 0.5;
    ctx.fillStyle = 'rgba(200,186,236,' + (0.25 + pb * 0.25).toFixed(2) + ')';
    ctx.beginPath();
    ctx.ellipse(cx - 18 * sN, pGroundY(dz) - 3, (5 + pb * 3) * sN, (2.5 + pb * 1.5) * sN, 0, 0, Math.PI * 2);
    ctx.fill();

  } else if (d.id === 'nail'){
    /* 钉板：三块旧模板拼起来，钉子朝上，钉头画成一排小亮点。
       板子之间留缝，近处能看见木纹的深浅。 */
    groundQuad(zF, zN, 0.44, lane, '#6E5233');
    for (i=0;i<3;i++){
      t = (i + 0.5) / 3;
      zz = zF + (zN - zF) * t;
      sk = pScale(zz);
      ctx.fillStyle = 'rgba(40,28,16,.55)';
      ctx.fillRect(cx - P.ROAD_HALF * 0.44 * sk, pGroundY(zz) - 1.5 * sk,
                   P.ROAD_HALF * 0.88 * sk, Math.max(1, 2.6 * sk));
    }
    for (var r=0; r<2; r++){
      t = (r + 0.5) / 2;
      zz = zF + (zN - zF) * t;
      sk = pScale(zz);
      for (i=-2; i<=2; i++){
        var nx = cx + i * P.ROAD_HALF * 0.16 * sk;
        ctx.fillStyle = '#CFCABC';
        ctx.fillRect(nx - 1.6 * sk, pGroundY(zz) - 5 * sk, 3.2 * sk, 4.5 * sk);
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        ctx.fillRect(nx - 1.6 * sk, pGroundY(zz) - 5 * sk, 3.2 * sk, 1.4 * sk);
      }
    }

  } else if (d.id === 'hole'){
    /* 塌陷坑：碎混凝土外圈 → 黑洞 → 洞底透出来的红汤。
       "下面就是锅"这件事必须看得见，不然它只是一个黑块。 */
    groundQuad(zF + 22, zN - 22, 0.56, lane, '#4A4038');
    groundQuad(zF + 6, zN - 6, 0.50, lane, '#2A2420');
    groundQuad(zF - 10, zN + 10, 0.40, lane, '#070605');
    // 洞底的红：越靠里越亮，像锅在下面烧
    ctx.fillStyle = 'rgba(200,52,31,.30)';
    ctx.beginPath();
    ctx.ellipse(cx, pGroundY(dz) + 2, P.ROAD_HALF * 0.26 * sN, 9 * sN, 0, 0, Math.PI * 2);
    ctx.fill();
    // 断板：三块斜插在洞边
    for (i=0;i<3;i++){
      var ang = -0.7 + i * 0.7;
      var bx2 = cx + Math.cos(ang) * P.ROAD_HALF * 0.30 * sN;
      var by2 = pGroundY(dz) + Math.sin(ang) * 7 * sN;
      ctx.strokeStyle = '#5E4A2E';
      ctx.lineWidth = Math.max(1.4, 5 * sN);
      ctx.beginPath();
      ctx.moveTo(bx2, by2);
      ctx.lineTo(bx2 + Math.cos(ang + 0.5) * 26 * sN, by2 - 13 * sN);
      ctx.stroke();
    }

  } else {
    /* 落锤：两根导轨 + 一根压在头顶的重梁，地上画一圈警戒线。
       判定是恒定高度（必须滑铲），锤子不上下动——动了会骗人。 */
    var POST = 236;
    var tops = gyF - POST * sF, topn = gyN - POST * sN;
    var ptF = P.ROAD_HALF * 0.50 * sF, ptN = P.ROAD_HALF * 0.50 * sN;
    // 导轨
    ctx.fillStyle = '#3A322A';
    ctx.fillRect(P.W/2 - ptN - 7 * sN, topn, 14 * sN, gyN - topn);
    ctx.fillRect(P.W/2 + ptN - 7 * sN, topn, 14 * sN, gyN - topn);
    // 顶上的横担
    ctx.fillStyle = '#4A4036';
    ctx.fillRect(P.W/2 - ptN - 10 * sN, topn, (ptN + 10 * sN) * 2, 12 * sN);
    // 重梁：压在人头顶上，必须铲过去
    var hy = gyN - (d.base + 30) * sN;
    ctx.fillStyle = '#7A6A50';
    ctx.fillRect(P.W/2 - ptN - 4 * sN, hy, (ptN + 4 * sN) * 2, 26 * sN);
    ctx.fillStyle = '#9A8A6C';
    ctx.fillRect(P.W/2 - ptN - 4 * sN, hy, (ptN + 4 * sN) * 2, 6 * sN);
    // 梁底的一排齿：看着就疼
    ctx.fillStyle = '#2A2420';
    for (i=-3; i<=3; i++){
      var tx = P.W/2 + i * ptN * 0.28;
      ctx.beginPath();
      ctx.moveTo(tx - 4 * sN, hy + 26 * sN);
      ctx.lineTo(tx + 4 * sN, hy + 26 * sN);
      ctx.lineTo(tx, hy + 37 * sN);
      ctx.closePath(); ctx.fill();
    }
    // 地上的警戒圈
    var pul2 = 0.5 + Math.sin(S.t * 5.5 + tr.wx * 0.01) * 0.5;
    ctx.strokeStyle = 'rgba(232,68,42,' + (0.28 + pul2 * 0.34).toFixed(2) + ')';
    ctx.lineWidth = Math.max(1.2, 3 * sN);
    ctx.beginPath();
    ctx.ellipse(cx, pGroundY(dz), P.ROAD_HALF * 0.46 * sN, 13 * sN, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/* ---------------- 传送门 ----------------
 * 一道立在路上的门框，门里是"另一条街"的光。
 * 门后那层光按目标街的配色走：玩家还没穿过去，就已经看见下一段是什么颜色了。
 */

function drawPortals(S){
  for (var i=0;i<S.portals.length;i++){
    var pt = S.portals[i];
    if (pt.used) continue;
    var dz = pt.wx - S.worldX;
    var zF = dz + D.PORTAL.W / 2;
    var zN = dz - D.PORTAL.W / 2;
    if (zF < CAM_MINZ || zN > P.AHEAD) continue;

    var zNc = Math.max(zN, CAM_MINZ);
    var sF = pScale(zF), sN = pScale(zNc);
    var gyF = pGroundY(zF), gyN = pGroundY(zNc);
    var HW = 0.56, POST = 300, LINTEL = 40;
    var hwF = P.ROAD_HALF * HW * sF, hwN = P.ROAD_HALF * HW * sN;
    var cx = P.W / 2;
    var lit = (pt.plan && pt.plan.kind === 'street') ? '184,166,255' : '138,216,255';

    // 目标街与跳过多远，跟逻辑层用的是同一份计划，门楣上写的字不会骗人
    var plan = pt.plan || D.portalPlan(pt.wx * P.M_PER_PX, pt.kind, pt.roll);
    var tgt = plan.route;                       // 门内那层光就是这个街的天色
    var isStreet = plan.kind === 'street';

    var inTop = gyF - POST * sF;
    var openH = gyF - inTop;
    var midX = cx;
    var midY = inTop + openH * 0.52;

    /* ---- 门里：三段横带拉开纵深 ----
       最里面最亮（那是"外面"），靠外一层压暗（门框的厚度），
       再往下一段暖色地面。三块矩形就够，不需要画整条街。 */
    ctx.fillStyle = mix(tgt.sky[1], '#2A3A48', 0.45);
    ctx.fillRect(cx - hwF, inTop, hwF * 2, openH);
    ctx.fillStyle = mix(tgt.sky[1], '#8AD8F0', isStreet ? 0.30 : 0.50);
    ctx.fillRect(cx - hwF * 0.86, inTop + openH * 0.10, hwF * 1.72, openH * 0.72);
    ctx.fillStyle = mix(tgt.wall, '#241E18', 0.55);
    ctx.fillRect(cx - hwF * 0.80, inTop + openH * 0.72, hwF * 1.60, openH * 0.28);

    // 门里那条路：一块往内收的亮梯形
    ctx.fillStyle = 'rgba(248,240,214,.30)';
    ctx.beginPath();
    ctx.moveTo(cx - hwF * 0.30, gyF); ctx.lineTo(cx + hwF * 0.30, gyF);
    ctx.lineTo(cx + hwN * 0.44, gyN - openH * 0.02); ctx.lineTo(cx - hwN * 0.44, gyN - openH * 0.02);
    ctx.closePath(); ctx.fill();

    /* 洞口内侧压一圈暗：不压的话门里那层亮光会溢到门框上，
       整道门看着像墙上贴了一块发光的板子。 */
    ctx.strokeStyle = 'rgba(6,10,14,.45)';
    ctx.lineWidth = Math.max(4, 16 * sN);
    ctx.beginPath();
    ctx.moveTo(cx - hwN, gyN); ctx.lineTo(cx - hwN, inTop);
    ctx.lineTo(cx + hwN, inTop); ctx.lineTo(cx + hwN, gyN);
    ctx.stroke();

    // 旋涡：三段更亮的弧，从门里往中心收，看着像有人在往里转
    for (var r=0; r<3; r++){
      var ph = S.t * 2.0 - r * 1.9 + pt.t;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.52 - r * 0.14).toFixed(2) + ')';
      ctx.lineWidth = Math.max(1.3, 3.0 * sN);
      ctx.beginPath();
      ctx.ellipse(midX, midY, Math.max(7, hwN * 0.60 * (1 - r * 0.24)),
                  Math.max(6, openH * 0.32 * (1 - r * 0.22)), 0, ph, ph + 1.5);
      ctx.stroke();
    }
    // 门正中一小团白光：远处看不清结构，先看见这里有光
    var glow = 0.45 + Math.sin(S.t * 3.6 + pt.t) * 0.18;
    ctx.fillStyle = 'rgba(240,252,255,' + glow.toFixed(2) + ')';
    ctx.beginPath();
    ctx.ellipse(midX, midY, Math.max(3, hwN * 0.16), Math.max(3, openH * 0.10), 0, 0, Math.PI * 2);
    ctx.fill();

    /* ---- 门框：两根立柱 + 一道门楣 ----
       立柱的厚度不能靠透视差来做：门只有 110px 深，近远端宽度差不到 1px，
       画出来柱子就没了。所以给柱子一个明确的屏幕宽度 postW，
       让它实打实地立在洞口两侧——远处也看得见这是个"门"。 */
    var postWN = Math.max(4, 24 * sN), postWF = Math.max(4, 24 * sF);
    var lintN = Math.max(6, 42 * sN), lintF = Math.max(6, 42 * sF);
    var topN = gyN - POST * sN, topF = gyF - POST * sF;

    // 门框外的一圈光晕：先画，垫在框后面，远处也能看见"那里有个发光的东西"
    var halo = 0.10 + (0.5 + Math.sin(S.t * 2.6 + pt.t) * 0.5) * 0.12;
    ctx.strokeStyle = 'rgba(' + lit + ',' + halo.toFixed(2) + ')';
    ctx.lineWidth = Math.max(8, 26 * sN);
    ctx.beginPath();
    ctx.moveTo(cx - hwN - postWN * 0.5, gyN); ctx.lineTo(cx - hwN - postWN * 0.5, topN - lintN);
    ctx.lineTo(cx + hwN + postWN * 0.5, topN - lintN); ctx.lineTo(cx + hwN + postWN * 0.5, gyN);
    ctx.stroke();

    // 左柱（外沿 → 内沿）
    ctx.fillStyle = '#2E3440';
    ctx.beginPath();
    ctx.moveTo(cx - hwN - postWN, gyN); ctx.lineTo(cx - hwN - postWN, topN);
    ctx.lineTo(cx - hwF - postWF, topF); ctx.lineTo(cx - hwF, topF);
    ctx.lineTo(cx - hwN, gyN);
    ctx.closePath(); ctx.fill();
    // 右柱
    ctx.beginPath();
    ctx.moveTo(cx + hwN + postWN, gyN); ctx.lineTo(cx + hwN + postWN, topN);
    ctx.lineTo(cx + hwF + postWF, topF); ctx.lineTo(cx + hwF, topF);
    ctx.lineTo(cx + hwN, gyN);
    ctx.closePath(); ctx.fill();
    // 柱子外侧一道亮边：暗色的框上勾一条，体积才出来
    ctx.strokeStyle = 'rgba(150,168,190,.55)';
    ctx.lineWidth = Math.max(1.2, 2 * sN);
    ctx.beginPath();
    ctx.moveTo(cx - hwN - postWN, gyN); ctx.lineTo(cx - hwN - postWN, topN);
    ctx.lineTo(cx - hwF - postWF, topF);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + hwN + postWN, gyN); ctx.lineTo(cx + hwN + postWN, topN);
    ctx.lineTo(cx + hwF + postWF, topF);
    ctx.stroke();

    // 门楣：压在两根柱子顶上
    ctx.fillStyle = '#39404C';
    ctx.beginPath();
    ctx.moveTo(cx - hwF - postWF, topF - lintF);
    ctx.lineTo(cx + hwF + postWF, topF - lintF);
    ctx.lineTo(cx + hwN + postWN, topN - lintN);
    ctx.lineTo(cx - hwN - postWN, topN - lintN);
    ctx.closePath(); ctx.fill();
    // 门楣顶面一道亮边
    ctx.fillStyle = 'rgba(170,188,210,.30)';
    ctx.beginPath();
    ctx.moveTo(cx - hwF - postWF, topF - lintF);
    ctx.lineTo(cx + hwF + postWF, topF - lintF);
    ctx.lineTo(cx + hwF + postWF, topF - lintF + Math.max(1.5, 5 * sF));
    ctx.lineTo(cx - hwF - postWF, topF - lintF + Math.max(1.5, 5 * sF));
    ctx.closePath(); ctx.fill();

    // 洞口一圈冷光：暗的先铺一层当底，亮的再压上去，远处才有存在感
    ctx.strokeStyle = 'rgba(10,14,20,.7)';
    ctx.lineWidth = Math.max(3, 7 * sN);
    ctx.beginPath();
    ctx.moveTo(cx - hwN, gyN); ctx.lineTo(cx - hwN, topN);
    ctx.lineTo(cx + hwN, topN); ctx.lineTo(cx + hwN, gyN);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(' + lit + ',.9)';
    ctx.lineWidth = Math.max(1.6, 2.4 * sN);
    ctx.beginPath();
    ctx.moveTo(cx - hwN, gyN); ctx.lineTo(cx - hwN, topN);
    ctx.lineTo(cx + hwN, topN); ctx.lineTo(cx + hwN, gyN);
    ctx.stroke();

    // 柱顶两盏灯：远处一眼就知道"那儿有门"
    ctx.fillStyle = 'rgba(' + lit + ',.95)';
    ctx.beginPath(); ctx.arc(cx - hwN - postWN * 0.5, topN - lintN * 0.5, Math.max(1.8, 3.6 * sN), 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + hwN + postWN * 0.5, topN - lintN * 0.5, Math.max(1.8, 3.6 * sN), 0, Math.PI * 2); ctx.fill();

    // 门楣上的牌子：近了才写字，远处只画一块色块
    var lbH = LINTEL * sN;
    var lbW = Math.min((hwN + postWN) * 1.9, 300 * sN);
    var lbY = topN - lintN - lbH - 4 * sN;
    if (lbH > 5){
      ctx.fillStyle = isStreet ? 'rgba(58,44,96,.92)' : 'rgba(16,44,58,.92)';
      ctx.fillRect(cx - lbW / 2, lbY, lbW, lbH);
      ctx.strokeStyle = 'rgba(' + lit + ',.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - lbW / 2, lbY, lbW, lbH);
      if (sN > 0.34){
        // 牌子写的是"去哪、跳多远"——玩家不用猜，也不用记
        var label = isStreet
          ? ('换街 · ' + plan.name)
          : ('近道 ' + Math.round(plan.m) + ' 米 · ' + tgt.name);
        ctx.fillStyle = isStreet ? '#D8CCFF' : '#C8F0FF';
        ctx.font = '700 ' + Math.max(9, 19 * sN).toFixed(1) + 'px ' + FONT;
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, lbY + lbH * 0.72);
        ctx.textAlign = 'left';
      }
    }

    // 门前地面的一圈光晕：告诉玩家"跑到这里就会被送走"
    var pul = 0.5 + Math.sin(S.t * 4.2 + pt.wx * 0.01) * 0.5;
    ctx.strokeStyle = 'rgba(' + lit + ',' + (0.25 + pul * 0.35).toFixed(2) + ')';
    ctx.lineWidth = Math.max(1.5, 3 * sN);
    ctx.beginPath();
    ctx.ellipse(cx, pGroundY(dz), P.ROAD_HALF * 0.56 * sN, Math.max(4, 17 * sN), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/* ---------------- 街名牌坊 ----------------
 * 每 600 米一道，卡在街与街的交界上。它不是装饰：
 * 牌坊上写的是下一条街的名字，玩家穿过去的那一刻，画面配色也跟着变。
 * 数据零成本——街界是算出来的位置，不需要生成、不需要回收。
 */

var ROUTE_MARK_H = 252;

function drawRouteMarks(S){
  var LEN_PX = D.ROUTE.LEN / P.M_PER_PX;
  var first = Math.floor((S.worldX - 300) / LEN_PX) + 1;
  for (var i=first; i<=first+1; i++){
    var dz = i * LEN_PX - S.worldX;
    if (dz < -300 || dz > P.AHEAD) continue;
    var zc = Math.max(dz, CAM_MINZ);
    var s = pScale(zc);
    if (s < 0.1) continue;
    var gy = pGroundY(zc);
    var rt = D.routeOf(i);
    var cx = P.W / 2;
    var hw = (P.ROAD_HALF + 30) * s;
    var top = gy - ROUTE_MARK_H * s;

    // 两柱
    ctx.fillStyle = '#3A2A20';
    ctx.fillRect(cx - hw - 11 * s, top, 22 * s, gy - top);
    ctx.fillRect(cx + hw - 11 * s, top, 22 * s, gy - top);
    // 柱脚石
    ctx.fillStyle = '#4E463C';
    ctx.fillRect(cx - hw - 16 * s, gy - 16 * s, 32 * s, 16 * s);
    ctx.fillRect(cx + hw - 16 * s, gy - 16 * s, 32 * s, 16 * s);
    // 横匾：红底 + 上下金边，远了也能看出是一块匾而不是一条红带
    var signH = 46 * s;
    ctx.fillStyle = '#8A3226';
    ctx.fillRect(cx - hw - 18 * s, top - signH, (hw + 18 * s) * 2, signH);
    ctx.fillStyle = 'rgba(240,217,138,.75)';
    ctx.fillRect(cx - hw - 18 * s, top - signH, (hw + 18 * s) * 2, Math.max(1.2, 3 * s));
    ctx.fillRect(cx - hw - 18 * s, top - Math.max(1.2, 3 * s), (hw + 18 * s) * 2, Math.max(1.2, 3 * s));
    // 匾下的额枋：一道深色横木，牌坊的轮廓才立得住
    ctx.fillStyle = '#4A3226';
    ctx.fillRect(cx - hw - 20 * s, top, (hw + 20 * s) * 2, Math.max(1.5, 8 * s));

    // 街名：近了才写，远处只是一块红匾
    if (s > 0.26){
      var fs = Math.max(11, 26 * s);
      ctx.fillStyle = '#F6E7C8';
      ctx.font = '700 ' + fs.toFixed(1) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText(rt.name, cx, top - signH * 0.5 + fs * 0.36);
      ctx.textAlign = 'left';
    }

    // 两盏灯笼吊在匾下
    var pul = 0.5 + Math.sin(S.t * 2.4 + i) * 0.5;
    for (var sd=-1; sd<=1; sd+=2){
      var lx = cx + sd * hw * 0.72;
      ctx.strokeStyle = 'rgba(30,22,16,.7)';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.beginPath(); ctx.moveTo(lx, top); ctx.lineTo(lx, top + 20 * s); ctx.stroke();
      ctx.fillStyle = '#D8402A';
      ctx.beginPath();
      ctx.ellipse(lx, top + 28 * s, 9 * s, 11 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,206,110,' + (0.55 + pul * 0.3).toFixed(2) + ')';
      ctx.beginPath();
      ctx.ellipse(lx, top + 28 * s, 4.5 * s, 6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/* ---------------- 障碍：伪 3D 箱体 ----------------
 * 每个障碍画成一个有纵深的箱体：远端面 + 顶面 + 近端面。
 * 跳跃型是贴地的箱子；滑铲型是横跨整条路的梁 + 两根立柱。
 * 风格随 id 变（石阶/三脚架/火锅桌/小推车/货担/晾衣杆/轻轨梁），
 * 但几何只有箱体和梁两种，判定与绘制彻底解耦。 */

var OB_STYLE = {
  step:     { a:'#6E6254', b:'#4E463C', c:'#8A7C68', kind:'steps' },
  tripod:   { a:'#6A6055', b:'#463F36', c:'#8E8274', kind:'legs' },
  tricycle: { a:'#4E6E5E', b:'#35483E', c:'#7EC8A8', kind:'trike' },
  pot:      { a:'#8A3226', b:'#5E241C', c:'#C8341F', kind:'pot' },
  cart:     { a:'#7C5A34', b:'#55402A', c:'#D8402A', kind:'cart' },
  barrel:   { a:'#B8501E', b:'#7E3412', c:'#E8A03C', kind:'barrel' },
  wall:     { a:'#7E7468', b:'#5A5248', c:'#9E9488', kind:'wall' },
  stall:    { a:'#8A5E32', b:'#5E3E20', c:'#C8341F', kind:'stall' },
  bangbang: { a:'#6E5233', b:'#4C3A26', c:'#C9A062', kind:'load' },
  truck:    { a:'#3E5E7E', b:'#2A4056', c:'#7EA8C8', kind:'truck' },
  pole:     { a:'#7A6A50', b:'#584C3A', c:'#9A8A6C', kind:'beam' },
  banner:   { a:'#A83A28', b:'#6E2418', c:'#F0D98A', kind:'banner' },
  train:    { a:'#3E6E5C', b:'#2A4C40', c:'#7EC8A8', kind:'train' },
  longstairs: { a:'#7E7468', b:'#524A40', c:'#9E9488', kind:'stairs' },
  rockpile:   { a:'#8A7460', b:'#5A4A3C', c:'#B8A488', kind:'rocks' }
};

function drawObstacles(S){
  var list = [];
  for (var i=0;i<S.obstacles.length;i++){
    var ob = S.obstacles[i];
    if (ob.broke) continue;
    var dz = ob.wx - S.worldX;
    if (dz < -90 || dz > P.AHEAD) continue;
    list.push({ ob: ob, dz: dz });
  }
  list.sort(function(a, b){ return b.dz - a.dz; });   // 远的先画
  for (var k=0; k<list.length; k++){
    var e = list[k];
    if (e.ob.broke) continue;
    drawObBox(e.ob, e.dz, S);
  }
}

/* 画一个纵深箱体：zF 远端、zN 近端、贴地段 y0..y1（离地高度）
 *   面配色：main 亮面（近端）、dark 暗面（远端）、top 顶面
 *   远端和近端的横向中心要各自按自己的深度投影，箱体才不会歪。 */
function box3d(zF, zN, y0, y1, main, dark, top, wFrac, lane){
  var sF = pScale(zF), sN = pScale(Math.max(zN, -CAM_MINZ));
  var cxF = P.W / 2 + laneOff(lane, zF);
  var cxN = P.W / 2 + laneOff(lane, Math.max(zN, -CAM_MINZ));
  var gF = pGroundY(zF), gN = pGroundY(Math.max(zN, -CAM_MINZ));
  var hwF = P.ROAD_HALF * wFrac * sF, hwN = P.ROAD_HALF * wFrac * sN;
  var topF = gF - y1 * sF, botF = gF - y0 * sF;
  var topN = gN - y1 * sN, botN = gN - y0 * sN;

  // 顶面（连接远端顶边与近端顶边）
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.moveTo(cxF - hwF, topF); ctx.lineTo(cxF + hwF, topF);
  ctx.lineTo(cxN + hwN, topN); ctx.lineTo(cxN - hwN, topN);
  ctx.closePath(); ctx.fill();
  // 两侧面：远端到近端的斜面，箱体才有体积
  ctx.fillStyle = shade(dark, -0.12);
  ctx.beginPath();
  ctx.moveTo(cxF - hwF, topF); ctx.lineTo(cxN - hwN, topN);
  ctx.lineTo(cxN - hwN, botN); ctx.lineTo(cxF - hwF, botF);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cxF + hwF, topF); ctx.lineTo(cxN + hwN, topN);
  ctx.lineTo(cxN + hwN, botN); ctx.lineTo(cxF + hwF, botF);
  ctx.closePath(); ctx.fill();
  // 远端面（暗）
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.rect(cxF - hwF, topF, hwF * 2, botF - topF);
  ctx.fill();
  // 近端面（亮）——只有近端真的在玩家前面时才画
  if (zN > 30){
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.rect(cxN - hwN, topN, hwN * 2, botN - topN);
    ctx.fill();
  }
}
var CAM_MINZ = -60;

function drawObBox(ob, dz, S){
  var def = ob.def;
  var st = OB_STYLE[def.id] || OB_STYLE.step;
  var lane = ob.lane || 0;
  var cx = P.W / 2 + laneOff(lane, dz);
  var zF = dz + def.w / 2;
  var zN = Math.max(dz - def.w / 2, 40);   // 近端夹住：贴着镜头时不能无限放大
  /* 分道之后，单道障碍只占一条道：整体收窄一圈，
   * 另外在两条道中间留一点缝，玩家一眼能看出"这个不是冲我来的"。 */
  var nw = lane ? 0.86 : 1;

  // 接地阴影：没有它箱体看着是浮在路面上的
  var shs = pScale(dz), shw = P.ROAD_HALF * (def.need === 'jump' ? 0.5 : 1.05) * shs * nw;
  ctx.fillStyle = 'rgba(0,0,0,.30)';
  ctx.beginPath();
  ctx.ellipse(cx, pGroundY(dz), shw, Math.max(2, 18 * shs), 0, 0, Math.PI * 2);
  ctx.fill();
  if (def.need === 'jump'){
    if (st.kind === 'pot'){
      // 火锅桌：箱体 + 一圈锅沿 + 中间红汤
      box3d(zF, zN, 0, def.h, st.a, st.b, st.c, 0.42 * nw, lane);
      var s = pScale(dz), gy = pGroundY(dz);
      var hw = P.ROAD_HALF * 0.42 * nw * s;
      ctx.fillStyle = '#C8341F';
      ctx.beginPath();
      ctx.ellipse(cx, gy - def.h * s, hw * 0.78, hw * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8A2418';
      ctx.beginPath();
      ctx.ellipse(cx, gy - def.h * s + 2.5 * s, hw * 0.55, hw * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.kind === 'trike'){
      // 三轮车：矮车斗 + 三个轮子——最低矮的一档，但要提早跳
      box3d(zF, zN, def.h * 0.42, def.h, st.a, st.b, st.c, 0.40 * nw, lane);
      var sK = pScale(Math.max(zN, 0));
      var gyK = pGroundY(Math.max(zN, 0));
      var hwK = P.ROAD_HALF * 0.40 * nw * sK;
      var cxK = P.W / 2 + laneOff(lane, Math.max(zN, 0));
      ctx.fillStyle = '#26221E';
      for (var wh=0; wh<3; wh++){
        var wxK = (wh === 0) ? cxK - hwK : (wh === 1 ? cxK : cxK + hwK);
        ctx.beginPath(); ctx.ellipse(wxK, gyK - 9 * sK, 10 * sK, 9 * sK, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5E584E';
        ctx.beginPath(); ctx.ellipse(wxK, gyK - 9 * sK, 4 * sK, 3.6 * sK, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#26221E';
      }
      // 斗里堆的橘子（红灯笼椒色，一眼认出是江边卖水果的）
      var sO = pScale(dz);
      ctx.fillStyle = '#E8A03C';
      var gyO = pGroundY(dz) - def.h * sO;
      for (var oc=0; oc<3; oc++){
        ctx.beginPath();
        ctx.arc(cx - 10 * sO + oc * 10 * sO, gyO - 4 * sO, 5 * sO, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (st.kind === 'barrel'){
      // 油辣子桶：桶身两道箍 + 顶沿一盆红油
      box3d(zF, zN, 0, def.h, st.a, st.b, st.c, 0.36 * nw, lane);
      var sB = pScale(dz), gyB = pGroundY(dz);
      var hwB = P.ROAD_HALF * 0.36 * nw * sB;
      ctx.strokeStyle = 'rgba(50,26,10,.6)';
      ctx.lineWidth = Math.max(1.5, 4 * sB);
      for (var hp=0; hp<2; hp++){
        var hyB = gyB - def.h * (0.32 + hp * 0.4) * sB;
        ctx.beginPath();
        ctx.ellipse(cx, hyB, hwB, hwB * 0.26, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#C8341F';
      ctx.beginPath();
      ctx.ellipse(cx, gyB - def.h * sB, hwB * 0.92, hwB * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.kind === 'stall'){
      // 小面摊：木板台面 + 顶上一条红白条纹雨篷 + 两只板凳，一眼就是"跳过去"
      box3d(zF, zN, 0, def.h, st.a, st.b, st.c, 0.46 * nw, lane);
      var sS = pScale(dz), gyS = pGroundY(dz);
      var hwS = P.ROAD_HALF * 0.46 * nw * sS;
      // 台面上的一排碗（小面）
      ctx.fillStyle = '#F4EFE4';
      for (var bw=0; bw<3; bw++){
        ctx.beginPath();
        ctx.ellipse(cx - hwS * 0.5 + bw * hwS * 0.5, gyS - (def.h + 3) * sS, 9 * sS, 3.6 * sS, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 雨篷：红白条纹，向前斜挑出去
      var awY = gyS - (def.h + 44) * sS;
      for (var st2=0; st2<6; st2++){
        ctx.fillStyle = (st2 % 2 === 0) ? '#D8402A' : '#F1E8D6';
        ctx.fillRect(cx - hwS + st2 * (hwS * 2 / 6), awY, hwS * 2 / 6 + 0.6, 13 * sS);
      }
      ctx.strokeStyle = 'rgba(30,24,18,.55)';
      ctx.lineWidth = Math.max(1, 2 * sS);
      ctx.beginPath();
      ctx.moveTo(cx - hwS, awY); ctx.lineTo(cx - hwS, gyS - def.h * 0.7 * sS);
      ctx.moveTo(cx + hwS, awY); ctx.lineTo(cx + hwS, gyS - def.h * 0.7 * sS);
      ctx.stroke();
    } else if (st.kind === 'truck'){
      // 货车：后面的货箱又高又宽，前面的车头又矮又窄，中间留一道缝
      var wCab = 0.32 * nw;
      box3d(zF, dz - def.w * 0.10, 0, def.h, st.a, st.b, st.c, 0.46 * nw, lane);
      // 货箱上的喷绘广告带（街边火锅店那种红底黄字）
      var sTr = pScale(dz + def.w * 0.2);
      var gyTr = pGroundY(dz + def.w * 0.2);
      ctx.fillStyle = '#D8402A';
      ctx.fillRect(cx - P.ROAD_HALF * 0.46 * nw * sTr, gyTr - def.h * 0.74 * sTr,
                   P.ROAD_HALF * 0.92 * nw * sTr, 9 * sTr);
      ctx.fillStyle = 'rgba(240,217,138,.85)';
      ctx.fillRect(cx - P.ROAD_HALF * 0.30 * nw * sTr, gyTr - def.h * 0.72 * sTr,
                   P.ROAD_HALF * 0.16 * nw * sTr, 4 * sTr);
      // 车头
      box3d(dz - def.w * 0.06, zN, 0, def.h * 0.56, '#4E6E8E', '#2C3C4C', '#9EC0D8', wCab, lane);
      var sG = pScale(Math.max(zN, 0));
      var gyG = pGroundY(Math.max(zN, 0));
      var hwG = P.ROAD_HALF * wCab * sG;
      var cxG = P.W / 2 + laneOff(lane, Math.max(zN, 0));
      // 挡风玻璃
      ctx.fillStyle = 'rgba(178,214,232,.72)';
      ctx.fillRect(cxG - hwG * 0.78, gyG - def.h * 0.56 * sG, hwG * 1.56, 11 * sG);
      // 两个前轮
      ctx.fillStyle = '#1E1A16';
      ctx.beginPath(); ctx.ellipse(cxG - hwG * 0.86, gyG - 5 * sG, 8 * sG, 9 * sG, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cxG + hwG * 0.86, gyG - 5 * sG, 8 * sG, 9 * sG, 0, 0, Math.PI * 2); ctx.fill();
    } else if (st.kind === 'steps'){
      // 石阶：两级台阶，一眼读出"要跳"
      box3d(zF, zN, 0, def.h * 0.55, st.a, st.b, st.c, 0.46 * nw, lane);
      box3d(zF - def.w * 0.28, zN + def.w * 0.1, 0, def.h, st.a, st.b, st.c, 0.40 * nw, lane);
    } else if (st.kind === 'stairs'){
      /* 十八梯式石梯坎：纵深只有 56px，真按五级箱体画会糊成一堵墙
       * （实测就是墙）。改成：箱体打底，近端面直接画阶梯剪影——
       * 左低右高一路升，每级的踏面、踢面都看得见，
       * "这是梯坎、要连跳才翻得动"一眼就读出来。 */
      box3d(zF, zN, 0, def.h, st.a, st.b, shade(st.a, 0.10), 0.40 * nw, lane);
      var s5 = pScale(Math.max(zN, 40)), gy5 = pGroundY(Math.max(zN, 40));
      var hw5 = P.ROAD_HALF * 0.40 * nw * s5;
      var cx5 = P.W / 2 + laneOff(lane, Math.max(zN, 40));
      var STEPS = 5;
      // 阶梯剪影：从左下逐级升到右上
      ctx.fillStyle = shade(st.c, 0.06);
      ctx.beginPath();
      ctx.moveTo(cx5 - hw5, gy5);
      for (var tg=0; tg<STEPS; tg++){
        var xL = cx5 - hw5 + hw5 * 2 * (tg / STEPS);
        var xR = cx5 - hw5 + hw5 * 2 * ((tg + 1) / STEPS);
        var yT = gy5 - def.h * ((tg + 1) / STEPS) * s5;
        ctx.lineTo(xL, yT); ctx.lineTo(xR, yT);
      }
      ctx.lineTo(cx5 + hw5, gy5);
      ctx.closePath(); ctx.fill();
      // 踢面暗线：每级立面的阴影，台阶才有棱角
      ctx.strokeStyle = 'rgba(30,24,18,.5)';
      ctx.lineWidth = Math.max(1, 2 * s5);
      for (var tg2=1; tg2<STEPS; tg2++){
        var xr = cx5 - hw5 + hw5 * 2 * (tg2 / STEPS);
        var yb = gy5 - def.h * (tg2 / STEPS) * s5;
        var yt = gy5 - def.h * ((tg2 + 1) / STEPS) * s5;
        ctx.beginPath(); ctx.moveTo(xr, yb); ctx.lineTo(xr, yt); ctx.stroke();
      }
      // 苔痕：山城老石头的湿印
      ctx.fillStyle = 'rgba(78,110,74,.4)';
      for (var mm=0; mm<3; mm++){
        ctx.fillRect(cx5 - hw5 * 0.6 + mm * hw5 * 0.5,
                     gy5 - def.h * (0.25 + mm * 0.25) * s5, hw5 * 0.26, 3 * s5);
      }
    } else if (st.kind === 'rocks'){
      // 塌方石堆：江边坡面滚下来的石块，越大越靠里，顶部要连跳才翻得动
      var sR = pScale(dz), gyR = pGroundY(dz);
      var hwR = P.ROAD_HALF * 0.40 * nw * sR;
      ctx.fillStyle = st.b;
      box3d(zF, zN, 0, def.h * 0.62, st.a, st.b, st.c, 0.40 * nw, lane);
      // 顶上三块大石：中间最高，翻"顶"的画面读得出高度
      for (var rk=0; rk<3; rk++){
        var rx = cx + (rk - 1) * hwR * 0.52;
        var rh = def.h * (rk === 1 ? 1.0 : 0.8);
        ctx.fillStyle = (rk === 1) ? shade(st.c, 0.06) : st.a;
        ctx.beginPath();
        ctx.moveTo(rx - hwR * 0.3, gyR - def.h * 0.5 * sR);
        ctx.lineTo(rx - hwR * 0.16, gyR - rh * sR);
        ctx.lineTo(rx + hwR * 0.2, gyR - rh * 0.9 * sR);
        ctx.lineTo(rx + hwR * 0.3, gyR - def.h * 0.5 * sR);
        ctx.closePath(); ctx.fill();
      }
      // 石缝里的黄泥：塌方不是整齐切割，要有碎屑感
      ctx.fillStyle = 'rgba(122,90,52,.5)';
      ctx.fillRect(cx - hwR * 0.9, gyR - 6 * sR, hwR * 1.8, 6 * sR);
    } else if (st.kind === 'load'){
      // 棒棒货担：箱体 + 顶上两摞货
      box3d(zF, zN, 0, def.h, st.a, st.b, st.c, 0.40 * nw, lane);
      var s2 = pScale(dz);
      ctx.fillStyle = '#C9A062';
      var hw2 = P.ROAD_HALF * 0.40 * nw * s2;
      ctx.fillRect(cx - hw2 * 0.7, pGroundY(dz) - (def.h + 16) * s2, hw2 * 0.62, 14 * s2);
      ctx.fillRect(cx + hw2 * 0.1, pGroundY(dz) - (def.h + 16) * s2, hw2 * 0.62, 14 * s2);
      ctx.fillStyle = '#B8451E';
      ctx.fillRect(cx - hw2 * 0.7, pGroundY(dz) - (def.h + 16) * s2, hw2 * 0.62, 4 * s2);
      ctx.fillRect(cx + hw2 * 0.1, pGroundY(dz) - (def.h + 16) * s2, hw2 * 0.62, 4 * s2);
    } else {
      // 石阶以外的普通箱子（三脚架/小推车）
      box3d(zF, zN, 0, def.h, st.a, st.b, st.c, 0.42 * nw, lane);
      var s3 = pScale(dz);
      ctx.strokeStyle = 'rgba(0,0,0,.35)';
      ctx.lineWidth = Math.max(1, 2 * s3);
      var gy3 = pGroundY(dz), hw3 = P.ROAD_HALF * 0.60 * nw * s3;
      ctx.beginPath();
      ctx.moveTo(cx - hw3, gy3 - def.h * s3);
      ctx.lineTo(cx + hw3, gy3 - def.h * s3);
      ctx.stroke();
      if (st.kind === 'cart'){
        ctx.fillStyle = '#D8402A';
        ctx.fillRect(cx - hw3 * 0.5, gy3 - (def.h + 10) * s3, hw3, 9 * s3);
      }
    }
  } else {
    /* 滑铲型：梁抬高、梁体加厚。净空 def.base（86-96）——比滑铲身位 56 高出
     * 30 以上，底下那截"弯腰能钻"的空隙是看得见的；梁顶画到 def.h（142-150），
     * 比单跳的顶点 167 只矮一点、立柱直通梁顶——整个画面在说"跳是跳不过去的"，
     * 只剩滑铲一条路，这就是"符合常理"的读法。
     * 整条路障横到路缘外，单道障碍只罩住自己那一条。 */
    var wSlide = lane ? 0.48 : 1.02;
    box3d(zF, zN, def.base, def.h, st.a, st.b, st.c, wSlide, lane);
    var sP = pScale(Math.max(zN, 0));
    var gyP = pGroundY(Math.max(zN, 0));
    var px = P.ROAD_HALF * wSlide * sP;
    var cxP = P.W / 2 + laneOff(lane, Math.max(zN, 0));
    ctx.strokeStyle = st.b;
    ctx.lineWidth = Math.max(2, 9 * sP);
    ctx.beginPath();
    ctx.moveTo(cxP - px, gyP); ctx.lineTo(cxP - px, gyP - def.h * sP);
    ctx.moveTo(cxP + px, gyP); ctx.lineTo(cxP + px, gyP - def.h * sP);
    ctx.stroke();
    /* 梁底黑黄警示条：马路上"当心碰头"的通用语言，
     * 装在梁的下沿，等于把"这条线以下要低头"画在路面上。 */
    var sW = pScale(dz), gyW = pGroundY(dz), hwW = P.ROAD_HALF * wSlide * sW;
    var stripeH = 6 * sW, nSt = 9;
    for (var wp=0; wp<nSt; wp++){
      ctx.fillStyle = (wp % 2 === 0) ? '#E8C33C' : '#2A2420';
      ctx.fillRect(cx - hwW + wp * (hwW * 2 / nSt), gyW - def.base * sW,
                   hwW * 2 / nSt + 0.5, stripeH);
    }
    if (st.kind === 'train'){
      // 轻轨梁：亮窗带移到梁体中部，底下的轨道阴影贴着净空上沿
      var sT = pScale(dz);
      var gyT = pGroundY(dz);
      var hwT = P.ROAD_HALF * wSlide * sT;
      ctx.fillStyle = 'rgba(255,224,150,.42)';
      ctx.fillRect(cx - hwT, gyT - (def.base + def.h) * 0.5 * sT, hwT * 2, 9 * sT);
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.fillRect(cx - hwT, gyT - def.base * sW - stripeH - 4 * sW, hwT * 2, 4 * sW);
    } else if (st.kind === 'banner'){
      // 过街横幅：暗红布面从梁下沿垂到净空口，上下金边 + 白字块
      var sN2 = pScale(dz);
      var gyN2 = pGroundY(dz);
      var hwN2 = P.ROAD_HALF * wSlide * sN2;
      // 布面从梁的下沿往下垂一段，垂到接近地面——"钻过去"的方向感
      ctx.fillStyle = '#A83A28';
      ctx.fillRect(cx - hwN2, gyN2 - (def.base - 30) * sN2, hwN2 * 2, 30 * sN2);
      ctx.fillStyle = '#F0C860';
      ctx.fillRect(cx - hwN2, gyN2 - def.base * sN2, hwN2 * 2, 2.6 * sN2);
      ctx.fillRect(cx - hwN2, gyN2 - (def.base - 28) * sN2, hwN2 * 2, 2.6 * sN2);
      // 白字：三块，远看就是"横幅上写了字"
      ctx.fillStyle = 'rgba(248,244,236,.9)';
      for (var ct=0; ct<4; ct++){
        ctx.fillRect(cx - hwN2 * 0.62 + ct * hwN2 * 0.38, gyN2 - (def.base - 17) * sN2,
                     hwN2 * 0.24, 7 * sN2);
      }
      // 布角挂绳，绷着才不像贴图
      ctx.strokeStyle = 'rgba(60,40,24,.6)';
      ctx.lineWidth = Math.max(1, 1.6 * sN2);
      ctx.beginPath();
      ctx.moveTo(cx - hwN2, gyN2 - (def.base - 30) * sN2); ctx.lineTo(cx - hwN2, gyN2 - def.h * sN2);
      ctx.moveTo(cx + hwN2, gyN2 - (def.base - 30) * sN2); ctx.lineTo(cx + hwN2, gyN2 - def.h * sN2);
      ctx.stroke();
    } else {
      // 晾衣杆：梁下挂两件衣服，暗示"底下能钻"
      var sC = pScale(dz);
      var gyC = pGroundY(dz);
      var hwC = P.ROAD_HALF * wSlide * sC;
      ctx.fillStyle = '#B8451E';
      ctx.fillRect(cx - hwC * 0.55, gyC - (def.base - 26) * sC, 16 * sC, 26 * sC);
      ctx.fillStyle = '#4E7A8A';
      ctx.fillRect(cx + hwC * 0.26, gyC - (def.base - 22) * sC, 14 * sC, 22 * sC);
    }
  }

  /* ---------------- 动作提示箭头 ----------------
   * 障碍进近景（340px 内）后，头顶飘出该做什么：
   *   跳＝橙色单↑、连跳＝金色双↑、滑铲＝紫色↓。
   * 双↑是二段跳第一次有了专属画面记号——玩家不用读说明书，
   * 撞一次"单跳顶不到"的高坎、看见两个箭头，就明白要在空中再按一次。
   * 提示只在近处出现：远处满屏箭头反而看不清路。
   * 位置按近端面（zN）投影算：箱体近端会被夹取放大，
   * 按中点 dz 算的话，障碍贴近时箭头会埋进箱体肚子里。 */
  if (!ob.hit && !ob.broke && dz < 340 && dz > -30 && (S.showHint === undefined || S.showHint)){
    var zA = Math.max(dz - def.w / 2, 40);
    var sA = pScale(zA);
    var topY = pGroundY(zA) - (Math.max(def.base + 8, def.h) + 58) * sA;
    var cxA = P.W / 2 + laneOff(lane, zA);
    var a = Math.min(1, (340 - dz) / 120);                 // 进入近景渐显
    var pulse = 0.5 + Math.sin(S.t * 5) * 0.5;
    ctx.save();
    ctx.globalAlpha = a * (0.55 + pulse * 0.35);
    var arrowCol = def.need === 'slide' ? '#B8A6FF' : (def.tall ? '#F0C860' : '#E8A03C');
    /* 箭头大小跟着透视走：远处箱体只有几十像素，固定 21px 的箭头会压过障碍本身；
     * 但也不完全按透视缩——夹在 0.75~1.15 之间，近处始终看得清。 */
    var aS = Math.max(0.75, Math.min(1.15, sA * 1.6));
    if (def.tall){
      /* 双箭头并排：两个↑就是"跳两下"，比上下叠更难被别的东西挡住 */
      drawActArrow(cxA - 13 * aS, topY, 1, arrowCol, aS);
      drawActArrow(cxA + 13 * aS, topY, 1, arrowCol, aS);
    } else {
      drawActArrow(cxA, topY, def.need === 'slide' ? -1 : 1, arrowCol, aS);
    }
    ctx.restore();
  }
}

/* 一个小箭头（三角 + 短柄）。dir=1 向上 / -1 向下：
 * 箭头尖永远指向 dir 方向——tip 在 y−dir·11，柄尾在 y+dir·10。
 * sc 为大小系数（透视用），默认 1。 */
function drawActArrow(x, y, dir, color, sc){
  var d = dir, k = sc || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -d * 11);
  ctx.lineTo(-8, -d * 1);
  ctx.lineTo(-3.5, -d * 1);
  ctx.lineTo(-3.5, d * 10);
  ctx.lineTo(3.5, d * 10);
  ctx.lineTo(3.5, -d * 1);
  ctx.lineTo(8, -d * 1);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,12,.5)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/* ---------------- 辣椒（跑道收集品 & 通用货币图标） ---------------- */

/* 辣椒币图标：一颗带梗的红辣椒。s=1 时约 26px 高。
 * HUD、商城、结算共用同一个画法，保证"这就是钱"的视觉一致。 */
function drawChiliCoin(x, y, s){
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#D8402A';
  ctx.beginPath();
  ctx.ellipse(0, 2, 5.5, 10, 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FF9280';
  ctx.beginPath();
  ctx.ellipse(-1.8, -1, 1.9, 4.5, 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4E8A42';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.quadraticCurveTo(1.5, -13, 4, -15);
  ctx.stroke();
  ctx.restore();
}

/* ---------------- 宝箱（跑道收集品） ----------------
 * 币不直接摆在跑道上：低箱贴地（跑过就开，出小额辣椒），
 * 高箱悬浮（要跳，出道具或大额辣椒）。开箱出什么由逻辑层决定，这里只管画。 */

function drawChests(S){
  var list = [];
  for (var i=0;i<S.chests.length;i++){
    var c = S.chests[i];
    if (c.got) continue;
    var dz = c.wx - S.worldX;
    if (dz < -70 || dz > P.AHEAD * 0.9) continue;
    list.push({ c: c, dz: dz });
  }
  list.sort(function(a, b){ return b.dz - a.dz; });
  for (var k=0;k<list.length;k++){
    var e = list[k];
    var s = pScale(e.dz);
    if (s < 0.06) continue;
    var sc = Math.max(0.4, s);
    var bob = e.c.high ? Math.sin(S.t * 2.4 + e.c.t) * 5 * s : 0;
    var x = P.W / 2 + laneOff(e.c.lane || 0, e.dz);
    var gy = pGroundY(e.dz);
    var y = gy - (e.c.hy + 11) * s + bob;   // 11 = 箱体半高

    // 地面阴影 / 落点光圈
    ctx.fillStyle = e.c.high
      ? 'rgba(240,217,138,' + (0.16 * s).toFixed(3) + ')'
      : 'rgba(30,20,14,' + (0.22 * s).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(x, gy, 26 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    // 箱体：木色打底，深色箍两条
    ctx.fillStyle = e.c.high ? '#8A5A2E' : '#7A4E28';
    rr(-13, -11, 26, 22, 3); ctx.fill();
    ctx.fillStyle = '#5E3A1C';
    ctx.fillRect(-13, -4, 26, 3.4);
    ctx.fillRect(-13, 6, 26, 3.4);
    // 箱盖：沿口比箱体宽一点，暗示"能开"
    ctx.fillStyle = e.c.high ? '#A66C36' : '#8F5E30';
    rr(-14.5, -13.5, 29, 7, 2.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,236,200,.25)';
    ctx.fillRect(-14.5, -13.5, 29, 2);
    // 锁扣：高箱用金锁，低箱用铜扣
    ctx.fillStyle = e.c.high ? '#F0C860' : '#C89B4A';
    ctx.beginPath();
    rr(-2.6, -8, 5.2, 6, 1.4); ctx.fill();
    ctx.fillStyle = '#3A2814';
    ctx.beginPath(); ctx.arc(0, -5, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 高箱外加一圈呼吸的金光，远看也知道"这个要跳"
    if (e.c.high){
      var pul = 0.5 + Math.sin(S.t * 4 + e.c.t) * 0.5;
      ctx.strokeStyle = 'rgba(240,200,96,' + (0.25 + pul * 0.3) .toFixed(3) + ')';
      ctx.lineWidth = 1.6 * sc;
      ctx.beginPath();
      ctx.arc(x, y, (22 + pul * 4) * sc, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/* ---------------- 玩家：程序化 2D 建模 ----------------
 * 这一块只解决一件事：让人看起来是「一个立体的人」，而不是
 * 「几截胶囊拼起来的小人」。四条纪律：
 *
 *  1) 肢体必须是**一条连续的锥形轮廓**。以前用 volStroke 画两截粗描边、
 *     末端圆头相接，肩、肘、膝上一定留下一个正圆接缝，远看就是一节一节的
 *     香肠。现在改成一条从根到梢的多段路径：骨点处的法线取两段法线的角平分，
 *     再乘 1/cos(θ/2) 补偿——不补偿的话，弯下去的一侧会凹出缺口、外侧会冒尖。
 *
 *  2) 有层级才有厚度。袖口压在小臂上、裤脚压在脚踝上、鞋帮压着鞋底、
 *     衣领压着脖子——每一层都往内错 1~2px 并压一道暗边。遮挡关系一清楚，
 *     扁片立刻变成圆柱。
 *
 *  3) 光是统一的。主光是左上前方的冷白（体积高光统一偏左上），
 *     山城夜里的灯笼在右后方补一道暖橙轮廓光（rim light），
 *     贴地处再压一层接触阴影（AO）。三样齐了，人才从夜色里浮出来。
 *
 *  4) 布料有惯性。头巾尾、披风、丝帛、毛巾、围裙下摆都按**二阶阻尼振子**
 *     的幅频/相频特性去响应身体的动作：低频（慢跑）几乎跟着走，高频
 *     （疾跑、落地冲击）被压住并明显滞后半拍。无状态，双人同屏不会互串。
 */

/* 川剧脸谱：整脸铺底 + 白眉眼 + 额纹 + 腮纹，每 0.8 秒换一张脸。
 * 戏曲脸谱的读法全靠对称：额头一簇火纹、双眼两道飞白、
 * 两颊对称云纹、一张上扬的口——四处齐了才有"角儿"的神气，
 * 少一处就只是涂了颜色的圆脸。 */
var OPERA_FACES = [
  { base:'#C8341F', ink:'#2A1512', mark:'#F0C860', lip:'#7E1A10' },  // 红脸：忠勇
  { base:'#E8A03C', ink:'#3A2410', mark:'#8E1F12', lip:'#6E2412' },  // 金脸：神佛
  { base:'#2E5A8A', ink:'#101A28', mark:'#F0E6D2', lip:'#16283C' },  // 蓝脸：刚烈
  { base:'#1D7A66', ink:'#0E2A24', mark:'#F0C860', lip:'#10382E' }   // 绿脸：草莽
];
function drawOperaFace(x, y, r, t){
  var f = OPERA_FACES[Math.floor(t / 0.8) % OPERA_FACES.length];

  // 深色轮廓：小尺寸下把脸从红汤/暖光背景里切出来
  ctx.fillStyle = '#1E1A18';
  ctx.beginPath(); ctx.arc(x, y, r + 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.base;
  ctx.beginPath(); ctx.arc(x, y, r + 0.4, 0, Math.PI * 2); ctx.fill();

  // 脸是鼓的：两侧必须退到暗部，中间留一条亮带
  ctx.fillStyle = 'rgba(0,0,0,.15)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.70, y + r * 0.06, r * 0.36, r * 0.76, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + r * 0.70, y + r * 0.06, r * 0.36, r * 0.76, 0, 0, Math.PI * 2); ctx.fill();

  // 额头火纹：往下压一点，别被盔头吃掉
  ctx.fillStyle = f.mark;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.84);
  ctx.quadraticCurveTo(x + r * 0.28, y - r * 0.50, x + r * 0.40, y - r * 0.16);
  ctx.quadraticCurveTo(x, y - r * 0.40, x - r * 0.40, y - r * 0.16);
  ctx.quadraticCurveTo(x - r * 0.28, y - r * 0.50, x, y - r * 0.84);
  ctx.closePath(); ctx.fill();
  // 额纹两侧的小勾
  ctx.strokeStyle = f.mark;
  ctx.lineWidth = Math.max(1, r * 0.09);
  ctx.beginPath(); ctx.moveTo(x - r * 0.52, y - r * 0.56); ctx.quadraticCurveTo(x - r * 0.68, y - r * 0.38, x - r * 0.52, y - r * 0.22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + r * 0.52, y - r * 0.56); ctx.quadraticCurveTo(x + r * 0.68, y - r * 0.38, x + r * 0.52, y - r * 0.22); ctx.stroke();

  // 双眼飞白
  ctx.fillStyle = 'rgba(248,244,236,.95)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.33, y - r * 0.10, r * 0.29, r * 0.185, -0.22, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + r * 0.33, y - r * 0.10, r * 0.29, r * 0.185, 0.22, 0, Math.PI * 2); ctx.fill();

  // 眉：两道朝外的刀锋
  ctx.strokeStyle = f.ink;
  ctx.lineWidth = Math.max(1.2, r * 0.115);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - r * 0.64, y - r * 0.44); ctx.quadraticCurveTo(x - r * 0.42, y - r * 0.36, x - r * 0.16, y - r * 0.31); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + r * 0.64, y - r * 0.44); ctx.quadraticCurveTo(x + r * 0.42, y - r * 0.36, x + r * 0.16, y - r * 0.31); ctx.stroke();

  // 瞳孔
  ctx.fillStyle = f.ink;
  ctx.beginPath(); ctx.arc(x - r * 0.33, y - r * 0.08, r * 0.115, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + r * 0.33, y - r * 0.08, r * 0.115, 0, Math.PI * 2); ctx.fill();

  // 鼻：一小段暗影（画成亮线会读成八字胡）
  ctx.strokeStyle = 'rgba(20,16,14,.45)';
  ctx.lineWidth = Math.max(1, r * 0.10);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.10, y + r * 0.12);
  ctx.quadraticCurveTo(x, y + r * 0.28, x + r * 0.10, y + r * 0.12);
  ctx.stroke();

  // 两颊云纹
  ctx.strokeStyle = f.mark;
  ctx.lineWidth = Math.max(1, r * 0.085);
  ctx.beginPath(); ctx.arc(x - r * 0.60, y + r * 0.30, r * 0.23, -1.05, 1.05); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + r * 0.60, y + r * 0.30, r * 0.23, Math.PI - 1.05, Math.PI + 1.05); ctx.stroke();

  // 上扬的口：填成色块，小尺寸下才看得出是嘴
  ctx.fillStyle = f.lip;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.30, y + r * 0.50);
  ctx.quadraticCurveTo(x, y + r * 0.80, x + r * 0.30, y + r * 0.50);
  ctx.quadraticCurveTo(x, y + r * 0.58, x - r * 0.30, y + r * 0.50);
  ctx.closePath(); ctx.fill();

  // 额头一道高光：脸从"平面的色块"变成"有弧度的面具"
  ctx.fillStyle = 'rgba(255,252,240,.20)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.30, y - r * 0.66, r * 0.30, r * 0.15, -0.28, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'butt';
}

/* ---------------- 小工具 ---------------- */

function clampv(v, a, b){ return v < a ? a : (v > b ? b : v); }

/* 二阶阻尼振子对正弦驱动的稳态响应。
 * w 是驱动频率（跑得越快抖得越快），固有频率取 0.74w、阻尼比 0.46，
 * 于是 amplitude 恒为 0.64、相位恒定滞后约 2.2 rad——
 * 布片永远比身体慢半拍，这就是"二阶延迟"看得见的那半拍。 */
function osc(t, w, seed, z){
  var w0 = w * 0.74;
  var d = w0 * w0 - w * w;
  var e = 2 * z * w0 * w;
  return Math.sin(t * w + seed - Math.atan2(e, d)) * (w0 * w0 / Math.sqrt(d * d + e * e));
}
function clothSway(t, speed, seed){
  var w = 1.6 + Math.min(4.6, speed / 85);
  // 基频给主体摆动，二次谐波给布角的高频抖动（阻尼更大，被压得更狠）
  return osc(t, w, seed, 0.46) + osc(t, w * 2.35, seed * 1.9 + 0.7, 0.72) * 0.35;
}

/* ---------------- 锥形肢体 ----------------
 * taperPath2/3 只负责建路径，taper2/3 负责"暗底 + 错位亮面"的两遍填充。
 * 不用 createLinearGradient：渐变坐标是画布绝对坐标，缓存下来的渐变会
 * 停在第一次创建的位置，人一跑就全糊；每帧新建七八个渐变对象又是白烧帧。
 * 这套两遍填充跟 volStroke 的老账一样便宜，但轮廓是连续的。 */
function taperPath2(x0, y0, x1, y1, w0, w1){
  var dx = x1 - x0, dy = y1 - y0;
  var L = Math.sqrt(dx * dx + dy * dy) || 0.0001;
  var nx = -dy / L, ny = dx / L;
  var a = Math.atan2(ny, nx);
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0, y0 + ny * w0);
  ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
  ctx.arc(x1, y1, w1, a, a - Math.PI, true);
  ctx.lineTo(x0 - nx * w0, y0 - ny * w0);
  ctx.arc(x0, y0, w0, a + Math.PI, a, true);
  ctx.closePath();
}

function taperPath3(x0, y0, x1, y1, x2, y2, w0, w1, w2){
  var d1x = x1 - x0, d1y = y1 - y0;
  var L1 = Math.sqrt(d1x * d1x + d1y * d1y) || 0.0001;
  var d2x = x2 - x1, d2y = y2 - y1;
  var L2 = Math.sqrt(d2x * d2x + d2y * d2y) || 0.0001;
  var n1x = -d1y / L1, n1y = d1x / L1;
  var n2x = -d2y / L2, n2y = d2x / L2;
  // 关节法线：角平分线 + 1/cos 补偿（内弯不塌、外弯不冒尖）
  var mx = n1x + n2x, my = n1y + n2y;
  var ml = Math.sqrt(mx * mx + my * my);
  var mk = 1;
  if (ml > 0.0001){
    mx /= ml; my /= ml;
    mk = 1 / Math.max(0.60, mx * n1x + my * n1y);
  } else {
    mx = n1x; my = n1y;
  }
  var a0 = Math.atan2(n1y, n1x);
  var a2 = Math.atan2(n2y, n2x);
  ctx.beginPath();
  ctx.moveTo(x0 + n1x * w0, y0 + n1y * w0);
  ctx.quadraticCurveTo(x1 + mx * w1 * mk, y1 + my * w1 * mk, x2 + n2x * w2, y2 + n2y * w2);
  ctx.arc(x2, y2, w2, a2, a2 - Math.PI, true);
  ctx.quadraticCurveTo(x1 - mx * w1 * mk, y1 - my * w1 * mk, x0 - n1x * w0, y0 - n1y * w0);
  ctx.arc(x0, y0, w0, a0 + Math.PI, a0, true);
  ctx.closePath();
}

function taper2(x0, y0, x1, y1, w0, w1, col){
  ctx.fillStyle = shade(col, -0.34);
  taperPath2(x0, y0, x1, y1, w0, w1); ctx.fill();
  var w = (w0 + w1) * 0.5;
  ctx.save();
  ctx.translate(-w * 0.20, -w * 0.17);
  ctx.fillStyle = col;
  taperPath2(x0, y0, x1, y1, w0 * 0.68, w1 * 0.68); ctx.fill();
  ctx.restore();
}

function taper3(x0, y0, x1, y1, x2, y2, w0, w1, w2, col){
  ctx.fillStyle = shade(col, -0.34);
  taperPath3(x0, y0, x1, y1, x2, y2, w0, w1, w2); ctx.fill();
  var w = (w0 + w2) * 0.5;
  ctx.save();
  ctx.translate(-w * 0.18, -w * 0.16);
  ctx.fillStyle = col;
  taperPath3(x0, y0, x1, y1, x2, y2, w0 * 0.70, w1 * 0.70, w2 * 0.70); ctx.fill();
  ctx.restore();
}

/* 布条：沿二次贝塞尔铺一条有宽度的带子。头巾尾、披风、丝帛、围裙带
 * 都是这一条函数画出来的——只有"有宽度"的布才不像一根彩色电线。 */
function ribbon(ax, ay, cx, cy, bx, by, w0, w1, col){
  var i, tt, it, qx, qy, dx, dy, L, w, ox, oy;
  ctx.beginPath();
  for (i = 0; i <= 4; i++){
    tt = i / 4; it = 1 - tt;
    qx = it * it * ax + 2 * it * tt * cx + tt * tt * bx;
    qy = it * it * ay + 2 * it * tt * cy + tt * tt * by;
    dx = 2 * it * (cx - ax) + 2 * tt * (bx - cx);
    dy = 2 * it * (cy - ay) + 2 * tt * (by - cy);
    L = Math.sqrt(dx * dx + dy * dy) || 0.001;
    w = (w0 + (w1 - w0) * tt) * 0.5;
    ox = -dy / L * w; oy = dx / L * w;
    if (i === 0) ctx.moveTo(qx + ox, qy + oy); else ctx.lineTo(qx + ox, qy + oy);
  }
  for (i = 4; i >= 0; i--){
    tt = i / 4; it = 1 - tt;
    qx = it * it * ax + 2 * it * tt * cx + tt * tt * bx;
    qy = it * it * ay + 2 * it * tt * cy + tt * tt * by;
    dx = 2 * it * (cx - ax) + 2 * tt * (bx - cx);
    dy = 2 * it * (cy - ay) + 2 * tt * (by - cy);
    L = Math.sqrt(dx * dx + dy * dy) || 0.001;
    w = (w0 + (w1 - w0) * tt) * 0.5;
    ox = -dy / L * w; oy = dx / L * w;
    ctx.lineTo(qx - ox, qy - oy);
  }
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
}

/* 鞋：一个函数三种视角。
 *   mode 0 背面（跑步）—— 只看得到鞋跟与鞋底，脚踝处收一圈鞋口；
 *   mode 1 正面（商城）—— 鞋头朝镜头，鞋带与鞋尖高光；
 *   mode 2 侧面（滑铲）—— 整只鞋的轮廓，鞋帮、鞋底、鞋尖全都露出来。
 * 鞋底永远比鞋帮宽一圈、并且压深一档：脚才踩得住地，而不是浮在影子上。 */
function drawShoe(x, y, ang, col, s, mode){
  var L = 14.8 * s, H = 6.2 * s;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);

  // 鞋底（共用）
  ctx.fillStyle = '#20170F';
  rr(-L * 0.48, H * 0.06, L * 0.96, H * 0.60, H * 0.28); ctx.fill();
  ctx.fillStyle = 'rgba(243,234,214,.30)';
  ctx.fillRect(-L * 0.44, H * 0.38, L * 0.88, H * 0.10);

  if (mode === 1){
    // 正面：鞋头是个朝镜头鼓出来的圆头
    ctx.fillStyle = shade(col, -0.28);
    ctx.beginPath();
    ctx.moveTo(-L * 0.40, H * 0.24);
    ctx.quadraticCurveTo(-L * 0.46, -H * 0.34, -L * 0.18, -H * 0.60);
    ctx.quadraticCurveTo(0, -H * 0.82, L * 0.18, -H * 0.60);
    ctx.quadraticCurveTo(L * 0.46, -H * 0.34, L * 0.40, H * 0.24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-L * 0.33, H * 0.20);
    ctx.quadraticCurveTo(-L * 0.38, -H * 0.28, -L * 0.14, -H * 0.50);
    ctx.quadraticCurveTo(0, -H * 0.68, L * 0.14, -H * 0.50);
    ctx.quadraticCurveTo(L * 0.38, -H * 0.28, L * 0.33, H * 0.20);
    ctx.closePath(); ctx.fill();
    // 鞋带：两道交叉
    ctx.strokeStyle = 'rgba(246,240,226,.72)';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.beginPath(); ctx.moveTo(-L * 0.16, -H * 0.30); ctx.lineTo(L * 0.16, -H * 0.44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(L * 0.16, -H * 0.30); ctx.lineTo(-L * 0.16, -H * 0.44); ctx.stroke();
    // 鞋尖高光
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath(); ctx.ellipse(-L * 0.06, -H * 0.10, L * 0.16, H * 0.20, -0.2, 0, Math.PI * 2); ctx.fill();
    // 鞋口
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    ctx.beginPath(); ctx.ellipse(0, -H * 0.62, L * 0.22, H * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  } else if (mode === 2){
    // 侧面：鞋头在 +x，鞋帮后跟略高
    ctx.fillStyle = shade(col, -0.26);
    ctx.beginPath();
    ctx.moveTo(-L * 0.46, H * 0.26);
    ctx.lineTo(-L * 0.46, -H * 0.42);
    ctx.quadraticCurveTo(-L * 0.16, -H * 0.98, L * 0.22, -H * 0.74);
    ctx.quadraticCurveTo(L * 0.50, -H * 0.56, L * 0.48, H * 0.26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-L * 0.38, H * 0.22);
    ctx.lineTo(-L * 0.38, -H * 0.36);
    ctx.quadraticCurveTo(-L * 0.12, -H * 0.80, L * 0.18, -H * 0.60);
    ctx.quadraticCurveTo(L * 0.40, -H * 0.46, L * 0.38, H * 0.22);
    ctx.closePath(); ctx.fill();
    // 鞋头亮面
    ctx.fillStyle = 'rgba(255,246,228,.20)';
    ctx.beginPath(); ctx.ellipse(L * 0.22, -H * 0.16, L * 0.16, H * 0.24, 0, 0, Math.PI * 2); ctx.fill();
    // 鞋口
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); ctx.ellipse(-L * 0.20, -H * 0.44, L * 0.20, H * 0.14, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    // 背面：看到的是鞋跟。鞋口、后跟提环、鞋帮三道
    ctx.fillStyle = shade(col, -0.32);
    rr(-L * 0.44, -H * 0.62, L * 0.88, H * 0.86, H * 0.30); ctx.fill();
    ctx.fillStyle = col;
    rr(-L * 0.40, -H * 0.58, L * 0.78, H * 0.70, H * 0.26); ctx.fill();
    // 鞋口：脚踝插进去的那个圆口
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath(); ctx.ellipse(-L * 0.02, -H * 0.54, L * 0.25, H * 0.19, 0, 0, Math.PI * 2); ctx.fill();
    // 后跟提环：一道亮色，脚就有了朝向
    ctx.fillStyle = shade(col, 0.34);
    rr(-L * 0.11, -H * 0.74, L * 0.22, H * 0.20, H * 0.09); ctx.fill();
    // 鞋帮侧面的暗缝
    ctx.strokeStyle = 'rgba(0,0,0,.22)';
    ctx.lineWidth = Math.max(1, 1.1 * s);
    ctx.beginPath(); ctx.moveTo(-L * 0.30, -H * 0.10); ctx.lineTo(-L * 0.30, H * 0.22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(L * 0.30, -H * 0.10); ctx.lineTo(L * 0.30, H * 0.22); ctx.stroke();
  }
  ctx.restore();
}

/* 手：掌心一块、拇指一根；手套色可选。
 * 光从左上，所以高光压在掌心的左上侧。 */
function drawHand(x, y, ang, col, r, glove){
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = shade(glove || col, -0.34);
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.20, r * 1.02, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = glove || col;
  ctx.beginPath(); ctx.ellipse(-r * 0.10, -r * 0.14, r * 0.96, r * 0.82, 0, 0, Math.PI * 2); ctx.fill();
  // 拇指
  ctx.fillStyle = shade(glove || col, -0.16);
  ctx.beginPath(); ctx.ellipse(-r * 0.62, r * 0.30, r * 0.44, r * 0.34, -0.5, 0, Math.PI * 2); ctx.fill();
  // 指缝
  ctx.strokeStyle = 'rgba(0,0,0,.20)';
  ctx.lineWidth = Math.max(0.8, r * 0.18);
  ctx.beginPath(); ctx.moveTo(r * 0.10, -r * 0.50); ctx.lineTo(r * 0.30, r * 0.42); ctx.stroke();
  ctx.restore();
}

/* ---------------- 骨架与版型 ----------------
 * 骨点一套数字全身共用：
 *   脚底 0、踝 -7、膝 -25、胯 -44、腰 -52、肩 -77、颈根 -83、头心 -97、头半径 15.5。
 * 头占全身四分之一还多——Q 版比例，也是"背面看也认得出是谁"的关键：
 * 头大了才装得下草帽、翎子、发髻这些认人的东西。 */
var RB = {
  HEAD: -97, HEAD_R: 15.5,
  NECK: -83,
  SH: -77, SH_X: 14.2,
  CHEST: -64, WAIST: -52,
  HIP: -44, HIP_X: 7.0,
  KNEE: -25, ANKLE: -7
};

/* 版型表：袖长（0 无袖 / .5 短袖 / 1 长袖）、裤型、鞋型。
 * 全部预先建好，每帧只查表不新建对象——双人同屏也不多一次分配。 */
var FITS = {
  cq:       { sleeve: 0,    loose: 0, pants: 'jeans', shoe: 'sneaker' },
  bangbang: { sleeve: 1,    loose: 1, pants: 'loose', shoe: 'cloth' },
  huoguo:   { sleeve: 1,    loose: 0, pants: 'work',  shoe: 'clog' },
  bianlian: { sleeve: 1,    loose: 0, pants: 'silk',  shoe: 'opera' },
  banhua:   { sleeve: 1,    loose: 0, pants: 'tight', shoe: 'cloth' },
  longwu:   { sleeve: 0.5,  loose: 0, pants: 'wrap',  shoe: 'boot' },
  shuxiu:   { sleeve: 1,    loose: 0, pants: 'silk',  shoe: 'flat' }
};

/* 姿态：一套全身的骨点坐标，所有绘制函数只读它。
 * 预分配、原地改写，避免每帧为每个关节新建对象。 */
var POSE = {
  l1x:0, l1y:0, l2x:0, l2y:0, l3x:0, l3y:0,   // 左腿：髋、膝、踝
  r1x:0, r1y:0, r2x:0, r2y:0, r3x:0, r3y:0,   // 右腿
  a1x:0, a1y:0, a2x:0, a2y:0, a3x:0, a3y:0,   // 左臂：肩、肘、手
  b1x:0, b1y:0, b2x:0, b2y:0, b3x:0, b3y:0,   // 右臂
  lk:1, rk:1,                                  // 腿部透视缩放（近大远小）
  lfa:0, rfa:0,                                // 脚的角度
  headX:0, headY:0, tilt:0
};

/* 当前这一帧在画谁：皮肤的配色、配件标记、动作状态，全塞在这一个对象里。
 * 同样预分配——drawRunnerAt 画队友时只是改字段，不会再 new 一次。 */
var FIG = {
  skin:null, col:null, ex:null, id:'cq', fit:FITS.cq,
  t:0, speed:0, slide:false, hang:false, air:false,
  jumpH:0, ph:0, front:false, micro:0
};

function skinKeyOf(skin){
  var ex = skin.extra || {};
  if (ex.opera) return 'bianlian';
  if (ex.pole) return 'bangbang';
  if (ex.apron || ex.spoon) return 'huoguo';
  if (ex.print) return 'banhua';
  if (ex.dragoncape) return 'longwu';
  if (ex.silk) return 'shuxiu';
  return 'cq';
}

/* ---------------- 跑步 / 空中 / 挂索 的姿态 ----------------
 * 这里的数字只回答一个问题："从背后看，这个动作长什么样"。
 * 跑：两腿交替，前摆的腿抬膝、后摆的脚跟抬起；
 * 空中：一条腿收着、一条腿蹬直，两条手臂往上带（人离地了就不会再原地跑）；
 * 挂索：两臂抓住头顶的把手，腿自然下垂、随惯性轻摆。 */
function poseRun(S, air, hang){
  var ph = S.t * (7 + S.speed / 95) * Math.PI * 2;
  FIG.ph = ph;
  var legSw = hang ? 0 : Math.sin(ph);
  var armSw = hang ? 0 : Math.sin(ph + Math.PI);
  var side, m, k;

  if (hang){
    /* 挂索：手抓把手（和 drawZipHandle 的握把对齐），身体随惯性轻摆 */
    var sw2 = Math.sin(S.t * 3.2) * 1.6;
    POSE.a1x = -13.6; POSE.a1y = RB.SH + 2;
    POSE.a2x = -12.4; POSE.a2y = RB.SH - 30;
    POSE.a3x = -11;   POSE.a3y = -133;
    POSE.b1x = 13.6;  POSE.b1y = RB.SH + 2;
    POSE.b2x = 12.4;  POSE.b2y = RB.SH - 30;
    POSE.b3x = 11;    POSE.b3y = -133;
    for (side = -1; side <= 1; side += 2){
      m = side < 0 ? 1 : -1;
      k = side < 0 ? -1 : 1;
      var hipX = side * RB.HIP_X, kneeX = side * (9.4 + sw2 * 0.6), ankX = side * (10.6 + sw2);
      if (side < 0){
        POSE.l1x = hipX; POSE.l1y = RB.HIP;
        POSE.l2x = kneeX; POSE.l2y = -27 + sw2 * 0.5;
        POSE.l3x = ankX; POSE.l3y = -12 + sw2 * 1.2;
        POSE.lk = 1; POSE.lfa = 0.12;
      } else {
        POSE.r1x = hipX; POSE.r1y = RB.HIP;
        POSE.r2x = kneeX; POSE.r2y = -28 + sw2 * 0.5;
        POSE.r3x = ankX; POSE.r3y = -13 + sw2 * 1.0;
        POSE.rk = 1; POSE.rfa = -0.08;
      }
    }
    POSE.headX = 0; POSE.headY = 0; POSE.tilt = 0;
    return;
  }

  for (side = -1; side <= 1; side += 2){
    m = legSw * side;                    // >0：这条腿往前甩（离镜头更远）
    var hipX2 = side * RB.HIP_X;
    var kneeX, kneeY, ankX, ankY, fw;
    var lk2 = 1 - m * 0.09;              // 前摆的腿被透视缩短一点
    if (air){
      /* 空中：左腿收膝，右腿蹬直往后。
       * "两腿一收一伸"是唯一在剪影上远看就成立的腾空信号。 */
      if (side < 0){
        kneeX = -12.5; kneeY = -30;
        ankX = -10.5;  ankY = -14;
        fw = -0.30;
      } else {
        kneeX = 12;    kneeY = -27;
        ankX = 14;     ankY = -9;
        fw = 0.40;
      }
    } else {
      kneeX = side * (7.2 + Math.max(0, m) * 4.6) + m * 2.0;
      kneeY = RB.KNEE - Math.max(0, m) * 11 + Math.min(0, m) * 3;
      ankX = side * (7.0 + Math.max(0, m) * 2.2) + m * 5.6;
      ankY = RB.ANKLE - Math.max(0, m) * 15 + Math.min(0, m) * 4.5;
      if (ankY > -4) ankY = -4;
      fw = m > 0 ? -0.16 : 0.16;
    }
    if (side < 0){
      POSE.l1x = hipX2; POSE.l1y = RB.HIP;
      POSE.l2x = kneeX; POSE.l2y = kneeY;
      POSE.l3x = ankX;  POSE.l3y = ankY;
      POSE.lk = lk2;    POSE.lfa = fw + side * 0.06;
    } else {
      POSE.r1x = hipX2; POSE.r1y = RB.HIP;
      POSE.r2x = kneeX; POSE.r2y = kneeY;
      POSE.r3x = ankX;  POSE.r3y = ankY;
      POSE.rk = lk2;    POSE.rfa = fw + side * 0.06;
    }
  }

  // 手臂：与同侧的腿反相摆动。手往斜下方甩，肘略微内收——
  // 上臂外张、小臂内收，是跑起来才有的角度
  for (side = -1; side <= 1; side += 2){
    var aw = armSw * side;
    var shX = side * RB.SH_X, shY = RB.SH + 2;
    var elX, elY, hdX, hdY;
    if (air){
      elX = side * 21.5; elY = RB.SH - 10;
      hdX = side * 20.5; hdY = RB.SH - 28;
    } else {
      elX = side * (17.8 + aw * 3.4);
      elY = RB.SH + 18 + aw * 2.6;
      hdX = side * (15.6 + aw * 6.6);
      hdY = RB.SH + 32 + aw * 9.0;
    }
    if (side < 0){
      POSE.a1x = shX; POSE.a1y = shY;
      POSE.a2x = elX; POSE.a2y = elY;
      POSE.a3x = hdX; POSE.a3y = hdY;
    } else {
      POSE.b1x = shX; POSE.b1y = shY;
      POSE.b2x = elX; POSE.b2y = elY;
      POSE.b3x = hdX; POSE.b3y = hdY;
    }
  }
  // 头部反相微摆：抵消躯干的晃，眼睛才不会觉得头在抖
  POSE.headX = air ? 0 : -Math.sin(ph) * 0.9;
  POSE.headY = air ? -1.6 : 0;
  POSE.tilt = 0;
}

/* ---------------- 腿 ----------------
 * 一条 taper3 从髋直贯到踝，中间只在膝上做一次角平分，
 * 所以膝盖上不会再有 volStroke 那种"两个圆头接在一起"的接缝。
 * 之后的裤脚、脚踝、鞋都是"往上盖"的层级。 */
function drawLegBack(F, side){
  var col = F.col, fit = F.fit;
  var x1 = side < 0 ? POSE.l1x : POSE.r1x;
  var y1 = side < 0 ? POSE.l1y : POSE.r1y;
  var x2 = side < 0 ? POSE.l2x : POSE.r2x;
  var y2 = side < 0 ? POSE.l2y : POSE.r2y;
  var x3 = side < 0 ? POSE.l3x : POSE.r3x;
  var y3 = side < 0 ? POSE.l3y : POSE.r3y;
  var k = (side < 0 ? POSE.lk : POSE.rk) * (side < 0 ? 0.95 : 1);
  var w0 = 7.5 * k, w1 = 6.0 * k, w2 = 4.6 * k;
  var far = side < 0;
  var pants = far ? shade(col.pants, -0.06) : col.pants;

  if (fit.pants === 'loose'){ w0 = 8.4 * k; w1 = 6.6 * k; w2 = 5.0 * k; }
  else if (fit.pants === 'tight'){ w0 = 6.6 * k; w1 = 5.2 * k; w2 = 3.8 * k; }
  else if (fit.pants === 'silk'){ w2 = 4.6 * k; }

  // 裤管
  taper3(x1, y1, x2, y2, x3, y3, w0, w1, w2, pants);

  // 膝窝：弯下去的一侧必然有一道褶，一道暗弧就够了
  ctx.strokeStyle = 'rgba(0,0,0,.20)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x2, y2 - 1.5, w1 * 0.72, Math.PI * 0.18, Math.PI * 0.86);
  ctx.stroke();
  // 迎光的一侧：小腿外侧一道高光，腿才不是一根管子
  ctx.strokeStyle = 'rgba(255,248,230,.16)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x2 + side * w1 * 0.44, y2 + 2);
  ctx.quadraticCurveTo(x2 + side * w2 * 0.5, (y2 + y3) * 0.5, x3 + side * w2 * 0.42, y3 - 1);
  ctx.stroke();

  // 裤脚：脚踝上方收一道口，深一档——裤脚压着脚踝，层次就出来了
  var ck = 0.80;
  var cfx = x2 + (x3 - x2) * ck, cfy = y2 + (y3 - y2) * ck;
  ctx.fillStyle = 'rgba(0,0,0,.20)';
  ctx.beginPath();
  ctx.ellipse(cfx, cfy, w2 * 0.95, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();

  if (fit.pants === 'jeans'){
    // 牛仔裤：外侧一道明线，裤脚翻边
    ctx.strokeStyle = 'rgba(226,232,236,.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1 + side * w0 * 0.5, y1 + 2);
    ctx.quadraticCurveTo(x2 + side * w1 * 0.52, y2, x3 + side * w2 * 0.5, y3 - 2);
    ctx.stroke();
    ctx.fillStyle = shade(col.pants, 0.14);
    ctx.beginPath(); ctx.ellipse(cfx, cfy + 0.4, w2 * 0.98, 2.6, 0, 0, Math.PI * 2); ctx.fill();
  } else if (fit.pants === 'loose'){
    // 粗布裤：脚口卷起来一圈
    ctx.fillStyle = shade(col.pants, 0.16);
    ctx.beginPath(); ctx.ellipse(cfx, cfy + 1.0, w2 * 1.02, 3.0, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath(); ctx.ellipse(cfx, cfy + 3.4, w2 * 0.94, 1.6, 0, 0, Math.PI * 2); ctx.fill();
  }

  // 露出的脚踝（九分裤 / 卷边裤才露，全长的裤子只露一细条）
  var skinW = fit.pants === 'loose' ? 3.9 : 3.4;
  taper2(x3, y3 - 1, x3 + side * 0.4, y3 + 3.4, skinW, skinW * 0.94,
         shade(col.head, far ? -0.16 : -0.04));

  // 鞋：鞋跟 + 鞋底 + 鞋口，底部压在 y≈0 上
  drawShoe(x3 + side * 0.7, y3 + 4.4, (side < 0 ? POSE.lfa : POSE.rfa), col.shoe,
           (side < 0 ? 0.93 : 0.97), 0);
}

/* ---------------- 手臂 ----------------
 * 先铺一条皮肤色的整臂，再把袖子从肩"套"上去：
 * 袖口的宽度大于手臂，所以袖子一定压在小臂上——这一层遮挡
 * 就是"上衣袖口 / 小臂 / 手腕 / 手掌"四段的来源。 */
function drawArmBack(F, side){
  var col = F.col;
  var x1 = side < 0 ? POSE.a1x : POSE.b1x;
  var y1 = side < 0 ? POSE.a1y : POSE.b1y;
  var x2 = side < 0 ? POSE.a2x : POSE.b2x;
  var y2 = side < 0 ? POSE.a2y : POSE.b2y;
  var x3 = side < 0 ? POSE.a3x : POSE.b3x;
  var y3 = side < 0 ? POSE.a3y : POSE.b3y;
  var far = side < 0;
  var skinCol = shade(col.head, far ? -0.14 : 0);

  // 整臂（皮肤）
  taper3(x1, y1, x2, y2, x3, y3, 4.8, 3.8, 3.0, skinCol);

  // 袖长：0 无袖、.5 短袖到肘上、1 到手腕
  var f = F.fit.sleeve;
  if (f > 0.02){
    var L1 = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)) || 0.001;
    var L2 = Math.sqrt((x3 - x2) * (x3 - x2) + (y3 - y2) * (y3 - y2)) || 0.001;
    var d = (L1 + L2) * (f >= 1 ? 0.94 : (f <= 0.25 ? 0.46 : 0.63));
    var cx2, cy2;
    if (d <= L1){
      cx2 = x1 + (x2 - x1) * (d / L1);
      cy2 = y1 + (y2 - y1) * (d / L1);
    } else {
      var kk = (d - L1) / L2;
      cx2 = x2 + (x3 - x2) * kk;
      cy2 = y2 + (y3 - y2) * kk;
    }
    var sleeveCol = far ? shade(col.top, -0.10) : col.top;
    if (f >= 1){
      taper3(x1, y1, x2, y2, cx2, cy2, 6.3, 5.4, 4.9, sleeveCol);
    } else {
      taper3(x1, y1, (x1 + cx2) * 0.5, (y1 + cy2) * 0.5, cx2, cy2, 6.3, 5.9, 5.4, sleeveCol);
    }
    // 袖口的边：一道深弧 + 一道亮边，布料有了厚度
    var ax = cx2, ay = cy2;
    var dxa = ax - x1, dya = ay - y1;
    var La = Math.sqrt(dxa * dxa + dya * dya) || 0.001;
    var oxa = -dya / La, oya = dxa / La;
    ctx.fillStyle = 'rgba(0,0,0,.24)';
    ctx.beginPath();
    ctx.ellipse(ax, ay, 2.2, 5.0, Math.atan2(dya, dxa), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,250,236,.22)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ax + oxa * 4.4, ay + oya * 4.4);
    ctx.lineTo(ax - oxa * 4.4, ay - oya * 4.4);
    ctx.stroke();
  }

  // 手腕：细的一圈，把袖子和小臂拆开
  ctx.fillStyle = 'rgba(0,0,0,.14)';
  ctx.beginPath();
  ctx.ellipse(x3 + (x2 - x3) * 0.18, y3 + (y2 - y3) * 0.18, 3.0, 1.5,
              Math.atan2(y2 - y3, x2 - x3), 0, Math.PI * 2);
  ctx.fill();

  // 龙火的护腕：腕上一圈金环
  if (F.id === 'longwu'){
    ctx.strokeStyle = '#F0C860';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x3 + (x2 - x3) * 0.22 - 3.4, y3 + (y2 - y3) * 0.22 + 1.6);
    ctx.lineTo(x3 + (x2 - x3) * 0.22 + 3.4, y3 + (y2 - y3) * 0.22 - 1.6);
    ctx.stroke();
  }
  // 版画的袖口：一刀黑，跟身上的黑块对上
  if (F.id === 'banhua'){
    ctx.strokeStyle = '#1E1C1A';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x3 + (x2 - x3) * 0.30 - 3.8, y3 + (y2 - y3) * 0.30 + 1.9);
    ctx.lineTo(x3 + (x2 - x3) * 0.30 + 3.8, y3 + (y2 - y3) * 0.30 - 1.9);
    ctx.stroke();
  }

  // 手：挂索时握成拳，其余时候是掌心
  var ang = Math.atan2(y3 - y2, x3 - x2);
  var glove = (F.id === 'huoguo') ? '#F4F1E8' : null;
  drawHand(x3, y3, ang, col.head, F.hang ? 4.0 : 3.7, far ? shade(glove || col.head, -0.12) : glove);
}

/* ---------------- 躯干 ----------------
 * 一件衣服的轮廓：圆肩、微收腰、下摆外扩——不是圆角矩形。
 * 底色压深 + 往左上错开的亮面，两步就够一个圆柱截面。 */
function torsoShapeBack(wTop, wWaist, wHem, top, bot){
  var mid = (top + bot) * 0.5;
  ctx.beginPath();
  ctx.moveTo(-wHem, bot);
  ctx.quadraticCurveTo(-wWaist * 1.02, mid, -wTop, top + 8);
  ctx.quadraticCurveTo(-wTop * 0.90, top - 2.4, -wTop * 0.46, top - 1.8);
  ctx.quadraticCurveTo(0, top - 4.6, wTop * 0.46, top - 1.8);
  ctx.quadraticCurveTo(wTop * 0.90, top - 2.4, wTop, top + 8);
  ctx.quadraticCurveTo(wWaist * 1.02, mid, wHem, bot);
  ctx.quadraticCurveTo(0, bot + 3.4, -wHem, bot);
  ctx.closePath();
}
function fillTorsoBack(wTop, wWaist, wHem, top, bot, col){
  ctx.fillStyle = shade(col, -0.40);
  torsoShapeBack(wTop, wWaist, wHem, top, bot); ctx.fill();
  ctx.save();
  ctx.translate(-2.0, -1.8);
  ctx.fillStyle = col;
  torsoShapeBack(wTop * 0.94, wWaist * 0.96, wHem * 0.95, top + 1.4, bot - 0.8); ctx.fill();
  ctx.restore();
}

function drawTorsoBack(F){
  var col = F.col, id = F.id;
  var top = RB.SH + 4, bot = RB.HIP + 1;
  var wTop = 15.0, wWaist = 11.2, wHem = 12.6;
  if (id === 'bangbang'){ wTop = 16.6; wWaist = 12.6; wHem = 14.2; bot += 1.5; }
  else if (id === 'longwu'){ wTop = 15.8; wHem = 13.4; }
  else if (id === 'cq'){ bot = RB.HIP - 4; }        // 背心短，腰以下露牛仔裤

  fillTorsoBack(wTop, wWaist, wHem, top, bot, col.top);

  // 中脊一道暗缝：背影才有厚度
  ctx.fillStyle = 'rgba(0,0,0,.14)';
  ctx.fillRect(-1.3, top + 4, 2.6, bot - top - 8);
  // 右侧暖色轮廓光（山城夜里的灯笼在右后方）
  ctx.strokeStyle = 'rgba(255,186,116,.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(wHem - 1.6, bot - 3);
  ctx.quadraticCurveTo(wWaist + 0.6, (top + bot) * 0.5, wTop - 2.6, top + 7);
  ctx.stroke();
  // 下摆：衣摆盖在裤子上的那道边
  ctx.fillStyle = 'rgba(0,0,0,.13)';
  rr(-wHem + 1.4, bot - 3.8, wHem * 2 - 2.8, 5, 2.4); ctx.fill();
  // 腋下的环境光遮蔽（与正面同一套光）
  ctx.fillStyle = 'rgba(0,0,0,.07)';
  ctx.beginPath();
  ctx.ellipse(-wTop + 3.2, top + 21, 2.6, 11.0, 0.05, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.ellipse(wTop - 3.2, top + 21, 2.6, 11.0, -0.05, 0, Math.PI * 2); ctx.fill();

  if (id === 'cq')        torsoCqBack(F, top, bot);
  else if (id === 'bangbang') torsoBangBack(F, top, bot, wHem);
  else if (id === 'huoguo')   torsoHuoguoBack(F, top, bot);
  else if (id === 'bianlian') torsoOperaBack(F, top, bot, wTop);
  else if (id === 'banhua')   torsoPrintBack(F, top, bot, wHem);
  else if (id === 'longwu')   torsoDragonBack(F, top, bot, wHem);
  else                        torsoSilkBack(F, top, bot);
}

/* 重庆妹儿：白背心 + 牛仔裤的接缝与后袋。
 * 背心的后领口是一个 U，肩带窄——一件背心和一个 T 恤的区别全在这两处。 */
function torsoCqBack(F, top, bot){
  var col = F.col;
  ctx.fillStyle = shade(col.head, -0.06);
  // 后领口：一个浅浅的 U，深了就会连成一条"长脖子"
  ctx.beginPath();
  ctx.moveTo(-6.6, top + 1.0);
  ctx.quadraticCurveTo(0, top + 7.2, 6.6, top + 1.0);
  ctx.quadraticCurveTo(0, top - 2.4, -6.6, top + 1.0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.18)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6.6, top + 1.0);
  ctx.quadraticCurveTo(0, top + 7.2, 6.6, top + 1.0);
  ctx.stroke();
  // 肩带：两条窄边压在肩头
  ctx.strokeStyle = 'rgba(255,252,242,.55)';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-9.5, top + 0.5); ctx.lineTo(-11.6, top + 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9.5, top + 0.5); ctx.lineTo(11.6, top + 7); ctx.stroke();

  // 牛仔裤腰头与后袋：腰以下露出来的那一截
  var wb = bot - 2;
  ctx.fillStyle = shade(col.pants, -0.20);
  rr(-12.6, wb, 25.2, 11, 3); ctx.fill();
  ctx.fillStyle = col.pants;
  rr(-12.0, wb + 0.8, 24.0, 9.4, 3); ctx.fill();
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = shade(col.pants, -0.10);
    rr(sd * 6.0 - 3.7, wb + 2.2, 7.4, 6.2, 1.8); ctx.fill();
    ctx.strokeStyle = 'rgba(255,250,236,.22)';
    ctx.lineWidth = 0.9;
    rr(sd * 6.0 - 3.7, wb + 2.2, 7.4, 6.2, 1.8); ctx.stroke();
  }
  // 裤腰中缝
  ctx.strokeStyle = 'rgba(0,0,0,.30)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, wb + 1); ctx.lineTo(0, wb + 9); ctx.stroke();
}

/* 山城棒棒：粗布褂子。交领、补丁、粗织纹——一眼就是"下力人"的衣裳。 */
function torsoBangBack(F, top, bot, wHem){
  var col = F.col;
  // 交领：从右肩斜向左胁的一道浅色压边
  ctx.strokeStyle = 'rgba(255,250,236,.34)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(7.5, top - 1);
  ctx.quadraticCurveTo(2, top + 9, -7.5, top + 15);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.16)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(7.5, top + 2.4);
  ctx.quadraticCurveTo(2, top + 12.4, -7.5, top + 18.4);
  ctx.stroke();
  // 补丁：一块方布，针脚沿着边
  ctx.fillStyle = shade(col.top, -0.22);
  rr(2.5, bot - 22, 10, 9, 1.6); ctx.fill();
  ctx.strokeStyle = 'rgba(246,240,226,.38)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  rr(3.2, bot - 21.2, 8.6, 7.4, 1.2); ctx.stroke();
  ctx.setLineDash([]);
  // 粗织纹：几道很淡的横线
  ctx.strokeStyle = 'rgba(0,0,0,.07)';
  ctx.lineWidth = 1;
  for (var g = 0; g < 4; g++){
    var gy = top + 14 + g * 8;
    ctx.beginPath(); ctx.moveTo(-wHem + 3, gy); ctx.lineTo(wHem - 3, gy); ctx.stroke();
  }
}

/* 火锅师傅：背后交叉的围裙背带 + 腰间的结与垂带。 */
function torsoHuoguoBack(F, top, bot){
  ctx.strokeStyle = '#E8E2D2';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10.5, top + 5); ctx.lineTo(9.5, bot - 4);
  ctx.moveTo(10.5, top + 5); ctx.lineTo(-9.5, bot - 4);
  ctx.stroke();
  // 背带的深浅两道，布带才有厚度
  ctx.strokeStyle = 'rgba(0,0,0,.16)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-10.0, top + 6.5); ctx.lineTo(10.0, bot - 3);
  ctx.moveTo(10.0, top + 6.5); ctx.lineTo(-10.0, bot - 3);
  ctx.stroke();
  // 腰结：一个蝴蝶结 + 两条垂带（带二阶摆动）
  var sw = clothSway(F.t, F.speed, 1.1) * 3.2;
  ctx.fillStyle = '#F2EDE0';
  ctx.beginPath();
  ctx.ellipse(-3.6, bot - 6, 4.2, 2.8, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.ellipse(3.6, bot - 6, 4.2, 2.8, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#D8D0BC';
  ctx.beginPath(); ctx.ellipse(0, bot - 6, 2.2, 2.2, 0, 0, Math.PI * 2); ctx.fill();
  ribbon(-1.6, bot - 5, -3.6 + sw * 0.4, bot + 5, -4.4 + sw, bot + 14, 3.6, 2.6, '#E8E2D2');
  ribbon(1.6, bot - 5, 3.6 + sw * 0.4, bot + 6, 4.4 + sw, bot + 16, 3.6, 2.6, '#DDD5C2');
}

/* 川剧变脸：云肩 + 背上的团花。戏服的讲究全在"镶、滚、绣"三道边上。 */
function torsoOperaBack(F, top, bot, wTop){
  // 云肩：肩上两片扇形云头，金边
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = '#7E1A10';
    ctx.beginPath();
    ctx.moveTo(sd * 1.5, top - 1);
    ctx.quadraticCurveTo(sd * 13, top + 1, sd * (wTop + 1.5), top + 10);
    ctx.quadraticCurveTo(sd * 11, top + 15, sd * 1.5, top + 12);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,200,96,.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 云头的两个小弧
    ctx.strokeStyle = 'rgba(240,200,96,.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(sd * 8, top + 8, 4.2, sd > 0 ? -0.4 : Math.PI - 2.7, sd > 0 ? 1.6 : Math.PI + 1.4);
    ctx.stroke();
  }
  // 背上的团花：金线绣的圆，中心一点红
  var cy = (top + bot) * 0.5 + 2;
  ctx.strokeStyle = 'rgba(240,200,96,.62)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(0, cy, 7.4, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, cy, 4.4, 0, Math.PI * 2); ctx.stroke();
  for (var i = 0; i < 6; i++){
    var a = i / 6 * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 4.4, cy + Math.sin(a) * 4.4);
    ctx.lineTo(Math.cos(a) * 7.4, cy + Math.sin(a) * 7.4);
    ctx.stroke();
  }
  ctx.fillStyle = '#C8341F';
  ctx.beginPath(); ctx.arc(0, cy, 2.0, 0, Math.PI * 2); ctx.fill();
}

/* 綦江版画：黑白木刻。大块的黑 + 刀口似的白线，对比越狠越像版画。 */
function torsoPrintBack(F, top, bot, wHem){
  ctx.fillStyle = '#1E1C1A';
  // 两块错落的大黑块（刀刻出来的山形）
  ctx.beginPath();
  ctx.moveTo(-wHem + 1, bot - 2);
  ctx.lineTo(-8.5, top + 12);
  ctx.lineTo(-2.5, bot - 12);
  ctx.lineTo(2.5, top + 16);
  ctx.lineTo(8.5, bot - 4);
  ctx.lineTo(wHem - 1.5, bot - 2);
  ctx.closePath(); ctx.fill();
  // 刀口白线：顺着黑块的边再切几刀
  ctx.strokeStyle = 'rgba(242,239,230,.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-7.2, top + 16); ctx.lineTo(-4.6, bot - 16); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6.4, top + 14); ctx.lineTo(3.4, bot - 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-wHem + 3, bot - 6); ctx.lineTo(wHem - 3, bot - 6); ctx.stroke();
  // 木纹：几道短促的排线
  ctx.strokeStyle = 'rgba(30,28,26,.55)';
  ctx.lineWidth = 1;
  for (var i = 0; i < 4; i++){
    var yy = top + 20 + i * 7;
    ctx.beginPath(); ctx.moveTo(-wHem + 4, yy); ctx.lineTo(-wHem + 11, yy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wHem - 11, yy + 3); ctx.lineTo(wHem - 4, yy + 3); ctx.stroke();
  }
}

/* 铜梁龙火：龙鳞 + 腰封。鳞片一排排压过去，衣服就有了"甲"的重量。 */
function torsoDragonBack(F, top, bot, wHem){
  // 龙鳞：三排交错的半圆
  ctx.strokeStyle = 'rgba(240,200,96,.50)';
  ctx.lineWidth = 1.4;
  for (var row = 0; row < 3; row++){
    var yy = top + 14 + row * 11;
    for (var i = -2; i <= 2; i++){
      var xx = i * 7.6 + (row % 2 ? 3.8 : 0);
      if (Math.abs(xx) > wHem - 3) continue;
      ctx.beginPath();
      ctx.arc(xx, yy, 4.0, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    }
  }
  // 腰封：宽腰带上金线一道，右侧打个结
  ctx.fillStyle = '#3A1A12';
  rr(-wHem + 1, bot - 15, wHem * 2 - 2, 9, 2.4); ctx.fill();
  ctx.strokeStyle = 'rgba(240,200,96,.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(-wHem + 2, bot - 11); ctx.lineTo(wHem - 2, bot - 11); ctx.stroke();
  ctx.fillStyle = '#F0C860';
  ctx.beginPath(); ctx.arc(wHem - 4.5, bot - 10.5, 2.4, 0, Math.PI * 2); ctx.fill();
}

/* 蜀绣行头：温润的立领 + 肩背上的绣纹。绣品的美在细，所以只用细线。 */
function torsoSilkBack(F, top, bot){
  // 立领：脖子根一圈，前面开口
  ctx.fillStyle = shade('#3E6E5E', 0.10);
  ctx.beginPath();
  ctx.moveTo(-7.6, top + 2);
  ctx.quadraticCurveTo(0, top + 6.5, 7.6, top + 2);
  ctx.lineTo(7.6, top - 3.4);
  ctx.quadraticCurveTo(0, top + 0.6, -7.6, top - 3.4);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,216,138,.70)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // 肩背上的绣纹：一枝缠枝花
  ctx.strokeStyle = 'rgba(240,216,138,.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-10, top + 10);
  ctx.quadraticCurveTo(-3, top + 20, 3, bot - 16);
  ctx.stroke();
  for (var i = 0; i < 3; i++){
    var xx = -6 + i * 5.4, yy = top + 16 + i * 8;
    ctx.beginPath(); ctx.arc(xx, yy, 2.2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(xx + 3.4, yy + 2.6, 1.4, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(232,106,154,.55)';
  ctx.beginPath(); ctx.arc(3.6, bot - 17, 1.8, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- 头、颈、肩 ----------------
 * 头不是"贴在背上的一个球"：颈根先压一道 AO，脖子用锥形从肩线斜插进头里，
 * 衣领再压在脖子根部——三层一咬合，头就长在肩膀上了。
 * 头发按块面画：底色球 → 五片楔形发绺（深浅交错）→ 顶部高光 →
 * 右缘一道暖橙轮廓光。发丝有了层次，头才不是一团黑洞。 */
function drawHeadBack(F){
  var col = F.col, hair = col.hair || '#2F2A26';
  var hx = POSE.headX, hy = RB.HEAD + POSE.headY, R = RB.HEAD_R;

  // 脖子 + 颈后 AO：窄、深，别跟下巴连成一个梨形
  taper2(0, RB.SH + 4, hx * 0.4, hy + 13, 4.6, 3.8, shade(col.head, -0.30));
  ctx.fillStyle = 'rgba(0,0,0,.32)';
  ctx.beginPath(); ctx.ellipse(hx, hy + 12.4, 3.8, 2.2, 0, 0, Math.PI * 2); ctx.fill();

  // 皮肤底（后颈要露出来）
  ctx.fillStyle = shade(col.head, -0.20);
  ctx.beginPath(); ctx.arc(hx, hy, R, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col.head;
  ctx.beginPath(); ctx.arc(hx - 0.8, hy - 0.8, R - 1.0, 0, Math.PI * 2); ctx.fill();

  /* 头发整颗盖住：发球比头大一圈。
   * 外圈只压深一档——压太黑的话，下缘那道暗边会读成一张嘴。 */
  ctx.fillStyle = shade(hair, -0.13);
  ctx.beginPath(); ctx.arc(hx, hy + 0.4, R + 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(hair, 0.07);
  ctx.beginPath(); ctx.arc(hx - 0.7, hy - 0.9, R - 0.6, 0, Math.PI * 2); ctx.fill();
  /* 后颈的一撮短发：把发际线压成 V，脖子才不显得长。
   * 用半透明黑而不是更深的发色——深一档的黑在深发上会读成一张嘴。 */
  ctx.fillStyle = 'rgba(0,0,0,.13)';
  ctx.beginPath();
  ctx.moveTo(hx - 4.2, hy + R * 0.52);
  ctx.quadraticCurveTo(hx, hy + R * 1.06, hx + 4.2, hy + R * 0.52);
  ctx.quadraticCurveTo(hx, hy + R * 0.72, hx - 4.2, hy + R * 0.52);
  ctx.closePath(); ctx.fill();

  /* 耳朵：画在头发之后才露得出来，但它是"贴着发际的一小块"，
   * 不能整颗坐在发球上——那会变成一颗亮肉球（像丸子头）。 */
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = shade(col.head, -0.30);
    ctx.beginPath(); ctx.ellipse(hx + sd * (R + 0.6), hy + 2.6, 2.6, 3.8, sd * 0.14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(col.head, -0.12);
    ctx.beginPath(); ctx.ellipse(hx + sd * (R + 0.5), hy + 2.2, 1.5, 2.4, sd * 0.14, 0, Math.PI * 2); ctx.fill();
  }

  /* 发丝：两道弧比五片楔形干净得多。
   * 这么小的头，楔形会被读成头盔的通风槽——头发要的是"顺"和"亮"，不是块面。 */
  ctx.strokeStyle = 'rgba(255,250,235,.17)';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(hx - 2.4, hy + 1.4, R * 0.74, Math.PI * 1.16, Math.PI * 1.60); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,235,.10)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(hx - 1.2, hy + 1.0, R * 0.56, Math.PI * 1.20, Math.PI * 1.56); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.15)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(hx + 3.6, hy + 1.4, R * 0.70, Math.PI * 1.74, Math.PI * 2.14); ctx.stroke();

  // 顶部高光（光从左上来）
  ctx.fillStyle = 'rgba(255,250,235,.17)';
  ctx.beginPath(); ctx.ellipse(hx - 4.4, hy - 5.4, 6.0, 3.4, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,252,240,.22)';
  ctx.beginPath(); ctx.ellipse(hx - 6.0, hy - 7.2, 3.0, 1.7, -0.5, 0, Math.PI * 2); ctx.fill();
  // 右缘暖橙轮廓光：夜里灯笼的反打（头必须从夜色里切出来）
  ctx.strokeStyle = 'rgba(255,186,116,.46)';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(hx, hy, R - 1.0, -Math.PI * 0.40, Math.PI * 0.30); ctx.stroke();
  // 左侧一道冷月光：冷暖一夹，圆头才转得起来
  ctx.strokeStyle = 'rgba(198,220,246,.20)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(hx, hy, R - 1.6, Math.PI * 1.12, Math.PI * 1.66); ctx.stroke();
  // 下缘一点反光
  ctx.strokeStyle = 'rgba(255,238,204,.12)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(hx, hy, R - 2.6, Math.PI * 0.16, Math.PI * 0.62); ctx.stroke();

  drawCollarBack(F);
  drawHatBack(F, hx, hy, R);
}

/* 衣领：一套皮肤一种"咬合"方式。领子永远压在脖子根上，
 * 不然头就是从衣服里长出来的一颗球。 */
function drawCollarBack(F){
  var col = F.col, id = F.id;
  var y = RB.SH + 2;
  if (id === 'bangbang'){
    // 翻领：两片三角翻在肩上
    ctx.fillStyle = shade(col.top, -0.20);
    for (var sd = -1; sd <= 1; sd += 2){
      ctx.beginPath();
      ctx.moveTo(sd * 1.5, y + 1);
      ctx.lineTo(sd * 10.5, y - 1.5);
      ctx.lineTo(sd * 8.0, y + 8.5);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,250,236,.26)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-10, y - 1); ctx.lineTo(10, y - 1); ctx.stroke();
    return;
  }
  if (id === 'huoguo'){
    // 白厨衣的立领 + 一道深色的领口线
    ctx.fillStyle = shade(col.top, -0.10);
    ctx.beginPath();
    ctx.moveTo(-7.4, y + 2);
    ctx.quadraticCurveTo(0, y + 7.5, 7.4, y + 2);
    ctx.lineTo(7.4, y - 3.4);
    ctx.quadraticCurveTo(0, y + 2.0, -7.4, y - 3.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-7.4, y - 3.4); ctx.quadraticCurveTo(0, y + 2.0, 7.4, y - 3.4); ctx.stroke();
    return;
  }
  if (id === 'cq'){
    // 背心的后领：一条窄边
    ctx.strokeStyle = 'rgba(0,0,0,.20)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, y + 8, 7.6, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    return;
  }
  // 其余：一圈压边的立领
  ctx.fillStyle = shade(col.top, -0.14);
  ctx.beginPath();
  ctx.moveTo(-7.6, y + 2);
  ctx.quadraticCurveTo(0, y + 8, 7.6, y + 2);
  ctx.lineTo(7.6, y - 3.0);
  ctx.quadraticCurveTo(0, y + 3.2, -7.6, y - 3.0);
  ctx.closePath(); ctx.fill();
  if (id === 'bianlian' || id === 'shuxiu'){
    ctx.strokeStyle = 'rgba(240,200,96,.62)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-7.6, y - 3.0); ctx.quadraticCurveTo(0, y + 3.2, 7.6, y - 3.0); ctx.stroke();
  }
}

/* ---------------- 帽子：每套皮肤的后脑勺读法 ---------------- */
function drawHatBack(F, hx, hy, R){
  var col = F.col, id = F.id, t = F.t;

  if (id === 'cq'){
    /* 红头巾：包头一层，边缘一道金线，脑后一个结 + 两条飘尾。
     * 结必须在头巾的右后方，布角往侧后甩——绑在脑后是这个方位。 */
    var hatCol = col.hat || '#D8402A';
    /* 头巾是"带"，不是"帽"：横着绕过后脑一圈，上沿贴着发旋、
     * 下沿压着发际，头顶和后颈都要露出头发——整块盖满就成了红色头盔。 */
    ctx.fillStyle = hatCol;
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.99, hy - R * 0.36);
    ctx.quadraticCurveTo(hx, hy - R * 0.88, hx + R * 0.99, hy - R * 0.36);
    ctx.lineTo(hx + R * 0.99, hy - R * 0.12);
    ctx.quadraticCurveTo(hx, hy - R * 0.62, hx - R * 0.99, hy - R * 0.12);
    ctx.closePath(); ctx.fill();
    // 布带上的亮褶：头巾是布的，要有一点点起伏
    ctx.fillStyle = 'rgba(255,240,220,.20)';
    ctx.beginPath(); ctx.ellipse(hx - 5.4, hy - R * 0.56, 5.4, 1.6, -0.20, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(240,217,138,.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.96, hy - R * 0.36);
    ctx.quadraticCurveTo(hx, hy - R * 0.84, hx + R * 0.96, hy - R * 0.36);
    ctx.stroke();
    // 结：打在后脑右侧，布角才有地方甩
    ctx.fillStyle = shade(hatCol, -0.22);
    ctx.beginPath(); ctx.ellipse(hx + R * 0.92, hy - R * 0.24, 3.2, 2.8, -0.5, 0, Math.PI * 2); ctx.fill();
    // 双尾（二阶摆动）
    var sw = clothSway(t, F.speed, 0.9) * (4.4 + Math.min(6, F.speed * 0.02));
    ribbon(hx + R * 0.90, hy - R * 0.20, hx + R * 1.44 + sw * 0.4, hy + 3.0,
           hx + R * 1.16 + sw, hy + R * 0.92, 5.4, 2.8, hatCol);
    ribbon(hx + R * 0.78, hy - R * 0.42, hx + R * 1.24 + sw * 0.6, hy + R * 0.10,
           hx + R * 0.90 + sw * 1.3, hy + R * 0.64, 4.4, 2.4, shade(hatCol, -0.14));
    return;
  }

  if (id === 'bangbang'){
    // 草帽：宽檐 + 编织的同心圈与放射纹 + 深色帽箍 + 圆顶
    var brim = R + 10.5;
    ctx.fillStyle = '#B2914F';
    ctx.beginPath(); ctx.ellipse(hx, hy - 0.6, brim, brim * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C9A062';
    ctx.beginPath(); ctx.ellipse(hx, hy - 2.0, brim * 0.97, brim * 0.39, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,50,.30)';
    ctx.lineWidth = 1;
    for (var r = 1; r <= 3; r++){
      ctx.beginPath();
      ctx.ellipse(hx, hy - 2.0, brim * 0.95 * r / 3.2, brim * 0.38 * r / 3.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (var a = 0; a < 12; a++){
      var ang = a / 12 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(ang) * brim * 0.58, hy - 2.0 + Math.sin(ang) * brim * 0.23);
      ctx.lineTo(hx + Math.cos(ang) * brim * 0.94, hy - 2.0 + Math.sin(ang) * brim * 0.37);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(96,70,40,.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(hx, hy - 1.0, brim, brim * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
    // 圆顶
    ctx.fillStyle = '#D2AC6C';
    ctx.beginPath(); ctx.arc(hx, hy - 3.5, R * 0.82, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,246,220,.20)';
    ctx.beginPath(); ctx.ellipse(hx - 4, hy - R * 0.62, 4.6, 2.4, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7A5A34';
    rr(hx - R * 0.82, hy - 6.4, R * 1.64, 4.0, 2); ctx.fill();
    return;
  }

  if (id === 'huoguo'){
    // 厨师高帽：帽箍 + 三团褶顶 + 竖褶线，饱满而不呆板
    ctx.fillStyle = '#F3EFE4';
    rr(hx - R * 0.90, hy - R * 0.92, R * 1.80, R * 0.66, 3.4); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.fillRect(hx - R * 0.90, hy - R * 0.50, R * 1.80, 2);
    var tops = [[-R * 0.54, -R * 0.98], [R * 0.54, -R * 0.98], [0, -R * 1.10]];
    for (var q = 0; q < 3; q++){
      ctx.fillStyle = q === 2 ? '#FBF8F0' : '#EFEADF';
      ctx.beginPath();
      ctx.arc(hx + tops[q][0], hy + tops[q][1], R * 0.60, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.09)';
    ctx.lineWidth = 1;
    for (var p = -1; p <= 1; p++){
      ctx.beginPath();
      ctx.moveTo(hx + p * R * 0.46, hy - R * 0.80);
      ctx.quadraticCurveTo(hx + p * R * 0.62, hy - R * 1.20, hx + p * R * 0.30, hy - R * 1.52);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.42)';
    ctx.beginPath(); ctx.ellipse(hx - R * 0.42, hy - R * 1.18, R * 0.30, R * 0.18, -0.4, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (id === 'bianlian'){
    // 翎子先画（在盔后），两根长雉鸡翎随跑动摆
    var sw2 = clothSway(t, F.speed * 1.15, 1.7) * 7;
    for (var sd = -1; sd <= 1; sd += 2){
      var x0 = hx + sd * R * 0.52, y0 = hy - R * 0.58;
      var tx = hx + sd * (R + 26) + sw2, ty = hy - R * 1.86 + Math.abs(sw2) * 0.2;
      /* 控制点用中垂方向外推：不推的话它正好落在基点到翎尖的连线上，
       * 画出来就是一根直挺挺的绿棍子（之前就是这样）。 */
      var dx3 = tx - x0, dy3 = ty - y0;
      var ln3 = Math.sqrt(dx3 * dx3 + dy3 * dy3) || 1;
      var cx0 = (x0 + tx) * 0.5 + (-dy3 / ln3) * 14 * sd;
      var cy0 = (y0 + ty) * 0.5 + (dx3 / ln3) * 14 * sd;
      /* 翎子分两层填：深色翎背 + 偏左上（受光面）的浅色翎面。
       * 只描一条边会读成两根天线，两层填才有羽毛的厚薄和方向感。 */
      ribbon(x0, y0, cx0, cy0, tx, ty, 8.2, 2.2, '#2C5537');
      ribbon(x0 - 1.1, y0 - 0.6, cx0 - 1.1, cy0 - 0.6, tx - 1.1, ty - 0.6,
             4.4, 1.0, '#6EA463');
      ctx.strokeStyle = 'rgba(240,216,138,.58)';
      ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx0, cy0, tx, ty); ctx.stroke();
      // 翎尖
      ctx.strokeStyle = '#8E6A3A';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + sd * 5, ty - 7); ctx.stroke();
      // 翎根的金管
      ctx.fillStyle = '#F0C860';
      ctx.beginPath(); ctx.arc(x0, y0, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineCap = 'butt';
    // 盔头
    ctx.fillStyle = '#8E1F12';
    ctx.beginPath(); ctx.arc(hx, hy - 1, R * 0.99, Math.PI * 0.92, Math.PI * 2.08); ctx.fill();
    ctx.fillStyle = '#C8341F';
    ctx.beginPath(); ctx.arc(hx, hy - 3, R * 0.88, Math.PI, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#F0C860';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hx, hy - 1, R * 0.94, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
    // 顶珠与帽翅
    ctx.fillStyle = '#F0C860';
    ctx.beginPath(); ctx.arc(hx, hy - R * 0.98, 2.6, 0, Math.PI * 2); ctx.fill();
    for (var sd2 = -1; sd2 <= 1; sd2 += 2){
      ctx.strokeStyle = '#F0C860';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(hx + sd2 * R * 0.86, hy - R * 0.52);
      ctx.quadraticCurveTo(hx + sd2 * (R + 7), hy - R * 0.42, hx + sd2 * (R + 5), hy - R * 0.06);
      ctx.stroke();
    }
    return;
  }

  if (id === 'banhua'){
    // 民俗帽：黑帽 + 白色菱形木刻纹 + 一道短檐
    ctx.fillStyle = '#1E1C1A';
    ctx.beginPath(); ctx.arc(hx, hy - 1, R * 1.02, Math.PI * 0.90, Math.PI * 2.10); ctx.fill();
    rr(hx - R * 1.02, hy - 4.4, R * 2.04, 3.6, 1.6); ctx.fill();
    ctx.fillStyle = 'rgba(242,239,230,.88)';
    for (var d = -1; d <= 1; d++){
      var dx = hx + d * R * 0.56, dy = hy - R * 0.52;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 2.6); ctx.lineTo(dx + 2.4, dy);
      ctx.lineTo(dx, dy + 2.6); ctx.lineTo(dx - 2.4, dy);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(242,239,230,.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(hx, hy - 1, R * 0.90, Math.PI * 1.04, Math.PI * 1.96); ctx.stroke();
    return;
  }

  if (id === 'longwu'){
    /* 赤帻：跟头巾一样是"带"，不是红头盔；头顶再飘一簇火苗，
     * 火苗是单个舌尖形，三个圆的排布会读成一顶小王冠。 */
    ctx.fillStyle = '#8E1F12';
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.99, hy - R * 0.34);
    ctx.quadraticCurveTo(hx, hy - R * 0.86, hx + R * 0.99, hy - R * 0.34);
    ctx.lineTo(hx + R * 0.99, hy - R * 0.10);
    ctx.quadraticCurveTo(hx, hy - R * 0.60, hx - R * 0.99, hy - R * 0.10);
    ctx.closePath(); ctx.fill();
    // 下沿一道金线就够，红+金+红三道会读成彩虹
    ctx.strokeStyle = '#F0C860';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.96, hy - R * 0.13);
    ctx.quadraticCurveTo(hx, hy - R * 0.62, hx + R * 0.96, hy - R * 0.13);
    ctx.stroke();
    var fl = Math.sin(t * 9) * 2.4 + clothSway(t, F.speed * 1.5, 2.2) * 3.2;
    ctx.fillStyle = '#E8A03C';
    ctx.beginPath();
    ctx.moveTo(hx - 4.4, hy - R * 0.94);
    ctx.quadraticCurveTo(hx - 1.6 + fl * 0.4, hy - R * 1.34, hx + 0.8 + fl, hy - R * 1.70);
    ctx.quadraticCurveTo(hx + 1.8, hy - R * 1.26, hx + 4.2, hy - R * 0.94);
    ctx.quadraticCurveTo(hx, hy - R * 1.06, hx - 4.4, hy - R * 0.94);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,228,160,.8)';
    ctx.beginPath();
    ctx.moveTo(hx - 2.4, hy - R * 0.96);
    ctx.quadraticCurveTo(hx - 0.4 + fl * 0.4, hy - R * 1.22, hx + 1.0 + fl * 0.8, hy - R * 1.48);
    ctx.quadraticCurveTo(hx + 1.2, hy - R * 1.18, hx + 2.2, hy - R * 0.96);
    ctx.closePath(); ctx.fill();
    return;
  }

  // 蜀绣：发髻 + 银簪 + 一朵小花
  ctx.fillStyle = '#3A3230';
  ctx.beginPath(); ctx.arc(hx, hy - R * 0.70, R * 0.54, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4A403C';
  ctx.beginPath(); ctx.arc(hx - 1.0, hy - R * 0.76, R * 0.44, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,250,235,.16)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(hx - 1.0, hy - R * 0.78, R * 0.34, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  /* 发簪：短、暖白、只从发髻上斜插出一截。
   * 长过头的白杆会读成一根织针。 */
  ctx.strokeStyle = '#CFC4AA';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(hx + 1.6, hy - R * 0.54);
  ctx.lineTo(hx + R * 0.94, hy - R * 1.04);
  ctx.stroke();
  ctx.fillStyle = '#9FD8C0';
  ctx.beginPath(); ctx.arc(hx + R * 0.96, hy - R * 1.06, 1.7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(232,106,154,.85)';
  for (var f = 0; f < 5; f++){
    var fa = f / 5 * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(hx + Math.cos(fa) * 3.4, hy - R * 0.86 + Math.sin(fa) * 3.4, 2.1, 1.4, fa, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#F0C860';
  ctx.beginPath(); ctx.arc(hx, hy - R * 0.86, 1.5, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- 身后的布料 ----------------
 * 全部走 ribbon / 二阶摆动：布比身体慢半拍，速度越快甩得越开。 */
function drawClothBehind(F){
  var id = F.id;
  if (id === 'longwu') drawDragonCape(F);
  else if (id === 'shuxiu') drawSilkRibbons(F);
  else if (id === 'bianlian') drawOperaSkirt(F);
}

/* 铜梁龙火：三层锯齿披风。每层下缘是三段尖角，
 * 越外层的颜色越深、甩得越开——三层叠在一起才有"被风扯住"的重量。 */
function drawDragonCape(F){
  var s1 = clothSway(F.t, F.speed, 0.7);
  var s2 = clothSway(F.t, F.speed, 2.4);
  var flow = 9 + Math.min(28, F.speed * 0.05);
  var top = RB.SH - 1;
  var cols = ['#7E1A10', '#A83218', '#D86A22'];
  for (var layer = 2; layer >= 0; layer--){
    var w = 15.5 + layer * 3.0;
    var drop = RB.HIP + 12 + layer * 4;
    var lx = -w - flow + s1 * 6;
    var rx = w + flow * 0.42 + s2 * 5;
    var by = drop + s2 * 3;
    ctx.fillStyle = cols[2 - layer];
    ctx.beginPath();
    ctx.moveTo(-14.2, top + 2 + layer * 1.6);
    ctx.quadraticCurveTo(lx * 0.72, (top + by) * 0.52, lx, by);
    ctx.lineTo(lx * 0.62, by - 5 - layer);
    ctx.lineTo(lx * 0.28, by + 1.5);
    ctx.lineTo(0, by - 4 - layer);
    ctx.lineTo(rx * 0.32, by + 2);
    ctx.lineTo(rx * 0.64, by - 5 - layer);
    ctx.lineTo(rx, by - 1.5);
    ctx.quadraticCurveTo(rx * 0.70, (top + by) * 0.50, 14.2, top + 2 + layer * 1.6);
    ctx.closePath(); ctx.fill();
    // 里衬一道亮边：披风的厚度
    if (layer === 2){
      ctx.strokeStyle = 'rgba(240,200,96,.32)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  // 外层的龙鳞弧
  ctx.strokeStyle = 'rgba(240,200,96,.42)';
  ctx.lineWidth = 1.2;
  for (var row = 0; row < 2; row++){
    for (var i = -1; i <= 1; i++){
      ctx.beginPath();
      ctx.arc(i * 8.4, RB.HIP - 6 + row * 9, 3.6, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  }
  // 疾跑的火星：速度上来才画，慢跑时不给
  if (F.speed > 80){
    for (var sp = 0; sp < 4; sp++){
      var sy = RB.HIP + 4 - ((F.t * 70 + sp * 34) % 44);
      var sx = Math.sin(F.t * 11 + sp * 2.4) * (20 + flow * 0.4);
      ctx.fillStyle = 'rgba(240,180,80,.85)';
      ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/* 蜀绣披帛：从两肩垂到膝上，双尾长而轻。 */
function drawSilkRibbons(F){
  var sw = clothSway(F.t, F.speed, 1.3) * (6 + Math.min(9, F.speed * 0.025));
  var y0 = RB.SH + 1, y1 = RB.HIP + 24;
  // 背后先铺一条更宽的帛（被身体压住一半，露出来的那半才算"帛"）
  ribbon(-12.6, y0, -19 - sw * 0.4, -16, -15 - sw, y1, 7.4, 5.0, 'rgba(200,106,138,.82)');
  ribbon(12.6, y0, 19 + sw * 0.4, -16, 15 + sw, y1, 7.4, 5.0, 'rgba(214,124,152,.82)');
  // 亮边：丝帛的缎面
  ctx.strokeStyle = 'rgba(255,232,214,.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-12.6, y0 + 2);
  ctx.quadraticCurveTo(-19 - sw * 0.4, -16, -15 - sw, y1 - 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(12.6, y0 + 2);
  ctx.quadraticCurveTo(19 + sw * 0.4, -16, 15 + sw, y1 - 2);
  ctx.stroke();
}

/* 川剧戏服的下摆：两片长襟垂到膝下，跑动时一开一合。 */
function drawOperaSkirt(F){
  var sw = clothSway(F.t, F.speed, 2.0) * (4 + Math.min(7, F.speed * 0.02));
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = sd < 0 ? '#6E160E' : '#8E2216';
    ctx.beginPath();
    ctx.moveTo(sd * 3.0, RB.HIP - 4);
    ctx.quadraticCurveTo(sd * (13 + sw * 0.3), RB.HIP + 6, sd * (11 + sw * 0.6), RB.HIP + 26);
    ctx.quadraticCurveTo(sd * 5.0, RB.HIP + 20, sd * 1.0, RB.HIP + 22);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,200,96,.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sd * 10.5 + sw * 0.5, RB.HIP + 22);
    ctx.quadraticCurveTo(sd * (12 + sw * 0.3), RB.HIP + 8, sd * 3.2, RB.HIP - 2);
    ctx.stroke();
  }
}

/* ---------------- 肩上的家伙 ---------------- */
function drawTorsoPropsBack(F){
  var id = F.id;
  if (id === 'bangbang'){
    drawPoleBack(F);
    drawTowelBack(F);
  } else if (id === 'huoguo'){
    drawSpoonBack(F);
  }
  // 商城买的辣椒斗篷：挂在背上，所以要压在衣服之上才看得见（谁都能背）
  if (F.goods && F.goods.s_pepper) drawPepperCape(F);
}

/* 竹棒：横在肩上、两端挂货。棒子要斜一点，直挺挺横着像电线杆。 */
function drawPoleBack(F){
  var x0 = -39, y0 = RB.SH - 7, x1 = 33, y1 = RB.SH - 20;
  ctx.strokeStyle = '#6E4E34';
  ctx.lineWidth = 4.4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = '#9A7448';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(x0 + 1, y0 - 1.2); ctx.lineTo(x1 - 1, y1 - 1.2); ctx.stroke();
  // 竹节
  ctx.strokeStyle = 'rgba(60,40,22,.55)';
  ctx.lineWidth = 1.2;
  for (var i = 1; i <= 4; i++){
    var k = i / 5;
    var px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k;
    ctx.beginPath();
    ctx.moveTo(px - 1.4, py - 2.0);
    ctx.lineTo(px + 1.4, py + 2.0);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  // 两端的绳与筐
  for (var e = 0; e < 2; e++){
    var ex = e === 0 ? x0 : x1;
    var ey = e === 0 ? y0 : y1;
    var drop = e === 0 ? 11 : 13;
    ctx.strokeStyle = '#6A5236';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex, ey + drop); ctx.stroke();
    ctx.fillStyle = '#9A6A3A';
    rr(ex - 7.5, ey + drop, 15, 13, 2); ctx.fill();
    ctx.fillStyle = '#B8451E';
    rr(ex - 7.5, ey + drop, 15, 3.4, 1.2); ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,22,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(ex - 7, ey + drop + 6); ctx.lineTo(ex + 7, ey + drop + 6); ctx.stroke();
  }
}

/* 搭肩毛巾：从左肩垂到背后，布角带二阶摆动，下缘还有毛边。 */
function drawTowelBack(F){
  var sw = clothSway(F.t, F.speed, 0.6) * (3.6 + Math.min(5, F.speed * 0.02));
  ribbon(-13.5, RB.SH + 2, -20.5, -55, -15.5 + sw, -32, 10.5, 7.5, '#E6DCC2');
  ctx.strokeStyle = 'rgba(0,0,0,.10)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-15.5, RB.SH + 4);
  ctx.quadraticCurveTo(-19, -56, -16.4 + sw, -36);
  ctx.stroke();
  // 毛边
  ctx.strokeStyle = 'rgba(210,198,170,.8)';
  ctx.lineWidth = 1;
  for (var i = 0; i < 3; i++){
    ctx.beginPath();
    ctx.moveTo(-18.6 + sw + i * 2.2, -33 - i * 0.6);
    ctx.lineTo(-18.4 + sw + i * 2.2, -30.4 - i * 0.6);
    ctx.stroke();
  }
}

/* 长柄汤勺：从右手往上斜出去，勺头比柄亮一档（不锈钢的高光）。 */
function drawSpoonBack(F){
  var hx = POSE.b3x + 1, hy = POSE.b3y - 2;
  var ang = -1.16;
  var ex = hx + Math.cos(ang) * 28, ey = hy + Math.sin(ang) * 28;
  ctx.strokeStyle = '#5E5850';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,252,242,.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(hx + 0.6, hy - 1.4); ctx.lineTo(ex + 0.6, ey - 1.4); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#8E887C';
  ctx.beginPath(); ctx.ellipse(ex + Math.cos(ang) * 5, ey + Math.sin(ang) * 5, 5.0, 7.2, ang + Math.PI / 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#B6B0A2';
  ctx.beginPath(); ctx.ellipse(ex + Math.cos(ang) * 4, ey + Math.sin(ang) * 4, 3.6, 5.6, ang + Math.PI / 2, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- 滑铲 ----------------
 * 滑铲的读法靠"两条腿劈开"和"躯干压成横带"，这两件事不能丢。
 * 这一版把腿换成一条连续的锥形轮廓、鞋换成侧面立体的鞋，
 * 于是劈开的腿不再像两根扁圆贴片，而是从胯里伸出去的两条腿。 */
function drawSlideBody(F){
  var col = F.col, t = F.t;
  var legK = Math.sin(t * 8.5);

  /* 辣椒斗篷：滑铲时人几乎贴地，整串辣椒被甩到身后、贴着地面拖。
   * 不画的话，一铲下去那串辣椒会"啪"地消失，再站起来又出现。 */
  if (F.goods && F.goods.s_pepper){
    for (var ci = 0; ci < 3; ci++){
      drawChili(-17 - ci * 5.5, -16.5 + ci * 3.6, 27 - ci * 3,
                1.95 + ci * 0.10 + Math.sin(F.t * 9 + ci) * 0.06,
                (ci % 2) ? '#B82A16' : '#D8401E');
    }
  }

  for (var sd = -1; sd <= 1; sd += 2){
    var hx = sd * 6.5, hy = -19;
    var kx = sd * (16 + legK * 1.2);
    var ky = -13 + (sd < 0 ? legK : -legK) * 1.2;
    var axx = sd * 27.5;
    var ayy = -4.2 + (sd < 0 ? legK : -legK) * 1.8;
    taper3(hx, hy, kx, ky, axx, ayy, 7.4, 5.8, 4.2,
           sd < 0 ? shade(col.pants, -0.10) : col.pants);
    // 膝窝的褶
    ctx.strokeStyle = 'rgba(0,0,0,.22)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(kx, ky + 1.2, 4.2, Math.PI * 0.18, Math.PI * 0.9); ctx.stroke();
    // 裤脚
    var cfx = kx + (axx - kx) * 0.84, cfy = ky + (ayy - ky) * 0.84;
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(cfx, cfy, 4.0, 1.7, 0, 0, Math.PI * 2); ctx.fill();
    // 鞋：侧面，鞋尖朝外下方
    drawShoe(axx + sd * 4.4, ayy + 1.0, sd > 0 ? 0.52 : Math.PI - 0.52, col.shoe, 0.92, 2);
  }

  // 躯干：压成一条横带（站立时高 38，现在 21），中脊一道暗缝
  var torso = function(){
    ctx.beginPath();
    ctx.moveTo(-15.5, -6.5);
    ctx.quadraticCurveTo(-17.5, -15.5, -11, -20.5);
    ctx.quadraticCurveTo(-3, -24, 5, -21.5);
    ctx.quadraticCurveTo(12.5, -18.5, 14, -13);
    ctx.quadraticCurveTo(15, -6.5, 6, -4.5);
    ctx.quadraticCurveTo(-6.5, -2, -15.5, -6.5);
    ctx.closePath();
  };
  ctx.fillStyle = shade(col.top, -0.30);
  torso(); ctx.fill();
  ctx.save();
  ctx.translate(-1.4, -1.2);
  ctx.fillStyle = col.top;
  torso(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,.13)';
  ctx.beginPath();
  ctx.moveTo(-1.5, -21.5); ctx.quadraticCurveTo(0, -13, 1.5, -4.8);
  ctx.lineTo(4.8, -5.2); ctx.quadraticCurveTo(3.2, -13, 1.5, -21.5);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,246,220,.18)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-11.5, -18.5); ctx.quadraticCurveTo(-15.5, -12, -13, -7); ctx.stroke();
  // 衣摆贴着地面：一道压在地上的暗边
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath(); ctx.ellipse(0, -4.2, 12, 2.4, 0, 0, Math.PI * 2); ctx.fill();

  // 两臂：一只撑地、一只后甩，跟腿一起把剪影拉成大 X
  taper3(-12.5, -16.5, -19, -12, -24.5, -5.5, 5.0, 4.2, 3.6, col.top);
  taper3(12.5, -14.5, 20, -10.5, 23.5, -4.0, 5.0, 4.2, 3.6, col.top);
  drawHand(24.2, -2.6, -0.5, col.head, 3.9, null);
  drawHand(-25.0, -4.6, 0.55, shade(col.head, -0.20), 3.6, null);

  // 头：扁椭圆扣在横带顶上——趴低看到的是头顶，不是后脑的圆球
  var SLx = -5.5, SLy = -24.5, rx = 10.4, ry = 6.7;
  ctx.fillStyle = shade(col.hair || '#2F2A26', -0.20);
  ctx.beginPath(); ctx.ellipse(SLx, SLy, rx, ry, -0.05, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col.hair || '#2F2A26';
  ctx.beginPath(); ctx.ellipse(SLx - 0.5, SLy - 0.5, rx * 0.85, ry * 0.83, -0.05, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.15)';
  ctx.beginPath(); ctx.ellipse(SLx + 2.4, SLy + 0.5, rx * 0.40, ry * 0.38, 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.beginPath(); ctx.ellipse(SLx - 3.6, SLy - 2.0, 4.3, 2.2, -0.28, 0, Math.PI * 2); ctx.fill();
  // 帽子跟着压扁：横竖比在这一层补回来
  ctx.save();
  ctx.translate(SLx, SLy);
  ctx.scale(1, ry / rx);
  ctx.translate(-SLx, -SLy);
  drawHatBack(F, SLx, SLy, rx);
  ctx.restore();
}

/* ---------------- 背面的组装顺序 ----------------
 * 先画身体后方的布料 → 远侧手臂 → 双腿 → 躯干 → 近侧手臂 →
 * 肩上的家伙 → 头。每一层都盖住下一层的接缝，人才是"叠"出来的。 */
function drawFigureBack(F){
  drawClothBehind(F);
  drawArmBack(F, -1);
  drawLegBack(F, -1);
  drawLegBack(F, 1);
  drawTorsoBack(F);
  drawArmBack(F, 1);
  drawTorsoPropsBack(F);
  drawHeadBack(F);
}

/* ---------------- 正面：商城预览 / 头像 ----------------
 * 正面与背面共用同一份骨架、同一套肢体函数、同一套鞋，
 * 只有三处分叉：脸、领口、以及"从正面才看得见"的衣装细节。
 * 姿态是站姿：重心微微偏在一条腿上，肩随呼吸起伏半像素——
 * 商城里的静态小人一旦完全对称，就立刻变成一张贴纸。 */
function poseFrontIdle(seed){
  var br = Math.sin(seed * 1.7) * 0.8;      // 呼吸
  var shift = 0.5 + Math.sin(seed * 1.1) * 0.5;
  POSE.headX = 1.6;
  POSE.headY = -br * 0.35;
  POSE.tilt = 0;
  POSE.l1x = -6.4; POSE.l1y = RB.HIP;
  POSE.l2x = -7.0; POSE.l2y = RB.KNEE;
  POSE.l3x = -7.4; POSE.l3y = RB.ANKLE;
  POSE.r1x = 6.4; POSE.r1y = RB.HIP;
  POSE.r2x = 7.2; POSE.r2y = RB.KNEE;
  POSE.r3x = 7.8; POSE.r3y = RB.ANKLE;
  POSE.lk = 1; POSE.rk = 1;
  POSE.lfa = 0.02; POSE.rfa = -0.02;
  POSE.a1x = -13.4; POSE.a1y = RB.SH + 3 + br;
  POSE.a2x = -17.4; POSE.a2y = RB.SH + 20 + br;
  POSE.a3x = -16.0 - shift; POSE.a3y = RB.SH + 36 + br * 0.5;
  POSE.b1x = 13.4; POSE.b1y = RB.SH + 3 + br;
  POSE.b2x = 17.4; POSE.b2y = RB.SH + 20 + br;
  POSE.b3x = 16.0 + shift; POSE.b3y = RB.SH + 36 + br * 0.5;
}

function drawLegFront(F, side){
  var col = F.col, fit = F.fit;
  var x1 = side < 0 ? POSE.l1x : POSE.r1x;
  var y1 = side < 0 ? POSE.l1y : POSE.r1y;
  var x2 = side < 0 ? POSE.l2x : POSE.r2x;
  var y2 = side < 0 ? POSE.l2y : POSE.r2y;
  var x3 = side < 0 ? POSE.l3x : POSE.r3x;
  var y3 = side < 0 ? POSE.l3y : POSE.r3y;
  var w0 = 7.0, w1 = 5.6, w2 = 4.2;
  if (fit.pants === 'loose'){ w0 = 8.0; w1 = 6.4; w2 = 4.9; }
  else if (fit.pants === 'tight'){ w0 = 6.3; w1 = 5.0; w2 = 3.7; }
  else if (fit.pants === 'silk'){ w2 = 4.6; }
  taper3(x1, y1, x2, y2, x3, y3, w0, w1, w2, side < 0 ? shade(col.pants, -0.04) : col.pants);

  // 膝盖的正面受光：一道弧，比一块亮斑干净
  ctx.strokeStyle = 'rgba(255,248,230,.15)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x2, y2, w1 * 0.55, -0.95, 0.65); ctx.stroke();
  // 裤脚
  var cfx = x2 + (x3 - x2) * 0.80, cfy = y2 + (y3 - y2) * 0.80;
  ctx.fillStyle = 'rgba(0,0,0,.20)';
  ctx.beginPath(); ctx.ellipse(cfx, cfy, w2 * 0.96, 2.1, 0, 0, Math.PI * 2); ctx.fill();
  if (fit.pants === 'jeans'){
    ctx.strokeStyle = 'rgba(226,232,236,.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y1 + 4); ctx.lineTo(x3 + side * 0.4, y3 - 3); ctx.stroke();
  }
  // 脚踝
  taper2(x3, y3 - 1, x3, y3 + 3.2, 3.4, 3.2, shade(col.head, -0.04));
  drawShoe(x3, y3 + 4.4, side < 0 ? POSE.lfa : POSE.rfa, col.shoe, 0.96, 1);
}

/* 正面躯干：胸略宽、腰收、下摆微张。 */
function torsoShapeFront(wTop, wWaist, wHem, top, bot){
  var mid = (top + bot) * 0.5;
  ctx.beginPath();
  ctx.moveTo(-wHem, bot);
  ctx.quadraticCurveTo(-wWaist * 1.04, mid, -wTop, top + 8);
  ctx.quadraticCurveTo(-wTop * 0.88, top - 2.6, -wTop * 0.40, top - 2.0);
  ctx.quadraticCurveTo(0, top - 4.0, wTop * 0.40, top - 2.0);
  ctx.quadraticCurveTo(wTop * 0.88, top - 2.6, wTop, top + 8);
  ctx.quadraticCurveTo(wWaist * 1.04, mid, wHem, bot);
  ctx.quadraticCurveTo(0, bot + 4.0, -wHem, bot);
  ctx.closePath();
}
function fillTorsoFront(wTop, wWaist, wHem, top, bot, col){
  ctx.fillStyle = shade(col, -0.40);
  torsoShapeFront(wTop, wWaist, wHem, top, bot); ctx.fill();
  ctx.save();
  ctx.translate(-2.0, -1.8);
  ctx.fillStyle = col;
  torsoShapeFront(wTop * 0.94, wWaist * 0.96, wHem * 0.95, top + 1.4, bot - 0.8); ctx.fill();
  ctx.restore();
}

function drawTorsoFront(F){
  var col = F.col, id = F.id;
  var top = RB.SH + 4, bot = RB.HIP + 1;
  var wTop = 14.6, wWaist = 10.8, wHem = 12.4;
  if (id === 'bangbang'){ wTop = 16.0; wWaist = 12.2; wHem = 13.8; bot += 1.5; }
  else if (id === 'longwu'){ wTop = 15.2; wHem = 13.0; }
  else if (id === 'cq'){ bot = RB.HIP - 8; }

  // 胸口的起伏：一层很淡的亮面，比任何线条都管用
  fillTorsoFront(wTop, wWaist, wHem, top, bot, col.top);
  ctx.fillStyle = 'rgba(255,250,236,.10)';
  ctx.beginPath();
  ctx.ellipse(-4.6, top + 16, 6.4, 8.0, -0.16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.10)';
  ctx.beginPath();
  ctx.ellipse(7.2, top + 22, 5.2, 9.0, 0.10, 0, Math.PI * 2); ctx.fill();
  // 下摆的暗边
  ctx.fillStyle = 'rgba(0,0,0,.12)';
  rr(-wHem + 1.4, bot - 3.6, wHem * 2 - 2.8, 4.6, 2.2); ctx.fill();

  // 腋下的环境光遮蔽：白袖子贴着白衣服时，全靠这两道暗把手臂分出来
  ctx.fillStyle = 'rgba(0,0,0,.07)';
  ctx.beginPath();
  ctx.ellipse(-wTop + 3.2, top + 21, 2.6, 11.0, 0.05, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.ellipse(wTop - 3.2, top + 21, 2.6, 11.0, -0.05, 0, Math.PI * 2); ctx.fill();

  if (id === 'cq')        torsoCqFront(F, top, bot);
  else if (id === 'bangbang') torsoBangFront(F, top, bot, wHem);
  else if (id === 'huoguo')   torsoHuoguoFront(F, top, bot);
  else if (id === 'bianlian') torsoOperaFront(F, top, bot, wTop, wHem);
  else if (id === 'banhua')   torsoPrintFront(F, top, bot, wHem);
  else if (id === 'longwu')   torsoDragonFront(F, top, bot, wHem);
  else                        torsoSilkFront(F, top, bot);
}

/* 重庆妹儿：背心的 U 领 + 牛仔裤的扣子与前缝 */
function torsoCqFront(F, top, bot){
  var col = F.col;
  ctx.fillStyle = shade(col.head, 0.02);
  ctx.beginPath();
  ctx.moveTo(-8.4, top + 1);
  ctx.quadraticCurveTo(0, top + 14, 8.4, top + 1);
  ctx.quadraticCurveTo(0, top - 2.6, -8.4, top + 1);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.18)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-8.4, top + 1);
  ctx.quadraticCurveTo(0, top + 14, 8.4, top + 1);
  ctx.stroke();
  // 肩带
  ctx.strokeStyle = 'rgba(255,252,242,.60)';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-9.6, top + 0.5); ctx.lineTo(-11.4, top + 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9.6, top + 0.5); ctx.lineTo(11.4, top + 7); ctx.stroke();
  // 牛仔裤：腰头 + 铜扣 + 前缝
  var wb = bot - 2;
  ctx.fillStyle = shade(col.pants, -0.20);
  rr(-12.4, wb, 24.8, 11, 3); ctx.fill();
  ctx.fillStyle = col.pants;
  rr(-11.8, wb + 0.8, 23.6, 9.4, 3); ctx.fill();
  ctx.fillStyle = '#E8D8A8';
  ctx.beginPath(); ctx.arc(0.6, wb + 3.0, 1.7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.30)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0.6, wb + 5.0); ctx.lineTo(1.8, wb + 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12.0, wb + 3.0); ctx.lineTo(12.0, wb + 3.0); ctx.stroke();
}

/* 山城棒棒：交领 + 一排布扣 + 腰上的草绳 */
function torsoBangFront(F, top, bot, wHem){
  var col = F.col;
  ctx.fillStyle = shade(col.top, 0.08);
  ctx.beginPath();
  ctx.moveTo(-8.0, top - 1.5);
  ctx.quadraticCurveTo(2, top + 8, 9.2, top + 20);
  ctx.lineTo(2.0, bot - 6);
  ctx.lineTo(-8.0, top + 8);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.20)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-8.0, top - 1.5);
  ctx.quadraticCurveTo(2, top + 8, 9.2, top + 20);
  ctx.stroke();
  // 布扣：沿着交领斜排
  ctx.fillStyle = '#6E6250';
  for (var i = 0; i < 3; i++){
    ctx.beginPath(); ctx.arc(2.6 + i * 2.4, top + 8 + i * 5.2, 1.5, 0, Math.PI * 2); ctx.fill();
  }
  // 草绳腰带
  ctx.strokeStyle = '#8A7048';
  ctx.lineWidth = 3.0;
  ctx.beginPath(); ctx.moveTo(-wHem + 1, bot - 12); ctx.lineTo(wHem - 1, bot - 14); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-wHem + 2, bot - 9.4); ctx.lineTo(wHem - 2, bot - 11.4); ctx.stroke();
}

/* 火锅师傅：双排扣白厨衣 + 围裙 + 红领巾 */
function torsoHuoguoFront(F, top, bot){
  // 红领巾：一个饱满的三角，是这套皮肤唯一的暖色，必须够大
  ctx.fillStyle = '#C23A24';
  ctx.beginPath();
  ctx.moveTo(-6.6, top - 1.0);
  ctx.quadraticCurveTo(0, top + 4.6, 6.6, top - 1.0);
  ctx.lineTo(1.6, top + 11.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath();
  ctx.moveTo(1.6, top + 11.4); ctx.lineTo(6.6, top - 1.0); ctx.lineTo(2.4, top - 0.4);
  ctx.closePath(); ctx.fill();
  // 衣襟上的双排扣（在围裙上方还露着两对）
  ctx.fillStyle = 'rgba(60,50,40,.55)';
  for (var i = 0; i < 2; i++){
    ctx.beginPath(); ctx.arc(-3.2, top + 14 + i * 6.4, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.4, top + 14 + i * 6.4, 1.5, 0, Math.PI * 2); ctx.fill();
  }
  // 围裙：比白衣再亮一档，四周压一道暖灰边——白压白靠的是亮度差和边线
  ctx.fillStyle = '#FFFDF6';
  ctx.beginPath();
  ctx.moveTo(-8.8, top + 22);
  ctx.lineTo(8.8, top + 22);
  ctx.lineTo(10.6, bot + 2.5);
  ctx.lineTo(-10.6, bot + 2.5);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(126,108,82,.45)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  // 围裙背后的两根背带
  ctx.strokeStyle = '#F2ECDC';
  ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(-7.6, top + 22); ctx.lineTo(-6.2, top + 3.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7.6, top + 22); ctx.lineTo(6.2, top + 3.5); ctx.stroke();
  // 围裙口袋
  ctx.strokeStyle = 'rgba(126,108,82,.32)';
  ctx.lineWidth = 1.2;
  rr(-6.6, top + 30, 13.2, 8.4, 1.6); ctx.stroke();
  // 腰结
  ctx.fillStyle = '#EFE9DC';
  ctx.beginPath(); ctx.ellipse(-4.2, bot - 6, 4.4, 2.8, -0.35, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4.2, bot - 6, 4.4, 2.8, 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#D8D0BC';
  ctx.beginPath(); ctx.arc(0, bot - 6, 2.2, 0, Math.PI * 2); ctx.fill();
}

/* 川剧变脸：云肩 + 胸前的团花 + 金滚边 */
function torsoOperaFront(F, top, bot, wTop, wHem){
  // 云肩：从颈侧铺到肩头，下缘三个云头——整片压着，才有"肩"的重量
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = sd < 0 ? '#9A2A1A' : '#B03222';
    ctx.beginPath();
    ctx.moveTo(sd * 1.6, top - 1.2);
    ctx.quadraticCurveTo(sd * 11, top + 0.4, sd * (wTop - 0.4), top + 9.0);
    ctx.quadraticCurveTo(sd * (wTop - 3.4), top + 16.4, sd * 10.2, top + 13.4);
    ctx.quadraticCurveTo(sd * 8.4, top + 18.8, sd * 6.0, top + 14.2);
    ctx.quadraticCurveTo(sd * 4.4, top + 18.4, sd * 1.6, top + 12.8);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,200,96,.72)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // 前襟的金滚边
  ctx.strokeStyle = 'rgba(240,200,96,.62)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, top + 8);
  ctx.lineTo(1.0, bot);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-wHem + 1.2, bot - 1.5);
  ctx.lineTo(-wHem + 1.2, top + 16);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(wHem - 1.2, bot - 1.5);
  ctx.lineTo(wHem - 1.2, top + 16);
  ctx.stroke();
  // 胸前的团花
  var cy = top + 24;
  ctx.strokeStyle = 'rgba(240,200,96,.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(0, cy, 6.4, 0, Math.PI * 2); ctx.stroke();
  for (var k = 0; k < 6; k++){
    var a = k / 6 * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 4.2, cy + Math.sin(a) * 4.2, 1.9, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#C8341F';
  ctx.beginPath(); ctx.arc(0, cy, 2.0, 0, Math.PI * 2); ctx.fill();
}

/* 綦江版画：黑白大块，刀口白线 */
function torsoPrintFront(F, top, bot, wHem){
  // 两块大黑面：左边一整片、右边一小片，中间留一道白——版画的对比要狠
  ctx.fillStyle = '#1E1C1A';
  ctx.beginPath();
  ctx.moveTo(-wHem + 1, top + 8);
  ctx.lineTo(-wHem + 1, bot);
  ctx.lineTo(-1.2, bot);
  ctx.lineTo(-5.4, top + 13);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(wHem - 1, top + 20);
  ctx.lineTo(wHem - 1, bot);
  ctx.lineTo(3.4, bot);
  ctx.lineTo(6.6, top + 26);
  ctx.closePath(); ctx.fill();
  // 刀口白线：顺着黑块的边再切几刀
  ctx.strokeStyle = 'rgba(242,239,230,.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-wHem + 4.4, top + 14); ctx.lineTo(-3.4, bot - 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(wHem - 4.2, top + 25); ctx.lineTo(5.0, bot - 6); ctx.stroke();
  // 木纹排线
  ctx.strokeStyle = 'rgba(242,239,230,.55)';
  ctx.lineWidth = 1;
  for (var i = 0; i < 3; i++){
    var yy = top + 26 + i * 8;
    ctx.beginPath(); ctx.moveTo(-wHem + 3, yy); ctx.lineTo(-wHem + 9, yy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wHem - 9, yy + 3); ctx.lineTo(wHem - 3, yy + 3); ctx.stroke();
  }
}

/* 铜梁龙火：龙鳞 + 腰封 + 金边 */
function torsoDragonFront(F, top, bot, wHem){
  ctx.strokeStyle = 'rgba(240,200,96,.50)';
  ctx.lineWidth = 1.4;
  for (var row = 0; row < 2; row++){
    var yy = top + 13 + row * 9;
    for (var i = -2; i <= 2; i++){
      var xx = i * 6.8 + (row % 2 ? 3.4 : 0);
      if (Math.abs(xx) > wHem - 3) continue;
      ctx.beginPath();
      ctx.arc(xx, yy, 3.6, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    }
  }
  // 腰封
  ctx.fillStyle = '#3A1A12';
  rr(-wHem + 1, bot - 9, wHem * 2 - 2, 8, 2.4); ctx.fill();
  ctx.strokeStyle = 'rgba(240,200,96,.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(-wHem + 2, bot - 5.4); ctx.lineTo(wHem - 2, bot - 5.4); ctx.stroke();
  // 腰封上的结
  ctx.fillStyle = '#F0C860';
  ctx.beginPath(); ctx.ellipse(-2.0, bot - 5.0, 3.2, 2.2, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(2.0, bot - 5.0, 3.2, 2.2, 0.3, 0, Math.PI * 2); ctx.fill();
}

/* 蜀绣行头：立领盘扣 + 胸前的缠枝牡丹 */
function torsoSilkFront(F, top, bot){
  // 立领
  ctx.fillStyle = shade('#3E6E5E', 0.12);
  ctx.beginPath();
  ctx.moveTo(-7.4, top + 2);
  ctx.quadraticCurveTo(0, top + 6.0, 7.4, top + 2);
  ctx.lineTo(7.4, top - 3.6);
  ctx.quadraticCurveTo(0, top + 0.6, -7.4, top - 3.6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,216,138,.72)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // 盘扣：三对
  for (var i = 0; i < 3; i++){
    var yy = top + 6 + i * 9;
    ctx.strokeStyle = 'rgba(240,216,138,.80)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(-2.6, yy, 1.9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(2.6, yy, 1.9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.8, yy); ctx.lineTo(0.8, yy); ctx.stroke();
  }
  // 缠枝牡丹：一枝藤、三片叶、胸前一朵花
  ctx.strokeStyle = 'rgba(240,216,138,.58)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-9.0, top + 16);
  ctx.quadraticCurveTo(-2, top + 24, 2, bot - 14);
  ctx.stroke();
  ctx.fillStyle = 'rgba(240,216,138,.5)';
  for (var k = 0; k < 3; k++){
    ctx.beginPath();
    ctx.ellipse(-5.4 + k * 3.6, top + 22 + k * 7, 2.3, 1.1, -0.5 + k * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // 胸前的牡丹
  var py = top + 27;
  ctx.fillStyle = 'rgba(232,106,154,.70)';
  for (var p = 0; p < 6; p++){
    var a = p / 6 * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * 3.4, py + Math.sin(a) * 3.4, 2.2, 1.5, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(240,216,138,.9)';
  ctx.beginPath(); ctx.arc(0, py, 1.6, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- 正面：头与脸 ---------------- */
function drawCollarFront(F){
  var col = F.col, id = F.id, y = RB.SH + 2;
  if (id === 'cq') return;                    // 背心没有领子，只有领口
  if (id === 'shuxiu' || id === 'bianlian') return;  // 立领/云肩在躯干里画
  if (id === 'banhua'){
    // 版画的领子就是一刀黑
    ctx.fillStyle = '#1E1C1A';
    ctx.beginPath();
    ctx.moveTo(-7.8, y + 2);
    ctx.quadraticCurveTo(0, y + 9, 7.8, y + 2);
    ctx.lineTo(7.8, y - 3.2);
    ctx.quadraticCurveTo(0, y + 4.2, -7.8, y - 3.2);
    ctx.closePath(); ctx.fill();
    return;
  }
  ctx.fillStyle = shade(col.top, -0.12);
  ctx.beginPath();
  ctx.moveTo(-7.8, y + 2);
  ctx.quadraticCurveTo(0, y + 9, 7.8, y + 2);
  ctx.lineTo(7.8, y - 3.2);
  ctx.quadraticCurveTo(0, y + 3.6, -7.8, y - 3.2);
  ctx.closePath(); ctx.fill();
}

function drawFace(F, hx, hy, R){
  var eyeY = hy + 1.6;
  // 眉
  ctx.strokeStyle = 'rgba(56,42,34,.82)';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hx - 8.6, eyeY - 5.2); ctx.quadraticCurveTo(hx - 5.6, eyeY - 6.6, hx - 2.8, eyeY - 5.0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(hx + 8.6, eyeY - 5.2); ctx.quadraticCurveTo(hx + 5.6, eyeY - 6.6, hx + 2.8, eyeY - 5.0); ctx.stroke();
  // 眼白
  ctx.fillStyle = 'rgba(252,248,240,.96)';
  ctx.beginPath(); ctx.ellipse(hx - 5.4, eyeY, 3.1, 3.7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx + 5.4, eyeY, 3.1, 3.7, 0, 0, Math.PI * 2); ctx.fill();
  // 瞳
  ctx.fillStyle = '#2A2320';
  ctx.beginPath(); ctx.arc(hx - 5.2, eyeY + 0.4, 1.95, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx + 5.6, eyeY + 0.4, 1.95, 0, Math.PI * 2); ctx.fill();
  // 眼睛里的一点光：小尺寸下全靠这一颗点住
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.beginPath(); ctx.arc(hx - 5.8, eyeY - 0.4, 0.85, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx + 5.0, eyeY - 0.4, 0.85, 0, Math.PI * 2); ctx.fill();
  // 鼻
  ctx.strokeStyle = 'rgba(140,92,68,.36)';
  ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.moveTo(hx + 0.6, eyeY + 3.0); ctx.quadraticCurveTo(hx + 1.2, eyeY + 4.8, hx - 0.4, eyeY + 5.2); ctx.stroke();
  // 嘴：微微上扬
  ctx.strokeStyle = '#A04A38';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(hx - 2.8, hy + 7.6);
  ctx.quadraticCurveTo(hx, hy + 9.6, hx + 2.8, hy + 7.6);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // 腮红
  ctx.fillStyle = 'rgba(214,110,86,.18)';
  ctx.beginPath(); ctx.ellipse(hx - 8.2, hy + 4.6, 2.8, 1.9, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx + 8.2, hy + 4.6, 2.8, 1.9, -0.2, 0, Math.PI * 2); ctx.fill();
}

function drawHeadFront(F){
  var col = F.col, hair = col.hair || '#2F2A26';
  var hx = POSE.headX, hy = RB.HEAD + POSE.headY, R = RB.HEAD_R;
  var id = F.id;

  // 脖子 + 下颌影
  taper2(0, RB.SH + 2, hx * 0.5, hy + 11, 6.4, 5.6, shade(col.head, -0.08));
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.beginPath(); ctx.ellipse(hx, hy + 10.6, 5.0, 2.4, 0, 0, Math.PI * 2); ctx.fill();
  drawCollarFront(F);

  // 后脑的头发
  ctx.fillStyle = shade(hair, -0.34);
  ctx.beginPath(); ctx.ellipse(hx, hy - 0.6, R + 1.4, R + 1.0, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath(); ctx.ellipse(hx - 0.6, hy - 1.2, R + 0.2, R - 0.4, 0, 0, Math.PI * 2); ctx.fill();

  // 脸
  ctx.fillStyle = shade(col.head, -0.16);
  ctx.beginPath(); ctx.ellipse(hx, hy + 1.4, R - 0.8, R - 0.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col.head;
  ctx.beginPath(); ctx.ellipse(hx - 0.5, hy + 0.8, R - 1.8, R - 1.4, 0, 0, Math.PI * 2); ctx.fill();
  // 右脸压暗、左上受光
  ctx.fillStyle = 'rgba(0,0,0,.06)';
  ctx.beginPath(); ctx.ellipse(hx + R * 0.52, hy + 2.6, R * 0.42, R * 0.66, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,246,228,.20)';
  ctx.beginPath(); ctx.ellipse(hx - R * 0.34, hy - R * 0.22, R * 0.34, R * 0.22, -0.5, 0, Math.PI * 2); ctx.fill();

  // 耳朵
  for (var sd = -1; sd <= 1; sd += 2){
    ctx.fillStyle = shade(col.head, -0.22);
    ctx.beginPath(); ctx.ellipse(hx + sd * (R - 1.2), hy + 2.8, 2.9, 4.2, sd * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(col.head, 0.02);
    ctx.beginPath(); ctx.ellipse(hx + sd * (R - 1.8), hy + 2.4, 1.7, 2.6, sd * 0.12, 0, Math.PI * 2); ctx.fill();
  }

  if (id === 'bianlian'){
    drawOperaFace(hx, hy + 1.2, R - 1.4, F.t);
  } else {
    drawFace(F, hx, hy, R);
  }
  drawHatFront(F, hx, hy, R);
}

/* 正面帽子：与背面同一顶，换个角度。 */
function drawHatFront(F, hx, hy, R){
  var col = F.col, id = F.id, hatCol = col.hat;

  if (id === 'cq'){
    // 红头巾：额头上一道弧带，左后方打结、两条飘尾往侧后甩
    ctx.fillStyle = hatCol || '#D8402A';
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.96, hy - R * 0.20);
    ctx.quadraticCurveTo(hx, hy - R * 0.64, hx + R * 0.96, hy - R * 0.20);
    ctx.lineTo(hx + R * 0.96, hy - R * 0.60);
    ctx.quadraticCurveTo(hx, hy - R * 1.04, hx - R * 0.96, hy - R * 0.60);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(240,217,138,.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.96, hy - R * 0.30);
    ctx.quadraticCurveTo(hx, hy - R * 0.74, hx + R * 0.96, hy - R * 0.30);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,220,.16)';
    ctx.beginPath(); ctx.ellipse(hx - R * 0.36, hy - R * 0.68, R * 0.30, R * 0.14, -0.24, 0, Math.PI * 2); ctx.fill();
    // 结
    ctx.fillStyle = shade(hatCol || '#D8402A', -0.20);
    ctx.beginPath(); ctx.ellipse(hx - R * 0.90, hy - R * 0.46, 3.2, 2.6, 0.5, 0, Math.PI * 2); ctx.fill();
    var sw = clothSway(F.t, F.speed, 0.9) * 4.2;
    ribbon(hx - R * 0.86, hy - R * 0.44, hx - R * 1.52 - sw * 0.5, hy + 1,
           hx - R * 1.34 - sw, hy + R * 0.86, 6.2, 3.2, hatCol || '#D8402A');
    return;
  }

  if (id === 'bangbang'){
    /* 草帽要压住"额头以上"，不能盖到眼睛——帽檐中心抬到眉线上方 0.62R，
     * 半径也收小一档：帽子是戴在头上的，不是套在脸上的。 */
    var brim = R + 7;
    var by = hy - R * 0.62;
    ctx.fillStyle = '#B2914F';
    ctx.beginPath(); ctx.ellipse(hx, by + 1.4, brim, brim * 0.40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C9A062';
    ctx.beginPath(); ctx.ellipse(hx, by, brim * 0.97, brim * 0.37, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,50,.30)';
    ctx.lineWidth = 1;
    for (var r = 1; r <= 3; r++){
      ctx.beginPath();
      ctx.ellipse(hx, by, brim * 0.95 * r / 3.2, brim * 0.36 * r / 3.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (var a = 0; a < 12; a++){
      var ang = a / 12 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(ang) * brim * 0.58, by + Math.sin(ang) * brim * 0.22);
      ctx.lineTo(hx + Math.cos(ang) * brim * 0.94, by + Math.sin(ang) * brim * 0.35);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(96,70,40,.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(hx, by + 0.6, brim, brim * 0.40, 0, 0, Math.PI * 2); ctx.stroke();
    // 圆顶
    ctx.fillStyle = '#D2AC6C';
    ctx.beginPath(); ctx.arc(hx, by - 1.0, R * 0.72, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,246,220,.22)';
    ctx.beginPath(); ctx.ellipse(hx - 4.0, by - R * 0.40, 4.2, 2.0, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7A5A34';
    rr(hx - R * 0.72, by - 3.4, R * 1.44, 3.4, 1.8); ctx.fill();
    // 帽檐投在额头上的影
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.beginPath(); ctx.ellipse(hx, by + R * 0.30, R * 0.78, R * 0.14, 0, 0, Math.PI); ctx.fill();
    return;
  }

  if (id === 'huoguo'){
    ctx.fillStyle = '#F3EFE4';
    rr(hx - R * 0.90, hy - R * 0.94, R * 1.80, R * 0.68, 3.4); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.fillRect(hx - R * 0.90, hy - R * 0.52, R * 1.80, 2);
    var tops = [[-R * 0.54, -R * 1.00], [R * 0.54, -R * 1.00], [0, -R * 1.12]];
    for (var q = 0; q < 3; q++){
      ctx.fillStyle = q === 2 ? '#FBF8F0' : '#EFEADF';
      ctx.beginPath();
      ctx.arc(hx + tops[q][0], hy + tops[q][1], R * 0.60, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.09)';
    ctx.lineWidth = 1;
    for (var p = -1; p <= 1; p++){
      ctx.beginPath();
      ctx.moveTo(hx + p * R * 0.46, hy - R * 0.82);
      ctx.quadraticCurveTo(hx + p * R * 0.62, hy - R * 1.22, hx + p * R * 0.30, hy - R * 1.54);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.42)';
    ctx.beginPath(); ctx.ellipse(hx - R * 0.42, hy - R * 1.20, R * 0.30, R * 0.18, -0.4, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (id === 'bianlian'){
    var sw3 = clothSway(F.t, F.speed * 1.15, 1.7) * 6;
    for (var sd2 = -1; sd2 <= 1; sd2 += 2){
      var x0 = hx + sd2 * R * 0.62, y0 = hy - R * 0.66;
      var tx = hx + sd2 * (R + 26) + sw3, ty = hy - R * 1.80;
      // 控制点朝外侧推，翎子才有弧；落在连线上就成直棍了
      var dx3 = tx - x0, dy3 = ty - y0;
      var ln3 = Math.sqrt(dx3 * dx3 + dy3 * dy3) || 1;
      var cx0 = (x0 + tx) * 0.5 + (-dy3 / ln3) * 12 * sd2;
      var cy0 = (y0 + ty) * 0.5 + (dx3 / ln3) * 12 * sd2;
      ribbon(x0, y0, cx0, cy0, tx, ty, 8.2, 2.2, '#2C5537');
      ribbon(x0 - 1.1, y0 - 0.6, cx0 - 1.1, cy0 - 0.6, tx - 1.1, ty - 0.6,
             4.4, 1.0, '#6EA463');
      ctx.strokeStyle = 'rgba(240,216,138,.62)';
      ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx0, cy0, tx, ty); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = '#F0C860';
      ctx.beginPath(); ctx.arc(x0, y0, 2.0, 0, Math.PI * 2); ctx.fill();
    }
    // 盔头：只盖到眉线以上，额头那簇火纹要留给脸谱
    var hb = hy - R * 0.64;
    ctx.fillStyle = '#8E1F12';
    ctx.beginPath(); ctx.arc(hx, hb, R * 0.99, Math.PI * 0.98, Math.PI * 2.02); ctx.fill();
    ctx.fillStyle = '#C8341F';
    ctx.beginPath(); ctx.arc(hx, hb - 2, R * 0.90, Math.PI, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#F0C860';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hx, hb, R * 0.94, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
    ctx.fillStyle = '#F0C860';
    for (var b = -1; b <= 1; b++){
      ctx.beginPath(); ctx.arc(hx + b * R * 0.46, hb - R * 0.10, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(hx, hb - R * 0.42, 2.6, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (id === 'banhua'){
    // 民俗帽：黑帽只压到眉上，短檐 + 白色菱形木刻纹
    var cb = hy - R * 0.58;
    ctx.fillStyle = '#1E1C1A';
    ctx.beginPath(); ctx.arc(hx, cb, R * 1.00, Math.PI * 0.98, Math.PI * 2.02); ctx.fill();
    rr(hx - R * 1.02, cb - 1.4, R * 2.04, 3.6, 1.6); ctx.fill();
    ctx.fillStyle = 'rgba(242,239,230,.88)';
    for (var d = -1; d <= 1; d++){
      var dx = hx + d * R * 0.54, dy = cb - R * 0.30;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 2.6); ctx.lineTo(dx + 2.4, dy);
      ctx.lineTo(dx, dy + 2.6); ctx.lineTo(dx - 2.4, dy);
      ctx.closePath(); ctx.fill();
    }
    // 帽檐影
    ctx.fillStyle = 'rgba(0,0,0,.12)';
    ctx.beginPath(); ctx.ellipse(hx, cb + 2.6, R * 0.80, R * 0.13, 0, 0, Math.PI); ctx.fill();
    return;
  }

  if (id === 'longwu'){
    ctx.fillStyle = '#8E1F12';
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.98, hy - R * 0.18);
    ctx.quadraticCurveTo(hx, hy - R * 0.68, hx + R * 0.98, hy - R * 0.18);
    ctx.lineTo(hx + R * 0.98, hy - R * 0.58);
    ctx.quadraticCurveTo(hx, hy - R * 1.06, hx - R * 0.98, hy - R * 0.58);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#F0C860';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx - R * 0.98, hy - R * 0.28);
    ctx.quadraticCurveTo(hx, hy - R * 0.78, hx + R * 0.98, hy - R * 0.28);
    ctx.stroke();
    var fl = Math.sin(F.t * 9) * 3;
    ctx.fillStyle = '#E8A03C';
    ctx.beginPath();
    ctx.moveTo(hx - 4.2, hy - R * 0.96);
    ctx.quadraticCurveTo(hx + fl, hy - R * 1.62, hx + 4.6, hy - R * 0.96);
    ctx.quadraticCurveTo(hx + 0.8, hy - R * 1.10, hx - 4.2, hy - R * 0.96);
    ctx.closePath(); ctx.fill();
    return;
  }

  // 蜀绣：发髻 + 银簪 + 小花 + 梳向两侧的刘海
  ctx.fillStyle = '#3A3230';
  ctx.beginPath(); ctx.arc(hx + 1, hy - R * 0.92, R * 0.46, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4A403C';
  ctx.beginPath(); ctx.arc(hx + 0.4, hy - R * 0.96, R * 0.37, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#CFC4AA';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(hx - 2.6, hy - R * 0.80);
  ctx.lineTo(hx + R * 0.92, hy - R * 1.06);
  ctx.stroke();
  ctx.fillStyle = '#9FD8C0';
  ctx.beginPath(); ctx.arc(hx + R * 0.94, hy - R * 1.08, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(232,106,154,.85)';
  for (var f2 = 0; f2 < 5; f2++){
    var fa2 = f2 / 5 * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(hx + Math.cos(fa2) * 3.0, hy - R * 1.02 + Math.sin(fa2) * 3.0, 1.9, 1.3, fa2, 0, Math.PI * 2);
    ctx.fill();
  }
  // 刘海：分向两侧的两片
  ctx.fillStyle = shade(col.hair || '#2F2A26', 0.10);
  for (var sd3 = -1; sd3 <= 1; sd3 += 2){
    ctx.beginPath();
    ctx.moveTo(hx + sd3 * 1.5, hy - R * 0.96);
    ctx.quadraticCurveTo(hx + sd3 * R * 0.90, hy - R * 0.78, hx + sd3 * R * 0.86, hy - R * 0.08);
    ctx.quadraticCurveTo(hx + sd3 * R * 0.48, hy - R * 0.56, hx + sd3 * 1.5, hy - R * 0.80);
    ctx.closePath(); ctx.fill();
  }
}

/* ---------------- 正面配件 ---------------- */
function drawPropsFront(F){
  var id = F.id;
  if (id === 'bangbang'){
    /* 竹棒横过胸口上方、往右上斜出——压得比下巴低，
     * 这样从正面看是"扛着"，而不是"一支箭穿过了脸"。 */
    var x0 = -38, y0 = RB.SH + 11, x1 = 31, y1 = RB.SH - 7;
    ctx.strokeStyle = '#6E4E34';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = '#9A7448';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(x0 + 2, y0 - 1.2); ctx.lineTo(x1 - 2, y1 - 1.2); ctx.stroke();
    ctx.lineCap = 'butt';
    // 左端挂筐
    ctx.strokeStyle = '#6A5236';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x0 + 4, y0); ctx.lineTo(x0 + 4, y0 + 13); ctx.stroke();
    ctx.fillStyle = '#9A6A3A';
    rr(x0 - 3, y0 + 13, 15, 13, 2); ctx.fill();
    ctx.fillStyle = '#B8451E';
    rr(x0 - 3, y0 + 13, 15, 3.4, 1.2); ctx.fill();
    // 挂脖毛巾
    ribbon(-6.5, RB.SH + 2, -11, -58, -8, -36, 8.4, 6.2, '#E6DCC2');
    ribbon(6.5, RB.SH + 2, 11, -58, 8, -36, 8.4, 6.2, '#DED3B8');
    return;
  }
  if (id === 'huoguo'){
    // 长柄汤勺：右手举起，勺头在前
    var hx = POSE.b3x - 1, hy = POSE.b3y - 1;
    var ex = hx + 7, ey = hy - 30;
    ctx.strokeStyle = '#7C766C';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,252,242,.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(hx + 1, hy); ctx.lineTo(ex + 1, ey); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#B8B2A4';
    ctx.beginPath(); ctx.ellipse(ex + 2, ey - 5, 5.0, 7.0, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#DAD4C6';
    ctx.beginPath(); ctx.ellipse(ex + 1.4, ey - 5.4, 3.6, 5.4, 0.2, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (id === 'shuxiu'){
    // 披帛：从左肩垂过胸前，再绕到右臂
    ribbon(-12.6, RB.SH + 3, -2, -48, 15.6, RB.SH + 24, 7.4, 5.2, 'rgba(226,150,172,.86)');
    ctx.strokeStyle = 'rgba(255,236,214,.36)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-12.2, RB.SH + 4);
    ctx.quadraticCurveTo(-2, -47, 15.0, RB.SH + 23);
    ctx.stroke();
  }
}

function drawFigureFront(F){
  drawClothBehind(F);
  drawLegFront(F, -1);
  drawLegFront(F, 1);
  drawArmBack(F, -1);
  drawTorsoFront(F);
  drawArmBack(F, 1);
  drawPropsFront(F);
  drawHeadFront(F);
}

/* ---------------- 滑铲的地面尘 ----------------
 * 尘只往下方两侧拖：往两侧平拖读作"地上画了两条横线"，
 * 往下方散开才读作"从人底下甩出去的"。 */
function drawSlideDust(S){
  ctx.lineCap = 'round';
  for (var i = 0; i < 3; i++){
    var dyy = -2 + i * 4.0;
    var dx0 = 19 + i * 3;
    var dlen = 12 + i * 12 + Math.abs(Math.sin(S.t * 11 + i)) * 9;
    ctx.strokeStyle = 'rgba(214,196,168,' + (0.25 - i * 0.06).toFixed(2) + ')';
    ctx.lineWidth = 2.5 - i * 0.5;
    ctx.beginPath(); ctx.moveTo(-dx0, dyy); ctx.lineTo(-dx0 - dlen * 0.55, dyy + dlen); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(dx0, dyy); ctx.lineTo(dx0 + dlen * 0.55, dyy + dlen); ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/* ============================================================
 * 商城里的行头与特效（全部程序化，没有一张图片）
 * ------------------------------------------------------------
 * 五件商品，每件都要"跑起来真的看得见"：
 *   辣椒斗篷 s_pepper  背上一串辣椒，随速度摆动
 *   蒸汽尾迹 t_steam   脚下留一串白汽，边跑边扩散
 *   火油尾迹 t_spark   脚下溅暖橙火星，往上飘
 *   锅气光环 g_aura    周身一圈金色呼吸环，近宝箱更亮
 *   开场灯河 f_lantern 起跑 1.5 秒，两侧升起一串灯笼
 *
 * 约定：游戏内一律跟在 FIG（脚底原点）附近画；
 * 商城预览走 drawGoodPreview，换个坐标系调同一批画法。
 * 所以"预览里长什么样，跑起来就是什么样"。
 * ============================================================ */

/* ---------------- 一根辣椒 ----------------
 * 上粗下尖、尾巴带一点弯。用的是锥形肢体那套 taper，
 * 所以暗底亮面自带，小尺寸下也立得住。 */
function drawChili(x, y, len, ang, col){
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  var bend = len * 0.18;
  taper3(0, 2, bend * 0.55, len * 0.55, bend, len, 2.3, 2.0, 0.7, col);
  // 高光：一道顺着身子的亮线，辣椒才有"油亮"的质感
  ctx.strokeStyle = 'rgba(255,222,180,.42)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-0.8, 3.5);
  ctx.quadraticCurveTo(bend * 0.5, len * 0.55, bend * 0.92, len - 2.4);
  ctx.stroke();
  // 蒂：一小截青绿，连着绳
  ctx.fillStyle = '#4E7A34';
  rr(-1.8, -3.8, 3.6, 5.2, 1.5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  rr(-1.3, -3.4, 1.2, 4, 0.6); ctx.fill();
  ctx.restore();
}

/* ---------------- 辣椒斗篷 ----------------
 * 一根麻绳横在肩胛骨上，三根辣椒从绳结上垂下来。
 * 摆动沿用龙火披风那套二阶阻尼（clothSway）：布永远比身体慢半拍，
 * 速度越快甩得越开——不然就是几根钉在背上的彩条。 */
var PEPPER_N = 3;

function drawPepperCape(F){
  var sway = clothSway(F.t, F.speed, 0.9);
  var topY = RB.SH + 6;                      // 绳横在肩胛骨那一线
  /* 麻绳：一道横过肩胛骨的浅弧。
   * 别做成"两头高、中间低"的深 V——那个形状在 108px 的人身上读出来是围嘴，
   * 不是挂辣椒的绳子。 */
  ctx.strokeStyle = '#A87F46';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-12, topY);
  ctx.quadraticCurveTo(sway * 2, topY + 5, 12, topY);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // 绳结：正中一颗，跟着摆动左右晃
  ctx.fillStyle = '#D8B478';
  ctx.beginPath(); ctx.arc(sway * 2, topY + 4, 3.0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(88,60,24,.6)';
  ctx.beginPath(); ctx.arc(sway * 2 + 1, topY + 4.5, 1.2, 0, Math.PI * 2); ctx.fill();

  /* 三根辣椒：中间一根长、两边两根短，之间留出空隙。
   * 五根挤在一起会糊成一坨红三角——在 108px 高的人身上，"分得开"
   * 比"数量多"更重要。clothSway 的摆幅能到 ±1.3 弧度，那是给披风的，
   * 这串是硬货，只取两成。 */
  var swing = clampv(sway * 0.16, -0.18, 0.18);
  for (var i = 0; i < PEPPER_N; i++){
    var k = i - 1;                                             // -1 / 0 / 1
    var bx = sway * 2 + k * 7.2;
    var by = topY + 5 - Math.abs(k) * 1.5;
    var len = 23 - Math.abs(k) * 5;
    var ang = swing + k * 0.14 + Math.sin(F.t * 5.5 + i) * 0.05;
    drawChili(bx, by, len, ang, k === 0 ? '#D8401E' : '#B82A16');
  }
}

/* ---------------- 脚下的尾迹（粒子） ----------------
 * 两件都是最简单的粒子数组：位置、速度、生命、尺寸——没有任何贴图。
 * 数组挂在 S.trailFx 上，各封顶 30 个；一帧最多画 60 个圆，
 * 比一份渐变还便宜，跑满速也不掉帧。
 */
var TRAIL_MAX = 30;

function trailPs(S){
  if (!S.trailFx) S.trailFx = { steam: [], spark: [], t: -1, seed: 0, a1: 0, a2: 0 };
  return S.trailFx;
}

/* 每帧推进一次：先回收过期的，再按固定节奏补新的。
 * dt 用 S.t 的差算——paint 的签名不能改，绘制层也没有第二个时间源。
 * 重开一局 S.t 会归零，所以负的 dt 要当"换局"处理，顺手把粒子清干净。 */
function stepTrails(S){
  var F = trailPs(S);
  var dt = S.t - F.t;
  if (!(dt > 0) || dt > 0.2){
    if (S.t < F.t){ F.steam.length = 0; F.spark.length = 0; }
    dt = 0.016;
  }
  F.t = S.t;

  var g = S.goods || {};
  var live = (S.phase === 'play' || S.phase === 'countdown') && !S.zip;
  var cx = playerScreenX(S);
  var gy = P.GY;

  if (live && g.t_steam){
    F.a1 += dt;
    while (F.a1 >= 0.07){
      F.a1 -= 0.07;
      if (F.steam.length >= TRAIL_MAX) break;
      var r1 = hash(F.seed = (F.seed + 1) * 1.37);
      F.steam.push({
        x: cx + (r1 - 0.5) * 30, y: gy - 6,
        vx: (r1 - 0.5) * 18, vy: 30 + r1 * 18,   // 镜头往前跑，汽团往后（屏幕下方）退
        life: 0.85, max: 0.85, r: 3.2 + r1 * 2.8
      });
    }
  }
  if (live && g.t_spark){
    F.a2 += dt;
    while (F.a2 >= 0.035){
      F.a2 -= 0.035;
      if (F.spark.length >= TRAIL_MAX) break;
      var r2 = hash((F.seed = (F.seed + 1) * 1.37) + 7.7);
      F.spark.push({
        x: cx + (r2 - 0.5) * 24, y: gy - 3,
        vx: (r2 - 0.5) * 90, vy: -46 - r2 * 64,  // 溅起来先往上
        life: 0.55 + r2 * 0.25, max: 0.8, r: 1.3 + r2 * 1.3
      });
    }
  }

  var i, p;
  for (i = F.steam.length - 1; i >= 0; i--){
    p = F.steam[i];
    p.life -= dt;
    if (p.life <= 0){ F.steam.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.r += dt * 11;        // 边跑边扩散
  }
  for (i = F.spark.length - 1; i >= 0; i--){
    p = F.spark[i];
    p.life -= dt;
    if (p.life <= 0){ F.spark.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 150 * dt;      // 上飘之后被重力带下来，弧线才像火星
    p.vx *= 0.97;
  }
}

function drawTrails(S){
  var F = S.trailFx;
  if (!F) return;
  var i, p, k;
  // 蒸汽：淡白团，越老越大越淡
  for (i = 0; i < F.steam.length; i++){
    p = F.steam[i];
    k = p.life / p.max;
    ctx.fillStyle = 'rgba(240,242,238,' + (0.40 * k * k).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  // 火星：暖橙小点，衰减比蒸汽快
  for (i = 0; i < F.spark.length; i++){
    p = F.spark[i];
    k = p.life / p.max;
    ctx.fillStyle = 'rgba(255,' + Math.round(110 + 80 * k) + ',44,' + (0.92 * k).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.5 + k * 0.55), 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------------- 锅气光环 ----------------
 * 它不给任何数值，只做一件事：把"前面有箱子"提前三秒告诉眼睛。
 * 平常是一圈很淡的呼吸金环，靠得越近越亮越宽。 */
function chestNear(S){
  var best = 0;
  for (var i = 0; i < S.chests.length; i++){
    var c = S.chests[i];
    if (c.got) continue;
    var dz = c.wx - S.worldX;
    if (dz < -40) continue;
    var k = 1 - Math.min(1, dz / 700);
    if (k > best) best = k;
  }
  return best;
}

function drawWokAura(S, cx, feetY){
  var near = chestNear(S);
  var pul = 0.5 + Math.sin(S.t * 2.6) * 0.5;
  var cy = feetY - 52;
  var rx = 34 + near * 6 + pul * 2.5;
  var ry = 50 + near * 6 + pul * 3;
  var a = 0.13 + near * 0.42 + pul * 0.09;

  var g = ctx.createRadialGradient(cx, cy, 10, cx, cy, ry * 1.2);
  g.addColorStop(0, 'rgba(255,214,124,' + (0.06 + near * 0.12).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.16, ry * 1.16, 0, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = 'rgba(255,228,152,' + a.toFixed(3) + ')';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();

  // 里圈：三段绕着人转的短弧，读作"锅气在转"，比一圈死环像活的
  ctx.strokeStyle = 'rgba(255,206,110,' + (a * 0.62).toFixed(3) + ')';
  ctx.lineWidth = 1.6;
  for (var i = 0; i < 3; i++){
    var a0 = S.t * 1.1 + i * (Math.PI * 2 / 3);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.82, ry * 0.82, 0, a0, a0 + 1.15);
    ctx.stroke();
  }
}

/* ---------------- 开场灯河 ----------------
 * 起跑后 1.5 秒内，从屏幕两侧升起一串红灯笼，飘上去散掉。
 * 位置全部由 S.t 推出来——不占粒子数组、不累积、重开一局自动归零。 */
var LANTERN_T = 1.5, LANTERN_N = 12;

function drawLantern(x, y, s, a){
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = clampv(a, 0, 1);
  ctx.translate(x, y);
  ctx.scale(s, s);

  var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  g.addColorStop(0, 'rgba(255,152,72,.40)');
  g.addColorStop(1, 'rgba(255,110,40,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#C8321E';
  ctx.beginPath(); ctx.ellipse(0, 0, 8.6, 10.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,198,124,.5)';
  ctx.beginPath(); ctx.ellipse(-2.3, -2.2, 3.2, 4.4, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#E8C060';
  rr(-4, -13, 8, 3.2, 1.2); ctx.fill();
  rr(-4, 9.6, 8, 3.2, 1.2); ctx.fill();

  ctx.strokeStyle = 'rgba(232,192,96,.78)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, 12.6); ctx.lineTo(0, 18.5); ctx.stroke();
  ctx.restore();
}

function drawLanternRiver(S){
  if (!S.goods || !S.goods.f_lantern) return;
  if (S.t > LANTERN_T) return;
  for (var i = 0; i < LANTERN_N; i++){
    var left = (i % 2) === 0;
    var k = Math.floor(i / 2);                          // 同侧第几盏（依次升起）
    var t0 = k * 0.09 + hash(i * 3.1) * 0.06;
    var lt = S.t - t0;
    if (lt <= 0) continue;
    var p = Math.min(1, lt / (LANTERN_T - 0.25));       // 0 刚出 → 1 散尽
    /* 贴着屏幕两边往上飘，越往上越靠边：两侧的灯笼是"挂"在那里的，
     * 不是从画面中间飞出去的（第一版往外飘，0.5 秒就跑出画面了）。 */
    var edge = 20 + hash(i * 7.7) * 44;
    var x = (left ? edge : P.W - edge) + (left ? -8 : 8) * p;
    var y = P.H + 12 - p * (310 + hash(i * 11.3) * 130);
    var a = Math.min(1, p * 6) * (1 - Math.max(0, (p - 0.55) / 0.45));
    drawLantern(x + Math.sin(lt * 4 + i) * 5, y, 0.85 + hash(i * 5.9) * 0.65, a);
  }
}

/* ---------------- 商城预览用的小模型 ----------------
 * 和上面是同一批画法，只是换成"摆在卡片里"的坐标与尺寸。
 * 卡片里那枚小模型必须能代表跑动里看到的东西，否则买了会失望。 */
function drawGoodPreview(kind, x, y, s, t){
  var i, p, k;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  if (kind === 'pepper'){
    ctx.scale(1.22, 1.22);                 // 卡片里那串辣椒要撑得起来
    var sway = Math.sin(t * 2.2) * 0.20;
    ctx.strokeStyle = '#B08A50';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-25, -24);
    ctx.quadraticCurveTo(0, -15, 25, -24);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#D8B478';
    ctx.beginPath(); ctx.arc(0, -16, 2.8, 0, Math.PI * 2); ctx.fill();
    for (i = 0; i < 4; i++){
      k = (i - 1.5) / 1.5;
      drawChili(k * 13.5, -17 + Math.abs(k) * 3, 27 - Math.abs(k) * 5,
                sway + k * 0.14, (i % 2) ? '#B82A16' : '#D8401E');
    }
  } else if (kind === 'steam'){
    /* 卡片里给软边（每帧只有 7 个渐变，商城是静态界面，花得起）；
     * 跑动中那 20 个汽团仍是纯圆——一帧 20 个渐变就真的会掉帧了。 */
    for (i = 0; i < 7; i++){
      p = i / 6;
      var spr = 5 + p * 11;
      var spx = 26 - p * 54 + Math.sin(t * 2 + i * 0.8) * 2.4;
      var spy = 9 - p * 13;
      var sg2 = ctx.createRadialGradient(spx, spy, 1, spx, spy, spr);
      sg2.addColorStop(0, 'rgba(242,244,240,' + (0.44 * (1 - p * 0.8)).toFixed(3) + ')');
      sg2.addColorStop(0.62, 'rgba(230,234,230,' + (0.17 * (1 - p * 0.8)).toFixed(3) + ')');
      sg2.addColorStop(1, 'rgba(226,230,226,0)');
      ctx.fillStyle = sg2;
      ctx.beginPath(); ctx.arc(spx, spy, spr, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'spark'){
    for (i = 0; i < 15; i++){
      p = i / 14;
      var sx = 28 - p * 56 + Math.sin(t * 5.5 + i * 1.7) * 3.2;
      var sy = 12 - p * 26 - Math.abs(Math.sin(t * 4.5 + i)) * 7;
      ctx.fillStyle = 'rgba(255,' + Math.round(132 + 96 * (1 - p)) + ',58,'
                      + (0.92 * (1 - p * 0.78)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(sx, sy, 2.8 - p * 1.5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'aura'){
    var pul = 0.5 + Math.sin(t * 2.6) * 0.5;
    var rx = 20 + pul * 2, ry = 27 + pul * 2;
    var g2 = ctx.createRadialGradient(0, 0, 3, 0, 0, ry * 1.25);
    g2.addColorStop(0, 'rgba(255,214,124,.20)');
    g2.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 1.2, ry * 1.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,228,152,' + (0.42 + pul * 0.34).toFixed(3) + ')';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,204,110,.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.74, ry * 0.74, 0, 0, Math.PI * 2); ctx.stroke();
    // 三段绕着转的短弧：和跑动里那圈锅气是同一套画法
    ctx.strokeStyle = 'rgba(255,206,110,.5)';
    ctx.lineWidth = 1.5;
    for (i = 0; i < 3; i++){
      var aa = t * 1.1 + i * (Math.PI * 2 / 3);
      ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.82, ry * 0.82, 0, aa, aa + 1.15); ctx.stroke();
    }
    // 环里一点锅气：两缕淡金烟
    ctx.strokeStyle = 'rgba(255,220,150,.4)';
    ctx.lineWidth = 1.6;
    for (i = 0; i < 2; i++){
      ctx.beginPath();
      ctx.moveTo(-5 + i * 10, 12);
      ctx.quadraticCurveTo(-9 + i * 12 + Math.sin(t * 2 + i) * 3, 0, -4 + i * 9, -12);
      ctx.stroke();
    }
  } else if (kind === 'lantern'){
    drawLantern(-19, 13, 1.05, 0.96);
    drawLantern(5, -11, 0.82, 0.92);
    drawLantern(23, 15, 0.66, 0.84);
    ctx.strokeStyle = 'rgba(232,192,96,.4)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-30, -26); ctx.quadraticCurveTo(0, -20, 30, -26);
    ctx.stroke();
  }

  ctx.restore();
}

/* ---------------- 玩家入口 ----------------
 * 状态机给什么就画什么：跑、跳、空翻、滑铲、挂索。
 * 碰撞与物理一律不在这里算——这里只把 S 读成"姿态 + 布料滞后"。 */
function drawRunner(S, skinOverride, atCx, isMate){
  var skin = skinOverride || S.skin || D.skinById('cq');
  var sliding = !!S.sliding;
  var hanging = !!S.zip;
  // 队友的模型只带 py/vy，没有 onGround；按离地高度兜底，
  // 免得队友明明在跑却一直摆着空中的姿势。
  var air = S.onGround === true ? false
          : (S.onGround === false ? true : (S.py < P.GY - 2));
  var jumpH = P.GY - S.py;
  var feetY = P.GY - jumpH * 0.94;
  /* drawRunnerAt 已经把人挪到那条道上了，这里再按 playerScreenX 叠一次车道偏移
     就会偏移两倍——"你"的名牌、队友绳、脚下的影子全都会和对不上。
     所以由调用方把锚点 x 传进来，没传才走默认。 */
  var cx = (atCx === undefined) ? playerScreenX(S) : atCx;

  // 影子：跳得越高越小越淡
  var shk = Math.max(0.35, 1 - jumpH / 260);
  ctx.fillStyle = 'rgba(0,0,0,' + (0.30 * shk).toFixed(3) + ')';
  ctx.beginPath();
  ctx.ellipse(cx, P.GY + 8, 26 * shk + 10, 7 * shk + 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // 状态光环：面具无敌（金）/ 龙灯冲刺（青）
  if (S.shieldT > 0){
    ctx.strokeStyle = 'rgba(240,217,138,' + (0.4 + Math.sin(S.t * 6) * 0.15).toFixed(2) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, feetY - 52, 40, 58, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (S.dashT > 0){
    ctx.strokeStyle = 'rgba(126,224,184,.28)';
    ctx.lineWidth = 2;
    for (var sl = 0; sl < 3; sl++){
      var ly = feetY - 26 - sl * 24;
      var lw = 18 + hash(sl + Math.floor(S.t * 14)) * 24;
      ctx.beginPath(); ctx.moveTo(cx - 22 - lw, ly); ctx.lineTo(cx - 20, ly); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 20, ly); ctx.lineTo(cx + 22 + lw, ly); ctx.stroke();
    }
  }

  // 这一帧在画谁
  FIG.skin = skin;
  FIG.col = skin.colors;
  FIG.ex = skin.extra || {};
  FIG.id = skinKeyOf(skin);
  FIG.fit = FITS[FIG.id] || FITS.cq;
  FIG.t = S.t;
  FIG.speed = S.speed || 0;
  FIG.slide = sliding;
  FIG.hang = hanging;
  FIG.air = air;
  FIG.front = false;
  FIG.jumpH = jumpH;
  FIG.goods = S.goods || null;      // 商城买的行头：斗篷在 drawClothBehind 里用

  poseRun(S, air, hanging);

  ctx.save();
  ctx.translate(cx, feetY);

  if (sliding){
    drawSlideDust(S);
    ctx.rotate(-0.14);
    drawSlideBody(FIG);
  } else {
    var bob = Math.abs(Math.sin(FIG.ph)) * 2.2;
    ctx.translate(0, -bob);
    var lean = S.vy < -60 ? -4 : (S.vy > 60 ? 3 : 0);
    ctx.rotate(lean * 0.02);
    if (S.airFlip > 0 && S.onGround === false){
      ctx.translate(0, -46);
      ctx.rotate((1 - S.airFlip) * Math.PI * 2);
      ctx.translate(0, 46);
    }
    if (S.landT > 0 && S.onGround !== false && !hanging){
      var kSquash = Math.min(1, S.landT / 0.18);
      ctx.scale(1 + kSquash * 0.10, 1 - kSquash * 0.14);
    }
    var hipSway = Math.sin(FIG.ph) * 1.4;
    ctx.translate(hipSway, 0);
    drawFigureBack(FIG);
  }
  ctx.restore();

  // 锅气光环画在人之上：它是一圈套在身上的光，被身体挡住就不成立了
  // 队友不画——那是"你"买的行头，挂在别人身上会分不清谁是谁
  if (S.goods && S.goods.g_aura && !isMate) drawWokAura(S, cx, feetY);
}

/* ---------------- 第二个跑者 ----------------
 * 两个人的骨架是同一套——drawRunner 只认状态不认人，
 * 所以把 (屏幕中心, 地面) 用 translate+scale 挪到另一条道上就行。 */
function drawRunnerAt(S, skin, lane, dz, isMate){
  var k = pScale(dz);
  var gy = pGroundY(dz);
  var cx = P.W / 2 + laneOff(lane, dz);
  ctx.save();
  ctx.translate(cx, gy);
  ctx.scale(k, k);
  ctx.translate(-P.W / 2, -P.GY);
  drawRunner(S, skin, P.W / 2, isMate);
  ctx.restore();
}

/* 队友的画面状态：drawRunner 只读这几个字段，其余一律给中性值 */
function mateModel(S){
  var m = S.duo.mate;
  return {
    skin: D.skinById(m.skinId),
    sliding: m.sliding,
    py: m.py,
    vy: m.vy,
    t: S.t * 1.06 + 1.4,       // 相位错开一点，两个人不会像复制粘贴
    speed: S.speed,
    shieldT: 0,
    dashT: 0
  };
}

/* 队友的深度：夹在 -150..420 之间。
 * 超过这个范围只是绳子的账，画面上没必要把队友缩成一个点或者推出镜头。 */
function mateDz(S){
  var d = Math.max(-150, Math.min(420, S.duo.mate.wx - S.worldX));
  return d;
}

function drawMate(S){
  var d = S.duo;
  if (!d || !d.on) return;
  var m = d.mate;
  var dz = mateDz(S);
  drawRunnerAt(mateModel(S), null, ML, dz, true);

  var k = pScale(dz), gy = pGroundY(dz);
  var hx = P.W / 2 + laneOff(ML, dz);
  var hy = gy - (P.GY - m.py) * k - (P.P_H + 14) * k;

  // 名字牌：不标出来的话，玩家会以为那是自己的影子
  ctx.save();
  ctx.globalAlpha = 0.86;
  ctx.font = '600 11px ' + FONT;
  var tw = ctx.measureText(d.name).width;
  var w = tw + 20, h = 18;
  ctx.fillStyle = 'rgba(16,12,9,.62)';
  rr(hx - w / 2, hy - h, w, h, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(126,224,184,.5)';
  ctx.lineWidth = 1;
  rr(hx - w / 2, hy - h, w, h, 9); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#BFEBD8';
  ctx.fillText(d.name, hx, hy - 5);
  ctx.restore();

  // 挨烫提示：贴着队友头顶冒一句，比全屏 toast 准
  if (d.hitMsgT > 0){
    var a = Math.min(1, d.hitMsgT * 2.2);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '700 13px ' + FONT;
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.fillText('哎哟！', hx + 1, hy - h - 9);
    ctx.fillStyle = '#FF8A5C';
    ctx.fillText('哎哟！', hx, hy - h - 10);
    ctx.restore();
  }
}

/* 两人之间那根绳：松的时候垂下去，绷紧的时候拉直发亮。
 * 这是"组队"唯一的可视化——玩家不用读文字也知道队友是不是快跟丢了。 */
function drawRope(S){
  var d = S.duo;
  if (!d || !d.on) return;

  var dz = mateDz(S);
  var k = pScale(dz);
  var gy = pGroundY(dz);

  var ax = P.W / 2 + laneOff(PL, 0);
  var ay = S.py - 58;
  var bx = P.W / 2 + laneOff(ML, dz);
  var by = gy - (P.GY - d.mate.py) * k - 58 * k;

  var tension = Math.min(1, d.rope);
  var sag = 34 * (1 - tension);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + sag, bx, by);
  // 绷紧时变亮变粗，松的时候是一条暗淡的旧绳
  ctx.strokeStyle = tension > 0.92
    ? 'rgba(255,210,140,' + (0.55 + 0.35 * Math.sin(S.t * 16)).toFixed(2) + ')'
    : 'rgba(232,206,160,' + (0.30 + tension * 0.35).toFixed(2) + ')';
  ctx.lineWidth = 2.4 + tension * 1.6;
  ctx.stroke();

  // 绳上的小结：一眼看出这是根绳，不是一条装饰线
  ctx.strokeStyle = 'rgba(120,90,58,.8)';
  ctx.lineWidth = 2;
  for (var i = 1; i < 4; i++){
    var t = i / 4;
    var mx = (1-t)*(1-t)*ax + 2*(1-t)*t*((ax+bx)/2) + t*t*bx;
    var my = (1-t)*(1-t)*ay + 2*(1-t)*t*((ay+by)/2 + sag) + t*t*by;
    ctx.beginPath();
    ctx.arc(mx, my, 2.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------------- 起跑倒计时 ----------------
 * 三个数字，每秒换一个。数字缩着放、圆环同时收，读起来像裁判在数。
 * 这 3 秒玩家什么也做不了——画面上必须明确说清楚"还不能动"。
 */
function drawCountdown(S){
  var d = S.duo;
  if (!d || !d.on || S.phase !== 'countdown') return;

  var n = Math.max(1, Math.ceil(d.count));
  var frac = d.count - Math.floor(d.count);   // 这一秒里已经过去的比例 0 → 1

  var a = Math.min(1, frac * 5) * Math.min(1, (1 - frac) * 6 + 0.25);
  var scale = 1.35 - 0.35 * frac;

  ctx.save();
  ctx.fillStyle = 'rgba(12,9,7,.34)';
  ctx.fillRect(0, 0, P.W, P.H);
  ctx.globalAlpha = a;

  /* 倒计时数字挪到顶部（HUD 之下、地标门洞横匾之上）。
     原来压在画面正中，正好盖住门洞那块"洪崖洞"横匾，两行字叠成一团；
     圆环也不要了——环是 3px 的实线，横穿横匾一样会把字切碎。
     换成一层暖光晕 + 一圈暗描边，数字放到哪都干净。 */
  var cx = P.W / 2, cy = P.H * 0.275;

  var hg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 92);
  hg.addColorStop(0, 'rgba(255,206,110,.26)');
  hg.addColorStop(0.55, 'rgba(255,168,74,.11)');
  hg.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(cx, cy, 92, 0, Math.PI * 2); ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 ' + Math.round(78 * scale) + 'px ' + FONT;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(10,7,5,.70)';
  ctx.lineWidth = 11;
  ctx.strokeText(String(n), cx, cy);
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.fillText(String(n), cx + 2, cy + 2);
  ctx.fillStyle = '#F0D98A';
  ctx.fillText(String(n), cx, cy);
  ctx.textBaseline = 'alphabetic';

  ctx.restore();

  /* 只标"你"。队友头上的名字牌已经在那儿了，这里再写一遍会叠字。
     名字牌本身矮了几像素，所以"你"往上抬一点，两个人才像并排站着的两个人。 */
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '700 13px ' + FONT;
  ctx.fillStyle = 'rgba(244,239,228,.82)';
  ctx.fillText('你', P.W / 2 + laneOff(PL, 0), P.GY - 126);

  ctx.font = '600 12px ' + FONT;
  ctx.fillStyle = 'rgba(244,239,228,.55)';
  ctx.fillText('倒计时结束才准起跑', cx, P.H * 0.62);
  ctx.restore();
}

/* ---------------- 皮肤展示（商城 / 头像） ----------------
 * 和跑动共用同一份骨架与肢体函数，只把姿态换成站姿、视角换成正面。
 * 脚底落在局部 +56，所以 (x, y) 拿到的是"人物中段"，
 * 商城卡片里 y+82、开场胶囊里 0.30 倍缩放都能直接对位。 */
function drawSkinAvatar(skin, x, y, s){
  if (!skin) skin = D.skinById('cq');
  var id = skinKeyOf(skin);
  var tt = (typeof NOW === 'function' ? NOW() : 0) / 1000 + id.length * 1.7;

  FIG.skin = skin;
  FIG.col = skin.colors;
  FIG.ex = skin.extra || {};
  FIG.id = id;
  FIG.fit = FITS[id] || FITS.cq;
  FIG.t = tt;
  FIG.speed = 0;
  FIG.slide = false;
  FIG.hang = false;
  FIG.air = false;
  FIG.front = true;
  FIG.jumpH = 0;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(0, 52);
  // 卡片里再放大一点点：脚底不动，只是让人把展台占满
  ctx.scale(1.07, 1.07);
  poseFrontIdle(tt);
  drawFigureFront(FIG);
  ctx.restore();
}


/* ---------------- 火锅汤（身后逼近） ----------------
 * 背后视角里汤从镜头后面追上来：汤面就是屏幕下缘往上涨的一片红。
 * 安全时整片汤在屏幕外，危险时涨过路面、把人的下半截泡进去。
 * 高度由 run_data.js 的 soupY(gap) 算，这里只管画。 */

/* ---------------- 角色头顶的说话气泡 ----------------
 * 语音一响就冒出来，字和声音是同一句话，所以听不清也能看懂。
 * 位置跟着人走：跳起来气泡也往上，但夹在 HUD 之下、汤之上，
 * 免得说话的时候反而看不见脚下的障碍。
 */
function drawBubble(S){
  if (!S.bubble || S.bubbleT <= 0) return;
  var txt = S.bubble.text;

  var a = Math.min(1, S.bubbleT * 3.2);       // 最后 0.3 秒淡出
  var headY = S.py - D.PHYS.P_H - 4;          // 后脑勺的位置
  // 组队模式下玩家站在左道，气泡也得跟着挪，不然会飘到队友头上
  var cx = playerScreenX(S);

  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = '600 14px ' + FONT;

  var tw = ctx.measureText(txt).width;
  var w = tw + 30, h = 32;
  var x = Math.max(18, Math.min(P.W - 18 - w, cx - w / 2));
  // 离头顶留 44px：贴着头顶会正好压在前方 3~5 米的障碍上，
  // 说话的那一秒恰恰是玩家最需要看清路的时刻
  var y = Math.max(96, Math.min(P.H - 150, headY - 44 - h));
  var tail = Math.max(10, headY - (y + h));

  // 尾巴指向后脑勺
  ctx.fillStyle = 'rgba(18,14,11,.84)';
  ctx.beginPath();
  ctx.moveTo(cx - 8, y + h - 1);
  ctx.lineTo(cx, y + h + tail);
  ctx.lineTo(cx + 8, y + h - 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(18,14,11,.84)';
  rr(x, y, w, h, 11); ctx.fill();
  ctx.strokeStyle = 'rgba(240,217,138,.5)';
  ctx.lineWidth = 1.2;
  rr(x, y, w, h, 11); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F6EFDD';
  ctx.fillText(txt, x + w / 2, y + h / 2 + 5);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawSoup(S){
  var top = D.soupY(S.gap);
  if (top > P.H + 40) return;      // 完全在屏幕外，不用画

  var t = S.soupT;
  // 汤面：一条起伏的波浪线
  var amp = 5 + 14 * (1 - S.gap / P.GAP_MAX);   // 越危险浪越大
  ctx.beginPath();
  ctx.moveTo(0, P.H + 2);
  ctx.lineTo(0, top + Math.sin(t * 2.2) * amp);
  for (var x = 0; x <= P.W; x += 32){
    ctx.lineTo(x, top + Math.sin(t * 2.2 + x * 0.024) * amp
                        + Math.sin(t * 3.7 + x * 0.011) * amp * 0.4);
  }
  ctx.lineTo(P.W, P.H + 2);
  ctx.closePath();

  var g = cachedGrad('soupBody', function(){
    var gg = ctx.createLinearGradient(0, P.H * 0.42, 0, P.H);
    gg.addColorStop(0, '#E8442A');
    gg.addColorStop(0.35, '#B82414');
    gg.addColorStop(1, '#6E100A');
    return gg;
  });
  ctx.fillStyle = g;
  ctx.fill();

  // 汤面高光：一条亮边跟着浪走
  ctx.strokeStyle = 'rgba(255,178,120,.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (x = 0; x <= P.W; x += 32){
    var y = top + Math.sin(t * 2.2 + x * 0.024) * amp
          + Math.sin(t * 3.7 + x * 0.011) * amp * 0.4;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // 泡：只画汤面以下的
  for (var i=0;i<S.bubbles.length;i++){
    var b = S.bubbles[i];
    if (b.y < top + 6) continue;
    var a = Math.min(1, (b.max - b.life) / 0.3) * 0.5;
    ctx.strokeStyle = 'rgba(255,150,110,' + a.toFixed(3) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
  }

  // 汤里漂着的辣椒段与花椒，给一点"锅里"的质感
  for (i=0;i<5;i++){
    var seed = i * 17.3;
    var fx = (hash(seed + Math.floor(t * 0.25)) * P.W);
    var fy = top + 24 + hash(seed * 1.7) * (P.H - top - 30);
    if (fy > P.H - 6) continue;
    ctx.fillStyle = 'rgba(120,20,10,.55)';
    ctx.beginPath(); ctx.ellipse(fx, fy, 5, 2.4, hash(seed) * 3, 0, Math.PI*2); ctx.fill();
  }
}

function drawFx(S){
  for (var i=0;i<S.fx.length;i++){
    var f = S.fx[i];
    var a = 1 - f.life / f.max;
    ctx.globalAlpha = a * 0.9;
    ctx.fillStyle = f.c;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r * a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* ---------------- HUD ---------------- */

/* ---------------- HUD 面板材质 ----------------
 * 顶部三块板子（成绩 / 关卡 / 辣椒）共用一套材质：
 * 深色玻璃底 + 金框 + 顶部一道细高光。三块尺寸不同，
 * 渐变按各自的 x/y/w/h 缓存一次——它们每帧都长在同一个位置。 */
function metalPlate(x, y, w, h, r, strong){
  var k = 'mp_' + Math.round(x) + '_' + Math.round(y) + '_' +
          Math.round(w) + '_' + Math.round(h) + (strong ? 1 : 0);
  var g = cachedGrad(k, function(){
    var gg = ctx.createLinearGradient(0, y, 0, y + h);
    if (strong){
      gg.addColorStop(0, 'rgba(54,38,27,.94)');
      gg.addColorStop(0.52, 'rgba(27,19,14,.90)');
      gg.addColorStop(1, 'rgba(14,10,7,.94)');
    } else {
      gg.addColorStop(0, 'rgba(40,28,21,.80)');
      gg.addColorStop(1, 'rgba(16,11,8,.86)');
    }
    return gg;
  });

  // 投影：板子要"贴"在画面上，不是画上去的
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  rr(x + 1, y + 3, w, h, r); ctx.fill();

  // 玻璃底
  ctx.fillStyle = g;
  rr(x, y, w, h, r); ctx.fill();

  // 顶部细高光
  ctx.strokeStyle = 'rgba(255,244,210,.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + r, y + 1);
  ctx.lineTo(x + w - r, y + 1);
  ctx.stroke();

  // 金框：一深一浅两道，读起来像镶进去的边
  ctx.strokeStyle = 'rgba(240,217,138,.44)';
  ctx.lineWidth = 1.5;
  rr(x, y, w, h, r); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,225,.16)';
  ctx.lineWidth = 1;
  rr(x + 1.8, y + 1.8, w - 3.6, h - 3.6, r - 1); ctx.stroke();
}

/* ---------------- 左上角成绩面板 ----------------
 * 得分用金色渐变字 + 外发光，读起来像一枚压印；
 * 下面一行并排放距离与本局最佳。整块板子给 HUD 一个稳定的锚点，
 * 左上角不再是一堆浮在红汤上的白字——这是全屏最先被看到的位置。
 *
 * 跳分：分数涨了的瞬间让数字弹一下。这个"涨了"只能靠和上一帧比，
 * 所以状态存在模块级（HUD_SCORE_T）。它纯属表现，不参与任何判定；
 * 换局时靠分数归零自动复位，不需要额外的重置钩子。
 */
var HUD_SCORE_PREV = -1;
var HUD_SCORE_T = 0;

function drawScorePanel(S){
  var x = 14, y = 10, w = 214, h = 88;

  // 跳分计时：新一局分数归零时 HUD_SCORE_PREV 会被拉回来，不会带着上一局的弹跳
  var sc = S.score;
  if (HUD_SCORE_PREV >= 0 && sc > HUD_SCORE_PREV) HUD_SCORE_T = 0.30;
  HUD_SCORE_PREV = sc;
  if (HUD_SCORE_T > 0){
    HUD_SCORE_T -= 0.016;
    if (HUD_SCORE_T < 0) HUD_SCORE_T = 0;
  }
  var bump = HUD_SCORE_T > 0 ? HUD_SCORE_T / 0.30 : 0;   // 1 → 0

  metalPlate(x, y, w, h, 13, true);

  // 左侧一段竖金条：把这堆数字和背景切开，也是面板的视觉起手
  var bar = cachedGrad('scoreBar', function(){
    var gg = ctx.createLinearGradient(0, y + 12, 0, y + h - 12);
    gg.addColorStop(0, 'rgba(240,217,138,0)');
    gg.addColorStop(0.5, 'rgba(240,217,138,.82)');
    gg.addColorStop(1, 'rgba(240,217,138,0)');
    return gg;
  });
  ctx.fillStyle = bar;
  ctx.fillRect(x + 11, y + 12, 2, h - 24);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(240,217,138,.62)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText('得 分', x + 22, y + 21);

  // 得分：金色渐变 + 柔光。分数上涨时整体放大一点点并上抬，然后落回原位
  var tg = cachedGrad('scoreTxt', function(){
    var gg = ctx.createLinearGradient(0, y + 27, 0, y + 60);
    gg.addColorStop(0, '#FFF6D8');
    gg.addColorStop(0.5, '#F4D888');
    gg.addColorStop(1, '#C89A48');
    return gg;
  });
  ctx.save();
  if (bump > 0){
    var k = 1 + bump * 0.16;
    ctx.translate(x + 22, y + 56);
    ctx.scale(k, k);
    ctx.translate(-(x + 22), -(y + 56) - bump * 3);
    ctx.shadowColor = 'rgba(255,214,130,' + (0.55 + bump * 0.45).toFixed(2) + ')';
    ctx.shadowBlur = 12 + bump * 10;
  } else {
    ctx.shadowColor = 'rgba(240,196,104,.5)';
    ctx.shadowBlur = 9;
  }
  ctx.fillStyle = tg;
  ctx.font = '700 34px ' + FONT;
  ctx.fillText(String(sc), x + 22, y + 56);
  ctx.restore();

  // 分隔线
  ctx.strokeStyle = 'rgba(240,217,138,.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 14, y + 64);
  ctx.lineTo(x + w - 14, y + 64);
  ctx.stroke();

  // 距离
  ctx.fillStyle = 'rgba(244,239,228,.45)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText('距离', x + 22, y + 80);
  ctx.fillStyle = C.cream;
  ctx.font = '700 15px ' + FONT;
  ctx.fillText(Math.floor(S.dist) + ' 米', x + 50, y + 81);

  // 本局最佳：右对齐在同一个面板里，不再单独飘在右上角。
  // 没破纪录时也占着这个位置（写成"最佳 0"），否则面板右上永远空一块。
  ctx.textAlign = 'right';
  if (S.best > 0){
    ctx.fillStyle = 'rgba(240,217,138,.58)';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText('最佳 ' + S.best, x + w - 16, y + 81);
  } else {
    ctx.fillStyle = 'rgba(244,239,228,.22)';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText('最佳 0', x + w - 16, y + 81);
  }
  ctx.textAlign = 'left';
}

/* ---------------- 顶部辣椒币 ----------------
 * 跑动中也要随时知道自己这一局捡了多少。一颗金属小胶囊，
 * 左边辣椒右边数字，和集市里的货币显示用同一套语言。 */
function drawChiliPill(S){
  var w = 62, h = 34, x = 704, y = 10;
  metalPlate(x, y, w, h, 17, false);
  drawChiliCoin(x + 17, y + h / 2 + 2, 1.02);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.cream;
  ctx.font = '700 12px ' + FONT;
  ctx.fillText('×' + S.chili, x + 28, y + 22);
  ctx.textAlign = 'left';
}

/* ---------------- 顶部关卡进度条 ----------------
 * 一条带子回答三件事：我在哪条街、这条街跑到几成、前面路上有什么。
 *   上排：当前街 › 下一条 › 再下一条 · 右端"还有 N 米换街"
 *   下排：本街进度条，跑过的部分填金，路况标记压在这条进度上
 * 路况只取前方 260 米这个固定窗口：整条街 600 米压进 400px，
 * 末尾那 100 米就挤成一团——越需要看清的时候越看不清。
 */
var MAP_RANGE_M = 260;

function drawRouteMap(S){
  var W = 440, H = 50;
  var x = 260, y = 10;
  metalPlate(x, y, W, H, 12, false);

  /* ---- 街名行 ----
     用累积 x 顺序排：街名长度不一样（"洪崖洞"三字、"两路口皇冠大扶梯"八字），
     写死偏移量必然有一组会撞在一起。量一次宽度、加一次间隔，最稳。 */
  var cur = S.routeIdx;
  var a = D.routeOf(cur), b = D.routeOf(cur + 1), c = D.routeOf(cur + 2);
  ctx.textAlign = 'left';

  var tx = x + 14;
  ctx.font = '700 12px ' + FONT;
  ctx.fillStyle = '#F0D98A';
  ctx.fillText(a.name, tx, y + 19);
  tx += ctx.measureText(a.name).width + 7;

  ctx.font = '600 11px ' + FONT;
  ctx.fillStyle = 'rgba(244,239,228,.28)';
  ctx.fillText('›', tx, y + 19);
  tx += 11;

  ctx.fillStyle = 'rgba(244,239,228,.58)';
  ctx.fillText(b.name, tx, y + 19);
  tx += ctx.measureText(b.name).width + 7;

  ctx.fillStyle = 'rgba(244,239,228,.20)';
  ctx.fillText('›', tx, y + 19);
  tx += 11;

  ctx.fillStyle = 'rgba(244,239,228,.34)';
  /* 第三条街名可能太长，会顶到右侧"还有 N 米"那一行。
     放不下就不画——它是三条里最不重要的一条（离得最远），
     挤在一起把前两条也读不清，得不偿失。 */
  if (tx + ctx.measureText(c.name).width < x + W - 96){
    ctx.fillText(c.name, tx, y + 19);
  }

  // 右端：这条街还剩多少米
  var leftM = Math.max(0, (cur + 1) * D.ROUTE.LEN - S.dist);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(244,239,228,.42)';
  ctx.font = '600 10px ' + FONT;
  ctx.fillText('还有 ' + Math.round(leftM) + ' 米换街', x + W - 14, y + 19);

  /* ---- 进度条 ---- */
  var px0 = x + 14, px1 = x + W - 14, pw = px1 - px0;
  var py = y + 34, ph = 7, pyc = py + ph / 2;

  // 槽
  ctx.fillStyle = 'rgba(0,0,0,.46)';
  rr(px0, py, pw, ph, 3.5); ctx.fill();

  // 本街进度：金 → 火锅红，跑到街尾正好是红的那一头
  var prog = Math.max(0, Math.min(1, (S.dist / D.ROUTE.LEN) % 1));
  if (prog > 0.004){
    var fg = cachedGrad('progFill', function(){
      var gg = ctx.createLinearGradient(px0, 0, px1, 0);
      gg.addColorStop(0, '#F0D98A');
      gg.addColorStop(0.62, '#E8B44C');
      gg.addColorStop(1, '#D8402A');
      return gg;
    });
    ctx.fillStyle = fg;
    rr(px0 + 1, py + 1, Math.max(3, (pw - 2) * prog), ph - 2, 2.6); ctx.fill();
  }

  // 槽内刻度：八等分，一眼能估出还剩多远
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  for (var gi = 1; gi < 8; gi++) ctx.fillRect(px0 + pw * gi / 8, py + 1, 1, ph - 2);

  ctx.strokeStyle = 'rgba(240,217,138,.26)';
  ctx.lineWidth = 1;
  rr(px0, py, pw, ph, 3.5); ctx.stroke();

  function markAt(m, col, h, w){
    var d = m - S.dist;
    if (d < 0 || d > MAP_RANGE_M) return;
    var mx = px0 + pw * (d / MAP_RANGE_M);
    ctx.fillStyle = col;
    ctx.fillRect(mx - w / 2, pyc - h / 2, w, h);
  }

  // 街界：窗口里如果跨到下一条街，画一条亮线
  var boundM = (cur + 1) * D.ROUTE.LEN;
  if (boundM - S.dist < MAP_RANGE_M){
    var bxp = px0 + pw * ((boundM - S.dist) / MAP_RANGE_M);
    ctx.strokeStyle = 'rgba(138,216,255,.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bxp, py - 5); ctx.lineTo(bxp, py + ph + 5);
    ctx.stroke();
  }

  var i, o;
  for (i=0;i<S.traps.length;i++){
    o = S.traps[i];
    if (o.hit) continue;
    markAt((o.wx - S.worldX) * P.M_PER_PX, '#FF5A3C', 8, 4);
  }
  for (i=0;i<S.obstacles.length;i++){
    o = S.obstacles[i];
    if (o.hit || o.broke) continue;
    markAt((o.wx - S.worldX) * P.M_PER_PX, o.def.need === 'slide' ? '#B8A6FF' : (o.def.tall ? '#F0C860' : '#E8A03C'), 7, 3);
  }
  for (i=0;i<S.portals.length;i++){
    o = S.portals[i];
    if (o.used) continue;
    markAt((o.wx - S.worldX) * P.M_PER_PX, o.kind === 'street' ? '#B8A6FF' : '#8AD8FF', 9, 5);
  }
  for (i=0;i<S.zips.length;i++){
    o = S.zips[i];
    markAt((o.wx - S.worldX) * P.M_PER_PX, '#7EE0B8', 6, 4);
  }
  for (i=0;i<S.gates.length;i++){
    markAt((S.gates[i].wx - S.worldX) * P.M_PER_PX, 'rgba(184,166,255,.5)', 5, 2);
  }
  for (i=0;i<S.chests.length;i++){
    o = S.chests[i];
    if (o.got) continue;
    markAt((o.wx - S.worldX) * P.M_PER_PX, o.high ? '#F0D98A' : 'rgba(240,217,138,.55)', 5, 2);
  }

  // 玩家：永远贴在左端的一颗小三角
  ctx.fillStyle = '#F4EFE4';
  ctx.beginPath();
  ctx.moveTo(px0 - 5, py - 5); ctx.lineTo(px0 - 5, py + 5); ctx.lineTo(px0 + 2, py);
  ctx.closePath(); ctx.fill();

  ctx.textAlign = 'left';
}

/* 这一帧有没有画汤距条。run_ui 的语音字幕要避让它——两边都抢最底边那条带，
   谁后画谁赢，而字幕在 game.js 里是最后一层，之前一直把汤距条压掉。
   用对象持有是因为 module.exports 是值拷贝，布尔量传出去拿不到更新。 */
var HUDSTATE = { soup: false };

/* ---------------- 汤距进度条 ----------------
 * 平时不出现——画面上一直挂着一条进度条，反而没人看。
 * gap 掉到 2.8 米以下才淡入，越近越实、越红、越跳：
 * 这条东西唯一的作用是让"还有多少秒"变成一个能一眼扫到的数字。
 */
function drawSoupGauge(S){
  var WARN = 2.8;
  if (S.gap >= WARN) return;
  HUDSTATE.soup = true;
  var k = 1 - Math.max(0, S.gap) / WARN;         // 0 刚进警戒 → 1 贴脸
  var alpha = Math.min(1, k * 2.6 + 0.12);
  var W = 420, H = 26;
  var x = (P.W - W) / 2, y = P.H - 32;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.fillStyle = 'rgba(14,10,8,.74)';
  rr(x, y, W, H, 8); ctx.fill();

  var danger = S.gap < 1.0;
  if (danger){
    var pl = 0.42 + 0.38 * Math.abs(Math.sin(S.t * 7.2));
    ctx.strokeStyle = 'rgba(232,68,42,' + pl.toFixed(2) + ')';
    ctx.lineWidth = 2;
  } else {
    ctx.strokeStyle = 'rgba(240,217,138,.20)';
    ctx.lineWidth = 1;
  }
  rr(x, y, W, H, 8); ctx.stroke();

  // 左边：还剩多少米
  ctx.textAlign = 'left';
  ctx.fillStyle = danger ? '#FF8A5C' : '#E8D9A8';
  ctx.font = '700 12px ' + FONT;
  ctx.fillText('汤口 ' + S.gap.toFixed(1) + ' 米', x + 12, y + 17);

  // 右边：条本身
  var bx = x + 108, bw = W - 122, by = y + 9, bh = 9;
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  rr(bx, by, bw, bh, 4.5); ctx.fill();

  var pct = Math.max(0, Math.min(1, S.gap / WARN));
  var col = pct < 0.36 ? '#FF4422' : (pct < 0.68 ? '#F0A03C' : '#E8D060');
  ctx.fillStyle = col;
  if (pct > 0.01){
    rr(bx + 1.5, by + 1.5, (bw - 3) * pct, bh - 3, 3); ctx.fill();
  }
  // 刻度：四格，每格 0.7 米
  ctx.fillStyle = 'rgba(0,0,0,.4)';
  for (var i=1;i<4;i++) ctx.fillRect(bx + bw * i / 4, by + 1, 1.5, bh - 2);

  ctx.restore();
  ctx.textAlign = 'left';
}

function drawHud(S){
  HUDSTATE.soup = false;      // 每帧重置，drawSoupGauge 里真正画了才置 true
  // 顶部压一层暗底：HUD 会压在红汤上，不垫底看不清
  var hbg = cachedGrad('hudbg', function(){
    var gg = ctx.createLinearGradient(0, 0, 0, 150);
    gg.addColorStop(0, 'rgba(12,9,7,.62)');
    gg.addColorStop(1, 'rgba(12,9,7,0)');
    return gg;
  });
  ctx.fillStyle = hbg;
  ctx.fillRect(0, 0, P.W, 150);

  /* 顶部三块板子从左到右：成绩 / 关卡 / 辣椒，最后是设置钮。
     顺序就是玩家的视线顺序——先看自己多少分，再看跑到哪，再看捡了多少。 */
  drawScorePanel(S);
  drawRouteMap(S);
  drawChiliPill(S);

  // 组队：队伍成绩看的是两个人，不是一个人。
  // 这一行把队友的位置摊开——"他落后了"比任何提示音都更能逼你回头等他。
  var duoOn = !!(S.duo && S.duo.on);
  if (duoOn){
    var dm = Math.round(S.duo.mateDist) - Math.floor(S.dist);
    var ahead = dm >= 0;
    var rel = Math.abs(dm) < 2 ? '并肩跑' : (ahead ? '领先 ' + dm + ' 米' : '落后 ' + (-dm) + ' 米');
    var duoTxt = '队友 ' + S.duo.name + ' · ' + rel;
    ctx.font = '600 12px ' + FONT;
    var dw = ctx.measureText(duoTxt).width;
    metalPlate(14, 106, dw + 24, 24, 9, false);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(191,235,216,.94)';
    ctx.fillText(duoTxt, 26, 122);
    if (S.duo.rope > 0.9){
      metalPlate(14, 134, 156, 22, 8, false);
      ctx.fillStyle = '#FFD088';
      ctx.font = '700 11px ' + FONT;
      ctx.fillText('绳绷紧了 · 等一等他', 26, 149);
    }
  }

  /* 右侧纵列：汤位 → 锅气。两块小面板同一套材质，
     竖着排是因为右边那条竖带本来就空着，横着铺会撞上关卡进度条。
     y 从 50 起：真机横屏时微信胶囊占着最右上角那一条（约 y<44），
     把面板压在它下面，两块东西谁也不挡谁。 */
  var rw = 108, rx = P.W - 22 - rw;

  /* 汤位：危险时整块面板烧起来——红光外溢 + 红边呼吸 + 数字放大。
     平时是一行安静的小字，贴脸时变成画面上唯一该看的东西。 */
  var pctS = Math.max(0, Math.min(1, S.gap / 6.2));
  var dangerS = S.gap < 2.8;
  var pulseD = 0.5 + 0.5 * Math.sin(S.t * 7.2);
  var colS = pctS < 0.28 ? '#FF4A2A' : (pctS < 0.55 ? '#F0A03C' : '#7EE0B8');

  if (dangerS){
    var dg = ctx.createRadialGradient(rx + rw/2, 67, 8, rx + rw/2, 67, rw * 0.95);
    dg.addColorStop(0, 'rgba(232,68,42,' + (0.16 + 0.20 * pulseD).toFixed(3) + ')');
    dg.addColorStop(1, 'rgba(232,68,42,0)');
    ctx.fillStyle = dg;
    ctx.fillRect(rx - 28, 38, rw + 56, 66);
  }
  metalPlate(rx, 50, rw, 34, 10, dangerS);
  if (dangerS){
    ctx.strokeStyle = 'rgba(255,96,64,' + (0.40 + 0.40 * pulseD).toFixed(2) + ')';
    ctx.lineWidth = 1.6;
    rr(rx, 50, rw, 34, 10); ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = dangerS ? '#FF7A52' : 'rgba(244,239,228,.52)';
  ctx.font = '600 9px ' + FONT;
  ctx.fillText('汤口', rx + 10, 68);

  ctx.textAlign = 'right';
  ctx.fillStyle = colS;
  ctx.font = '700 ' + (dangerS ? 16 : 13) + 'px ' + FONT;
  ctx.fillText(S.gap.toFixed(1) + (dangerS ? 'm' : ' 米'), rx + rw - 10, dangerS ? 71 : 69);

  // 底部量条：4px 细条，嵌在面板下沿里面；见底时一闪一闪
  var gbx = rx + 10, gby = 73, gbw = rw - 20, gbh = 4;
  ctx.fillStyle = 'rgba(0,0,0,.52)';
  rr(gbx, gby, gbw, gbh, 2); ctx.fill();
  if (pctS > 0.02){
    ctx.fillStyle = colS;
    rr(gbx, gby, (gbw) * pctS, gbh, 2); ctx.fill();
    if (dangerS){
      ctx.fillStyle = 'rgba(255,236,200,' + (0.25 + 0.35 * pulseD).toFixed(2) + ')';
      rr(gbx, gby, Math.max(3, (gbw) * pctS), 1.6, 1); ctx.fill();
    }
  }

  /* 锅气：五格火焰。点亮的那几格给金色渐变 + 顶端一点火光，
     攒满五格时整块板子泛金——那三秒是这套玩法最值钱的三秒。 */
  var wokFull = S.wok >= D.WOK.MAX;
  metalPlate(rx, 90, rw, 34, 10, S.wok > 0);
  if (wokFull || S.wokT > 0){
    var wg = ctx.createRadialGradient(rx + rw/2, 107, 6, rx + rw/2, 107, rw * 0.8);
    wg.addColorStop(0, 'rgba(255,214,120,.26)');
    wg.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(rx - 20, 82, rw + 40, 48);
  }
  var kx = rx + 10, ky = 97, kg = 3, kw = (rw - 20 - kg * 4) / 5;
  for (var ki=0; ki<D.WOK.MAX; ki++){
    var lit = ki < S.wok;
    if (lit){
      var lg = ctx.createLinearGradient(0, ky, 0, ky + 6);
      lg.addColorStop(0, '#FFF2C2'); lg.addColorStop(1, '#DFA646');
      ctx.fillStyle = lg;
      rr(kx + ki * (kw + kg), ky, kw, 6, 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,236,168,.55)';
      ctx.beginPath();
      ctx.arc(kx + ki * (kw + kg) + kw/2, ky - 2, 1.7, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(244,239,228,.22)';
      rr(kx + ki * (kw + kg), ky, kw, 6, 2); ctx.fill();
    }
  }
  ctx.textAlign = 'right';
  if (S.wokT > 0){
    ctx.fillStyle = '#FFE08A';
    ctx.font = '700 10px ' + FONT;
    ctx.fillText('爆炒 ' + S.wokT.toFixed(1) + 's', rx + rw - 10, ky + 20);
  } else if (S.wok > 0){
    ctx.fillStyle = '#F0D98A';
    ctx.font = '700 10px ' + FONT;
    ctx.fillText('×' + S.wok + ' 层 +' + Math.round(S.wok * D.WOK.SCORE_PER * 100) + '%', rx + rw - 10, ky + 20);
  } else {
    ctx.fillStyle = 'rgba(244,239,228,.38)';
    ctx.font = '600 9px ' + FONT;
    ctx.fillText('连开 5 箱 · 爆炒', rx + rw - 10, ky + 20);
  }

  /* 沸腾：汤距压到阈值以下时开箱收益翻倍——危险第一次变成了好消息。
     它挂在锅气面板下面第三个位置上，而不是飘在画面里：
     这是一条"当前状态"，理论上可能一直存在，浮在中间会挡路。 */
  if (S.gap < D.BOIL.GAP){
    var boilPl = 0.68 + 0.32 * Math.abs(Math.sin(S.t * 6.4));
    metalPlate(rx, 130, rw, 24, 8, false);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,122,82,' + boilPl.toFixed(2) + ')';
    ctx.font = '700 10px ' + FONT;
    ctx.fillText('沸腾 · 开箱 ×' + D.BOIL.LOOT_MULT, rx + rw / 2, 146);
    ctx.textAlign = 'left';
  }

  // 状态条（护盾/冲刺剩余）：压在成绩面板下面，竖着一列往下长
  // 组队时多让出一块：队友那一句也挤在左侧这一列里
  var sy = duoOn ? 166 : 112;
  function statusChip(txt, col, yy){
    ctx.textAlign = 'left';
    ctx.font = '700 11px ' + FONT;
    var tw = ctx.measureText(txt).width;
    metalPlate(16, yy - 12, tw + 22, 20, 8, false);
    ctx.fillStyle = col;
    ctx.fillText(txt, 27, yy + 2);
  }
  if (S.shieldT > 0){ statusChip('变脸护体 ' + S.shieldT.toFixed(1) + 's', C.gold, sy); sy += 26; }
  if (S.dashT > 0){ statusChip('龙灯冲刺 ' + S.dashT.toFixed(1) + 's', '#FFB060', sy); sy += 26; }
  if (S.doubleT > 0){ statusChip('版画 ×2  ' + S.doubleT.toFixed(1) + 's', C.gold, sy); sy += 26; }
  /* 陷阱留下的负面状态：必须显示，否则玩家只会觉得"按键没反应" */
  if (S.stunT > 0){ statusChip('被砸晕 ' + S.stunT.toFixed(1) + 's · 按不动', '#FF7A52', sy); sy += 26; }
  if (S.slickT > 0){ statusChip('脚下打滑 ' + S.slickT.toFixed(1) + 's', '#C8B6F0', sy); sy += 26; }

  // 连开（往下挪一档：顶部正中已经让给关卡进度条了）
  if (S.combo >= 5){
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(240,217,138,.9)';
    ctx.font = '700 13px ' + FONT;
    ctx.fillText('连开 ' + S.combo + ' 箱', P.W / 2, 80);
  }

  // 爆炒：金色描边呼吸，让那三秒在余光里也看得出来
  if (S.wokT > 0){
    var pulse = 0.42 + 0.22 * Math.sin(S.t * 14);
    ctx.strokeStyle = 'rgba(240,217,138,' + pulse.toFixed(2) + ')';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, P.W - 6, P.H - 6);
  }

  // 辣椒币已由 drawChiliPill 画在顶部；这里不再重复

  // 台词
  if (S.toast && S.toastT > 0){
    var a = Math.min(1, S.toastT / 0.4);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '700 24px ' + FONT;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillText(S.toast.text, P.W / 2 + 1.5, P.H * 0.40 + 1.5);
    ctx.fillStyle = S.toast.color;
    ctx.fillText(S.toast.text, P.W / 2, P.H * 0.40);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  /* 汤距进度条画在最后：它在最底边、且必须压在红汤和人物残影之上，
     否则汤一涨上来就把提示盖掉了——那正是最需要它的时候。 */
  drawSoupGauge(S);
}

/* ---------------- 暗角与受击 ------------- */

function drawVignette(S){
  var g = cachedGrad('vig', function(){
    var gg = ctx.createRadialGradient(P.W/2, P.H*0.45, P.H*0.30, P.W/2, P.H*0.5, P.H*0.78);
    gg.addColorStop(0, 'rgba(0,0,0,0)');
    gg.addColorStop(1, 'rgba(0,0,0,.42)');
    return gg;
  });
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, P.W, P.H);

  if (S.flashHit > 0){
    ctx.fillStyle = 'rgba(216,64,42,' + (S.flashHit * 0.22).toFixed(3) + ')';
    ctx.fillRect(0, 0, P.W, P.H);
  }
}


/* ---------------- 分段计时（只在调试里用） ---------------- */

var NOW = (typeof performance !== 'undefined' && performance.now)
  ? function(){ return performance.now(); }
  : function(){ return Date.now(); };

function paintProfiled(S, N){
  N = N || 60;
  var acc = {};
  function wrap(name, fn){
    var t0 = NOW();
    fn();
    acc[name] = (acc[name] || 0) + (NOW() - t0);
  }
  for (var i=0;i<N;i++){
    wrap('sky',       function(){ drawSky(S); });
    wrap('skyprops',  function(){ drawSkyProps(S); });
    wrap('ridge',     function(){ drawRidge(S); });
    wrap('towers',    function(){ drawTowers(S); });
    wrap('ground',    function(){ drawGround(S); });
    wrap('near',      function(){ drawNearLayer(S); });
    wrap('obstacles', function(){ drawObstacles(S); });
    wrap('chests',    function(){ drawChests(S); });
    wrap('runner',    function(){ drawRunner(S); });
    wrap('soup',      function(){ drawSoup(S); });
    wrap('fx',        function(){ drawFx(S); });
    wrap('bubble',    function(){ drawBubble(S); });
    wrap('vignette',  function(){ drawVignette(S); });
    wrap('hud',       function(){ drawHud(S); });
  }
  var out = [];
  for (var k in acc) out.push(k + '=' + (acc[k] / N).toFixed(2));
  out.sort(function(a, b){ return parseFloat(b.split('=')[1]) - parseFloat(a.split('=')[1]); });
  return out.join(' ');
}

/* ---------------- 屏幕按键：跳 / 铲 ----------------
 * 手势（上滑跳、下滑铲）继续保留，按键是给"记不住手势"的人的兜底：
 * 右下角跳、左下角铲，半透明圆钮压在路面上，按下去有一点下沉反馈。
 * 绘制与命中判定共用 PLAY_BTNS 一份数据，game.js 的 onTouch 直接管它要。 */

var PLAY_BTNS = [
  { id:'slide', x: 92,       y: P.H - 88, r: 46 },
  { id:'jump',  x: P.W - 92, y: P.H - 88, r: 46 }
];

function playBtns(){
  return PLAY_BTNS;
}

/* 跑动中的「设置」钮：右上角一颗小齿轮。
   真机横屏时微信胶囊按钮占着右上角约 140px 宽，齿轮必须整个躲到它左边，
   否则就是"看得见点不到"——玩家想退出却谁都够不着，这是投诉最多的位置。
   用三根滑杆自绘而不是写 ⚙ 字符：不同机型的中文字体对符号覆盖不一样，
   自绘的形状在任何手机上都不会变成方框。 */
/* 38×34 的钮在手机上偏小，按下去容易点空；加到 44×38，右沿保持 814 不动，
   仍然整个躲开微信胶囊。 */
var SET_BTN = { id:'settings', x: P.W - 190, y: 8, w: 44, h: 38 };

function settingsBtn(){
  return SET_BTN;
}

function drawSettingsBtn(){
  var b = SET_BTN;
  metalPlate(b.x, b.y, b.w, b.h, 9, false);

  var cx = b.x + b.w / 2, y0 = b.y + Math.round((b.h - 21.6) / 2) + 2.4;
  for (var i=0;i<3;i++){
    var ly = y0 + i * 7;
    ctx.strokeStyle = 'rgba(244,239,228,.70)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx - 9, ly); ctx.lineTo(cx + 9, ly); ctx.stroke();
    ctx.fillStyle = '#F0D98A';
    var kx = i === 0 ? -4 : (i === 1 ? 5 : -1);
    ctx.beginPath(); ctx.arc(cx + kx, ly, 2.4, 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------------- 左右动作键：金色圆形浮雕 ----------------
 * 手在屏幕下方、眼睛在中间，所以这两个钮必须在拇指够得着的地方、
 * 又要足够大不至于按空。金色浮雕 + 火锅红高亮：
 *   静止 → 深色玻璃屏 + 金环，安安静静挂在两侧；
 *   按下 / 动作生效中 → 屏里烧起一片火锅红，金环亮一圈外发光，
 *                        整个钮往下沉 2px，正圆变成椭圆压扁一点点。
 * 不用贴图，全靠几层渐变——任何分辨率下都不会糊。 */
function drawPlayButtons(S){
  var air = !S.onGround;
  var slideOn = !!S.sliding;
  for (var i=0;i<PLAY_BTNS.length;i++){
    var b = PLAY_BTNS[i];
    var jump = b.id === 'jump';
    // 按压态由世界状态直接推出来，不需要额外的按键状态机：
    // 跳在空中 -> 跳跃键亮；正在滑铲 -> 滑铲键亮。两个键各自独立。
    var active = jump ? air : slideOn;
    var dy = active ? 2 : 0;
    var r = b.r;

    if (active){
      /* 外发光：一层柔和暖光罩在钮周围。呼吸两下，让"我现在处在状态里"这件事在余光里也看得见 */
      var gl = 0.34 + 0.16 * Math.sin(S.t * 9);
      var gg = ctx.createRadialGradient(b.x, b.y, r * 0.7, b.x, b.y, r * 1.55);
      gg.addColorStop(0, 'rgba(255,120,72,' + gl.toFixed(2) + ')');
      gg.addColorStop(1, 'rgba(255,90,50,0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(b.x, b.y, r * 1.55, 0, Math.PI * 2); ctx.fill();
    } else {
      var gl2 = ctx.createRadialGradient(b.x, b.y, r * 0.8, b.x, b.y, r * 1.28);
      gl2.addColorStop(0, 'rgba(240,200,110,.13)');
      gl2.addColorStop(1, 'rgba(240,200,110,0)');
      ctx.fillStyle = gl2;
      ctx.beginPath(); ctx.arc(b.x, b.y, r * 1.28, 0, Math.PI * 2); ctx.fill();
    }

    /* 落地投影：一个压扁的暗椭圆。没有它，钮就像贴在屏幕上的一张纸 */
    ctx.fillStyle = 'rgba(0,0,0,' + (active ? '.30' : '.42') + ')';
    ctx.beginPath();
    ctx.ellipse(b.x + 1, b.y + (active ? 5 : 7), r * 0.96, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    /* 金环：外圈一道厚环，渐变从左上亮到右下暗，读起来是个立体台阶 */
    var ring = ctx.createLinearGradient(b.x - r, b.y - r, b.x + r, b.y + r);
    ring.addColorStop(0, '#FFF0C6');
    ring.addColorStop(0.34, '#E8BC6A');
    ring.addColorStop(0.68, '#B8823C');
    ring.addColorStop(1, '#7E5620');
    ctx.fillStyle = ring;
    ctx.beginPath(); ctx.arc(b.x, b.y + dy, r, 0, Math.PI * 2); ctx.fill();

    /* 环上的第二道细高光：只画上半个圆，像被顶光照到 */
    ctx.strokeStyle = 'rgba(255,250,225,.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(b.x, b.y + dy, r - 1.6, Math.PI * 0.88, Math.PI * 1.92);
    ctx.stroke();

    /* 内屏：深色玻璃，边缘一圈内阴影把它压进金环里 */
    var face = ctx.createRadialGradient(
      b.x - r * 0.26, b.y + dy - r * 0.30, r * 0.08,
      b.x, b.y + dy, r * 0.82
    );
    if (active){
      face.addColorStop(0, '#FF8A5E');
      face.addColorStop(0.42, '#D8402A');
      face.addColorStop(1, '#7A1B10');
    } else {
      face.addColorStop(0, 'rgba(72,52,36,.96)');
      face.addColorStop(0.55, 'rgba(34,24,17,.96)');
      face.addColorStop(1, 'rgba(16,11,8,.98)');
    }
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.arc(b.x, b.y + dy, r - 7, 0, Math.PI * 2); ctx.fill();

    // 内屏边缘的内阴影
    var ish = ctx.createRadialGradient(b.x, b.y + dy, r * 0.52, b.x, b.y + dy, r - 7);
    ish.addColorStop(0, 'rgba(0,0,0,0)');
    ish.addColorStop(1, 'rgba(0,0,0,.44)');
    ctx.fillStyle = ish;
    ctx.beginPath(); ctx.arc(b.x, b.y + dy, r - 7, 0, Math.PI * 2); ctx.fill();

    // 玻璃上的一抹高光：左上一片弧形，越靠上越亮
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y + dy, r - 8, 0, Math.PI * 2); ctx.clip();
    var hl = ctx.createLinearGradient(0, b.y + dy - r, 0, b.y + dy);
    hl.addColorStop(0, active ? 'rgba(255,236,210,.46)' : 'rgba(255,240,210,.24)');
    hl.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = hl;
    ctx.beginPath();
    ctx.ellipse(b.x - r * 0.16, b.y + dy - r * 0.48, r * 0.58, r * 0.40, -0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    /* 箭头：跳朝上、铲朝下。描边用金色渐变，压在深色屏上够亮 */
    var d = jump ? -1 : 1;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.save();
    ctx.shadowColor = active ? 'rgba(255,220,160,.85)' : 'rgba(240,217,138,.55)';
    ctx.shadowBlur = active ? 10 : 5;
    var arrow = ctx.createLinearGradient(0, b.y + dy - 16 * d, 0, b.y + dy + 12 * d);
    arrow.addColorStop(0, active ? '#FFF6DC' : '#FFEDBC');
    arrow.addColorStop(1, active ? '#FFD9A8' : '#E0B45C');
    ctx.strokeStyle = arrow;
    ctx.beginPath();
    ctx.moveTo(b.x - 13, b.y + dy - 6 * d - 4 * d);
    ctx.lineTo(b.x, b.y + dy + 8 * d);
    ctx.lineTo(b.x + 13, b.y + dy - 6 * d - 4 * d);
    ctx.stroke();
    ctx.restore();
    ctx.lineCap = 'butt';

    // 字：贴在钮下方外侧，钮面只留箭头——屏里塞字会把手感压小
    // 加一层暗影：激活态的外发光是暖红的，浅色字压在上面会糊成一片
    ctx.textAlign = 'center';
    ctx.font = '700 12px ' + FONT;
    ctx.fillStyle = 'rgba(10,7,5,.6)';
    ctx.fillText(jump ? '跳' : '铲', b.x, b.y + r + 16);
    ctx.fillStyle = active ? '#FFE2B4' : 'rgba(244,239,228,.86)';
    ctx.fillText(jump ? '跳' : '铲', b.x, b.y + r + 15);
    ctx.textAlign = 'left';
  }
}

/* ---------------- 主绘制 ---------------- */

function paint(S, opt){
  TCV_TICK++;              // 楼群缓存的 LRU 时钟：每画一帧 +1
  ctx.save();
  if (S.shake > 0){
    var m = S.shake * 9;
    ctx.translate((Math.random()-0.5) * m, (Math.random()-0.5) * m);
  }

  var duo = !!(S.duo && S.duo.on);
  var showRunner = !SKIP.runner && !(opt && opt.noRunner);

  if (!SKIP.sky)       drawSky(S);
  if (!SKIP.skyprops)  drawMoon(S);
  if (!SKIP.skyprops)  drawSkyProps(S);
  if (!SKIP.ridge)     drawRidge(S);
  if (!SKIP.ground)    drawGround(S);
  if (!SKIP.towers)    drawTowers(S);
  if (!SKIP.towers)    drawShopRow(S);
  if (!SKIP.near)      drawNearLayer(S);
  if (!SKIP.routes)    drawRouteMarks(S);
  if (!SKIP.gates)     drawGates(S);
  if (!SKIP.zips)      drawZips(S);
  if (!SKIP.portals)   drawPortals(S);
  if (!SKIP.traps)     drawTraps(S);
  if (!SKIP.obstacles) drawObstacles(S);
  if (!SKIP.chests)    drawChests(S);

  /* 脚下的尾迹（蒸汽 / 火星）：先推进粒子，再画在人之前、
     地面之后——贴着地面的一层，被身体压住一截才对。 */
  if (!SKIP.fx) stepTrails(S);
  if (!SKIP.fx) drawTrails(S);

  /* 两个人谁在前谁后画，顺序要按深度来：
   * 队友跑在前面就先画他，落在后面就后画——不然近的那个会被远的压住。 */
  if (showRunner){
    if (duo && mateDz(S) > 0) drawMate(S);
    if (duo) drawRunnerAt(S, S.skin, PL, 0);
    else drawRunner(S);
    if (duo && mateDz(S) <= 0) drawMate(S);
    if (duo) drawRope(S);
    drawZipHandle(S);          // 滑轮与握把压在人物手上，画在人之后
  }

  if (!SKIP.soup)      drawSoup(S);
  if (!SKIP.fx)        drawFx(S);
  if (!SKIP.fx)        drawLanternRiver(S);   // 开场灯河：只在前 1.5 秒存在
  if (showRunner)      drawBubble(S);

  ctx.restore();

  if (!SKIP.vignette) drawVignette(S);
  // 有遮罩时把人藏起来：开场/商城/答题界面自带信息，再叠一层 HUD 只会打架
  if (!SKIP.hud && !(opt && opt.noHud)) drawHud(S);
  if (!SKIP.hud && showRunner) drawCountdown(S);
  // 屏幕按键只在真正跑起来时出现：开场/结算有自己的按钮，不能叠两层
  if (!SKIP.hud && !(opt && opt.noHud) && S.phase === 'play'){
    drawPlayButtons(S);
    drawSettingsBtn();     // 跑动中唯一的"我要出去"入口
  }
}

/* ---------------- 全服榜头像（内置六款重庆风） ----------------
 * 微信不再给真实头像（2022 起 getUserInfo 匿名化），
 * 全服榜只能用内置头像 + 玩家自取昵称。 */

function drawFaceIcon(id, x, y, r){
  ctx.save();
  ctx.translate(x, y);

  /* 统一的圆形底 */
  ctx.fillStyle = '#E8E1D2';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();

  if (id === 'hotpot'){
    ctx.fillStyle = '#3A3230';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C8341F';
    ctx.beginPath(); ctx.arc(0, 1, r * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#E8A03C';
    ctx.beginPath(); ctx.arc(-r*0.3, 0, r*0.14, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(r*0.28, r*0.24, r*0.12, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = '#8A8378';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath(); ctx.moveTo(-r*0.86, -r*0.42); ctx.lineTo(-r*0.62, -r*0.26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r*0.86, -r*0.42); ctx.lineTo(r*0.62, -r*0.26); ctx.stroke();
  } else if (id === 'rail'){
    ctx.fillStyle = '#2E8B6A';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#F2F0E6';
    rr(-r*0.52, -r*0.30, r*1.04, r*0.62, r*0.16); ctx.fill();
    ctx.fillStyle = '#2E3C4A';
    ctx.fillRect(-r*0.34, -r*0.16, r*0.26, r*0.24);
    ctx.fillRect(r*0.08, -r*0.16, r*0.26, r*0.24);
    ctx.fillStyle = '#FFD24A';
    ctx.beginPath(); ctx.arc(-r*0.2, r*0.5, r*0.12, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(r*0.2, r*0.5, r*0.12, 0, Math.PI*2); ctx.fill();
  } else if (id === 'pole'){
    ctx.fillStyle = '#C9BCA2';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8A6440';
    ctx.lineWidth = Math.max(1.4, r * 0.16);
    ctx.beginPath(); ctx.moveTo(-r*0.72, -r*0.34); ctx.lineTo(r*0.72, -r*0.06); ctx.stroke();
    ctx.strokeStyle = '#6E4E30';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath(); ctx.moveTo(-r*0.46, -r*0.22); ctx.lineTo(-r*0.34, r*0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r*0.40, -r*0.10); ctx.lineTo(r*0.30, r*0.5); ctx.stroke();
    ctx.fillStyle = '#B8451E';
    rr(-r*0.34, r*0.42, r*0.62, r*0.36, r*0.06); ctx.fill();
  } else if (id === 'opera'){
    ctx.fillStyle = '#C8341F';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#F0C860';
    ctx.beginPath();
    ctx.moveTo(0, -r*0.78); ctx.lineTo(r*0.28, -r*0.28);
    ctx.lineTo(0, -r*0.06); ctx.lineTo(-r*0.28, -r*0.28);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#F8F4EC';
    ctx.beginPath(); ctx.ellipse(-r*0.38, -r*0.02, r*0.30, r*0.18, -0.2, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r*0.38, -r*0.02, r*0.30, r*0.18, 0.2, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#231F1D';
    ctx.beginPath(); ctx.arc(-r*0.38, r*0.02, r*0.11, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(r*0.38, r*0.02, r*0.11, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = '#231F1D';
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath(); ctx.arc(0, r*0.44, r*0.30, 0.15*Math.PI, 0.85*Math.PI); ctx.stroke();
  } else if (id === 'ropeway'){
    ctx.fillStyle = '#4E6A72';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#D8D2C4';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath(); ctx.moveTo(-r*0.92, -r*0.46); ctx.lineTo(r*0.92, -r*0.34); ctx.stroke();
    ctx.strokeStyle = '#D8D2C4';
    ctx.beginPath(); ctx.moveTo(r*0.16, -r*0.40); ctx.lineTo(r*0.16, -r*0.12); ctx.stroke();
    ctx.fillStyle = '#E8A03C';
    rr(-r*0.52, -r*0.12, r*1.10, r*0.72, r*0.14); ctx.fill();
    ctx.fillStyle = '#8A3A1E';
    rr(-r*0.34, r*0.02, r*0.30, r*0.34, r*0.06); ctx.fill();
    rr(r*0.04, r*0.02, r*0.30, r*0.34, r*0.06); ctx.fill();
  } else {
    /* chili：默认 */
    ctx.fillStyle = '#F4EFE4';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C8341F';
    ctx.beginPath();
    ctx.moveTo(-r*0.10, -r*0.18);
    ctx.quadraticCurveTo(-r*0.70, r*0.10, -r*0.30, r*0.66);
    ctx.quadraticCurveTo(r*0.16, r*0.94, r*0.16, r*0.10);
    ctx.quadraticCurveTo(r*0.16, -r*0.30, -r*0.10, -r*0.18);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2E8B4A';
    ctx.lineWidth = Math.max(1.4, r * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r*0.06, -r*0.16);
    ctx.quadraticCurveTo(r*0.06, -r*0.62, r*0.44, -r*0.62);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  ctx.strokeStyle = 'rgba(42,38,34,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

module.exports = {
  bindContext: bindContext,
  hudState: HUDSTATE,
  metrics: metrics,
  paint: paint,
  paintProfiled: paintProfiled,
  SKIP: SKIP,
  drawSky: drawSky,
  drawSkyProps: drawSkyProps,
  drawChiliCoin: drawChiliCoin,
  drawGoodPreview: drawGoodPreview,
  drawSkinAvatar: drawSkinAvatar,
  drawFaceIcon: drawFaceIcon,
  drawTraps: drawTraps,
  drawPortals: drawPortals,
  drawRouteMarks: drawRouteMarks,
  drawRouteMap: drawRouteMap,
  drawSoupGauge: drawSoupGauge,
  playBtns: playBtns,
  settingsBtn: settingsBtn,
  drawSettingsBtn: drawSettingsBtn,
  __tcv: function(){ return { created: TCV_CREATED, clears: TCV_CLEARS, live: TCV_N }; },
  drawPlayButtons: drawPlayButtons,
  FONT: FONT,
  C: C
};
