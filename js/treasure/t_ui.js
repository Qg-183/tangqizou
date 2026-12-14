/* ============================================================
 * t_ui.js —— 《山城寻宝 · 密室逃脱》界面层（画 + 命中，不碰 wx / 存档）
 *
 * 页面 page：
 *   'wall'   照片墙选关（10 张地标照片 + 门 + 锁定态 + 第11关敬请期待）
 *   'room'   第一人称房间（HUD + 线索面板 + 道具条 + 底部导航）
 *   'codex'  图鉴   'bag' 背包   'rank' 排行
 * 弹窗 modal：null | 'clue' | 'deco' | 'safe'（密码键盘）| 'solved' | 'failed' | 'coming'
 *
 * 房间操作：左右拖画面=转身；点物件=调查（拾取由 t_main 用 pickProp 判定）。
 * 绘制与命中共用一份布局常量 L。
 * ============================================================ */
var DATA = require('./t_data.js');
var TW = require('./t_world.js');
var DR = require('./t_draw.js');

var W = 960, H = 540;
var FONT = DR.FONT;
var GOLD = '#F0D98A', CREAM = '#F4EFE4', RED = '#D8402A', INK = '#2A2622';

/* ------------------------------------------------------------
 * 960×540 的 y 轴分区（改坐标前先看这张表，别再让两块东西打架）：
 *   0   – 52    顶栏（返回 / 关卡名 / 金币 / 体力 / 齿轮 / 倒计时）
 *   54  – 96    保险柜密码条（clueBar，单行紧凑，把第一人称视野让出来）
 *   96  – 446   主视野：房间 3D、准星、物件名条、左下轮盘
 *   400 – 432   开局操作提示（lookHint，压在主视野下缘，不碰北墙传送门提示）
 *   452 – 494   道具栏安全区（4 格：图标 + 名称 + 右上数量徽章）
 *   498 – 534   底部导航安全区（选关 / 图鉴 / 背包 / 排行）
 * 两块底部区域之间留 4px 空隙、各自独立成条，文字永远压不到一起。
 * ------------------------------------------------------------ */
var L = {
  back:    { x: 14, y: 12, w: 40, h: 40 },
  title:   { x: 62, y: 12, w: 210, h: 40 },
  coin:    { x: 640, y: 14, w: 110, h: 34 },
  stam:    { x: 758, y: 14, w: 84, h: 34 },
  gear:    { x: 850, y: 12, w: 40, h: 40 },
  timePill:{ x: 900, y: 14, w: 46, h: 34 },
  clueBar: { x: 250, y: 54, w: 460, h: 42 },     // 4 位密码槽（单行，压扁）
  itemBar: { x: 266, y: 452, w: 428, h: 42 },    // 工具条安全区
  nav:     { y: 498, h: 36 },                    // 导航安全区
  joy:     { cx: 120, cy: 396, r: 62 },          // 左下移动轮盘
  lookHint:{ x: 286, y: 400, w: 388, h: 32 }
};
var NAV_W = 96, NAV_GAP = 8, NAV_H = 36;
var NAV_X0 = Math.round((W - (4*NAV_W + 3*NAV_GAP)) / 2), NAV_Y = L.nav.y;
L.navItems = [
  { id:'wall',  label:'选关', icon:'compass' },
  { id:'codex', label:'图鉴', icon:'book' },
  { id:'bag',   label:'背包', icon:'bag' },
  { id:'rank',  label:'排行', icon:'trophy' }
];

function inRect(x, y, r){ return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

function navRect(i){ return { x: NAV_X0 + i*(NAV_W+NAV_GAP), y: NAV_Y, w: NAV_W, h: NAV_H }; }

/* ---------------- 通用件 ---------------- */
function plate(c, x, y, w, h, r, fill, stroke){
  r = (r==null) ? 10 : r;
  var f = fill || 'rgba(20,16,12,0.62)';
  DR.rr(c, x, y, w, h, r); c.fillStyle = f; c.fill();
  if (f !== 'rgba(0,0,0,0)'){
    // 上亮下暗的竖向渐变，面板才不像一块死色
    var g = c.createLinearGradient(0, y, 0, y+h);
    g.addColorStop(0, 'rgba(255,244,214,0.10)');
    g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.18)');
    DR.rr(c, x, y, w, h, r); c.fillStyle = g; c.fill();
    // 内圈高光
    DR.rr(c, x+1, y+1, w-2, h-2, Math.max(2,r-1));
    c.strokeStyle = 'rgba(255,240,200,0.10)'; c.lineWidth = 1; c.stroke();
  }
  if (stroke !== null){
    c.strokeStyle = stroke || 'rgba(240,217,138,0.5)'; c.lineWidth = 1.4;
    DR.rr(c, x, y, w, h, r); c.stroke();
  }
}

function drawIcon(c, name, x, y, s, col){
  c.save(); c.translate(x, y); c.strokeStyle = col || CREAM; c.fillStyle = col || CREAM;
  c.lineWidth = Math.max(1.5, s*0.14); c.lineJoin='round'; c.lineCap='round';
  var r = s/2;
  if (name === 'compass'){
    c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.stroke();
    c.beginPath(); c.moveTo(-r*0.4,r*0.4); c.lineTo(r*0.5,-r*0.5); c.lineTo(r*0.1,-r*0.1);
    c.lineTo(-r*0.5,r*0.5); c.closePath(); c.fill();
  } else if (name === 'book'){
    c.beginPath(); c.moveTo(-r,-r*0.7); c.lineTo(0,-r*0.4); c.lineTo(r,-r*0.7);
    c.lineTo(r,r*0.7); c.lineTo(0,r*0.4); c.lineTo(-r,r*0.7); c.closePath(); c.stroke();
    c.beginPath(); c.moveTo(0,-r*0.4); c.lineTo(0,r*0.4); c.stroke();
  } else if (name === 'bag'){
    c.beginPath(); c.arc(-r*0.3,-r*0.5,r*0.35,Math.PI,0); c.stroke();
    c.beginPath(); c.arc(r*0.3,-r*0.5,r*0.35,Math.PI,0); c.stroke();
    DR.rr(c,-r*0.85,-r*0.4,r*1.7,r*1.4,r*0.2); c.stroke();
  } else if (name === 'trophy'){
    c.beginPath(); c.moveTo(-r*0.7,-r*0.7); c.lineTo(r*0.7,-r*0.7);
    c.lineTo(r*0.5,r*0.1); c.lineTo(-r*0.5,r*0.1); c.closePath(); c.stroke();
    c.beginPath(); c.moveTo(0,r*0.1); c.lineTo(0,r*0.5); c.stroke();
    c.beginPath(); c.moveTo(-r*0.4,r*0.7); c.lineTo(r*0.4,r*0.7); c.stroke();
  } else if (name === 'gear'){
    c.beginPath(); c.arc(0,0,r*0.45,0,Math.PI*2); c.stroke();
    for (var k=0;k<8;k++){ var a=k*Math.PI/4;
      c.beginPath(); c.moveTo(Math.cos(a)*r*0.6,Math.sin(a)*r*0.6);
      c.lineTo(Math.cos(a)*r*0.95,Math.sin(a)*r*0.95); c.stroke(); }
  } else if (name === 'back'){
    c.beginPath(); c.moveTo(r*0.4,-r*0.7); c.lineTo(-r*0.4,0); c.lineTo(r*0.4,r*0.7); c.stroke();
  } else if (name === 'chili'){
    c.beginPath(); c.moveTo(-r*0.1,-r*0.2);
    c.quadraticCurveTo(-r*0.7,r*0.1,-r*0.3,r*0.7);
    c.quadraticCurveTo(r*0.2,r*0.9,r*0.2,r*0.1);
    c.quadraticCurveTo(r*0.2,-r*0.3,-r*0.1,-r*0.2); c.closePath(); c.fill();
    c.strokeStyle='#2E8B4A'; c.beginPath();
    c.moveTo(0,-r*0.2); c.quadraticCurveTo(r*0.1,-r*0.6,r*0.5,-r*0.6); c.stroke();
  } else if (name === 'lens'){
    c.beginPath(); c.arc(-r*0.15,-r*0.15,r*0.55,0,Math.PI*2); c.stroke();
    c.beginPath(); c.moveTo(r*0.25,r*0.25); c.lineTo(r*0.7,r*0.7); c.stroke();
  } else if (name === 'map'){
    DR.rr(c,-r*0.8,-r*0.6,r*1.6,r*1.2,r*0.15); c.stroke();
    c.beginPath(); c.moveTo(-r*0.3,-r*0.6); c.lineTo(-r*0.3,r*0.6); c.stroke();
    c.beginPath(); c.moveTo(r*0.3,-r*0.6); c.lineTo(r*0.3,r*0.6); c.stroke();
  } else if (name === 'hint'){
    c.beginPath(); c.arc(0,-r*0.2,r*0.5,0,Math.PI*2); c.stroke();
    c.fillStyle=col||CREAM; c.fillRect(-r*0.15,r*0.4,r*0.3,r*0.4);
  } else if (name === 'key'){
    c.beginPath(); c.arc(-r*0.35,0,r*0.35,0,Math.PI*2); c.stroke();
    c.beginPath(); c.moveTo(0,0); c.lineTo(r*0.8,0); c.stroke();
    c.beginPath(); c.moveTo(r*0.6,0); c.lineTo(r*0.6,r*0.35); c.stroke();
  } else if (name === 'lock'){
    DR.rr(c,-r*0.5,-r*0.05,r,r*0.8,r*0.15); c.fill();
    c.strokeStyle=col||CREAM; c.lineWidth=Math.max(1.5,s*0.12);
    c.beginPath(); c.arc(0,-r*0.05,r*0.35,Math.PI,0); c.stroke();
  } else if (name === 'door'){
    DR.rr(c,-r*0.6,-r*0.9,r*1.2,r*1.8,r*0.12); c.stroke();
    c.fillStyle=col||CREAM; c.beginPath(); c.arc(r*0.3,0,r*0.12,0,Math.PI*2); c.fill();
  }
  c.restore();
}

/* ---------------- 漆金 / 铜扣 / 印章：整套弹窗共用一套材质 ----------------
 * 三份文件（t_ui / run_ui / cq_ui）的观感要像同一个游戏，所以配色与圆角
 * 全部收在这里，别在某个弹窗里临时调一个新的金。
 */
var LAC0 = 'rgba(48,33,20,0.97)', LAC1 = 'rgba(28,19,12,0.98)', LAC2 = 'rgba(14,10,7,0.99)';
var GOLD_D = '#B0842E', GOLD_L = '#FFE9B0';

