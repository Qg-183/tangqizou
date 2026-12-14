/* ============================================================
 * ui.js —— 全 canvas 的操作界面（HUD / 楼层按钮 / 乘客槽 / 遮罩）
 * 微信小游戏没有 DOM，所以按钮、卡片、弹层全部画在画布上，
 * 由 game.js 把触摸坐标传进来做命中判定。
 * ============================================================ */

var D = require('./data.js');

var M = 12;                       // 左右边距
var BOT = 756;                    // 楼体底边
var SLOT_Y = 780, SLOT_H = 78;
var BTN_TOP = 866, BTN_H = 36, BTN_GAP = 5;
var SLOTS = 3;
var COLS = 4;
var PATIENCE = D.PATIENCE;

var C = {
  ink:   '#22201C',
  ink2:  '#5C5648',
  ink3:  '#8E8778',
  paper: '#F4EFE4',
  card:  '#FBF7EC',
  line:  '#C9C0AC',
  amber: '#C58A2B',
  gold:  '#F0D98A',
  red:   '#C0492B',
  red2:  '#D9633F',
  teal:  '#1D7A66'
};

function rr(c, x, y, w, h, r){
  c.beginPath();
  c.moveTo(x+r, y);
  c.arcTo(x+w, y, x+w, y+h, r);
  c.arcTo(x+w, y+h, x, y+h, r);
  c.arcTo(x, y+h, x, y, r);
  c.arcTo(x, y, x+w, y, r);
  c.closePath();
}

/* ---------------- 布局计算（draw 与 hitTest 共用） ---------------- */
function slotRect(i){
  var w = (460 - 2*M - (SLOTS-1)*8) / SLOTS;
  return { x: M + i*(w+8), y: SLOT_Y, w: w, h: SLOT_H };
}
function btnRect(k){                  // k: 0..11
  var w = (460 - 2*M - (COLS-1)*6) / COLS;
  var col = k % COLS, row = Math.floor(k / COLS);
  return { x: M + col*(w+6), y: BTN_TOP + row*(BTN_H+BTN_GAP), w: w, h: BTN_H };
}

/* ---------------- HUD ---------------- */
function drawHud(ctx, S){
  var F = '"PingFang SC","Microsoft YaHei",sans-serif';

  // 时间胶囊
  var left = Math.max(0, Math.ceil(S.time));
  var mm = Math.floor(left / 60), ss = left % 60;
  var txt = (mm<10?'0':'') + mm + ':' + (ss<10?'0':'') + ss;
  ctx.fillStyle = left <= 20 ? C.red : C.ink;
  rr(ctx, M, 8, 96, 26, 6); ctx.fill();
  ctx.fillStyle = '#F4EFE4';
  ctx.font = '600 14px ' + F;
  ctx.textAlign = 'center';
  ctx.fillText(txt, M + 48, 26);

  // 得分（分数变化时弹一下）
  var pop = S.scorePop || 0;
  ctx.fillStyle = C.ink;
  ctx.font = '600 ' + (13 + pop * 2.6).toFixed(1) + 'px ' + F;
  ctx.textAlign = 'center';
  ctx.fillText(S.score + ' 分', 230, 26 + pop * 0.6);

  // 剩余人数
  var alive = 0;
  for (var i=0;i<S.guests.length;i++){
    var p = S.guests[i].phase;
    if (p === 'wait' || p === 'ride') alive++;
  }
  var t2 = '还剩 ' + alive + ' 人';
  ctx.font = '600 12px ' + F;
  ctx.textAlign = 'right';
  ctx.fillStyle = C.ink2;
  ctx.fillText(t2, 448, 26);
  ctx.textAlign = 'left';
}

