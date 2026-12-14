/* ---------------- 皮肤立绘（商城卡片 / 装备预览用的小人） ----------------
 * 和 drawRunner 共用同一套体积画法（volStroke / volFill），也共用 Q 版比例：
 * 头约占全身三分之一，肩窄、腰细、脚大。
 * 背面跑动的人只看剪影，正面立绘要看"是谁"——所以这里的重点是
 * 三样必须同时存在的东西：一张看得清的脸、一顶认得出的帽子、
 * 和一层能把白背心从深色卡面上分离出来的明暗。
 * 坐标原点是腰（y=0 在胯部），向下 y 增大，向上 y 减小。
 */
function drawSkinAvatar(skin, x, y, s){
  var col = skin.colors;
  var ex = skin.extra || {};

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineCap = 'round';

  /* ---- 骨点：与 drawRunner 的 RB 对齐比例，只是把原点从脚底挪到胯部 ----
   *   胯 0、腰 -8、肩 -30、颈 -33、头心 -45、头半径 16、膝 26、踝 50、鞋底 54 */
  var AV = { HIP: 0, WAIST: -8, SH: -30, NECK: -33, HEAD: -45, HR: 16,
             KNEE: 26, ANKLE: 50, SOLE: 54 };

  /* ---- 腿：两截、膝盖圆头接过去 ----
   * 立绘要站稳，所以两脚分开 (±11)，屈膝一点点。 */
  for (var lg = -1; lg <= 1; lg += 2){
    // 左腿（观众左）压暗一档，光从左上来的
    var legCol = lg < 0 ? shade(col.pants, -0.10) : col.pants;
    volStroke([lg * 7, AV.HIP, lg * 9, AV.KNEE], 10, legCol);
    volStroke([lg * 9, AV.KNEE, lg * 11, AV.ANKLE], 8.4, legCol);
    // 鞋：鞋帮 + 鞋底 + 一道接地阴影
    ctx.fillStyle = shade(col.shoe, -0.34);
    ctx.beginPath(); ctx.ellipse(lg * 11.5, AV.SOLE - 2.4, 9.4, 5.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.shoe;
    ctx.beginPath(); ctx.ellipse(lg * 11.5, AV.SOLE - 3.6, 7.8, 4.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(20,14,9,.40)';
    ctx.beginPath(); ctx.ellipse(lg * 11.5, AV.SOLE + 1.2, 8.6, 2.2, 0, 0, Math.PI * 2); ctx.fill();
  }

  /* ---- 躯干：圆肩 + 微收腰，一件背心的形状 ----
   * 从肩（±13）收到腰（±10），下摆略放宽——收腰这一下是"人"和"桶"的分界。 */
  var torso = function(){
    ctx.beginPath();
    ctx.moveTo(-13, AV.SH + 1);
    ctx.quadraticCurveTo(-14.5, AV.SH - 3.5, -10, AV.SH - 4.5);
    ctx.lineTo(10, AV.SH - 4.5);
    ctx.quadraticCurveTo(14.5, AV.SH - 3.5, 13, AV.SH + 1);
    ctx.quadraticCurveTo(11.5, AV.WAIST, 12, AV.HIP + 1);
    ctx.quadraticCurveTo(0, AV.HIP + 4, -12, AV.HIP + 1);
    ctx.quadraticCurveTo(-11.5, AV.WAIST, -13, AV.SH + 1);
    ctx.closePath();
  };
  volFill(torso, col.top, 1.5, -1.1);

  /* ---- 皮肤上的专属纹样（先画，会被后面的帽子/手臂压住一部分） ---- */
  if (ex.print){
    // 綦江版画：胸口一方木刻印，黑底留白线
    ctx.fillStyle = '#1E1C1A';
    rr(-8.5, AV.SH + 3, 17, 22, 2); ctx.fill();
    ctx.strokeStyle = '#F2EFE6';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5, AV.SH + 21); ctx.lineTo(-3, AV.SH + 8);
    ctx.moveTo(0, AV.SH + 21); ctx.lineTo(1.5, AV.SH + 7);
    ctx.moveTo(5, AV.SH + 21); ctx.lineTo(4, AV.SH + 9);
    ctx.stroke();
  }
  if (ex.apron){
    // 火锅师傅：白围裙，从胸口挂到胯下，带一道腰绳
    ctx.fillStyle = '#F7F4EC';
    ctx.beginPath();
    ctx.moveTo(-9, AV.SH + 6); ctx.lineTo(9, AV.SH + 6);
    ctx.lineTo(10, AV.HIP + 8); ctx.lineTo(-10, AV.HIP + 8);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shade('#F7F4EC', -0.30);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-10, AV.HIP + 8); ctx.lineTo(10, AV.HIP + 8); ctx.stroke();
    // 腰绳
    ctx.strokeStyle = '#D8D2C4';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-11, AV.WAIST + 6); ctx.lineTo(11, AV.WAIST + 6); ctx.stroke();
  }

  /* ---- 手臂：肩 → 肘 → 手，自然垂在身侧、略往外张 ----
   * 立绘的手臂不能贴着躯干画，否则整块白色糊成一片；这里让它离开身体 2~3px。 */
  for (var ag = -1; ag <= 1; ag += 2){
    var armCol = ag < 0 ? shade(col.top, -0.06) : col.top;
    volStroke([ag * 11.5, AV.SH + 1, ag * 16.5, AV.SH + 13, ag * 15.5, AV.WAIST + 14], 8.2, armCol);
    // 手
    ctx.fillStyle = ag < 0 ? shade(col.head, -0.10) : col.head;
    ctx.beginPath(); ctx.arc(ag * 15.5, AV.WAIST + 17.5, 4.2, 0, Math.PI * 2); ctx.fill();
    // 虎口一道暗：巴掌有了指缝才不会是一颗球
    ctx.strokeStyle = 'rgba(120,80,50,.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(ag * 15.5 - 2, AV.WAIST + 19.5);
    ctx.lineTo(ag * 15.5 + 2, AV.WAIST + 19.5);
    ctx.stroke();
  }

  /* ---- 披挂类配件：画在躯干和手臂之间，才有层次 ---- */
  if (ex.dragoncape){
    // 铜梁龙火：左肩甩出去一条火巾，边上走金线
    ctx.fillStyle = '#C8481E';
    ctx.beginPath();
    ctx.moveTo(-8, AV.SH - 2);
    ctx.quadraticCurveTo(-24, AV.SH + 6, -27, AV.WAIST + 20);
    ctx.lineTo(-13, AV.HIP + 4);
    ctx.quadraticCurveTo(-12, AV.SH + 12, -8, AV.SH - 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#E8A03C';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-11, AV.SH + 2);
    ctx.quadraticCurveTo(-22, AV.SH + 10, -24, AV.HIP + 8);
    ctx.stroke();
    // 巾角几颗火星
    ctx.fillStyle = 'rgba(255,196,110,.85)';
    for (var cr = 0; cr < 3; cr++){
      ctx.beginPath();
      ctx.arc(-26 - cr * 2.5, AV.HIP + 6 + cr * 5, 1.5 - cr * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (ex.silk){
    // 蜀绣：一条青绿披帛绕过后颈，从左肩飘下来
    ctx.strokeStyle = '#E86A9A';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(10, AV.SH - 2);
    ctx.quadraticCurveTo(2, AV.SH - 8, -8, AV.SH - 1);
    ctx.quadraticCurveTo(-19, AV.SH + 12, -25, AV.HIP + 12);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,180,.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(9, AV.SH - 3);
    ctx.quadraticCurveTo(-19, AV.SH + 10, -24, AV.HIP + 10);
    ctx.stroke();
  }
  if (ex.pole){
    // 山城棒棒：竹棒斜横在肩上，两端吊着货筐
    ctx.strokeStyle = '#8A6440';
    ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-24, AV.SH - 8); ctx.lineTo(23, AV.SH - 14); ctx.stroke();
    // 竹节
    ctx.strokeStyle = 'rgba(60,40,24,.55)';
    ctx.lineWidth = 1.2;
    for (var pn = 1; pn < 5; pn++){
      var pt = pn / 5;
      ctx.beginPath();
      ctx.moveTo(-24 + 47 * pt, AV.SH - 8 - 6 * pt - 2.4);
      ctx.lineTo(-24 + 47 * pt, AV.SH - 8 - 6 * pt + 2.4);
      ctx.stroke();
    }
    // 筐
    ctx.fillStyle = '#9A6A3A';
    rr(-28, AV.SH - 6, 12, 13, 1.5); ctx.fill();
    rr(17, AV.SH - 13, 12, 13, 1.5); ctx.fill();
    ctx.fillStyle = '#B8451E';
    rr(-28, AV.SH - 6, 12, 3.4, 1.5); ctx.fill();
    rr(17, AV.SH - 13, 12, 3.4, 1.5); ctx.fill();
  }

  /* ---- 脖子 ---- */
  ctx.fillStyle = shade(col.head, -0.28);
  ctx.fillRect(-5, AV.NECK - 1, 10, 7);
  ctx.fillStyle = shade(col.head, -0.10);
  ctx.fillRect(-5, AV.NECK - 1, 7.4, 6);

  /* ---- 头：Q 版大圆脸 ----
   * 三层：外圈暗底（当发根阴影）→ 本色脸 → 左上受光。
   * 脸画成略宽的椭圆（rx 16 / ry 15.5），比正圆更"肉"，也更像小孩。 */
  var HR = AV.HR;
  ctx.fillStyle = shade(col.head, -0.26);
  ctx.beginPath(); ctx.ellipse(0, AV.HEAD, HR, HR * 0.97, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col.head;
  ctx.beginPath(); ctx.ellipse(-0.6, AV.HEAD - 0.4, HR * 0.94, HR * 0.91, 0, 0, Math.PI * 2); ctx.fill();
  // 左上受光面
  ctx.fillStyle = 'rgba(255,255,255,.14)';
  ctx.beginPath();
  ctx.ellipse(-4.5, AV.HEAD - 4.6, HR * 0.52, HR * 0.44, -0.4, 0, Math.PI * 2);
  ctx.fill();

  if (!ex.opera){
    /* 常规五官：两点眼睛 + 腮红 + 一点嘴
     * 眼睛放低一点（+2），脸的上半留给帽子和刘海——
     * 这是 Q 版最容易出"可爱"的一处比例，眼睛一高就变少年。 */
    // 眉
    ctx.strokeStyle = 'rgba(70,48,34,.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-8.5, AV.HEAD - 4.5); ctx.lineTo(-4, AV.HEAD - 6.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8.5, AV.HEAD - 4.5); ctx.lineTo(4, AV.HEAD - 6.2); ctx.stroke();
    // 眼白 + 瞳孔
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.ellipse(-5.8, AV.HEAD + 1.4, 3.5, 4.0, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(5.8, AV.HEAD + 1.4, 3.5, 4.0, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2A2622';
    ctx.beginPath(); ctx.arc(-5.4, AV.HEAD + 1.8, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(6.2, AV.HEAD + 1.8, 2.5, 0, Math.PI * 2); ctx.fill();
    // 眼里一点高光：没有它眼睛是死的
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.beginPath(); ctx.arc(-6.4, AV.HEAD + 0.6, 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(5.2, AV.HEAD + 0.6, 1.05, 0, Math.PI * 2); ctx.fill();
    // 腮红：两团很淡的暖色，Q 版的脸靠这个"活"
    ctx.fillStyle = 'rgba(232,120,90,.22)';
    ctx.beginPath(); ctx.ellipse(-10.5, AV.HEAD + 6, 4.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10.5, AV.HEAD + 6, 4.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    // 嘴：一道小弧，微微笑着
    ctx.strokeStyle = 'rgba(150,80,60,.70)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, AV.HEAD + 7.4, 3.4, Math.PI * 0.16, Math.PI * 0.84);
    ctx.stroke();
  } else {
    // 川剧变脸：整张脸是一张谱
    drawOperaFace(0, AV.HEAD, HR, 1.35);
  }

  /* ---- 头饰：七款各一份，是"认得出是谁"的关键 ---- */
  if (ex.opera){
    // 川剧：盔头上的两根翎子，从两侧往斜上方挑出去
    ctx.strokeStyle = '#E8A03C';
    ctx.lineWidth = 2.4;
    for (var fg = -1; fg <= 1; fg += 2){
      ctx.beginPath();
      ctx.moveTo(fg * HR * 0.55, AV.HEAD - HR * 0.72);
      ctx.quadraticCurveTo(fg * HR * 1.5, AV.HEAD - HR * 1.35, fg * HR * 1.35, AV.HEAD - HR * 2.05);
      ctx.stroke();
      // 翎尖一小撮
      ctx.fillStyle = '#C8341F';
      ctx.beginPath();
      ctx.ellipse(fg * HR * 1.35, AV.HEAD - HR * 2.05, 2.2, 3.4, fg * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#E8A03C';
    }
    // 盔头压一圈
    ctx.fillStyle = '#1E1C1A';
    ctx.beginPath();
    ctx.arc(0, AV.HEAD, HR * 0.99, Math.PI * 1.06, Math.PI * 1.94);
    ctx.fill();
    ctx.strokeStyle = '#E8A03C';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, AV.HEAD, HR * 0.92, Math.PI * 1.10, Math.PI * 1.90);
    ctx.stroke();
  } else if (skin.id === 'bangbang'){
    /* 山城棒棒：竹编斗笠。
     * 斗笠是"大圆盘 + 小尖顶"，盘画得比头宽一圈（1.32HR），
     * 影子正好落在额头，脸不会被压小。 */
    ctx.fillStyle = shade('#B8A468', -0.18);
    ctx.beginPath(); ctx.ellipse(0, AV.HEAD - HR * 0.52, HR * 1.34, HR * 0.44, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C8B078';
    ctx.beginPath(); ctx.ellipse(-0.6, AV.HEAD - HR * 0.60, HR * 1.26, HR * 0.38, 0, 0, Math.PI * 2); ctx.fill();
    // 尖顶
    ctx.fillStyle = shade('#B8A468', 0.10);
    ctx.beginPath();
    ctx.moveTo(-HR * 0.46, AV.HEAD - HR * 0.74);
    ctx.quadraticCurveTo(-HR * 0.20, AV.HEAD - HR * 1.20, 0, AV.HEAD - HR * 1.24);
    ctx.quadraticCurveTo(HR * 0.20, AV.HEAD - HR * 1.20, HR * 0.46, AV.HEAD - HR * 0.74);
    ctx.closePath(); ctx.fill();
    // 编纹：三道弧，斗笠才不是一块饼
    ctx.strokeStyle = 'rgba(120,96,54,.45)';
    ctx.lineWidth = 1.0;
    for (var wv = 1; wv <= 3; wv++){
      ctx.beginPath();
      ctx.ellipse(0, AV.HEAD - HR * 0.56, HR * (0.30 + wv * 0.28), HR * (0.09 + wv * 0.09), 0, 0, Math.PI);
      ctx.stroke();
    }
  } else if (skin.id === 'huoguo'){
    /* 火锅师傅：白色高筒厨师帽。
     * 帽子不能只是扣一个白方块——额前留一道帽箍，帽身向上略收、顶上鼓一团，
     * 三个变化都有了，才像布做的而不是塑料的。 */
    ctx.fillStyle = '#E8E4DA';
    rr(-9, AV.HEAD - HR * 1.52, 18, 13, 3); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    rr(-8, AV.HEAD - HR * 1.50, 15.4, 11.4, 3); ctx.fill();
    // 帽箍
    ctx.fillStyle = '#EFEBE1';
    rr(-10, AV.HEAD - HR * 0.92, 20, 6.4, 2.4); ctx.fill();
    ctx.strokeStyle = 'rgba(180,172,156,.75)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-10, AV.HEAD - HR * 0.92 + 6.4); ctx.lineTo(10, AV.HEAD - HR * 0.92 + 6.4); ctx.stroke();
  } else if (skin.id === 'shuxiu'){
    /* 蜀绣行头：高发髻 + 金簪 + 鬓边花。
     * 发髻要画在头顶偏后，簪子斜插过去——这支簪是整款皮肤最认人的一笔。 */
    ctx.fillStyle = '#2E2823';
    ctx.beginPath();
    ctx.arc(0, AV.HEAD, HR * 1.0, Math.PI * 0.98, Math.PI * 2.02);
    ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, AV.HEAD - HR * 0.98, HR * 0.46, HR * 0.40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    ctx.beginPath(); ctx.ellipse(-3.4, AV.HEAD - HR * 1.04, HR * 0.20, HR * 0.14, -0.3, 0, Math.PI * 2); ctx.fill();
    // 金簪
    ctx.strokeStyle = '#E0C878';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-HR * 0.72, AV.HEAD - HR * 0.86);
    ctx.lineTo(HR * 0.66, AV.HEAD - HR * 1.18);
    ctx.stroke();
    ctx.fillStyle = '#F0D98A';
    ctx.beginPath(); ctx.arc(HR * 0.70, AV.HEAD - HR * 1.20, 2.2, 0, Math.PI * 2); ctx.fill();
    // 鬓边花
    ctx.fillStyle = '#E86A9A';
    for (var pv = 0; pv < 5; pv++){
      var pa = pv / 5 * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(HR * 0.86 + Math.cos(pa) * 2.6, AV.HEAD - HR * 0.42 + Math.sin(pa) * 2.6,
                  2.1, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#F0D98A';
    ctx.beginPath(); ctx.arc(HR * 0.86, AV.HEAD - HR * 0.42, 1.5, 0, Math.PI * 2); ctx.fill();
  } else if (col.hat){
    /* 重庆妹儿（红头巾）/ 綦江版画（黑头巾）：包头 + 脑后的结。
     * 包头只盖到眉上一指（0.30HR），得留出额头——
     * 头巾一旦压到眼睛，脸就没了，Q 版最怕这个。 */
    ctx.fillStyle = shade(col.hat, -0.22);
    ctx.beginPath();
    ctx.ellipse(0, AV.HEAD - HR * 0.34, HR * 1.02, HR * 0.80, 0, Math.PI * 0.94, Math.PI * 2.06);
    ctx.fill();
    ctx.fillStyle = col.hat;
    ctx.beginPath();
    ctx.ellipse(-0.4, AV.HEAD - HR * 0.38, HR * 0.96, HR * 0.74, 0, Math.PI * 0.96, Math.PI * 2.04);
    ctx.fill();
    // 头巾下沿一道金线（重庆妹儿）/ 白线（版画）
    ctx.strokeStyle = skin.id === 'cq' ? 'rgba(240,217,138,.75)' : 'rgba(242,239,230,.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, AV.HEAD - HR * 0.34, HR * 0.90, Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();
    // 脑后的结：甩在右侧，两片布角
    ctx.fillStyle = col.hat;
    ctx.beginPath();
    ctx.moveTo(HR * 0.52, AV.HEAD - HR * 0.62);
    ctx.quadraticCurveTo(HR * 1.10, AV.HEAD - HR * 0.40, HR * 1.02, AV.HEAD + HR * 0.16);
    ctx.quadraticCurveTo(HR * 0.78, AV.HEAD - HR * 0.16, HR * 0.44, AV.HEAD - HR * 0.20);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(col.hat, -0.26);
    ctx.beginPath();
    ctx.moveTo(HR * 0.50, AV.HEAD - HR * 0.66);
    ctx.quadraticCurveTo(HR * 1.02, AV.HEAD - HR * 0.56, HR * 1.12, AV.HEAD - HR * 0.10);
    ctx.quadraticCurveTo(HR * 0.84, AV.HEAD - HR * 0.40, HR * 0.46, AV.HEAD - HR * 0.34);
    ctx.closePath(); ctx.fill();
  }

  /* ---- 刘海：压在帽子下、额头上，两撮分开 ----
   * 有了刘海，脸的上缘才有层次；不然帽子直接盖在脸上像扣了个碗。 */
  if (col.hair && !ex.opera && skin.id !== 'shuxiu'){
    ctx.fillStyle = col.hair;
    ctx.beginPath();
    ctx.moveTo(-HR * 0.86, AV.HEAD - HR * 0.30);
    ctx.quadraticCurveTo(-HR * 0.44, AV.HEAD - HR * 0.10, -HR * 0.10, AV.HEAD - HR * 0.34);
    ctx.quadraticCurveTo(HR * 0.30, AV.HEAD - HR * 0.06, HR * 0.84, AV.HEAD - HR * 0.28);
    ctx.quadraticCurveTo(HR * 0.60, AV.HEAD - HR * 0.62, 0, AV.HEAD - HR * 0.66);
    ctx.quadraticCurveTo(-HR * 0.60, AV.HEAD - HR * 0.62, -HR * 0.86, AV.HEAD - HR * 0.30);
    ctx.closePath(); ctx.fill();
  }

  /* ---- 地面投影：没有它，小人像飘在卡面上 ---- */
  ctx.fillStyle = 'rgba(0,0,0,.30)';
  ctx.beginPath(); ctx.ellipse(0, AV.SOLE + 3, 20, 5, 0, 0, Math.PI * 2); ctx.fill();

  ctx.restore();
}