/* 深棕漆底 + 金色双描边 + 顶面高光：所有大面板的统一底 */
function lacquer(c, x, y, w, h, r){
  r = (r==null) ? 16 : r;
  var g = c.createLinearGradient(0, y, 0, y+h);
  g.addColorStop(0, LAC0); g.addColorStop(0.52, LAC1); g.addColorStop(1, LAC2);
  DR.rr(c, x, y, w, h, r); c.fillStyle = g; c.fill();
  var hl = c.createLinearGradient(0, y, 0, y+h*0.36);
  hl.addColorStop(0, 'rgba(255,238,196,0.15)');
  hl.addColorStop(1, 'rgba(255,238,196,0)');
  DR.rr(c, x+1.5, y+1.5, w-3, h*0.36, r); c.fillStyle = hl; c.fill();
  c.strokeStyle = 'rgba(240,217,138,0.70)'; c.lineWidth = 1.7;
  DR.rr(c, x+0.5, y+0.5, w-1, h-1, r); c.stroke();
  c.strokeStyle = 'rgba(240,217,138,0.20)'; c.lineWidth = 1;
  DR.rr(c, x+5, y+5, w-10, h-10, Math.max(3, r-4)); c.stroke();
}

/* 铜扣：四角压一颗，面板立刻有"老物件"的分量 */
function stud(c, x, y, r){
  var g = c.createRadialGradient(x-r*0.35, y-r*0.4, r*0.18, x, y, r);
  g.addColorStop(0, GOLD_L); g.addColorStop(0.62, '#C89A48'); g.addColorStop(1, '#6B4A12');
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y, r, 0, Math.PI*2); c.fill();
  c.strokeStyle = 'rgba(56,38,12,0.55)'; c.lineWidth = 0.9;
  c.beginPath(); c.arc(x, y, r, 0, Math.PI*2); c.stroke();
}
function studs(c, x, y, w, h, inset, r){
  inset = inset || 11; r = r || 3;
  stud(c, x+inset, y+inset, r); stud(c, x+w-inset, y+inset, r);
  stud(c, x+inset, y+h-inset, r); stud(c, x+w-inset, y+h-inset, r);
}

/* 朱红印章：两字竖排，通关/宝藏这类"认定"用它比一个勾更有收藏感 */
function seal(c, cx, cy, r, text, rot){
  c.save();
  c.translate(cx, cy); c.rotate(rot == null ? -0.12 : rot);
  DR.rr(c, -r, -r, r*2, r*2, r*0.26);
  var sg = c.createLinearGradient(-r, -r, r, r);
  sg.addColorStop(0, 'rgba(214,74,48,0.96)');
  sg.addColorStop(1, 'rgba(150,36,24,0.96)');
  c.fillStyle = sg; c.fill();
  c.strokeStyle = 'rgba(255,232,208,0.60)'; c.lineWidth = 1.1;
  DR.rr(c, -r+1.8, -r+1.8, r*2-3.6, r*2-3.6, r*0.20); c.stroke();
  c.fillStyle = 'rgba(255,246,232,0.95)'; c.textAlign = 'center';
  if (text.length >= 2){
    c.font = '700 '+Math.round(r*0.92)+'px '+FONT;
    c.fillText(text.charAt(0), 0, -r*0.10);
    c.fillText(text.charAt(1), 0, r*0.84);
  } else {
    c.font = '700 '+Math.round(r*1.10)+'px '+FONT;
    c.fillText(text, 0, r*0.38);
  }
  c.restore(); c.textAlign = 'left';
}

/* 进度星标：3 颗，亮 / 暗一眼看出这关的完成度 */
function starRow(c, x, y, n, total, size, onCol, offCol){
  for (var i=0;i<total;i++){
    var cx = x + i*size*2.2, r = size;
    c.beginPath();
    for (var k=0;k<10;k++){
      var a = -Math.PI/2 + k*Math.PI/5, rr2 = (k%2) ? r*0.44 : r;
      var px = cx + Math.cos(a)*rr2, py = y + Math.sin(a)*rr2;
      if (k===0) c.moveTo(px,py); else c.lineTo(px,py);
    }
    c.closePath();
    c.fillStyle = i<n ? (onCol||'#FFD36A') : (offCol||'rgba(255,255,255,0.16)');
    c.fill();
    if (i<n){
      c.strokeStyle='rgba(255,246,214,0.55)'; c.lineWidth=0.8; c.stroke();
    }
  }
}

/* 小胶囊标签：状态角标统一用它（已装备 / 已通关 / 敬请期待…） */
function pill(c, x, y, w, h, fill, stroke, text, col, fs){
  DR.rr(c, x, y, w, h, h/2);
  c.fillStyle = fill; c.fill();
  if (stroke){ c.strokeStyle = stroke; c.lineWidth = 1.1; c.stroke(); }
  if (text){
    c.fillStyle = col || CREAM; c.font = '700 '+(fs||11)+'px '+FONT;
    c.textAlign = 'center';
    c.fillText(text, x+w/2, y+h/2 + (fs||11)*0.36);
    c.textAlign = 'left';
  }
}

/* ============================================================
 * 页面：照片墙（选关）
 * ============================================================ */
function drawWall(c, U, save, T){
  /* 背景：山城夜色（深蓝 → 暖褐），星点是暖白 + 灯笼橙两种，
     顶上再打一层暖光，免得整页像一张蓝底贴纸。 */
  var g=c.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#0A0F26'); g.addColorStop(0.55,'#171430'); g.addColorStop(1,'#2A1D26');
  c.fillStyle=g; c.fillRect(0,0,W,H);
  for (var i=0;i<96;i++){
    var sx=hash(i)*W, sy=hash(i+40)*H*0.58;
    var big = hash(i+3) > 0.9;
    c.globalAlpha=0.14+hash(i+9)*0.5;
    c.fillStyle = hash(i+5)>0.84 ? '#FFD9A0' : '#EAF0FF';
    c.fillRect(sx, sy, big?2:1, big?2:1);
  }
  c.globalAlpha=1;
  var tg=c.createRadialGradient(W*0.5,-30,20,W*0.5,-30,430);
  tg.addColorStop(0,'rgba(240,180,90,0.22)'); tg.addColorStop(1,'rgba(240,180,90,0)');
  c.fillStyle=tg; c.fillRect(0,0,W,270);

  /* 标题区：书法字 + 副标题，两侧细金线把标题收进画框 */
  c.textAlign='center';
  c.fillStyle=GOLD; c.font='700 27px '+FONT;
  c.fillText('山城寻宝 · 密室逃脱', W/2, 42);
  c.fillStyle='rgba(244,239,228,0.62)'; c.font='500 12px '+FONT;
  c.fillText('挑一扇门推开——每间屋子都藏着一段重庆的记忆和一只上锁的保险柜', W/2, 63);
  c.strokeStyle='rgba(240,217,138,0.22)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(70,36); c.lineTo(250,36); c.stroke();
  c.beginPath(); c.moveTo(710,36); c.lineTo(890,36); c.stroke();

  // 左上角返回（退出玩法）
  plate(c, L.back.x, L.back.y, L.back.w, L.back.h, 10);
  drawIcon(c,'back',L.back.x+20,L.back.y+20,20,GOLD);

  // 右上角总进度徽章：一眼看到"还差几间"
  var doneAll=0, totalLv=0;
  for (var da=0; da<DATA.LEVELS.length; da++){
    if (DATA.LEVELS[da].comingSoon) continue;
    totalLv++;
    var sv0=save.levels[DATA.LEVELS[da].id];
    if (sv0 && sv0.solved) doneAll++;
  }
  pill(c, W-152, 14, 138, 30, 'rgba(20,15,10,0.72)', 'rgba(240,217,138,0.42)',
       null, null);
  drawIcon(c,'trophy', W-136, 29, 14, GOLD);
  c.fillStyle=CREAM; c.font='700 12px '+FONT; c.textAlign='left';
  c.fillText('已通关 '+doneAll+' / '+totalLv, W-118, 33);

  /* 网格：5 列 3 行。行高 108 + 间距 12，第 3 行底边落在 y=452，
     下面是页脚与导航，第 11 关的整张卡片都在这条线之上，不会再被压住。 */
  U._wallRects = [];
  var cols=5, cw=172, ch=108, gapX=12, gapY=12;
  var startX=Math.round((W-(cols*cw+(cols-1)*gapX))/2), top=104;

  // 找出"下一个该打的关卡"，给它一盏呼吸灯
  var focusIdx=-1;
  for (var f=0; f<DATA.LEVELS.length; f++){
    var flv=DATA.LEVELS[f];
    var fsv=save.levels[flv.id];
    if (!flv.comingSoon && f<save.unlocked && !(fsv && fsv.solved)){ focusIdx=f; break; }
  }

  for (var k=0;k<DATA.LEVELS.length;k++){
    var lv=DATA.LEVELS[k];
    var col=k%cols, row=Math.floor(k/cols);
    var x=startX+(cw+gapX)*col, y=top+(ch+gapY)*row;
    var rect={ x:x, y:y, w:cw, h:ch, lv:lv.id };
    U._wallRects.push(rect);
    var locked = k >= save.unlocked;
    var solved = !!(save.levels[lv.id] && save.levels[lv.id].solved);
    var img = U.imgs && U.imgs[lv.area];
    var active = !locked && !lv.comingSoon;
    var short = lv.name.split(' · ')[0];

    // 卡片投影
    c.fillStyle='rgba(0,0,0,0.44)';
    DR.rr(c, x+2, y+5, cw, ch, 12); c.fill();

    // 封面
    DR.drawCover(c, img, x, y, cw, ch, 12);

    if (lv.comingSoon){
      c.fillStyle='rgba(10,8,12,0.80)'; DR.rr(c,x,y,cw,ch,12); c.fill();
    } else if (locked){
      c.fillStyle='rgba(8,8,12,0.76)'; DR.rr(c,x,y,cw,ch,12); c.fill();
    } else if (solved){
      c.fillStyle='rgba(26,72,44,0.26)'; DR.rr(c,x,y,cw,ch,12); c.fill();
    }

    // 编号条
    c.fillStyle='rgba(10,8,6,0.82)'; rrTop(c,x,y,cw,25,12); c.fill();
    c.fillStyle= locked ? 'rgba(240,217,138,0.42)' : GOLD;
    c.font='700 13px '+FONT; c.textAlign='left';
    c.fillText((k+1<10?'0':'')+(k+1), x+9, y+18);
    c.fillStyle= locked ? 'rgba(244,239,228,0.42)' : CREAM;
    c.font='700 12px '+FONT;
    c.fillText(short, x+34, y+18);

    if (lv.comingSoon){
      /* 第 11 关：挂一块木牌，不是一行字。牌面 + 两根挂链 + 铜钉 */
      var bw=132, bh=44, bx=x+(cw-bw)/2, by=y+ch/2-14;
      c.strokeStyle='rgba(200,154,72,0.55)'; c.lineWidth=1.6;
      c.beginPath(); c.moveTo(bx+34, y+25); c.lineTo(bx+34, by); c.stroke();
      c.beginPath(); c.moveTo(bx+bw-34, y+25); c.lineTo(bx+bw-34, by); c.stroke();
      var wg=c.createLinearGradient(0,by,0,by+bh);
      wg.addColorStop(0,'#6A4526'); wg.addColorStop(1,'#3A2412');
      DR.rr(c,bx,by,bw,bh,7); c.fillStyle=wg; c.fill();
      c.strokeStyle='rgba(240,217,138,0.62)'; c.lineWidth=1.2;
      DR.rr(c,bx,by,bw,bh,7); c.stroke();
      stud(c,bx+8,by+8,2.4); stud(c,bx+bw-8,by+8,2.4);
      c.fillStyle=GOLD; c.font='700 15px '+FONT; c.textAlign='center';
      c.fillText('敬请期待', bx+bw/2, by+22);
      c.fillStyle='rgba(244,239,228,0.55)'; c.font='500 10px '+FONT;
      c.fillText('下一间密室装修中', bx+bw/2, by+37);
      c.textAlign='left';
    } else if (locked){
      drawIcon(c,'lock',x+cw/2,y+ch/2-4,24,'rgba(244,239,228,0.66)');
      c.fillStyle='rgba(244,239,228,0.66)'; c.font='600 11px '+FONT; c.textAlign='center';
      c.fillText('先过第 '+(k)+' 关', x+cw/2, y+ch/2+26);
      c.textAlign='left';
    } else if (solved){
      // 通关印章 + 线索完成星标
      seal(c, x+cw-30, y+ch-30, 19, '通关');
      var gotN=0;
      var lsv=save.levels[lv.id];
      if (lsv && lsv.clues) for (var ck in lsv.clues) if (lsv.clues[ck]) gotN++;
      var stN = gotN>=4?3:(gotN>=2?2:(gotN>=1?1:0));
      starRow(c, x+12, y+ch-16, stN, 3, 5.4);
      c.fillStyle='rgba(244,239,228,0.72)'; c.font='600 10px '+FONT; c.textAlign='left';
      c.fillText('线索 '+gotN+'/4', x+12, y+ch-28);
    } else if (active){
      // 可挑战：底部一条压暗的入口带 + 呼吸的门
      var bgw=c.createLinearGradient(0,y+ch-34,0,y+ch);
      bgw.addColorStop(0,'rgba(0,0,0,0)'); bgw.addColorStop(1,'rgba(0,0,0,0.72)');
      DR.rr(c,x,y,cw,ch,12); c.fillStyle=bgw; c.fill();
      var pulse=0.55+0.45*Math.sin(T*3+k*0.7);
      c.save(); c.globalAlpha=pulse;
      drawIcon(c,'door',x+cw-18,y+ch-17,16,GOLD);
      c.restore();
      c.fillStyle=GOLD; c.font='700 11px '+FONT; c.textAlign='left';
      c.fillText('推门进入', x+11, y+ch-13);
    }

    // 画框：通关绿 / 可挑战金（当前目标多一圈呼吸光环）/ 未解锁灰
    if (k===focusIdx){
      var gl=0.30+0.26*Math.sin(T*2.6);
      c.strokeStyle='rgba(255,224,150,'+gl.toFixed(2)+')'; c.lineWidth=4;
      DR.rr(c,x-1.5,y-1.5,cw+3,ch+3,13); c.stroke();
    }
    c.strokeStyle = lv.comingSoon ? 'rgba(240,217,138,0.30)'
                  : (locked ? 'rgba(255,255,255,0.14)' : (solved?'#7FD08A':GOLD));
    c.lineWidth = solved?2.2:1.6;
    DR.rr(c,x+0.5,y+0.5,cw-1,ch-1,12); c.stroke();
    if (!locked && !lv.comingSoon) studs(c,x,y,cw,ch,8,2.2);
  }

  /* 页脚：已通关 / 金币 / 体力 + 一条 300px 的进度条，
     整条带子卡在 452–494，导航（498 起）另起一条，两者不重叠。 */
  var bg3=c.createLinearGradient(0,H-96,0,H);
  bg3.addColorStop(0,'rgba(0,0,0,0)'); bg3.addColorStop(1,'rgba(0,0,0,0.62)');
  c.fillStyle=bg3; c.fillRect(0,H-96,W,96);
  c.fillStyle='rgba(244,239,228,0.74)'; c.font='500 12px '+FONT; c.textAlign='center';
  c.fillText('金币 '+save.coins+'　·　体力 '+save.stamina+'/'+DATA.STAMINA.MAX
             +'　·　等级 '+save.level, W/2, 470);
  // 通关进度条
  var pbw=300, pbx=(W-pbw)/2, pby=478;
  c.fillStyle='rgba(0,0,0,0.5)'; DR.rr(c,pbx,pby,pbw,5,2.5); c.fill();
  if (doneAll>0){
    var pg=c.createLinearGradient(pbx,0,pbx+pbw,0);
    pg.addColorStop(0,'#7FD08A'); pg.addColorStop(1,'#F0D98A');
    DR.rr(c,pbx,pby,Math.max(4,pbw*doneAll/totalLv),5,2.5); c.fillStyle=pg; c.fill();
  }
  c.textAlign='left';

  drawNav(c, U);
}

