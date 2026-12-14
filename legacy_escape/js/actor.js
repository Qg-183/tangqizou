/* ============================================================
 * actor.js —— 会动的重庆人
 * 纯 canvas 绘制，接收 ctx，不依赖 wx / DOM。
 *
 * 骨架：髋 → 膝 → 踝，肩 → 肘 → 手，用正弦相位驱动。
 * 状态：idle（呼吸/张望） walk（走路） talk（说话比划）
 *       wave（招手） ride（轿厢里随电梯轻晃） look（低头看手机）
 * 造型：bangbang 棒棒 / niang 嬢嬢 / courier 外卖 /
 *       tourist 游客 / student 学生 / plain 普通人
 * ============================================================ */

var SKIN = '#E9C7A4';

/* 明暗微调：k<0 变暗，k>0 变亮 */
function shade(hex, k){
  var r = parseInt(hex.slice(1,3),16),
      g = parseInt(hex.slice(3,5),16),
      b = parseInt(hex.slice(5,7),16);
  if (k < 0){ r *= (1+k); g *= (1+k); b *= (1+k); }
  else { r += (255-r)*k; g += (255-g)*k; b += (255-b)*k; }
  return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
}

/* 描边色：在深色衣服上也保证有轮廓 */
function edge(hex){ return shade(hex, -0.42); }

/* 从 (x,y) 沿 ang（0 = 竖直向下，正值朝面向方向）延伸 len */
function jt(x, y, ang, len){
  return [x + Math.sin(ang) * len, y + Math.cos(ang) * len];
}

