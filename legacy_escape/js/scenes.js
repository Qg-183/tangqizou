/* ============================================================
 * scenes.js —— 纯 canvas 绘制层
 * 不依赖 wx / DOM，只依赖一个 CanvasRenderingContext2D。
 * 同一份代码同时被微信小游戏（minigame/game.js）和
 * 网页预览（demo/）复用。
 * ============================================================ */

/* ---------- 逻辑画布（460 x 1000，约等于 19.5:9 竖屏） ---------- */
var W = 460, H = 1000;
var SC = {x:14, y:40, w:432, h:302};
var SX = SC.x, SY = SC.y, SW = SC.w, SH = SC.h;
var GY = SY + SH - 38;               // 场景里的地面线 = 304
var FC = 11, TOP = 360, FH = 36;
var BOT = TOP + FC * FH;             // 756
var BX = 26, BW = 406;
var SHX = 390, SHW = 42;             // 电梯井

var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';

var FLOORS = require('./data.js').FLOORS;   // 楼层表（场景切换用）
var ACT = require('./actor.js');           // 会动的人物

var ctx = null;
var S = {};
var hooks = { afterDraw: null };

function bindContext(c){ ctx = c; }
function setState(s){ S = s; }
function setHook(k, fn){ hooks[k] = fn; }

/* 给 ui.js 用的常量导出 */
function metrics(){
  return { W:W, H:H, SX:SX, SY:SY, SW:SW, SH:SH, GY:GY,
           FC:FC, TOP:TOP, FH:FH, BOT:BOT, BX:BX, BW:BW, SHX:SHX, SHW:SHW };
}