/* 顶部圆角、底部直角的小条（照片墙编号条用） */
function rrTop(c,x,y,w,h,r){
  c.beginPath();
  c.moveTo(x+r,y);
  c.lineTo(x+w-r,y); c.arcTo(x+w,y,x+w,y+r,r);
  c.lineTo(x+w,y+h); c.lineTo(x,y+h);
  c.lineTo(x,y+r); c.arcTo(x,y,x+r,y,r);
  c.closePath();
}
function hash(i){ var x=Math.sin(i*127.1+311.7)*43758.5453; return x-Math.floor(x); }

/* ============================================================
 * 页面：房间 HUD
 * ============================================================ */
function drawRoomHud(c, U, save, T){
  var S=U.S;
  // 顶栏
  plate(c, L.back.x, L.back.y, L.back.w, L.back.h, 10);
  drawIcon(c,'back',L.back.x+20,L.back.y+20,20,GOLD);
  plate(c, L.title.x, L.title.y, L.title.w, L.title.h, 10, 'rgba(20,16,12,0.5)', null);
  c.fillStyle=GOLD; c.textAlign='left';
  // 关卡名可能很长（来福士 · 水晶连廊观景厅），超宽就缩字号，绝不压到右侧金币条
  var nm0=S.lv.name, tfs=17;
  c.font='700 '+tfs+'px '+FONT;
  while (tfs>12 && c.measureText(nm0).width > L.title.w-22){ tfs--; c.font='700 '+tfs+'px '+FONT; }
  c.fillText(nm0, L.title.x+12, L.title.y+26);

  plate(c, L.coin.x, L.coin.y, L.coin.w, L.coin.h, 9);
  drawIcon(c,'chili',L.coin.x+16,L.coin.y+17,18,RED);
  c.fillStyle=CREAM; c.font='700 15px '+FONT; c.fillText(String(save.coins), L.coin.x+34, L.coin.y+23);

  plate(c, L.stam.x, L.stam.y, L.stam.w, L.stam.h, 9);
  c.fillStyle='#7FD08A'; c.font='700 12px '+FONT; c.fillText('体力', L.stam.x+6, L.stam.y+22);
  for (var i=0;i<DATA.STAMINA.MAX;i++){
    c.fillStyle=i<save.stamina?'#FFD36A':'rgba(255,255,255,0.18)';
    c.fillRect(L.stam.x+34+i*9, L.stam.y+12, 7, 12);
  }

  plate(c, L.gear.x, L.gear.y, L.gear.w, L.gear.h, 10);
  drawIcon(c,'gear',L.gear.x+20,L.gear.y+20,20,GOLD);

  // 限时
  if (S.timeLeft>0){
    plate(c, L.timePill.x, L.timePill.y, L.timePill.w, L.timePill.h, 9);
    var urgent=S.timeLeft<15;
    c.fillStyle=urgent?'#FF6A5A':CREAM; c.font='700 15px '+FONT; c.textAlign='center';
    c.fillText(Math.ceil(S.timeLeft)+'″', L.timePill.x+L.timePill.w/2, L.timePill.y+23);
    c.textAlign='left';
  }

  // 线索/密码面板
  drawClueBar(c, U, S);

  // 道具条
  drawItemBar(c, U, save);

  // 房间草图（买了地图才显示）
  drawMinimap(c, U);

  // 底部导航
  drawNav(c, U);

  // 移动轮盘（左下）
  drawJoystick(c, U);

  /* 开局操作提示：压在主视野下缘（y≈400），不再骑在房间正中间，
     也就不会跟北墙「传送门 · 打开保险柜后开启」那行字撞在一起。 */
  if (S.time<4){
    var al=Math.min(1,(4-S.time)/1.2)*0.82;
    c.globalAlpha=al;
    plate(c, L.lookHint.x, L.lookHint.y, L.lookHint.w, L.lookHint.h, 16,
          'rgba(20,16,12,0.62)', 'rgba(240,217,138,0.34)');
    c.fillStyle=GOLD; c.font='600 12.5px '+FONT; c.textAlign='center';
    c.fillText('轮盘走动 · 拖画面环顾 · 点发光物件调查', W/2, L.lookHint.y+21);
    c.textAlign='left'; c.globalAlpha=1;
  }

  // 准星 + 靠近物件时的名称提示
  var nearProp=null;
  if (S.near && S.props){
    for (i=0;i<S.props.length;i++){ if (S.props[i].id===S.near){ nearProp=S.props[i]; break; } }
  }
  var nearPulse = 0.5+0.5*Math.sin(T*3.2);
  c.strokeStyle = nearProp ? 'rgba(255,224,150,'+(0.5+0.4*nearPulse)+')' : 'rgba(255,240,200,0.30)';
  c.lineWidth = nearProp?2:1.5;
  c.beginPath(); c.arc(W/2, H/2-6, nearProp?7:5, 0, Math.PI*2); c.stroke();
  if (nearProp && !U.modal){
    c.font='600 13px '+FONT; c.textAlign='center';
    var nm = nearProp.name || '这里的一件陈设';
    var tw2 = Math.max(132, c.measureText(nm).width + 40);
    var ty2 = H/2+32;
    // 名称与"点击调查"收进同一块牌子里，原来第二行掉在牌子外面，像没写完
    DR.rr(c, W/2-tw2/2, ty2, tw2, 42, 10);
    c.fillStyle='rgba(18,14,10,0.82)'; c.fill();
    c.strokeStyle='rgba(240,217,138,0.48)'; c.lineWidth=1; c.stroke();
    c.fillStyle=GOLD; c.font='700 13px '+FONT;
    c.fillText(nm, W/2, ty2+18);
    c.fillStyle='rgba(244,239,228,0.52)'; c.font='500 10.5px '+FONT;
    c.fillText('点击调查', W/2, ty2+34);
    c.textAlign='left';
  }
}

