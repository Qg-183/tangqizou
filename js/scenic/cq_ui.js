/* ============================================================
 * cq_ui.js —— 《畅游重庆》界面层（画在主 2D 画布，覆盖街景）
 *
 * HUD：地区名 / 打卡进度 / 里程 / 返回键（都在顶部，不挡路面）
 * 介绍条：打卡时从屏幕底部滑出的横条，绝不挡住前方视野
 * 结算页：打卡数、里程、用时、重玩 / 返回
 *
 * 配色、圆角、字号与《烫起走》主玩法、山城寻宝保持同一套：
 * 深棕漆底 + 描金细边 + 火锅红做强调，字只有 13 / 15 / 18 / 26 四档。
 * ============================================================ */
var DATA = require('./cq_data.js');
var CFG = DATA.CFG;
var W = 960, H = 540;
var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';
var CREAM = '#F4EFE4', GOLD = '#F0D98A', INK = '#2A2622', RED = '#D8402A';

function rr(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}

/* 深棕漆底面板：和寻宝弹窗、跑酷结算卡同一个材质 */
function plate(ctx, x, y, w, h, r){
  var g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(46,32,20,.94)');
  g.addColorStop(0.6, 'rgba(26,18,12,.94)');
  g.addColorStop(1, 'rgba(13,9,6,.96)');
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();
  var hl = ctx.createLinearGradient(0, y, 0, y + h * 0.4);
  hl.addColorStop(0, 'rgba(255,238,196,.16)');
  hl.addColorStop(1, 'rgba(255,238,196,0)');
  rr(ctx, x + 1, y + 1, w - 2, h * 0.4, r); ctx.fillStyle = hl; ctx.fill();
  ctx.strokeStyle = 'rgba(240,217,138,.46)';
  ctx.lineWidth = 1.3;
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.stroke();
}

/* 返回键 / 结算按钮命中区，与 game.js 分发共用 */
var BACK_BTN = { x: 872, y: 18, w: 72, h: 44 };
var AGAIN_BTN = { x: 330, y: 350, w: 140, h: 52 };
var HOME_BTN  = { x: 490, y: 350, w: 140, h: 52 };

function hitBack(x, y){ return x>=BACK_BTN.x && x<=BACK_BTN.x+BACK_BTN.w && y>=BACK_BTN.y && y<=BACK_BTN.y+BACK_BTN.h; }
function hitAgain(x, y){ return x>=AGAIN_BTN.x && x<=AGAIN_BTN.x+AGAIN_BTN.w && y>=AGAIN_BTN.y && y<=AGAIN_BTN.y+AGAIN_BTN.h; }
function hitHome(x, y){ return x>=HOME_BTN.x && x<=HOME_BTN.x+HOME_BTN.w && y>=HOME_BTN.y && y<=HOME_BTN.y+HOME_BTN.h; }