/* ---------- 以下为绘制实现（自 demo 迁移，坐标全部相对） ---------- */

  function wrapLines(text, maxW){
    var lines = [], cur = '';
    for (var i=0;i<text.length;i++){
      var ch = text.charAt(i);
      if (cur && ctx.measureText(cur+ch).width > maxW){ lines.push(cur); cur = ch; }
      else cur += ch;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function drawBubbles(){
    var y = SY + 12;
    for (var i=0;i<S.bub.length;i++){
      var b = S.bub[i];
      ctx.font = '12.5px ' + FONT;
      var lines = wrapLines(b.text, SW - 96);
      var lh = 17;
      var tw = 0;
      for (var k=0;k<lines.length;k++){
        var wv = ctx.measureText(lines[k]).width;
        if (wv > tw) tw = wv;
      }
      var bw = Math.min(SW - 48, Math.max(120, tw + 24));
      var bh = lines.length*lh + 27;
      var bx = SX + 34 + (i % 2 ? 18 : 0);

      // 弹出动画
      var ap = Math.min(1, b.t / 0.22);
      var ease = 1 - Math.pow(1-ap, 3);
      ctx.save();
      ctx.globalAlpha = ease;
      ctx.translate(0, (1-ease)*6);

      // 影子
      ctx.fillStyle = 'rgba(34,32,28,.13)';
      rr(ctx, bx+2, y+3, bw, bh, 8); ctx.fill();
      // 主体
      ctx.fillStyle = '#FBF7EC';
      rr(ctx, bx, y, bw, bh, 8); ctx.fill();
      ctx.strokeStyle = '#22201C'; ctx.lineWidth = 1.3; ctx.stroke();

      // 尾巴
      var ax = Math.max(bx+18, Math.min(bx+bw-18, SX + (b.ax || SW/2) - 12));
      ctx.beginPath();
      ctx.moveTo(ax-6, y+bh-1); ctx.lineTo(ax+4, y+bh-1); ctx.lineTo(ax-2, y+bh+8);
      ctx.closePath();
      ctx.fillStyle = '#FBF7EC'; ctx.fill();
      ctx.strokeStyle = '#22201C'; ctx.stroke();

      // 名字
      ctx.fillStyle = b.color;
      ctx.font = '600 9.5px ' + FONT;
      ctx.fillText(b.name, bx+11, y+15);

      // 打字机正文
      var shown = Math.min(b.text.length, Math.floor(b.t*26));
      ctx.fillStyle = '#22201C';
      ctx.font = '12.5px ' + FONT;
      var rem = shown;
      for (var j=0;j<lines.length;j++){
        if (rem <= 0) break;
        var seg = lines[j].slice(0, rem);
        rem -= lines[j].length;
        ctx.fillText(seg, bx+12, y+33+j*lh);
      }
      ctx.restore();
      y += bh + 12;
    }
  }

  /* ================= 绘图基础 ================= */
  function rr(c, x, y, w, h, r){
    c.beginPath();
    c.moveTo(x+r, y);
    c.lineTo(x+w-r, y); c.quadraticCurveTo(x+w, y, x+w, y+r);
    c.lineTo(x+w, y+h-r); c.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
    c.lineTo(x+r, y+h); c.quadraticCurveTo(x, y+h, x, y+h-r);
    c.lineTo(x, y+r); c.quadraticCurveTo(x, y, x+r, y);
    c.closePath();
  }
  function bandTop(n){ return TOP + (FC - n) * FH; }
  function skyGrad(c1, c2, y0, y1){
    var g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(SX-4, y0-4, SW+8, (y1-y0)+8);
  }

  /* 光照分级：每个场景压一层统一色温，再加一圈暗角。
   * 三个数分别是 [色温, 强度, 暗角强度]。
   * 这一层是让 1F 江边的白天、3F 夜市的黑、10F 机房的灰在同一套画风里也能一眼分出来。 */
  var GRADE = {
    river:   ['#2A5A6E', 0.04, 0.13],
    food:    ['#7A3E14', 0.06, 0.16],
    night:   ['#0C1230', 0.17, 0.26],
    rail:    ['#2B3A4A', 0.05, 0.14],
    view:    ['#2E5E6A', 0.05, 0.13],
    tea:     ['#5A3410', 0.09, 0.20],
    inn:     ['#5C2E10', 0.09, 0.20],
    market:  ['#7A2E10', 0.07, 0.17],
    balcony: ['#274A5A', 0.06, 0.15],
    machine: ['#0E1620', 0.15, 0.26],
    road:    ['#20344E', 0.08, 0.17]
  };

  function vignette(a){
    var cx0 = SX + SW/2, cy0 = SY + SH*0.52;
    var rg = ctx.createRadialGradient(cx0, cy0, SH*0.18, cx0, cy0, SH*0.95);
    rg.addColorStop(0, 'rgba(20,18,14,0)');
    rg.addColorStop(0.60, 'rgba(20,18,14,' + (a*0.30).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(20,18,14,' + a.toFixed(3) + ')');
    ctx.fillStyle = rg;
    ctx.fillRect(SX-4, SY-4, SW+8, SH+8);
  }

  function gradeScene(kind){
    var g = GRADE[kind];
    if (g){
      ctx.globalAlpha = g[1];
      ctx.fillStyle = g[0];
      ctx.fillRect(SX-4, SY-4, SW+8, SH+8);
      ctx.globalAlpha = 1;
    }
    vignette(g ? g[2] : 0.15);
  }

  /* 小人：交给 actor.js 画骨架动画
   * walk 为相位（0 = 站定），extra 可传 {kind, seed, state, face, talking} */
  function person(cx, baseY, color, s, walk, alpha, extra){
    extra = extra || {};
    var st = extra.state || (walk ? 'walk' : 'idle');
    if (!walk && extra.talking) st = 'talk';
    ACT.draw(ctx, cx, baseY, s, {
      color: color,
      kind: extra.kind || 'plain',
      seed: extra.seed || 0
    }, {
      state: st,
      t: (walk || 0) + (extra.clock || 0),
      face: extra.face || 1,
      alpha: alpha
    });
  }

  /* ================= 场景：各楼层 ================= */
  function sceneRiver(t){
    var HZ = SY + 124;                       // 地平线
    // 天空
    skyGrad('#EAF0E7','#D5E4E1', SY, HZ);
    // 云
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    for (var c=0;c<3;c++){
      var cx0 = SX + 40 + c*160 - ((t*5 + c*40) % 220);
      ctx.beginPath();
      ctx.ellipse(cx0, SY+26+c*15, 34, 10, 0, 0, Math.PI*2);
      ctx.ellipse(cx0+20, SY+22+c*15, 24, 12, 0, 0, Math.PI*2);
      ctx.fill();
    }

    // 对岸楼群（高矮错落）
    var hs = [46, 84, 58, 104, 72, 92, 50, 78, 62];
    for (var i=0;i<hs.length;i++){
      var wdt = (i % 3 === 0) ? 52 : 42;
      var bx0 = SX - 8 + i*50;
      var hh = hs[i];
      ctx.fillStyle = (i % 2) ? '#AFC2BA' : '#B8CAC1';
      ctx.fillRect(bx0, HZ - hh, wdt, hh);
      // 屋顶
      ctx.fillStyle = 'rgba(34,32,28,.18)';
      ctx.fillRect(bx0, HZ - hh, wdt, 3);
      // 窗
      ctx.fillStyle = 'rgba(244,239,228,.6)';
      for (var wy=0; wy<Math.floor(hh/16)-1; wy++){
        for (var wx=0; wx<2; wx++){
          ctx.fillRect(bx0+7+wx*20, HZ-hh+10+wy*16, 11, 7);
        }
      }
      // 空调外机
      ctx.fillStyle = 'rgba(34,32,28,.2)';
      ctx.fillRect(bx0+wdt-14, HZ-hh+26, 10, 8);
    }

    // 千厮门大桥（斜拉桥剪影）
    ctx.strokeStyle = '#9FB2AC'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SX-6, HZ+10); ctx.quadraticCurveTo(SX+SW/2, HZ-26, SX+SW+6, HZ+10);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(SX+SW/2 - 4, HZ+10); ctx.lineTo(SX+SW/2 - 4, HZ-34);
    ctx.stroke();
    for (var sb=0; sb<7; sb++){
      ctx.beginPath();
      ctx.moveTo(SX+SW/2 - 4, HZ-32 + sb*2);
      ctx.lineTo(SX+SW/2 - 4 - (sb+1)*30, HZ+12);
      ctx.moveTo(SX+SW/2 - 4, HZ-32 + sb*2);
      ctx.lineTo(SX+SW/2 - 4 + (sb+1)*30, HZ+12);
      ctx.stroke();
    }

    // 江面（只到岸线）
    var BANK = GY - 62;
    ctx.fillStyle = '#BFD8D2';
    ctx.fillRect(SX-6, HZ, SW+12, BANK - HZ);
    // 近岸浅色
    var wg = ctx.createLinearGradient(0, HZ, 0, HZ+60);
    wg.addColorStop(0, 'rgba(255,255,255,.45)');
    wg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(SX-6, HZ, SW+12, 60);
    // 波纹
    ctx.strokeStyle = 'rgba(96,138,132,.5)'; ctx.lineWidth = 1;
    for (var w=0; w<9; w++){
      var yy = HZ + 12 + w*11;
      ctx.beginPath();
      for (var x=SX-10; x<SX+SW+10; x+=20){
        var off = Math.sin(x*0.05 + t*1.3 + w)*2.2;
        ctx.moveTo(x, yy);
        ctx.quadraticCurveTo(x+5, yy+off, x+10, yy);
        ctx.quadraticCurveTo(x+15, yy-off, x+20, yy);
      }
      ctx.stroke();
    }
    // 桥的倒影
    ctx.strokeStyle = 'rgba(120,150,145,.3)';
    ctx.beginPath();
    ctx.moveTo(SX-6, HZ+18); ctx.quadraticCurveTo(SX+SW/2, HZ+52, SX+SW+6, HZ+18);
    ctx.stroke();

    // 船（跑两趟，快一点）
    for (var b2=0; b2<2; b2++){
      var span = SW + 240;
      var bx = SX + SW + 90 - (((t*62 + b2*span*0.55) % span));
      var by = HZ + 34 + b2*40;
      ctx.fillStyle = '#3B4A48';
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx+70, by);
      ctx.lineTo(bx+60, by+12); ctx.lineTo(bx+10, by+12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = b2 ? '#8FA6A2' : '#C0492B';
      ctx.fillRect(bx+22, by-12, 26, 12);
      ctx.fillStyle = '#F0D98A';
      ctx.fillRect(bx+30, by-8, 8, 6);
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(bx+74, by+7); ctx.lineTo(bx+126, by+7); ctx.stroke();
    }

    // 索道（横跨画面）
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(SX-10, SY+42); ctx.quadraticCurveTo(SX+SW/2, SY+78, SX+SW+10, SY+46);
    ctx.stroke();
    var cp = (t*0.09) % 1;
    var cx2 = SX-10 + cp*(SW+20);
    var cy2 = SY+42 + Math.sin(cp*Math.PI)*32;
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx2, cy2); ctx.lineTo(cx2, cy2-7); ctx.stroke();
    ctx.fillStyle = '#C0492B';
    rr(ctx, cx2-7, cy2, 14, 11, 2); ctx.fill();
    ctx.fillStyle = 'rgba(244,239,228,.85)';
    ctx.fillRect(cx2-4, cy2+3, 3, 4);

    // 石砌岸台（电梯门口就是这层地面，人物站在这上面）
    ctx.fillStyle = '#CFC8B7';
    ctx.fillRect(SX-6, BANK, SW+12, SH);
    ctx.fillStyle = '#BFB6A3';
    ctx.fillRect(SX-6, BANK, SW+12, 4);
    ctx.strokeStyle = 'rgba(150,140,120,.28)';
    ctx.lineWidth = 1;
    for (var bt=0; bt<3; bt++){
      var by0 = BANK + 18 + bt*18;
      ctx.beginPath(); ctx.moveTo(SX-6, by0); ctx.lineTo(SX+SW+6, by0); ctx.stroke();
    }
    for (var bv=0; bv<7; bv++){
      var bx0 = SX + 20 + bv*64;
      ctx.beginPath(); ctx.moveTo(bx0, BANK + 4); ctx.lineTo(bx0 - 8, BANK + 76); ctx.stroke();
    }

    // 系船桩
    ctx.fillStyle = '#6E6A5E';
    ctx.fillRect(SX+SW-52, BANK + 18, 8, 26);
    ctx.beginPath(); ctx.arc(SX+SW-48, BANK + 16, 7, 0, Math.PI*2); ctx.fill();

    // 岸边护栏（在人物身后，制造纵深）
    var RL_TOP = BANK + 34, RL_BOT = BANK + 54;   // 约到人胸口，符合真实护栏比例
    ctx.strokeStyle = '#8E8A7C';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(SX-6, RL_TOP); ctx.lineTo(SX+SW+6, RL_TOP);
    ctx.stroke();
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(SX-6, RL_BOT); ctx.lineTo(SX+SW+6, RL_BOT);
    ctx.stroke();
    for (var rp=0; rp<9; rp++){
      var rx0 = SX + 16 + rp*50;
      ctx.beginPath(); ctx.moveTo(rx0, RL_TOP); ctx.lineTo(rx0, RL_BOT); ctx.stroke();
    }

    ctx.fillStyle = 'rgba(34,32,28,.5)';
    ctx.font = '10px ' + FONT;
    ctx.fillText('嘉陵江', SX+14, HZ+18);
  }

  function sceneRail(t){
    // 站厅（室内）
    ctx.fillStyle = '#E9E3D4';
    ctx.fillRect(SX-4, SY-4, SW+8, SH+8);
    // 天花
    ctx.fillStyle = '#D8D0BE';
    ctx.fillRect(SX-4, SY-4, SW+8, 46);
    ctx.fillStyle = '#C4BBA6';
    ctx.fillRect(SX-4, SY+40, SW+8, 3);
    // 灯带
    for (var l=0;l<4;l++){
      ctx.fillStyle = 'rgba(240,217,138,.85)';
      ctx.fillRect(SX+26+l*104, SY+14, 58, 7);
    }

    // 轨道洞口（暗）
    var vy = SY + 74, vh = 116;
    ctx.fillStyle = '#33302A';
    ctx.fillRect(SX-4, vy, SW+8, vh);
    // 洞内的墙砖
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    ctx.lineWidth = 1;
    for (var r=0;r<5;r++){
      var ry2 = vy + 10 + r*22;
      ctx.beginPath(); ctx.moveTo(SX-4, ry2); ctx.lineTo(SX+SW+4, ry2); ctx.stroke();
    }
    // 轨道
    ctx.strokeStyle = '#6B665A'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(SX-4, vy+vh-16); ctx.lineTo(SX+SW+4, vy+vh-16);
    ctx.stroke();
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(SX-4, vy+vh-26); ctx.lineTo(SX+SW+4, vy+vh-26);
    ctx.stroke();

    // 列车（暗洞里跑，对比强）
    var per = 7.0;
    var ph = (t % per) / per;
    var tw = 540, th = 96;
    var tx = SX + SW + 70 - ph * (SW + tw + 160);
    if (tx > SX - tw - 30 && tx < SX + SW + 30){
      var ty = vy + 8;
      // 车身
      ctx.fillStyle = '#E8EDE9';
      rr(ctx, tx, ty, tw, th, 14); ctx.fill();
      ctx.strokeStyle = '#1B1915'; ctx.lineWidth = 1.6; ctx.stroke();
      // 腰线
      ctx.fillStyle = '#C0492B';
      ctx.fillRect(tx+6, ty+th-30, tw-12, 7);
      ctx.fillStyle = '#3B7EA8';
      ctx.fillRect(tx+6, ty+th-20, tw-12, 4);
      // 车窗
      for (var i=0;i<8;i++){
        ctx.fillStyle = '#9FBFBC';
        rr(ctx, tx+18+i*64, ty+14, 48, 40, 5); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.4)';
        ctx.fillRect(tx+22+i*64, ty+18, 13, 9);
        // 车厢接缝
        ctx.strokeStyle = 'rgba(27,25,21,.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tx+68+i*64, ty+4); ctx.lineTo(tx+68+i*64, ty+th-4);
        ctx.stroke();
      }
      // 车头灯 + 司机窗
      ctx.fillStyle = '#F0D98A';
      ctx.beginPath(); ctx.arc(tx+10, ty+th-44, 5, 0, Math.PI*2); ctx.fill();
      // 速度线
      ctx.strokeStyle = 'rgba(232,237,233,.45)';
      ctx.lineWidth = 1.6;
      for (var v=0; v<6; v++){
        var ly = ty + 10 + v*15;
        ctx.beginPath(); ctx.moveTo(tx+tw+8, ly); ctx.lineTo(tx+tw+52+v*9, ly); ctx.stroke();
      }
    }

    // 洞口的框
    ctx.strokeStyle = '#8E8778'; ctx.lineWidth = 2;
    ctx.strokeRect(SX-4, vy, SW+8, vh);

    // 站台地面
    ctx.fillStyle = '#D5CFC0';
    ctx.fillRect(SX-4, vy+vh, SW+8, SH);
    ctx.fillStyle = '#C0B8A4';
    ctx.fillRect(SX-4, vy+vh, SW+8, 3);
    // 黄色安全线
    ctx.fillStyle = '#E0B44A';
    ctx.fillRect(SX-4, vy+vh+8, SW+8, 5);

    // 屏蔽门立柱
    ctx.fillStyle = 'rgba(34,32,28,.28)';
    for (var p=0;p<4;p++) ctx.fillRect(SX+30+p*110, vy+4, 6, vh);

    // 站牌（挂在站台上方，避开顶部气泡）
    ctx.strokeStyle = '#8E8778'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(SX+SW-84, vy+vh+8); ctx.lineTo(SX+SW-84, vy+vh+26);
    ctx.moveTo(SX+SW-24, vy+vh+8); ctx.lineTo(SX+SW-24, vy+vh+26);
    ctx.stroke();
    ctx.fillStyle = '#22201C';
    rr(ctx, SX+SW-104, vy+vh+24, 96, 22, 3); ctx.fill();
    ctx.fillStyle = '#C58A2B';
    ctx.fillRect(SX+SW-104, vy+vh+24, 4, 22);
    ctx.fillStyle = '#F4EFE4';
    ctx.font = '600 11px ' + FONT;
    ctx.fillText('临江门', SX+SW-90, vy+vh+39);
    ctx.fillStyle = 'rgba(244,239,228,.6)';
    ctx.font = '8px ' + FONT;
    ctx.fillText('2', SX+SW-32, vy+vh+39);
    ctx.fillStyle = '#C58A2B';
    ctx.beginPath(); ctx.arc(SX+SW-24, vy+vh+35, 6, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '600 7px ' + FONT;
    ctx.fillText('2', SX+SW-26, vy+vh+38);
  }

  function sceneRoad(t){
    // 天空（占上部三分之一）
    skyGrad('#E6EBE2','#DCE3D6', SY, SY+96);

    // 对面的楼（把上部填满）
    var blds = [
      {x:0,   w:66, h:150, c:'#BCC6BA'},
      {x:66,  w:54, h:186, c:'#B0BCAE'},
      {x:130, w:78, h:132, c:'#C2CBBD'},
      {x:216, w:60, h:198, c:'#B6C1B4'},
      {x:284, w:72, h:156, c:'#BCC6BA'},
      {x:364, w:64, h:176, c:'#B0BCAE'}
    ];
    for (var i=0;i<blds.length;i++){
      var b = blds[i];
      ctx.fillStyle = b.c;
      ctx.fillRect(SX + b.x, GY - 44 - b.h, b.w, b.h);
      // 窗
      ctx.fillStyle = 'rgba(244,239,228,.5)';
      for (var wy=0; wy<Math.floor(b.h/22); wy++){
        for (var wx=0; wx<Math.floor(b.w/26); wx++){
          ctx.fillRect(SX+b.x+8+wx*26, GY-44-b.h+10+wy*22, 14, 11);
        }
      }
      // 空调外机 / 防盗网（重庆特色）
      ctx.fillStyle = 'rgba(34,32,28,.16)';
      for (var ac=0; ac<2; ac++){
        ctx.fillRect(SX+b.x+10+ac*30, GY-44-b.h+34, 14, 10);
      }
    }

    // 马路
    ctx.fillStyle = '#B9B4A6';
    ctx.fillRect(SX-4, GY-44, SW+8, 50);
    ctx.fillStyle = '#A29C8D';
    ctx.fillRect(SX-4, GY-44, SW+8, 4);
    // 车道虚线（滚动）
    ctx.strokeStyle = 'rgba(244,239,228,.8)';
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 20]);
    ctx.lineDashOffset = -(t*46) % 42;
    ctx.beginPath();
    ctx.moveTo(SX-4, GY-20); ctx.lineTo(SX+SW+4, GY-20);
    ctx.stroke();
    ctx.setLineDash([]);

    // 车流
    var cars = [
      {sp: 78, y: GY-40, c:'#3B7EA8'},
      {sp: 54, y: GY-16, c:'#C0492B'},
      {sp: 94, y: GY-16, c:'#7A6FBF'}
    ];
    for (var k=0;k<cars.length;k++){
      var c = cars[k];
      var cxp = SX + SW + 50 - ((t*c.sp + k*170) % (SW + 170));
      ctx.fillStyle = 'rgba(34,32,28,.12)';
      rr(ctx, cxp+2, c.y+13, 46, 5, 2); ctx.fill();
      ctx.fillStyle = c.c;
      rr(ctx, cxp, c.y, 46, 15, 4); ctx.fill();
      ctx.fillStyle = 'rgba(244,239,228,.9)';
      rr(ctx, cxp+9, c.y+3, 15, 8, 2); ctx.fill();
      rr(ctx, cxp+28, c.y+3, 11, 8, 2); ctx.fill();
    }

    // 路灯
    ctx.strokeStyle = '#6E6A5E'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(SX+48, GY-44); ctx.lineTo(SX+48, GY-118); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(SX+48, GY-118); ctx.lineTo(SX+72, GY-118); ctx.stroke();
    ctx.fillStyle = 'rgba(240,217,138,.95)';
    ctx.beginPath(); ctx.arc(SX+74, GY-116, 5, 0, Math.PI*2); ctx.fill();

    // 竖招牌（挂在左侧，避开右上角的楼层标识）
    ctx.fillStyle = '#C0492B';
    rr(ctx, SX+14, SY+52, 30, 96, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(34,32,28,.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#F4EFE4';
    ctx.font = '600 16px ' + FONT;
    for (var q=0;q<3;q++) ctx.fillText('沧白路'.charAt(q), SX+21, SY+78+q*27);

    // 护栏
    ctx.strokeStyle = '#22201C'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SX-4, GY-2); ctx.lineTo(SX+SW+4, GY-2);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    for (var r=0;r<12;r++){
      ctx.beginPath();
      ctx.moveTo(SX+4+r*38, GY-2); ctx.lineTo(SX+4+r*38, GY+8);
      ctx.stroke();
    }
  }

  /* ================= 5F 观景平台 ================= */
  function sceneView(t){
    var HZ = SY + 150;
    skyGrad('#E9F0E8', '#D3E2DF', SY, HZ);

    // 层叠山脊
    ctx.fillStyle = '#C6D3CA';
    ctx.beginPath();
    ctx.moveTo(SX-6, HZ);
    ctx.lineTo(SX+40, HZ-58); ctx.lineTo(SX+120, HZ-26);
    ctx.lineTo(SX+200, HZ-76); ctx.lineTo(SX+280, HZ-34);
    ctx.lineTo(SX+SW+6, HZ-64); ctx.lineTo(SX+SW+6, HZ);
    ctx.closePath(); ctx.fill();

    // 对岸吊脚楼群
    for (var i=0;i<5;i++){
      var bh = 26 + (i*31 % 26);
      ctx.fillStyle = '#AFC0B8';
      ctx.fillRect(SX+18+i*82, HZ-16-bh, 52, bh);
      ctx.fillStyle = 'rgba(240,217,138,.7)';
      for (var q=0;q<3;q++) ctx.fillRect(SX+26+i*82, HZ-10-bh+q*12, 8, 5);
    }

    // 江面
    ctx.fillStyle = '#C6D8D4';
    ctx.fillRect(SX-6, HZ, SW+12, SH);
    ctx.strokeStyle = 'rgba(120,155,150,.5)'; ctx.lineWidth = 1;
    for (var w=0; w<6; w++){
      var yy = HZ + 12 + w*10;
      ctx.beginPath();
      for (var x=SX-10; x<SX+SW+10; x+=20){
        var off = Math.sin(x*0.05 + t*1.2 + w)*2;
        ctx.moveTo(x, yy);
        ctx.quadraticCurveTo(x+5, yy+off, x+10, yy);
      }
      ctx.stroke();
    }

    // 索道
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(SX-10, SY+34); ctx.quadraticCurveTo(SX+SW/2, SY+104, SX+SW+10, SY+44);
    ctx.stroke();
    var cp = ((t*0.07) % 1);
    var cx2 = SX-10 + cp*(SW+20);
    var cy2 = SY+34 + Math.sin(cp*Math.PI)*66;
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx2, cy2); ctx.lineTo(cx2, cy2-9); ctx.stroke();
    ctx.fillStyle = '#C0492B';
    rr(ctx, cx2-10, cy2, 20, 14, 3); ctx.fill();
    ctx.fillStyle = 'rgba(244,239,228,.85)';
    ctx.fillRect(cx2-7, cy2+3, 5, 6);
    ctx.fillRect(cx2+2, cy2+3, 5, 6);

    // 砖砌矮墙（观景台的护栏，实心才撑得住画面）
    var WT = GY - 44;
    ctx.fillStyle = '#D2C9B6';
    ctx.fillRect(SX-6, WT, SW+12, SH);
    ctx.fillStyle = '#BEB4A0';
    ctx.fillRect(SX-6, WT, 72, 8);
    ctx.fillRect(SX+96, WT, 64, 8);
    ctx.fillRect(SX+206, WT, 72, 8);
    ctx.fillRect(SX+324, WT, SW, 8);
    // 砖缝
    ctx.strokeStyle = 'rgba(140,130,112,.35)';
    ctx.lineWidth = 1;
    for (var br=0; br<3; br++){
      var by = WT + 16 + br*13;
      ctx.beginPath(); ctx.moveTo(SX-6, by); ctx.lineTo(SX+SW+6, by); ctx.stroke();
      for (var bc=0; bc<9; bc++){
        var bxx = SX + 14 + bc*48 + (br%2)*24;
        ctx.beginPath(); ctx.moveTo(bxx, by - 13); ctx.lineTo(bxx, by); ctx.stroke();
      }
    }
    // 压顶石
    ctx.fillStyle = '#C9BFAB';
    ctx.fillRect(SX-6, WT - 6, SW+12, 7);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(SX-6, WT - 6, SW+12, 2);

    // 投币望远镜（左边，会随人转）
    var txx = SX + 66, tyy = WT - 6;
    ctx.strokeStyle = '#4A453B'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(txx - 12, tyy); ctx.lineTo(txx, tyy - 52);
    ctx.moveTo(txx + 12, tyy); ctx.lineTo(txx, tyy - 52);
    ctx.stroke();
    ctx.save();
    ctx.translate(txx, tyy - 56);
    ctx.rotate(Math.sin(t*0.35) * 0.16);
    ctx.fillStyle = '#5C574E';
    rr(ctx, -22, -9, 44, 18, 8); ctx.fill();
    ctx.fillStyle = '#8FB0AE';
    ctx.beginPath(); ctx.arc(22, 0, 6, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#C58A2B';
    ctx.fillRect(-14, -6, 5, 12);
    ctx.restore();

    // 盆栽两盆
    var pots = [[SX + 300, WT], [SX + 344, WT]];
    for (var pp=0; pp<pots.length; pp++){
      var px2 = pots[pp][0], py2 = pots[pp][1];
      ctx.fillStyle = '#9C5B3E';
      ctx.beginPath();
      ctx.moveTo(px2 - 11, py2 - 18);
      ctx.lineTo(px2 + 11, py2 - 18);
      ctx.lineTo(px2 + 8, py2);
      ctx.lineTo(px2 - 8, py2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4F6B45';
      for (var lf=0; lf<4; lf++){
        ctx.beginPath();
        ctx.ellipse(px2 + Math.sin(lf*1.9)*8, py2 - 26 - lf*4, 7, 12,
                    Math.sin(t*0.7 + lf + pp)*0.18, 0, Math.PI*2);
        ctx.fill();
      }
    }

    // 长椅
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX + 186, WT - 26, 86, 6);
    ctx.fillRect(SX + 194, WT - 20, 5, 20);
    ctx.fillRect(SX + 260, WT - 20, 5, 20);

    ctx.fillStyle = 'rgba(34,32,28,.4)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('5F 观景平台', SX + 352, SY + 24);
  }

  /* ================= 9F 外廊阳台 ================= */
  function sceneBalcony(t){
    var HZ = SY + 132;
    skyGrad('#E4EBE4', '#CFDEDB', SY, HZ);

    // 对岸楼群
    for (var i=0;i<6;i++){
      var bh = 30 + (i*29 % 44);
      ctx.fillStyle = i % 2 ? '#BCCBC4' : '#C4D1CA';
      ctx.fillRect(SX + 6 + i*72, HZ - bh, 58, bh);
      ctx.fillStyle = 'rgba(244,239,228,.5)';
      for (var wy=0; wy<3; wy++) ctx.fillRect(SX + 14 + i*72, HZ - bh + 10 + wy*13, 30, 3);
    }

    // 江
    ctx.fillStyle = '#C6D8D4';
    ctx.fillRect(SX - 6, HZ, SW + 12, SH);
    ctx.strokeStyle = 'rgba(120,155,150,.45)';
    ctx.lineWidth = 1;
    for (var w=0; w<5; w++){
      var yy = HZ + 12 + w*9;
      ctx.beginPath();
      for (var x=SX-10; x<SX+SW+10; x+=20){
        var off = Math.sin(x*0.05 + t*1.1 + w)*2;
        ctx.moveTo(x, yy);
        ctx.quadraticCurveTo(x+5, yy+off, x+10, yy);
      }
      ctx.stroke();
    }

    // 阳台地面
    var BY = GY - 30;
    ctx.fillStyle = '#C9C0AC';
    ctx.fillRect(SX - 6, BY, SW + 12, SH);

    // 防盗网（细格）
    ctx.strokeStyle = 'rgba(70,66,58,.32)';
    ctx.lineWidth = 1;
    for (var gx=0; gx<12; gx++){
      ctx.beginPath();
      ctx.moveTo(SX + 8 + gx*36, SY + 20); ctx.lineTo(SX + 8 + gx*36, BY);
      ctx.stroke();
    }
    for (var gy=0; gy<9; gy++){
      ctx.beginPath();
      ctx.moveTo(SX - 6, SY + 20 + gy*18); ctx.lineTo(SX + SW + 6, SY + 20 + gy*18);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(70,66,58,.55)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(SX - 6, SY + 20); ctx.lineTo(SX + SW + 6, SY + 20);
    ctx.stroke();

    // 晾衣杆 + 衣物（只占右边，左边留给江景）
    ctx.strokeStyle = '#8B8578';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SX + 214, SY + 44); ctx.lineTo(SX + 424, SY + 44);
    ctx.stroke();

    // 床单
    var sway1 = Math.sin(t*0.9) * 2.4;
    ctx.fillStyle = '#EDE6D2';
    ctx.beginPath();
    ctx.moveTo(SX + 224, SY + 46);
    ctx.lineTo(SX + 302, SY + 46);
    ctx.lineTo(SX + 300 + sway1, SY + 140);
    ctx.quadraticCurveTo(SX + 262 + sway1, SY + 150, SX + 224 + sway1, SY + 138);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(150,142,122,.4)'; ctx.lineWidth = 1; ctx.stroke();

    // 两件衣服
    var sway2 = Math.sin(t*1.2 + 1.1) * 2.0;
    ctx.fillStyle = '#B23A48';
    ctx.beginPath();
    ctx.moveTo(SX + 314, SY + 46);
    ctx.lineTo(SX + 356, SY + 46);
    ctx.lineTo(SX + 352 + sway2, SY + 112);
    ctx.lineTo(SX + 318 + sway2, SY + 112);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(240,217,138,.85)';
    ctx.fillRect(SX + 330, SY + 64, 10, 10);

    var sway3 = Math.sin(t*1.05 + 2.4) * 2.2;
    ctx.fillStyle = '#2E4A3F';
    ctx.beginPath();
    ctx.moveTo(SX + 366, SY + 46);
    ctx.lineTo(SX + 404, SY + 46);
    ctx.lineTo(SX + 400 + sway3, SY + 122);
    ctx.lineTo(SX + 370 + sway3, SY + 122);
    ctx.closePath(); ctx.fill();

    // 衣架钩
    ctx.strokeStyle = '#8B8578'; ctx.lineWidth = 1.4;
    for (var hk=0; hk<3; hk++){
      var hx = SX + 240 + hk*70;
      ctx.beginPath();
      ctx.moveTo(hx, SY + 44); ctx.lineTo(hx, SY + 40);
      ctx.stroke();
    }

    // 地上的花盆一排
    for (var pt=0; pt<3; pt++){
      var px3 = SX + 24 + pt*40, py3 = BY + 2;
      ctx.fillStyle = pt % 2 ? '#9C5B3E' : '#8A5038';
      ctx.beginPath();
      ctx.moveTo(px3 - 12, py3 - 20);
      ctx.lineTo(px3 + 12, py3 - 20);
      ctx.lineTo(px3 + 9, py3);
      ctx.lineTo(px3 - 9, py3);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4F6B45';
      for (var lf2=0; lf2<5; lf2++){
        ctx.beginPath();
        ctx.ellipse(px3 + Math.sin(lf2*1.8)*9, py3 - 30 - lf2*4, 7, 13,
                    Math.sin(t*0.8 + lf2 + pt)*0.2, 0, Math.PI*2);
        ctx.fill();
      }
    }

    // 矮凳 + 洗衣盆
    ctx.fillStyle = '#A8845C';
    ctx.fillRect(SX + 156, BY - 26, 40, 5);
    ctx.fillRect(SX + 162, BY - 21, 5, 21);
    ctx.fillRect(SX + 186, BY - 21, 5, 21);
    ctx.fillStyle = '#D8D2C4';
    ctx.beginPath(); ctx.ellipse(SX + 196, BY - 6, 15, 7, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(160,190,190,.75)';
    ctx.beginPath(); ctx.ellipse(SX + 196, BY - 7, 11, 5, 0, 0, Math.PI*2); ctx.fill();

    // 栏杆
    ctx.strokeStyle = '#4A453B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(SX - 6, BY + 8); ctx.lineTo(SX + SW + 6, BY + 8);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    for (var rr2=0; rr2<14; rr2++){
      ctx.beginPath();
      ctx.moveTo(SX + 4 + rr2*32, BY + 8); ctx.lineTo(SX + 4 + rr2*32, BY + 40);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(34,32,28,.4)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('9F 外廊阳台', SX + 350, SY + 16);
  }

  function sceneTea(t){
    // 墙
    ctx.fillStyle = '#EFE3CE';
    ctx.fillRect(SX-4, SY-4, SW+8, SH+8);
    // 木梁
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX-4, SY-4, SW+8, 22);
    ctx.fillStyle = '#7A5D3E';
    ctx.fillRect(SX-4, SY+18, SW+8, 4);
    for (var bm=0;bm<5;bm++) ctx.fillRect(SX+20+bm*96, SY-4, 10, 22);

    // 右侧窗格（外面是绿）
    var wx0 = SX+SW-132, wy0 = SY+44, ww = 108, wh = 108;
    ctx.fillStyle = '#9FBF9E';
    ctx.fillRect(wx0, wy0, ww, wh);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(wx0, wy0+wh-24, ww, 24);
    ctx.strokeStyle = '#6E5136'; ctx.lineWidth = 3;
    ctx.strokeRect(wx0, wy0, ww, wh);
    ctx.lineWidth = 1.6;
    for (var gx=1; gx<3; gx++){
      ctx.beginPath(); ctx.moveTo(wx0+gx*ww/3, wy0); ctx.lineTo(wx0+gx*ww/3, wy0+wh); ctx.stroke();
    }
    for (var gy=1; gy<3; gy++){
      ctx.beginPath(); ctx.moveTo(wx0, wy0+gy*wh/3); ctx.lineTo(wx0+ww, wy0+gy*wh/3); ctx.stroke();
    }

    // 匾额
    ctx.fillStyle = '#5C574E';
    rr(ctx, SX+30, SY+48, 96, 32, 3); ctx.fill();
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 16px ' + FONT;
    ctx.fillText('老 茶 馆', SX+42, SY+70);

    // 对联
    ctx.fillStyle = '#C0492B';
    ctx.fillRect(SX+142, SY+44, 20, 150);
    ctx.fillStyle = '#F4EFE4';
    ctx.font = '600 11px ' + FONT;
    var dui = '一壶沱茶坐半天';
    for (var d=0; d<dui.length; d++) ctx.fillText(dui.charAt(d), SX+147, SY+62+d*12.4);

    // 灯
    var glow = ctx.createRadialGradient(SX+176, SY+40, 4, SX+176, SY+40, 66);
    glow.addColorStop(0, 'rgba(240,217,138,.6)');
    glow.addColorStop(1, 'rgba(240,217,138,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(SX+176, SY+40, 66, 0, Math.PI*2); ctx.fill();

    // 鸟笼
    var sway = Math.sin(t*0.9)*3;
    ctx.strokeStyle = 'rgba(110,106,94,.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(SX+250, SY+22); ctx.lineTo(SX+250+sway, SY+40); ctx.stroke();
    ctx.strokeStyle = '#8A6B4A'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(SX+250+sway, SY+52, 13, 0, Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(SX+250+sway, SY+38); ctx.lineTo(SX+250+sway, SY+66); ctx.stroke();

    // 地板
    ctx.fillStyle = '#CDB894';
    ctx.fillRect(SX-4, GY-6, SW+8, SH);
    ctx.strokeStyle = 'rgba(110,81,54,.35)'; ctx.lineWidth = 1;
    for (var fl2=0; fl2<4; fl2++){
      ctx.beginPath(); ctx.moveTo(SX-4, GY+6+fl2*9); ctx.lineTo(SX+SW+4, GY+6+fl2*9); ctx.stroke();
    }

    // 方桌 + 盖碗 + 竹椅
    for (var i=0;i<2;i++){
      var tx = SX + 44 + i*188;
      // 桌腿
      ctx.fillStyle = '#8A6B4A';
      ctx.fillRect(tx+10, GY-16, 6, 24);
      ctx.fillRect(tx+72, GY-16, 6, 24);
      // 桌面
      ctx.fillStyle = '#A07E56';
      ctx.fillRect(tx-4, GY-26, 96, 12);
      ctx.fillStyle = '#8A6B4A';
      ctx.fillRect(tx-4, GY-16, 96, 3);
      // 盖碗
      ctx.fillStyle = '#F4EFE4';
      rr(ctx, tx+30, GY-40, 22, 13, 4); ctx.fill();
      ctx.fillStyle = '#DED6C4';
      rr(ctx, tx+32, GY-44, 18, 5, 2); ctx.fill();
      // 热气
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6;
      for (var s2=0;s2<3;s2++){
        var ph2 = (t*0.85 + s2*0.6 + i) % 2;
        ctx.globalAlpha = 1 - ph2/2;
        ctx.beginPath();
        ctx.moveTo(tx+37+s2*5, GY-46);
        ctx.quadraticCurveTo(tx+32+s2*5, GY-62-ph2*8, tx+40+s2*5, GY-76-ph2*12);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 竹椅（左右各一）
      ctx.strokeStyle = '#A8845C'; ctx.lineWidth = 2.2;
      for (var ch=0; ch<2; ch++){
        var chx = tx - 22 + ch*(120);
        ctx.beginPath();
        ctx.moveTo(chx, GY-8); ctx.lineTo(chx, GY-34);
        ctx.lineTo(chx+16, GY-34);
        ctx.moveTo(chx+4, GY-34); ctx.lineTo(chx+4, GY-8);
        ctx.moveTo(chx+12, GY-34); ctx.lineTo(chx+12, GY-8);
        ctx.stroke();
      }
    }
  }

  /* ---------- 通用：一栋临街铺面 ---------- */
  function facade(x, baseY, w, h, o){
    o = o || {};
    var wall = o.wall || '#D9CDB4';
    var win  = o.win  || '#93A8A4';

    ctx.fillStyle = wall;
    ctx.fillRect(x, baseY - h, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.15)';
    ctx.fillRect(x, baseY - h, w, 3);

    // 砖缝
    ctx.strokeStyle = 'rgba(90,74,54,.08)';
    ctx.lineWidth = 1;
    for (var bl=1; bl*13 < h; bl++){
      ctx.beginPath();
      ctx.moveTo(x, baseY - h + bl*13); ctx.lineTo(x + w, baseY - h + bl*13);
      ctx.stroke();
    }

    // 招牌
    var sy0 = baseY - h + 5;
    if (o.sign){
      var bw2 = Math.min(w - 14, o.sign.length * 11 + 18);
      ctx.fillStyle = o.signBg || '#22201C';
      rr(ctx, x + (w - bw2)/2, sy0, bw2, 16, 2); ctx.fill();
      ctx.fillStyle = o.signColor || '#F0D98A';
      ctx.font = '600 10px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText(o.sign, x + w/2, sy0 + 12);
      ctx.textAlign = 'left';
    }

    // 窗
    var cols = Math.max(1, Math.floor((w - 12) / 23));
    var cwp = (w - 12) / cols;
    for (var ry = sy0 + 22; ry + 19 < baseY - 6; ry += 25){
      for (var c2=0; c2<cols; c2++){
        var wx1 = x + 6 + c2*cwp;
        var ww2 = cwp - 7;
        var lit = o.lit && ((c2 + Math.floor(ry/25)) % 3 === 1);
        ctx.fillStyle = lit ? 'rgba(242,214,140,.92)' : win;
        ctx.fillRect(wx1, ry, ww2, 17);
        ctx.strokeStyle = 'rgba(40,36,30,.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(wx1, ry, ww2, 17);
        ctx.beginPath();
        ctx.moveTo(wx1 + ww2/2, ry); ctx.lineTo(wx1 + ww2/2, ry + 17);
        ctx.stroke();
      }
    }

    // 空调外机
    if (o.ac !== false && h > 72){
      ctx.fillStyle = '#B3AC9A';
      ctx.fillRect(x + w - 19, baseY - h + 26, 13, 9);
      ctx.strokeStyle = 'rgba(40,36,30,.26)';
      ctx.strokeRect(x + w - 19, baseY - h + 26, 13, 9);
      ctx.beginPath();
      ctx.moveTo(x + w - 19, baseY - h + 36); ctx.lineTo(x + w - 6, baseY - h + 36);
      ctx.stroke();
    }

    // 雨棚
    if (o.awning){
      ctx.fillStyle = o.awning;
      ctx.beginPath();
      ctx.moveTo(x - 5, baseY - 19);
      ctx.lineTo(x + w + 5, baseY - 19);
      ctx.lineTo(x + w + 1, baseY - 32);
      ctx.lineTo(x - 1, baseY - 32);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.26)';
      ctx.fillRect(x - 1, baseY - 32, w + 2, 3);
    }

    // 卷帘门
    if (o.shutter){
      ctx.fillStyle = o.shutter;
      ctx.fillRect(x + 8, baseY - 42, w - 16, 42);
      ctx.strokeStyle = 'rgba(40,36,30,.16)';
      ctx.lineWidth = 1;
      for (var sl=1; sl<9; sl++){
        ctx.beginPath();
        ctx.moveTo(x + 8, baseY - 42 + sl*5); ctx.lineTo(x + w - 8, baseY - 42 + sl*5);
        ctx.stroke();
      }
    }
  }

  /* ================= 2F 老街小吃 ================= */
  function sceneFood(t){
    var HZ = GY - 48;
    skyGrad('#F7EEDA', '#EADBBD', SY, HZ);

    facade(SX + 2,   HZ, 112, 150, {wall:'#D9CBAE', sign:'老街小吃', signBg:'#8C3A22'});
    facade(SX + 118, HZ, 100, 122, {wall:'#D0C1A3'});
    facade(SX + 222, HZ, 116, 170, {wall:'#DFD3BA', sign:'茶铺', signBg:'#2E4A3F'});
    facade(SX + 342, HZ,  88, 134, {wall:'#C9BB9D', shutter:'#A29B8A'});

    // 街面
    ctx.fillStyle = '#D7CBB2';
    ctx.fillRect(SX - 4, HZ, SW + 8, SH);
    ctx.fillStyle = '#C7BA9E';
    ctx.fillRect(SX - 4, HZ, SW + 8, 3);
    ctx.strokeStyle = 'rgba(120,104,80,.18)';
    ctx.lineWidth = 1;
    for (var tl = 0; tl < 4; tl++){
      ctx.beginPath();
      ctx.moveTo(SX - 4, HZ + 16 + tl*13); ctx.lineTo(SX + SW + 4, HZ + 16 + tl*13);
      ctx.stroke();
    }

    // 前景面摊
    var tx = SX + 16, ty = GY + 8;
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(tx, ty - 40, 124, 8);
    ctx.fillRect(tx + 6, ty - 32, 6, 32);
    ctx.fillRect(tx + 112, ty - 32, 6, 32);
    // 立柱 + 雨棚（抬到 80cm 高，才像个摊子）
    ctx.fillStyle = '#6E5136';
    ctx.fillRect(tx + 2, ty - 104, 5, 66);
    ctx.fillRect(tx + 117, ty - 104, 5, 66);
    for (var i=0;i<5;i++){
      ctx.fillStyle = i % 2 ? '#C0492B' : '#F4EFE4';
      ctx.beginPath();
      ctx.moveTo(tx - 8 + i*27, ty - 104);
      ctx.lineTo(tx + 20 + i*27, ty - 104);
      ctx.lineTo(tx + 25 + i*27, ty - 122);
      ctx.lineTo(tx - 3 + i*27, ty - 122);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,.10)';
    ctx.fillRect(tx - 4, ty - 104, 132, 4);
    // 锅 + 蒸汽
    ctx.fillStyle = '#5C574E';
    ctx.beginPath(); ctx.ellipse(tx + 54, ty - 40, 26, 7, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#7C7568';
    ctx.beginPath(); ctx.ellipse(tx + 54, ty - 41, 22, 5, 0, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 1.6;
    for (var s1=0;s1<4;s1++){
      var ph1 = (t*0.85 + s1*0.55) % 2;
      ctx.globalAlpha = 1 - ph1/2;
      ctx.beginPath();
      ctx.moveTo(tx + 34 + s1*15, ty - 46);
      ctx.quadraticCurveTo(tx + 28 + s1*15, ty - 62 - ph1*7, tx + 38 + s1*15, ty - 76 - ph1*9);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 台面上的暖壶与调料罐
    ctx.fillStyle = '#C0492B';
    rr(ctx, tx + 92, ty - 60, 13, 20, 3); ctx.fill();
    ctx.fillStyle = '#F4EFE4';
    ctx.fillRect(tx + 95, ty - 64, 7, 5);
    ctx.fillStyle = '#7A6E5A';
    ctx.fillRect(tx + 110, ty - 50, 9, 10);
    ctx.fillRect(tx + 110, ty - 50, 9, 2);

    // 地上的两只竹筐
    for (var cr=0; cr<2; cr++){
      var crx = tx + 130 + cr*26, cry = ty - 20;
      ctx.fillStyle = '#BFA46F';
      ctx.beginPath();
      ctx.moveTo(crx, cry);
      ctx.lineTo(crx + 22, cry);
      ctx.lineTo(crx + 18, cry + 18);
      ctx.lineTo(crx + 4, cry + 18);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(110,86,52,.5)'; ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(crx + 2, cry + 8); ctx.lineTo(crx + 20, cry + 8);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(34,32,28,.42)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('2F 老街小吃', SX + 340, SY + 24);
  }

  /* ================= 3F 夜市摊（夜） ================= */
  function sceneNight(t){
    var HZ = GY - 48;
    skyGrad('#332F29', '#4A443A', SY, HZ);

    facade(SX + 2,   HZ, 108, 148, {wall:'#5E574A', win:'#4A4638', lit:true, sign:'夜市', signBg:'#8C3A22'});
    facade(SX + 114, HZ,  98, 124, {wall:'#575041', win:'#474334', lit:true});
    facade(SX + 216, HZ, 114, 168, {wall:'#635B4C', win:'#4A4638', lit:true, sign:'串串', signBg:'#2E4A3F'});
    facade(SX + 334, HZ,  96, 136, {wall:'#565040', win:'#474334', lit:true});

    // 街面（夜色 + 反光）
    ctx.fillStyle = '#413C33';
    ctx.fillRect(SX - 4, HZ, SW + 8, SH);
    ctx.fillStyle = 'rgba(240,217,138,.10)';
    ctx.fillRect(SX - 4, HZ, SW + 8, 2);

    // 灯笼串
    ctx.strokeStyle = 'rgba(90,80,64,.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SX - 6, SY + 92);
    ctx.quadraticCurveTo(SX + SW/2, SY + 118, SX + SW + 6, SY + 92);
    ctx.stroke();
    for (var i=0;i<7;i++){
      var u = i / 6;
      var lx = SX - 6 + u * (SW + 12);
      var ly = SY + 92 + Math.sin(u * Math.PI) * 26;
      var sway = Math.sin(t*1.1 + i*0.6) * 3;
      ctx.strokeStyle = 'rgba(90,80,64,.7)';
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + sway, ly + 12); ctx.stroke();
      var glow = ctx.createRadialGradient(lx + sway, ly + 24, 2, lx + sway, ly + 24, 26);
      glow.addColorStop(0, 'rgba(240,180,110,.42)');
      glow.addColorStop(1, 'rgba(240,180,110,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(lx + sway, ly + 24, 26, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = i % 2 ? '#C0492B' : '#D4682F';
      ctx.beginPath(); ctx.ellipse(lx + sway, ly + 24, 9, 11, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = 'rgba(255,222,150,.85)';
      ctx.beginPath(); ctx.ellipse(lx + sway, ly + 24, 4, 6, 0, 0, Math.PI*2); ctx.fill();
    }

    // 两个夜摊（左右压边，中间留人走）
    var stalls = [[SX + 6, '#8A5A3C'], [SX + SW - 128, '#7A5A48']];
    for (var k=0;k<stalls.length;k++){
      var sx0 = stalls[k][0], sy0 = GY + 6;
      ctx.fillStyle = '#6B5F4A';
      ctx.fillRect(sx0, sy0 - 42, 118, 30);
      ctx.beginPath();
      ctx.moveTo(sx0 - 8, sy0 - 42);
      ctx.lineTo(sx0 + 126, sy0 - 42);
      ctx.lineTo(sx0 + 116, sy0 - 62);
      ctx.lineTo(sx0 + 2, sy0 - 62);
      ctx.closePath();
      ctx.fillStyle = stalls[k][1];
      ctx.fill();
      // 摊上的灯
      ctx.fillStyle = 'rgba(255,214,140,.85)';
      ctx.beginPath(); ctx.arc(sx0 + 59, sy0 - 66, 5, 0, Math.PI*2); ctx.fill();
      var g2 = ctx.createRadialGradient(sx0 + 59, sy0 - 66, 2, sx0 + 59, sy0 - 66, 46);
      g2.addColorStop(0, 'rgba(255,206,130,.34)');
      g2.addColorStop(1, 'rgba(255,206,130,0)');
      ctx.fillStyle = g2;
      ctx.beginPath(); ctx.arc(sx0 + 59, sy0 - 66, 46, 0, Math.PI*2); ctx.fill();
      // 蒸汽
      ctx.strokeStyle = 'rgba(255,255,255,.32)';
      ctx.lineWidth = 1.6;
      for (var s3=0;s3<3;s3++){
        var ph3 = (t*0.8 + s3*0.6 + k) % 2;
        ctx.globalAlpha = (1 - ph3/2) * 0.9;
        ctx.beginPath();
        ctx.moveTo(sx0 + 34 + s3*20, sy0 - 66);
        ctx.quadraticCurveTo(sx0 + 30 + s3*20, sy0 - 82 - ph3*6, sx0 + 40 + s3*20, sy0 - 96 - ph3*8);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = 'rgba(255,236,200,.4)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('3F 夜市摊', SX + 16, SY + 24);
  }

  /* ================= 7F 江景客栈 ================= */
  function sceneInn(t){
    // 木板墙
    ctx.fillStyle = '#C9A87C';
    ctx.fillRect(SX - 4, SY - 4, SW + 8, SH + 8);
    ctx.strokeStyle = 'rgba(110,81,54,.18)';
    ctx.lineWidth = 1;
    for (var pl=0; pl<26; pl++){
      ctx.beginPath();
      ctx.moveTo(SX - 4, SY + pl*12); ctx.lineTo(SX + SW + 4, SY + pl*12);
      ctx.stroke();
    }
    // 横梁
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX - 4, SY - 4, SW + 8, 16);
    ctx.fillRect(SX - 4, SY + 108, SW + 8, 7);

    // 两扇格子窗（窗外是江）
    for (var w=0; w<2; w++){
      var wx0 = SX + 26 + w*126, wy0 = SY + 28, ww = 96, wh = 72;
      ctx.fillStyle = '#BFD8D2';
      ctx.fillRect(wx0, wy0, ww, wh);
      // 窗外对岸
      ctx.fillStyle = '#9FB7B2';
      for (var b=0;b<4;b++) ctx.fillRect(wx0 + 6 + b*24, wy0 + 30 - (b%2)*8, 16, 42);
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(wx0, wy0 + wh - 16, ww, 16);
      // 窗棂
      ctx.strokeStyle = '#6E5136';
      ctx.lineWidth = 3;
      ctx.strokeRect(wx0, wy0, ww, wh);
      ctx.lineWidth = 1.4;
      for (var gx=1; gx<4; gx++){
        ctx.beginPath(); ctx.moveTo(wx0+gx*ww/4, wy0); ctx.lineTo(wx0+gx*ww/4, wy0+wh); ctx.stroke();
      }
      for (var gy=1; gy<3; gy++){
        ctx.beginPath(); ctx.moveTo(wx0, wy0+gy*wh/3); ctx.lineTo(wx0+ww, wy0+gy*wh/3); ctx.stroke();
      }
    }

    // 匾额「江景客栈」
    ctx.fillStyle = '#5C4632';
    rr(ctx, SX + 288, SY + 26, 106, 34, 3); ctx.fill();
    ctx.strokeStyle = '#F0D98A'; ctx.lineWidth = 1.4;
    rr(ctx, SX + 291, SY + 29, 100, 28, 2); ctx.stroke();
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 15px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('江景客栈', SX + 341, SY + 49);
    ctx.textAlign = 'left';

    // 红灯笼一对
    for (var L=0; L<2; L++){
      var lx = SX + 276 + L*112;
      var sway = Math.sin(t*1.0 + L*1.3) * 2.5;
      ctx.strokeStyle = 'rgba(110,81,54,.7)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(lx, SY + 60); ctx.lineTo(lx + sway, SY + 76); ctx.stroke();
      ctx.fillStyle = '#C0492B';
      ctx.beginPath(); ctx.ellipse(lx + sway, SY + 87, 10, 12, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = 'rgba(255,206,130,.7)';
      ctx.beginPath(); ctx.ellipse(lx + sway, SY + 87, 4, 6, 0, 0, Math.PI*2); ctx.fill();
    }

    // 地板
    ctx.fillStyle = '#9C7A52';
    ctx.fillRect(SX - 4, GY - 4, SW + 8, SH);
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX - 4, GY - 4, SW + 8, 3);

    // 柜台
    ctx.fillStyle = '#7A5D3E';
    ctx.fillRect(SX + 20, GY - 52, 150, 50);
    ctx.fillStyle = '#8F6E4A';
    ctx.fillRect(SX + 14, GY - 58, 162, 8);
    ctx.strokeStyle = 'rgba(60,44,30,.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(SX + 20, GY - 52, 150, 50);
    // 账本 + 算盘
    ctx.fillStyle = '#F4EFE4';
    ctx.fillRect(SX + 34, GY - 68, 26, 10);
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX + 74, GY - 68, 42, 10);
    ctx.strokeStyle = '#C9A87C';
    for (var ab=0; ab<4; ab++){
      ctx.beginPath(); ctx.moveTo(SX + 76 + ab*10, GY - 67); ctx.lineTo(SX + 76 + ab*10, GY - 59); ctx.stroke();
    }

    // 钥匙墙（木框 + 挂钩）
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX + 24, SY + 120, 152, 46);
    ctx.fillStyle = '#B08A5E';
    ctx.fillRect(SX + 28, SY + 124, 144, 38);
    for (var kr=0; kr<2; kr++){
      for (var kc=0; kc<6; kc++){
        var kx = SX + 34 + kc*24, ky = SY + 127 + kr*19;
        ctx.fillStyle = 'rgba(60,44,30,.4)';
        ctx.fillRect(kx + 4, ky, 2, 4);
        ctx.fillStyle = (kr*6+kc) % 3 === 0 ? '#C0492B' : '#E2D3AE';
        ctx.fillRect(kx, ky + 4, 10, 11);
        ctx.fillStyle = 'rgba(60,44,30,.35)';
        ctx.fillRect(kx + 4, ky + 15, 2, 3);
      }
    }

    // 长条凳 + 茶壶（凳脚落在地面上）
    ctx.fillStyle = '#7A5D3E';
    ctx.fillRect(SX + 214, GY - 44, 96, 7);
    ctx.fillRect(SX + 222, GY - 37, 6, 33);
    ctx.fillRect(SX + 296, GY - 37, 6, 33);
    ctx.fillStyle = '#D8C79E';
    ctx.beginPath(); ctx.ellipse(SX + 256, GY - 51, 9, 7, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillRect(SX + 263, GY - 56, 9, 3);
    ctx.beginPath(); ctx.arc(SX + 272, GY - 50, 2.6, 0, Math.PI*2); ctx.fill();

    // 盆栽
    ctx.fillStyle = '#8A4A32';
    ctx.fillRect(SX + SW - 56, GY - 30, 26, 28);
    ctx.fillStyle = '#4F6B45';
    for (var pf=0; pf<5; pf++){
      ctx.beginPath();
      ctx.ellipse(SX + SW - 43 + Math.sin(pf*1.7)*11, GY - 44 - pf*6, 7, 12,
                  Math.sin(t*0.6 + pf)*0.2, 0, Math.PI*2);
      ctx.fill();
    }

    // 门槛
    ctx.fillStyle = '#6E5136';
    ctx.fillRect(SX - 4, GY + 30, SW + 8, 10);
  }

  /* ================= 8F 民俗街 ================= */
  function sceneMarket(t){
    var HZ = GY - 46;
    skyGrad('#F2E7D2', '#E5D6B8', SY, HZ);

    // 牌坊后面的背街（不然中间是一块空的）
    ctx.fillStyle = '#D8CBB0';
    ctx.fillRect(SX + 96, HZ - 104, 222, 104);
    for (var bh2=0; bh2<3; bh2++){
      var bx2 = SX + 100 + bh2*76;
      ctx.fillStyle = bh2 % 2 ? '#C9B99A' : '#D2C3A6';
      ctx.fillRect(bx2, HZ - 96, 68, 96);
      ctx.fillStyle = '#8E7C5E';
      ctx.beginPath();
      ctx.moveTo(bx2 - 6, HZ - 96); ctx.lineTo(bx2 + 74, HZ - 96);
      ctx.lineTo(bx2 + 62, HZ - 108); ctx.lineTo(bx2 + 6, HZ - 108);
      ctx.closePath(); ctx.fill();
      // 门洞
      ctx.fillStyle = 'rgba(60,48,34,.55)';
      ctx.fillRect(bx2 + 22, HZ - 52, 24, 52);
      // 窗
      ctx.fillStyle = '#9FB2AC';
      ctx.fillRect(bx2 + 10, HZ - 78, 14, 14);
      ctx.fillRect(bx2 + 44, HZ - 78, 14, 14);
    }
    // 挂布幌子
    for (var bn=0; bn<3; bn++){
      var bnx = SX + 118 + bn*70;
      ctx.fillStyle = bn % 2 ? '#B23A48' : '#2E4A3F';
      ctx.fillRect(bnx, HZ - 92, 14, 54);
      ctx.fillStyle = 'rgba(240,217,138,.8)';
      ctx.fillRect(bnx + 4, HZ - 86, 6, 6);
      ctx.fillRect(bnx + 4, HZ - 74, 6, 6);
      ctx.fillRect(bnx + 4, HZ - 62, 6, 6);
    }

    // 木牌坊
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(SX + 92, SY + 34, 12, 176);
    ctx.fillRect(SX + 310, SY + 34, 12, 176);
    ctx.fillStyle = '#5C4632';
    ctx.fillRect(SX + 66, SY + 22, 282, 16);
    ctx.fillStyle = '#7A5D3E';
    ctx.beginPath();
    ctx.moveTo(SX + 58, SY + 22);
    ctx.lineTo(SX + 356, SY + 22);
    ctx.lineTo(SX + 336, SY + 6);
    ctx.lineTo(SX + 78, SY + 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('民 俗 街', SX + 207, SY + 35);
    ctx.textAlign = 'left';

    // 两侧铺面
    facade(SX + 2, HZ, 86, 108, {wall:'#C9B79A', sign:'竹编', signBg:'#5C4632'});
    facade(SX + 342, HZ, 88, 124, {wall:'#C4B294', sign:'蜀绣', signBg:'#8C3A22'});

    // 蜀绣门帘（左）
    var cx0 = SX + 108, cy0 = SY + 56;
    ctx.fillStyle = '#B23A48';
    ctx.fillRect(cx0, cy0, 62, 92);
    ctx.fillStyle = 'rgba(240,217,138,.85)';
    ctx.beginPath(); ctx.arc(cx0 + 31, cy0 + 30, 12, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = '#F0D98A'; ctx.lineWidth = 1.4;
    for (var st=0; st<3; st++){
      ctx.beginPath();
      ctx.moveTo(cx0 + 12, cy0 + 54 + st*13);
      ctx.quadraticCurveTo(cx0 + 31, cy0 + 60 + st*13, cx0 + 50, cy0 + 54 + st*13);
      ctx.stroke();
    }
    // 帘子下的流苏
    ctx.strokeStyle = '#F0D98A';
    for (var ts=0; ts<7; ts++){
      var tsx = cx0 + 6 + ts*8;
      var sy2 = Math.sin(t*1.4 + ts*0.5) * 1.6;
      ctx.beginPath(); ctx.moveTo(tsx, cy0 + 92); ctx.lineTo(tsx + sy2, cy0 + 102); ctx.stroke();
    }

    // 铜梁龙灯（右，摇头）
    var dx0 = SX + 300, dy0 = SY + 110;
    var nod = Math.sin(t*1.1) * 0.10;
    ctx.save();
    ctx.translate(dx0, dy0);
    ctx.rotate(nod);
    ctx.fillStyle = '#C0492B';
    ctx.beginPath();
    ctx.moveTo(-46, 0);
    ctx.quadraticCurveTo(-20, -30, 18, -22);
    ctx.quadraticCurveTo(52, -14, 50, 8);
    ctx.quadraticCurveTo(30, 22, 0, 18);
    ctx.quadraticCurveTo(-28, 14, -46, 0);
    ctx.closePath(); ctx.fill();
    // 鳞
    ctx.strokeStyle = 'rgba(240,217,138,.75)'; ctx.lineWidth = 1.2;
    for (var sc=0; sc<4; sc++){
      ctx.beginPath();
      ctx.arc(-22 + sc*16, 6, 9, Math.PI*1.05, Math.PI*1.95);
      ctx.stroke();
    }
    // 角 + 眼
    ctx.strokeStyle = '#F0D98A'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(34, -20); ctx.lineTo(44, -34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20, -22); ctx.lineTo(24, -36); ctx.stroke();
    ctx.fillStyle = '#F0D98A';
    ctx.beginPath(); ctx.arc(28, -8, 4.5, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#22201C';
    ctx.beginPath(); ctx.arc(28, -8, 2, 0, Math.PI*2); ctx.fill();
    ctx.restore();

    // 街面
    ctx.fillStyle = '#D5C8AE';
    ctx.fillRect(SX - 4, HZ, SW + 8, SH);
    ctx.fillStyle = '#C3B69B';
    ctx.fillRect(SX - 4, HZ, SW + 8, 3);
    ctx.strokeStyle = 'rgba(120,104,80,.16)';
    ctx.lineWidth = 1;
    for (var tl2=0; tl2<4; tl2++){
      ctx.beginPath();
      ctx.moveTo(SX - 4, HZ + 18 + tl2*14); ctx.lineTo(SX + SW + 4, HZ + 18 + tl2*14);
      ctx.stroke();
    }

    // 手作摊
    var mx = SX + 138, my = GY + 8;
    ctx.fillStyle = '#8A6B4A';
    ctx.fillRect(mx, my - 34, 116, 8);
    ctx.fillRect(mx + 6, my - 26, 6, 26);
    ctx.fillRect(mx + 104, my - 26, 6, 26);
    // 竹篮与绣片
    for (var bb=0; bb<3; bb++){
      ctx.fillStyle = '#BFA46F';
      ctx.beginPath();
      ctx.ellipse(mx + 22 + bb*34, my - 38, 13, 6, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,96,58,.6)'; ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#B23A48';
    ctx.fillRect(mx + 30, my - 56, 22, 14);
    ctx.strokeStyle = '#F0D98A'; ctx.lineWidth = 1;
    ctx.strokeRect(mx + 30, my - 56, 22, 14);

    ctx.fillStyle = 'rgba(34,32,28,.42)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('8F 民俗街', SX + 336, SY + 22);
  }

  /* ================= 10F 电梯机房 ================= */
  function sceneMachine(t){
    ctx.fillStyle = '#D6D0C0';
    ctx.fillRect(SX - 4, SY - 4, SW + 8, SH + 8);
    // 墙裙
    ctx.fillStyle = '#C4BDA9';
    ctx.fillRect(SX - 4, GY - 46, SW + 8, 52);
    ctx.strokeStyle = 'rgba(90,86,74,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SX - 4, GY - 46); ctx.lineTo(SX + SW + 4, GY - 46);
    ctx.stroke();

    // 缆绳
    ctx.strokeStyle = '#8B8578';
    ctx.lineWidth = 2;
    for (var i=0;i<4;i++){
      ctx.beginPath();
      ctx.moveTo(SX + 244 + i*13, SY - 4); ctx.lineTo(SX + 244 + i*13, GY - 46);
      ctx.stroke();
    }

    // 齿轮
    function gear(cx, cy, r, teeth, rot, col){
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.fillStyle = col || '#9A9384';
      for (var k=0;k<teeth;k++){
        ctx.save();
        ctx.rotate(k*Math.PI*2/teeth);
        ctx.fillRect(-3.2, -r-5, 6.4, 9);
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#D6D0C0';
      ctx.beginPath(); ctx.arc(0,0,r*0.34,0,Math.PI*2); ctx.fill();
      ctx.strokeStyle = 'rgba(60,56,46,.28)';
      ctx.lineWidth = 1;
      for (var sp=0; sp<4; sp++){
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.lineTo(Math.cos(sp*Math.PI/2)*r*0.9, Math.sin(sp*Math.PI/2)*r*0.9);
        ctx.stroke();
      }
      ctx.restore();
    }
    gear(SX + 96,  SY + 132, 44, 12,  t*0.7,  '#9A9384');
    gear(SX + 118, SY + 196, 28, 10, -t*1.15, '#8B8476');

    // 墙面分缝
    ctx.strokeStyle = 'rgba(90,86,74,.16)';
    ctx.lineWidth = 1;
    for (var vj=1; vj<5; vj++){
      ctx.beginPath();
      ctx.moveTo(SX + vj*86, SY + 8); ctx.lineTo(SX + vj*86, GY - 46);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(SX - 4, SY + 62); ctx.lineTo(SX + SW + 4, SY + 62);
    ctx.stroke();

    // 顶部走线管
    ctx.strokeStyle = '#A39C8C';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(SX - 4, SY + 26); ctx.lineTo(SX + 236, SY + 26);
    ctx.lineTo(SX + 236, SY + 62);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,56,46,.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SX - 4, SY + 28); ctx.lineTo(SX + 234, SY + 28); ctx.stroke();

    // 爬梯
    ctx.strokeStyle = '#8B8578';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SX + 300, SY + 62); ctx.lineTo(SX + 300, GY - 46);
    ctx.moveTo(SX + 324, SY + 62); ctx.lineTo(SX + 324, GY - 46);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    for (var rl=0; rl<8; rl++){
      ctx.beginPath();
      ctx.moveTo(SX + 300, SY + 74 + rl*20); ctx.lineTo(SX + 324, SY + 74 + rl*20);
      ctx.stroke();
    }

    // 曳引机
    ctx.fillStyle = '#6E6A5E';
    rr(ctx, SX + 140, SY + 86, 104, 68, 5); ctx.fill();
    ctx.fillStyle = '#8B8578';
    rr(ctx, SX + 148, SY + 92, 88, 26, 4); ctx.fill();
    ctx.fillStyle = 'rgba(240,217,138,.8)';
    ctx.fillRect(SX + 156, SY + 126, 72, 7);
    // 转轴
    ctx.fillStyle = '#9A9384';
    ctx.beginPath(); ctx.arc(SX + 250, SY + 120, 11, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = 'rgba(40,36,30,.4)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(SX + 250 + Math.cos(-t*3)*8, SY + 120 + Math.sin(-t*3)*8);
    ctx.lineTo(SX + 250 - Math.cos(-t*3)*8, SY + 120 - Math.sin(-t*3)*8);
    ctx.stroke();

    // 警示牌
    ctx.fillStyle = '#D9A21B';
    ctx.beginPath();
    ctx.moveTo(SX + 62, SY + 92);
    ctx.lineTo(SX + 104, SY + 92);
    ctx.lineTo(SX + 83, SY + 130);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#22201C';
    ctx.font = '600 15px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('!', SX + 83, SY + 116);
    ctx.textAlign = 'left';

    // 控制柜
    ctx.fillStyle = '#B9B3A2';
    rr(ctx, SX + SW - 132, GY - 128, 92, 128, 4); ctx.fill();
    ctx.strokeStyle = '#22201C'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#1D7A66';
    ctx.fillRect(SX + SW - 118, GY - 112, 64, 26);
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 13px ' + FONT;
    ctx.fillText('运行', SX + SW - 108, GY - 93);
    // 指示灯
    for (var lg=0; lg<4; lg++){
      var on = Math.sin(t*3 + lg*1.6) > 0;
      ctx.fillStyle = on ? '#C0492B' : 'rgba(60,56,46,.25)';
      ctx.beginPath(); ctx.arc(SX + SW - 112 + lg*18, GY - 66, 4.5, 0, Math.PI*2); ctx.fill();
    }

    // 警示条纹
    ctx.fillStyle = '#D9A21B';
    ctx.fillRect(SX - 4, GY - 20, SW + 8, 9);
    ctx.fillStyle = 'rgba(34,32,28,.72)';
    for (var hz=0; hz<14; hz++){
      ctx.beginPath();
      ctx.moveTo(SX + hz*32, GY - 20);
      ctx.lineTo(SX + hz*32 + 14, GY - 20);
      ctx.lineTo(SX + hz*32 + 6, GY - 11);
      ctx.lineTo(SX + hz*32 - 8, GY - 11);
      ctx.closePath(); ctx.fill();
    }

    ctx.fillStyle = 'rgba(34,32,28,.45)';
    ctx.font = '9px ' + FONT;
    ctx.fillText('10F 电梯机房', SX + 236, SY + 24);
  }

  function drawFloorScene(kind, t){
    if (kind === 'river') sceneRiver(t);
    else if (kind === 'rail') sceneRail(t);
    else if (kind === 'road') sceneRoad(t);
    else if (kind === 'view') sceneView(t);
    else if (kind === 'balcony') sceneBalcony(t);
    else if (kind === 'tea') sceneTea(t);
    else if (kind === 'night') sceneNight(t);
    else if (kind === 'inn') sceneInn(t);
    else if (kind === 'market') sceneMarket(t);
    else if (kind === 'lantern') sceneNight(t);
    else if (kind === 'machine') sceneMachine(t);
    else if (kind === 'food') sceneFood(t);
  }

  /* ================= 轿厢内景 ================= */
  function sceneCarInterior(t){
    // 背板
    var g = ctx.createLinearGradient(0, SY, 0, GY);
    g.addColorStop(0, '#3A352C');
    g.addColorStop(1, '#262219');
    ctx.fillStyle = g;
    ctx.fillRect(SX-4, SY-4, SW+8, SH+8);

    // 拉丝纹
    ctx.strokeStyle = 'rgba(255,255,255,.045)';
    ctx.lineWidth = 1;
    for (var i=0;i<26;i++){
      var y = SY + i*12;
      ctx.beginPath(); ctx.moveTo(SX-4, y); ctx.lineTo(SX+SW+4, y); ctx.stroke();
    }
    // 扶手
    ctx.strokeStyle = '#7A7160'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(SX+16, SY+106); ctx.lineTo(SX+SW-16, SY+106);
    ctx.stroke();
    ctx.strokeStyle = '#9A9182'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SX+16, SY+104); ctx.lineTo(SX+SW-16, SY+104);
    ctx.stroke();

    // 地面（花砖，比背板亮，人物脚才看得见）
    ctx.fillStyle = '#6B6355';
    ctx.fillRect(SX-4, GY+2, SW+8, SH);
    ctx.fillStyle = '#7A7263';
    ctx.fillRect(SX-4, GY+2, SW+8, 6);
    ctx.strokeStyle = 'rgba(30,26,20,.28)';
    ctx.lineWidth = 1;
    for (var tf=0; tf<7; tf++){
      var tx0 = SX - 4 + tf*62;
      ctx.beginPath(); ctx.moveTo(tx0, GY+8); ctx.lineTo(tx0 - 16, SY+SH+40); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(SX-4, GY+22); ctx.lineTo(SX+SW+4, GY+22); ctx.stroke();

    // 楼层显示屏
    var f = Math.round(S.carFloorF);
    var dir = (S.target > S.carFloorF) ? '▲' : (S.target < S.carFloorF ? '▼' : '·');
    ctx.fillStyle = '#12100C';
    rr(ctx, SX+SW-108, SY+16, 92, 40, 4); ctx.fill();
    ctx.strokeStyle = '#5C574E'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 20px ' + FONT;
    ctx.fillText(f + 'F', SX+SW-96, SY+44);
    ctx.font = '600 13px ' + FONT;
    ctx.fillText(dir, SX+SW-46, SY+43);

    // 轿厢内广告框（顺手把"原生广告位"在演示里露个脸）
    var pbx = SX + 18, pby = SY + 148, pbw = 104, pbh = 80;
    ctx.fillStyle = '#8E8778';
    rr(ctx, pbx, pby, pbw, pbh, 3); ctx.fill();
    ctx.fillStyle = '#F4EFE4';
    ctx.fillRect(pbx+4, pby+4, pbw-8, pbh-8);
    ctx.fillStyle = '#C0492B';
    ctx.fillRect(pbx+4, pby+4, pbw-8, 20);
    ctx.fillStyle = '#F4EFE4';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText('巷子老火锅', pbx+12, pby+18);
    ctx.fillStyle = '#8E8778';
    ctx.font = '9px ' + FONT;
    ctx.fillText('24 小时送到家', pbx+12, pby+40);
    ctx.fillText('扫码点单', pbx+12, pby+56);
    ctx.fillStyle = '#22201C';
    ctx.fillRect(pbx+12, pby+62, 42, 10);

    // 按钮面板
    var bpx = SX + SW - 62, bpy = SY + 116;
    ctx.fillStyle = '#4A453B';
    rr(ctx, bpx, bpy, 44, 96, 4); ctx.fill();
    for (var br=0; br<6; br++){
      for (var bc=0; bc<2; bc++){
        ctx.fillStyle = 'rgba(244,239,228,.55)';
        ctx.beginPath();
        ctx.arc(bpx+12+bc*20, bpy+14+br*14, 4, 0, Math.PI*2);
        ctx.fill();
      }
    }

    // 乘客
    var n = S.car.length;
    for (var i=0;i<n;i++){
      var cx = SX + SW/2 + (i - (n-1)/2) * 96;
      var cg = S.car[i];
      person(cx, GY + 16, cg.color, 2.55, 0, 1,
             {kind: cg.kind, seed: cg.seed, clock: t,
              state: cg.talking ? 'talk' : 'ride',
              face: (i % 2 ? 1 : -1)});
    }

    ctx.fillStyle = 'rgba(244,239,228,.32)';
    ctx.font = '10.5px ' + FONT;
    ctx.fillText('轿厢内', SX+16, SY+26);
  }


  /* ================= 环境路人（纯装饰，让场景活起来） ================= */
  var AMB = {
    river: [
      {x0: SX+46,  x1: SX+SW-60, sp: 15, ph: 0.00, s: 1.42, c:'#6F7A72', kind:'plain',   seed:1.3},
      {x0: SX+SW-56, x1: SX+70,  sp: 12, ph: 0.62, s: 1.30, c:'#8A7A66', kind:'niang',   seed:4.2}
    ],
    rail: [
      {stand: true, x: SX+74,  s: 1.48, c:'#5F6B7A', kind:'plain',   seed:2.6, st:'look'}
    ],
    road: [
      {x0: SX+60,  x1: SX+SW-70, sp: 16, ph: 0.15, s: 1.46, c:'#6B6F78', kind:'plain',   seed:3.4},
      {stand: true, x: SX+SW-64, s: 1.38, c:'#7E7266', kind:'niang',  seed:0.9, st:'idle'}
    ],
    night: [
      {x0: SX+146, x1: SX+286, sp: 11, ph: 0.30, s: 1.34, c:'#6A6470', kind:'plain', seed:2.2},
      {stand: true, x: SX+214, s: 1.26, c:'#7E6A5E', kind:'niang', seed:3.7, st:'idle'}
    ],
    inn: [
      {stand: true, x: SX+232, s: 1.42, c:'#7A6A5A', kind:'niang',  seed:0.8, st:'idle'},
      {x0: SX+250, x1: SX+SW-96, sp: 9, ph: 0.35, s: 1.30, c:'#5F6B7A', kind:'tourist', seed:4.4}
    ],
    market: [
      {x0: SX+124, x1: SX+300, sp: 10, ph: 0.18, s: 1.34, c:'#6E6656', kind:'plain',   seed:2.9},
      {stand: true, x: SX+326, s: 1.28, c:'#7A5E4E', kind:'student', seed:5.5, st:'look'}
    ],
    lantern: [
      {x0: SX+140, x1: SX+290, sp: 11, ph: 0.10, s: 1.36, c:'#7A6458', kind:'plain', seed:1.7}
    ],
    view: [
      {stand: true, x: SX+150, s: 1.40, c:'#65707A', kind:'tourist', seed:3.1, st:'look'}
    ],
    balcony: [
      {stand: true, x: SX+120, s: 1.36, c:'#7A6A5A', kind:'niang', seed:1.4, st:'idle'}
    ],
    food: [
      {x0: SX+196, x1: SX+SW-34, sp: 11, ph: 0.44, s: 1.32, c:'#75706A', kind:'plain', seed:2.8}
    ]
  };

  function ambientPeople(scene, t){
    var list = AMB[scene];
    if (!list) return;
    for (var i=0;i<list.length;i++){
      var a = list[i];
      var base = GY + 6;                       // 站在门口这条地上
      if (a.stand){
        person(a.x, base, a.c, a.s, 0, 0.92,
               {kind: a.kind, seed: a.seed, clock: t, state: a.st || 'idle', face: -1});
      } else {
        var span = Math.abs(a.x1 - a.x0);
        var u = ((t * a.sp / span) + a.ph) % 2;
        var dir = (a.x1 > a.x0) ? 1 : -1;
        if (u > 1){ u = 2 - u; dir = -dir; }
        person(a.x0 + u * span, base, a.c, a.s, t * 1.15 + a.ph * 5, 0.92,
               {kind: a.kind, seed: a.seed, face: dir});
      }
    }
  }

  /* ================= 场景视窗 ================= */
  function drawSceneWindow(t){
    ctx.save();
    rr(ctx, SX, SY, SW, SH, 6);
    ctx.clip();

    var atFloor = S.doorOpen > 0.08;
    var fnum = Math.round(S.carFloorF);
    var fl = FLOORS[Math.max(0, Math.min(FC-1, fnum-1))];

    if (atFloor){
      drawFloorScene(fl.scene, t);
      ambientPeople(fl.scene, t);
      // 门口地面（轿厢地坎）
      ctx.fillStyle = '#4A453B';
      ctx.fillRect(SX-4, GY + 10, SW+8, SH);
      ctx.fillStyle = '#6E6A5E';
      ctx.fillRect(SX-4, GY + 10, SW+8, 4);
    } else {
      sceneCarInterior(t);
    }

    // 站门口等电梯的客人
    if (atFloor && S.doorOpen > 0.3){
      var waiting = [];
      for (var i=0;i<S.guests.length;i++){
        var g = S.guests[i];
        if (g.phase === 'wait' && g.from === fnum) waiting.push(g);
      }
      for (var k=0;k<waiting.length;k++){
        var wx = SX + SW/2 + (k - (waiting.length-1)/2) * 78;
        var wg = waiting[k];
        // 动作优先级：说话 > 招手 > 看手机 > 站着
        var wst = 'idle';
        if (wg.talking) wst = 'talk';
        else if (wg.greetT > 0) wst = 'wave';
        else if ((t + wg.seed * 2.3) % 8 > 5.6) wst = 'look';
        person(wx, GY + 8, wg.color, 1.9, 0, 1,
               {kind: wg.kind, seed: wg.seed, clock: t + k*0.7, state: wst,
                face: (wx < SX + SW/2) ? 1 : -1});
      }
    }

    // 走出画面的小人
    for (var w=0; w<S.figures.length; w++){
      var fg = S.figures[w];
      var a = Math.max(0, 1 - Math.max(0, fg.life - 1.1) / 1.0);
      person(fg.x, fg.base, fg.color, 2.0, fg.life*7 + 1.0, a,
             {kind: fg.kind, seed: fg.seed, face: fg.vx >= 0 ? 1 : -1});
      ctx.globalAlpha = a;
      ctx.fillStyle = fg.lc;
      ctx.font = '600 16px ' + FONT;
      ctx.fillText(fg.label, fg.x + 12, fg.base - 46);
      ctx.globalAlpha = 1;
    }

    // 光照分级 + 暗角（只罩"外面"的世界，门和气泡不受影响）
    if (atFloor) gradeScene(fl.scene);
    else vignette(0.30);

    // 门洞内侧阴影（制造"从轿厢往外看"的纵深）
    var shL = ctx.createLinearGradient(SX, 0, SX+30, 0);
    shL.addColorStop(0, 'rgba(20,18,14,.42)'); shL.addColorStop(1, 'rgba(20,18,14,0)');
    ctx.fillStyle = shL; ctx.fillRect(SX, SY, 30, SH);
    var shR = ctx.createLinearGradient(SX+SW, 0, SX+SW-30, 0);
    shR.addColorStop(0, 'rgba(20,18,14,.42)'); shR.addColorStop(1, 'rgba(20,18,14,0)');
    ctx.fillStyle = shR; ctx.fillRect(SX+SW-30, SY, 30, SH);
    var shT = ctx.createLinearGradient(0, SY, 0, SY+34);
    shT.addColorStop(0, 'rgba(20,18,14,.34)'); shT.addColorStop(1, 'rgba(20,18,14,0)');
    ctx.fillStyle = shT; ctx.fillRect(SX, SY, SW, 34);



    // 电梯门（左右滑开）—— 全关时不再绘制，直接露出轿厢内景
    var open = S.doorOpen;
    var pw = SW/2 + 10;
    var off = open * (SW/2 + 12);
    var doorFill = '#D9D5C8';
    for (var d=0; d<2 && open > 0.02; d++){
      var dx = (d === 0) ? SX - off : SX + SW - pw + off;
      ctx.fillStyle = doorFill;
      ctx.fillRect(dx, SY, pw, SH);
      // 拉丝
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.lineWidth = 1;
      for (var b=0;b<9;b++){
        var lx = dx + 12 + b*(pw-24)/9;
        ctx.beginPath(); ctx.moveTo(lx, SY+8); ctx.lineTo(lx, SY+SH-8); ctx.stroke();
      }
      // 边缘
      ctx.strokeStyle = '#A9A392';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      var edge = (d === 0) ? dx + pw : dx;
      ctx.moveTo(edge, SY); ctx.lineTo(edge, SY + SH);
      ctx.stroke();
    }

    // 行进指示（只在电梯移动时出现，压在视窗底部的深色地坎上）
    if (S.phase === 'play' && !S.dwell && Math.abs(S.target - S.carFloorF) > 0.05){
      var up = S.target > S.carFloorF;
      var txt2 = (up ? '▲ ' : '▼ ') + S.target + 'F';
      ctx.font = '600 11px ' + FONT;
      var tw2 = ctx.measureText(txt2).width + 18;
      var tx2 = SX + SW - tw2 - 8, ty2 = SY + SH - 26;
      ctx.fillStyle = 'rgba(34,32,28,.82)';
      rr(ctx, tx2, ty2, tw2, 18, 9); ctx.fill();
      ctx.fillStyle = '#F0D98A';
      ctx.fillText(txt2, tx2 + 9, ty2 + 13);
    }

    drawBubbles();

    // 门框
    ctx.restore();
    ctx.strokeStyle = '#22201C';
    ctx.lineWidth = 2;
    rr(ctx, SX, SY, SW, SH, 6);
    ctx.stroke();

    // 楼层标识（放左下角，避开顶部气泡）
    if (atFloor){
      var label = fnum + 'F  ' + fl.name;
      ctx.font = '600 11px ' + FONT;
      var lw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(34,32,28,.8)';
      rr(ctx, SX + 8, SY + SH - 30, lw, 22, 4); ctx.fill();
      ctx.fillStyle = fl.tag ? '#F0D98A' : '#F4EFE4';
      ctx.fillText(label, SX + 18, SY + SH - 15);
    }
  }

  /* ================= 楼体剖面地图 ================= */
  function drawMap(t){
    // 楼体外框
    ctx.fillStyle = '#FBF7EC';
    ctx.strokeStyle = '#22201C';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(BX, TOP, BW, FC*FH);
    ctx.fill(); ctx.stroke();

    for (var i=1;i<=FC;i++){
      var y = bandTop(i);
      var f = FLOORS[i-1];

      // 楼层底色
      ctx.fillStyle = (i % 2 === 0) ? 'rgba(234,227,212,.55)' : 'rgba(255,255,255,.3)';
      ctx.fillRect(BX+1, y+1, BW-2, FH-2);

      // 当前层常驻高亮：一眼看得见"我在几楼"
      if (i === Math.round(S.carFloorF)){
        ctx.fillStyle = 'rgba(197,138,43,.13)';
        ctx.fillRect(BX+1, y+1, BW-2, FH-2);
        ctx.fillStyle = '#C58A2B';
        ctx.fillRect(BX+1, y+1, 3, FH-2);
      }

      // 楼板
      ctx.strokeStyle = '#C9C0AC';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(BX, y + FH); ctx.lineTo(BX+BW, y + FH);
      ctx.stroke();

      // 层号
      ctx.fillStyle = '#22201C';
      ctx.font = '600 10.5px ' + FONT;
      ctx.fillText(i + 'F', BX+10, y + 15);
      // 层名
      ctx.fillStyle = '#8E8778';
      ctx.font = '9px ' + FONT;
      ctx.fillText(f.name, BX+10, y + 27);

      // 1 楼标签
      if (f.tag){
        ctx.fillStyle = '#C58A2B';
        rr(ctx, BX+296, y+11, 26, 13, 3); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '9px ' + FONT;
        ctx.fillText('1楼', BX+302, y+21);
      }

      // 这一层有客人在等
      var cnt = 0;
      for (var q=0;q<S.guests.length;q++){
        if (S.guests[q].phase === 'wait' && S.guests[q].from === i){
          person(BX+250 + cnt*12, y + FH - 6, S.guests[q].color, 0.72, 0, 1,
                 {kind: S.guests[q].kind, seed: S.guests[q].seed, clock: t});
          cnt++;
        }
      }
    }

    // 电梯井
    ctx.fillStyle = '#EDE7D8';
    ctx.fillRect(SHX, TOP, SHW, FC*FH);
    ctx.strokeStyle = '#22201C';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(SHX, TOP, SHW, FC*FH);

    // 导轨
    ctx.strokeStyle = '#C9C0AC'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SHX+10, TOP); ctx.lineTo(SHX+10, BOT);
    ctx.moveTo(SHX+SHW-10, TOP); ctx.lineTo(SHX+SHW-10, BOT);
    ctx.stroke();

    // 轿厢
    var carY = TOP + (FC - S.carFloorF)*FH;
    ctx.fillStyle = '#22201C';
    rr(ctx, SHX+4, carY+4, SHW-8, FH-9, 3); ctx.fill();
    ctx.fillStyle = '#F0D98A';
    ctx.font = '600 10px ' + FONT;
    ctx.fillText(String(Math.round(S.carFloorF)), SHX+15, carY+21);

    // 到站高亮
    if (S.doorFlash > 0){
      var fy = bandTop(Math.round(S.carFloorF));
      ctx.fillStyle = 'rgba(192,73,43,'+(S.doorFlash*0.15)+')';
      ctx.fillRect(BX+1, fy+1, BW-2, FH-2);
      ctx.strokeStyle = 'rgba(192,73,43,'+Math.min(0.9, S.doorFlash*1.3)+')';
      ctx.lineWidth = 2;
      ctx.strokeRect(BX+1, fy+1, BW-2, FH-2);
    }

  }

/* ---------- 主绘制（场景视窗 + 楼体剖面） ---------- */
function draw(t){
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#F4EFE4';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  if (S.shake > 0){
    ctx.translate(Math.sin(S.shake * 90) * 3 * S.shake, 0);
  }
  drawSceneWindow(t);
  drawMap(t);
  ctx.restore();

  // 底部操作区由 ui.js 接管，这里只把动作回调出去
  if (hooks.afterDraw) hooks.afterDraw(t);
}

function paint(t){
  draw(t);
}

module.exports = {
  W: W, H: H,
  bindContext: bindContext,
  setState: setState,
  setHook: setHook,
  metrics: metrics,
  paint: paint,
  drawMap: drawMap,
  drawSceneWindow: drawSceneWindow,
  drawBubbles: drawBubbles,
  wrapLines: wrapLines,
  FLOORS_LAYOUT: { FC: FC, FH: FH, TOP: TOP },
  FONT: FONT
};