/* 房间草图：已购「地图」后常驻右上角，标出线索点 / 钥匙 / 保险柜与朝向 */
function clueGot(S, p){
  if (!p.clue || !S.clues) return false;
  for (var i=0;i<S.clues.length;i++) if (S.clues[i].id===p.clue && S.clues[i].got) return true;
  return false;
}
function drawMinimap(c, U){
  var S=U.S; if (!S || !S.mapOn) return;
  var w=168, h=206, x=W-w-14, y=58;
  plate(c, x, y, w, h, 12, 'rgba(12,11,9,0.74)');
  c.fillStyle=GOLD; c.font='700 12px '+FONT; c.textAlign='left';
  c.fillText('房间草图', x+12, y+19);
  c.fillStyle='rgba(244,239,228,0.45)'; c.font='500 10px '+FONT; c.textAlign='right';
  c.fillText('上=北', x+w-12, y+19); c.textAlign='left';
  var ix=x+14, iy=y+28, iw=w-28, ih=h-62;
  var RX=DATA.ROOM.X, RZ=DATA.ROOM.Z;
  var mx=function(v){ return ix+(v+RX)/(2*RX)*iw; };
  var my=function(v){ return iy+(v+RZ)/(2*RZ)*ih; };
  DR.rr(c, ix, iy, iw, ih, 4);
  c.fillStyle='rgba(255,255,255,0.03)'; c.fill();
  c.strokeStyle='rgba(240,217,138,0.35)'; c.lineWidth=1; c.stroke();
  // 传送门
  c.fillStyle = S.portalOpen ? 'rgba(154,216,255,0.95)' : 'rgba(154,216,255,0.26)';
  c.fillRect(mx(-1.6), iy+1, mx(1.6)-mx(-1.6), 4);
  // 家具点
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    if (p.kind==='rugRect'||p.kind==='rugRound') continue;
    var ax=mx(p.pos[0]), ay=my(p.pos[2]);
    var col='rgba(244,239,228,0.28)', rr2=2;
    if (p.kind==='safe'){ col='#FFD36A'; rr2=4.4; }
    else if (p.key) { col='#7FE0D8'; rr2=3.2; }
    else if (p.clue || p.clue2){ col = clueGot(S,p) ? 'rgba(127,208,138,0.9)' : '#FF9A5A'; rr2=3.2; }
    c.fillStyle=col;
    c.beginPath(); c.arc(ax, ay, rr2, 0, Math.PI*2); c.fill();
    if (p.kind==='safe'){
      c.strokeStyle='rgba(255,211,106,0.7)'; c.lineWidth=1;
      c.beginPath(); c.arc(ax, ay, rr2+2.6, 0, Math.PI*2); c.stroke();
    }
  }
  // 玩家朝向箭头
  c.save();
  c.translate(mx(S.px), my(S.pz)); c.rotate(S.yaw);
  c.fillStyle='#FFFFFF';
  c.beginPath(); c.moveTo(0,-6); c.lineTo(4.2,4.5); c.lineTo(0,2); c.lineTo(-4.2,4.5); c.closePath(); c.fill();
  c.restore();
  // 图例
  c.font='500 9px '+FONT;
  c.fillStyle='#FF9A5A'; c.fillText('●线索', ix, iy+ih+14);
  c.fillStyle='#7FE0D8'; c.fillText('●钥匙', ix+44, iy+ih+14);
  c.fillStyle='#FFD36A'; c.fillText('●保险柜', ix+88, iy+ih+14);
}

/* 移动轮盘：金属底盘 + 四向箭头 + 摇帽（摇帽位置跟随 U.joy） */
function drawJoystick(c, U){
  var j=L.joy;
  var joy=U.joy||{dx:0,dy:0};
  // 底盘：内暗外亮的金属凹槽
  var bg=c.createRadialGradient(j.cx-j.r*0.25, j.cy-j.r*0.35, j.r*0.1, j.cx, j.cy, j.r);
  bg.addColorStop(0,'rgba(74,64,46,0.55)');
  bg.addColorStop(0.7,'rgba(28,23,17,0.62)');
  bg.addColorStop(1,'rgba(10,8,6,0.72)');
  c.fillStyle=bg; c.beginPath(); c.arc(j.cx,j.cy,j.r,0,Math.PI*2); c.fill();
  var rg=c.createLinearGradient(j.cx-j.r, j.cy-j.r, j.cx+j.r, j.cy+j.r);
  rg.addColorStop(0,'rgba(255,236,190,0.55)');
  rg.addColorStop(0.5,'rgba(240,217,138,0.16)');
  rg.addColorStop(1,'rgba(120,96,54,0.5)');
  c.strokeStyle=rg; c.lineWidth=2.4;
  c.beginPath(); c.arc(j.cx,j.cy,j.r,0,Math.PI*2); c.stroke();
  c.strokeStyle='rgba(255,240,205,0.14)'; c.lineWidth=1;
  c.beginPath(); c.arc(j.cx,j.cy,j.r*0.78,0,Math.PI*2); c.stroke();
  // 四向箭头
  c.fillStyle='rgba(240,217,138,0.45)';
  arrow4(c, j.cx, j.cy-j.r+10, 0); arrow4(c, j.cx, j.cy+j.r-10, Math.PI);
  arrow4(c, j.cx-j.r+10, j.cy, -Math.PI/2); arrow4(c, j.cx+j.r-10, j.cy, Math.PI/2);
  // 摇帽：球面渐变 + 高光
  var kx=j.cx+joy.dx*j.r*0.55, ky=j.cy-joy.dy*j.r*0.55, kr=j.r*0.4;
  c.fillStyle='rgba(0,0,0,0.28)';
  c.beginPath(); c.arc(kx+2, ky+3, kr, 0, Math.PI*2); c.fill();
  var kg=c.createRadialGradient(kx-kr*0.35, ky-kr*0.4, kr*0.15, kx, ky, kr);
  kg.addColorStop(0,'#FFF2C8'); kg.addColorStop(0.55,'#E7C079'); kg.addColorStop(1,'#8A6C32');
  c.fillStyle=kg;
  c.beginPath(); c.arc(kx,ky,kr,0,Math.PI*2); c.fill();
  c.strokeStyle='rgba(90,70,32,0.55)'; c.lineWidth=1;
  c.beginPath(); c.arc(kx,ky,kr,0,Math.PI*2); c.stroke();
  c.fillStyle='rgba(255,255,255,0.45)';
  c.beginPath(); c.arc(kx-kr*0.28, ky-kr*0.32, kr*0.26, 0, Math.PI*2); c.fill();
}
function arrow4(c,x,y,a){
  c.save(); c.translate(x,y); c.rotate(a);
  c.beginPath(); c.moveTo(0,-6); c.lineTo(5,3); c.lineTo(-5,3); c.closePath(); c.fill();
  c.restore();
}

function drawClueBar(c, U, S){
  /* 线索条压成单行（42px）：标签 + 4 个机械计数槽 + 已知位数 + 开柜，
     全部塞进一条里，主视野就从 y=96 一路开到 y=446。 */
  var b=L.clueBar;
  plate(c, b.x, b.y, b.w, b.h, 12, 'rgba(20,16,12,0.68)');

  drawIcon(c,'lock', b.x+17, b.y+21, 15, GOLD);
  c.fillStyle=CREAM; c.font='700 11.5px '+FONT; c.textAlign='left';
  c.fillText('保险柜', b.x+29, b.y+25);

  var slotW=38, gap=8, sx=b.x+78, sy=b.y+8, sh=26;
  U._clueSlots=[];
  for (var i=0;i<4;i++){
    var r={x:sx+i*(slotW+gap), y:sy, w:slotW, h:sh};
    U._clueSlots.push(r);
    // 凹槽：上暗下亮，读起来像一个嵌进木头里的计数窗
    var g=c.createLinearGradient(0,r.y,0,r.y+r.h);
    g.addColorStop(0,'rgba(0,0,0,0.58)');
    g.addColorStop(0.55,'rgba(0,0,0,0.34)');
    g.addColorStop(1,'rgba(255,240,200,0.07)');
    DR.rr(c,r.x,r.y,r.w,r.h,6); c.fillStyle=g; c.fill();
    // 左右各三道刻度：机械滚轮的分格感
    c.strokeStyle='rgba(255,236,190,0.16)'; c.lineWidth=1;
    for (var tk=1;tk<4;tk++){
      var ty=r.y+tk*r.h/4;
      c.beginPath(); c.moveTo(r.x+2,ty); c.lineTo(r.x+6,ty); c.stroke();
      c.beginPath(); c.moveTo(r.x+r.w-6,ty); c.lineTo(r.x+r.w-2,ty); c.stroke();
    }
    if (S.digits[i]!==null){
      c.fillStyle='rgba(255,214,120,0.14)';
      DR.rr(c,r.x+2,r.y+2,r.w-4,r.h-4,5); c.fill();
    }
    c.strokeStyle = S.digits[i]!==null ? 'rgba(240,217,138,0.62)' : 'rgba(255,255,255,0.14)';
    c.lineWidth=1.2; DR.rr(c,r.x,r.y,r.w,r.h,6); c.stroke();
    c.fillStyle = S.digits[i]!==null ? GOLD : 'rgba(244,239,228,0.26)';
    c.font='700 17px '+FONT; c.textAlign='center';
    c.fillText(S.digits[i]!==null?String(S.digits[i]):'·', r.x+r.w/2, r.y+19);
  }
  c.textAlign='left';

  // 已知几位：放在槽位右侧，和槽位同一基线
  var kx=sx+4*(slotW+gap)+6;
  c.fillStyle='rgba(244,239,228,0.55)'; c.font='500 10.5px '+FONT;
  c.fillText('已知 '+S.known+'/4', kx, b.y+25);

  // 开柜按钮：金边小钮，右侧留 8px 呼吸位
  var btn={ x:b.x+b.w-78, y:b.y+7, w:70, h:28 };
  U._toSafeBtn=btn;
  var bg=c.createLinearGradient(0,btn.y,0,btn.y+btn.h);
  bg.addColorStop(0,'rgba(255,222,150,0.32)');
  bg.addColorStop(1,'rgba(150,112,44,0.22)');
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,9); c.fillStyle=bg; c.fill();
  c.strokeStyle=GOLD; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='700 12px '+FONT; c.textAlign='center';
  c.fillText('开保险柜', btn.x+btn.w/2, btn.y+19);
  c.textAlign='left';
}

function drawItemBar(c, U, save){
  var b=L.itemBar;
  /* 底部第一块安全区：工具条（452–494）。
     每格 = 图标 + 名称一行 + 右上角独立数量徽章，
     数量再大（×99）也只是撑宽徽章，永远压不到名称上。 */
  plate(c, b.x, b.y, b.w, b.h, 11, 'rgba(18,14,10,0.72)');
  stud(c, b.x+8, b.y+b.h/2, 2.4);
  stud(c, b.x+b.w-8, b.y+b.h/2, 2.4);

  U._itemRects=[];
  var cellW=101, gap=4, x0=b.x+6;
  for (var i=0;i<DATA.ITEMS.length;i++){
    var it=DATA.ITEMS[i];
    var cell={ x:x0+i*(cellW+gap), y:b.y+7, w:cellW, h:30 };
    U._itemRects.push({ id:it.id, r:cell });
    var n=save.items[it.id]||0;
    var has=n>0;

    DR.rr(c,cell.x,cell.y,cell.w,cell.h,8);
    c.fillStyle= has?'rgba(240,217,138,0.13)':'rgba(255,255,255,0.04)'; c.fill();
    c.strokeStyle= has?'rgba(240,217,138,0.40)':'rgba(255,255,255,0.10)';
    c.lineWidth=1; c.stroke();

    drawIcon(c, it.icon, cell.x+17, cell.y+cell.h/2, 15,
             has?GOLD:'rgba(244,239,228,0.32)');

    /* 上下双栏：上面名字，下面数量。名字再长、数量再大也各占一行，
       不会像原来那样挤成"放大镜×99"糊在一起。 */
    c.textAlign='left';
    c.fillStyle= has?CREAM:'rgba(244,239,228,0.34)';
    c.font='600 10.5px '+FONT;
    c.fillText(it.name, cell.x+30, cell.y+13);

    c.fillStyle= has?'#FFB49A':'rgba(244,239,228,0.28)';
    c.font='700 10.5px '+FONT;
    c.fillText('×'+n, cell.x+30, cell.y+25);
  }
  c.textAlign='left';
}

