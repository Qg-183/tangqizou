/* ============================================================
 * home_art.js —— 主菜单美术资源（纯绘制，不碰 wx、不改玩法）
 *
 * 一张「山城夜游」插画：洪崖洞吊脚楼、千厮门大桥、两江交汇、
 * 长江索道、轻轨穿楼、山城梯坎、灯笼、辣椒串、方言招牌。
 * 静态部分烘焙进离屏画布（只画一次），动态部分每帧轻量重绘
 * （灯笼摇、江面碎光、雾带、萤火）。
 *
 * 所有函数都自己接管 ctx 变量，所以既能在主画布上直绘，
 * 也能在离屏画布上烘焙——同一个函数两处复用。
 * ============================================================ */

var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';
var SERIF = '"STKaiti","KaiTi","Kaiti SC","Songti SC","SimSun",serif';

/* 配色：暖金 / 火锅红 / 深棕 + 深蓝紫夜景 */
var K = {
  sky0:  '#0D1028',
  sky1:  '#1B1B40',
  sky2:  '#332554',
  sky3:  '#5A2F49',
  glow:  '#E8A03C',
  gold:  '#F0D98A',
  goldD: '#C89A48',
  goldL: '#FFEFC0',
  red:   '#D8402A',
  redD:  '#8E1F12',
  brown: '#3A2A1E',
  cream: '#F7EFE0',
  wood:  '#5A3A26',
  woodD: '#3A2418'
};

var c = null;             // 当前绘制的 ctx
var BAKED = null;         // 烘焙好的背景
var BAKED_RS = -1;
var BAKE_FAILED = false;

function setCtx(x){ c = x; }

function rr(x, y, w, h, r){
  r = Math.min(r, Math.min(w, h) / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function fillRR(x, y, w, h, r, col){
  c.fillStyle = col;
  rr(x, y, w, h, r);
  c.fill();
}

/* 稳定伪随机：同一个 index 永远同一个值，画面不会每帧抖 */
function h1(i){
  var v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}
function h2(i){
  var v = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  return v - Math.floor(v);
}

/* ---------------- 天空与远山 ---------------- */

function paintSky(W, H){
  var g = c.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, K.sky0);
  g.addColorStop(0.34, K.sky1);
  g.addColorStop(0.62, K.sky2);
  g.addColorStop(0.86, K.sky3);
  g.addColorStop(1, '#6B3A4E');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);

  /* 城市上空的暖光：所有灯都往天上打，夜空才不会死黑 */
  var gl = c.createRadialGradient(W * 0.62, H * 0.62, 20, W * 0.62, H * 0.62, W * 0.72);
  gl.addColorStop(0, 'rgba(232,160,60,.30)');
  gl.addColorStop(0.42, 'rgba(216,84,42,.13)');
  gl.addColorStop(1, 'rgba(216,84,42,0)');
  c.fillStyle = gl;
  c.fillRect(0, 0, W, H);

  /* 星 */
  for (var i=0;i<170;i++){
    var x = h1(i) * W, y = h2(i) * H * 0.55;
    var a = 0.10 + h1(i + 77) * 0.45;
    var s = 0.7 + h2(i + 31) * 1.1;
    c.fillStyle = 'rgba(255,246,226,' + a.toFixed(2) + ')';
    c.fillRect(x, y, s, s);
  }

  /* 月：一小团冷光，被暖雾压住 */
  var mx = W * 0.14, my = H * 0.12;
  var mg = c.createRadialGradient(mx, my, 2, mx, my, 74);
  mg.addColorStop(0, 'rgba(255,248,228,.55)');
  mg.addColorStop(0.3, 'rgba(255,240,208,.16)');
  mg.addColorStop(1, 'rgba(255,240,208,0)');
  c.fillStyle = mg;
  c.beginPath(); c.arc(mx, my, 74, 0, Math.PI*2); c.fill();
  c.fillStyle = 'rgba(255,250,235,.72)';
  c.beginPath(); c.arc(mx, my, 13, 0, Math.PI*2); c.fill();

  /* 远山：三层，越远越紫 */
  var ridges = [
    { y: H * 0.50, a: 'rgba(58,48,92,.55)', k: 0.9 },
    { y: H * 0.545, a: 'rgba(44,36,74,.72)', k: 1.35 },
    { y: H * 0.585, a: 'rgba(30,24,52,.88)', k: 1.9 }
  ];
  for (var r=0;r<ridges.length;r++){
    var R0 = ridges[r];
    c.fillStyle = R0.a;
    c.beginPath();
    c.moveTo(0, H);
    for (var px=0; px<=W; px+=12){
      var v = Math.sin(px * 0.008 * R0.k + r * 2.1) * 16
            + Math.sin(px * 0.021 * R0.k + r) * 8
            + Math.sin(px * 0.004 * R0.k) * 22;
      c.lineTo(px, R0.y + v);
    }
    c.lineTo(W, H);
    c.closePath();
    c.fill();
  }
}

/* 极远处的城市轮廓：一片密密的暗楼 + 零星窗光 */
function paintFarCity(W, H){
  var base = H * 0.45;
  for (var i=0;i<74;i++){
    var x = (i * 13.7) % W;
    var w = 8 + h1(i) * 22;
    var ht = 18 + h2(i) * 74;
    c.fillStyle = 'rgba(22,18,42,.92)';
    c.fillRect(x, base - ht, w, ht + 4);
    /* 窗 */
    var rows = Math.floor(ht / 9);
    for (var r=0;r<rows;r++){
      if (h1(i * 31 + r) > 0.55){
        c.fillStyle = h1(i + r * 3) > 0.5 ? 'rgba(255,206,130,.55)' : 'rgba(190,220,255,.34)';
        c.fillRect(x + 2, base - ht + 3 + r * 9, 1.6, 2.2);
      }
    }
  }
}

/* ---------------- 千厮门大桥（斜拉桥） ---------------- */

/* 桥在画面上半部：桥面压在天际线上，两座 A 形塔的塔顶正好从按钮上沿露出来。
   这是主菜单最容易认出的一个重庆符号，位置偏一点就白画了。 */
function paintBridge(W, H){
  var deckY = H * 0.42;
  var x0 = W * 0.28, x1 = W * 1.02;

  /* 桥面 */
  var dg = c.createLinearGradient(0, deckY - 6, 0, deckY + 12);
  dg.addColorStop(0, '#2C2440');
  dg.addColorStop(1, '#151026');
  c.fillStyle = dg;
  c.fillRect(x0, deckY, x1 - x0, 14);

  /* 桥面灯带：暖金一线，夜景里最抢眼 */
  c.fillStyle = 'rgba(255,214,140,.85)';
  c.fillRect(x0, deckY - 1, x1 - x0, 1.6);
  c.fillStyle = 'rgba(255,190,110,.22)';
  c.fillRect(x0, deckY, x1 - x0, 5);

  /* 两座 A 形塔：塔高按画面上部留白定，塔顶落在 y≈70 左右，
     正好从顶部状态条下面探出来，既显眼又不压字 */
  var towers = [{ x: W * 0.435, h: 152 }, { x: W * 0.665, h: 128 }];
  for (var t=0;t<towers.length;t++){
    var tx = towers[t].x, th = towers[t].h;
    var topY = deckY - th;

    /* 塔身 */
    c.fillStyle = '#3B2438';
    c.beginPath();
    c.moveTo(tx - 9, deckY + 6);
    c.lineTo(tx - 3, topY);
    c.lineTo(tx + 3, topY);
    c.lineTo(tx + 9, deckY + 6);
    c.closePath();
    c.fill();
    /* 塔上门柱之间的横撑 */
    c.fillStyle = '#4A2C42';
    c.fillRect(tx - 7, topY + 26, 14, 3);
    c.fillRect(tx - 8, topY + 54, 16, 3);

    /* 拉索：扇形铺开，用亮线勾出"斜拉"的重量感 */
    c.strokeStyle = 'rgba(255,214,150,.30)';
    c.lineWidth = 0.9;
    for (var s=0;s<11;s++){
      var ty = topY + 12 + s * 9;
      c.beginPath();
      c.moveTo(tx, ty);
      c.lineTo(tx - 62 - s * 9, deckY - 1);
      c.stroke();
      c.beginPath();
      c.moveTo(tx, ty);
      c.lineTo(tx + 62 + s * 9, deckY - 1);
      c.stroke();
    }
    /* 塔顶航空障碍灯 */
    var bg = c.createRadialGradient(tx, topY, 0, tx, topY, 16);
    bg.addColorStop(0, 'rgba(255,90,70,.85)');
    bg.addColorStop(1, 'rgba(255,90,70,0)');
    c.fillStyle = bg;
    c.beginPath(); c.arc(tx, topY, 16, 0, Math.PI*2); c.fill();
    c.fillStyle = '#FF6A50';
    c.beginPath(); c.arc(tx, topY, 2.4, 0, Math.PI*2); c.fill();
  }

  /* 桥上的车流：一排小亮点，让桥"活"起来 */
  for (var v=0;v<26;v++){
    var vx = x0 + 20 + ((v * 37) % (x1 - x0 - 40));
    var warm = v % 3 !== 0;
    c.fillStyle = warm ? 'rgba(255,236,190,.85)' : 'rgba(255,120,90,.8)';
    c.fillRect(vx, deckY + 4, 3.2, 1.8);
  }
}