function drawHud(ctx, S){
  var a = DATA.AREAS[S.areaIdx];

  // 地区名：左侧一道短金条把视线钉住，下面是副标题
  ctx.fillStyle = 'rgba(240,217,138,.85)';
  rr(ctx, 26, 24, 3.5, 24, 1.8); ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = '700 26px ' + FONT;
  ctx.fillText(a.name, 40, 44);
  ctx.fillStyle = 'rgba(244,239,228,.86)';
  ctx.font = '500 13px ' + FONT;
  ctx.fillText(a.sub, 40, 64);

  // 打卡进度：小条 + 计数，别只给一个分数
  var done = S.checkedCount, total = S.marks.length;
  var pw = 132, px = 40, py = 78;
  ctx.fillStyle = 'rgba(0,0,0,.42)';
  rr(ctx, px, py, pw, 5, 2.5); ctx.fill();
  if (total > 0){
    var pg = ctx.createLinearGradient(px, 0, px + pw, 0);
    pg.addColorStop(0, '#D8A03C'); pg.addColorStop(1, '#FFE9B0');
    rr(ctx, px, py, Math.max(3, pw * done / total), 5, 2.5);
    ctx.fillStyle = pg; ctx.fill();
  }
  ctx.fillStyle = 'rgba(244,239,228,.82)';
  ctx.font = '600 12px ' + FONT;
  ctx.fillText('打卡 ' + done + ' / ' + total, px + pw + 12, py + 6);

  // 里程：右上角一块小漆牌，返回键左边留 12px
  var meters = Math.round(S.z * 4);
  var mw = 96, mx = BACK_BTN.x - mw - 12, my = 22;
  plate(ctx, mx, my, mw, 34, 10);
  ctx.textAlign = 'right';
  ctx.fillStyle = CREAM;
  ctx.font = '700 17px ' + FONT;
  ctx.fillText(meters + ' 米', mx + mw - 12, my + 23);

  // 返回键
  plate(ctx, BACK_BTN.x, BACK_BTN.y, BACK_BTN.w, BACK_BTN.h, 11);
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '600 15px ' + FONT;
  ctx.fillText('返回', BACK_BTN.x + BACK_BTN.w/2, BACK_BTN.y + 28);

  // 操作提示（开局前几秒淡出；有打卡介绍条时让位，避免文字叠在一起）
  if (S.time < 5 && !S.card){
    var al = Math.min(1, (5 - S.time) / 1.5) * 0.78;
    ctx.fillStyle = 'rgba(244,239,228,' + al.toFixed(2) + ')';
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'left';
    ctx.fillText('◀ 点左半屏', 28, H - 24);
    ctx.textAlign = 'right';
    ctx.fillText('点右半屏 ▶', W - 28, H - 24);
    ctx.textAlign = 'center';
    ctx.fillText('按住下方加速', W/2, H - 24);
  }

  // 底部进度条
  var prog = (function(){
    var t = S.marks.length * CFG.SEGMENT + CFG.SEGMENT * 0.5;
    return Math.min(1, S.z / t);
  })();
  ctx.fillStyle = 'rgba(20,18,16,.42)';
  rr(ctx, 28, H - 10, W - 56, 4, 2); ctx.fill();
  var bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#D8A03C'); bg.addColorStop(1, '#FFE9B0');
  ctx.fillStyle = bg;
  rr(ctx, 28, H - 10, (W - 56) * prog, 4, 2); ctx.fill();
  ctx.textAlign = 'left';
}

/* 打卡介绍条：贴屏幕底部的一块横条，从下滑入、停留、淡出。
 * 关键改进：只占底部约 100px，前方街景与路面完全不被遮挡。
 * 样式做成老重庆的票根：漆底、金框、左侧一枚朱红印章。 */