function drawNav(c, U){
  U._navRects=[];
  for (var i=0;i<L.navItems.length;i++){
    var ni=L.navItems[i], rect=navRect(i);
    U._navRects.push({ id:ni.id, r:rect });
    var on=(U.page===ni.id);
    DR.rr(c, rect.x, rect.y, rect.w, rect.h, 9);
    c.fillStyle=on?'rgba(240,217,138,0.22)':'rgba(20,16,12,0.52)'; c.fill();
    c.strokeStyle=on?GOLD:'rgba(240,217,138,0.28)'; c.lineWidth=on?1.6:1; c.stroke();
    if (on){
      // 选中态：底部一道金线，页签切换时一眼看出停在哪
      c.strokeStyle=GOLD; c.lineWidth=2;
      c.beginPath();
      c.moveTo(rect.x+18, rect.y+rect.h-1);
      c.lineTo(rect.x+rect.w-18, rect.y+rect.h-1);
      c.stroke();
    }
    drawIcon(c, ni.icon, rect.x+22, rect.y+rect.h/2, 16,
             on?GOLD:'rgba(244,239,228,0.70)');
    c.fillStyle=on?GOLD:CREAM; c.font='600 13px '+FONT; c.textAlign='left';
    c.fillText(ni.label, rect.x+40, rect.y+rect.h/2+5);
  }
  c.textAlign='left';
}

/* ============================================================
 * 弹窗
 * ============================================================ */
function dim(c,a){ c.fillStyle='rgba(8,6,4,'+(a||0.6)+')'; c.fillRect(0,0,W,H); }

function drawModals(c, U){
  if (U.modal==='clue') drawClueModal(c,U);
  else if (U.modal==='deco') drawDecoModal(c,U);
  else if (U.modal==='safe') drawSafePad(c,U);
  else if (U.modal==='solved') drawSolved(c,U);
  else if (U.modal==='failed') drawFailed(c,U);
  else if (U.modal==='coming') drawComing(c,U);
}

function drawClueModal(c,U){
  dim(c,0.5);
  var d=U.clueView||{}, x=250,y=162,w=460,h=204;
  c.fillStyle='rgba(0,0,0,0.48)';
  DR.rr(c,x+3,y+7,w,h,18); c.fill();
  lacquer(c,x,y,w,h,18);
  studs(c,x,y,w,h,12,3);

  drawIcon(c,'hint', x+34, y+33, 18, GOLD);
  c.fillStyle=GOLD; c.font='700 18px '+FONT; c.textAlign='left';
  c.fillText('线索 · '+(d.name||''), x+52, y+39);
  c.strokeStyle='rgba(240,217,138,0.26)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(x+30,y+54); c.lineTo(x+w-30,y+54); c.stroke();

  // 正文左对齐：原来一直沿用标题的居中，长句会溢出卡片左边
  c.fillStyle=CREAM; c.font='500 15px '+FONT; c.textAlign='left';
  wrapText(c, d.text||'', x+40, y+86, w-80, 26);

  var btn={x:x+w/2-62,y:y+h-46,w:124,h:34}; U._closeBtn=btn;
  var bg=c.createLinearGradient(0,btn.y,0,btn.y+btn.h);
  bg.addColorStop(0,'#F5DE96'); bg.addColorStop(1,'#DDB85C');
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,10); c.fillStyle=bg; c.fill();
  c.strokeStyle='rgba(120,86,26,0.55)'; c.lineWidth=1.2; c.stroke();
  c.fillStyle=INK; c.font='700 14px '+FONT; c.textAlign='center';
  c.fillText('记下了', btn.x+btn.w/2, btn.y+22); c.textAlign='left';
}

function drawDecoModal(c,U){
  dim(c,0.5);
  var d=U.deco||{}, x=250,y=176,w=460,h=176;
  c.fillStyle='rgba(0,0,0,0.48)';
  DR.rr(c,x+3,y+7,w,h,18); c.fill();
  lacquer(c,x,y,w,h,18);
  studs(c,x,y,w,h,12,3);

  drawIcon(c,'lens', x+34, y+33, 18, GOLD);
  c.fillStyle=GOLD; c.font='700 18px '+FONT; c.textAlign='left';
  c.fillText('调查 · '+(d.name||''), x+52, y+39);
  c.strokeStyle='rgba(240,217,138,0.26)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(x+30,y+54); c.lineTo(x+w-30,y+54); c.stroke();

  c.fillStyle=CREAM; c.font='500 14px '+FONT; c.textAlign='left';
  wrapText(c, d.info||'', x+40, y+84, w-80, 24);

  var btn={x:x+w/2-62,y:y+h-44,w:124,h:32}; U._closeBtn=btn;
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,9);
  c.fillStyle='rgba(240,217,138,0.18)'; c.fill();
  c.strokeStyle=GOLD; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='700 14px '+FONT; c.textAlign='center';
  c.fillText('收好', btn.x+btn.w/2, btn.y+21); c.textAlign='left';
}

/* 密码键盘：老保险柜的铜面 + 机械计数窗 + 会下沉的按键 */
function drawSafePad(c,U){
  dim(c,0.62);
  var S=U.S;
  var x=300, w=360, h=356, y=84;
  c.fillStyle='rgba(0,0,0,0.52)';
  DR.rr(c,x+3,y+8,w,h,20); c.fill();
  lacquer(c,x,y,w,h,20);
  studs(c,x,y,w,h,13,3.4);

  c.fillStyle=GOLD; c.font='700 20px '+FONT; c.textAlign='center';
  c.fillText('保险柜 · 输入 4 位密码', x+w/2, y+34);
  c.strokeStyle='rgba(240,217,138,0.30)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(x+40,y+46); c.lineTo(x+w-40,y+46); c.stroke();
  c.fillStyle='rgba(240,217,138,0.55)';
  c.beginPath(); c.moveTo(x+w/2,y+42); c.lineTo(x+w/2+4,y+46);
  c.lineTo(x+w/2,y+50); c.lineTo(x+w/2-4,y+46); c.closePath(); c.fill();

  // 输入显示：4 个带上下刻度的计数窗，当前位亮一圈
  var disp=S.input||'';
  var dx=x+34, dy=y+58, dw=(w-68)/4;
  U._padDisp=[];
  for (var i=0;i<4;i++){
    var r={x:dx+i*dw+5,y:dy,w:dw-10,h:50};
    U._padDisp.push(r);
    var g=c.createLinearGradient(0,r.y,0,r.y+r.h);
    g.addColorStop(0,'rgba(0,0,0,0.62)');
    g.addColorStop(0.6,'rgba(0,0,0,0.40)');
    g.addColorStop(1,'rgba(255,240,200,0.08)');
    DR.rr(c,r.x,r.y,r.w,r.h,8); c.fillStyle=g; c.fill();
    // 上下各一道短刻度：像机械计数窗的上下窗口沿，不往中间乱画
    c.strokeStyle='rgba(255,236,190,0.20)'; c.lineWidth=1;
    c.beginPath();
    c.moveTo(r.x+r.w*0.30, r.y+4); c.lineTo(r.x+r.w*0.70, r.y+4);
    c.moveTo(r.x+r.w*0.30, r.y+r.h-4); c.lineTo(r.x+r.w*0.70, r.y+r.h-4);
    c.stroke();
    var isCur = (i===Math.min(3,disp.length));
    c.strokeStyle=isCur?'#FFD36A':'rgba(240,217,138,0.38)';
    c.lineWidth=isCur?2:1.4;
    DR.rr(c,r.x,r.y,r.w,r.h,8); c.stroke();
    if (disp[i]){
      c.fillStyle=GOLD; c.font='700 30px '+FONT; c.textAlign='center';
      c.fillText(disp[i], r.x+r.w/2, r.y+36);
    } else if (isCur){
      // 空位只留一根闪动的金色游标，比摆一排占位符安静得多
      if (((U.T||0)*2.4)%1 < 0.55){
        c.fillStyle='rgba(255,211,106,0.85)';
        c.fillRect(r.x+r.w/2-9, r.y+34, 18, 3);
      }
    }
  }
  c.textAlign='left';

  // 已知提示（集齐才显示，避免直接抄）
  if (S.known>=4){
    c.fillStyle='rgba(127,208,138,0.92)'; c.font='600 12px '+FONT; c.textAlign='center';
    c.fillText('4 位线索都齐了，照着槽里的数字填', x+w/2, dy+66);
    c.textAlign='left';
  } else {
    c.fillStyle='rgba(244,239,228,0.38)'; c.font='500 11px '+FONT; c.textAlign='center';
    c.fillText('线索还差 '+(4-S.known)+' 位 · 输错不会锁柜', x+w/2, dy+66);
    c.textAlign='left';
  }

  // 数字键 0-9 + 清除 + 确定
  U._padKeys=[];
  var pr = U._padPress;
  var kx=x+26, ky=y+150, kw=68, kh=44, kg=12;
  var layout=[['1',0,0],['2',1,0],['3',2,0],['4',0,1],['5',1,1],['6',2,1],['7',0,2],['8',1,2],['9',2,2],['C',3,0],['0',3,1],['OK',3,2]];
  for (i=0;i<layout.length;i++){
    var lab=layout[i][0], col=layout[i][1], row=layout[i][2];
    var kr={ x:kx+col*(kw+kg), y:ky+row*(kh+kg), w:kw, h:kh, key:lab };
    U._padKeys.push(kr);
    var down = !!(pr && pr.t>0 && pr.key===lab);
    var kd = down?2:0;
    var isOK=lab==='OK', isC=lab==='C';

    // 键底投影（按下时阴影收紧，像真的被压进去）
    c.fillStyle='rgba(0,0,0,'+(down?0.28:0.42)+')';
    DR.rr(c,kr.x+1,kr.y+kd+3,kr.w,kr.h,11); c.fill();

    var kgr=c.createLinearGradient(0,kr.y+kd,0,kr.y+kd+kr.h);
    if (isOK){ kgr.addColorStop(0,'rgba(140,220,160,0.46)'); kgr.addColorStop(1,'rgba(46,104,66,0.38)'); }
    else if (isC){ kgr.addColorStop(0,'rgba(226,90,62,0.44)'); kgr.addColorStop(1,'rgba(104,30,20,0.36)'); }
    else if (down){ kgr.addColorStop(0,'rgba(150,120,64,0.42)'); kgr.addColorStop(1,'rgba(70,52,24,0.44)'); }
    else { kgr.addColorStop(0,'rgba(255,236,190,0.26)'); kgr.addColorStop(0.5,'rgba(240,217,138,0.11)'); kgr.addColorStop(1,'rgba(60,46,24,0.34)'); }
    DR.rr(c,kr.x,kr.y+kd,kr.w,kr.h,11); c.fillStyle=kgr; c.fill();

    c.strokeStyle = isOK?'#7FD08A':(isC?RED:GOLD);
    c.lineWidth = down?1:1.4;
    DR.rr(c,kr.x,kr.y+kd,kr.w,kr.h,11); c.stroke();
    if (!down){
      c.strokeStyle='rgba(255,244,210,0.20)'; c.lineWidth=1;
      DR.rr(c,kr.x+2,kr.y+2,kr.w-4,kr.h-4,9); c.stroke();
    }

    c.fillStyle = isOK?'#CFF5D8':(isC?'#FFD0C4':GOLD);
    c.font='700 '+(isOK||isC?'15px':'23px')+' '+FONT; c.textAlign='center';
    c.fillText(isOK?'确定':(isC?'清除':lab), kr.x+kr.w/2, kr.y+kd+kh/2+8);
  }
  c.textAlign='left';

  // 关闭
  var cb={x:x+w-38,y:y+10,w:28,h:28}; U._closeBtn=cb;
  c.fillStyle=GOLD; c.font='700 20px '+FONT; c.textAlign='center';
  c.fillText('×', cb.x+14, cb.y+21);
  c.textAlign='left';
}