/* ---------------- 洪崖洞：吊脚楼群 ---------------- */

function paintHonyadong(W, H){
  var baseX = W * 0.70, baseY = H * 0.475;
  var bw = W * 0.30;

  /* 崖壁：楼的底座是整块山石 */
  c.fillStyle = '#241A2C';
  c.beginPath();
  c.moveTo(baseX - 18, baseY + 6);
  c.lineTo(baseX + 10, baseY - 20);
  c.lineTo(baseX + bw - 40, baseY - 26);
  c.lineTo(baseX + bw + 20, baseY + 10);
  c.lineTo(baseX + bw + 20, baseY + 40);
  c.lineTo(baseX - 18, baseY + 40);
  c.closePath();
  c.fill();

  /* 五层吊脚楼：从下往上收，越上越窄。层高 22 是为了整栋楼落在
     页面中段，五层加起来 110px，不会顶到顶部状态条。 */
  var floors = 5;
  for (var f=0; f<floors; f++){
    var fl = floors - 1 - f;                     // 0 = 最下层
    var fw = bw * (1 - fl * 0.055);
    var fx = baseX + (bw - fw) * 0.42;
    var fh = 22 + fl * 1.0;
    var fy = baseY - (fl + 1) * 22;

    /* 木墙体 */
    var wg = c.createLinearGradient(fx, fy, fx, fy + fh);
    wg.addColorStop(0, '#6B3B26');
    wg.addColorStop(0.55, '#4A2718');
    wg.addColorStop(1, '#31190F');
    c.fillStyle = wg;
    c.fillRect(fx, fy, fw, fh);

    /* 一排暖窗：这是洪崖洞最标志性的东西 */
    var wn = Math.max(4, Math.floor(fw / 17));
    var gap = fw / wn;
    for (var i=0;i<wn;i++){
      var wx = fx + i * gap + gap * 0.22;
      var ww = gap * 0.52;
      var lit = h1(f * 13 + i) > 0.22;
      if (lit){
        var wgd = c.createLinearGradient(wx, fy + 8, wx, fy + fh - 5);
        wgd.addColorStop(0, '#FFE7A8');
        wgd.addColorStop(1, '#E8913C');
        c.fillStyle = wgd;
      } else {
        c.fillStyle = 'rgba(24,14,10,.9)';
      }
      c.fillRect(wx, fy + 7, ww, fh - 13);
      if (lit){
        /* 窗光外溢 */
        var wgl = c.createRadialGradient(wx + ww/2, fy + fh/2, 0, wx + ww/2, fy + fh/2, ww * 2.6);
        wgl.addColorStop(0, 'rgba(255,200,120,.30)');
        wgl.addColorStop(1, 'rgba(255,200,120,0)');
        c.fillStyle = wgl;
        c.beginPath(); c.arc(wx + ww/2, fy + fh/2, ww * 2.6, 0, Math.PI*2); c.fill();
      }
    }

    /* 窗棂格子 */
    c.strokeStyle = 'rgba(28,14,8,.55)';
    c.lineWidth = 0.8;
    for (var i2=0;i2<wn;i2++){
      var wx2 = fx + i2 * gap + gap * 0.22;
      c.beginPath();
      c.moveTo(wx2 + gap * 0.26, fy + 7);
      c.lineTo(wx2 + gap * 0.26, fy + fh - 6);
      c.stroke();
    }

    /* 飞檐：左侧翘角，吊脚楼的魂在这里 */
    c.fillStyle = '#1E120C';
    c.beginPath();
    c.moveTo(fx - 9, fy + 5);
    c.quadraticCurveTo(fx + fw * 0.5, fy - 9, fx + fw + 9, fy + 5);
    c.lineTo(fx + fw + 9, fy + 9);
    c.quadraticCurveTo(fx + fw * 0.5, fy - 3, fx - 9, fy + 9);
    c.closePath();
    c.fill();
    /* 檐口灯：一排小灯珠 */
    for (var L=0; L<Math.floor(fw/22); L++){
      var lx = fx + 10 + L * 22;
      c.fillStyle = 'rgba(255,190,120,.85)';
      c.beginPath(); c.arc(lx, fy + 7, 1.3, 0, Math.PI*2); c.fill();
    }
  }

  /* 顶部屋顶：一个大坡顶 + 翘角 */
  var topY = baseY - floors * 22;
  c.fillStyle = '#241524';
  c.beginPath();
  c.moveTo(baseX + 6, topY + 6);
  c.quadraticCurveTo(baseX + bw * 0.5, topY - 24, baseX + bw - 4, topY + 6);
  c.lineTo(baseX + bw - 4, topY + 11);
  c.quadraticCurveTo(baseX + bw * 0.5, topY - 14, baseX + 6, topY + 11);
  c.closePath();
  c.fill();

  /* 吊脚：最下层撑在崖壁上的木柱 */
  c.strokeStyle = 'rgba(38,22,14,.95)';
  c.lineWidth = 2.2;
  for (var p=0;p<7;p++){
    var px2 = baseX + 16 + p * (bw - 30) / 6;
    c.beginPath();
    c.moveTo(px2, baseY - 6);
    c.lineTo(px2 + 1.5, baseY + 26);
    c.stroke();
  }
}

/* ---------------- 长江索道 ---------------- */

function paintRopeway(W, H, T){
  var ax = -10, ay = H * 0.10;
  var bx = W * 0.735, by = H * 0.245;

  /* 缆 */
  c.strokeStyle = 'rgba(210,200,190,.28)';
  c.lineWidth = 1.1;
  c.beginPath();
  c.moveTo(ax, ay);
  c.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + 16, bx, by);
  c.stroke();

  /* 轿厢：挂在缆的 t=0.42 处，落在画面左侧的空白里 */
  var t = 0.42;
  var cx1 = (1-t)*(1-t)*ax + 2*(1-t)*t*((ax+bx)/2) + t*t*bx;
  var cy1 = (1-t)*(1-t)*ay + 2*(1-t)*t*((ay+by)/2+16) + t*t*by;
  var sway = Math.sin((T || 0) * 1.1) * 1.6;

  /* 挂臂 */
  c.strokeStyle = 'rgba(60,50,44,.9)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(cx1, cy1);
  c.lineTo(cx1 + sway, cy1 + 11);
  c.stroke();

  var bx0 = cx1 + sway - 15, by0 = cy1 + 11;

  /* 光晕：索道车厢是夜景里的一个亮点 */
  var g = c.createRadialGradient(cx1, by0 + 12, 2, cx1, by0 + 12, 46);
  g.addColorStop(0, 'rgba(255,206,130,.30)');
  g.addColorStop(1, 'rgba(255,206,130,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(cx1, by0 + 12, 46, 0, Math.PI*2); c.fill();

  /* 厢体 */
  var bg = c.createLinearGradient(bx0, by0, bx0, by0 + 26);
  bg.addColorStop(0, '#E8C378');
  bg.addColorStop(0.5, '#C89050');
  bg.addColorStop(1, '#8A5A2E');
  c.fillStyle = bg;
  rr(bx0, by0, 30, 26, 5); c.fill();
  /* 窗 */
  c.fillStyle = 'rgba(30,20,14,.75)';
  rr(bx0 + 4, by0 + 5, 22, 13, 3); c.fill();
  c.fillStyle = 'rgba(255,226,170,.34)';
  rr(bx0 + 5, by0 + 6, 20, 5, 2); c.fill();
  /* 顶 */
  c.fillStyle = '#6A3A22';
  rr(bx0 - 2, by0 - 3, 34, 5, 2); c.fill();
  /* 细线：勾一下厢体轮廓，别让它在暗背景里糊成一团 */
  c.strokeStyle = 'rgba(255,232,180,.35)';
  c.lineWidth = 1;
  rr(bx0, by0, 30, 26, 5); c.stroke();
}