function limb(ctx, x1, y1, x2, y2, w, col){
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function capsule(ctx, x1, y1, x2, y2, w1, w2, col){
  ctx.fillStyle = col;
  var dx = x2 - x1, dy = y2 - y1;
  var L = Math.sqrt(dx*dx + dy*dy) || 1;
  var nx = -dy / L, ny = dx / L;
  ctx.beginPath();
  ctx.moveTo(x1 + nx*w1, y1 + ny*w1);
  ctx.lineTo(x2 + nx*w2, y2 + ny*w2);
  ctx.arc(x2, y2, w2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(x1 - nx*w1, y1 - ny*w1);
  ctx.arc(x1, y1, w1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
  ctx.fill();
}

/* ---------- 主绘制 ----------
 * cx, baseY : 脚底位置
 * s         : 缩放（1 ≈ 38px 身高）
 * spec      : { color 衣服色, skin, hair, kind, seed }
 * anim      : { state, t, face(1|-1), alpha }
 */
function draw(ctx, cx, baseY, s, spec, anim){
  spec = spec || {};
  anim = anim || {};

  var t    = anim.t || 0;
  var st   = anim.state || 'idle';
  var face = anim.face === -1 ? -1 : 1;
  var alpha = (anim.alpha === undefined) ? 1 : anim.alpha;
  if (alpha <= 0 || s <= 0) return;

  var color = spec.color || '#8E8778';
  var skin  = spec.skin  || SKIN;
  var hair  = spec.hair  || '#2B2621';
  var kind  = spec.kind  || 'plain';
  var seed  = spec.seed || 0;

  /* ================= 动作参数 ================= */
  var bob = 0, lean = 0, headT = 0, mouth = 0, squint = 0, sway = 0;
  var thA = 0, thB = 0, kA = 0, kB = 0;
  var uaF = 0.30, uaB = -0.30;
  var faF = 0.24, faB = 0.18;

  if (st === 'walk'){
    var c = t * 6.8 + seed;
    var sc = Math.sin(c);
    thA =  sc * 0.34;
    thB = -sc * 0.34;
    kA  = Math.max(0, -sc) * 0.78;
    kB  = Math.max(0,  sc) * 0.78;
    uaF = -sc * 0.38 + 0.18;
    uaB =  sc * 0.38 - 0.18;
    faF = 0.40 + Math.max(0,  sc) * 0.30;
    faB = 0.40 + Math.max(0, -sc) * 0.30;
    bob = (Math.abs(sc) - 0.55) * 1.5 * s;
    lean = 0.04;

  } else if (st === 'talk'){
    bob   = Math.sin(t * 1.9 + seed) * 0.5 * s;
    headT = Math.sin(t * 3.3 + seed) * 0.12;
    mouth = 0.35 + Math.max(0, Math.sin(t * 12.5 + seed)) * 0.65;
    // 一只手抬到胸前比划
    uaF = 0.92 + Math.sin(t * 4.6 + seed) * 0.14;
    faF = 1.45;
    uaB = -0.20;

  } else if (st === 'wave'){
    bob   = Math.sin(t * 3.0 + seed) * 0.4 * s;
    headT = Math.sin(t * 2.2) * 0.08;
    mouth = 0.7;
    uaF = 2.42 + Math.sin(t * 9.0 + seed) * 0.10;
    faF = 0.30 + Math.sin(t * 9.0 + seed) * 0.42;

  } else if (st === 'ride'){
    // 轿厢里：随电梯上下轻晃，脚略分
    bob = Math.sin(t * 1.5 + seed) * 0.45 * s;
    lean = Math.sin(t * 0.9 + seed) * 0.02;
    thA = 0.05; thB = -0.05;
    uaF = 0.16 + Math.sin(t * 1.3 + seed) * 0.04;
    mouth = Math.max(0, Math.sin(t * 11 + seed)) * 0.6;

  } else if (st === 'look'){
    bob = Math.sin(t * 1.7 + seed) * 0.4 * s;
    headT = 0.30 + Math.sin(t * 1.2) * 0.03;
    squint = 1;
    uaF = 1.30; faF = 1.85;
    uaB = -0.16;

  } else {
    // idle：呼吸 + 换重心 + 张望
    bob   = Math.sin(t * 1.75 + seed) * 0.85 * s;
    headT = Math.sin(t * 0.62 + seed * 1.7) * 0.14;
    uaF = 0.30 + Math.sin(t * 1.5 + seed) * 0.09;
    uaB = -0.30 - Math.sin(t * 1.5 + seed) * 0.09;
    sway  = Math.sin(t * 0.8 + seed) * 1.1 * s;      // 重心左右挪
  }

  /* ================= 关节坐标 ================= */
  var shY  = baseY - 32.6 * s + bob;
  var hipY = baseY - 18.6 * s + bob;
  var headR = 5.2 * s;
  var headY = shY - 5.7 * s;

  var hipX = cx + sway + Math.sin(lean) * 0;
  var shX  = cx + Math.sin(lean) * 4 * s * face;

  // 腿（左右各留一点髋距，避免叠成一根柱子）
  var hipA = hipX + 3.0 * s * face;
  var hipB = hipX - 3.0 * s * face;
  var k1 = jt(hipA, hipY, thA, 9.6 * s);
  var f1 = jt(k1[0], k1[1], thA - kA, 9.4 * s);
  var k2 = jt(hipB, hipY, thB, 9.6 * s);
  var f2 = jt(k2[0], k2[1], thB - kB, 9.4 * s);

  // 臂
  var shF = [shX + 4.3 * s * face, shY + 1.3 * s];
  var shB = [shX - 4.3 * s * face, shY + 1.3 * s];
  var eF = jt(shF[0], shF[1], uaF * face, 6.4 * s);
  var hF = jt(eF[0], eF[1], (uaF + faF) * face, 6.0 * s);
  var eB = jt(shB[0], shB[1], uaB * face, 6.4 * s);
  var hB = jt(eB[0], eB[1], (uaB + faB) * face, 6.0 * s);

  /* ================= 影子 ================= */
  ctx.save();
  ctx.globalAlpha = alpha * 0.13;
  ctx.fillStyle = '#221E18';
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 1.0 * s, 9.0 * s, 3.0 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha * 0.20;
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 0.6 * s, 6.2 * s, 1.9 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;

  var pants = '#4A4740';                       // 深灰裤
  if (kind === 'courier') pants = '#565049';
  if (kind === 'student') pants = '#4E5A6E';
  if (kind === 'tourist') pants = '#5A6470';
  if (kind === 'niang')   pants = '#3F4A5A';

  /* ---- 后腿 ---- */
  limb(ctx, k2[0], k2[1], f2[0], f2[1], 3.7 * s, shade(pants, -0.18));
  limb(ctx, hipB, hipY, k2[0], k2[1], 3.9 * s, shade(pants, -0.18));

  /* ---- 后臂 ---- */
  var sleeveB = shade(color, -0.26);
  limb(ctx, eB[0], eB[1], hB[0], hB[1], 3.0 * s, sleeveB);
  limb(ctx, shB[0], shB[1], eB[0], eB[1], 3.2 * s, sleeveB);

  /* ---- 躯干 ---- */
  var w1 = 5.0 * s, w2 = 5.9 * s;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(hipX - w1, hipY + 1 * s);
  ctx.quadraticCurveTo(hipX - w2 * 0.92, (hipY + shY) / 2, shX - w2, shY + 0.4 * s);
  ctx.quadraticCurveTo(shX, shY - 1.6 * s, shX + w2, shY + 0.4 * s);
  ctx.quadraticCurveTo(hipX + w2 * 0.92, (hipY + shY) / 2, hipX + w1, hipY + 1 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge(color);
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();

  /* ---- 造型配件 ---- */
  if (kind === 'niang'){
    // 围裙
    ctx.fillStyle = 'rgba(255,252,244,.62)';
    ctx.beginPath();
    ctx.moveTo(hipX - 3.2 * s, hipY - 6.5 * s);
    ctx.lineTo(hipX + 3.2 * s, hipY - 6.5 * s);
    ctx.lineTo(hipX + 4.2 * s, hipY + 1.5 * s);
    ctx.lineTo(hipX - 4.2 * s, hipY + 1.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,140,120,.4)';
    ctx.lineWidth = 0.5 * s;
    ctx.stroke();
  }
  if (kind === 'courier'){
    // 外卖箱（背后）
    ctx.fillStyle = '#C8912A';
    var bx = cx - (8.6 * s * face), by = hipY - 10.5 * s;
    ctx.fillRect(bx, by, 5.4 * s, 7.6 * s);
    ctx.strokeStyle = 'rgba(90,66,20,.5)';
    ctx.lineWidth = 0.6 * s;
    ctx.strokeRect(bx, by, 5.4 * s, 7.6 * s);
  }
  if (kind === 'tourist'){
    // 双肩包：只从身体两侧露出来
    ctx.fillStyle = '#6B5B45';
    ctx.fillRect(cx - 8.8 * s, shY + 3.4 * s, 3.0 * s, 8.2 * s);
    ctx.fillRect(cx + 5.8 * s, shY + 3.4 * s, 3.0 * s, 8.2 * s);
    ctx.strokeStyle = 'rgba(60,50,38,.5)';
    ctx.lineWidth = 0.6 * s;
    ctx.strokeRect(cx - 8.8 * s, shY + 3.4 * s, 3.0 * s, 8.2 * s);
    ctx.strokeRect(cx + 5.8 * s, shY + 3.4 * s, 3.0 * s, 8.2 * s);
  }
  if (kind === 'student'){
    // 书包带
    ctx.strokeStyle = '#3A475C';
    ctx.lineWidth = 1.7 * s;
    ctx.beginPath();
    ctx.moveTo(shX - 3.4 * s, shY + 0.4 * s);
    ctx.lineTo(hipX - 2.4 * s, hipY - 2 * s);
    ctx.moveTo(shX + 3.4 * s, shY + 0.4 * s);
    ctx.lineTo(hipX + 2.4 * s, hipY - 2 * s);
    ctx.stroke();
  }
  if (kind === 'bangbang'){
    // 扁担 + 两只筐
    var ang = -0.13 * face;
    ctx.strokeStyle = '#8A6B4A';
    ctx.lineWidth = 2.0 * s;
    ctx.beginPath();
    ctx.moveTo(shX - 15 * s * face, shY - 2 * s);
    ctx.lineTo(shX + 15 * s * face, shY - 2 * s + Math.sin(ang) * 30 * s);
    ctx.stroke();
    for (var q = 0; q < 2; q++){
      var px = shX + (q ? 13 : -13) * s * face;
      var py = shY + (q ? 1.6 : -3.4) * s;
      ctx.strokeStyle = 'rgba(60,54,44,.6)';
      ctx.lineWidth = 1.1 * s;
      ctx.beginPath();
      ctx.moveTo(px, py); ctx.lineTo(px, py + 4.6 * s);
      ctx.stroke();
      ctx.fillStyle = '#A8845C';
      ctx.beginPath();
      ctx.moveTo(px - 3.2 * s, py + 4.4 * s);
      ctx.lineTo(px + 3.2 * s, py + 4.4 * s);
      ctx.lineTo(px + 2.3 * s, py + 8.4 * s);
      ctx.lineTo(px - 2.3 * s, py + 8.4 * s);
      ctx.closePath();
      ctx.fill();
    }
  }

  /* ---- 前腿 ---- */
  limb(ctx, hipA, hipY, k1[0], k1[1], 4.2 * s, pants);
  limb(ctx, k1[0], k1[1], f1[0], f1[1], 4.0 * s, pants);
  // 鞋
  ctx.fillStyle = '#2B2621';
  ctx.beginPath();
  ctx.ellipse(f1[0] + 1.1 * s * face, f1[1] - 0.4 * s, 2.6 * s, 1.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(f2[0] + 1.1 * s * face, f2[1] - 0.4 * s, 2.4 * s, 1.4 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  /* ---- 头 ---- */
  ctx.save();
  ctx.translate(cx, headY);
  ctx.rotate(headT * face);

  // 脖子
  ctx.strokeStyle = skin;
  ctx.lineWidth = 3.4 * s;
  ctx.beginPath();
  ctx.moveTo(0, headR * 0.55); ctx.lineTo(0, headR * 0.55 + 2.4 * s);
  ctx.stroke();

  // 脸
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,92,70,.55)';
  ctx.lineWidth = 0.6 * s;
  ctx.stroke();

  // 头发
  ctx.fillStyle = hair;
  ctx.beginPath();
  if (kind === 'niang'){
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -0.6 * s, headR * 1.03, Math.PI * 1.03, Math.PI * 1.97);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-face * 3.4 * s, -3.4 * s, 2.2 * s, 0, Math.PI * 2);  // 发髻
    ctx.fill();
  } else if (kind === 'courier'){
    ctx.fillStyle = '#D9A21B';
    ctx.beginPath();
    ctx.moveTo(-headR * 1.06, -0.2 * s);
    ctx.arc(0, -0.5 * s, headR * 1.10, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillRect(-headR * 0.75, -headR * 1.05, headR * 1.5, 0.7 * s);
    ctx.strokeStyle = '#A97312';
    ctx.lineWidth = 0.6 * s;
    ctx.beginPath();
    ctx.moveTo(-headR * 1.06, -0.2 * s); ctx.lineTo(headR * 1.06, -0.2 * s);
    ctx.stroke();
  } else if (kind === 'tourist'){
    // 帽子颜色按 seed 分两档，免得两个游客站一起像双胞胎
    ctx.fillStyle = seed > 3 ? '#8A6448' : '#6E7C60';
    ctx.beginPath();
    ctx.arc(0, -1.0 * s, headR * 1.06, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -0.9 * s, headR * 1.5, 1.0 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'student'){
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -0.8 * s, headR * 1.04, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3A3F4A';                                   // 耳机
    ctx.fillRect(-headR * 1.14, -1.4 * s, 1.8 * s, 3.0 * s);
    ctx.fillRect(headR * 0.72, -1.4 * s, 1.8 * s, 3.0 * s);
  } else if (kind === 'niang2'){
    /* 预留 */
  } else {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -0.7 * s, headR * 1.02, Math.PI * 1.04, Math.PI * 1.96);
    ctx.closePath();
    ctx.fill();
  }

  // 五官
  var ex = face * 1.5 * s;
  ctx.fillStyle = '#2B2621';
  if (squint >= 1){
    ctx.fillRect(ex - 1.2 * s, -0.4 * s, 2.2 * s, 0.22 * s);
    ctx.fillRect(ex - 4.2 * s, -0.4 * s, 2.0 * s, 0.22 * s);
  } else {
    var blink = ((t * 0.55 + seed * 0.37) % 3.6) > 3.42 ? 0.25 : 1;
    ctx.beginPath();
    ctx.ellipse(ex, -0.2 * s, 0.72 * s, 0.86 * s * blink, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ex - face * 3.0 * s, -0.2 * s, 0.66 * s, 0.80 * s * blink, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 嘴
  if (mouth > 0.02){
    ctx.fillStyle = '#8A4A3C';
    var mh = (0.5 + mouth * 1.5) * s;
    ctx.beginPath();
    ctx.ellipse(ex - face * 0.9 * s, 2.1 * s, 1.15 * s, mh * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = '#A9715C';
    ctx.lineWidth = 0.7 * s;
    ctx.beginPath();
    ctx.arc(ex - face * 0.8 * s, 1.7 * s, 1.3 * s, 0.25, Math.PI - 0.25);
    ctx.stroke();
  }
  ctx.restore();

  /* ---- 前臂 ---- */
  var sleeveF = shade(color, -0.10);
  limb(ctx, shF[0], shF[1], eF[0], eF[1], 3.4 * s, sleeveF);
  limb(ctx, eF[0], eF[1], hF[0], hF[1], 3.1 * s, sleeveF);
  // 手
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(hF[0], hF[1], 1.5 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(hB[0], hB[1], 1.3 * s, 0, Math.PI * 2); ctx.fill();

  /* ---- 手持道具 ---- */
  if (kind === 'niang' && st !== 'wave'){
    ctx.fillStyle = '#9C7B4F';
    ctx.beginPath();
    ctx.arc(hF[0], hF[1] + 2.2 * s, 3.0 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,54,44,.45)';
    ctx.lineWidth = 0.7 * s;
    ctx.beginPath(); ctx.moveTo(hF[0], hF[1]); ctx.lineTo(hF[0], hF[1] + 1.4 * s); ctx.stroke();
    ctx.fillStyle = '#4F7A52';
    ctx.beginPath(); ctx.arc(hF[0] - 1.2 * s, hF[1] + 0.6 * s, 1.5 * s, 0, Math.PI * 2); ctx.fill();
  }
  if (kind === 'tourist' && (st === 'look' || st === 'talk')){
    // 相机（挂在手前，别挡脸）
    ctx.fillStyle = '#2B2621';
    ctx.fillRect(hF[0] - 2.2 * s, hF[1] + 0.4 * s, 4.4 * s, 3.0 * s);
    ctx.fillStyle = '#8FB0AE';
    ctx.beginPath(); ctx.arc(hF[0], hF[1] + 1.9 * s, 1.2 * s, 0, Math.PI * 2); ctx.fill();
  }
  if (kind === 'student' && st === 'look'){
    ctx.fillStyle = '#2B2621';
    ctx.fillRect(hF[0] - 1.8 * s, hF[1] - 3.4 * s, 3.6 * s, 5.2 * s);
    ctx.fillStyle = 'rgba(143,176,174,.9)';
    ctx.fillRect(hF[0] - 1.4 * s, hF[1] - 3.0 * s, 2.8 * s, 4.2 * s);
  }

  ctx.restore();
}

module.exports = { draw: draw, SKIN: SKIN };