function drawSolved(c,U){
  dim(c,0.66);
  var S=U.S, x=250,y=90,w=460,h=358;
  c.fillStyle='rgba(0,0,0,0.52)';
  DR.rr(c,x+3,y+8,w,h,20); c.fill();
  lacquer(c,x,y,w,h,20);
  // 通关用一圈暖金外光，比整块绿边更像"发了财"
  var gl=0.30+0.16*Math.sin((U.T||0)*2.2);
  c.strokeStyle='rgba(127,208,138,'+gl.toFixed(2)+')'; c.lineWidth=3;
  DR.rr(c,x-2,y-2,w+4,h+4,22); c.stroke();
  studs(c,x,y,w,h,13,3.4);

  var T=(U.T||0);
  drawTreasureEmblem(c, x+w/2, y+104, 44, T);
  c.fillStyle='#9BE8A8'; c.font='700 25px '+FONT; c.textAlign='center';
  c.fillText('保险柜开了！', x+w/2, y+184);

  // 战利品：两枚票据式小牌，金币 / 经验各一块
  var r=S.lv.reward||{};
  var cw2=112, cg=14, cx0=x+w/2-(cw2*2+cg)/2, cy0=y+198;
  var loot=[['金币', '+'+((r.coins||0)), '#FFD36A'], ['经验', '+'+((r.exp||0)), '#9BE8A8']];
  for (var i=0;i<2;i++){
    var lx=cx0+i*(cw2+cg);
    DR.rr(c,lx,cy0,cw2,32,9);
    c.fillStyle='rgba(255,240,200,0.07)'; c.fill();
    c.strokeStyle='rgba(240,217,138,0.34)'; c.lineWidth=1; c.stroke();
    // 左侧一道竖色条，像票根
    c.fillStyle=loot[i][2];
    DR.rr(c,lx+6,cy0+7,3,18,1.5); c.fill();
    c.fillStyle='rgba(244,239,228,0.58)'; c.font='600 10px '+FONT; c.textAlign='left';
    c.fillText(loot[i][0], lx+16, cy0+13);
    c.fillStyle=loot[i][2]; c.font='700 16px '+FONT;
    c.fillText(loot[i][1], lx+16, cy0+27);
  }

  c.fillStyle='rgba(244,239,228,0.80)'; c.font='600 13px '+FONT; c.textAlign='center';
  c.fillText(S.lv.name.split(' · ')[0]+' 已通关 · 传送门已开启', x+w/2, y+256);
  c.fillStyle='rgba(244,239,228,0.50)'; c.font='500 12px '+FONT;
  c.fillText('走到房间尽头那扇白色传送门，穿过去进下一关', x+w/2, y+278);

  var btn={x:x+w/2-76,y:y+h-50,w:152,h:36}; U._solvedBtn=btn;
  var bg=c.createLinearGradient(0,btn.y,0,btn.y+btn.h);
  bg.addColorStop(0,'#FFEFC4'); bg.addColorStop(1,'#E0AF52');
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,10); c.fillStyle=bg; c.fill();
  c.strokeStyle='rgba(120,86,26,0.5)'; c.lineWidth=1.2; c.stroke();
  c.fillStyle=INK; c.font='700 16px '+FONT; c.textAlign='center';
  c.fillText('去传送门', btn.x+btn.w/2, btn.y+23);
  c.textAlign='left';
}

/* 宝藏徽记：旋转光芒 + 回纹金环 + 山城剪影，通关弹窗的"战利品" */
function drawTreasureEmblem(c, cx, cy, R, T){
  c.save();
  c.translate(cx, cy);
  // 旋转光芒
  c.globalCompositeOperation='lighter';
  for (var i=0;i<12;i++){
    var a=i/12*Math.PI*2 + T*0.2;
    var len=R*(1.35+0.2*Math.sin(T*1.8+i));
    var g=c.createLinearGradient(0,0,Math.cos(a)*len,Math.sin(a)*len);
    g.addColorStop(0,'rgba(255,216,120,0.30)');
    g.addColorStop(1,'rgba(255,216,120,0)');
    c.strokeStyle=g; c.lineWidth=2.4;
    c.beginPath(); c.moveTo(Math.cos(a)*R*0.9, Math.sin(a)*R*0.9);
    c.lineTo(Math.cos(a)*len, Math.sin(a)*len); c.stroke();
  }
  c.globalCompositeOperation='source-over';
  // 外金环 + 回纹齿
  var rg=c.createLinearGradient(-R,-R,R,R);
  rg.addColorStop(0,'#FFE8A8'); rg.addColorStop(0.4,'#D8A83C');
  rg.addColorStop(0.7,'#F2D078'); rg.addColorStop(1,'#8A6420');
  c.fillStyle=rg;
  c.beginPath(); c.arc(0,0,R,0,Math.PI*2); c.fill();
  c.fillStyle='#3A2A12';
  c.beginPath(); c.arc(0,0,R*0.86,0,Math.PI*2); c.fill();
  c.strokeStyle='rgba(255,226,150,0.9)'; c.lineWidth=1.6;
  for (i=0;i<24;i++){
    var aa=i/24*Math.PI*2;
    c.beginPath();
    c.moveTo(Math.cos(aa)*R*0.9, Math.sin(aa)*R*0.9);
    c.lineTo(Math.cos(aa)*R*0.985, Math.sin(aa)*R*0.985); c.stroke();
  }
  // 内盘：夜金 + 山城天际线
  var ig=c.createRadialGradient(-R*0.25,-R*0.3,R*0.1,0,0,R*0.86);
  ig.addColorStop(0,'#6A4E1E'); ig.addColorStop(1,'#2A1E0C');
  c.fillStyle=ig; c.beginPath(); c.arc(0,0,R*0.84,0,Math.PI*2); c.fill();
  c.fillStyle='rgba(255,214,120,0.85)';
  var hy=R*0.34;
  c.beginPath(); c.moveTo(-R*0.6, hy);
  for (i=0;i<9;i++){
    var bx=-R*0.6+i*R*0.15;
    var by=hy - (i%3===0? R*0.30 : (i%3===1? R*0.16 : R*0.10));
    c.lineTo(bx, by); c.lineTo(bx+R*0.07, by);
    c.lineTo(bx+R*0.07, hy);
  }
  c.lineTo(R*0.6, hy); c.closePath(); c.fill();
  // 江面
  c.fillStyle='rgba(120,180,220,0.35)'; c.fillRect(-R*0.6, hy+R*0.06, R*1.2, R*0.10);
  // 中心宝石
  c.fillStyle='rgba(255,240,180,0.95)';
  c.beginPath(); c.arc(0, -R*0.10, R*0.12, 0, Math.PI*2); c.fill();
  c.fillStyle='rgba(255,255,255,0.85)';
  c.beginPath(); c.arc(-R*0.04, -R*0.14, R*0.045, 0, Math.PI*2); c.fill();
  c.restore();
}

function drawFailed(c,U){
  dim(c,0.62);
  var x=280,y=170,w=400,h=196;
  c.fillStyle='rgba(0,0,0,0.5)';
  DR.rr(c,x+3,y+8,w,h,18); c.fill();
  lacquer(c,x,y,w,h,18);
  c.strokeStyle='rgba(216,64,42,0.62)'; c.lineWidth=2;
  DR.rr(c,x+0.5,y+0.5,w-1,h-1,18); c.stroke();
  studs(c,x,y,w,h,12,3);

  // 失败徽记：暗红铜章 + 一道斜杠
  var bcx=x+w/2, bcy=y+54;
  var bg=c.createRadialGradient(bcx-6,bcy-8,3,bcx,bcy,28);
  bg.addColorStop(0,'rgba(150,46,30,0.95)'); bg.addColorStop(1,'rgba(74,20,14,0.95)');
  c.fillStyle=bg; c.beginPath(); c.arc(bcx,bcy,26,0,Math.PI*2); c.fill();
  c.strokeStyle='rgba(255,206,186,0.55)'; c.lineWidth=1.4;
  c.beginPath(); c.arc(bcx,bcy,26,0,Math.PI*2); c.stroke();
  drawIcon(c,'lock', bcx, bcy, 24, 'rgba(255,214,196,0.92)');
  c.strokeStyle='rgba(255,120,90,0.85)'; c.lineWidth=3; c.lineCap='round';
  c.beginPath(); c.moveTo(bcx-16,bcy+16); c.lineTo(bcx+16,bcy-16); c.stroke();
  c.lineCap='butt';

  c.fillStyle='#FF8A6A'; c.font='700 22px '+FONT; c.textAlign='center';
  c.fillText('这局没成', x+w/2, y+104);

  c.fillStyle=CREAM; c.font='500 14px '+FONT;
  wrapText(c, (U.S&&U.S.msg&&U.S.msg.text)||'再试一次，线索都在这间屋里。', x+36, y+132, w-72, 21);
  c.fillStyle='rgba(244,239,228,0.44)'; c.font='500 11px '+FONT;
  c.fillText('线索不会丢，回去再翻一遍就能凑齐', x+w/2, y+158);

  var btn={x:x+w/2-74,y:y+h-46,w:148,h:34}; U._failedBtn=btn;
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,10);
  c.fillStyle='rgba(240,217,138,0.18)'; c.fill();
  c.strokeStyle=GOLD; c.lineWidth=1.3; c.stroke();
  c.fillStyle=GOLD; c.font='700 15px '+FONT; c.textAlign='center';
  c.fillText('返回选关', btn.x+btn.w/2, btn.y+23); c.textAlign='left';
}