/* ---------------- 轻轨穿楼 ---------------- */

function paintMonorail(W, H){
  var by = H * 0.245, bw = 118, bh = 88;
  var bx = W * 0.018;

  /* 楼体 */
  var g = c.createLinearGradient(bx, by, bx + bw, by + bh);
  g.addColorStop(0, '#2A2740');
  g.addColorStop(1, '#181428');
  c.fillStyle = g;
  c.fillRect(bx, by, bw, bh);

  /* 窗格 */
  for (var r=0;r<6;r++){
    for (var q=0;q<6;q++){
      var lit = h1(r * 9 + q * 3) > 0.45;
      c.fillStyle = lit ? 'rgba(255,198,120,.55)' : 'rgba(120,140,190,.12)';
      c.fillRect(bx + 7 + q * 19, by + 7 + r * 15, 11, 9);
    }
  }

  /* 穿楼的洞 */
  var holeY = by + 46, holeH = 26;
  c.fillStyle = '#0C0A16';
  c.fillRect(bx - 6, holeY, bw + 12, holeH);
  c.fillStyle = 'rgba(255,190,110,.12)';
  c.fillRect(bx - 6, holeY, bw + 12, 2);

  /* 车：一半在洞里，一半露在外面 */
  var tx = bx + 34, tw = 108, th = 18;
  var tg = c.createLinearGradient(0, holeY + 4, 0, holeY + 4 + th);
  tg.addColorStop(0, '#F0EDE6');
  tg.addColorStop(0.6, '#C8C4BC');
  tg.addColorStop(1, '#8A857E');
  c.fillStyle = tg;
  rr(tx, holeY + 4, tw, th, 6); c.fill();
  /* 红腰带 */
  c.fillStyle = '#C8341F';
  c.fillRect(tx + 3, holeY + 15, tw - 6, 3.4);
  /* 车窗 */
  for (var wq=0;wq<7;wq++){
    c.fillStyle = 'rgba(40,52,70,.85)';
    rr(tx + 7 + wq * 14, holeY + 7, 10, 7, 2); c.fill();
    c.fillStyle = 'rgba(255,240,200,.28)';
    c.fillRect(tx + 8 + wq * 14, holeY + 8, 8, 2);
  }
  /* 车头灯 */
  c.fillStyle = 'rgba(255,240,200,.9)';
  c.beginPath(); c.arc(tx + tw - 3, holeY + 13, 2.4, 0, Math.PI*2); c.fill();
  var hg = c.createRadialGradient(tx + tw - 3, holeY + 13, 0, tx + tw - 3, holeY + 13, 20);
  hg.addColorStop(0, 'rgba(255,240,200,.35)');
  hg.addColorStop(1, 'rgba(255,240,200,0)');
  c.fillStyle = hg;
  c.beginPath(); c.arc(tx + tw - 3, holeY + 13, 20, 0, Math.PI*2); c.fill();
}

/* ---------------- 两江交汇的江面 ---------------- */

function paintRiver(W, H){
  var top = H * 0.475;
  /* 长江偏深绿，嘉陵江偏青，中间是交汇的浑水 */
  var g = c.createLinearGradient(0, top, 0, H);
  g.addColorStop(0, '#1A1830');
  g.addColorStop(0.35, '#161B32');
  g.addColorStop(1, '#0C1120');
  c.fillStyle = g;
  c.fillRect(0, top, W, H - top);

  /* 两股水色，斜着交汇。改用径向渐变从交汇点往外化开，
     避免出现一条斜切的硬边——江面是软的，不能画成色块。 */
  c.save();
  c.globalAlpha = 0.5;
  var jl = c.createRadialGradient(W * 0.78, top + 20, 8, W * 0.78, top + 20, W * 0.55);
  jl.addColorStop(0, 'rgba(30,92,102,.42)');
  jl.addColorStop(1, 'rgba(18,56,72,0)');
  c.fillStyle = jl;
  c.fillRect(0, top, W, H - top);

  var cj = c.createRadialGradient(W * 0.24, top + 16, 6, W * 0.24, top + 16, W * 0.42);
  cj.addColorStop(0, 'rgba(104,90,62,.24)');
  cj.addColorStop(1, 'rgba(64,54,40,0)');
  c.fillStyle = cj;
  c.fillRect(0, top, W, H - top);
  c.restore();

  /* 岸上灯光的倒影。整块矩形会硬成一根竖条，等距碎块会排成阵列，
     所以这里用随机散布的扁横点：每个光源撒一片，越往下越稀越散越淡，
     横向抖动幅度随深度放大，看起来才像水面在晃。 */
  var beams = [
    { x: W * 0.30, w: 62,  len: 132, c: '255,214,140', a: 0.42 },  // 桥面灯带
    { x: W * 0.47, w: 48,  len: 112, c: '255,214,140', a: 0.30 },
    { x: W * 0.58, w: 44,  len: 100, c: '255,214,140', a: 0.24 },
    { x: W * 0.70, w: 84,  len: 160, c: '255,186,104', a: 0.46 },  // 洪崖洞
    { x: W * 0.81, w: 70,  len: 142, c: '255,186,104', a: 0.38 },
    { x: W * 0.90, w: 54,  len: 118, c: '255,196,120', a: 0.30 },
    { x: W * 0.96, w: 38,  len: 98,  c: '255,130,90',  a: 0.26 }   // 雄起竖幅
  ];
  for (var bi=0;bi<beams.length;bi++){
    var bm = beams[bi];
    for (var j=0;j<46;j++){
      /* 深度用平方分布：靠岸密，远处疏 */
      var t2 = Math.pow(h1(bi * 71 + j * 3), 1.7);
      var ry2 = top + 3 + t2 * bm.len;
      var spread = bm.w * (0.45 + t2 * 1.5);
      var rx2 = bm.x + (h2(bi * 37 + j * 5) - 0.5) * 2 * spread;
      var rw2 = 2.4 + h1(bi + j * 3) * (5 + t2 * 9);
      var ra = bm.a * (1 - t2 * 0.82) * (0.35 + h2(bi + j) * 0.65);
      c.fillStyle = 'rgba(' + bm.c + ',' + ra.toFixed(3) + ')';
      c.beginPath();
      c.ellipse(rx2, ry2, rw2 / 2, 1.1 + t2 * 1.4, 0, 0, Math.PI * 2);
      c.fill();
    }
  }

  /* 江面碎光：细小的反光点，一律往回收，别抢主体 */
  for (var i=0;i<110;i++){
    var rx = h1(i * 5) * W;
    var ry = top + 4 + h2(i * 7) * (H - top);
    var len = 3 + h1(i + 13) * 16;
    var a = 0.05 + h2(i + 3) * 0.16;
    var warm = h1(i + 41) > 0.35;
    c.fillStyle = warm
      ? 'rgba(255,196,120,' + a.toFixed(2) + ')'
      : 'rgba(150,200,255,' + (a * 0.7).toFixed(2) + ')';
    c.fillRect(rx, ry, 1.4, len);
  }

  /* 水波：几道很淡的横向亮带，让江面有起伏。压到几乎看不见的程度，
     一明显就会变成一根根横杠，把江面切成条。 */
  for (var wv=0;wv<7;wv++){
    var wy = top + 18 + wv * ((H - top) / 7.2);
    c.fillStyle = 'rgba(190,210,255,' + (0.022 - wv * 0.0022).toFixed(3) + ')';
    c.fillRect(0, wy, W, 3 + wv * 2);
  }

  /* 岸线：一条压在两条江交界处的暗边 */
  c.fillStyle = 'rgba(8,8,16,.55)';
  c.fillRect(0, top - 2, W, 2.4);
}

/* ---------------- 灯笼（可动） ---------------- */