function drawIntroBar(ctx, S){
  if (!S.card) return;
  var m = S.card.mark;
  var life = S.card.t;
  var a = Math.min(1, life / 0.5, (CFG.CARD_TIME - life) / 0.35);
  a = Math.max(0, Math.min(1, a));

  var barH = 100, barY = H - barH - 26;
  ctx.save();
  ctx.globalAlpha = a;
  plate(ctx, 22, barY, W - 44, barH, 12);

  // 左侧朱红印章：一眼看出这是"打卡"这件事，不是一条普通提示
  ctx.fillStyle = 'rgba(196,58,38,.92)';
  rr(ctx, 34, barY + (barH - 52)/2, 46, 52, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(255,232,208,.55)';
  ctx.lineWidth = 1.2;
  rr(ctx, 37, barY + (barH - 52)/2 + 3, 40, 46, 4); ctx.stroke();
  ctx.fillStyle = '#FFF3E6';
  ctx.font = '700 16px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText('打', 57, barY + (barH - 52)/2 + 23);
  ctx.fillText('卡', 57, barY + (barH - 52)/2 + 43);

  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = '700 20px ' + FONT;
  ctx.fillText(m.name, 98, barY + 34);

  // 介绍正文（一行，超长截断）
  var maxW = W - 230;
  ctx.fillStyle = CREAM;
  ctx.font = '500 14px ' + FONT;
  var intro = m.intro;
  if (ctx.measureText(intro).width > maxW){
    while (ctx.measureText(intro + '…').width > maxW) intro = intro.slice(0,-1);
    intro += '…';
  }
  ctx.fillText(intro, 98, barY + 62);

  // 冷知识（绿色小字，一行）
  ctx.fillStyle = '#9fd8c0';
  ctx.font = '500 12.5px ' + FONT;
  var fact = '冷知识：' + m.fact;
  if (ctx.measureText(fact).width > maxW){
    while (ctx.measureText(fact + '…').width > maxW) fact = fact.slice(0,-1);
    fact += '…';
  }
  ctx.fillText(fact, 98, barY + 84);

  // 票根齿孔：右侧一道虚线，收住整条带子
  ctx.strokeStyle = 'rgba(240,217,138,.22)';
  ctx.lineWidth = 1;
  var px = W - 96;
  for (var y = barY + 14; y < barY + barH - 12; y += 9){
    ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + 4); ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawFinish(ctx, S){
  if (!S.done) return;
  ctx.fillStyle = 'rgba(10,8,6,0.74)';
  ctx.fillRect(0, 0, W, H);

  // 卡片包住两个按钮（按钮命中区固定在 350–402，卡片就必须盖到这里）
  plate(ctx, 200, 88, 560, 336, 20);

  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '700 30px ' + FONT;
  ctx.fillText('畅游重庆 · 收工', W/2, 138);
  ctx.strokeStyle = 'rgba(240,217,138,.24)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(292, 152); ctx.lineTo(668, 152); ctx.stroke();

  // 三项数据：三栏票据式排版
  var all = S.checkedCount === S.marks.length;
  var cells = [
    ['打卡', S.checkedCount + ' / ' + S.marks.length, all ? '#7EE0B8' : GOLD],
    ['里程', Math.round(S.z * 4) + ' 米', CREAM],
    ['用时', S.time.toFixed(1) + ' 秒', CREAM]
  ];
  for (var i=0;i<cells.length;i++){
    var cx = W/2 + (i - 1) * 168;
    ctx.fillStyle = 'rgba(244,239,228,.42)';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText(cells[i][0], cx, 186);
    ctx.fillStyle = cells[i][2];
    ctx.font = '700 20px ' + FONT;
    ctx.fillText(cells[i][1], cx, 214);
    if (i < 2){
      ctx.strokeStyle = 'rgba(240,217,138,.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx + 84, 174); ctx.lineTo(cx + 84, 222); ctx.stroke();
    }
  }

  ctx.fillStyle = all ? '#7EE0B8' : 'rgba(244,239,228,.72)';
  ctx.font = '500 14px ' + FONT;
  ctx.fillText(all ? '硬是逛完了整座山城，巴适！' : '还有几处没打到卡，下回接着逛。', W/2, 262);

  // 没打卡的地方列一下名字，比"还有几处"具体
  var left = [];
  for (var k=0;k<S.marks.length;k++){
    var mk = S.marks[k];
    if (!S.checked[mk.id] && mk.name) left.push(mk.name);
  }
  if (left.length && left.length <= 4){
    ctx.fillStyle = 'rgba(244,239,228,.44)';
    ctx.font = '500 12px ' + FONT;
    ctx.fillText('没逛到：' + left.join(' · '), W/2, 286);
  }

  drawBtn(ctx, AGAIN_BTN, '再逛一次', true);
  drawBtn(ctx, HOME_BTN, '回首页', false);
  ctx.textAlign = 'left';
}

function drawBtn(ctx, b, label, primary){
  if (primary){
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    rr(ctx, b.x + 2, b.y + 4, b.w, b.h, 12); ctx.fill();
    var g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    g.addColorStop(0, '#FFEFC4');
    g.addColorStop(1, '#E0AF52');
    rr(ctx, b.x, b.y, b.w, b.h, 12); ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.38)';
    rr(ctx, b.x + 3, b.y + 3, b.w - 6, b.h * 0.4, 9); ctx.fill();
    ctx.fillStyle = '#3A2A0C';
    ctx.font = '700 18px ' + FONT;
  } else {
    ctx.fillStyle = 'rgba(244,239,228,.12)';
    rr(ctx, b.x, b.y, b.w, b.h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(240,217,138,.55)';
    ctx.lineWidth = 1.3;
    rr(ctx, b.x, b.y, b.w, b.h, 12); ctx.stroke();
    ctx.fillStyle = CREAM;
    ctx.font = '600 17px ' + FONT;
  }
  ctx.textAlign = 'center';
  ctx.fillText(label, b.x + b.w/2, b.y + b.h/2 + 6.5);
}

function draw(ctx, S){
  drawHud(ctx, S);
  if (!S.done) drawIntroBar(ctx, S);
  drawFinish(ctx, S);
}

module.exports = {
  draw: draw,
  hitBack: hitBack,
  hitAgain: hitAgain,
  hitHome: hitHome
};