function drawComing(c,U){
  dim(c,0.62);
  var x=300,y=176,w=360,h=176;
  c.fillStyle='rgba(0,0,0,0.5)';
  DR.rr(c,x+3,y+8,w,h,18); c.fill();
  lacquer(c,x,y,w,h,18);
  studs(c,x,y,w,h,12,3);

  // 木牌：和照片墙上第 11 关那块同款，点到哪都认得出是"装修中"
  var bw=180, bh=50, bx=x+(w-bw)/2, by=y+26;
  var wg=c.createLinearGradient(0,by,0,by+bh);
  wg.addColorStop(0,'#6A4526'); wg.addColorStop(1,'#3A2412');
  DR.rr(c,bx,by,bw,bh,8); c.fillStyle=wg; c.fill();
  c.strokeStyle='rgba(240,217,138,0.60)'; c.lineWidth=1.3;
  DR.rr(c,bx,by,bw,bh,8); c.stroke();
  stud(c,bx+9,by+9,2.6); stud(c,bx+bw-9,by+9,2.6);
  c.fillStyle=GOLD; c.font='700 19px '+FONT; c.textAlign='center';
  c.fillText('敬请期待', bx+bw/2, by+31);

  c.fillStyle='rgba(244,239,228,0.62)'; c.font='500 13px '+FONT;
  c.fillText('下一间密室正在装修中', x+w/2, y+98);

  var btn={x:x+w/2-58,y:y+h-46,w:116,h:32}; U._closeBtn=btn;
  DR.rr(c,btn.x,btn.y,btn.w,btn.h,9);
  c.fillStyle='rgba(240,217,138,0.18)'; c.fill();
  c.strokeStyle=GOLD; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='700 14px '+FONT; c.textAlign='center';
  c.fillText('好', btn.x+btn.w/2, btn.y+21); c.textAlign='left';
}

/* ============================================================
 * 页面：图鉴 / 背包 / 排行
 * ============================================================ */
function drawCodex(c,U,save){
  dim(c,0.76);
  var x=70,y=44,w=820,h=452;
  c.fillStyle='rgba(0,0,0,0.50)';
  DR.rr(c,x+3,y+8,w,h,20); c.fill();
  lacquer(c,x,y,w,h,20);
  studs(c,x,y,w,h,14,3.4);

  c.fillStyle=GOLD; c.font='700 23px '+FONT; c.textAlign='center';
  c.fillText('密 室 图 鉴', x+w/2, y+38);

  var cx=TW.codex(save);
  var solvedN=0, totalN=0, ci;
  for (ci=0;ci<cx.length;ci++){
    if (cx[ci].lv.comingSoon) continue;
    totalN++;
    if (cx[ci].solved) solvedN++;
  }
  c.fillStyle='rgba(244,239,228,0.52)'; c.font='500 11.5px '+FONT;
  c.fillText('已通关 '+solvedN+' / '+totalN+' 间 · 地标、线索与通关印记都收在这一页', x+w/2, y+57);

  U._codexBack={x:x+w-96,y:y+12,w:82,h:30};
  DR.rr(c,U._codexBack.x,U._codexBack.y,U._codexBack.w,U._codexBack.h,8);
  c.fillStyle='rgba(240,217,138,0.16)'; c.fill();
  c.strokeStyle='rgba(240,217,138,0.62)'; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='600 13px '+FONT; c.textAlign='center';
  c.fillText('返回', U._codexBack.x+41, U._codexBack.y+20);

  /* 5 列 3 行：每格 = 地标缩略图 + 编号章 + 状态角标 + 线索摘要 + 进度星标 */
  var cols=5, cw=145, gapx=12, gapy=12, cellH=112;
  var gx=x+22, gy=y+68;
  for (var i=0;i<cx.length;i++){
    var it=cx[i], lv=it.lv;
    var col=i%cols, row=Math.floor(i/cols);
    var bx=gx+col*(cw+gapx), by=gy+row*(cellH+gapy);
    var lsv=save.levels[lv.id]||{};
    var gotN=0, ck;
    if (lsv.clues) for (ck in lsv.clues) if (lsv.clues[ck]) gotN++;
    var locked = it.locked && !it.solved;

    // 卡底
    c.fillStyle = it.solved ? 'rgba(32,58,40,0.52)' : 'rgba(255,255,255,0.035)';
    DR.rr(c,bx,by,cw,cellH,10); c.fill();

    // 地标缩略图
    DR.drawCover(c, U.imgs && U.imgs[lv.area], bx, by, cw, 52, 10);
    if (lv.comingSoon || locked){
      c.fillStyle='rgba(8,8,12,0.74)'; DR.rr(c,bx,by,cw,52,10); c.fill();
      drawIcon(c,'lock', bx+cw/2, by+26, 18, 'rgba(244,239,228,0.50)');
    } else if (it.solved){
      c.fillStyle='rgba(26,72,44,0.20)'; DR.rr(c,bx,by,cw,52,10); c.fill();
    }

    // 编号章（左上）
    c.fillStyle='rgba(10,8,6,0.80)';
    c.beginPath(); c.arc(bx+15, by+15, 10, 0, Math.PI*2); c.fill();
    c.strokeStyle= it.solved?'rgba(127,208,138,0.85)':'rgba(240,217,138,0.62)';
    c.lineWidth=1.2; c.beginPath(); c.arc(bx+15, by+15, 10, 0, Math.PI*2); c.stroke();
    c.fillStyle= it.solved?'#9BE8A8':GOLD; c.font='700 11px '+FONT; c.textAlign='center';
    c.fillText(String(i+1), bx+15, by+19);

    // 状态角标（右上）
    if (lv.comingSoon){
      pill(c, bx+cw-48, by+6, 42, 16, 'rgba(240,217,138,0.90)', null, '装修中', '#3A2A0C', 9);
    } else if (it.solved){
      pill(c, bx+cw-48, by+6, 42, 16, 'rgba(127,208,138,0.92)', null, '通关', '#0E2416', 9);
    } else if (locked){
      pill(c, bx+cw-48, by+6, 42, 16, 'rgba(20,16,12,0.80)', 'rgba(255,255,255,0.18)', '未解锁', 'rgba(244,239,228,0.55)', 8.5);
    }

    // 关卡名
    var nm=lv.name.split(' · ')[0];
    c.fillStyle= locked ? 'rgba(244,239,228,0.38)' : CREAM;
    c.font='700 12px '+FONT; c.textAlign='left';
    c.fillText(ellipText(c, nm, cw-20), bx+10, by+71);

    // 线索摘要：一条能回忆起来的句子，比"未通关"三个字有收藏感
    var sum;
    if (lv.comingSoon) sum='下一间密室还在装修';
    else if (locked) sum='打通上一间才解锁这一页';
    else if (lv.clues && lv.clues.length) sum=lv.clues[0].text;
    else sum='线索都藏在这间屋里';
    c.fillStyle= it.solved ? 'rgba(244,239,228,0.62)' : 'rgba(244,239,228,0.38)';
    c.font='500 9px '+FONT;
    c.fillText(ellipText(c, sum, cw-20), bx+10, by+86);

    // 进度：星标 + 线索 x/4
    if (!lv.comingSoon && !locked){
      starRow(c, bx+16, by+100, gotN>=4?3:(gotN>=2?2:(gotN>=1?1:0)), 3, 4.4);
      c.fillStyle= it.solved ? '#9BE8A8' : 'rgba(244,239,228,0.46)';
      c.font='600 9px '+FONT; c.textAlign='right';
      c.fillText('线索 '+gotN+'/4', bx+cw-10, by+103);
    } else if (lv.comingSoon){
      c.fillStyle='rgba(240,217,138,0.55)'; c.font='600 9px '+FONT; c.textAlign='left';
      c.fillText('敬请期待', bx+10, by+103);
    }
    c.textAlign='left';

    // 通关盖一枚小印，图鉴才有"被翻过"的痕迹
    if (it.solved) seal(c, bx+cw-20, by+96, 12, '通', -0.16);

    c.strokeStyle = it.solved ? 'rgba(127,208,138,0.72)'
                  : (locked || lv.comingSoon ? 'rgba(255,255,255,0.10)' : 'rgba(240,217,138,0.34)');
    c.lineWidth = it.solved?1.8:1.1;
    DR.rr(c,bx+0.5,by+0.5,cw-1,cellH-1,10); c.stroke();
  }
  c.textAlign='left';
}

/* 按宽度截断加省略号：图鉴/背包里所有单行文字都走它，超宽也不压线 */
function ellipText(c, text, maxW){
  text = String(text==null?'':text);
  if (c.measureText(text).width <= maxW) return text;
  var t=text;
  while (t.length>1 && c.measureText(t+'…').width > maxW) t=t.slice(0,-1);
  return t+'…';
}

function drawBag(c,U,save){
  dim(c,0.76);
  var x=170,y=66,w=620,h=408;
  c.fillStyle='rgba(0,0,0,0.50)';
  DR.rr(c,x+3,y+8,w,h,20); c.fill();
  lacquer(c,x,y,w,h,20);
  studs(c,x,y,w,h,14,3.4);

  c.fillStyle=GOLD; c.font='700 22px '+FONT; c.textAlign='center';
  c.fillText('背包 · 道具', x+w/2, y+36);
  c.fillStyle='rgba(244,239,228,0.50)'; c.font='500 11px '+FONT;
  c.fillText('点一行就直接用掉一个 · 道具不会过期', x+w/2, y+55);

  U._bagBack={x:x+w-96,y:y+12,w:82,h:30};
  DR.rr(c,U._bagBack.x,U._bagBack.y,U._bagBack.w,U._bagBack.h,8);
  c.fillStyle='rgba(240,217,138,0.16)'; c.fill();
  c.strokeStyle='rgba(240,217,138,0.62)'; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='600 13px '+FONT; c.textAlign='center';
  c.fillText('返回', U._bagBack.x+41, U._bagBack.y+20);

  U._bagRects=[];
  var rowH=72, rowGap=10, ry0=y+70;
  for (var i=0;i<DATA.ITEMS.length;i++){
    var it=DATA.ITEMS[i];
    var row={x:x+26,y:ry0+i*(rowH+rowGap),w:w-52,h:rowH};
    U._bagRects.push({id:it.id,r:row});
    var n=save.items[it.id]||0;
    var has=n>0;

    DR.rr(c,row.x,row.y,row.w,row.h,11);
    c.fillStyle= has?'rgba(240,217,138,0.09)':'rgba(255,255,255,0.035)'; c.fill();
    c.strokeStyle= has?'rgba(240,217,138,0.38)':'rgba(255,255,255,0.10)';
    c.lineWidth=1; c.stroke();

    // 图标：沉在一枚铜环里
    var icx=row.x+44, icy=row.y+row.h/2;
    c.fillStyle= has?'rgba(255,222,150,0.10)':'rgba(255,255,255,0.04)';
    c.beginPath(); c.arc(icx, icy, 24, 0, Math.PI*2); c.fill();
    c.strokeStyle= has?'rgba(240,217,138,0.46)':'rgba(255,255,255,0.12)';
    c.lineWidth=1.2; c.beginPath(); c.arc(icx, icy, 24, 0, Math.PI*2); c.stroke();
    drawIcon(c, it.icon, icx, icy, 24, has?GOLD:'rgba(244,239,228,0.30)');

    c.fillStyle= has?CREAM:'rgba(244,239,228,0.40)';
    c.font='700 15px '+FONT; c.textAlign='left';
    // 先用 15px 量出名字宽度，再切回小字号画徽章——顺序反了徽章就会压到名字上
    var nameW=c.measureText(it.name).width;
    c.fillText(it.name, row.x+80, row.y+27);

    // 数量：独立小徽章，和名称之间留 12px
    var bdg='×'+n;
    c.font='700 11px '+FONT;
    var bw2=Math.max(24, c.measureText(bdg).width+12);
    pill(c, row.x+80+nameW+12, row.y+13, bw2, 18,
         has?'rgba(196,58,38,0.92)':'rgba(0,0,0,0.42)', null, bdg,
         has?'#FFF3E2':'rgba(244,239,228,0.40)', 10);

    c.fillStyle='rgba(244,239,228,0.56)'; c.font='500 11.5px '+FONT;
    c.fillText(ellipText(c, it.desc, row.w-190), row.x+80, row.y+48);

    // 右侧"使用"提示：整行都可点，这里只是把可点性说出来
    if (has){
      pill(c, row.x+row.w-80, row.y+row.h/2-13, 62, 26,
           'rgba(240,217,138,0.16)', 'rgba(240,217,138,0.55)', '使用', GOLD, 12);
    } else {
      c.fillStyle='rgba(244,239,228,0.26)'; c.font='600 11px '+FONT; c.textAlign='right';
      c.fillText('没有库存', row.x+row.w-18, row.y+row.h/2+4);
      c.textAlign='left';
    }
  }
  c.textAlign='left';
}