function drawLantern(x, y, s, sway, hue){
  /* hue: 0 = 红灯笼，1 = 橘黄 */
  var g = c.createRadialGradient(x, y + 8 * s, 1, x, y + 8 * s, 26 * s);
  g.addColorStop(0, hue ? 'rgba(255,206,130,.42)' : 'rgba(255,120,80,.40)');
  g.addColorStop(1, 'rgba(255,120,80,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y + 8 * s, 26 * s, 0, Math.PI*2); c.fill();

  c.save();
  c.translate(x, y);
  c.rotate(sway);

  /* 吊绳 */
  c.strokeStyle = 'rgba(255,220,170,.35)';
  c.lineWidth = 0.9 * s;
  c.beginPath(); c.moveTo(0, -10 * s); c.lineTo(0, 0); c.stroke();

  /* 灯身 */
  var b = c.createRadialGradient(-2 * s, 4 * s, 1, 0, 6 * s, 12 * s);
  if (hue){
    b.addColorStop(0, '#FFEFC0');
    b.addColorStop(0.55, '#F0B354');
    b.addColorStop(1, '#C07424');
  } else {
    b.addColorStop(0, '#FFC9A0');
    b.addColorStop(0.5, '#E04A2C');
    b.addColorStop(1, '#9E1E10');
  }
  c.fillStyle = b;
  c.beginPath();
  c.ellipse(0, 7 * s, 9 * s, 11 * s, 0, 0, Math.PI*2);
  c.fill();

  /* 竹骨 */
  c.strokeStyle = 'rgba(120,40,20,.30)';
  c.lineWidth = 0.7 * s;
  for (var i=-1;i<=1;i++){
    c.beginPath();
    c.ellipse(0, 7 * s, Math.abs(i) === 0 ? 9 * s : 5.4 * s, 11 * s, 0, 0, Math.PI*2);
    c.stroke();
  }

  /* 上下箍 */
  c.fillStyle = '#8A5A20';
  c.fillRect(-4.5 * s, -1.4 * s, 9 * s, 2.6 * s);
  c.fillRect(-3.6 * s, 16.4 * s, 7.2 * s, 2.4 * s);
  /* 流苏 */
  c.strokeStyle = '#E8B85C';
  c.lineWidth = 1.1 * s;
  c.beginPath(); c.moveTo(0, 18.8 * s); c.lineTo(0, 26 * s); c.stroke();
  c.restore();
}

/* ---------------- 辣椒串 ---------------- */

function drawChiliString(x, y, n, s){
  var px = x, py = y;
  c.strokeStyle = 'rgba(120,80,40,.75)';
  c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(x, y - 8); c.quadraticCurveTo(x + n * 4 * s, y + 4, x + n * 7 * s, y + 6); c.stroke();
  for (var i=0;i<n;i++){
    var cx2 = x + i * 7 * s, cy2 = y + Math.sin(i * 0.9) * 3;
    c.save();
    c.translate(cx2, cy2);
    c.rotate(0.5 + i * 0.25);
    c.fillStyle = i % 2 ? '#C8341F' : '#D8402A';
    c.beginPath();
    c.ellipse(0, 6 * s, 2.6 * s, 7 * s, 0, 0, Math.PI*2);
    c.fill();
    c.fillStyle = 'rgba(255,150,120,.55)';
    c.beginPath();
    c.ellipse(-0.8 * s, 3 * s, 0.9 * s, 2.6 * s, 0, 0, Math.PI*2);
    c.fill();
    c.restore();
  }
}

/* ---------------- 山城梯坎（前景石梯） ---------------- */

function paintStairs(W, H){
  var baseY = H;
  var steps = 6;
  for (var i=0;i<steps;i++){
    var y = baseY - i * 11 - 4;
    var x = -20 - i * 6;
    var w = 210 + i * 30;
    var g = c.createLinearGradient(0, y - 11, 0, y);
    g.addColorStop(0, i % 2 ? '#3E3A48' : '#34303E');
    g.addColorStop(1, '#1A1722');
    c.fillStyle = g;
    c.fillRect(x, y - 11, w, 11);
    c.fillStyle = 'rgba(255,206,140,.10)';
    c.fillRect(x, y - 11, w, 1.2);
  }
  /* 石缝里的草 */
  c.strokeStyle = 'rgba(90,120,80,.35)';
  c.lineWidth = 1;
  for (var g2=0; g2<9; g2++){
    var gx = 10 + g2 * 26, gy = H - 18 - (g2 % 3) * 11;
    c.beginPath();
    c.moveTo(gx, gy);
    c.quadraticCurveTo(gx + 2, gy - 5, gx + 5, gy - 7);
    c.stroke();
  }
}

/* ---------------- 方言招牌 ---------------- */

function paintSigns(W, H){
  /* 右侧竖幅「雄起」：必须完整露出来。功能按钮列的右边界是 914，
     所以竖幅从左 923 起、宽 32，正好塞进右边那条 46px 的空隙里，
     不会被任何按钮盖住一半。字号跟着收，26px 塞不进 32px 宽。 */
  var sw = 32, sx = W - sw - 5, sy = H * 0.215, sh = 124;
  var g = c.createLinearGradient(sx, 0, sx + sw, 0);
  g.addColorStop(0, '#8E1F12');
  g.addColorStop(0.45, '#C8341F');
  g.addColorStop(1, '#7A180D');
  c.fillStyle = g;
  c.fillRect(sx, sy, sw, sh);
  c.strokeStyle = 'rgba(240,200,120,.55)';
  c.lineWidth = 1.4;
  c.strokeRect(sx + 2.5, sy + 2.5, sw - 5, sh - 5);
  c.fillStyle = '#F5D98A';
  c.font = '700 20px ' + SERIF;
  c.textAlign = 'center';
  c.fillText('雄', sx + sw/2, sy + 34);
  c.fillText('起', sx + sw/2, sy + 64);
  c.font = '600 9px ' + FONT;
  c.fillStyle = 'rgba(245,217,138,.7)';
  c.fillText('巴适', sx + sw/2, sy + 92);
  c.fillText('得板', sx + sw/2, sy + 105);

  /* 左侧木牌「巴适」：靠在左下角的山城石梯上，插在台阶缝里。
     悬在江面上会显得飘，落在石梯上才像街上真挂的牌子。 */
  var px = W * 0.242, py = H * 0.935;
  c.save();
  c.translate(px, py);
  /* 两根斜撑，把牌子"钉"在台阶上 */
  c.strokeStyle = 'rgba(52,34,22,.9)';
  c.lineWidth = 2.4;
  c.beginPath(); c.moveTo(-14, 12); c.lineTo(-9, -6); c.stroke();
  c.beginPath(); c.moveTo(13, 11); c.lineTo(8, -5); c.stroke();

  c.rotate(-0.045);
  c.fillStyle = 'rgba(30,18,10,.92)';
  rr(-26, -15, 52, 30, 5); c.fill();
  c.strokeStyle = 'rgba(240,200,130,.45)';
  c.lineWidth = 1.2;
  rr(-26, -15, 52, 30, 5); c.stroke();
  c.fillStyle = '#E8C378';
  c.font = '700 17px ' + SERIF;
  c.textAlign = 'center';
  c.fillText('巴适', 0, 6);
  c.restore();
  c.textAlign = 'left';
}

/* ---------------- 主体夜景 ---------------- */

/* 静态层（烘焙用）：天空 / 远城 / 桥 / 洪崖洞 / 轻轨 / 江面 / 梯坎 / 招牌。
   梯坎要排在招牌之前——「巴适」木牌是插在台阶上的，得压在最上面。 */
function paintNightStatic(W, H){
  paintSky(W, H);
  paintFarCity(W, H);
  paintBridge(W, H);
  paintHonyadong(W, H);
  paintMonorail(W, H);
  paintRiver(W, H);
  paintStairs(W, H);
  paintSigns(W, H);
}

/* 动态层：灯笼、索道、雾、萤火。都很便宜，每帧画不会有压力 */
function paintNightDynamic(W, H, T){
  paintRopeway(W, H, T);

  /* 雾带：江面上两条，压住远处细节，画面才透气 */
  var bands = [
    { y: H * 0.50, a: 0.09, sp: 6 },
    { y: H * 0.58, a: 0.12, sp: -9 }
  ];
  for (var b=0;b<bands.length;b++){
    var off = (T * bands[b].sp) % (W + 240);
    var g = c.createLinearGradient(0, bands[b].y - 16, 0, bands[b].y + 16);
    g.addColorStop(0, 'rgba(226,214,238,0)');
    g.addColorStop(0.5, 'rgba(226,214,238,' + bands[b].a + ')');
    g.addColorStop(1, 'rgba(226,214,238,0)');
    c.fillStyle = g;
    c.fillRect(-off, bands[b].y - 16, W + 240, 32);
    c.fillRect(-off + W + 240, bands[b].y - 16, W + 240, 32);
  }

  /* 灯笼：檐下挂一溜，微微摇。只在画面上缘和右侧洪崖洞檐口，
     中间那块要留给 LOGO 和按钮，别去抢位置。 */
  var lamps = [
    { x: W * 0.372, y: H * 0.055, s: 0.92, hue: 0 },
    { x: W * 0.418, y: H * 0.135, s: 0.74, hue: 1 },
    { x: W * 0.885, y: H * 0.075, s: 0.86, hue: 0 },
    { x: W * 0.968, y: H * 0.145, s: 0.96, hue: 0 }
  ];
  for (var i=0;i<lamps.length;i++){
    var L = lamps[i];
    drawLantern(L.x, L.y, L.s, Math.sin(T * 1.3 + i * 1.7) * 0.05, L.hue);
  }

  /* 辣椒串：挂在洪崖洞左侧檐口，纯装饰不占界面位置 */
  drawChiliString(W * 0.702, H * 0.115, 6, 0.92);
  drawChiliString(W * 0.742, H * 0.098, 5, 0.80);

  /* 萤火：极淡的小光点，夜景的呼吸。只放在下半部江面附近 */
  for (var f=0;f<16;f++){
    var fx = (h1(f * 3) * W + Math.sin(T * 0.5 + f) * 12) % W;
    var fy = H * 0.56 + h2(f * 5) * H * 0.34 + Math.sin(T * 0.8 + f * 2) * 7;
    var a2 = 0.10 + 0.16 * (0.5 + 0.5 * Math.sin(T * 2 + f));
    c.fillStyle = 'rgba(255,230,160,' + a2.toFixed(2) + ')';
    c.beginPath(); c.arc(fx, fy, 1.5, 0, Math.PI*2); c.fill();
  }
}

/* 离屏烘焙：整张静态背景只画一次，之后每帧只画动态层 */
function ensureBaked(W, H, RS){
  if (BAKED && BAKED_RS === RS) return BAKED;
  if (BAKE_FAILED) return null;
  var cv = null;
  try {
    if (typeof document !== 'undefined' && document.createElement) cv = document.createElement('canvas');
    else if (typeof wx !== 'undefined' && wx.createCanvas) cv = wx.createCanvas();
  } catch (e){ cv = null; }
  if (!cv) { BAKE_FAILED = true; return null; }

  cv.width = Math.round(W * RS);
  cv.height = Math.round(H * RS);
  var octx = cv.getContext('2d');
  if (!octx) { BAKE_FAILED = true; return null; }

  var keep = c;
  c = octx;
  c.save();
  c.scale(RS, RS);
  paintNightStatic(W, H);
  c.restore();
  /* 四角压暗：把注意力收到中间的面板与按钮上 */
  var vg = octx.createRadialGradient(W * RS * 0.5, H * RS * 0.46, H * RS * 0.28,
                                     W * RS * 0.5, H * RS * 0.5, W * RS * 0.78);
  vg.addColorStop(0, 'rgba(8,6,16,0)');
  vg.addColorStop(1, 'rgba(8,6,16,.55)');
  octx.fillStyle = vg;
  octx.fillRect(0, 0, cv.width, cv.height);
  c = keep;

  BAKED = cv; BAKED_RS = RS;
  return cv;
}

/* 对外：把整张菜单背景画到当前 ctx（自动走烘焙 + 动态层） */
function paintMenuBackground(ctx, W, H, T, RS){
  var keep = c;
  c = ctx;
  RS = RS || 1;
  var baked = ensureBaked(W, H, RS);
  if (baked){
    ctx.drawImage(baked, 0, 0, W, H);
  } else {
    paintNightStatic(W, H);
  }
  paintNightDynamic(W, H, T);
  c = keep;
}

/* ---------------- LOGO：烫起走 ---------------- */

/* 主标题用书法感的衬线字 + 金色渐变 + 描边 + 印章，
   下面压一条毛笔飞白，最后补一段山城天际线剪影。 */
function drawLogo(x, y, s, T){
  c.save();
  c.translate(x, y);
  c.scale(s, s);

  /* 背后暖光 */
  var g = c.createRadialGradient(96, 34, 4, 96, 34, 130);
  g.addColorStop(0, 'rgba(255,200,110,.24)');
  g.addColorStop(1, 'rgba(255,200,110,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(96, 34, 130, 0, Math.PI*2); c.fill();

  /* 主字 */
  c.textAlign = 'center';
  c.font = '800 66px ' + SERIF;
  /* 阴影先来一层，金色才有厚度 */
  c.fillStyle = 'rgba(60,20,10,.55)';
  c.fillText('烫起走', 96 + 2.5, 40 + 3);
  c.strokeStyle = 'rgba(90,40,10,.55)';
  c.lineWidth = 5;
  c.strokeText('烫起走', 96, 40);

  var tg = c.createLinearGradient(0, -24, 0, 44);
  tg.addColorStop(0, '#FFF6D8');
  tg.addColorStop(0.34, '#F5D98A');
  tg.addColorStop(0.62, '#D8A548');
  tg.addColorStop(1, '#F0C878');
  c.fillStyle = tg;
  c.fillText('烫起走', 96, 40);

  /* 高光：左上角那一抹亮，避免整块平金 */
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.restore();

  /* 飞白：一道从右往左收的笔触 */
  c.strokeStyle = 'rgba(240,217,138,.62)';
  c.lineWidth = 3.4;
  c.beginPath();
  c.moveTo(18, 52);
  c.quadraticCurveTo(92, 62, 168, 48);
  c.stroke();
  c.strokeStyle = 'rgba(240,217,138,.22)';
  c.lineWidth = 7;
  c.beginPath();
  c.moveTo(26, 56);
  c.quadraticCurveTo(92, 66, 160, 52);
  c.stroke();

  /* 副标题 */
  c.font = '700 17px ' + FONT;
  c.fillStyle = 'rgba(247,239,224,.80)';
  c.fillText('山城奇遇 · 火锅解局！', 96, 82);

  /* 印章：朱红小方块，一个「烫」字 */
  c.save();
  c.translate(176, -6);
  c.rotate(0.06);
  c.fillStyle = 'rgba(200,52,31,.92)';
  rr(-13, -13, 26, 26, 4); c.fill();
  c.strokeStyle = 'rgba(255,226,200,.55)';
  c.lineWidth = 1;
  rr(-11.5, -11.5, 23, 23, 3); c.stroke();
  c.fillStyle = '#FFF1E0';
  c.font = '700 15px ' + SERIF;
  c.fillText('烫', 0, 6);
  c.restore();

  /* 右侧天际线剪影：一条细线，把标题和城市连起来 */
  c.strokeStyle = 'rgba(240,217,138,.45)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(186, 30);
  c.lineTo(198, 30);
  c.lineTo(198, 12);
  c.lineTo(204, 12);
  c.lineTo(204, 24);
  c.lineTo(212, 24);
  c.lineTo(212, -2);
  c.lineTo(218, -2);
  c.lineTo(218, 30);
  c.lineTo(230, 30);
  c.stroke();
  c.fillStyle = 'rgba(255,220,150,.75)';
  c.fillRect(213.5, 2, 3, 2.4);

  c.restore();
  c.textAlign = 'left';
}

/* ---------------- 吉祥物：抱着火锅的熊猫 ---------------- */

function drawPanda(x, y, s, T){
  var bob = Math.sin((T || 0) * 1.6) * 1.6;
  c.save();
  c.translate(x, y + bob);
  c.scale(s, s);

  /* 底光 */
  var g = c.createRadialGradient(0, 10, 4, 0, 10, 62);
  g.addColorStop(0, 'rgba(255,190,110,.22)');
  g.addColorStop(1, 'rgba(255,190,110,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 10, 62, 0, Math.PI*2); c.fill();

  /* 身子 */
  c.fillStyle = '#F4F1EA';
  c.beginPath();
  c.ellipse(0, 8, 27, 30, 0, 0, Math.PI*2);
  c.fill();
  /* 黑色肩带 */
  c.fillStyle = '#2A2622';
  c.beginPath();
  c.ellipse(-19, 4, 9, 15, -0.24, 0, Math.PI*2);
  c.fill();
  c.beginPath();
  c.ellipse(19, 4, 9, 15, 0.24, 0, Math.PI*2);
  c.fill();

  /* 腿 */
  c.fillStyle = '#2A2622';
  c.beginPath(); c.ellipse(-15, 32, 11, 9, 0, 0, Math.PI*2); c.fill();
  c.beginPath(); c.ellipse(15, 32, 11, 9, 0, 0, Math.PI*2); c.fill();

  /* 火锅：一口小红锅，热气腾腾 */
  var potY = 12;
  /* 热气 */
  c.strokeStyle = 'rgba(255,236,200,.34)';
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  for (var i=0;i<3;i++){
    var ph = (T * 0.9 + i * 0.7) % 1;
    var hy = potY - 6 - ph * 22;
    var a = (1 - ph) * 0.45;
    c.strokeStyle = 'rgba(255,236,200,' + a.toFixed(2) + ')';
    c.beginPath();
    c.moveTo(-8 + i * 8, hy);
    c.quadraticCurveTo(-4 + i * 8 + Math.sin(T * 3 + i) * 3, hy - 5, -8 + i * 8, hy - 10);
    c.stroke();
  }
  c.lineCap = 'butt';

  /* 锅体 */
  var pg = c.createLinearGradient(0, potY, 0, potY + 20);
  pg.addColorStop(0, '#E8543A');
  pg.addColorStop(1, '#9E2413');
  c.fillStyle = pg;
  c.beginPath();
  c.ellipse(0, potY + 7, 20, 12, 0, 0, Math.PI*2);
  c.fill();
  /* 锅口红油 */
  c.fillStyle = '#C8341F';
  c.beginPath(); c.ellipse(0, potY - 1, 20, 6.5, 0, 0, Math.PI*2); c.fill();
  c.fillStyle = 'rgba(255,160,90,.85)';
  c.beginPath(); c.ellipse(0, potY - 1, 16, 4.6, 0, 0, Math.PI*2); c.fill();
  /* 漂浮的辣椒和花椒 */
  c.fillStyle = '#8E1F12';
  c.beginPath(); c.ellipse(-6, potY - 2, 3.4, 1.6, 0.3, 0, Math.PI*2); c.fill();
  c.beginPath(); c.ellipse(5, potY + 0.5, 3, 1.5, -0.2, 0, Math.PI*2); c.fill();
  c.fillStyle = '#5A3A20';
  c.beginPath(); c.arc(1, potY - 2.5, 1.3, 0, Math.PI*2); c.fill();
  /* 锅耳 */
  c.strokeStyle = '#8E2413';
  c.lineWidth = 3;
  c.beginPath(); c.arc(-20, potY + 4, 4, 0, Math.PI*2); c.stroke();
  c.beginPath(); c.arc(20, potY + 4, 4, 0, Math.PI*2); c.stroke();

  /* 手臂抱住锅 */
  c.fillStyle = '#2A2622';
  c.beginPath(); c.ellipse(-18, potY + 6, 7, 5, 0.5, 0, Math.PI*2); c.fill();
  c.beginPath(); c.ellipse(18, potY + 6, 7, 5, -0.5, 0, Math.PI*2); c.fill();

  /* 头 */
  c.fillStyle = '#F7F4EC';
  c.beginPath(); c.arc(0, -26, 21, 0, Math.PI*2); c.fill();
  /* 耳朵 */
  c.fillStyle = '#2A2622';
  c.beginPath(); c.arc(-17, -42, 8, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(17, -42, 8, 0, Math.PI*2); c.fill();
  /* 黑眼圈 */
  c.save();
  c.translate(0, -27);
  c.rotate(-0.16);
  c.beginPath(); c.ellipse(-8.4, 0, 6.6, 8.2, 0, 0, Math.PI*2); c.fill();
  c.restore();
  c.save();
  c.translate(0, -27);
  c.rotate(0.16);
  c.beginPath(); c.ellipse(8.4, 0, 6.6, 8.2, 0, 0, Math.PI*2); c.fill();
  c.restore();
  /* 眼睛 */
  c.fillStyle = '#F7F4EC';
  c.beginPath(); c.arc(-8, -28, 2.6, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(8, -28, 2.6, 0, Math.PI*2); c.fill();
  /* 眨眼：偶尔闭一下，静态插画里也多一点活气 */
  var blink = (Math.sin(T * 0.9) > 0.985) ? 1 : 0;
  c.fillStyle = '#1A1714';
  if (blink){
    c.fillRect(-10.4, -28.6, 5, 1.4);
    c.fillRect(5.4, -28.6, 5, 1.4);
  } else {
    c.beginPath(); c.arc(-8, -28, 1.5, 0, Math.PI*2); c.fill();
    c.beginPath(); c.arc(8, -28, 1.5, 0, Math.PI*2); c.fill();
  }
  /* 鼻子 */
  c.fillStyle = '#2A2622';
  c.beginPath(); c.ellipse(0, -21, 3, 2.2, 0, 0, Math.PI*2); c.fill();
  /* 嘴 */
  c.strokeStyle = '#2A2622';
  c.lineWidth = 1.3;
  c.beginPath(); c.arc(-2.6, -18.4, 3, 0.2, 1.5); c.stroke();
  c.beginPath(); c.arc(2.6, -18.4, 3, 1.6, 2.9); c.stroke();
  /* 腮红 */
  c.fillStyle = 'rgba(232,110,90,.30)';
  c.beginPath(); c.arc(-15, -21, 4, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(15, -21, 4, 0, Math.PI*2); c.fill();

  c.restore();
}

/* ---------------- 图标（原创，统一 1 单位 = 1px，画在给定尺寸内） ---------------- */

/* 所有图标共用一个描边风格：金色细线 + 少量实心块，
   保证一排按钮上的图形语言一致。 */
function drawIcon(name, x, y, size, col, col2){
  col = col || '#6B4A12';
  col2 = col2 || col;
  var s = size / 22;
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.strokeStyle = col;
  c.fillStyle = col;
  c.lineWidth = 1.9;
  c.lineCap = 'round';
  c.lineJoin = 'round';

  if (name === 'run'){
    /* 一个跑动的小人 */
    c.beginPath(); c.arc(3, -8, 2.6, 0, Math.PI*2); c.fill();
    c.beginPath();
    c.moveTo(2, -5);
    c.lineTo(-1, 1);
    c.lineTo(-6, 4);
    c.stroke();
    c.beginPath();
    c.moveTo(-1, 1);
    c.lineTo(4, 5);
    c.lineTo(3, 9);
    c.stroke();
    c.beginPath();
    c.moveTo(1, -3);
    c.lineTo(6, -4);
    c.stroke();
    c.beginPath();
    c.moveTo(-1, 1);
    c.lineTo(-3, 7);
    c.stroke();
  } else if (name === 'duo'){
    /* 两个人并肩 */
    c.beginPath(); c.arc(-3.5, -7, 2.5, 0, Math.PI*2); c.fill();
    c.beginPath(); c.arc(4.5, -5.5, 2.2, 0, Math.PI*2); c.fill();
    c.beginPath(); c.moveTo(-3.5, -3.6); c.lineTo(-3.5, 3); c.stroke();
    c.beginPath(); c.moveTo(-7, 3); c.lineTo(0, 3); c.stroke();
    c.beginPath(); c.moveTo(4.5, -2.4); c.lineTo(4.5, 3); c.stroke();
    c.beginPath(); c.moveTo(1.6, 3); c.lineTo(7.6, 3); c.stroke();
    c.beginPath(); c.moveTo(-3.5, -1.6); c.lineTo(-6.4, 1); c.stroke();
    c.beginPath(); c.moveTo(4.5, -0.6); c.lineTo(7.2, 1.4); c.stroke();
  } else if (name === 'trophy'){
    c.beginPath();
    c.moveTo(-5.6, -8.4); c.lineTo(5.6, -8.4);
    c.lineTo(5.0, -2.6);
    c.quadraticCurveTo(0, 2.4, -5.0, -2.6);
    c.closePath();
    c.fill();
    c.beginPath(); c.moveTo(-5.6, -7); c.quadraticCurveTo(-10, -6, -9, -3); c.stroke();
    c.beginPath(); c.moveTo(5.6, -7); c.quadraticCurveTo(10, -6, 9, -3); c.stroke();
    c.beginPath(); c.moveTo(0, 2); c.lineTo(0, 6); c.stroke();
    c.beginPath(); c.moveTo(-5.4, 8.4); c.lineTo(5.4, 8.4); c.stroke();
    c.beginPath(); c.moveTo(-3.4, 6); c.lineTo(3.4, 6); c.stroke();
  } else if (name === 'shop'){
    /* 集市：带篷的小摊 */
    c.beginPath(); c.moveTo(-9, -3.4); c.lineTo(9, -3.4); c.lineTo(9, 8.4); c.lineTo(-9, 8.4); c.closePath();
    c.stroke();
    for (var i=0;i<4;i++){
      c.fillStyle = i % 2 ? col : col2;
      c.beginPath();
      c.moveTo(-9 + i * 4.5, -3.4);
      c.lineTo(-9 + (i + 1) * 4.5, -3.4);
      c.lineTo(-9 + (i + 1) * 4.5, -8);
      c.lineTo(-9 + i * 4.5, -8);
      c.closePath();
      c.fill();
    }
    c.beginPath(); c.moveTo(-9, -3.4); c.lineTo(9, -3.4); c.stroke();
    c.beginPath(); c.moveTo(-3.4, 8.4); c.lineTo(-3.4, 1.6); c.stroke();
    c.beginPath(); c.moveTo(3.4, 8.4); c.lineTo(3.4, 1.6); c.stroke();
  } else if (name === 'rank'){
    c.fillStyle = col;
    c.fillRect(-8.6, 0, 5.4, 8.6);
    c.fillRect(-2.7, -5.4, 5.4, 14);
    c.fillRect(3.2, -2.6, 5.4, 11.2);
    c.strokeStyle = 'rgba(255,255,255,.55)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(-8.6, 2.4); c.lineTo(-3.2, 2.4); c.stroke();
    c.beginPath(); c.moveTo(-2.7, -3); c.lineTo(2.7, -3); c.stroke();
    c.beginPath(); c.moveTo(3.2, 0); c.lineTo(8.6, 0); c.stroke();
  } else if (name === 'star'){
    /* 五角星 + 山形，对应"实景漫游" */
    c.beginPath();
    for (var k=0;k<10;k++){
      var ang = -Math.PI/2 + k * Math.PI/5;
      var rad = k % 2 ? 3.4 : 7.6;
      var px = Math.cos(ang) * rad, py = Math.sin(ang) * rad - 1.6;
      if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
    c.strokeStyle = col2;
    c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(-8, 9); c.lineTo(-2, 3.6); c.lineTo(2, 6.6); c.lineTo(8, 9); c.stroke();
  } else if (name === 'gift'){
    /* 礼盒：寻宝入口标记 */
    c.fillStyle = col;
    c.beginPath(); c.rect(-7.5, -1.5, 15, 9.5); c.fill();
    c.fillStyle = col2;
    c.beginPath(); c.rect(-8.5, -5, 17, 4.2); c.fill();
    c.strokeStyle = '#F0D98A'; c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(0, -5); c.lineTo(0, 8); c.stroke();
    c.beginPath(); c.moveTo(-8.5, 0.5); c.lineTo(8.5, 0.5); c.stroke();
    c.strokeStyle = col2; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, -5); c.bezierCurveTo(-4, -9, -7, -5, -1, -4.6); c.stroke();
    c.beginPath(); c.moveTo(0, -5); c.bezierCurveTo(4, -9, 7, -5, 1, -4.6); c.stroke();
  } else if (name === 'flame'){
    /* 火焰：辣椒币的标记位 */
    c.beginPath();
    c.moveTo(0, -9);
    c.bezierCurveTo(5.4, -3.4, 7.4, 1.4, 4.4, 6.2);
    c.bezierCurveTo(2, 9.4, -2, 9.4, -4.4, 6.2);
    c.bezierCurveTo(-7.4, 1.4, -5.4, -3.4, 0, -9);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,236,190,.85)';
    c.beginPath();
    c.moveTo(0, 1.6);
    c.bezierCurveTo(2.6, 3.4, 3.2, 5, 2.0, 6.6);
    c.bezierCurveTo(0.8, 8, -0.8, 8, -2.0, 6.6);
    c.bezierCurveTo(-3.2, 5, -2.6, 3.4, 0, 1.6);
    c.closePath();
    c.fill();
  } else if (name === 'speaker'){
    c.beginPath();
    c.moveTo(-8.6, -3); c.lineTo(-4.4, -3); c.lineTo(0.6, -7.6);
    c.lineTo(0.6, 7.6); c.lineTo(-4.4, 3); c.lineTo(-8.6, 3);
    c.closePath();
    c.fill();
    c.strokeStyle = col;
    c.lineWidth = 1.7;
    c.beginPath(); c.arc(1.4, 0, 4.4, -0.9, 0.9); c.stroke();
    c.beginPath(); c.arc(1.4, 0, 7.6, -0.85, 0.85); c.stroke();
  } else if (name === 'mute'){
    c.beginPath();
    c.moveTo(-8.6, -3); c.lineTo(-4.4, -3); c.lineTo(0.6, -7.6);
    c.lineTo(0.6, 7.6); c.lineTo(-4.4, 3); c.lineTo(-8.6, 3);
    c.closePath();
    c.fill();
    c.strokeStyle = col;
    c.lineWidth = 1.9;
    c.beginPath(); c.moveTo(4, -4); c.lineTo(9.4, 4); c.stroke();
    c.beginPath(); c.moveTo(9.4, -4); c.lineTo(4, 4); c.stroke();
  } else if (name === 'book'){
    c.strokeStyle = col;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(-8.4, -6.6); c.lineTo(-8.4, 7);
    c.quadraticCurveTo(-4, 4.6, 0, 6.6);
    c.quadraticCurveTo(4, 4.6, 8.4, 7);
    c.lineTo(8.4, -6.6);
    c.quadraticCurveTo(4, -8.6, 0, -6.6);
    c.quadraticCurveTo(-4, -8.6, -8.4, -6.6);
    c.closePath();
    c.stroke();
    c.beginPath(); c.moveTo(0, -6.4); c.lineTo(0, 6.4); c.stroke();
  } else if (name === 'shoe'){
    /* 跑法：一只鞋 + 速度线 */
    c.beginPath();
    c.moveTo(-8, 6.4);
    c.lineTo(-8, 1.6);
    c.quadraticCurveTo(-3.6, 1.2, -1.6, -4.4);
    c.lineTo(1.4, -4.4);
    c.quadraticCurveTo(4.2, 1.2, 8.4, 2.6);
    c.lineTo(8.4, 6.4);
    c.closePath();
    c.fill();
    c.strokeStyle = col2;
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-8, 4.2); c.lineTo(8.4, 4.2); c.stroke();
    c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(-10.6, -1.6); c.lineTo(-7.4, -1.6); c.stroke();
    c.beginPath(); c.moveTo(-11.6, -5); c.lineTo(-8.8, -5); c.stroke();
  } else if (name === 'medal'){
    c.strokeStyle = col;
    c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(-5, -8.6); c.lineTo(-1.6, -1.6); c.stroke();
    c.beginPath(); c.moveTo(5, -8.6); c.lineTo(1.6, -1.6); c.stroke();
    c.beginPath(); c.arc(0, 3.4, 5.6, 0, Math.PI*2);
    c.fill();
    c.fillStyle = 'rgba(255,250,230,.9)';
    c.beginPath();
    for (var m=0;m<10;m++){
      var a2 = -Math.PI/2 + m * Math.PI/5;
      var r2 = m % 2 ? 1.5 : 3.2;
      var mx2 = Math.cos(a2) * r2, my2 = Math.sin(a2) * r2 + 3.4;
      if (m === 0) c.moveTo(mx2, my2); else c.lineTo(mx2, my2);
    }
    c.closePath();
    c.fill();
  } else if (name === 'gear'){
    c.strokeStyle = col;
    c.lineWidth = 1.8;
    for (var t2=0;t2<8;t2++){
      var a3 = t2 * Math.PI / 4;
      c.beginPath();
      c.moveTo(Math.cos(a3) * 5.8, Math.sin(a3) * 5.8);
      c.lineTo(Math.cos(a3) * 8.8, Math.sin(a3) * 8.8);
      c.stroke();
    }
    c.beginPath(); c.arc(0, 0, 5.4, 0, Math.PI*2); c.stroke();
    c.beginPath(); c.arc(0, 0, 2.2, 0, Math.PI*2); c.stroke();
  } else if (name === 'chili'){
    c.beginPath();
    c.moveTo(2.4, -6);
    c.bezierCurveTo(8.4, -3.4, 8, 4.4, 2, 8);
    c.bezierCurveTo(-2.6, 10.4, -5.6, 6, -3.6, 2.6);
    c.bezierCurveTo(-1.8, -0.4, 0.4, -3, 2.4, -6);
    c.closePath();
    c.fill();
    c.strokeStyle = '#3E7A38';
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(2.2, -6.2); c.quadraticCurveTo(2.6, -9, 5.4, -9.4); c.stroke();
  } else if (name === 'change'){
    /* 更换：一个回转箭头 */
    c.strokeStyle = col;
    c.lineWidth = 1.9;
    c.beginPath(); c.arc(0, 0, 6.6, -2.5, 1.9); c.stroke();
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(7.4, -3.4); c.lineTo(9.6, 1.2); c.lineTo(4.6, 0.6);
    c.closePath();
    c.fill();
  } else if (name === 'back'){
    c.strokeStyle = col;
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(4.4, -7.4); c.lineTo(-3.6, 0); c.lineTo(4.4, 7.4); c.stroke();
  }
  c.restore();
}

/* ---------------- 仿古纸张面板（卷轴） ---------------- */

/* 主菜单的规则面板：仿古纸 + 金边 + 四角云纹，
   上下各一根卷轴木杆，像展开的卷子。 */
function scrollPanel(x, y, w, h){
  var pad = 9;

  /* 纸底 */
  var g = c.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, '#FBF3DF');
  g.addColorStop(0.45, '#F3E7CC');
  g.addColorStop(1, '#E9DABA');
  c.fillStyle = g;
  rr(x, y, w, h, 8); c.fill();

  /* 纸纹：几道极淡的横向纤维 */
  c.save();
  rr(x, y, w, h, 8); c.clip();
  c.strokeStyle = 'rgba(150,120,80,.055)';
  c.lineWidth = 1;
  for (var i=0;i<h;i+=7){
    c.beginPath();
    c.moveTo(x, y + i + (i % 3) * 0.6);
    c.lineTo(x + w, y + i - 1);
    c.stroke();
  }
  /* 边缘做旧：四周压一圈暗角 */
  var vg = c.createLinearGradient(x, y, x, y + h);
  vg.addColorStop(0, 'rgba(160,120,70,.16)');
  vg.addColorStop(0.12, 'rgba(160,120,70,0)');
  vg.addColorStop(0.88, 'rgba(160,120,70,0)');
  vg.addColorStop(1, 'rgba(160,120,70,.16)');
  c.fillStyle = vg;
  c.fillRect(x, y, w, h);
  c.restore();

  /* 金边双线 */
  c.strokeStyle = 'rgba(200,154,72,.85)';
  c.lineWidth = 1.6;
  rr(x, y, w, h, 8); c.stroke();
  c.strokeStyle = 'rgba(200,154,72,.34)';
  c.lineWidth = 1;
  rr(x + pad, y + pad, w - pad * 2, h - pad * 2, 5); c.stroke();

  /* 四角云纹 */
  var corners = [[x + pad, y + pad, 1, 1], [x + w - pad, y + pad, -1, 1],
                 [x + pad, y + h - pad, 1, -1], [x + w - pad, y + h - pad, -1, -1]];
  c.strokeStyle = 'rgba(176,132,52,.55)';
  c.lineWidth = 1.3;
  for (var q=0;q<corners.length;q++){
    var C0 = corners[q];
    c.save();
    c.translate(C0[0], C0[1]);
    c.scale(C0[2], C0[3]);
    c.beginPath();
    c.moveTo(0, 12);
    c.quadraticCurveTo(0, 0, 12, 0);
    c.stroke();
    c.beginPath();
    c.moveTo(4, 4);
    c.quadraticCurveTo(4, 8, 8, 8);
    c.stroke();
    c.restore();
  }

  /* 上下卷轴木杆 */
  var rodH = 9;
  var rg = c.createLinearGradient(0, y - rodH, 0, y);
  rg.addColorStop(0, '#8A5A2E');
  rg.addColorStop(0.5, '#5A3A20');
  rg.addColorStop(1, '#3A2412');
  c.fillStyle = rg;
  rr(x - 8, y - rodH, w + 16, rodH + 2, 4); c.fill();
  var rg2 = c.createLinearGradient(0, y + h - 2, 0, y + h + rodH);
  rg2.addColorStop(0, '#8A5A2E');
  rg2.addColorStop(0.6, '#4A2E18');
  rg2.addColorStop(1, '#2E1C0E');
  c.fillStyle = rg2;
  rr(x - 8, y + h - 2, w + 16, rodH + 2, 4); c.fill();

  /* 木杆两端的轴头 */
  c.fillStyle = '#C89A48';
  c.beginPath(); c.arc(x - 8, y - rodH / 2 + 1, 3.4, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(x + w + 8, y - rodH / 2 + 1, 3.4, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(x - 8, y + h + rodH / 2, 3.4, 0, Math.PI*2); c.fill();
  c.beginPath(); c.arc(x + w + 8, y + h + rodH / 2, 3.4, 0, Math.PI*2); c.fill();
}

/* ---------------- 金色浮雕按钮底板 ---------------- */

/* kind: 'gold' 主按钮 / 'amber' 次主按钮 / 'dark' 深色按钮 */
function goldPlate(x, y, w, h, r, kind, press, hover){
  var dy = press ? 2 : 0;
  var top, bot, edge, txt;

  if (kind === 'gold'){
    top = '#FFEFC4'; bot = '#E0AF52'; edge = '#8A6420';
  } else if (kind === 'amber'){
    top = '#FFD79A'; bot = '#D2873A'; edge = '#7E4A18';
  } else {
    top = 'rgba(58,40,28,.92)'; bot = 'rgba(26,18,12,.94)'; edge = 'rgba(240,217,138,.48)';
  }

  /* 外阴影 */
  c.fillStyle = 'rgba(0,0,0,' + (press ? 0.30 : 0.42) + ')';
  rr(x + 1, y + (press ? 3 : 5), w, h, r); c.fill();

  /* 底板：上亮下暗，浮雕感来自这条竖直渐变 */
  var g = c.createLinearGradient(0, y + dy, 0, y + dy + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bot);
  c.fillStyle = g;
  rr(x, y + dy, w, h, r); c.fill();

  if (kind === 'dark'){
    /* 深色钮的顶面给一点玻璃反光，不然整块死黑 */
    var gl = c.createLinearGradient(0, y + dy, 0, y + dy + h * 0.5);
    gl.addColorStop(0, 'rgba(255,235,200,.12)');
    gl.addColorStop(1, 'rgba(255,235,200,0)');
    c.fillStyle = gl;
    rr(x + 1, y + dy + 1, w - 2, h * 0.5, r); c.fill();
  } else {
    /* 金属高光：上半部一条亮带 */
    var hl = c.createLinearGradient(0, y + dy, 0, y + dy + h * 0.46);
    hl.addColorStop(0, 'rgba(255,255,255,.62)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = hl;
    rr(x + 2.5, y + dy + 2, w - 5, h * 0.44, r - 2); c.fill();
    /* 底部内阴影 */
    var is = c.createLinearGradient(0, y + dy + h * 0.62, 0, y + dy + h);
    is.addColorStop(0, 'rgba(120,70,10,0)');
    is.addColorStop(1, 'rgba(120,70,10,.22)');
    c.fillStyle = is;
    rr(x + 2, y + dy + h * 0.62, w - 4, h * 0.38 - 2, r - 2); c.fill();
  }

  /* 悬停：补一圈暖光 */
  if (hover && !press){
    c.strokeStyle = 'rgba(255,246,214,.75)';
    c.lineWidth = 2;
    rr(x - 1, y - 1, w + 2, h + 2, r + 1); c.stroke();
  }

  /* 描边：一深一浅两道，读起来像压出来的边 */
  c.strokeStyle = edge;
  c.lineWidth = 1.4;
  rr(x, y + dy, w, h, r); c.stroke();
  if (kind !== 'dark'){
    c.strokeStyle = 'rgba(255,250,225,.55)';
    c.lineWidth = 1;
    rr(x + 1.6, y + dy + 1.6, w - 3.2, h - 3.2, r - 1); c.stroke();
  }

  return txt;
}

/* ---------------- 顶部状态小胶囊 ---------------- */

function statusPlate(x, y, w, h, r){
  var g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(48,32,22,.88)');
  g.addColorStop(1, 'rgba(22,14,10,.92)');
  c.fillStyle = g;
  rr(x, y, w, h, r); c.fill();
  c.strokeStyle = 'rgba(240,217,138,.42)';
  c.lineWidth = 1.3;
  rr(x, y, w, h, r); c.stroke();
  /* 顶部一道极细的高光 */
  c.strokeStyle = 'rgba(255,240,200,.18)';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(x + r, y + 1);
  c.lineTo(x + w - r, y + 1);
  c.stroke();
}

module.exports = {
  paintMenuBackground: paintMenuBackground,
  drawLogo: drawLogo,
  drawPanda: drawPanda,
  drawIcon: drawIcon,
  scrollPanel: scrollPanel,
  goldPlate: goldPlate,
  statusPlate: statusPlate,
  drawLantern: drawLantern,
  setCtx: setCtx,
  K: K,
  FONT: FONT,
  SERIF: SERIF
};