/* ---------------- 文字截断 ---------------- */
function ellip(ctx, text, maxW){
  if (ctx.measureText(text).width <= maxW) return text;
  var s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

/* ---------------- 乘客槽 ---------------- */
function drawSlots(ctx, S){
  var F = '"PingFang SC","Microsoft YaHei",sans-serif';
  var car = S.car;

  for (var i=0;i<SLOTS;i++){
    var r = slotRect(i);
    var g = car[i];

    if (!g){
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(34,32,28,.16)';
      ctx.lineWidth = 1;
      rr(ctx, r.x, r.y, r.w, r.h, 6); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(34,32,28,.22)';
      ctx.font = '10px ' + F;
      ctx.textAlign = 'center';
      ctx.fillText('空位', r.x + r.w/2, r.y + r.h/2 + 4);
      ctx.textAlign = 'left';
      continue;
    }

    // 卡片
    ctx.fillStyle = C.card;
    rr(ctx, r.x, r.y, r.w, r.h, 6); ctx.fill();
    ctx.strokeStyle = g.followUsed ? C.line : 'rgba(34,32,28,.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 姓名 + 上车楼层
    ctx.fillStyle = g.color;
    ctx.beginPath();
    ctx.arc(r.x + 12, r.y + 15, 3.5, 0, Math.PI*2);
    ctx.fill();

    ctx.fillStyle = C.ink;
    ctx.font = '600 11px ' + F;
    ctx.fillText(g.name.replace(' ', ''), r.x + 20, r.y + 19);

    ctx.fillStyle = C.ink3;
    ctx.font = '9px ' + F;
    ctx.textAlign = 'right';
    ctx.fillText(g.from + 'F 上车', r.x + r.w - 8, r.y + 19);
    ctx.textAlign = 'left';

    // 原话：轿厢气泡最多只显示两条，第三位客人的话只能靠这里看到
    // 折成两行，尽量把线索（往往是句尾）留住
    ctx.fillStyle = C.ink2;
    ctx.font = '9px ' + F;
    var qs = '「' + g.quote + '」';
    var qw = r.w - 16;
    var l1 = '', qi = 0;
    for (; qi < qs.length; qi++){
      var nx = l1 + qs.charAt(qi);
      if (ctx.measureText(nx).width > qw) break;
      l1 = nx;
    }
    var l2 = qs.slice(qi);
    // 别让标点单独掉到第二行（把上一行末尾的字挪下来陪它）
    var PUNC = '」』，。、！？；：”’）…';
    while (l2.length > 0 && PUNC.indexOf(l2.charAt(0)) >= 0 && l1.length > 3){
      var cand = l1.slice(-1) + l2;
      if (ctx.measureText(cand).width > qw) break;
      l2 = cand; l1 = l1.slice(0, -1);
    }
    if (ctx.measureText(l2).width > qw) l2 = ellip(ctx, l2, qw);
    ctx.fillText(l1, r.x + 8, r.y + 31);
    if (l2) ctx.fillText(l2, r.x + 8, r.y + 42);

    // 耐心条：偏低时整条左右发抖，提醒"这个人快等不住了"
    var pct = Math.max(0, g.patience / PATIENCE);
    var shake = pct < 0.3 ? Math.sin((S.sceneT || 0) * 52) * 1.6 * (1 - pct / 0.3) : 0;
    var bx = r.x + 8 + shake, by = r.y + 46, bw = r.w - 16, bhh = 5;
    ctx.fillStyle = 'rgba(34,32,28,.12)';
    rr(ctx, bx, by, bw, bhh, 2.5); ctx.fill();
    var pc = pct < 0.3 ? C.red : (pct < 0.6 ? C.amber : C.teal);
    if (pct > 0.02){
      ctx.fillStyle = pc;
      rr(ctx, bx, by, Math.max(3, bw*pct), bhh, 2.5); ctx.fill();
      // 高光，让进度条看起来是实体而不是色块
      ctx.fillStyle = 'rgba(255,255,255,.30)';
      rr(ctx, bx + 1, by + 0.8, Math.max(2, bw*pct - 2), 1.6, 1); ctx.fill();
    }

    // 追问按钮
    var ab = askRect(i);
    var used = g.followUsed;
    var pulse = (!used && g.patience < PATIENCE * 0.35);
    ctx.fillStyle = used ? 'rgba(34,32,28,.06)'
                         : (pulse ? 'rgba(197,138,43,.26)' : 'rgba(197,138,43,.14)');
    rr(ctx, ab.x, ab.y, ab.w, ab.h, 4); ctx.fill();
    ctx.fillStyle = used ? C.ink3 : C.amber;
    ctx.font = '600 10px ' + F;
    ctx.textAlign = 'center';
    ctx.fillText(used ? '已追问' : '追问 · 3s', ab.x + ab.w/2, ab.y + 14);
    ctx.textAlign = 'left';
  }
}

function askRect(i){
  var r = slotRect(i);
  return { x: r.x + 8, y: r.y + 52, w: r.w - 16, h: 22 };
}

/* ---------------- 楼层按钮 ---------------- */
function drawFloors(ctx, S, FLOORS, ui){
  var F = '"PingFang SC","Microsoft YaHei",sans-serif';
  var curF = Math.round(S.carFloorF);
  var t0 = S.sceneT || 0;
  var breath = 0.5 + 0.5 * Math.sin(t0 * 3.4);

  for (var k=0;k<12;k++){
    var r = btnRect(k);
    var f = k + 1;

    if (k === 11){
      // 第 12 格：三个「1 楼」帮助
      ctx.fillStyle = 'rgba(34,32,28,.04)';
      rr(ctx, r.x, r.y, r.w, r.h, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(34,32,28,.18)';
      ctx.lineWidth = 1;
      rr(ctx, r.x, r.y, r.w, r.h, 6); ctx.stroke();
      ctx.fillStyle = C.amber;
      ctx.font = '600 13px ' + F;
      ctx.textAlign = 'center';
      ctx.fillText('1楼 ×3', r.x + r.w/2, r.y + 17);
      ctx.fillStyle = C.ink3;
      ctx.font = '9px ' + F;
      ctx.fillText('点这里看', r.x + r.w/2, r.y + 30);
      ctx.textAlign = 'left';
      continue;
    }

    var fl = FLOORS[k];
    var isCur = (curF === f);
    var isTgt = (S.target === f && Math.abs(S.carFloorF - f) > 0.05);
    var pressed = !!(ui && ui.pressF === f && ui.pressT > 0);
    var dy = pressed ? 1 : 0;

    // 底：当前层实心墨色，其余纸色；按下时整体下沉 1px
    ctx.fillStyle = isCur ? C.ink : (pressed ? '#EDE6D6' : C.card);
    rr(ctx, r.x, r.y + dy, r.w, r.h - dy, 6); ctx.fill();
    // 顶部 1px 高光，做出实体按键的边缘
    if (!isCur){
      ctx.strokeStyle = 'rgba(255,255,255,.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.x + 5, r.y + dy + 1); ctx.lineTo(r.x + r.w - 5, r.y + dy + 1);
      ctx.stroke();
    }
    ctx.strokeStyle = isTgt ? C.amber : (isCur ? C.ink : C.line);
    ctx.lineWidth = isTgt ? 2 : 1;
    rr(ctx, r.x, r.y + dy, r.w, r.h - dy, 6); ctx.stroke();

    // 目标层：左侧琥珀竖条随呼吸变亮
    if (isTgt){
      ctx.globalAlpha = 0.55 + 0.45 * breath;
      ctx.fillStyle = C.amber;
      rr(ctx, r.x + 1.5, r.y + dy + 4, 3, r.h - 8, 1.5); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // 当前层：左侧一道金线
    if (isCur){
      ctx.fillStyle = C.gold;
      rr(ctx, r.x + 1.5, r.y + 5, 2.5, r.h - 10, 1.2); ctx.fill();
    }

    // 楼层号
    ctx.fillStyle = isCur ? C.gold : C.ink;
    ctx.font = '600 14px ' + F;
    ctx.fillText(f + 'F', r.x + 11, r.y + dy + 22);

    // 这一层有几个人在等——省得玩家自己数、自己记
    var cnt = 0;
    for (var q=0;q<S.guests.length;q++){
      var gq = S.guests[q];
      if (gq.phase === 'wait' && gq.from === f) cnt++;
    }
    var bt = cnt > 0 ? (cnt + ' 人') : '';
    var badgeW = 0;
    if (cnt > 0){
      ctx.font = '600 9px ' + F;
      badgeW = ctx.measureText(bt).width + 9;
    }

    // 1 楼标记
    if (fl.tag){
      var tw = 24;
      ctx.fillStyle = isCur ? 'rgba(240,217,138,.95)' : C.amber;
      rr(ctx, r.x + r.w - tw - 7, r.y + dy + 6, tw, 12, 3); ctx.fill();
      ctx.fillStyle = isCur ? C.ink : '#fff';
      ctx.font = '9px ' + F;
      ctx.textAlign = 'center';
      ctx.fillText('1楼', r.x + r.w - tw/2 - 7, r.y + dy + 15);
      ctx.textAlign = 'left';
    } else {
      // 层名小字（放得下就放；右边要给人数徽章让位）
      ctx.fillStyle = isCur ? 'rgba(244,239,228,.6)' : C.ink3;
      ctx.font = '8px ' + F;
      var nm = fl.name.split(' · ')[0];
      if (cnt > 0) nm = ellip(ctx, nm, r.w - 17 - badgeW - 6);
      ctx.fillText(nm, r.x + 11, r.y + dy + 32);
    }

    if (cnt > 0){
      var bx2 = r.x + r.w - badgeW - 6, by2 = r.y + dy + r.h - 15;
      ctx.fillStyle = isCur ? C.gold : 'rgba(197,138,43,.92)';
      rr(ctx, bx2, by2, badgeW, 11, 5.5); ctx.fill();
      ctx.fillStyle = isCur ? C.ink : '#fff';
      ctx.font = '600 9px ' + F;
      ctx.textAlign = 'center';
      ctx.fillText(bt, bx2 + badgeW/2, by2 + 8);
      ctx.textAlign = 'left';
    }
  }
}

/* ---------------- 遮罩：开场 / 结算 / 帮助 ---------------- */
function drawOverlay(ctx, S, ui){
  if (!ui.overlay) return;
  var F = '"PingFang SC","Microsoft YaHei",sans-serif';

  ctx.fillStyle = 'rgba(24,22,18,.62)';
  ctx.fillRect(0, 0, 460, 1000);

  var cw = 372, cx = (460 - cw)/2;

  if (ui.overlay === 'start'){
    var cy = 282, ch = 352;
    card(ctx, cx, cy, cw, ch);

    ctx.fillStyle = C.amber;
    ctx.font = '10px ' + F;
    ctx.textAlign = 'center';
    ctx.fillText('洪 崖 洞 · 试 玩 关', 230, cy + 34);

    ctx.fillStyle = C.ink;
    ctx.font = '600 30px ' + F;
    ctx.fillText('一楼是几楼', 230, cy + 76);

    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(190, cy + 92); ctx.lineTo(270, cy + 92);
    ctx.stroke();

    var lines = [
      ['你是这栋楼的电梯工', C.ink, 600, 14],
      ['客人只说一句人话，比如「我去 1 楼」', C.ink2, 400, 12.5],
      ['把他送到他要去的那个「1 楼」', C.ink2, 400, 12.5],
      ['送错了，他会自己走掉', C.ink2, 400, 12.5],
      ['摸不准就点「追问」，花 3 秒换一句实话', C.amber, 600, 12.5]
    ];
    for (var i=0;i<lines.length;i++){
      ctx.fillStyle = lines[i][1];
      ctx.font = lines[i][2] + ' ' + lines[i][3] + 'px ' + F;
      ctx.fillText(lines[i][0], 230, cy + 128 + i*26);
    }

    var b = ui.startBtn;
    ctx.fillStyle = C.ink;
    rr(ctx, b.x, b.y, b.w, b.h, 8); ctx.fill();
    ctx.fillStyle = C.gold;
    ctx.font = '600 16px ' + F;
    ctx.fillText('开 始 上 班', b.x + b.w/2, b.y + 30);
    ctx.textAlign = 'left';
    return;
  }

  if (ui.overlay === 'end'){
    var e = ui.endData || {};
    var cy2 = 268, ch2 = 430;
    card(ctx, cx, cy2, cw, ch2);

    ctx.fillStyle = C.amber;
    ctx.font = '10px ' + F;
    ctx.textAlign = 'center';
    ctx.fillText('洪 崖 洞 · 试 玩 关', 230, cy2 + 32);

    ctx.fillStyle = C.ink;
    ctx.font = '600 24px ' + F;
    ctx.fillText(e.cleared ? '这一班，收工了' : '时间到了', 230, cy2 + 70);

    var rows = [
      ['送对', e.ok + ' / ' + e.total],
      ['走丢', e.lost + ' 人'],
      ['正确率', e.rate + '%'],
      ['得分', String(e.score)]
    ];
    for (var r=0;r<rows.length;r++){
      var ry = cy2 + 112 + r*32;
      ctx.fillStyle = C.ink3;
      ctx.font = '12px ' + F;
      ctx.textAlign = 'left';
      ctx.fillText(rows[r][0], cx + 42, ry);
      ctx.fillStyle = C.ink;
      ctx.font = '600 15px ' + F;
      ctx.textAlign = 'right';
      ctx.fillText(rows[r][1], cx + cw - 42, ry);
    }

    ctx.textAlign = 'center';
    if (e.rate >= 80){
      ctx.fillStyle = C.ink2;
      ctx.font = '11.5px ' + F;
      ctx.fillText('老电梯工的笔记本上写着一句话：', 230, cy2 + 262);
      ctx.fillStyle = C.ink;
      ctx.font = '600 12.5px ' + F;
      ctx.fillText('「我在这栋楼住了三年，', 230, cy2 + 288);
      ctx.fillText('今天第一次找到自己家。」', 230, cy2 + 308);
    } else {
      ctx.fillStyle = C.ink2;
      ctx.font = '12px ' + F;
      ctx.fillText('记住：这栋楼里，1 楼有三个。', 230, cy2 + 280);
      ctx.fillText('客人说的「1 楼」，得看他要做什么。', 230, cy2 + 302);
    }

    var b2 = ui.againBtn;
    ctx.fillStyle = C.ink;
    rr(ctx, b2.x, b2.y, b2.w, b2.h, 8); ctx.fill();
    ctx.fillStyle = C.gold;
    ctx.font = '600 15px ' + F;
    ctx.fillText('再 上 一 班', b2.x + b2.w/2, b2.y + 28);
    ctx.textAlign = 'left';
    return;
  }

  if (ui.overlay === 'help'){
    var cy3 = 226, ch3 = 428;
    card(ctx, cx, cy3, cw, ch3);

    ctx.fillStyle = C.ink;
    ctx.font = '600 20px ' + F;
    ctx.textAlign = 'center';
    ctx.fillText('这栋楼里的三个「1 楼」', 230, cy3 + 46);

    var items = [
      ['1F', '临江路 · 江边', '最底下的地面层，去坐船走这里'],
      ['4F', '轻轨连廊', '导航把这里标成 1 楼，出站就能坐轻轨'],
      ['11F', '沧白路 · 顶楼', '门牌从这里开始编 1 楼，是条真马路']
    ];
    for (var k2=0;k2<items.length;k2++){
      var iy = cy3 + 80 + k2*94;
      ctx.fillStyle = 'rgba(197,138,43,.10)';
      rr(ctx, cx + 26, iy, cw - 52, 80, 6); ctx.fill();

      ctx.fillStyle = C.amber;
      ctx.font = '600 20px ' + F;
      ctx.textAlign = 'left';
      ctx.fillText(items[k2][0], cx + 42, iy + 32);

      ctx.fillStyle = C.ink;
      ctx.font = '600 13px ' + F;
      ctx.fillText(items[k2][1], cx + 92, iy + 28);

      ctx.fillStyle = C.ink2;
      ctx.font = '11px ' + F;
      wrapText(ctx, items[k2][2], cx + 42, iy + 56, cw - 96, 18);
    }

    ctx.fillStyle = C.ink3;
    ctx.font = '11px ' + F;
    ctx.textAlign = 'center';
    ctx.fillText('点任意位置关闭', 230, cy3 + ch3 - 24);
    ctx.textAlign = 'left';
  }
}

function card(ctx, x, y, w, h){
  ctx.fillStyle = 'rgba(20,18,14,.30)';
  rr(ctx, x+3, y+4, w, h, 12); ctx.fill();
  ctx.fillStyle = C.paper;
  rr(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.6;
  rr(ctx, x, y, w, h, 12); ctx.stroke();
}

function wrapText(ctx, text, x, y, maxW, lh){
  var cur = '';
  var line = 0;
  for (var i=0;i<text.length;i++){
    var ch = text.charAt(i);
    if (cur && ctx.measureText(cur + ch).width > maxW){
      ctx.fillText(cur, x, y + line*lh);
      line++; cur = ch;
    } else cur += ch;
  }
  if (cur) ctx.fillText(cur, x, y + line*lh);
}

/* ---------------- 总绘制 ---------------- */
function draw(ctx, S, FLOORS, ui){
  // 底部操作区底板（直接从楼体下沿接起来，不留缝）
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, BOT + 1, 460, 1000 - BOT - 1);
  ctx.strokeStyle = 'rgba(34,32,28,.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, BOT + 1); ctx.lineTo(460, BOT + 1);
  ctx.stroke();

  drawHud(ctx, S);
  drawSlots(ctx, S);
  drawFloors(ctx, S, FLOORS, ui);

  // 浮字（得分/走丢）—— 必须在遮罩之前，否则会压在结算卡片上
  if (!ui.overlay && S.toast && S.toast.t > 0){
    var a = Math.min(1, S.toast.t / 0.5);
    var rise = (1.5 - S.toast.t) * 16;   // 慢慢往上飘，像真的浮起来
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '600 20px "PingFang SC",sans-serif';
    ctx.fillStyle = 'rgba(244,239,228,.9)';
    ctx.fillText(S.toast.text, 231.5, 590 - rise);
    ctx.fillStyle = S.toast.color;
    ctx.fillText(S.toast.text, 230, 588 - rise);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  drawOverlay(ctx, S, ui);
}

/* ---------------- 命中判定 ---------------- */
function hitTest(x, y, S, ui){
  if (ui.overlay === 'start'){
    var b = ui.startBtn;
    if (inside(x, y, b)) return { type: 'start' };
    return { type: 'none' };
  }
  if (ui.overlay === 'end'){
    var b2 = ui.againBtn;
    if (inside(x, y, b2)) return { type: 'again' };
    return { type: 'none' };
  }
  if (ui.overlay === 'help'){
    return { type: 'closeHelp' };
  }

  // 楼层按钮
  for (var k=0;k<12;k++){
    var r = btnRect(k);
    if (inside(x, y, r)){
      if (k === 11) return { type: 'help' };
      return { type: 'floor', f: k + 1 };
    }
  }

  // 追问
  for (var i=0;i<SLOTS;i++){
    if (!S.car[i]) continue;
    var ab = askRect(i);
    if (inside(x, y, ab)) return { type: 'ask', index: i };
  }
  return { type: 'none' };
}

function inside(x, y, r){
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function makeUi(){
  return {
    overlay: 'start',
    endData: null,
    pressF: 0,
    pressT: 0,
    startBtn: { x: 110, y: 566, w: 240, h: 46 },
    againBtn: { x: 110, y: 622, w: 240, h: 44 }
  };
}

module.exports = {
  draw: draw,
  hitTest: hitTest,
  makeUi: makeUi,
  BOT: BOT
};