function drawRank(c,U,save,rankList){
  dim(c,0.76);
  var x=250,y=56,w=460,h=428;
  c.fillStyle='rgba(0,0,0,0.50)';
  DR.rr(c,x+3,y+8,w,h,20); c.fill();
  lacquer(c,x,y,w,h,20);
  studs(c,x,y,w,h,14,3.4);

  c.fillStyle=GOLD; c.font='700 23px '+FONT; c.textAlign='center';
  c.fillText('寻 宝 排 行', x+w/2, y+38);
  c.fillStyle='rgba(244,239,228,0.50)'; c.font='500 11px '+FONT;
  c.fillText('积分 = 金币 + 等级×100 + 通关数×60', x+w/2, y+56);

  U._rankBack={x:x+w-96,y:y+12,w:82,h:30};
  DR.rr(c,U._rankBack.x,U._rankBack.y,U._rankBack.w,U._rankBack.h,8);
  c.fillStyle='rgba(240,217,138,0.16)'; c.fill();
  c.strokeStyle='rgba(240,217,138,0.62)'; c.lineWidth=1.2; c.stroke();
  c.fillStyle=GOLD; c.font='600 13px '+FONT; c.textAlign='center';
  c.fillText('返回', U._rankBack.x+41, U._rankBack.y+20);

  var me=TW.rankScore(save);
  var list=(rankList||[]).slice();
  list.push({name:(save.nick||'我'),score:me,me:true});
  list.sort(function(a,b){return b.score-a.score;});

  var medal=['#FFD36A','#DCE0E6','#E0A060'];
  for (var i=0;i<Math.min(8,list.length);i++){
    var ry=y+96+i*36;
    var rowY=ry-24;
    if (list[i].me){
      DR.rr(c,x+20,rowY,w-40,32,9);
      c.fillStyle='rgba(240,217,138,0.14)'; c.fill();
      c.strokeStyle='rgba(240,217,138,0.42)'; c.lineWidth=1; c.stroke();
    }
    // 名次：前三名给奖牌色圆章，四名之后只写数字
    var ncx=x+40, ncy=rowY+16;
    if (i<3){
      var mg=c.createRadialGradient(ncx-3,ncy-4,1,ncx,ncy,11);
      mg.addColorStop(0,'#FFF4D2'); mg.addColorStop(1,medal[i]);
      c.fillStyle=mg; c.beginPath(); c.arc(ncx,ncy,11,0,Math.PI*2); c.fill();
      c.strokeStyle='rgba(90,64,20,0.45)'; c.lineWidth=1;
      c.beginPath(); c.arc(ncx,ncy,11,0,Math.PI*2); c.stroke();
      c.fillStyle='#4A3010'; c.font='700 12px '+FONT; c.textAlign='center';
      c.fillText(String(i+1), ncx, ncy+4);
    } else {
      c.fillStyle='rgba(244,239,228,0.45)'; c.font='700 13px '+FONT; c.textAlign='center';
      c.fillText(String(i+1), ncx, ncy+4);
    }

    c.textAlign='left';
    c.fillStyle=list[i].me?GOLD:CREAM; c.font=(list[i].me?'700 15px ':'600 15px ')+FONT;
    var meName = list[i].name || '我';
    c.fillText(ellipText(c, meName + (list[i].me && meName !== '我' ? '（我）' : ''), 220), x+62, ry);

    c.textAlign='right'; c.fillStyle=list[i].me?GOLD:CREAM; c.font='700 15px '+FONT;
    c.fillText(String(list[i].score), x+w-30, ry);
    c.textAlign='left';
  }

  // 底部收一句说明，别让下半张卡空着
  c.strokeStyle='rgba(240,217,138,0.16)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(x+40,y+h-58); c.lineTo(x+w-40,y+h-58); c.stroke();
  c.fillStyle='rgba(244,239,228,0.40)'; c.font='500 11px '+FONT; c.textAlign='center';
  c.fillText('多通关、多攒金币，积分自然往上走', x+w/2, y+h-36);
  c.textAlign='left';
}

/* ---------------- 瞬时消息 ---------------- */
function drawMsg(c,U){
  if (!U.S || !U.S.msg) return;
  var m=U.S.msg, a=Math.min(1,m.t/0.5);
  c.globalAlpha=Math.max(0,Math.min(1,a));
  c.font='600 15px '+FONT;
  var tw=c.measureText(m.text).width, bw=tw+40, bx=(W-bw)/2, by=330;
  DR.rr(c,bx,by,bw,34,10); c.fillStyle='rgba(20,16,12,0.85)'; c.fill();
  c.strokeStyle='rgba(240,217,138,0.5)'; c.lineWidth=1; c.stroke();
  c.fillStyle=GOLD; c.textAlign='center'; c.fillText(m.text,W/2,by+22);
  c.globalAlpha=1; c.textAlign='left';
}

function wrapText(c,text,x,y,maxW,lh){
  var line='',yy=y;
  for (var i=0;i<text.length;i++){
    var test=line+text[i];
    if (c.measureText(test).width>maxW && line){ c.fillText(line,x,yy); line=text[i]; yy+=lh; }
    else line=test;
  }
  if (line) c.fillText(line,x,yy);
}

/* ============================================================
 * 顶层绘制分派
 * ============================================================ */
function draw(c, U, save, T, rankList){
  U.T = T || 0;                    // 弹窗里的光效/徽记要用时间
  if (U.page==='wall') drawWall(c,U,save,T);
  else if (U.page==='codex') drawCodex(c,U,save);
  else if (U.page==='bag') drawBag(c,U,save);
  else if (U.page==='rank') drawRank(c,U,save,rankList);
  else if (U.S) drawRoomHud(c,U,save,T);   // 'room'：房间已在 t_draw 画好，这里叠 HUD
  else drawWall(c,U,save,T);               // 还没进关（房间状态为空）就退回照片墙，绝不让 HUD 空指针崩掉

  drawModals(c,U);
  if (U.page==='room' && !U.modal) drawMsg(c,U);
}

/* ============================================================
 * 命中测试 → 动作描述（由 t_main 解释）
 * ============================================================ */
function hitTest(x,y,U,save){
  // 弹窗优先
  if (U.modal){
    if (U.modal==='safe'){
      if (U._closeBtn && inRect(x,y,U._closeBtn)) return {act:'closeModal'};
      for (var i=0;i<U._padKeys.length;i++) if (inRect(x,y,U._padKeys[i])) return {act:'padKey',key:U._padKeys[i].key};
      return {act:'none'};
    }
    if (U.modal==='solved'){ if (U._solvedBtn && inRect(x,y,U._solvedBtn)) return {act:'solvedNext'}; return {act:'none'}; }
    if (U.modal==='failed'){ if (U._failedBtn && inRect(x,y,U._failedBtn)) return {act:'failedBack'}; return {act:'none'}; }
    if (U._closeBtn && inRect(x,y,U._closeBtn)) return {act:'closeModal'};
    return {act:'none'};
  }
  // 页面返回按钮
  if (U.page==='codex' && U._codexBack && inRect(x,y,U._codexBack)) return {act:'backToRoom'};
  if (U.page==='bag' && U._bagBack && inRect(x,y,U._bagBack)) return {act:'backToRoom'};
  if (U.page==='rank' && U._rankBack && inRect(x,y,U._rankBack)) return {act:'backToRoom'};
  if (U.page==='wall' && inRect(x,y,L.back)) return {act:'exit'};   // 照片墙左上角 = 退出玩法回主菜单
  if (U.page==='bag'){
    for (i=0;i<U._bagRects.length;i++){ if (inRect(x,y,U._bagRects[i].r)) return {act:'useItem',id:U._bagRects[i].id}; }
    return {act:'none'};
  }
  // 底部导航（wall 与 room 都有）
  if (U._navRects){
    for (i=0;i<U._navRects.length;i++){
      if (inRect(x,y,U._navRects[i].r)){
        var pid=U._navRects[i].id;
        if (pid==='wall') return {act:'toWall'};
        return {act:'page',page:pid};
      }
    }
  }
  // 照片墙：点封面进关
  if (U.page==='wall'){
    for (i=0;i<U._wallRects.length;i++){
      if (inRect(x,y,U._wallRects[i])) return {act:'enterLv',lv:U._wallRects[i].lv};
    }
    return {act:'none'};
  }
  // 房间 HUD
  if (U.page==='room'){
    if (inRect(x,y,L.back)) return {act:'toWall'};
    if (inRect(x,y,L.gear)) return {act:'gear'};
    if (U._toSafeBtn && inRect(x,y,U._toSafeBtn)) return {act:'openSafe'};
    for (i=0;i<U._itemRects.length;i++) if (inRect(x,y,U._itemRects[i].r)) return {act:'useItem',id:U._itemRects[i].id};
    // 移动轮盘：落在圆内（含一点容差）走 joy，不当点击/转身
    var jdx=x-L.joy.cx, jdy=y-L.joy.cy;
    if (jdx*jdx+jdy*jdy <= (L.joy.r+14)*(L.joy.r+14)) return {act:'joy',x:x,y:y};
    // 其余落在场景：交给 t_main 做 pickProp / 拖拽转身
    return {act:'sceneTap',x:x,y:y};
  }
  return {act:'none'};
}

module.exports = {
  W:W, H:H, draw:draw, hitTest:hitTest, L:L,
  drawIcon:drawIcon
};
