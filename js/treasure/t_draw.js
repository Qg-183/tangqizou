/* ============================================================
 * t_draw.js —— 《山城寻宝 · 密室逃脱》软件 3D 第一人称渲染器
 *
 * 真透视：相机 = 玩家位置 (px, EYE, pz) + yaw 转身 + pitch 俯仰。
 *   墙面用「逐列射线 + 取最近墙」光栅化（Wolfenstein 式软件 3D），
 *   天然带墙间遮挡；纹理程序生成（含窗洞贴真实地标照片）。
 *   家具是 3D 盒体：8 角投影、背面剔除、按纵深画家排序、法线光照；
 *   地毯是贴地平铺四边形。
 *   房间尽头（北墙）有传送门：未通关灰暗预告，通关后白光拱+地面光环，
 *   走进去由逻辑层触发 portal 事件进下一关。
 *
 * 不碰 wx / 存档 / 逻辑；照片由 t_main 预加载后通过 setImages 传进来。
 * ============================================================ */
var DATA = require('./t_data.js');
var ROOM = DATA.ROOM;
var PORTAL = DATA.PORTAL;

var W = 960, H = 540;
var CX = W/2, CY = H/2;
var FOCAL = 560;              // 焦距：视野约 82°（原来 96° 太广，房间显空旷、物件显小）
var NEAR = 0.12;
var PITCH0 = -0.075;          // 默认俯角：构图上多给地面一点空间
var FONT = '"PingFang SC","Microsoft YaHei",sans-serif';

var ctx = null;
function bindContext(c){ ctx = c; }

/* ---------------- 小工具 ---------------- */
function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
function hex2rgb(h){ h=h.replace('#',''); return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]; }
function rgb2hex(r,g,b){ function p(v){v=clamp(Math.round(v),0,255);return (v<16?'0':'')+v.toString(16);} return '#'+p(r)+p(g)+p(b); }
function shade(hex,k){ var a=hex2rgb(hex); if(k>=0) return rgb2hex(a[0]+(255-a[0])*k,a[1]+(255-a[1])*k,a[2]+(255-a[2])*k); return rgb2hex(a[0]*(1+k),a[1]*(1+k),a[2]*(1+k)); }
function hash(i){ var x=Math.sin(i*127.1+311.7)*43758.5453; return x-Math.floor(x); }

/* ---------------- 相机 ----------------
 * camBasis 只算朝向；cam.x / cam.z 由调用方写入玩家位置。 */
function camBasis(yaw, pitch){
  var s=Math.sin(yaw), c=Math.cos(yaw);
  var f0=[s,0,-c], r=[c,0,s], u0=[0,1,0];
  var cam={ f:f0, r:r, u:u0, x:0, z:0 };
  if (pitch){
    var P=Math.sin(pitch), Q=Math.cos(pitch);
    cam.f=[f0[0]*Q+u0[0]*P, f0[1]*Q+u0[1]*P, f0[2]*Q+u0[2]*P];
    cam.u=[u0[0]*Q-f0[0]*P, u0[1]*Q-f0[1]*P, u0[2]*Q-f0[2]*P];
  }
  return cam;
}
function makeCam(S){
  var cam=camBasis(S.yaw, S.pitch||0);
  cam.x=S.px||0; cam.z=S.pz||0;
  return cam;
}
function worldToCam(p, cam, eye){
  var dx=p[0]-cam.x, dy=p[1]-eye, dz=p[2]-cam.z;
  return {
    x: dx*cam.r[0]+dy*cam.r[1]+dz*cam.r[2],
    y: dx*cam.u[0]+dy*cam.u[1]+dz*cam.u[2],
    z: dx*cam.f[0]+dy*cam.f[1]+dz*cam.f[2]
  };
}
function project(p, cam, eye){
  var c = worldToCam(p, cam, eye);
  if (c.z <= NEAR) return null;
  return { x: CX + (c.x/c.z)*FOCAL, y: CY - (c.y/c.z)*FOCAL, z: c.z };
}

/* 近平面裁剪（相机空间点列表）→ 屏幕多边形 */
function clipNearToScreen(pts){
  var out=[], n=pts.length, i;
  for (i=0;i<n;i++){
    var a=pts[i], b=pts[(i+1)%n];
    var ain=a.z>NEAR, bin=b.z>NEAR;
    if (ain) out.push(a);
    if (ain!==bin){
      var t=(NEAR-a.z)/(b.z-a.z);
      out.push({ x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t, z:NEAR });
    }
  }
  var scr=[];
  for (i=0;i<out.length;i++){ var q=out[i]; if(q.z<=NEAR)continue; scr.push([CX+(q.x/q.z)*FOCAL, CY-(q.y/q.z)*FOCAL]); }
  return scr;
}
/* 屏幕矩形裁剪：近平面切出来的多边形顶点可能投影到屏幕外几千～几万像素，
 * 软光栅化会按整个包围盒铺一遍（实测有 46000×5200、2.4 亿像素² 的填充），
 * 这是「大面积半透明光柱/天花梁」卡顿的根。裁剪后路径一定落在 960×540 内。 */
function clipRectPoly(poly, x0, y0, x1, y1){
  var out = poly, pass, i, n, a, b, t, ain, bin;
  var lim = [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]];
  for (pass=0; pass<4; pass++){
    var ax=lim[pass][0], v=lim[pass][1], k=lim[pass][2];
    n = out.length; if (!n) return out;
    var res = [];
    for (i=0;i<n;i++){
      a=out[i]; b=out[(i+1)%n];
      var av = ax? a[1]:a[0], bv = ax? b[1]:b[0];
      ain = k>0 ? (av>=v) : (av<=v);
      bin = k>0 ? (bv>=v) : (bv<=v);
      if (ain) res.push(a);
      if (ain!==bin){
        t = (v-av)/(bv-av);
        res.push( ax ? [a[0]+(b[0]-a[0])*t, v] : [v, a[1]+(b[1]-a[1])*t] );
      }
    }
    out = res;
  }
  return out;
}
function fillPoly(scr, col){
  if (scr.length<3) return;
  var scr2 = clipRectPoly(scr, 0, 0, W, H);
  if (scr2.length<3) return;
  ctx.beginPath(); ctx.moveTo(scr2[0][0],scr2[0][1]);
  for (var i=1;i<scr2.length;i++) ctx.lineTo(scr2[i][0],scr2[i][1]);
  ctx.closePath(); ctx.fillStyle=col; ctx.fill();
}

/* ---------------- 墙面几何 ---------------- */
function wallDefs(){
  var X=ROOM.X, Z=ROOM.Z;
  return [
    { id:'n', O:[-X,0,-Z], U:[1,0,0],  N:[0,0,1],  len:2*X },
    { id:'s', O:[ X,0, Z], U:[-1,0,0], N:[0,0,-1], len:2*X },
    { id:'w', O:[-X,0, Z], U:[0,0,-1], N:[1,0,0],  len:2*Z },
    { id:'e', O:[ X,0,-Z], U:[0,0, 1], N:[-1,0,0], len:2*Z }
  ];
}

/* ---------------- 墙面纹理（程序生成，按关卡+墙缓存） ---------------- */
var TEX = {};
var IMGS = {};
function setImages(map){ IMGS = map || {}; TEX = {}; }

function drawPhotoFill(c, img, x, y, w, h){
  var ir=img.width/img.height, br=w/h, sx=0, sy=0, sw=img.width, sh=img.height;
  if (ir>br){ sh=img.height; sw=sh*br; sx=(img.width-sw)/2; }
  else { sw=img.width; sh=sw/br; sy=(img.height-sh)/2; }
  try { c.drawImage(img, sx,sy,sw,sh, x,y,w,h); return true; } catch(e){ return false; }
}
function skyWindow(c, x, y, w, h, lv, seed){
  var g=c.createLinearGradient(0,y,0,y+h);
  g.addColorStop(0,'#8FB4D8'); g.addColorStop(0.45,'#C9DCEC');
  g.addColorStop(0.72,'#E9D9B8'); g.addColorStop(1,'#5A6E7A');
  c.fillStyle=g; c.fillRect(x,y,w,h);
  // 远山
  c.fillStyle='rgba(74,96,110,0.55)';
  c.beginPath(); c.moveTo(x,y+h*0.58);
  for (var i=0;i<=6;i++){ var hh=h*(0.58-0.10*Math.abs(Math.sin(seed+i*1.3))); c.lineTo(x+w*i/6, y+hh); }
  c.lineTo(x+w,y+h*0.58); c.closePath(); c.fill();
  // 江面
  c.fillStyle='rgba(40,66,78,0.75)'; c.fillRect(x,y+h*0.62,w,h*0.38);
  // 楼群剪影 + 窗灯
  for (i=0;i<12;i++){
    var bw=w*(0.045+hash(seed+i*3)*0.06);
    var bh=h*(0.10+hash(seed+i*7)*0.26);
    var bx=x+w*hash(seed+i*11)*0.92;
    var by=y+h*0.62-bh;
    c.fillStyle='rgba(28,34,42,0.82)'; c.fillRect(bx,by,bw,bh+h*0.05);
    c.fillStyle='rgba(255,224,150,0.65)';
    for (var k=0;k<5;k++){
      if (hash(seed+i*13+k)>0.45)
        c.fillRect(bx+bw*0.15+(k%2)*bw*0.45, by+bh*(0.15+0.16*Math.floor(k/2)), Math.max(1,bw*0.18), Math.max(1,bh*0.055));
    }
  }
  // 江面反光
  c.fillStyle='rgba(255,226,150,0.28)';
  for (i=0;i<10;i++) c.fillRect(x+w*hash(seed+i*5), y+h*(0.66+hash(seed+i*2)*0.28), w*0.06, 1.5);
  // 玻璃反光
  c.fillStyle='rgba(255,255,255,0.16)';
  c.beginPath(); c.moveTo(x,y+h*0.15); c.lineTo(x+w*0.42,y); c.lineTo(x+w*0.62,y); c.lineTo(x+w*0.1,y+h*0.55); c.closePath(); c.fill();
}
/* 夜灯房间（茶馆 / 吊脚楼 / 阁楼 / 观景台）：走夜色窗、满格窗棂、红灯笼、木地板反光。
 * 由关卡数据 room.night 明确指定，不再靠墙面材质猜。 */
function isNightRoom(lv){
  return !!(lv && lv.room && lv.room.night);
}
/* 露天关卡（南山观景台）：没有天花和围墙，只剩一间木屋的北墙 + 三面栏杆 */
function isOpenRoom(lv){
  return !!(lv && lv.room && lv.room.open);
}
/* 夜色山城：夜空 + 远山 + 江面 + 三层楼群灯点（替代白天实景照片） */
function nightCity(c, x, y, w, h, seed){
  var g=c.createLinearGradient(0,y,0,y+h);
  g.addColorStop(0,'#0A1828'); g.addColorStop(0.34,'#122A44');
  g.addColorStop(0.58,'#1E3A52'); g.addColorStop(1,'#0A1622');
  c.fillStyle=g; c.fillRect(x,y,w,h);
  // 远山轮廓
  c.fillStyle='rgba(8,15,24,0.88)';
  c.beginPath(); c.moveTo(x,y+h*0.60);
  for (var i=0;i<=8;i++) c.lineTo(x+w*i/8, y+h*(0.60-0.07*Math.abs(Math.sin(seed+i*1.7))));
  c.lineTo(x+w,y+h*0.60); c.closePath(); c.fill();
  // 江面
  var rg=c.createLinearGradient(0,y+h*0.60,0,y+h);
  rg.addColorStop(0,'#0C1F2E'); rg.addColorStop(1,'#07101A');
  c.fillStyle=rg; c.fillRect(x,y+h*0.60,w,h*0.40);
  // 楼群：三层纵深，越远越淡；窗灯按间隔点亮
  var layers=[[0.30,0.58,0.55],[0.42,0.75,0.72],[0.52,1.0,0.88]];
  for (var L=0; L<layers.length; L++){
    var ly=y+h*layers[L][0], dim=layers[L][1], al=layers[L][2];
    var bot=y+h*0.62;
    for (var b=0; b<18; b++){
      var bw=w*(0.028+hash(seed+L*7+b*3)*0.045);
      var bh=h*(0.10+hash(seed+L*11+b*5)*0.28)*dim;
      var bx=x+w*hash(seed+L*13+b*7)*0.97;
      var by=ly-bh;
      c.fillStyle='rgba(7,13,21,'+al+')';
      c.fillRect(bx, by, bw, bot-by);
      // 窗灯：3×6 网格，随机点亮，暖黄为主、少量冷白
      var cols=3, rows=6, gw=bw/cols, gh=bh/rows;
      for (var r=0;r<rows;r++) for (var q=0;q<cols;q++){
        var on=hash(seed+L*31+b*17+r*7+q*3);
        if (on<0.46) continue;
        c.fillStyle = on>0.93 ? 'rgba(190,224,255,0.85)' : 'rgba(255,206,120,'+(0.55+0.4*on)+')';
        c.fillRect(bx+gw*(q+0.22), by+gh*(r+0.25), Math.max(1,gw*0.5), Math.max(1,gh*0.38));
      }
    }
  }
  // 江面灯影
  for (var s=0; s<22; s++){
    var sx=x+w*hash(seed+s*5.1), sy=y+h*(0.66+hash(seed+s*2.3)*0.3);
    c.fillStyle='rgba(255,198,110,'+(0.10+0.18*hash(seed+s*9.7))+')';
    c.fillRect(sx, sy, w*(0.02+0.05*hash(seed+s*4.4)), 1.4);
  }
  // 地平线雾光
  var hz=c.createLinearGradient(0,y+h*0.46,0,y+h*0.70);
  hz.addColorStop(0,'rgba(120,168,206,0)');
  hz.addColorStop(0.5,'rgba(120,168,206,0.16)');
  hz.addColorStop(1,'rgba(120,168,206,0)');
  c.fillStyle=hz; c.fillRect(x,y+h*0.46,w,h*0.24);
  // 玻璃上的一层冷反光
  c.fillStyle='rgba(150,190,230,0.05)'; c.fillRect(x,y,w,h);
}
/* 满格窗棂：室内暖灯把窗棂内侧照亮，外侧是冷夜色（概念图的关键质感） */
function latticeGrid(c, x, y, w, h, cols, rows, mood){
  var tw2=Math.max(2, Math.round(w*0.020)), th2=Math.max(2, Math.round(h*0.016));
  var col = mood ? '#150E07' : shade('#3A2E24',-0.58);
  var lit = mood ? 'rgba(255,176,96,0.30)' : 'rgba(255,244,214,0.14)';
  for (var i=1;i<cols;i++){
    var mx=x+w*i/cols-tw2/2;
    c.fillStyle=col; c.fillRect(mx, y, tw2, h);
    c.fillStyle=lit; c.fillRect(mx+tw2-1, y, 1, h);
  }
  for (var j=1;j<rows;j++){
    var my=y+h*j/rows-th2/2;
    c.fillStyle=col; c.fillRect(x, my, w, th2);
    c.fillStyle=lit; c.fillRect(x, my+th2-1, w, 1);
  }
  // 外框加厚一圈
  c.fillStyle=col;
  c.fillRect(x, y, w, th2); c.fillRect(x, y+h-th2, w, th2);
  c.fillRect(x, y, tw2, h); c.fillRect(x+w-tw2, y, tw2, h);
}
/* 整面墙的涂鸦（黄桷坪）：混凝土底 + 大色块 + 喷漆字 + 箭头 + 滴流痕。
 * 主色固定为 #FF4D4D / #4D8FFF / #FFD24D / #FFFFFF，其余靠随机位置错开，
 * 四面墙各自用自己的 seed，所以不会出现两面对称的复制感。 */
function graffitiWall(c, tw, th, pxPerM, seed){
  var pal=['#FF4D4D','#4D8FFF','#FFD24D','#FFFFFF'];
  var i, v, a;
  // 1) 混凝土底 + 水渍（墙不能是干净的）
  var g=c.createLinearGradient(0,0,0,th);
  g.addColorStop(0,'#3A3E46'); g.addColorStop(0.28,'#4B5058');
  g.addColorStop(0.66,'#545A62'); g.addColorStop(1,'#3C4148');
  c.fillStyle=g; c.fillRect(0,0,tw,th);
  for (i=0;i<14;i++){
    var sx=tw*hash(seed+i*3.9);
    var sg=c.createLinearGradient(0,0,0,th*0.6);
    sg.addColorStop(0,'rgba(22,20,18,0.20)'); sg.addColorStop(1,'rgba(22,20,18,0)');
    c.fillStyle=sg;
    c.fillRect(sx, 0, pxPerM*(0.06+hash(seed+i*7.3)*0.26), th*0.55);
  }
  // 2) 大色块：不规则多边形，边角略抖（喷漆的毛边感靠描边模拟）
  for (var b=0;b<6;b++){
    var cx=tw*hash(seed+b*3.1), cy=th*(0.10+hash(seed+b*5.7)*0.62);
    var rx=pxPerM*(0.85+hash(seed+b*7.3)*2.0), ry=pxPerM*(0.45+hash(seed+b*9.1)*1.15);
    c.beginPath();
    for (v=0;v<10;v++){
      a=v/10*Math.PI*2;
      var rr=1-0.26*hash(seed+b*11.3+v*2.7);
      var vx=cx+Math.cos(a)*rx*rr, vy=cy+Math.sin(a)*ry*rr;
      if (v===0) c.moveTo(vx,vy); else c.lineTo(vx,vy);
    }
    c.closePath();
    c.globalAlpha=0.70;
    c.fillStyle=pal[b%4]; c.fill();
    c.globalAlpha=1;
    c.strokeStyle='rgba(18,18,22,0.50)'; c.lineWidth=Math.max(2,pxPerM*0.05); c.stroke();
  }
  // 3) 喷漆字：粗体 + 深色描边 + 轻微倾斜，一格一个
  var words=['涂鸦','1250','HUANG','ART','黄桷坪'];
  for (var w=0;w<5;w++){
    var tx=tw*(0.03+w*0.20)+hash(seed+w*3.7)*pxPerM*0.3;
    var ty=th*(0.28+hash(seed+w*5.9)*0.44);
    c.save();
    c.translate(tx,ty);
    c.rotate((hash(seed+w*2.3)-0.5)*0.30);
    c.font='900 '+Math.round(pxPerM*(0.42+hash(seed+w*7.1)*0.34))+'px '+FONT;
    c.lineWidth=Math.max(3,pxPerM*0.09);
    c.strokeStyle='rgba(20,18,22,0.88)';
    c.strokeText(words[w],0,0);
    c.fillStyle = pal[(w+1)%4];
    c.fillText(words[w],0,0);
    c.restore();
  }
  // 4) 箭头：粗杆 + 三角头（喷漆箭头是涂鸦墙上最读得出来的符号）
  for (i=0;i<3;i++){
    var ax0=tw*hash(seed+i*13.7), ay0=th*(0.25+hash(seed+i*17.1)*0.45);
    var ang=(hash(seed+i*19.3)-0.5)*1.6, len=pxPerM*(0.7+hash(seed+i*23.1)*0.9);
    var ax1=ax0+Math.cos(ang)*len, ay1=ay0+Math.sin(ang)*len*0.5;
    c.strokeStyle = pal[(i+2)%4];
    c.lineWidth=Math.max(4,pxPerM*0.11); c.lineCap='round';
    c.globalAlpha=0.80;
    c.beginPath(); c.moveTo(ax0,ay0); c.lineTo(ax1,ay1); c.stroke();
    c.beginPath();
    c.moveTo(ax1,ay1);
    c.lineTo(ax1-Math.cos(ang-0.55)*len*0.30, ay1-Math.sin(ang-0.55)*len*0.15);
    c.lineTo(ax1-Math.cos(ang+0.55)*len*0.30, ay1-Math.sin(ang+0.55)*len*0.15);
    c.closePath(); c.fillStyle=pal[(i+2)%4]; c.fill();
    c.globalAlpha=1; c.lineCap='butt';
  }
  // 5) 滴流痕：从色块 / 字的下缘往下淌，长短不一
  for (i=0;i<26;i++){
    var dx=tw*hash(seed+i*29.3), dy=th*(0.22+hash(seed+i*31.7)*0.55);
    var dl=pxPerM*(0.10+hash(seed+i*37.1)*0.52), dw=Math.max(1.6, pxPerM*0.035);
    c.fillStyle=pal[i%4];
    c.globalAlpha=0.34+0.24*hash(seed+i*41.3);
    c.fillRect(dx, dy, dw, dl);
    c.beginPath(); c.arc(dx+dw*0.5, dy+dl, dw*0.8, 0, Math.PI*2); c.fill();
    c.globalAlpha=1;
  }
  // 6) 零星漆点
  for (i=0;i<34;i++){
    var px2=tw*hash(seed+i*43.9), py2=th*hash(seed+i*47.3);
    c.fillStyle=pal[i%4];
    c.globalAlpha=0.30+0.30*hash(seed+i*53.1);
    c.beginPath(); c.arc(px2,py2,Math.max(1,pxPerM*0.02*(1+hash(seed+i*59.7)*2)),0,Math.PI*2); c.fill();
    c.globalAlpha=1;
  }
}

/* 远处的跨江大桥（夜色窗景的一部分：桥面 + 主塔 + 斜拉索 + 桥上灯串） */
function drawRiverBridge(c, x, y, w, h, seed){
  var by=y+h*0.615, bx=x+w*0.05, bw=w*0.90;
  c.fillStyle='rgba(9,15,22,0.94)';
  c.fillRect(bx, by, bw, Math.max(2, h*0.013));
  for (var i=0;i<5;i++){                       // 桥墩
    c.fillStyle='rgba(8,13,19,0.92)';
    c.fillRect(bx+bw*(0.08+i*0.21), by, Math.max(2,w*0.006), h*0.075);
  }
  for (var p=0;p<2;p++){                       // 主塔 + 斜拉索
    var tx=bx+bw*(p?0.70:0.30), tTop=by-h*0.155;
    c.fillStyle='rgba(12,18,26,0.96)';
    c.fillRect(tx, tTop, Math.max(2,w*0.009), h*0.16);
    c.strokeStyle='rgba(146,176,210,0.26)'; c.lineWidth=1;
    for (var s=1;s<=6;s++){
      var off=(p?1:-1)*bw*0.028*s;
      c.beginPath(); c.moveTo(tx+1, tTop+2); c.lineTo(tx+off, by); c.stroke();
      if (p){ c.beginPath(); c.moveTo(tx+1, tTop+2); c.lineTo(tx+bw*0.028*s*0.5, by); c.stroke(); }
    }
  }
  c.fillStyle='rgba(255,206,132,0.88)';        // 桥面灯串
  for (var l=0;l<28;l++){
    if (hash(seed+l*3.7)<0.22) continue;
    c.fillRect(bx+bw*l/28, by-Math.max(1,h*0.007), Math.max(1,w*0.0035), Math.max(1,h*0.006));
  }
  c.fillStyle='rgba(255,196,110,0.10)';        // 桥在水面的倒影
  c.fillRect(bx, by+h*0.013, bw, h*0.055);
}
/* 沿江楼群（近景剪影）：玻璃幕墙看出去的第一层楼，得能看出楼的体量，
 * 光靠远景的窗灯点会像"悬在空中"。楼底压在江岸线上，楼脚有灯光和倒影。 */
function drawNightSkyline(c, x, y, w, h, seed){
  var base=y+h*0.625, i, j, k;
  for (i=0;i<9;i++){
    var bw=w*(0.055+hash(seed+i*3.7)*0.075);
    var bh=h*(0.16+hash(seed+i*6.1)*0.30);
    var bx=x+w*(0.01+i*0.108)+hash(seed+i*9.3)*w*0.02;
    var by=base-bh;
    // 楼体：近黑，左缘一道冷边光（玻璃后面还有玻璃的反光）
    c.fillStyle='rgba(5,9,15,0.96)';
    c.fillRect(bx, by, bw, bh);
    c.fillStyle='rgba(126,166,206,0.18)';
    c.fillRect(bx, by, Math.max(1, w*0.0016), bh);
    // 楼顶设备与航空障碍灯
    c.fillStyle='rgba(5,9,15,0.96)';
    c.fillRect(bx+bw*0.30, by-h*0.022, bw*0.16, h*0.024);
    if (hash(seed+i*13.1)>0.55){
      c.fillStyle='rgba(232,60,48,0.85)';
      c.fillRect(bx+bw*0.36, by-h*0.030, Math.max(1.6,w*0.004), Math.max(1.6,w*0.004));
    }
    // 窗灯：一排排亮方格，越靠楼顶越疏
    var cols=Math.max(3, Math.round(bw/(w*0.016)));
    var rows=Math.max(4, Math.round(bh/(h*0.042)));
    for (j=0;j<rows;j++){
      for (k=0;k<cols;k++){
        var on=hash(seed+i*29.7+j*7.3+k*3.1);
        if (on < 0.40+j*0.02) continue;
        c.fillStyle = (on>0.94) ? 'rgba(186,222,255,0.80)'
                                : 'rgba(255,204,118,'+(0.42+0.46*on).toFixed(2)+')';
        c.fillRect(bx+bw*(k+0.22)/cols, by+bh*(j+0.26)/rows,
                   Math.max(1, bw*0.42/cols), Math.max(1, bh*0.34/rows));
      }
    }
  }
  // 岸线灯带 + 江面竖向倒影（一条条拉长的灯光）
  c.fillStyle='rgba(255,206,138,0.34)';
  c.fillRect(x, base-1, w, 1.6);
  for (i=0;i<26;i++){
    var rx=x+w*hash(seed+i*5.9), rl=h*(0.05+hash(seed+i*2.7)*0.16);
    c.fillStyle='rgba(255,198,120,'+(0.10+0.16*hash(seed+i*8.3)).toFixed(2)+')';
    c.fillRect(rx, base+1.5, Math.max(1, w*0.006), rl);
    c.fillStyle='rgba(150,196,240,'+(0.05+0.08*hash(seed+i*4.1)).toFixed(2)+')';
    c.fillRect(rx+Math.max(1,w*0.004), base+1.5, Math.max(1, w*0.004), rl*0.7);
  }
}
function buildWallTex(lv, w){
  var key = lv.id+'|'+w.id+'|'+((IMGS[lv.area]&&IMGS[lv.area].width)?1:0);
  if (TEX[key]) return TEX[key];
  var pxPerM = 72;
  var tw = Math.max(16, Math.round(w.len*pxPerM));
  var th = Math.max(16, Math.round(ROOM.H*pxPerM));
  var cv = null;
  try {
    if (typeof document!=='undefined' && document.createElement) cv=document.createElement('canvas');
    else if (typeof wx!=='undefined' && wx.createCanvas) cv=wx.createCanvas();
  } catch(e){ cv=null; }
  if (!cv) return null;
  cv.width=tw; cv.height=th;
  var c = cv.getContext('2d');
  var base = lv.room.wallCol, style = lv.room.wall || 'plaster', accent = lv.room.accent;
  var crownH = Math.round(pxPerM*0.10);
  var baseH  = Math.round(pxPerM*0.12);
  var wainTop= Math.round(th*(lv.room.office ? 0.70 : 0.60));
  var seed = hash(lv.id.length*3 + w.id.charCodeAt(0));

  /* 0) 无框落地玻璃幕墙（观景厅主视野面）：整面玻璃只有极窄上下铝框 + 细竖梃，
   *    玻璃外面是夜景——沿江楼群灯火、江面倒影、远处跨江大桥。 */
  if (lv.room.glass === w.id){
    var gTop=Math.round(pxPerM*0.055), gBot=Math.round(pxPerM*0.11);
    var gy0=gTop, gh=Math.max(16, th-gTop-gBot);
    nightCity(c, 0, gy0, tw, gh, seed+7);          // 窗外夜色（楼群 + 江面 + 灯影）
    drawNightSkyline(c, 0, gy0, tw, gh, seed+31);  // 近景沿江楼群剪影 + 江面倒影
    drawRiverBridge(c, 0, gy0, tw, gh, seed+21);   // 远处的大桥
    // 城市灯火整体提一档：幕墙是这间厅的主光源，玻璃里的夜景不能压成一块死黑
    c.save();
    c.globalCompositeOperation='lighter';
    var glow6=c.createLinearGradient(0,gy0+gh*0.22,0,gy0+gh);
    glow6.addColorStop(0,'rgba(120,168,224,0.05)');
    glow6.addColorStop(0.52,'rgba(196,150,96,0.06)');
    glow6.addColorStop(1,'rgba(255,186,120,0.08)');
    c.fillStyle=glow6; c.fillRect(0,gy0+gh*0.22,tw,gh*0.78);
    c.restore();
    // 玻璃内侧的一层冷反光：上冷下暖（室内灯映在玻璃下沿）
    var grefl=c.createLinearGradient(0,gy0,0,gy0+gh);
    grefl.addColorStop(0,'rgba(148,190,236,0.12)');
    grefl.addColorStop(0.55,'rgba(120,160,210,0.02)');
    grefl.addColorStop(1,'rgba(255,206,150,0.10)');
    c.fillStyle=grefl; c.fillRect(0,gy0,tw,gh);
    // 两道斜向玻璃反光（方向一致，玻璃才像有厚度）
    for (var gr2=0; gr2<2; gr2++){
      var gOff=gr2? tw*0.30 : 0;
      c.fillStyle = gr2 ? 'rgba(214,234,255,0.045)' : 'rgba(214,234,255,0.085)';
      c.beginPath();
      c.moveTo(gOff+tw*0.04, gy0); c.lineTo(gOff+tw*0.16, gy0);
      c.lineTo(gOff+tw*0.04, gy0+gh); c.lineTo(gOff-tw*0.08, gy0+gh);
      c.closePath(); c.fill();
    }
    // 细铝竖梃（每 1.6m 一根，宽不到 5cm，不带横档）
    var mul=Math.max(3, Math.round(pxPerM*0.045));
    var mstep=Math.round(pxPerM*1.6);
    for (var gx5=mstep; gx5<tw-mul; gx5+=mstep){
      c.fillStyle='rgba(0,0,0,0.50)'; c.fillRect(gx5+mul-2, gy0, 2, gh);
      c.fillStyle='#232A33'; c.fillRect(gx5, gy0, mul, gh);
      c.fillStyle='rgba(206,228,255,0.34)'; c.fillRect(gx5, gy0, 1.4, gh);
    }
    // 上下极窄铝框 + 玻璃入槽的暗缝
    c.fillStyle='#1B2129'; c.fillRect(0,0,tw,gTop); c.fillRect(0,th-gBot,tw,gBot);
    c.fillStyle='rgba(224,238,255,0.30)'; c.fillRect(0,gTop-2,tw,1.6);
    c.fillStyle='rgba(0,0,0,0.60)'; c.fillRect(0,gTop,tw,Math.max(2,pxPerM*0.028));
    c.fillStyle='rgba(0,0,0,0.55)'; c.fillRect(0,th-gBot-Math.max(2,pxPerM*0.028),tw,Math.max(2,pxPerM*0.028));
    c.fillStyle='rgba(224,238,255,0.16)'; c.fillRect(0,th-gBot-1,tw,1.6);
    // 顶部压暗 + 墙脚接触阴影：和别的墙面同一个收口
    var gtop=c.createLinearGradient(0,0,0,gTop+pxPerM*0.34);
    gtop.addColorStop(0,'rgba(6,10,16,0.55)'); gtop.addColorStop(1,'rgba(6,10,16,0)');
    c.fillStyle=gtop; c.fillRect(0,0,tw,gTop+pxPerM*0.34);
    var gbot=c.createLinearGradient(0,th-pxPerM*0.22,0,th);
    gbot.addColorStop(0,'rgba(0,0,0,0)'); gbot.addColorStop(1,'rgba(0,0,0,0.46)');
    c.fillStyle=gbot; c.fillRect(0,th-pxPerM*0.22,tw,pxPerM*0.22);
    TEX[key]=cv; return cv;
  }

  // 1) 上墙底：纵向明暗（顶部压暗，中部受光）
  var g = c.createLinearGradient(0,0,0,th);
  if (style==='wood'){
    // 木墙：顶压得更黑、中部留一点受光、墙脚回到暗部，画面才有立体感
    g.addColorStop(0, shade(base,-0.46));
    g.addColorStop(0.20, shade(base,-0.14));
    g.addColorStop(0.55, shade(base,0.10));
    g.addColorStop(0.82, shade(base,-0.04));
    g.addColorStop(1, shade(base,-0.26));
  } else {
    g.addColorStop(0, shade(base,-0.24));
    g.addColorStop(0.18, shade(base,0.02));
    g.addColorStop(0.62, shade(base,0.14));
    g.addColorStop(1, shade(base,-0.04));
  }
  c.fillStyle=g; c.fillRect(0,0,tw,th);

  // 2) 墙面材质
  if (style==='wood'){
    /* 老木墙：竖向整板到顶（不做护墙板），逐板画木纹、节疤、板缝、钉头，
     * 再压一层墙脚油污与顶部烟熏——这是概念图里最吃质感的部位。 */
    var board = Math.round(pxPerM*0.30);
    for (var bx=0; bx<tw; bx+=board){
      var hb = hash(seed+bx*0.031);
      var bgr = c.createLinearGradient(0,0,0,th);
      bgr.addColorStop(0,   shade(base,-0.30+(hb-0.5)*0.06));
      bgr.addColorStop(0.28,shade(base, 0.02+(hb-0.5)*0.10));
      bgr.addColorStop(0.72,shade(base, 0.07+(hb-0.5)*0.10));
      bgr.addColorStop(1,   shade(base,-0.24+(hb-0.5)*0.06));
      c.fillStyle=bgr; c.fillRect(bx,0,board,th);
      // 木纹（裁在板内，纹路不会被画到隔壁板上）
      c.save(); c.beginPath(); c.rect(bx,0,board,th); c.clip();
      for (var gi=0; gi<4; gi++){
        var gx0=bx+board*(0.16+gi*0.22)+(hash(seed+bx*0.07+gi)-0.5)*3;
        c.strokeStyle = (gi%2) ? 'rgba(255,222,176,0.055)' : 'rgba(0,0,0,0.11)';
        c.lineWidth = (gi%2)?1:1.4;
        c.beginPath(); c.moveTo(gx0,0);
        c.bezierCurveTo(gx0+5,th*0.26, gx0-6,th*0.55, gx0+3,th*0.80);
        c.bezierCurveTo(gx0+7,th*0.90, gx0-2,th*0.96, gx0+1,th);
        c.stroke();
      }
      // 节疤：一圈圈年轮 + 一点高光
      if (hash(seed+bx*0.13)>0.70){
        var kx=bx+board*(0.30+hash(seed+bx*0.19)*0.40);
        var ky=th*(0.18+hash(seed+bx*0.17)*0.58);
        c.strokeStyle='rgba(0,0,0,0.17)'; c.lineWidth=1;
        for (var kr=1; kr<=3; kr++){ c.beginPath(); c.arc(kx,ky,2.0*kr,0,Math.PI*2); c.stroke(); }
        c.fillStyle='rgba(0,0,0,0.22)'; c.beginPath(); c.arc(kx,ky,1.4,0,Math.PI*2); c.fill();
      }
      // 板面局部油光：老木头被摸亮的地方偏暖
      if (hash(seed+bx*0.23)>0.55){
        var oy=th*(0.35+hash(seed+bx*0.29)*0.4);
        var og=c.createRadialGradient(bx+board*0.5,oy,1,bx+board*0.5,oy,board*0.9);
        og.addColorStop(0,'rgba(255,206,140,0.05)'); og.addColorStop(1,'rgba(255,206,140,0)');
        c.fillStyle=og; c.fillRect(bx,oy-board,board,board*2);
      }
      c.restore();
      // 板缝：暗缝 + 右侧受光棱
      c.fillStyle='rgba(0,0,0,0.36)'; c.fillRect(bx,0,1.5,th);
      c.fillStyle='rgba(255,228,186,0.05)'; c.fillRect(bx+1.5,0,1,th);
    }
    // 立柱（沿墙每 2.2m 一根）：柱身比墙面亮一点、柱根压暗，墙才有骨架
    var postStep=Math.round(pxPerM*2.2), postW=Math.round(pxPerM*0.16);
    for (var pxs=Math.round(pxPerM*1.1); pxs<tw-postW; pxs+=postStep){
      var pg=c.createLinearGradient(pxs,0,pxs+postW,0);
      pg.addColorStop(0,'rgba(0,0,0,0.40)');
      pg.addColorStop(0.35,shade(base,0.10));
      pg.addColorStop(0.78,shade(base,-0.08));
      pg.addColorStop(1,'rgba(0,0,0,0.36)');
      c.fillStyle=pg; c.fillRect(pxs,0,postW,th);
      c.fillStyle='rgba(255,214,150,0.07)'; c.fillRect(pxs+postW*0.34,0,1.4,th);
    }
    // 横向拼板接头（错缝），只画细线，避免把整面墙切成方块
    var jointH=Math.round(pxPerM*1.75);
    for (var jy=jointH; jy<th-baseH; jy+=jointH){ c.fillStyle='rgba(0,0,0,0.12)'; c.fillRect(0,jy,tw,1.5); }
    // 钉头（沿板缝）
    c.fillStyle='rgba(12,8,5,0.42)';
    for (var nt=0; nt<Math.floor(tw/board)*3; nt++){
      var nbx=board*Math.round(hash(seed+nt*3.3)*tw/board);
      var nby=th*(0.12+hash(seed+nt*7.1)*0.72);
      c.beginPath(); c.arc(nbx,nby,1.6,0,Math.PI*2); c.fill();
    }
    // 墙脚油污（0.9m 以下最脏）
    var oilg=c.createLinearGradient(0,th*0.68,0,th);
    oilg.addColorStop(0,'rgba(16,10,6,0)');
    oilg.addColorStop(1,'rgba(16,10,6,0.42)');
    c.fillStyle=oilg; c.fillRect(0,th*0.68,tw,th*0.32);
    // 顶部烟熏
    var soot=c.createLinearGradient(0,0,0,th*0.30);
    soot.addColorStop(0,'rgba(10,7,4,0.40)');
    soot.addColorStop(1,'rgba(10,7,4,0)');
    c.fillStyle=soot; c.fillRect(0,0,tw,th*0.30);
    // 竖向水渍 / 挂痕
    for (var ws=0; ws<12; ws++){
      var wxs=tw*hash(seed+ws*4.7);
      var wwg=c.createLinearGradient(0,th*0.1,0,th*0.86);
      wwg.addColorStop(0,'rgba(12,8,5,0.16)');
      wwg.addColorStop(1,'rgba(12,8,5,0)');
      c.fillStyle=wwg;
      c.fillRect(wxs, th*0.10, pxPerM*(0.03+hash(seed+ws*8.3)*0.10), th*0.76);
    }
  } else if (style==='brick'){
    /* 青砖 + 抹灰剥落：先砌满砖，再整面盖一层抹灰，最后凿出十几个破口露砖。
     * 抹灰必须是"面"，破口必须是"点"，墙面才不会变成瓷砖格子。 */
    var bh3=Math.round(pxPerM*0.075), bw3=Math.round(pxPerM*0.235);
    for (var r3=0, y3=0; y3<th; r3++, y3+=bh3){
      var off3=(r3%2)?bw3*0.5:0;
      for (var x3=-bw3; x3<tw+bw3; x3+=bw3){
        var t3=hash(seed+r3*9.1+x3*0.07);
        c.fillStyle=shade(accent, -0.42 + (t3-0.5)*0.24);
        c.fillRect(x3+off3+1, y3+1, bw3-3, bh3-3);
      }
    }
    c.fillStyle='rgba(196,182,158,0.18)';
    for (y3=0; y3<th; y3+=bh3) c.fillRect(0,y3,tw,1);
    // 整面抹灰（盖住砖，只留缝的暗影）
    var plac=c.createLinearGradient(0,0,0,th);
    plac.addColorStop(0, shade(base,-0.20));
    plac.addColorStop(0.35, shade(base,0.03));
    plac.addColorStop(0.75, shade(base,0.07));
    plac.addColorStop(1, shade(base,-0.16));
    c.fillStyle=plac; c.fillRect(0,0,tw,th);
    // 抹灰的斑驳：大块深浅不一的灰皮
    for (var pt=0; pt<26; pt++){
      var ptx=tw*hash(seed+pt*3.7), pty=th*hash(seed+pt*5.3);
      var ptw2=pxPerM*(0.5+hash(seed+pt*7.1)*1.5), pth2=pxPerM*(0.4+hash(seed+pt*9.7)*1.2);
      c.fillStyle='rgba(255,248,232,'+(0.03+0.05*hash(seed+pt*2.3)).toFixed(3)+')';
      c.beginPath(); c.ellipse(ptx,pty,ptw2*0.5,pth2*0.5,hash(seed+pt)*3,0,Math.PI*2); c.fill();
    }
    // 破口：不规则多边形，露出砖与灰口
    for (var hole=0; hole<13; hole++){
      var hx0=tw*hash(seed+hole*4.9), hy0=th*(0.12+hash(seed+hole*6.7)*0.72);
      var hr=pxPerM*(0.10+hash(seed+hole*8.3)*0.34);
      c.beginPath();
      for (var v=0; v<7; v++){
        var ang=v/7*Math.PI*2, rr=hr*(0.55+hash(seed+hole*11.3+v*2.1)*0.75);
        var vx=hx0+Math.cos(ang)*rr, vy=hy0+Math.sin(ang)*rr*1.25;
        if (v===0) c.moveTo(vx,vy); else c.lineTo(vx,vy);
      }
      c.closePath();
      c.fillStyle='rgba(120,74,50,0.92)'; c.fill();
      c.strokeStyle='rgba(236,224,200,0.35)'; c.lineWidth=1.5; c.stroke();
      // 破口里再补两块砖色，别是一片死红
      c.fillStyle='rgba(88,54,36,0.55)';
      c.fillRect(hx0-hr*0.6, hy0-hr*0.1, hr*1.1, Math.max(1,hr*0.22));
      c.fillRect(hx0-hr*0.4, hy0+hr*0.3, hr*0.9, Math.max(1,hr*0.18));
    }
    // 顶部烟熏 + 墙脚返潮
    var sk3=c.createLinearGradient(0,0,0,th*0.28);
    sk3.addColorStop(0,'rgba(24,18,12,0.50)'); sk3.addColorStop(1,'rgba(24,18,12,0)');
    c.fillStyle=sk3; c.fillRect(0,0,tw,th*0.28);
    var wk3=c.createLinearGradient(0,th*0.60,0,th);
    wk3.addColorStop(0,'rgba(20,16,10,0)'); wk3.addColorStop(1,'rgba(20,16,10,0.46)');
    c.fillStyle=wk3; c.fillRect(0,th*0.60,tw,th*0.40);
    // 烟道 / 水渍挂痕
    for (var bst=0; bst<10; bst++){
      var bxx=tw*hash(seed+bst*6.1);
      var bg3=c.createLinearGradient(0,0,0,th*0.55);
      bg3.addColorStop(0,'rgba(28,20,13,0.22)'); bg3.addColorStop(1,'rgba(28,20,13,0)');
      c.fillStyle=bg3;
      c.fillRect(bxx, 0, pxPerM*(0.04+hash(seed+bst*2.7)*0.10), th*0.5);
    }
  } else if (style==='stone'){
    var bh2=Math.round(pxPerM*0.34), bw2=Math.round(pxPerM*0.72);
    for (var row=0, yy=0; yy<th; row++, yy+=bh2){
      var off=(row%2)?bw2*0.5:0;
      for (var xx=-bw2; xx<tw+bw2; xx+=bw2){
        c.fillStyle=shade(base, (hash(seed+row*7+xx*0.05)-0.45)*0.16);
        c.fillRect(xx+off, yy, bw2-2, bh2-2);
      }
    }
    c.strokeStyle='rgba(0,0,0,0.22)'; c.lineWidth=1;
    for (yy=0; yy<th; yy+=bh2){ c.beginPath(); c.moveTo(0,yy); c.lineTo(tw,yy); c.stroke(); }
  } else if (style==='concrete'){
    if (lv.room.steel){
      /* 机房：锈绿钢板 + 密集铆钉 + 红色安全色条（原来那面干净灰板撑不起"机房"） */
      var pw5=Math.round(pxPerM*1.20), ph5=Math.round(pxPerM*0.95);
      for (var pr5=0, py5=0; py5<th; pr5++, py5+=ph5){
        var off5=(pr5%2)?pw5*0.5:0;
        for (var px6=-pw5; px6<tw+pw5; px6+=pw5){
          var t5=hash(seed+pr5*9.7+px6*0.031);
          var pg5=c.createLinearGradient(px6+off5,0,px6+off5+pw5,0);
          pg5.addColorStop(0, shade('#3F5242', -0.20+(t5-0.5)*0.14));
          pg5.addColorStop(0.42, shade('#4E6450', 0.06+(t5-0.5)*0.12));
          pg5.addColorStop(1, shade('#36473B', -0.24+(t5-0.5)*0.12));
          c.fillStyle=pg5; c.fillRect(px6+off5+1, py5+1, pw5-2, ph5-2);
          // 锈迹：从板缝往下淌的锈道 + 板角一块锈斑
          c.fillStyle='rgba(140,74,46,0.16)';
          c.fillRect(px6+off5+pw5*(0.2+hash(seed+px6*0.7)*0.6), py5, pxPerM*0.05, ph5);
          if (hash(seed+px6*0.13+pr5)>0.62){
            c.fillStyle='rgba(150,80,48,0.22)';
            c.beginPath();
            c.ellipse(px6+off5+pw5*(0.25+hash(seed+px6*0.9)*0.5),
                      py5+ph5*(0.2+hash(seed+px6*1.7+5)*0.6),
                      pxPerM*(0.10+hash(seed+px6*2.3)*0.16), pxPerM*(0.07+hash(seed+px6*3.1)*0.10),
                      hash(seed+px6)*3, 0, Math.PI*2);
            c.fill();
          }
        }
      }
      // 板缝
      c.fillStyle='rgba(10,14,12,0.42)';
      for (py5=0; py5<th; py5+=ph5) c.fillRect(0,py5,tw,2);
      // 密集铆钉：每块板沿四角与中线各一列
      for (py5=ph5*0.5; py5<th; py5+=ph5){
        for (px6=Math.round(pxPerM*0.22); px6<tw; px6+=Math.round(pxPerM*0.30)){
          c.fillStyle='rgba(16,20,18,0.52)';
          c.beginPath(); c.arc(px6, py5, 2.2, 0, Math.PI*2); c.fill();
          c.fillStyle='rgba(196,210,190,0.24)';
          c.beginPath(); c.arc(px6-0.7, py5-0.7, 0.9, 0, Math.PI*2); c.fill();
        }
      }
      // 红色安全色条（保留机房的警示色）：一条横带 + 上下白边
      var bandY=Math.round(th*0.56), bandH=Math.max(6, Math.round(pxPerM*0.13));
      c.fillStyle='rgba(176,48,34,0.88)'; c.fillRect(0,bandY,tw,bandH);
      c.fillStyle='rgba(240,214,180,0.55)';
      c.fillRect(0,bandY-2,tw,2); c.fillRect(0,bandY+bandH,tw,2);
      c.fillStyle='rgba(0,0,0,0.28)'; c.fillRect(0,bandY+bandH+2,tw,3);
      // 墙脚油污与顶部压暗
      var gs5=c.createLinearGradient(0,th*0.72,0,th);
      gs5.addColorStop(0,'rgba(10,9,7,0)'); gs5.addColorStop(1,'rgba(10,9,7,0.50)');
      c.fillStyle=gs5; c.fillRect(0,th*0.72,tw,th*0.28);
      var sk5=c.createLinearGradient(0,0,0,th*0.24);
      sk5.addColorStop(0,'rgba(8,10,9,0.44)'); sk5.addColorStop(1,'rgba(8,10,9,0)');
      c.fillStyle=sk5; c.fillRect(0,0,tw,th*0.24);
      // 竖向油痕
      for (var oi5=0; oi5<9; oi5++){
        var ox5=tw*hash(seed+oi5*5.3);
        c.fillStyle='rgba(12,12,10,0.18)';
        c.fillRect(ox5, th*(0.1+hash(seed+oi5*2.9)*0.3), pxPerM*(0.04+hash(seed+oi5*7.1)*0.12), th*0.5);
      }
    } else {
    /* 涂鸦工作室（lv9）：整面墙是画出来的——混凝土底 + 大色块 + 喷漆字 + 箭头 + 滴流 */
    if (lv.room.spray){
      graffitiWall(c, tw, th, pxPerM, seed);
      var gs7=c.createLinearGradient(0,th*0.74,0,th);
      gs7.addColorStop(0,'rgba(8,8,10,0)'); gs7.addColorStop(1,'rgba(8,8,10,0.46)');
      c.fillStyle=gs7; c.fillRect(0,th*0.74,tw,th*0.26);
      var sk7=c.createLinearGradient(0,0,0,th*0.22);
      sk7.addColorStop(0,'rgba(6,6,9,0.46)'); sk7.addColorStop(1,'rgba(6,6,9,0)');
      c.fillStyle=sk7; c.fillRect(0,0,tw,th*0.22);
    } else {
    var panel=Math.round(pxPerM*1.5);
    c.strokeStyle='rgba(0,0,0,0.18)'; c.lineWidth=2;
    for (var sx0=0; sx0<tw; sx0+=panel){ c.beginPath(); c.moveTo(sx0,0); c.lineTo(sx0,th); c.stroke(); }
    for (var sy0=0; sy0<th; sy0+=panel){ c.beginPath(); c.moveTo(0,sy0); c.lineTo(tw,sy0); c.stroke(); }
    // 水渍与锈痕
    for (var st=0; st<10; st++){
      var gs=c.createLinearGradient(0,0,0,th*0.5);
      gs.addColorStop(0,'rgba(30,22,16,0.16)'); gs.addColorStop(1,'rgba(30,22,16,0)');
      c.fillStyle=gs;
      c.fillRect(tw*hash(seed+st*3), 0, pxPerM*(0.1+hash(seed+st*5)*0.25), th*0.45);
    }
    // 螺栓
    c.fillStyle='rgba(20,22,24,0.5)';
    for (var rv=0; rv<8; rv++){
      c.beginPath(); c.arc(tw*hash(seed+rv*7), th*hash(seed+rv*11), 2.4, 0, Math.PI*2); c.fill();
    }
    }
    }
  } else if (lv.room.office){
    /* 老经理室：斑驳白墙 + 深棕木护墙板（原来那面橄榄绿壁纸太"新"，撑不起 1950 年） */
    // 上段：白灰墙（上暗下亮，墙脚返潮）
    var wg5=c.createLinearGradient(0,0,0,wainTop);
    wg5.addColorStop(0,'#C9C2B2'); wg5.addColorStop(0.35,'#E4DECD');
    wg5.addColorStop(0.78,'#EFE9D9'); wg5.addColorStop(1,'#DED6C4');
    c.fillStyle=wg5; c.fillRect(0,0,tw,wainTop);
    // 泛黄污斑
    for (var bp5=0; bp5<30; bp5++){
      var bpx5=tw*hash(seed+bp5*3.1), bpy5=wainTop*hash(seed+bp5*5.7);
      var bpr5=pxPerM*(0.16+hash(seed+bp5*7.3)*0.70);
      var bgr5=c.createRadialGradient(bpx5,bpy5,0.5,bpx5,bpy5,bpr5);
      bgr5.addColorStop(0,'rgba(146,128,94,'+(0.04+0.08*hash(seed+bp5*2.1)).toFixed(3)+')');
      bgr5.addColorStop(1,'rgba(146,128,94,0)');
      c.fillStyle=bgr5; c.beginPath(); c.arc(bpx5,bpy5,bpr5,0,Math.PI*2); c.fill();
    }
    // 剥落露灰的疤（不规则多边形，露出底下的灰浆）
    for (var hp5=0; hp5<7; hp5++){
      var hx5=tw*hash(seed+hp5*4.7), hy5=wainTop*(0.15+hash(seed+hp5*6.3)*0.7);
      var hr5=pxPerM*(0.10+hash(seed+hp5*8.1)*0.26);
      c.beginPath();
      for (var v5=0; v5<7; v5++){
        var a5=v5/7*Math.PI*2, r5=hr5*(0.55+hash(seed+hp5*11.9+v5*2.3)*0.80);
        var tx5=hx5+Math.cos(a5)*r5, ty5=hy5+Math.sin(a5)*r5*1.15;
        if (v5===0) c.moveTo(tx5,ty5); else c.lineTo(tx5,ty5);
      }
      c.closePath();
      c.fillStyle='rgba(150,142,126,0.85)'; c.fill();
      c.strokeStyle='rgba(250,244,228,0.55)'; c.lineWidth=1.4; c.stroke();
    }
    // 细裂纹
    c.strokeStyle='rgba(96,88,74,0.22)'; c.lineWidth=1;
    for (var cr5=0; cr5<6; cr5++){
      var cxs=tw*hash(seed+cr5*7.3), cys=wainTop*0.1;
      c.beginPath(); c.moveTo(cxs,cys);
      for (var cs5=1; cs5<=5; cs5++)
        c.lineTo(cxs+(hash(seed+cr5*3.1+cs5)*2-1)*pxPerM*0.12, cys+wainTop*cs5/5);
      c.stroke();
    }
    // 下段：深棕木护墙板（竖向分格 + 内凹面板 + 上沿双线脚）
    var panY=wainTop, panH=Math.max(8, th-panY-baseH);
    var pwbg=c.createLinearGradient(0,panY,0,th-baseH);
    pwbg.addColorStop(0,'#5E4229'); pwbg.addColorStop(0.55,'#4A3320'); pwbg.addColorStop(1,'#372513');
    c.fillStyle=pwbg; c.fillRect(0,panY,tw,panH);
    var pstep5=Math.max(24, Math.round(pxPerM*0.92));
    for (var pxp=0; pxp<tw; pxp+=pstep5){
      c.fillStyle='rgba(0,0,0,0.40)'; c.fillRect(pxp, panY, 2, panH);
      c.fillStyle='rgba(255,226,180,0.07)'; c.fillRect(pxp+2, panY, 1.4, panH);
      c.strokeStyle='rgba(0,0,0,0.32)'; c.lineWidth=2;
      c.strokeRect(pxp+pstep5*0.13, panY+panH*0.22, pstep5*0.74, panH*0.54);
      c.strokeStyle='rgba(255,220,170,0.10)'; c.lineWidth=1;
      c.strokeRect(pxp+pstep5*0.13+2, panY+panH*0.22+2, pstep5*0.74, panH*0.54);
    }
    // 护墙板上沿：两道线脚 + 一道投影
    c.fillStyle='#6E4E30'; c.fillRect(0,panY-7,tw,8);
    c.fillStyle='rgba(255,234,196,0.22)'; c.fillRect(0,panY-7,tw,1.6);
    c.fillStyle='rgba(0,0,0,0.46)'; c.fillRect(0,panY+1,tw,2.5);
  } else if (lv.room.paper === 'floral'){
    /* lv7 穿楼客厅：老式碎花壁纸——米黄底 + 泛黄污斑 + 错行规则排布的小碎花
     * （四瓣花 + 花心 + 两片叶），上下各压一道细花边，墙脚受潮发黄。 */
    var fbg=c.createLinearGradient(0,0,0,th);
    fbg.addColorStop(0, shade('#D8C9A6',-0.30));
    fbg.addColorStop(0.20, shade('#D8C9A6', 0.02));
    fbg.addColorStop(0.60, shade('#D8C9A6', 0.12));
    fbg.addColorStop(1, shade('#D8C9A6',-0.18));
    c.fillStyle=fbg; c.fillRect(0,0,tw,th);
    // 泛黄 / 水渍云斑（壁纸用久了会一块块发黄）
    for (var fp=0; fp<28; fp++){
      var fpx=tw*hash(seed+fp*3.9), fpy=th*hash(seed+fp*5.1);
      var fpr=pxPerM*(0.16+hash(seed+fp*8.7)*0.72);
      var fgr=c.createRadialGradient(fpx,fpy,0.5,fpx,fpy,fpr);
      fgr.addColorStop(0,'rgba(152,118,58,'+(0.05+0.09*hash(seed+fp*2.7)).toFixed(3)+')');
      fgr.addColorStop(1,'rgba(152,118,58,0)');
      c.fillStyle=fgr; c.beginPath(); c.arc(fpx,fpy,fpr,0,Math.PI*2); c.fill();
    }
    // 碎花：错行排布，每朵四瓣 + 花心 + 一片叶
    var fsx=Math.round(pxPerM*0.40), fsy=Math.round(pxPerM*0.36), row3=0;
    for (var fy3=fsy*0.55; fy3<th-baseH; fy3+=fsy, row3++){
      for (var fx3=(row3%2 ? fsx*0.5 : 0); fx3<tw; fx3+=fsx){
        var petal=pxPerM*0.070*(0.90+hash(seed+fx3*0.13+fy3*0.07)*0.22);
        var rot3=hash(seed+fx3*0.07+fy3*0.11)*6.28;
        c.fillStyle='rgba(172,112,102,0.40)';
        for (var pt3=0; pt3<4; pt3++){
          var pa3=rot3+pt3*Math.PI/2;
          c.beginPath();
          c.ellipse(fx3+Math.cos(pa3)*petal*0.72, fy3+Math.sin(pa3)*petal*0.72,
                    petal*0.56, petal*0.44, pa3, 0, Math.PI*2);
          c.fill();
        }
        c.fillStyle='rgba(194,152,74,0.42)';
        c.beginPath(); c.arc(fx3,fy3,petal*0.26,0,Math.PI*2); c.fill();
        c.fillStyle='rgba(110,120,70,0.30)';
        c.beginPath();
        c.ellipse(fx3-petal*1.30, fy3+petal*1.24, petal*0.72, petal*0.30, -0.55, 0, Math.PI*2);
        c.fill();
      }
    }
    // 上下花边：一道深线 + 一排小点
    c.fillStyle='rgba(150,116,66,0.42)';
    c.fillRect(0, Math.round(pxPerM*0.18), tw, 2);
    c.fillRect(0, th-baseH-Math.round(pxPerM*0.14), tw, 2);
    for (var bd=0; bd<tw; bd+=Math.round(pxPerM*0.11)){
      c.beginPath(); c.arc(bd, Math.round(pxPerM*0.26), 1.6, 0, Math.PI*2); c.fill();
      c.beginPath(); c.arc(bd, th-baseH-Math.round(pxPerM*0.22), 1.6, 0, Math.PI*2); c.fill();
    }
    // 墙脚返潮（0.9m 以下发黄发暗）
    var fwk=c.createLinearGradient(0,th*0.66,0,th);
    fwk.addColorStop(0,'rgba(96,74,40,0)');
    fwk.addColorStop(1,'rgba(96,74,40,0.34)');
    c.fillStyle=fwk; c.fillRect(0,th*0.66,tw,th*0.34);
  } else {
    // plaster：细竖条纹壁纸
    var strip=Math.round(pxPerM*0.44);
    for (var sp=0; sp<tw; sp+=strip){
      if (Math.floor(sp/strip)%2===0){
        c.fillStyle='rgba(255,255,255,0.035)'; c.fillRect(sp,0,strip,th);
      }
      c.fillStyle='rgba(0,0,0,0.05)'; c.fillRect(sp,0,1,th);
    }
    // 壁纸暗花
    c.fillStyle='rgba(255,255,255,0.05)';
    for (var dy=wainTop*0.2; dy<wainTop*0.92; dy+=pxPerM*0.34){
      for (var dx=(Math.floor(dy)%2)?strip*0.5:0; dx<tw; dx+=strip){
        c.beginPath(); c.arc(dx, dy, pxPerM*0.035, 0, Math.PI*2); c.fill();
      }
    }
    c.fillStyle=shade(base,-0.12); c.fillRect(0,wainTop,tw,th-wainTop-baseH);
  }

  // 3) 腰线（护墙板上沿线脚；木墙/砖墙/老办公室的白墙+木护墙板不切腰线）
  if (style!=='wood' && style!=='brick' && !lv.room.office && !lv.room.paper && !lv.room.spray){
    c.fillStyle = style==='stone' ? shade(base,-0.42) : shade(accent,-0.25);
    c.fillRect(0,wainTop-4,tw,5);
    c.fillStyle='rgba(255,240,210,0.14)'; c.fillRect(0,wainTop-5,tw,2);
    c.fillStyle='rgba(0,0,0,0.22)'; c.fillRect(0,wainTop+1,tw,3);
  }

  // 4) 顶角线 / 踢脚线
  c.fillStyle=style==='wood'?shade(base,-0.34):shade(base,0.18); c.fillRect(0,0,tw,crownH);
  if (style==='wood'){
    c.fillStyle='rgba(255,226,180,0.10)'; c.fillRect(0,crownH-2,tw,1);
  }
  c.fillStyle='rgba(0,0,0,0.30)'; c.fillRect(0,crownH,tw,3);
  var bg2=c.createLinearGradient(0,th-baseH,0,th);
  bg2.addColorStop(0, shade(base,-0.34)); bg2.addColorStop(1, shade(base,-0.58));
  c.fillStyle=bg2; c.fillRect(0,th-baseH,tw,baseH);
  c.fillStyle='rgba(255,238,205,0.12)'; c.fillRect(0,th-baseH,tw,2);
  c.fillStyle='rgba(0,0,0,0.22)'; c.fillRect(0,th-3,tw,3);
  // 踢脚线上沿的环境光遮蔽：墙脚被家具/地面反光压暗，落地感才稳
  var ao=c.createLinearGradient(0,th-baseH-pxPerM*0.34,0,th-baseH);
  ao.addColorStop(0,'rgba(0,0,0,0)');
  ao.addColorStop(0.6,'rgba(0,0,0,0.14)');
  ao.addColorStop(1,'rgba(0,0,0,0.34)');
  c.fillStyle=ao; c.fillRect(0,th-baseH-pxPerM*0.34,tw,pxPerM*0.34);
  // 墙与地面的接触阴影
  var aof=c.createLinearGradient(0,th-pxPerM*0.10,0,th);
  aof.addColorStop(0,'rgba(0,0,0,0)'); aof.addColorStop(1,'rgba(0,0,0,0.42)');
  c.fillStyle=aof; c.fillRect(0,th-pxPerM*0.10,tw,pxPerM*0.10);

  // 5) 两扇窗：洞口内凹 + 窗套 + 窗台 + 窗帘布褶（窗是房间的主要光源）
  if (lv.room.window === w.id){
    var img = IMGS[lv.area];
    var dark = isNightRoom(lv);
    var ww = Math.round(tw*(dark?0.27:0.24)), wh = Math.round(th*(dark?0.80:0.52));
    var wy0 = Math.round(th*(dark?0.055:0.17));
    var positions=[Math.round(tw*0.25), Math.round(tw*0.75)-ww];
    for (var pi=0; pi<positions.length; pi++){
      var wx0=positions[pi];
      // 窗外围墙厚阴影（洞口比玻璃大一整圈）
      c.fillStyle='rgba(0,0,0,0.42)'; c.fillRect(wx0-12, wy0-12, ww+24, wh+24);
      c.fillStyle=shade(base,-0.66); c.fillRect(wx0-9, wy0-9, ww+18, wh+18);
      // 内凹斜面：上暗下亮、左右各一半，模拟窗洞厚度
      var reveal=8;
      var rg1=c.createLinearGradient(0,wy0-reveal,0,wy0);
      rg1.addColorStop(0, shade(base,-0.80)); rg1.addColorStop(1, shade(base,-0.34));
      c.fillStyle=rg1; c.fillRect(wx0-reveal, wy0-reveal, ww+reveal*2, reveal);
      var rgL=c.createLinearGradient(wx0-reveal,0,wx0,0);
      rgL.addColorStop(0, shade(base,-0.72)); rgL.addColorStop(1, shade(base,-0.30));
      c.fillStyle=rgL; c.fillRect(wx0-reveal, wy0, reveal, wh);
      var rgR=c.createLinearGradient(wx0+ww,0,wx0+ww+reveal,0);
      rgR.addColorStop(0, shade(base,-0.30)); rgR.addColorStop(1, shade(base,-0.72));
      c.fillStyle=rgR; c.fillRect(wx0+ww, wy0, reveal, wh);
      // 窗套（细木框）
      c.fillStyle=shade(base,-0.46); c.fillRect(wx0-5, wy0-5, ww+10, wh+10);
      c.fillStyle=shade(base,0.10);  c.fillRect(wx0-3, wy0-3, ww+6, wh+6);
      c.fillStyle=shade(base,-0.22); c.fillRect(wx0-1, wy0-1, ww+2, wh+2);
      if (dark){
        // 夜色山城（替代白天实景照片）：远山、江面、楼群灯点
        nightCity(c, wx0, wy0, ww, wh, seed+pi*13);
        var lat = lv.room.lattice || [6,8];
        latticeGrid(c, wx0, wy0, ww, wh, lat[0], lat[1], 1);
      } else {
        if (img && img.width && drawPhotoFill(c, img, wx0, wy0, ww, wh)){ /* 实景照片 */ }
        else skyWindow(c, wx0, wy0, ww, wh, lv, seed+pi*13);
        if (lv.room.lattice){
          // 老宅白天也走满格窗棂：木条压暗、内侧带暖边，罩在实景照片上才是"木格窗"
          var lat2 = lv.room.lattice;
          latticeGrid(c, wx0, wy0, ww, wh, lat2[0], lat2[1], 0);
        } else {
        // 玻璃反光：两道斜条，方向一致（光从窗外斜射进来）
        for (var rf=0; rf<2; rf++){
          c.fillStyle = rf? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.11)';
          c.beginPath();
          var o=rf?ww*0.26:0;
          c.moveTo(wx0+ww*0.05+o,wy0); c.lineTo(wx0+ww*0.30+o,wy0);
          c.lineTo(wx0+ww*0.10+o,wy0+wh); c.lineTo(wx0+ww*0.02+o,wy0+wh);
          c.closePath(); c.fill();
        }
        // 窗棂：竖 1 横 2，木条带受光边
        var mull=Math.max(2,ww*0.030);
        for (var mh=1; mh<3; mh++){
          c.fillStyle=shade(base,-0.58);
          c.fillRect(wx0, wy0+wh*mh/3-mull/2, ww, mull);
          c.fillStyle='rgba(255,244,214,0.14)';
          c.fillRect(wx0, wy0+wh*mh/3-mull/2, ww, 1);
        }
        c.fillStyle=shade(base,-0.58); c.fillRect(wx0+ww/2-mull/2, wy0, mull, wh);
        c.fillStyle='rgba(255,244,214,0.14)'; c.fillRect(wx0+ww/2-mull/2, wy0, 1, wh);
        }
      }
      // 木百叶：一片片横向木叶压在窗上，叶缝里透出窗外的强光（阳光被切成条）
      if (lv.room.blinds === w.id){
        var slat=Math.max(4, Math.round(wh/20));
        for (var sy6=wy0; sy6<wy0+wh; sy6+=slat){
          var sh6=Math.max(2, slat*0.80);
          var sg6=c.createLinearGradient(0,sy6,0,sy6+sh6);
          sg6.addColorStop(0,'#A67544'); sg6.addColorStop(0.30,'#835326');
          sg6.addColorStop(0.72,'#5C3A1C'); sg6.addColorStop(1,'#33220F');
          c.fillStyle=sg6; c.fillRect(wx0, sy6, ww, sh6);
          // 叶尖受光 + 叶下的硬投影
          c.fillStyle='rgba(240,214,166,0.42)'; c.fillRect(wx0, sy6, ww, 1.2);
          c.fillStyle='rgba(255,248,224,0.86)';
          c.fillRect(wx0, sy6+sh6, ww, Math.max(1, slat-sh6));
          c.fillStyle='rgba(0,0,0,0.30)';
          c.fillRect(wx0, sy6+sh6+Math.max(1, slat-sh6)-1, ww, 1);
        }
        // 两侧竖木梃 + 中间一根提拉绳
        c.fillStyle='#4A3018';
        c.fillRect(wx0-1, wy0, 5, wh); c.fillRect(wx0+ww-4, wy0, 5, wh);
        c.fillStyle='rgba(255,236,200,0.20)';
        c.fillRect(wx0, wy0, 1.4, wh); c.fillRect(wx0+ww-1.4, wy0, 1.4, wh);
        c.strokeStyle='rgba(60,44,26,0.85)'; c.lineWidth=1.6;
        c.beginPath(); c.moveTo(wx0+ww*0.5, wy0); c.lineTo(wx0+ww*0.5, wy0+wh); c.stroke();
        // 百叶把窗光切成一片暖雾（窗洞里的整体色温升高）
        var bwarm=c.createLinearGradient(wx0,wy0,wx0,wy0+wh);
        bwarm.addColorStop(0,'rgba(255,214,150,0.06)');
        bwarm.addColorStop(0.5,'rgba(255,206,130,0.10)');
        bwarm.addColorStop(1,'rgba(255,214,150,0.04)');
        c.fillStyle=bwarm; c.fillRect(wx0, wy0, ww, wh);
      }
      // 木窗套：三圈线脚 + 四角托角。窗棂加密后必须有一圈厚木框兜住，
      // 不然满格窗会像"贴"在墙上（茶馆概念图里这圈窗套最抢眼）。
      if (lv.room.lattice){
        var fw1=Math.max(5, Math.round(pxPerM*0.13)), fw2=Math.max(3, Math.round(pxPerM*0.07));
        c.fillStyle=shade(base,-0.56);
        c.fillRect(wx0-fw1, wy0-fw1, ww+fw1*2, fw1);
        c.fillRect(wx0-fw1, wy0+wh, ww+fw1*2, fw1);
        c.fillRect(wx0-fw1, wy0, fw1, wh); c.fillRect(wx0+ww, wy0, fw1, wh);
        c.fillStyle=shade(base,-0.16);
        c.fillRect(wx0-fw2, wy0-fw2, ww+fw2*2, fw2);
        c.fillRect(wx0-fw2, wy0+wh, ww+fw2*2, fw2);
        c.fillRect(wx0-fw2, wy0, fw2, wh); c.fillRect(wx0+ww, wy0, fw2, wh);
        // 受光棱：光从窗外来，窗套内侧起一道暖边
        c.fillStyle='rgba(255,220,168,0.20)';
        c.fillRect(wx0-fw2, wy0-fw2, ww+fw2*2, 1);
        c.fillRect(wx0-fw2, wy0, 1, wh);
        // 四角托角（斜切一块深木，窗子有"框住"的收口）
        c.fillStyle=shade(base,-0.66);
        c.fillRect(wx0-fw1, wy0-fw1, fw1*1.5, fw1*1.5);
        c.fillRect(wx0+ww+fw1-fw1*1.5, wy0-fw1, fw1*1.5, fw1*1.5);
        c.fillRect(wx0-fw1, wy0+wh+fw1-fw1*1.5, fw1*1.5, fw1*1.5);
        c.fillRect(wx0+ww+fw1-fw1*1.5, wy0+wh+fw1-fw1*1.5, fw1*1.5, fw1*1.5);
      }
      // 窗帘：只在白天实景的房间挂；夜灯房间保持通透的满格窗，老宅不挂布帘
      if (!dark && !lv.room.nocurtain){
      // 窗帘：两侧布幔 + 铜杆 + 布褶明暗 + 系带
      var rodY=wy0-16;
      c.fillStyle='#6E5A3C'; c.fillRect(wx0-ww*0.32, rodY, ww*1.64, 5);
      c.fillStyle='rgba(255,236,190,0.22)'; c.fillRect(wx0-ww*0.32, rodY, ww*1.64, 1);
      c.beginPath(); c.arc(wx0-ww*0.32, rodY+2.5, 4.5, 0, Math.PI*2);
      c.arc(wx0+ww*1.32, rodY+2.5, 4.5, 0, Math.PI*2); c.fillStyle='#B08C46'; c.fill();
      var cw=ww*0.28, chh=wh*1.18, cy0=wy0-8;
      for (var side=0; side<2; side++){
        var cx0 = side ? wx0+ww+ww*0.04-cw*0.6 : wx0-ww*0.26;
        for (var fold=0; fold<7; fold++){
          var fw=cw/7, fx=cx0+fw*fold;
          var fg=c.createLinearGradient(fx,0,fx+fw,0);
          // 每道褶由暗到亮再到暗，布料才有起伏
          fg.addColorStop(0, shade(accent,-0.40));
          fg.addColorStop(0.42, shade(accent,-0.08));
          fg.addColorStop(0.7, shade(accent,0.06));
          fg.addColorStop(1, shade(accent,-0.34));
          c.fillStyle=fg;
          c.fillRect(fx, cy0, fw+0.8, chh);
        }
        // 系带：腰间收一道，褶子有收放
        c.fillStyle=shade(accent,-0.55);
        c.fillRect(cx0-1, cy0+chh*0.56, cw+2, 6);
        c.fillStyle='rgba(255,240,206,0.16)';
        c.fillRect(cx0-1, cy0+chh*0.56, cw+2, 1);
        // 布头压边
        c.fillStyle='rgba(0,0,0,0.24)';
        c.fillRect(cx0, cy0, cw, 3);
        c.fillStyle='rgba(0,0,0,0.18)';
        c.fillRect(cx0, cy0+chh-3, cw, 3);
      }
      }
      // 窗台：顶面受光、前脸、投影三层（夜灯房间压暗，只留一点窗光边）
      var sillK = dark ? -0.18 : 0.30;
      c.fillStyle=shade(base,sillK); c.fillRect(wx0-18, wy0+wh+7, ww+36, 7);
      c.fillStyle=shade(base,dark?-0.40:0.02); c.fillRect(wx0-18, wy0+wh+14, ww+36, 7);
      c.fillStyle=dark?'rgba(196,222,250,0.16)':'rgba(255,244,214,0.18)';
      c.fillRect(wx0-18, wy0+wh+7, ww+36, 1);
      c.fillStyle='rgba(0,0,0,0.34)'; c.fillRect(wx0-18, wy0+wh+21, ww+36, 6);
      // 窗光在墙上的晕
      var wg=c.createRadialGradient(wx0+ww/2, wy0+wh/2, 4, wx0+ww/2, wy0+wh/2, ww*0.85);
      wg.addColorStop(0, hexA('#D6E6FF',dark?0.08:0.14));
      wg.addColorStop(0.6, hexA(lv.room.light,dark?0.03:0.07));
      wg.addColorStop(1, hexA(lv.room.light,0));
      c.fillStyle=wg; c.fillRect(wx0-ww*0.6, wy0-wh*0.3, ww*2.2, wh*1.7);
    }
  }

  // 6) 角落墙阴（两面墙相交处的假 AO）
  var gl=c.createLinearGradient(0,0,pxPerM*0.55,0);
  gl.addColorStop(0,'rgba(0,0,0,0.30)'); gl.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle=gl; c.fillRect(0,0,pxPerM*0.55,th);
  var gr=c.createLinearGradient(tw,0,tw-pxPerM*0.55,0);
  gr.addColorStop(0,'rgba(0,0,0,0.30)'); gr.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle=gr; c.fillRect(tw-pxPerM*0.55,0,pxPerM*0.55,th);

  TEX[key]=cv;
  return cv;
}

/*__PROF*/ var __SKIP = (function(){
/*__PROF*/   var m=/[?&]skip=([a-z_,0-9]+)/.exec(location.search), o={};
/*__PROF*/   if(m){ var a=m[1].split(','); for(var i=0;i<a.length;i++) o[a[i]]=1; }
/*__PROF*/   return o;
/*__PROF*/ })();
/*__PROF*/ function __sk(k){ return !!__SKIP[k]; }
/*__PROF*/ var __FN = 0, __LASTLV = '';
/*__PROF*/ var __CNT = { fill:0, fillRect:0, stroke:0, img:0, grad:0, area:0, huge:0 };
/*__PROF*/ var __SUM = { n:0, fill:0, fillRect:0, stroke:0, img:0, grad:0, area:0, huge:0 };
/*__PROF*/ var __BB = [1e9,1e9,-1e9,-1e9], __PROFON = /[?&]prof/.test(location.search);
/*__PROF*/ var __pp = null, __arcArea = 0, __plen = 0, __pts = null;
/*__PROF*/ function __bb(x,y){
/*__PROF*/   if(!isFinite(x)||!isFinite(y)) return;
/*__PROF*/   if(x<-8000)x=-8000; if(x>8000)x=8000; if(y<-8000)y=-8000; if(y>8000)y=8000;
/*__PROF*/   if(x<__BB[0])__BB[0]=x; if(y<__BB[1])__BB[1]=y; if(x>__BB[2])__BB[2]=x; if(y>__BB[3])__BB[3]=y; }
/*__PROF*/ function __clipPoly(poly, axis, val, keepGreater){
/*__PROF*/   var out=[], n=poly.length, i;
/*__PROF*/   for(i=0;i<n;i++){
/*__PROF*/     var a=poly[i], b=poly[(i+1)%n];
/*__PROF*/     var av = axis? a[1]:a[0], bv = axis? b[1]:b[0];
/*__PROF*/     var ain = keepGreater ? (av>=val) : (av<=val);
/*__PROF*/     var bin = keepGreater ? (bv>=val) : (bv<=val);
/*__PROF*/     if(ain) out.push(a);
/*__PROF*/     if(ain!==bin){ var t=(val-av)/(bv-av); out.push([a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t]); }
/*__PROF*/   }
/*__PROF*/   return out;
/*__PROF*/ }
/*__PROF*/ function __polyArea(poly){
/*__PROF*/   if(!poly || poly.length<3) return 0;
/*__PROF*/   var s=0, i, n=poly.length;
/*__PROF*/   for(i=0;i<n;i++){ var a=poly[i], b=poly[(i+1)%n]; s+=a[0]*b[1]-b[0]*a[1]; }
/*__PROF*/   s=Math.abs(s)/2; return isFinite(s)?s:0;
/*__PROF*/ }
/*__PROF*/ function __profArea(){
/*__PROF*/   var raw = __polyArea(__pts);
/*__PROF*/   if(raw > 8*W*H) __CNT.huge++;
/*__PROF*/   var poly = __clipPoly(__pts||[], 0, 0, true);
/*__PROF*/   poly = __clipPoly(poly, 0, W, false);
/*__PROF*/   poly = __clipPoly(poly, 1, 0, true);
/*__PROF*/   poly = __clipPoly(poly, 1, H, false);
/*__PROF*/   var a = __polyArea(poly);
/*__PROF*/   var bw=__BB[2]-__BB[0], bh=__BB[3]-__BB[1];
/*__PROF*/   var bbc = 0;
/*__PROF*/   if(bw>0&&bh>0) bbc = Math.max(0,Math.min(W,__BB[2])-Math.max(0,__BB[0])) *
/*__PROF*/                        Math.max(0,Math.min(H,__BB[3])-Math.max(0,__BB[1]));
/*__PROF*/   if(__arcArea>0) a += Math.min(__arcArea, bbc||__arcArea);
/*__PROF*/   return Math.min(a, W*H*1.5);
/*__PROF*/ }
/*__PROF*/ function __profInstall(){
/*__PROF*/   var P = ctx.constructor.prototype;
/*__PROF*/   var obp=P.beginPath, omv=P.moveTo, oln=P.lineTo, oar=P.arc, orc=P.rect,
/*__PROF*/       ofl=P.fill, ofr=P.fillRect, ost=P.stroke, odi=P.drawImage,
/*__PROF*/       ocr=P.createLinearGradient, ocg=P.createRadialGradient;
/*__PROF*/   function reset(){ __BB[0]=1e9;__BB[1]=1e9;__BB[2]=-1e9;__BB[3]=-1e9;
/*__PROF*/     __pp=null; __arcArea=0; __plen=0; __pts=[]; }
/*__PROF*/   P.beginPath=function(){ reset(); return obp.apply(this,arguments); };
/*__PROF*/   P.moveTo=function(x,y){ __pp=[x,y]; __pts.push([x,y]); __bb(x,y); return omv.apply(this,arguments); };
/*__PROF*/   P.lineTo=function(x,y){
/*__PROF*/     if(__pp){ __plen += Math.abs(x-__pp[0])+Math.abs(y-__pp[1]); }
/*__PROF*/     __pp=[x,y]; __pts.push([x,y]); __bb(x,y); return oln.apply(this,arguments); };
/*__PROF*/   P.arc=function(x,y,r){ __arcArea += Math.PI*r*r; __pp=null; __bb(x-r,y-r); __bb(x+r,y+r); return oar.apply(this,arguments); };
/*__PROF*/   P.rect=function(x,y,w,h){ __pp=null; __arcArea += Math.abs(w*h); __bb(x,y); __bb(x+w,y+h); return orc.apply(this,arguments); };
/*__PROF*/   P.fill=function(){ __CNT.fill++; __CNT.area+=__profArea(); return ofl.apply(this,arguments); };
/*__PROF*/   P.fillRect=function(x,y,w,h){ __CNT.fillRect++;
/*__PROF*/     var a=Math.abs(w*h); if(a>8*W*H) __CNT.huge++; __CNT.area+=Math.min(a, W*H*2); return ofr.apply(this,arguments); };
/*__PROF*/   P.stroke=function(){ __CNT.stroke++; __CNT.area+=Math.min(__plen*(this.lineWidth||1), W*H); return ost.apply(this,arguments); };
/*__PROF*/   P.drawImage=function(){ __CNT.img++;
/*__PROF*/     var a=0;
/*__PROF*/     if(arguments.length>=8) a=Math.abs(arguments[6]*arguments[7]);
/*__PROF*/     else if(arguments.length>=4) a=Math.abs(arguments[3]*arguments[4]);
/*__PROF*/     if(a>8*W*H) __CNT.huge++;
/*__PROF*/     __CNT.area+=Math.min(a, W*H*2);
/*__PROF*/     return odi.apply(this,arguments); };
/*__PROF*/   P.createLinearGradient=function(){ __CNT.grad++; return ocr.apply(this,arguments); };
/*__PROF*/   P.createRadialGradient=function(){ __CNT.grad++; return ocg.apply(this,arguments); };
/*__PROF*/ }
/* ---------------- 主渲染 ---------------- */
function renderRoom(S, T){
  var lv = S.lv;
  // 行走起伏：走路时轻微上下颠 + 一点点侧向摆；站着时用呼吸的幅度
  var centre = S.walkPhase || 0;
  var moving = !!S.moving;
  var bob = moving ? Math.sin(centre) * 0.036 : Math.sin(T*1.35) * 0.007;
  var sway = moving ? Math.sin(centre*0.5) * 0.0045 : 0;
  var eye = ROOM.EYE + bob;
  // 默认视线略微下压：多留一点地面（木地板质感/反光）在画面里，与概念图构图一致
  var cam = camBasis(S.yaw + sway, (S.pitch||0) + PITCH0 + (moving ? Math.cos(centre)*0.003 : 0));
  cam.x = S.px||0; cam.z = S.pz||0;
  var walls = wallDefs();

  ctx.fillStyle = shade(lv.room.wallCol,-0.18); ctx.fillRect(0,0,W,H);

  var open = isOpenRoom(lv);
  __FN++;
  if (__PROFON && __FN === 1) __profInstall();
  __CNT.fill=0; __CNT.fillRect=0; __CNT.stroke=0; __CNT.img=0; __CNT.grad=0; __CNT.area=0; __CNT.huge=0;
  if (open && !__sk('sky')) drawNightSky(cam, eye, lv, T, S);
  if (!__sk('floor')) drawFloor(cam, eye, lv);
  if (!open){
    // 斜坡屋顶的檐口低于墙顶，必须晚于墙画，否则檐口会被墙面盖掉
    if (lv.room.roof==='slope'){
      if (!__sk('walls')) drawWalls(cam, eye, lv, walls, S.yaw);
      if (!__sk('ceil')) drawCeil(cam, eye, lv);
    } else {
      if (!__sk('ceil')) drawCeil(cam, eye, lv);
      if (!__sk('walls')) drawWalls(cam, eye, lv, walls, S.yaw);
    }
  }
  else {
    // 露天：北墙只保留传送门周围一段（观景台不能把自己看死），其余三面交给栏杆
    var nw = walls[0];
    if (lv.room.hutW){
      var hw = lv.room.hutW/2;
      nw = { id:'n', O:[-hw,0,-ROOM.Z], U:[1,0,0], N:[0,0,1], len:2*hw };
    }
    if (!__sk('walls')) drawWalls(cam, eye, lv, [nw], S.yaw);
    if (!__sk('rail')) drawDeckRail(cam, eye, lv, T);
  }
  if (!__sk('atmo')) drawAtmosphere(cam, eye, lv, T, S);
  if (!__sk('portal')) drawPortal(S, cam, eye, T);
  if (!__sk('props')) drawProps(S, cam, eye, T);
  if (!__sk('lamp')) drawLampGlow(cam, eye, lv);
  if (!open && !__sk('door')) drawDoor(cam, eye, lv);
  if (!__sk('dust')) drawDust(cam, eye, T, (lv.room && lv.room.fog) ? 34 : 16);
  if (!__sk('vig')) drawVignette(lv);
  if (__PROFON){
    __SUM.n++; __SUM.fill+=__CNT.fill; __SUM.fillRect+=__CNT.fillRect; __SUM.stroke+=__CNT.stroke;
    __SUM.img+=__CNT.img; __SUM.grad+=__CNT.grad; __SUM.area+=__CNT.area; __SUM.huge+=__CNT.huge;
    var nn = Math.max(1, __SUM.n);
    document.title = 'P|' + lv.id + '|f' + __FN + '|fill=' + (__SUM.fill/nn).toFixed(0) +
      '|rect=' + (__SUM.fillRect/nn).toFixed(0) + '|strk=' + (__SUM.stroke/nn).toFixed(0) +
      '|img=' + (__SUM.img/nn).toFixed(0) + '|grad=' + (__SUM.grad/nn).toFixed(1) +
      '|area=' + (__SUM.area/nn/1000).toFixed(0) + 'k|ovr=' + (__SUM.area/nn/(W*H)).toFixed(1) + 'x' +
      '|huge=' + (__SUM.huge/nn).toFixed(0);
  }
}

/* ---------------- 露天观景台：星空 + 城市灯海 ----------------
 * 夜空画在整屏，地面四边形后画会自动把下半屏盖住，天际线正好落在视平线上。 */
function drawNightSky(cam, eye, lv, T, S){
  var yaw = S.yaw || 0;
  var g=ctx.createLinearGradient(0,0,0,H*0.62);
  g.addColorStop(0,'#060B18'); g.addColorStop(0.45,'#0C1730');
  g.addColorStop(0.78,'#16263F'); g.addColorStop(1,'#2A3A48');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H*0.62);
  // 星点（随转身横向平移，像真的天空在转）
  var off=-yaw*FOCAL*0.35;
  for (var i=0;i<90;i++){
    var sx=((hash(i*3.7)*2-1)*W*1.6 + off) % (W*1.6); if (sx<0) sx+=W*1.6;
    var sy=hash(i*7.3+1)*H*0.40;
    if (sx<0||sx>W) continue;
    var a=0.25+0.65*hash(i*5.1+3);
    ctx.fillStyle='rgba(226,238,255,'+a.toFixed(2)+')';
    var r=hash(i*9.9+2)>0.93?1.8:1;
    ctx.beginPath(); ctx.arc(sx,sy,r,0,Math.PI*2); ctx.fill();
  }
  // 银河：一条斜向的淡雾带
  ctx.save(); ctx.translate(W*0.52+off*0.4, H*0.16); ctx.rotate(-0.34);
  var mg=ctx.createLinearGradient(0,-90,0,90);
  mg.addColorStop(0,'rgba(150,180,235,0)');
  mg.addColorStop(0.5,'rgba(170,196,240,0.10)');
  mg.addColorStop(1,'rgba(150,180,235,0)');
  ctx.fillStyle=mg; ctx.fillRect(-W*0.9,-90,W*1.8,180); ctx.restore();
  // 对岸城市灯海（视平线一带）
  var cy0=CY+H*0.02;
  var coff=-yaw*FOCAL*0.55;
  for (var b=0;b<46;b++){
    var bx=((hash(b*4.3)*W*2 - 200 + coff) % (W*2)); if (bx<-200) bx+=W*2;
    var bw=8+hash(b*6.1)*22;
    var bh=10+hash(b*2.9)*54;
    if (bx<-60||bx>W+60) continue;
    ctx.fillStyle='rgba(10,18,30,0.92)';
    ctx.fillRect(bx, cy0-bh, bw, bh+6);
    for (var q=0;q<6;q++){
      if (hash(b*11.7+q*2.3)<0.55) continue;
      ctx.fillStyle= (q%5===0)?'rgba(190,224,255,0.9)':'rgba(255,206,130,0.85)';
      ctx.fillRect(bx+2+ (q%3)*bw*0.3, cy0-bh+4+Math.floor(q/3)*bh*0.4, Math.max(1,bw*0.16), 2);
    }
  }
  // 江面倒影
  ctx.fillStyle='rgba(6,12,20,0.92)'; ctx.fillRect(0,cy0+5,W,H*0.16);
  for (var s=0;s<40;s++){
    var lx=((hash(s*8.1)*W*2 + coff*1.2)%(W*2));
    if (lx<0||lx>W) continue;
    ctx.fillStyle='rgba(255,196,110,'+(0.06+0.10*hash(s*3.3)).toFixed(2)+')';
    ctx.fillRect(lx, cy0+8+hash(s*5.7)*H*0.10, 3+hash(s*2.1)*10, 1.4);
  }
  // 左前方那棵大树的树冠剪影（南山黄桷树，逆着城市灯火）
  if (lv.room.tree){
    var tbx=-9.5, tbz=-13.5;
    var tpp=project([tbx,1.0,tbz],cam,eye);
    if (tpp && tpp.z>2){
      var tk=FOCAL/tpp.z;
      ctx.fillStyle='rgba(7,11,10,0.96)';
      ctx.beginPath();                                  // 树干 + 两根分叉
      ctx.moveTo(tpp.x-tk*0.34, tpp.y+tk*2.2);
      ctx.lineTo(tpp.x-tk*0.13, tpp.y-tk*1.6);
      ctx.lineTo(tpp.x+tk*0.15, tpp.y-tk*1.6);
      ctx.lineTo(tpp.x+tk*0.40, tpp.y+tk*2.2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle='rgba(7,11,10,0.96)'; ctx.lineWidth=Math.max(1.5,tk*0.12);
      ctx.beginPath(); ctx.moveTo(tpp.x-tk*0.10,tpp.y-tk*1.3);
      ctx.lineTo(tpp.x-tk*1.5,tpp.y-tk*2.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tpp.x+tk*0.10,tpp.y-tk*1.5);
      ctx.lineTo(tpp.x+tk*1.6,tpp.y-tk*2.4); ctx.stroke();
      var blobs=[[0,-3.0,2.9],[-1.9,-2.4,2.1],[1.8,-2.5,2.0],
                 [0.3,-1.7,1.8],[-2.7,-1.5,1.4],[2.6,-1.4,1.3]];
      ctx.fillStyle='rgba(6,10,9,0.94)';
      for (var bb=0;bb<blobs.length;bb++){
        ctx.beginPath();
        ctx.arc(tpp.x+blobs[bb][0]*tk, tpp.y+blobs[bb][1]*tk, blobs[bb][2]*tk, 0, Math.PI*2);
        ctx.fill();
      }
    }
  }
}
/* 车木立柱：按高度取不同半径，剪影上能看出柱础鼓 / 细颈 / 中段凸肚 / 柱头 */
function drawTurnedPost(cam, eye, px, pz, topY){
  var p0=project([px,0,pz],cam,eye), p1=project([px,topY,pz],cam,eye);
  if (!p0||!p1) return;
  var k=FOCAL/p0.z;
  if (k<8) return;
  var prof=[[0,0.088],[0.05,0.088],[0.10,0.058],[0.16,0.080],[0.22,0.052],
            [0.30,0.038],[0.44,0.038],[0.51,0.064],[0.57,0.046],[0.64,0.031],
            [0.74,0.031],[0.81,0.058],[0.87,0.044],[0.94,0.076],[1.0,0.076]];
  var i, t, yy;
  ctx.beginPath();
  for (i=0;i<prof.length;i++){
    t=prof[i][0]; yy=p0.y+(p1.y-p0.y)*t;
    if (i===0) ctx.moveTo(p0.x-prof[i][1]*k, yy); else ctx.lineTo(p0.x-prof[i][1]*k, yy);
  }
  for (i=prof.length-1;i>=0;i--){
    t=prof[i][0]; yy=p0.y+(p1.y-p0.y)*t;
    ctx.lineTo(p0.x+prof[i][1]*k, yy);
  }
  ctx.closePath();
  ctx.fillStyle='rgba(60,42,26,0.97)'; ctx.fill();
  ctx.strokeStyle='rgba(232,204,158,0.17)'; ctx.lineWidth=1;
  ctx.beginPath();
  for (i=0;i<prof.length;i++){
    t=prof[i][0]; yy=p0.y+(p1.y-p0.y)*t;
    var xx=p0.x-prof[i][1]*k*0.42;
    if (i===0) ctx.moveTo(xx,yy); else ctx.lineTo(xx,yy);
  }
  ctx.stroke();
}
/* 栏杆边的纸灯笼：红纸灯身 + 竹骨 + 流苏，挂在立柱顶上 */
function drawRailLantern(cam, eye, px, pz, ty, T, idx){
  var p=project([px,ty,pz],cam,eye); if (!p) return;
  var r=(FOCAL/p.z)*0.185;
  if (r<2) return;
  var sw=Math.sin(T*0.9+idx*1.7)*r*0.16;
  var g=ctx.createRadialGradient(p.x+sw,p.y,0.5,p.x+sw,p.y,r*3.6);
  g.addColorStop(0,'rgba(255,148,86,0.34)');
  g.addColorStop(0.45,'rgba(240,110,60,0.13)');
  g.addColorStop(1,'rgba(220,90,50,0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x+sw,p.y,r*3.6,0,Math.PI*2); ctx.fill();
  // 吊绳
  ctx.strokeStyle='rgba(40,28,18,0.9)'; ctx.lineWidth=Math.max(1,r*0.10);
  ctx.beginPath(); ctx.moveTo(p.x,p.y-r*1.9); ctx.lineTo(p.x+sw,p.y-r*0.95); ctx.stroke();
  // 灯身（红纸）+ 上下金口
  ctx.fillStyle='rgba(198,52,36,0.95)';
  ctx.beginPath(); ctx.ellipse(p.x+sw,p.y,r,r*0.86,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='rgba(238,196,120,0.75)';
  ctx.fillRect(p.x+sw-r*0.42, p.y-r*1.00, r*0.84, Math.max(1,r*0.20));
  ctx.fillRect(p.x+sw-r*0.42, p.y+r*0.80, r*0.84, Math.max(1,r*0.20));
  // 竹骨
  ctx.strokeStyle='rgba(120,24,16,0.55)'; ctx.lineWidth=Math.max(0.8,r*0.07);
  for (var q=-2;q<=2;q++){
    ctx.beginPath();
    ctx.ellipse(p.x+sw, p.y+q*r*0.30, r*(1-Math.abs(q)*0.10), r*0.10, 0, 0, Math.PI*2);
    ctx.stroke();
  }
  ctx.strokeStyle='rgba(230,190,120,0.8)'; ctx.lineWidth=Math.max(0.8,r*0.08);
  ctx.beginPath(); ctx.moveTo(p.x+sw,p.y+r*0.92); ctx.lineTo(p.x+sw,p.y+r*1.35); ctx.stroke();
}
/* 观景台三面木栏杆 + 串灯：概念图里唯一的结构线 */
function drawDeckRail(cam, eye, lv, T){
  var X=ROOM.X, Z=ROOM.Z, inset=0.45, topY=1.05;
  var sides=[
    { a:[-X+inset, Z-inset], b:[ X-inset, Z-inset] },   // 南
    { a:[-X+inset,-Z+inset], b:[-X+inset, Z-inset] },   // 西
    { a:[ X-inset,-Z+inset], b:[ X-inset, Z-inset] }    // 东
  ];
  // 北侧：木屋只保留传送门周围一段，两侧接通透的木栏杆
  if (lv.room.hutW){
    var half=lv.room.hutW/2+0.18;
    sides.push({ a:[-X+inset,-Z+inset], b:[-half,-Z+inset] });
    sides.push({ a:[ half,-Z+inset], b:[ X-inset,-Z+inset] });
  }
  var turned = !!lv.room.turned;
  for (var s=0;s<sides.length;s++){
    var A=sides[s].a, B=sides[s].b;
    var len=Math.hypot(B[0]-A[0], B[1]-A[1]);
    var n=Math.max(2, Math.round(len/2.4));
    // 立柱（车木：y 向粗细变化）
    for (var i=0;i<=n;i++){
      var px=A[0]+(B[0]-A[0])*i/n, pz=A[1]+(B[1]-A[1])*i/n;
      if (turned){ drawTurnedPost(cam, eye, px, pz, topY+0.10); continue; }
      var p0=project([px,0,pz],cam,eye), p1=project([px,topY+0.06,pz],cam,eye);
      if (!p0||!p1) continue;
      ctx.strokeStyle='rgba(58,40,26,0.96)';
      ctx.lineWidth=Math.max(2,(FOCAL/p0.z)*0.09);
      ctx.beginPath(); ctx.moveTo(p0.x,p0.y); ctx.lineTo(p1.x,p1.y); ctx.stroke();
    }
    // 上下两道横杆
    var rails=[[topY,0.055],[0.52,0.04],[0.16,0.035]];
    for (var r=0;r<rails.length;r++){
      var a0=project([A[0],rails[r][0],A[1]],cam,eye), a1=project([B[0],rails[r][0],B[1]],cam,eye);
      if (!a0||!a1) continue;
      ctx.strokeStyle='rgba(74,52,34,0.96)';
      ctx.lineWidth=Math.max(1.6,(FOCAL/a0.z)*(rails[r][1]*2));
      ctx.beginPath(); ctx.moveTo(a0.x,a0.y); ctx.lineTo(a1.x,a1.y); ctx.stroke();
      ctx.strokeStyle='rgba(255,214,150,0.16)'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(a0.x,a0.y-1); ctx.lineTo(a1.x,a1.y-1); ctx.stroke();
    }
    // 串灯：沿栏杆顶每 0.75m 一颗暖色小灯
    var bulbs=Math.max(2, Math.round(len/0.75));
    for (var bq=0;bq<=bulbs;bq++){
      var bx=A[0]+(B[0]-A[0])*bq/bulbs, bz=A[1]+(B[1]-A[1])*bq/bulbs;
      var bp=project([bx, topY+0.10+0.06*Math.sin(bq*1.7+T*1.6), bz],cam,eye);
      if (!bp) continue;
      var br=Math.max(1.4,(FOCAL/bp.z)*0.035);
      var bg=ctx.createRadialGradient(bp.x,bp.y,0.5,bp.x,bp.y,br*4.2);
      bg.addColorStop(0,'rgba(255,206,130,0.45)');
      bg.addColorStop(1,'rgba(255,190,110,0)');
      ctx.fillStyle=bg; ctx.beginPath(); ctx.arc(bp.x,bp.y,br*4.2,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='rgba(255,238,196,0.95)';
      ctx.beginPath(); ctx.arc(bp.x,bp.y,br,0,Math.PI*2); ctx.fill();
    }
    // 纸灯笼：每两根立柱挂一盏
    if (lv.room.paperLantern){
      for (var li=0;li<n;li+=2){
        var lx2=A[0]+(B[0]-A[0])*(li+0.5)/n, lz2=A[1]+(B[1]-A[1])*(li+0.5)/n;
        drawRailLantern(cam, eye, lx2, lz2, topY-0.34+0.10, T, s*3+li);
      }
    }
  }
}

/* ---------------- 地面 / 天花板 ----------------
 * 纯 Canvas 2D 不做逐像素贴图，改用「几何分块 + 连续光照」：
 *   · 距离衰减改成屏幕空间连续渐变，取代原来 0.65m 一档的离散色带（色阶感来源）；
 *   · 木地板按板逐条铺，深浅由 hash 决定，接缝一侧带受光高光；
 *   · 吊灯光池按灯具真实坐标铺在地面，窗光铺冷色光斑，冷暖在地面交汇。
 * 所有贴地 / 贴顶四边形都在相机 z 处切开，避免跨近平面的投影炸开。
 * 所有线都按相机 z 切成两段画，避免线段穿过镜头时投影炸开。 */
function flatQuad(cam, eye, x0, x1, z0, z1, y, col){
  var segs=[[z0,z1]];
  if ((z0-cam.z)*(z1-cam.z) < 0) segs=[[z0,cam.z-0.05],[cam.z+0.05,z1]];
  for (var i=0;i<segs.length;i++){
    var a=segs[i][0], b=segs[i][1];
    if (b-a < 0.002) continue;
    var pts=[[x0,y,a],[x1,y,a],[x1,y,b],[x0,y,b]].map(function(p){ return worldToCam(p,cam,eye); });
    var scr=clipNearToScreen(pts);
    if (scr.length>=3) fillPoly(scr, col);
  }
}
/* 贴地暖光池：与灯具同一份坐标，光晕和灯对得上 */
function floorPool(cam, eye, x, z, r, colHex, a){
  var p=project([x,0.014,z],cam,eye); if (!p) return;
  var rx=(FOCAL/p.z)*r; if (rx<3) return;
  var g=ctx.createRadialGradient(p.x,p.y,1,p.x,p.y,rx);
  g.addColorStop(0, hexA(colHex,a));
  g.addColorStop(0.55, hexA(colHex,a*0.42));
  g.addColorStop(1, hexA(colHex,0));
  ctx.save(); ctx.translate(p.x,p.y); ctx.scale(1,0.52);
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,rx,0,Math.PI*2); ctx.fill(); ctx.restore();
}
/* 地面反光：灯笼/吊灯在打过蜡的木地板上拉出一条竖向反光，地板才有油亮感 */
function floorStreak(cam, eye, x, z, r, colHex, a){
  var p=project([x,0.016,z],cam,eye); if (!p) return;
  var rx=(FOCAL/p.z)*r; if (rx<3) return;
  var g=ctx.createRadialGradient(p.x,p.y,1,p.x,p.y,rx);
  g.addColorStop(0, hexA(colHex,a));
  g.addColorStop(0.4, hexA(colHex,a*0.45));
  g.addColorStop(1, hexA(colHex,0));
  ctx.save(); ctx.translate(p.x,p.y); ctx.scale(0.42,2.3);
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,rx,0,Math.PI*2); ctx.fill(); ctx.restore();
}
/* 窗光落地：窗外冷光透过窗洞在地上摊成一块略带透视的光斑，边角柔化 */
function drawWindowFloorPatch(cam, eye, lv){
  var wid=lv.room.window; if (!wid) return;
  var X=ROOM.X, Z=ROOM.Z;
  var len=(wid==='n'||wid==='s') ? 2*X : 2*Z;
  var inward={ n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[wid];
  var spans=[[len*0.25,len*0.49],[len*0.51,len*0.75]];
  var COOL='#D2E4FF';
  for (var i=0;i<spans.length;i++){
    var a=wallPoint(wid, spans[i][0], 0), b=wallPoint(wid, spans[i][1], 0);
    var ta=[b[0]-a[0],0,b[2]-a[2]], tl=Math.hypot(ta[0],ta[2])||1;
    ta=[ta[0]/tl,0,ta[2]/tl];
    var dep=3.2, sp=0.85;
    var pts=[
      [a[0]+inward[0]*0.04, 0.012, a[2]+inward[2]*0.04],
      [b[0]+inward[0]*0.04, 0.012, b[2]+inward[2]*0.04],
      [b[0]+inward[0]*dep+ta[0]*sp, 0.012, b[2]+inward[2]*dep+ta[2]*sp],
      [a[0]+inward[0]*dep-ta[0]*sp, 0.012, a[2]+inward[2]*dep-ta[2]*sp]
    ];
    var scr=clipNearToScreen(pts.map(function(q){ return worldToCam(q,cam,eye); }));
    if (scr.length<3) continue;
    // 用「由窗向屋内」的渐变取代同心多边形，边缘不会有台阶（取屏幕包围盒上下边做方向）
    var minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
    for (var si=0; si<scr.length; si++){
      if (scr[si][0]<minX) minX=scr[si][0]; if (scr[si][0]>maxX) maxX=scr[si][0];
      if (scr[si][1]<minY) minY=scr[si][1]; if (scr[si][1]>maxY) maxY=scr[si][1];
    }
    var lg=ctx.createLinearGradient((minX+maxX)/2, maxY, (minX+maxX)/2, minY);
    var pk = lv.room.sunPatch ? 1.9 : 1;   // 侧逆光的房间把光斑调实
    lg.addColorStop(0, hexA(COOL,0.15*pk));
    lg.addColorStop(0.45, hexA(COOL,0.07*pk));
    lg.addColorStop(0.82, hexA(lv.room.light,0.025*pk));
    lg.addColorStop(1, hexA(lv.room.light,0));
    fillPoly(scr, lg);
  }
}
function floorSeg(cam, eye, x1,z1,x2,z2, y, col, lw){
  var segs=[[x1,z1,x2,z2]];
  if ((z1-cam.z)*(z2-cam.z) < 0){
    var t=(cam.z-z1)/(z2-z1);
    var mx=x1+(x2-x1)*t;
    segs=[[x1,z1,mx,cam.z-0.04],[mx,cam.z+0.04,x2,z2]];
  }
  ctx.strokeStyle=col; ctx.lineWidth=lw||1;
  for (var i=0;i<segs.length;i++){
    var s=segs[i];
    var a=project([s[0],y,s[1]],cam,eye), b=project([s[2],y,s[3]],cam,eye);
    if (!a||!b) continue;
    ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke();
  }
}
function worldQuad(cam, eye, pts, col){
  var cps=pts.map(function(q){ return worldToCam(q,cam,eye); });
  var scr=clipNearToScreen(cps);
  if (scr.length>=3) fillPoly(scr,col);
}
/* 不规则大块青石板（十八梯）：顶点抖动的石板网 + 灰缝里长草。
 * 抖动值按「网格顶点」取，相邻石板共用同一个点，缝隙才严丝合缝；
 * 每块石板再向中心收 5cm，露出来的就是下面那层泥灰缝。 */
function slabCorner(X, Z, cw, ch, jit, gx, gz){
  var vx = -X + gx*cw + (hash(gx*7.7+gz*3.1)-0.5)*cw*jit;
  var vz = -Z + gz*ch + (hash(gx*5.3+gz*9.7+11)-0.5)*ch*jit;
  return [clamp(vx,-X,X), clamp(vz,-Z,Z)];
}
function slabShrink(p, cxm, czm, inset){
  var dx=p[0]-cxm, dz=p[1]-czm, dl=Math.hypot(dx,dz)||1;
  return [p[0]-dx/dl*inset, p[1]-dz/dl*inset];
}
function drawSlabFloor(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z, base=lv.room.floorCol;
  var cw=1.55, ch=1.25, jit=0.44, near=10.5, inset=0.05;
  var nx=Math.ceil(2*X/cw)+1, nz=Math.ceil(2*Z/ch)+1;
  // 1) 先铺一层湿泥灰缝（石板压上去只留缝，缝里有土）
  flatQuad(cam,eye,-X,X,Math.max(-Z,cam.z-near),Math.min(Z,cam.z+near),0.002,'#241D13');
  // 2) 逐块石板
  for (var gx=0; gx<nx; gx++){
    for (var gz=0; gz<nz; gz++){
      var x0=-X+gx*cw, z0=-Z+gz*ch;
      if (z0 > cam.z+near || z0+ch < cam.z-near) continue;
      var ddx=x0+cw*0.5-cam.x, ddz=z0+ch*0.5-cam.z;
      if (ddx*ddx+ddz*ddz > 105) continue;
      var p00=slabCorner(X,Z,cw,ch,jit,gx,gz),   p10=slabCorner(X,Z,cw,ch,jit,gx+1,gz);
      var p11=slabCorner(X,Z,cw,ch,jit,gx+1,gz+1), p01=slabCorner(X,Z,cw,ch,jit,gx,gz+1);
      var cxm=(p00[0]+p10[0]+p11[0]+p01[0])/4, czm=(p00[1]+p10[1]+p11[1]+p01[1])/4;
      var q0=slabShrink(p00,cxm,czm,inset), q1=slabShrink(p10,cxm,czm,inset);
      var q2=slabShrink(p11,cxm,czm,inset), q3=slabShrink(p01,cxm,czm,inset);
      var tone=hash(gx*4.3+gz*9.1+lv.id.length*2.7)-0.5;
      worldQuad(cam,eye,[[q0[0],0.004,q0[1]],[q1[0],0.004,q1[1]],
                         [q2[0],0.004,q2[1]],[q3[0],0.004,q3[1]]],
                shade(base, -0.04+tone*0.22));
      // 石面哑光：只在朝窗的那条棱上提一道很淡的亮边（石头不反光）
      floorSeg(cam,eye, q0[0],q0[1], q1[0],q1[1], 0.006, 'rgba(255,236,200,0.09)', 1);
      // 缝里的草与泥：只在近处点几笔，远处看不见还费帧
      if (ddx*ddx+ddz*ddz < 42 && hash(gx*6.1+gz*3.7+5) > 0.55){
        var gp=project([p00[0],0.012,p00[1]],cam,eye);
        if (gp){
          var gr=Math.max(1,(FOCAL/gp.z)*0.035);
          ctx.fillStyle='rgba(74,92,48,0.55)';
          ctx.beginPath(); ctx.arc(gp.x,gp.y,gr,0,Math.PI*2); ctx.fill();
          ctx.fillStyle='rgba(120,104,66,0.40)';
          ctx.beginPath(); ctx.arc(gp.x+gr,gp.y+gr*0.5,gr*0.8,0,Math.PI*2); ctx.fill();
        }
      }
    }
  }
}
function drawFloor(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z;
  var style=lv.room.floor||'wood';
  var base=lv.room.floorCol;
  var near=13, i, xx, zz;
  var z0=Math.max(-Z,cam.z-near), z1=Math.min(Z,cam.z+near);

  var night = isNightRoom(lv);
  flatQuad(cam,eye,-X,X,-Z,Z,0, shade(base, style==='carpet'?0.06:(night?-0.06:0.15)));

  // 1) 木地板：逐板铺，深浅微差；靠窗一侧整体提亮，高光有明确方向
  if (style==='wood' || style==='deck'){
    var pw = style==='deck' ? 0.36 : (night?0.33:0.44);
    var wside = lv.room.window==='e' ? 1 : (lv.room.window==='w' ? -1 : 0);
    for (xx=-X; xx<X-0.01; xx+=pw){
      var tint=hash(xx*3.71+lv.id.length*1.7);
      flatQuad(cam,eye, xx+0.008, Math.min(X,xx+pw)-0.008, z0, z1, 0.003,
               shade(base, -0.02 + (tint-0.5)*(night?0.26:0.17)));
      if (wside){
        var dk=(X - wside*(xx+pw*0.5))/(2*X);
        flatQuad(cam,eye, xx, Math.min(X,xx+pw), z0, z1, 0.0035,
                 'rgba(206,228,255,'+(0.085*(1-dk)*(1-dk)).toFixed(3)+')');
      }
      // lv10 观景台：老木地板木纹更明显（每块板两道顺纹 + 一道疤节）
      if (style==='deck' && lv.room.worn){
        for (var gi5=0; gi5<2; gi5++){
          var gx7=xx+pw*(0.30+gi5*0.40);
          floorSeg(cam,eye,gx7,Math.max(-Z,cam.z-near),gx7,Math.min(Z,cam.z+near),0.004,
                   gi5 ? 'rgba(36,24,14,0.30)' : 'rgba(222,196,150,0.10)', 1);
        }
      }
    }
  } else if (style==='parquet'){
    /* lv7 拼花木地板：整块铺底（省掉逐格填充），拼花靠缝线与斜纹读出来 */
    flatQuad(cam,eye, -X, X, Math.max(-Z,cam.z-near), Math.min(Z,cam.z+near), 0.003,
             shade(base, 0.02));
  } else if (style==='mirror'){
    // 黑大理石镜面：1.15m 见方的大块石板，深浅只差一点点（镜面不能花）
    var ms=1.15;
    for (xx=-X; xx<X-0.01; xx+=ms){
      for (zz=-Z; zz<Z-0.01; zz+=ms){
        if (Math.abs(zz-cam.z)>near) continue;
        var mt=hash(xx*3.1+zz*7.7+lv.id.length*2.3);
        flatQuad(cam,eye, xx+0.01, Math.min(X,xx+ms)-0.01,
                 Math.max(-Z,zz+0.01), Math.min(Z,zz+ms)-0.01, 0.003,
                 shade(base, -0.34+mt*0.18));
      }
    }
  } else if (style==='stone'){
    if (lv.room.flagstone){
      drawSlabFloor(cam, eye, lv);
    } else {
      // 青石：只挑几块整石做深浅差（逐块铺太费帧）
      for (i=0;i<7;i++){
        var sx=-X+hash(i*3.1+lv.id.length)*2*X*0.86;
        var sz=-Z+hash(i*7.3+lv.id.length)*2*Z*0.9;
        if (Math.abs(sz-cam.z)>near) continue;
        flatQuad(cam,eye, sx, Math.min(X,sx+1.25), Math.max(-Z,sz), Math.min(Z,sz+0.85), 0.003,
                 shade(base, (hash(i*5.7)-0.5)*0.16));
      }
    }
  }

  // 2) 距离衰减：屏幕空间连续渐变（原 0.65m 色带是色阶感的来源，这里彻底去掉）
  var dg=ctx.createLinearGradient(0,H*0.42,0,H*1.04);
  dg.addColorStop(0,'rgba(7,6,5,0.50)');
  dg.addColorStop(0.32,'rgba(7,6,5,0.20)');
  dg.addColorStop(0.72,'rgba(7,6,5,0.035)');
  dg.addColorStop(1,'rgba(255,238,206,0.05)');
  ctx.fillStyle=dg; ctx.fillRect(0,H*0.42,W,H*0.60);

  // 3) 吊灯光池：和天花板灯具、光晕共用同一份坐标，光落点对得上灯
  var lamps=roomLamps(lv);
  var poolR=night?2.3:3.0, poolA=night?0.24:0.15;
  // 镜面地板不铺大片暖光池（会把黑大理石洗白），亮度交给竖向倒影
  if (style==='mirror'){ poolR=2.4; poolA=0.07; }
  for (i=0;i<lamps.length;i++) floorPool(cam,eye,lamps[i][0],lamps[i][1],poolR,lv.room.light,poolA);
  // 3.5) 灯具在地板上的油亮反光（夜灯房间才做，白天房间会显脏）
  if (night){
    for (i=0;i<lamps.length;i++){
      floorStreak(cam,eye,lamps[i][0],lamps[i][1],1.05,'#FFC878',0.20);
      floorStreak(cam,eye,lamps[i][0],lamps[i][1],0.5,shade(lv.room.light,0.35),0.26);
    }
  }

  // 4) 窗光落地冷斑：窗外冷光 + 室内暖光在地面交汇
  drawWindowFloorPatch(cam,eye,lv);
  // 4.5) 侧逆光的房间（十八梯白天）：窗光在地上摊成两块明确的光斑
  if (lv.room.sunPatch){
    floorPool(cam,eye,-4.3,-2.4,2.2,'#FFE7B8',0.33);
    floorPool(cam,eye,-4.3, 2.4,2.2,'#FFE7B8',0.27);
    floorPool(cam,eye,-4.1, 5.6,1.9,'#FFE7B8',0.20);
  }

  // 5) 材质缝线
  if (style==='wood' || style==='deck'){
    var pw2 = style==='deck' ? 0.36 : (night?0.33:0.44);
    for (xx=-X+pw2; xx<X-0.01; xx+=pw2){
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, night?'rgba(16,10,6,0.55)':'rgba(26,18,12,0.36)', night?1.6:1);
      // 拼板受光边：光从窗侧来，缝的一侧起白
      floorSeg(cam,eye, xx+0.014, Math.max(-Z,cam.z-near), xx+0.014, Math.min(Z,cam.z+near), 0.005, night?'rgba(255,226,170,0.13)':'rgba(255,238,205,0.09)', 1);
    }
    var pl = style==='deck' ? 2.4 : 1.45;
    for (zz=-Z+pl; zz<Z; zz+=pl){
      if (Math.abs(zz-cam.z)>near+2) continue;
      var off=(Math.round(zz/pl)%2) ? pw2*0.5 : 0;
      for (xx=-X+off; xx<X; xx+=pw2*2.4)
        floorSeg(cam,eye, xx, zz, Math.min(X,xx+pw2*2.4), zz, 0.005, 'rgba(24,16,10,0.20)', 1);
    }
  } else if (style==='parquet'){
    /* 方格拼花缝线 + 人字斜纹：每格一道对角线，隔格反向，拼花才读得出来 */
    var pq2=0.90;
    // 隔格深浅交替：拼花地板的"块"是靠明暗差读出来的，光有缝线看不出来
    for (xx=-X; xx<X-0.01; xx+=pq2){
      for (zz=-Z; zz<Z-0.01; zz+=pq2){
        if (Math.abs(zz-cam.z)>11) continue;
        var alt=(Math.round(xx/pq2)+Math.round(zz/pq2))%2;
        flatQuad(cam,eye, xx+0.008, Math.min(X,xx+pq2)-0.008,
                 Math.max(-Z,zz+0.008), Math.min(Z,zz+pq2)-0.008, 0.0035,
                 alt ? shade('#79512C',0.04) : shade('#9C7038',0.10));
      }
    }
    for (xx=-X+pq2; xx<X-0.01; xx+=pq2)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(40,24,12,0.55)', 1.8);
    for (zz=-Z+pq2; zz<Z; zz+=pq2){
      if (Math.abs(zz-cam.z)>near+1) continue;
      floorSeg(cam,eye, -X, zz, X, zz, 0.005, 'rgba(40,24,12,0.50)', 1.8);
    }
    for (xx=-X; xx<X-0.01; xx+=pq2){
      for (zz=-Z; zz<Z-0.01; zz+=pq2){
        if (Math.abs(zz-cam.z)>10) continue;
        var rev=(Math.round(xx/pq2)+Math.round(zz/pq2))%2;
        if (rev){
          floorSeg(cam,eye, xx, zz, Math.min(X,xx+pq2), Math.min(Z,zz+pq2), 0.006, 'rgba(34,20,10,0.46)', 1.6);
        } else {
          floorSeg(cam,eye, xx, Math.min(Z,zz+pq2), Math.min(X,xx+pq2), zz, 0.006, 'rgba(34,20,10,0.46)', 1.6);
        }
      }
    }
  } else if (style==='mirror'){
    // 拼缝：细而深，石板之间几乎无缝
    for (xx=-X+ms; xx<X-0.01; xx+=ms)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(6,7,10,0.55)', 1.4);
    for (zz=-Z+ms; zz<Z; zz+=ms){
      if (Math.abs(zz-cam.z)>near+2) continue;
      floorSeg(cam,eye, -X, zz, X, zz, 0.005, 'rgba(6,7,10,0.50)', 1.4);
    }
    // 镜面光泽：一整片冷色斜光（光从玻璃幕墙那边来）
    var msg=ctx.createLinearGradient(0,H*1.02,W*0.56,H*0.34);
    msg.addColorStop(0,'rgba(158,196,240,0)');
    msg.addColorStop(0.46,'rgba(158,196,240,0.07)');
    msg.addColorStop(0.62,'rgba(158,196,240,0.03)');
    msg.addColorStop(1,'rgba(158,196,240,0)');
    ctx.fillStyle=msg; ctx.fillRect(0,H*0.34,W,H*0.66);
    // 窗外玻璃幕墙的倒影：竖向拉长的三道冷光（镜面里才能看到这种长条）
    var wlen2=(lv.room.window==='n'||lv.room.window==='s')?2*X:2*Z;
    var inw2={ n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[lv.room.window];
    if (inw2){
      // 幕墙下方：整排楼群灯火在水磨石一样的镜面里拉成一片纵向光柱
      for (var ci2=0; ci2<7; ci2++){
        var wp3=wallPoint(lv.room.window, wlen2*(0.08+ci2*0.14), 0);
        floorStreak(cam,eye, wp3[0]+inw2[0]*0.9, wp3[2]+inw2[2]*0.9, 0.55,
                    (ci2%3===0)?'#FFD08A':'#BFD9FF', 0.20);
      }
      for (var wi3=0; wi3<3; wi3++){
        var wp2=wallPoint(lv.room.window, wlen2*(0.24+wi3*0.26), 0);
        floorStreak(cam,eye, wp2[0]+inw2[0]*2.2, wp2[2]+inw2[2]*2.2, 1.6, '#C6E0FF', 0.22);
      }
    }
    // 室内吊灯在镜面里的竖向倒影（比木地板更长更亮）
    var lamps2=roomLamps(lv);
    for (var li2=0; li2<lamps2.length; li2++){
      floorStreak(cam,eye, lamps2[li2][0], lamps2[li2][1], 1.05, '#FFD79A', 0.30);
      floorStreak(cam,eye, lamps2[li2][0], lamps2[li2][1], 0.45, '#FFFFFF', 0.26);
    }
  } else if (style==='marble'){
    var t=0.95;
    for (xx=-X+t; xx<X-0.01; xx+=t)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(18,20,26,0.20)', 1);
    for (zz=-Z+t; zz<Z; zz+=t){
      if (Math.abs(zz-cam.z)>near+2) continue;
      floorSeg(cam,eye, -X, zz, X, zz, 0.005, 'rgba(18,20,26,0.18)', 1);
    }
    // 大理石微反光：一道斜向冷光 + 窗侧的一道竖向反光
    var sg=ctx.createLinearGradient(0,H*1.0,W*0.62,H*0.36);
    sg.addColorStop(0,'rgba(208,230,255,0)');
    sg.addColorStop(0.48,'rgba(208,230,255,0.09)');
    sg.addColorStop(0.62,'rgba(208,230,255,0.035)');
    sg.addColorStop(1,'rgba(208,230,255,0)');
    ctx.fillStyle=sg; ctx.fillRect(0,H*0.36,W,H*0.64);
    var wr=ctx.createLinearGradient(0,H*0.42,0,H);
    wr.addColorStop(0,'rgba(208,230,255,0.09)');
    wr.addColorStop(0.5,'rgba(208,230,255,0.03)');
    wr.addColorStop(1,'rgba(208,230,255,0)');
    ctx.fillStyle=wr; ctx.fillRect(0,H*0.42,W,H*0.58);
  } else if (style==='tile'){
    var ts=0.72;
    for (xx=-X+ts; xx<X-0.01; xx+=ts)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(16,18,20,0.24)', 1);
    for (zz=-Z+ts; zz<Z; zz+=ts){
      if (Math.abs(zz-cam.z)>near+2) continue;
      floorSeg(cam,eye, -X, zz, X, zz, 0.005, 'rgba(16,18,20,0.22)', 1);
    }
  } else if (style==='stone'){
    if (!lv.room.flagstone){
      for (xx=-X+1.25; xx<X-0.01; xx+=1.25)
        floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(18,14,10,0.30)', 1);
      for (zz=-Z+0.85; zz<Z; zz+=0.85){
        if (Math.abs(zz-cam.z)>near+2) continue;
        var off2=(Math.round(zz/0.85)%2) ? 0.62 : 0;
        for (xx=-X+off2; xx<X; xx+=1.25)
          floorSeg(cam,eye, xx, zz, Math.min(X,xx+1.25), zz, 0.005, 'rgba(16,12,9,0.22)', 1);
      }
    }
  } else if (style==='concrete'){
    for (xx=-X+2.6; xx<X-0.01; xx+=2.6)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-near), xx, Math.min(Z,cam.z+near), 0.005, 'rgba(14,16,18,0.22)', 1);
    for (zz=-Z+2.6; zz<Z; zz+=2.6){
      if (Math.abs(zz-cam.z)>near+2) continue;
      floorSeg(cam,eye, -X, zz, X, zz, 0.005, 'rgba(14,16,18,0.18)', 1);
    }
  } else if (style==='carpet'){
    // 地毯：一圈内边框 + 细密经纬
    var bx=X-1.1, bz=Z-1.1;
    floorSeg(cam,eye,-bx,Math.max(-Z,cam.z-near),-bx,Math.min(Z,cam.z+near),0.006,'rgba(0,0,0,0.20)',2);
    floorSeg(cam,eye, bx,Math.max(-Z,cam.z-near), bx,Math.min(Z,cam.z+near),0.006,'rgba(0,0,0,0.20)',2);
    for (zz=-bz; zz<=bz; zz+=bz) floorSeg(cam,eye,-bx,zz,bx,zz,0.006,'rgba(0,0,0,0.18)',2);
    for (xx=-X+0.6; xx<X; xx+=0.6)
      floorSeg(cam,eye, xx, Math.max(-Z,cam.z-5), xx, Math.min(Z,cam.z+5),0.006,'rgba(255,255,255,0.05)',1);
  }

  // 6) 机房机油污渍：深浅不一的油斑（每滩由几个小斑叠成，形状才不规则）
  if (lv.room.oil){
    for (var os2=0; os2<9; os2++){
      var ox2=-X+hash(os2*3.7+lv.id.length)*2*X*0.92;
      var oz2=-Z+hash(os2*7.1+2)*2*Z*0.93;
      if (Math.abs(oz2-cam.z)>12) continue;
      var orad2=0.40+hash(os2*5.3)*1.05;
      var op2=project([ox2,0.013,oz2],cam,eye); if (!op2) continue;
      var orr2=(FOCAL/op2.z)*orad2; if (orr2<4) continue;
      var oa2=0.40+0.24*hash(os2*9.1);
      for (var ob2=0; ob2<3; ob2++){
        var fo2=ob2 ? 0.52 : 1;
        var dx2=(hash(os2*11.3+ob2*4.1)-0.5)*orr2*0.85;
        var dy2=(hash(os2*6.7+ob2*8.3)-0.5)*orr2*0.42;
        var rr3=orr2*fo2*(0.7+0.3*hash(os2*13.9+ob2));
        var og2=ctx.createRadialGradient(0,0,1,0,0,rr3);
        var aa2=oa2*fo2*0.9;
        og2.addColorStop(0,'rgba(5,4,3,'+aa2.toFixed(2)+')');
        og2.addColorStop(0.55,'rgba(12,10,7,'+(aa2*0.62).toFixed(2)+')');
        og2.addColorStop(1,'rgba(26,22,15,0)');
        ctx.save(); ctx.translate(op2.x+dx2,op2.y+dy2); ctx.scale(1,0.46);
        ctx.fillStyle=og2; ctx.beginPath(); ctx.arc(0,0,rr3,0,Math.PI*2); ctx.fill(); ctx.restore();
      }
    }
  }

  // 7) 涂鸦工作室：满地颜料飞溅彩点 + 拖痕（成片斑点，踩一脚就带出去）
  if (lv.room.paint){
    var pcol=['#FF4D4D','#4D8FFF','#FFD24D','#FFFFFF'];
    for (var ps=0; ps<18; ps++){
      var sxp=-X+hash(ps*3.7+lv.id.length)*2*X*0.94;
      var szp=-Z+hash(ps*7.3+2)*2*Z*0.94;
      if (Math.abs(szp-cam.z)>12) continue;
      var spp=project([sxp,0.013,szp],cam,eye); if (!spp) continue;
      var srp=Math.min(16, (FOCAL/spp.z)*(0.10+hash(ps*9.1)*0.22)); if (srp<2.5) continue;
      for (var pb=0; pb<5; pb++){          // 一摊由 5 个扁斑叠成，形状才不规则
        var bxp=spp.x+(hash(ps*11.3+pb*4.7)-0.5)*srp*2.4;
        var byp=spp.y+(hash(ps*6.1+pb*8.9)-0.5)*srp*0.7;
        var brp=srp*(0.28+0.62*hash(ps*13.7+pb));
        ctx.fillStyle=pcol[(ps+pb)%4];
        ctx.globalAlpha=0.28+0.30*hash(ps*17.3+pb*2.9);
        ctx.save(); ctx.translate(bxp,byp); ctx.scale(1,0.42);
        ctx.beginPath(); ctx.arc(0,0,brp,0,Math.PI*2); ctx.fill(); ctx.restore();
      }
      ctx.globalAlpha=1;
    }
    // 拖痕：被脚蹭出来的短彩带
    for (var ds=0; ds<9; ds++){
      var dz=-Z+hash(ds*5.3+lv.id.length)*2*Z*0.92;
      var dx0=-X+hash(ds*8.1)*2*X*0.7;
      if (Math.abs(dz-cam.z)>10) continue;
      var dcol=ds%4===0?'rgba(255,77,77,0.40)':(ds%4===1?'rgba(77,143,255,0.40)':
               (ds%4===2?'rgba(255,210,77,0.36)':'rgba(255,255,255,0.34)'));
      floorSeg(cam,eye, dx0,dz, Math.min(X,dx0+0.28+hash(ds*3.3)*0.5), dz+0.06,
               0.008, dcol, 2+Math.round(hash(ds*7.7)*3));
    }
  }

  // 8) 观景台木地板旧化：长年被踩踏的磨白区
  if (lv.room.worn){
    for (var wr=0; wr<12; wr++){
      var wx3=-X+hash(wr*4.3+lv.id.length)*2*X*0.90;
      var wz3=-Z+hash(wr*8.1+3)*2*Z*0.90;
      if (Math.abs(wz3-cam.z)>12) continue;
      var wpr=project([wx3,0.011,wz3],cam,eye); if (!wpr) continue;
      var wrr=(FOCAL/wpr.z)*(0.34+hash(wr*5.7)*0.72); if (wrr<4) continue;
      var wg2=ctx.createRadialGradient(wpr.x,wpr.y,1,wpr.x,wpr.y,wrr);
      wg2.addColorStop(0,'rgba(216,198,166,0.11)');
      wg2.addColorStop(0.6,'rgba(206,188,156,0.05)');
      wg2.addColorStop(1,'rgba(206,188,156,0)');
      ctx.save(); ctx.translate(wpr.x,wpr.y); ctx.scale(1,0.42);
      ctx.fillStyle=wg2; ctx.beginPath(); ctx.arc(0,0,wrr,0,Math.PI*2); ctx.fill(); ctx.restore();
    }
  }
}
/* 斜坡露明椽条屋顶（洪崖洞阁楼）：脊檩在房间中轴（沿 z），两侧斜面各一排椽条，
 * 檐口落在墙顶下一截——所以这一支必须在墙之后画（见 renderRoom 的绘制顺序）。 */
function drawSlopeRoof(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z, Hh=ROOM.H;
  var base=lv.room.wallCol;
  var drop=lv.room.roofDrop||0.62, eave=Hh-drop, ridge=Hh-0.02;
  var s, i, xs, quad;
  for (s=0; s<2; s++){
    xs = s ? X : -X;
    // 斜面：脊→檐，屏幕空间渐变（檐口更暗，脊上吃顶光）
    quad=[[0,ridge,-Z],[0,ridge,Z],[xs,eave,Z],[xs,eave,-Z]];
    var scr=clipNearToScreen(quad.map(function(p){ return worldToCam(p,cam,eye); }));
    if (scr.length>=3){
      var minY=1e9, maxY=-1e9;
      for (i=0;i<scr.length;i++){ if (scr[i][1]<minY) minY=scr[i][1]; if (scr[i][1]>maxY) maxY=scr[i][1]; }
      var g=ctx.createLinearGradient(0,minY,0,maxY);
      g.addColorStop(0, shade(base,-0.02));
      g.addColorStop(0.55, shade(base,-0.16));
      g.addColorStop(1, shade(base,-0.44));
      fillPoly(scr,g);
    }
    // 椽条：沿坡从脊到檐，每 0.55m 一根（只画镜头附近，远处看不见）
    for (var rz=-Z+0.28; rz<Z; rz+=0.55){
      if (Math.abs(rz-cam.z) > 12) continue;
      var rp=[[0,ridge-0.06,rz-0.048],[xs,eave-0.06,rz-0.048],
              [xs,eave-0.06,rz+0.048],[0,ridge-0.06,rz+0.048]];
      var rs=clipNearToScreen(rp.map(function(p){ return worldToCam(p,cam,eye); }));
      if (rs.length>=3) fillPoly(rs, shade(base, 0.22));
      // 椽条下沿压暗 + 椽条之间的阴影：屋顶才有"一排排"的起伏
      floorSeg(cam,eye, 0,rz,xs*0.98,rz, eave-0.075, 'rgba(10,7,4,0.40)', 1);
      floorSeg(cam,eye, 0,rz+0.30,xs*0.98,rz+0.30, eave-0.06, 'rgba(255,214,150,0.10)', 1);
    }
    // 檐檩：贴着墙顶一道横梁（梁底 + 内侧受光面）
    var ex = s ? X-0.16 : -X;
    flatQuad(cam,eye, ex, ex+0.16, -Z, Z, eave+0.10, shade(base,-0.08));
    var sxIn = s ? ex : ex+0.16;
    worldQuad(cam,eye,[[sxIn,eave+0.10,-Z],[sxIn,eave+0.10,Z],[sxIn,eave-0.04,Z],[sxIn,eave-0.04,-Z]],
              shade(base,0.05));
    floorSeg(cam,eye, sxIn,-Z,sxIn,Z, eave+0.10, 'rgba(255,206,140,0.18)', 1);
  }
  // 脊檩：中轴一根圆檩，托住两侧椽条
  flatQuad(cam,eye, -0.14, 0.14, -Z, Z, ridge-0.24, shade(base,-0.12));
  worldQuad(cam,eye,[[-0.14,ridge-0.24,-Z],[-0.14,ridge-0.24,Z],[-0.14,ridge+0.04,Z],[-0.14,ridge+0.04,-Z]], shade(base,0.08));
  worldQuad(cam,eye,[[ 0.14,ridge-0.24,-Z],[ 0.14,ridge-0.24,Z],[ 0.14,ridge+0.04,Z],[ 0.14,ridge+0.04,-Z]], shade(base,0.04));
  floorSeg(cam,eye, 0,-Z,0,Z, ridge-0.24, 'rgba(255,206,140,0.16)', 1);
}
/* 竖直面片按 1.2m 切段、只画相机前方：整条 -10..10 的竖面跨过相机平面时，
 * 近裁剪会把一个顶点投到屏幕外上千像素，软件光栅化会因此暴慢 */
function vertQuadSegs(cam, eye, x, y0, y1, zA, zB, col, step){
  var z0=Math.max(zA, cam.z-8), z1=Math.min(zB, cam.z+8);
  if (z1<=z0) return;
  step=step||2.4;
  for (var z=z0; z<z1-0.001; z+=step){
    var zb=Math.min(z1, z+step);
    if (zb < cam.z+0.45) continue;
    worldQuad(cam,eye,[[x,y0,z],[x,y1,z],[x,y1,zb],[x,y0,zb]], col);
  }
}
/* lv8 麻花铺：露明木梁屋顶（望板 + 密椽条 + 三道主梁 + 铁吊杆），
 * 抬头满眼都是梁，比"平顶 + 一圈线脚"更像老铺子 */
function drawBeamCeil(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z, Hh=ROOM.H, base=lv.room.wallCol;
  flatQuad(cam,eye,-X,X,-Z,Z,Hh, shade(base,-0.30));
  for (var cx3=-X; cx3<X-0.01; cx3+=0.44){
    flatQuad(cam,eye, cx3+0.01, Math.min(X,cx3+0.44)-0.01, -Z, Z, Hh-0.004,
             shade(base, (hash(cx3*3.1+lv.id.length)-0.5)*0.12-0.14));
  }
  // 椽条（沿 z，每 2.4m 一根；只画相机前后 9m 内，远处的椽条在屏幕上不足一像素）
  var zA=Math.max(-Z, cam.z-9), zB=Math.min(Z, cam.z+9);
  for (var rx=-X+0.6; rx<X; rx+=2.40){
    flatQuad(cam,eye, rx-0.09, rx+0.09, zA, zB, Hh-0.22, shade(base,-0.36));
    var sxf=(cam.x>rx) ? rx+0.09 : rx-0.09;
    vertQuadSegs(cam,eye, sxf, Hh-0.22, Hh, zA, zB, shade(base,-0.06));
  }
  // 三道主梁（沿 x），远→近
  var bs=[-5.6,0,5.6];
  bs.sort(function(a,b){ return Math.abs(b-cam.z)-Math.abs(a-cam.z); });
  for (var bi=0; bi<bs.length; bi++){
    var bz=bs[bi];
    flatQuad(cam,eye,-X,X,bz-0.15,bz+0.15,Hh-0.36, shade(base,-0.42));
    var zf=(cam.z>bz) ? bz+0.15 : bz-0.15;
    if (Math.abs(cam.z-zf) > 0.9)
      worldQuad(cam,eye,[[-X,Hh-0.36,zf],[X,Hh-0.36,zf],[X,Hh,zf],[-X,Hh,zf]], shade(base,-0.10));
    floorSeg(cam,eye,-X,zf,X,zf,Hh-0.355,'rgba(255,206,140,0.22)',1);
    for (var hx=-X+2.0; hx<X; hx+=4.0){
      var h1=project([hx,Hh-0.36,bz],cam,eye), h2=project([hx,Hh-0.74,bz],cam,eye);
      if (!h1||!h2) continue;
      ctx.strokeStyle='rgba(60,44,26,0.85)';
      ctx.lineWidth=Math.max(1,(FOCAL/h1.z)*0.022);
      ctx.beginPath(); ctx.moveTo(h1.x,h1.y); ctx.lineTo(h2.x,h2.y); ctx.stroke();
      ctx.fillStyle='rgba(40,30,18,0.9)';
      ctx.beginPath(); ctx.arc(h2.x,h2.y,Math.max(1.4,(FOCAL/h1.z)*0.03),0,Math.PI*2); ctx.fill();
    }
  }
}
/* lv9 涂鸦工作室：露明混凝土顶 + 大天窗（天窗往屋里打一道冷光） */
function drawSkyCeil(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z, Hh=ROOM.H;
  flatQuad(cam,eye,-X,X,-Z,Z,Hh, '#3C424A');
  for (var cx4=-X+2.6; cx4<X-0.01; cx4+=2.6)
    floorSeg(cam,eye,cx4,-Z,cx4,Z,Hh-0.004,'rgba(10,12,16,0.34)',2);
  for (var cz4=-Z+2.6; cz4<Z-0.01; cz4+=2.6)
    floorSeg(cam,eye,-X,cz4,X,cz4,Hh-0.004,'rgba(10,12,16,0.30)',2);
  // 天窗：洞口阴影 → 玻璃（冷） → 竖梃 → 内框受光边
  var sx0=-2.4, sx1=2.4, sz0=-6.6, sz1=-1.6;
  flatQuad(cam,eye,sx0-0.24,sx1+0.24,sz0-0.24,sz1+0.24,Hh-0.02,'#20242A');
  flatQuad(cam,eye,sx0,sx1,sz0,sz1,Hh-0.03,'#7FA2CC');
  flatQuad(cam,eye,sx0+0.06,sx1-0.06,sz0+0.06,sz1-0.06,Hh-0.036,'#B4D0EE');
  for (var mx=sx0+1.2; mx<sx1-0.01; mx+=1.2)
    flatQuad(cam,eye,mx-0.05,mx+0.05,sz0,sz1,Hh-0.04,'#2A2E34');
  for (var mz=sz0+1.25; mz<sz1-0.01; mz+=1.25)
    flatQuad(cam,eye,sx0,sx1,mz-0.05,mz+0.05,Hh-0.04,'#2A2E34');
  flatQuad(cam,eye,sx0-0.10,sx1+0.10,sz0-0.10,sz0+0.02,Hh-0.032,'#8A929C');
  flatQuad(cam,eye,sx0-0.10,sx1+0.10,sz1-0.02,sz1+0.10,Hh-0.032,'#8A929C');
}
function drawCeil(cam, eye, lv){
  var X=ROOM.X, Z=ROOM.Z, Hh=ROOM.H;
  var style=lv.room.wall||'plaster';
  var base=lv.room.wallCol;
  var i, bz;

  if (lv.room.roof==='slope'){
    drawSlopeRoof(cam, eye, lv);
  } else if (lv.room.ceil === 'beam'){
    drawBeamCeil(cam, eye, lv);
  } else if (lv.room.skylight){
    drawSkyCeil(cam, eye, lv);
  } else {
  flatQuad(cam,eye,-X,X,-Z,Z,Hh, shade(base,-0.10));

  if (style==='wood' || style==='stone' || style==='brick'){
    // 顶棚木板：沿 x 一排排铺，深色但要有板缝，否则梁是"浮"在黑面上
    for (var cxp2=-X; cxp2<X-0.01; cxp2+=0.62){
      flatQuad(cam,eye, cxp2+0.01, Math.min(X,cxp2+0.62)-0.01, -Z, Z, Hh-0.004,
               shade(base, (hash(cxp2*2.7+lv.id.length)-0.5)*0.10 - 0.02));
    }
    // 纵向主梁（沿 z 两根，正好压在立柱上）：梁底压暗 + 朝向相机的一面提亮
    var longs=[-2.45,2.45];
    for (i=0;i<longs.length;i++){
      var bx=longs[i];
      flatQuad(cam,eye, bx-0.15, bx+0.15, -Z, Z, Hh-0.22, shade(base,-0.16));
      var sxf=(cam.x>bx) ? bx+0.15 : bx-0.15;
      worldQuad(cam,eye,[[sxf,Hh-0.22,-Z],[sxf,Hh-0.22,Z],[sxf,Hh,Z],[sxf,Hh,-Z]], shade(base,0.04));
      floorSeg(cam,eye,sxf,-Z,sxf,Z,Hh-0.215,'rgba(255,206,140,0.22)',1);
    }
    // 横向吊梁（沿 x），远→近
    var beams=[-6.4,0,6.4];
    beams.sort(function(a,b){ return Math.abs(b-cam.z)-Math.abs(a-cam.z); });
    for (i=0;i<beams.length;i++){
      bz=beams[i];
      flatQuad(cam,eye,-X,X,bz-0.14,bz+0.14,Hh-0.26, shade(base,-0.20));
      var zf=(cam.z>bz) ? bz+0.14 : bz-0.14;
      worldQuad(cam,eye,[[-X,Hh-0.26,zf],[X,Hh-0.26,zf],[X,Hh,zf],[-X,Hh,zf]], shade(base,0.02));
      floorSeg(cam,eye,-X,zf,X,zf,Hh-0.255,'rgba(255,206,140,0.24)',1);
    }
    // 梁间檩条
    for (bz=-Z+2.2; bz<Z; bz+=2.2){
      if (Math.abs(bz-cam.z)>13) continue;
      flatQuad(cam,eye,-X,X,bz-0.045,bz+0.045,Hh-0.10, shade(base,0.06));
    }
  } else if (style==='plaster'){
    // 藻井：3×4 井格，井心略压暗、井边受光
    var nx=3, nz=4, px=2*X/nx, pz=2*Z/nz;
    for (var ix=0; ix<nx; ix++) for (var iz=0; iz<nz; iz++){
      var x0=-X+ix*px+0.18, x1=x0+px-0.36;
      var zz0=-Z+iz*pz+0.18, zz1=zz0+pz-0.36;
      flatQuad(cam,eye,x0,x1,zz0,zz1,Hh-0.02, shade(base,-0.06));
      floorSeg(cam,eye,x0,zz0,x1,zz0,Hh-0.012,'rgba(255,240,210,0.12)',1);
      floorSeg(cam,eye,x1,zz0,x1,zz1,Hh-0.012,'rgba(0,0,0,0.16)',1);
      floorSeg(cam,eye,x0,zz1,x1,zz1,Hh-0.012,'rgba(0,0,0,0.18)',1);
      floorSeg(cam,eye,x0,zz0,x0,zz1,Hh-0.012,'rgba(255,240,210,0.08)',1);
    }
  } else {
    // 金属格栅吊顶
    for (var gz=-Z+1.6; gz<Z; gz+=1.6){
      if (Math.abs(gz-cam.z)>13) continue;
      floorSeg(cam,eye,-X,gz,X,gz,Hh-0.02,'rgba(0,0,0,0.24)',2);
    }
    for (var gx=-X+1.6; gx<X; gx+=1.6)
      floorSeg(cam,eye,gx,-Z,gx,Z,Hh-0.02,'rgba(0,0,0,0.18)',1);
  }
  }

  // 靠墙一圈压暗（顶角 AO）
  var g=ctx.createLinearGradient(0,H*0.04,0,H*0.34);
  g.addColorStop(0,'rgba(0,0,0,0.18)');
  g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g; ctx.fillRect(0,H*0.04,W,H*0.30);
  // 灯具不在这里画：它压低到视平线附近，必须和家具一起按纵深排序，
  // 否则会被后画的墙面/柱子整片盖住（见 drawProps）。
}
/* 吊灯本体：吊线 + 灯具本体（与 roomLamps 坐标一致，光晕因此不会"漂"）
 * 传统木构房间挂红灯笼；现代房间用锥台灯罩。
 * 灯具压低到视平线附近，必须和家具一起按纵深排序，否则会被墙或柱子盖住。 */
function drawFixtureAt(L2, cam, eye, lv){
  {
    var c0=project([L2[0], ROOM.H, L2[1]], cam, eye);
    if (!c0) return;
    // 顶棚接线盒（灯具不是凭空挂着的）
    var rr0=Math.max(1.6,(FOCAL/c0.z)*0.05);
    ctx.fillStyle='rgba(48,38,28,0.95)';
    ctx.beginPath(); ctx.arc(c0.x,c0.y,rr0,0,Math.PI*2); ctx.fill();
    var night = isNightRoom(lv) || !!(lv.room && lv.room.fixture==='lantern');

    // 机房：铁丝罩工矿灯（锥形铸铁罩 + 一圈铁笼 + 罩里那颗发烫的灯泡）
    if (lv.room && lv.room.cage){
      var topY=ROOM.H-0.05, domeY=ROOM.H-0.62, cbotY=ROOM.H-1.02;
      var pT2=project([L2[0],topY,L2[1]],cam,eye);
      var pD2=project([L2[0],domeY,L2[1]],cam,eye);
      var pB2=project([L2[0],cbotY,L2[1]],cam,eye);
      if (!pT2||!pD2||!pB2) return;
      var sc3=FOCAL/pD2.z;
      ctx.strokeStyle='rgba(34,36,34,0.95)'; ctx.lineWidth=Math.max(1.4,sc3*0.022);
      ctx.beginPath(); ctx.moveTo(pT2.x,pT2.y); ctx.lineTo(pD2.x,pD2.y); ctx.stroke();
      var rx3=sc3*0.30;
      var dg3=ctx.createLinearGradient(pD2.x-rx3,0,pD2.x+rx3,0);
      dg3.addColorStop(0,'#22261F'); dg3.addColorStop(0.45,'#4E5446'); dg3.addColorStop(1,'#1C201B');
      ctx.fillStyle=dg3;
      ctx.beginPath();
      ctx.moveTo(pD2.x-rx3*0.40, pD2.y-sc3*0.17);
      ctx.lineTo(pD2.x+rx3*0.40, pD2.y-sc3*0.17);
      ctx.lineTo(pD2.x+rx3, pD2.y);
      ctx.lineTo(pD2.x-rx3, pD2.y);
      ctx.closePath(); ctx.fill();
      // 灯泡 + 暖光
      var bp3=project([L2[0],domeY-0.15,L2[1]],cam,eye);
      if (bp3){
        var br3=Math.max(2, sc3*0.075);
        var bg3=ctx.createRadialGradient(bp3.x,bp3.y,1,bp3.x,bp3.y,br3*7);
        bg3.addColorStop(0,'rgba(255,214,150,0.55)');
        bg3.addColorStop(0.35,'rgba(255,186,110,0.20)');
        bg3.addColorStop(1,'rgba(255,170,90,0)');
        ctx.fillStyle=bg3; ctx.beginPath(); ctx.arc(bp3.x,bp3.y,br3*7,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='rgba(255,236,196,0.96)';
        ctx.beginPath(); ctx.arc(bp3.x,bp3.y,br3,0,Math.PI*2); ctx.fill();
      }
      // 铁丝护笼：罩口圈 + 8 根竖铁条 + 底圈
      ctx.strokeStyle='rgba(18,20,18,0.88)'; ctx.lineWidth=Math.max(1,sc3*0.010);
      ctx.beginPath(); ctx.ellipse(pD2.x,pD2.y,rx3,sc3*0.10,0,0,Math.PI*2); ctx.stroke();
      for (var wq3=0; wq3<8; wq3++){
        var aq3=wq3/8*Math.PI*2;
        ctx.beginPath();
        ctx.moveTo(pD2.x+Math.cos(aq3)*rx3, pD2.y+Math.sin(aq3)*sc3*0.10);
        ctx.lineTo(pB2.x+Math.cos(aq3)*rx3*1.06, pB2.y+Math.sin(aq3)*sc3*0.11);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(pB2.x,pB2.y,rx3*1.06,sc3*0.11,0,0,Math.PI*2); ctx.stroke();
      return;
    }

    if (night){
      /* 红灯笼：吊绳 → 铜顶盖 → 竹骨纸身（上下收口）→ 铜底盖 → 流苏 */
      var topY=ROOM.H-0.40, midY=ROOM.H-0.68, botY=ROOM.H-1.00;
      var pTop=project([L2[0],topY,L2[1]],cam,eye);
      var pMid=project([L2[0],midY,L2[1]],cam,eye);
      var pBot=project([L2[0],botY,L2[1]],cam,eye);
      if (!pTop||!pMid||!pBot) return;
      var sc=FOCAL/pMid.z;
      // 吊绳
      ctx.strokeStyle='rgba(64,50,34,0.95)'; ctx.lineWidth=Math.max(1.2,sc*0.010);
      ctx.beginPath(); ctx.moveTo(c0.x,c0.y); ctx.lineTo(pTop.x,pTop.y); ctx.stroke();
      // 外层暖光晕（灯笼自己发光）
      var bg=ctx.createRadialGradient(pMid.x,pMid.y,1,pMid.x,pMid.y,sc*0.62);
      bg.addColorStop(0,'rgba(255,138,70,0.30)');
      bg.addColorStop(0.45,'rgba(255,104,48,0.13)');
      bg.addColorStop(1,'rgba(255,90,40,0)');
      ctx.fillStyle=bg; ctx.beginPath(); ctx.arc(pMid.x,pMid.y,sc*0.62,0,Math.PI*2); ctx.fill();
      // 灯身：腰鼓形（上下窄、中间鼓）
      var rw=sc*0.205, hgt=pBot.y-pTop.y;
      var body=ctx.createLinearGradient(pMid.x-rw,0,pMid.x+rw,0);
      body.addColorStop(0,'#8E1C12'); body.addColorStop(0.28,'#C9382A');
      body.addColorStop(0.52,'#F2603C'); body.addColorStop(0.78,'#C0301E');
      body.addColorStop(1,'#7C180F');
      ctx.fillStyle=body;
      ctx.beginPath();
      ctx.moveTo(pTop.x-rw*0.55, pTop.y);
      ctx.bezierCurveTo(pTop.x-rw*1.25, pTop.y+hgt*0.30, pBot.x-rw*1.25, pBot.y-hgt*0.30, pBot.x-rw*0.55, pBot.y);
      ctx.lineTo(pBot.x+rw*0.55, pBot.y);
      ctx.bezierCurveTo(pBot.x+rw*1.25, pBot.y-hgt*0.30, pTop.x+rw*1.25, pTop.y+hgt*0.30, pTop.x+rw*0.55, pTop.y);
      ctx.closePath(); ctx.fill();
      // 竹骨竖条
      ctx.strokeStyle='rgba(96,20,12,0.35)'; ctx.lineWidth=Math.max(0.8,sc*0.006);
      for (var rb=-2; rb<=2; rb++){
        var ox=rb*rw*0.42;
        ctx.beginPath();
        ctx.moveTo(pTop.x+ox*0.55, pTop.y);
        ctx.quadraticCurveTo(pMid.x+ox*1.35, pMid.y, pBot.x+ox*0.55, pBot.y);
        ctx.stroke();
      }
      // 腰箍 + 上下铜盖
      ctx.strokeStyle='rgba(255,214,150,0.22)'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(pMid.x-rw*1.16,pMid.y); ctx.lineTo(pMid.x+rw*1.16,pMid.y); ctx.stroke();
      ctx.fillStyle='#C79A3E';
      ctx.fillRect(pTop.x-rw*0.62, pTop.y-sc*0.022, rw*1.24, Math.max(1.6,sc*0.040));
      ctx.fillRect(pBot.x-rw*0.62, pBot.y-Math.max(1.6,sc*0.040), rw*1.24, Math.max(1.6,sc*0.040));
      // 流苏
      var pTa=project([L2[0],botY-0.16,L2[1]],cam,eye);
      if (pTa){
        ctx.strokeStyle='rgba(196,60,38,0.9)'; ctx.lineWidth=Math.max(1,sc*0.012);
        ctx.beginPath(); ctx.moveTo(pBot.x,pBot.y); ctx.lineTo(pTa.x,pTa.y); ctx.stroke();
      }
      return;
    }

    var c1=project([L2[0], ROOM.H-0.32, L2[1]], cam, eye);
    if (!c1) return;
    ctx.strokeStyle='rgba(96,78,54,0.95)';
    ctx.lineWidth=Math.max(1.4,(FOCAL/c1.z)*0.014);
    ctx.beginPath(); ctx.moveTo(c0.x,c0.y); ctx.lineTo(c1.x,c1.y); ctx.stroke();
    // 灯罩（锥台）
    var sc2=FOCAL/c1.z, rx=sc2*0.30, rt=sc2*0.10, hh=sc2*0.17;
    var g=ctx.createLinearGradient(c1.x-rx,c1.y,c1.x+rx,c1.y);
    g.addColorStop(0, shade(lv.room.light,-0.55));
    g.addColorStop(0.45, lv.room.light);
    g.addColorStop(1, shade(lv.room.light,-0.42));
    ctx.fillStyle=g;
    ctx.beginPath();
    ctx.moveTo(c1.x-rx, c1.y); ctx.lineTo(c1.x+rx, c1.y);
    ctx.lineTo(c1.x+rt, c1.y-hh); ctx.lineTo(c1.x-rt, c1.y-hh);
    ctx.closePath(); ctx.fill();
    // 罩口亮边 + 灯泡
    ctx.strokeStyle='rgba(255,244,208,0.55)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(c1.x-rx,c1.y); ctx.lineTo(c1.x+rx,c1.y); ctx.stroke();
    var bp=project([L2[0], ROOM.H-0.52, L2[1]], cam, eye);
    if (bp){
      var br=(FOCAL/bp.z)*0.075;
      ctx.fillStyle='rgba(255,240,200,0.95)';
      ctx.beginPath(); ctx.arc(bp.x,bp.y,Math.max(1.2,br),0,Math.PI*2); ctx.fill();
    }
  }
}

/* 环境光 / 窗光 / 暗角：全部画在墙之后、家具之前，家具仍然清楚 */
function hexA(hex,a){ var c=hex2rgb(hex); return 'rgba('+c[0]+','+c[1]+','+c[2]+','+a+')'; }

function wallPoint(wallId, u, y){
  var X=ROOM.X, Z=ROOM.Z;
  if (wallId==='n') return [-X+u, y, -Z];
  if (wallId==='s') return [ X-u, y,  Z];
  if (wallId==='w') return [-X, y, Z-u];
  return [X, y, -Z+u];
}
/* 房间吊灯坐标 [x,z]：优先用关卡数据 room.lamps，缺省按四角对称铺，
 * 天花板灯具、地面光池、空气光晕三处都读这一份，光晕不会"漂"在空处。 */
function roomLamps(lv){
  if (!lv) return [];
  if (!lv.__lamps){
    var L=lv.room && lv.room.lamps;
    if (!L || !L.length){
      var X=ROOM.X, Z=ROOM.Z;
      L=[[-X*0.42,-Z*0.62],[X*0.42,-Z*0.62],[-X*0.42,Z*0.62],[X*0.42,Z*0.62]];
    }
    // 檐下一排红灯笼（room.lanterns）也是光源：和四角吊灯一起参与光池/光晕
    if (lv.room && lv.room.lanterns && lv.room.lanterns.length) L = L.concat(lv.room.lanterns);
    lv.__lamps=L;
  }
  return lv.__lamps;
}
/* 窗光：冷白落在窗下地面（画在家具之前，不会糊住物件），
 * 外圈接一层室内暖光，形成冷暖过渡；不再画悬空的光束锥。 */
function drawWindowLight(cam, eye, lv){
  var wid=lv.room.window; if (!wid) return;
  var len = (wid==='n'||wid==='s') ? 2*ROOM.X : 2*ROOM.Z;
  var spots=[len*0.37, len*0.63];
  var inward = { n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[wid];
  var COOL='#D6E6FF';
  for (var i=0;i<spots.length;i++){
    var p0=wallPoint(wid, spots[i], 0);
    var pf=[p0[0]+inward[0]*1.4, 0.02, p0[2]+inward[2]*1.4];
    var pr=project(pf,cam,eye);
    if (!pr) continue;
    var r=(FOCAL/pr.z)*1.5;
    if (r<3) continue;
    var g=ctx.createRadialGradient(pr.x,pr.y,2,pr.x,pr.y,r);
    g.addColorStop(0, hexA(COOL,0.13));
    g.addColorStop(0.5, hexA(COOL,0.055));
    g.addColorStop(0.86, hexA(lv.room.light,0.035));
    g.addColorStop(1, hexA(lv.room.light,0));
    ctx.fillStyle=g;
    ctx.save(); ctx.translate(pr.x,pr.y); ctx.scale(1,0.44);
    ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.fill(); ctx.restore();
  }
}
/* 白天房间：从窗洞斜插进屋的一道阳光柱（概念图里的尘埃光柱） */
function drawSunShaft(cam, eye, lv){
  var wid=lv.room.window; if (!wid) return;
  var len=(wid==='n'||wid==='s') ? 2*ROOM.X : 2*ROOM.Z;
  var inward={ n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[wid];
  var spans=[[len*0.25,len*0.49],[len*0.51,len*0.75]];
  for (var i=0;i<spans.length;i++){
    var a=wallPoint(wid, spans[i][0], 2.25), b=wallPoint(wid, spans[i][1], 2.25);
    var dep=4.6, drop=1.55;
    var pts=[
      [a[0],a[1],a[2]], [b[0],b[1],b[2]],
      [b[0]+inward[0]*dep, b[1]-drop, b[2]+inward[2]*dep],
      [a[0]+inward[0]*dep, a[1]-drop, a[2]+inward[2]*dep]
    ];
    var scr=clipNearToScreen(pts.map(function(q){ return worldToCam(q,cam,eye); }));
    if (scr.length<3) continue;
    var minY=1e9,maxY=-1e9,ci;
    for (ci=0;ci<scr.length;ci++){ if (scr[ci][1]<minY) minY=scr[ci][1]; if (scr[ci][1]>maxY) maxY=scr[ci][1]; }
    minY=Math.max(minY,-H); maxY=Math.min(maxY,2*H);
    var sg=ctx.createLinearGradient(0,minY,0,maxY);
    var sk = lv.room.sunPatch ? 1.8 : 1;
    sg.addColorStop(0, hexA(lv.room.light,0.13*sk));
    sg.addColorStop(0.6, hexA(lv.room.light,0.05*sk));
    sg.addColorStop(1, hexA(lv.room.light,0));
    // 与面粉光柱同一个坑：光柱跨过相机近平面时按纵深切段，近端被身体挡住就不画
    beamBands(cam,eye, pts[0],pts[1],pts[2],pts[3], 6, sg);
  }
}
/* 木百叶投下的条状硬影（老办公室）：叶缝把阳光切成一条条，
 * 一条落在对面墙上（横向亮条），一条落在地上（从窗向屋内延伸的光带）。 */
function drawBlindWallBands(cam, eye, lv){
  var wid=lv.room.window, opp={ e:'w', w:'e', n:'s', s:'n' }[wid];
  if (!opp) return;
  var X=ROOM.X, Z=ROOM.Z;
  var x = opp==='w' ? -X+0.03 : (opp==='e' ? X-0.03 : 0);
  var z = opp==='n' ? -Z+0.03 : (opp==='s' ? Z-0.03 : 0);
  var vertical = (opp==='w' || opp==='e');   // 东西墙：条带沿 z 铺、按 y 分档
  var span = vertical ? 2*Z : 2*X;
  var y0=0.95, y1=2.70, step=0.36, bw=0.12;
  for (var y=y0; y<y1; y+=step){
    var k5=hash(y*7.3+lv.id.length*2.1);
    var pts;
    if (vertical) pts=[[x,y,z-span/2],[x,y,z+span/2],[x,y+bw,z+span/2],[x,y+bw,z-span/2]];
    else          pts=[[x-span/2,y,z],[x+span/2,y,z],[x+span/2,y+bw,z],[x-span/2,y+bw,z]];
    worldQuad(cam,eye,pts,hexA(lv.room.light,0.09+0.07*k5));
    var pts2;
    if (vertical) pts2=[[x,y+bw*0.70,z-span/2],[x,y+bw,z-span/2],[x,y+bw,z+span/2],[x,y+bw*0.70,z+span/2]];
    else          pts2=[[x-span/2,y+bw*0.70,z],[x+span/2,y+bw*0.70,z],[x+span/2,y+bw,z],[x-span/2,y+bw,z]];
    worldQuad(cam,eye,pts2,hexA(lv.room.light,0.20+0.12*k5));
  }
}
function drawBlindFloorBands(cam, eye, lv){
  var wid=lv.room.window;
  var inw={ n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[wid];
  if (!inw) return;
  var X=ROOM.X, Z=ROOM.Z;
  var EW=(wid==='e'||wid==='w');
  var span = EW ? 2*Z : 2*X;
  var step=0.46, bw=0.24, dep=6.2;
  for (var i=0;i<Math.floor(span/step);i++){
    var off=-span/2 + (i+0.5)*step;
    var a, b, c2, d2;
    if (EW){
      var xs = wid==='e' ? X : -X, xe = xs + inw[0]*dep;
      var zA=-0+off-bw/2, zB=off+bw/2;
      // 只画落在房间范围内的一段
      var x0=Math.min(xs,xe), x1=Math.max(xs,xe);
      a=[x0,0.014,zA]; b=[x1,0.014,zA]; c2=[x1,0.014,zB]; d2=[x0,0.014,zB];
    } else {
      var zs = wid==='n' ? -Z : Z, ze = zs + inw[2]*dep;
      var xA=off-bw/2, xB=off+bw/2;
      var z0b=Math.min(zs,ze), z1b=Math.max(zs,ze);
      a=[xA,0.014,z0b]; b=[xB,0.014,z0b]; c2=[xB,0.014,z1b]; d2=[xA,0.014,z1b];
    }
    worldQuad(cam,eye,[a,b,c2,d2], hexA(lv.room.light, 0.16));
  }
}
/* ---------------- 四关专属的空气层：窗外轻轨 / 面粉光柱 / 天窗冷光 ----------------
 * 都画在墙与地面之后、家具之前，所以光柱不会糊住物件，剪影也不会压到窗套上。 */

/* 窗洞在墙上的位置（与 buildWallTex 的排版一致），用来把剪影裁在窗里 */
function wallWindowRects(lv, w){
  if (!w || lv.room.window !== w.id) return null;
  var dark = isNightRoom(lv);
  var ww = dark ? 0.27 : 0.24;
  var wh = dark ? 0.80 : 0.52;
  var y0 = dark ? 0.055 : 0.17;
  var out=[], ps=[0.25, 0.75-ww];
  for (var i=0;i<2;i++)
    out.push({ u0:ps[i]*w.len, u1:(ps[i]+ww)*w.len, y0:y0*ROOM.H, y1:(y0+wh)*ROOM.H });
  return out;
}
/* lv7：一列带窗灯的车厢横穿窗外（剪影缓慢开过，裁在两个窗洞里） */
function drawTrainPass(cam, eye, lv, T){
  var wid = lv.room.window; if (!wid) return;
  var ws = wallDefs(), w=null, i, k;
  for (i=0;i<ws.length;i++) if (ws[i].id===wid) w=ws[i];
  if (!w) return;
  var rects = wallWindowRects(lv, w); if (!rects) return;
  ctx.save();
  ctx.beginPath();
  var any=false;
  for (i=0;i<rects.length;i++){
    var r=rects[i];
    var q=[wallPoint(wid,r.u0,r.y0), wallPoint(wid,r.u1,r.y0),
           wallPoint(wid,r.u1,r.y1), wallPoint(wid,r.u0,r.y1)];
    var sp=[], ok=true;
    for (k=0;k<4;k++){ var pp=project(q[k],cam,eye); if (!pp){ ok=false; break; } sp.push(pp); }
    if (!ok) continue;
    any=true;
    ctx.moveTo(sp[0].x,sp[0].y);
    for (k=1;k<4;k++) ctx.lineTo(sp[k].x,sp[k].y);
    ctx.closePath();
  }
  if (!any){ ctx.restore(); return; }
  ctx.clip();
  function carQuad(u0,u1,y0,y1,col){
    if (u1 < -2 || u0 > w.len+2) return;
    var lq=[wallPoint(wid,u0,y0), wallPoint(wid,u1,y0), wallPoint(wid,u1,y1), wallPoint(wid,u0,y1)];
    var lp=[], ok2=true;
    for (var m=0;m<4;m++){ var pj=project(lq[m],cam,eye); if (!pj){ ok2=false; break; } lp.push(pj); }
    if (!ok2) return;
    ctx.beginPath(); ctx.moveTo(lp[0].x,lp[0].y);
    for (m=1;m<4;m++) ctx.lineTo(lp[m].x,lp[m].y);
    ctx.closePath(); ctx.fillStyle=col; ctx.fill();
  }
  // 轨道：贴着墙一条暗带（车永远在这条线上跑）
  carQuad(-2, w.len+2, 0.90, 0.98, 'rgba(34,38,36,0.75)');
  var loop = w.len + 20;
  var head = ((T*2.0) % loop) - 10;
  for (var c2=0; c2<6; c2++){
    var u0 = head + c2*3.35, u1 = u0 + 3.15;
    if (u1 < -2 || u0 > w.len+2) continue;
    // 车身剪影（墨绿车厢）+ 车顶压条
    carQuad(u0, u1, 1.38, 2.36, 'rgba(34,44,40,0.94)');
    carQuad(u0, u1, 2.36, 2.44, 'rgba(58,66,60,0.94)');
    carQuad(u0, u1, 1.18, 1.38, 'rgba(22,26,24,0.94)');
    // 窗灯带：五扇暖黄车窗 + 一点冷白反光
    for (k=0;k<5;k++){
      var ua = u0 + 0.26 + k*0.56;
      carQuad(ua, ua+0.42, 1.72, 2.24, 'rgba(255,226,152,0.90)');
      carQuad(ua, ua+0.42, 1.72, 1.86, 'rgba(255,248,214,0.55)');
    }
    // 转向架 + 车钩
    carQuad(u0+0.45, u0+1.20, 0.98, 1.18, 'rgba(16,18,18,0.92)');
    carQuad(u0+1.95, u0+2.70, 0.98, 1.18, 'rgba(16,18,18,0.92)');
    carQuad(u1-0.04, u1+0.10, 1.62, 1.72, 'rgba(20,22,22,0.9)');
  }
  // 车头灯 + 车尾的拖影
  var hl=head+3.1;
  carQuad(hl-0.30, hl+0.02, 1.58, 1.80, 'rgba(255,244,200,0.85)');
  carQuad(head-2.4, head-0.2, 1.38, 2.36, 'rgba(30,38,34,0.35)');
  ctx.restore();
}
/* 光柱分带：把一道光柱按纵深切成 segs 段，只画「四个顶点都在身前」的段。
 * 不分带的话，只要有一个顶点落到近平面之后，clipNearToScreen 就会把它投到
 * 屏幕外几千像素（实测包围盒 46000×5200），半透明填充变成整屏铺满，
 * 玩家一旦走进光柱里手机就卡成幻灯片。软效果少画被身体挡住的近端完全看不出来。 */
function lerpPt3(a, b, t){
  return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
}
function beamBands(cam, eye, pA, pB, pC, pD, segs, col){
  var near=0.45, i, k, s0, s1, corners, cps, ok, scr;
  // 快路：四个顶点都在身前就整块一次画完（绝大多数机位都是这种，不多花一笔）
  corners=[pA, pB, pC, pD]; cps=[]; ok=true;
  for (k=0;k<4;k++){
    var c0=worldToCam(corners[k],cam,eye);
    if (c0.z < near){ ok=false; break; }
    cps.push(c0);
  }
  if (ok){
    scr=clipNearToScreen(cps);
    if (scr.length>=3) fillPoly(scr, col);
    return;
  }
  for (i=0;i<segs;i++){
    s0=i/segs; s1=(i+1)/segs;
    corners=[
      lerpPt3(pA,pD,s0), lerpPt3(pB,pC,s0),
      lerpPt3(pB,pC,s1), lerpPt3(pA,pD,s1)
    ];
    cps=[]; ok=true;
    for (k=0;k<4;k++){
      var cq=worldToCam(corners[k],cam,eye);
      if (cq.z < near){ ok=false; break; }
      cps.push(cq);
    }
    if (!ok) continue;
    scr=clipNearToScreen(cps);
    if (scr.length>=3) fillPoly(scr, col);
  }
}
/* lv8：从西墙木窗斜射进屋的一束强光（光柱 + 地面光斑 + 空气里的面粉浮尘） */
function drawFlourBeam(cam, eye, lv, T){
  var wid = lv.room.window; if (!wid) return;
  var inward = { n:[0,0,1], s:[0,0,-1], w:[1,0,0], e:[-1,0,0] }[wid];
  if (!inward) return;
  var Z=ROOM.Z;
  var a=wallPoint(wid, Z*0.58, 2.30), b=wallPoint(wid, Z*0.82, 2.30);
  var dep=7.6, drop=1.90;
  var pts=[[a[0],a[1],a[2]], [b[0],b[1],b[2]],
           [b[0]+inward[0]*dep, b[1]-drop, b[2]+inward[2]*dep],
           [a[0]+inward[0]*dep, a[1]-drop, a[2]+inward[2]*dep]];
  var scr=clipNearToScreen(pts.map(function(q){ return worldToCam(q,cam,eye); }));
  if (scr.length>=3){
    var minY=1e9, maxY=-1e9, ci;
    for (ci=0;ci<scr.length;ci++){ if (scr[ci][1]<minY) minY=scr[ci][1]; if (scr[ci][1]>maxY) maxY=scr[ci][1]; }
    minY=Math.max(minY,-H); maxY=Math.min(maxY,2*H);
    var sg=ctx.createLinearGradient(0,minY,0,maxY);
    sg.addColorStop(0,'rgba(255,248,224,0.42)');
    sg.addColorStop(0.5,'rgba(255,242,206,0.22)');
    sg.addColorStop(1,'rgba(255,236,190,0.03)');
    // 用「叠加」混合，光柱才是"发亮"而不是"蒙一层灰"
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    beamBands(cam,eye, pts[0],pts[1],pts[2],pts[3], 8, sg);
    // 光束芯：中间再压一条更亮的窄带，光才有「束」的形状
    var l3=lerpPt3;
    var core=[l3(pts[0],pts[1],0.28), l3(pts[0],pts[1],0.72),
              l3(pts[3],pts[2],0.72), l3(pts[3],pts[2],0.28)];
    beamBands(cam,eye, core[0],core[1],core[2],core[3], 8, 'rgba(255,252,232,0.16)');
    ctx.restore();
  }
  // 地面光斑：光柱落到地上摊开的一块，边角柔化
  var gpx=(a[0]+b[0])/2 + inward[0]*dep*0.92;
  var gpz=(a[2]+b[2])/2 + inward[2]*dep*0.92;
  var gpr=project([gpx,0.02,gpz],cam,eye);
  if (gpr){
    var gr=(FOCAL/gpr.z)*1.7;
    if (gr>W) gr=W;                 // 站在光斑正中时半径会炸到几千像素，按屏幕宽收口
    if (gr>4){
      var gg=ctx.createRadialGradient(gpr.x,gpr.y,1,gpr.x,gpr.y,gr);
      gg.addColorStop(0,'rgba(255,250,226,0.46)');
      gg.addColorStop(0.45,'rgba(255,244,210,0.20)');
      gg.addColorStop(1,'rgba(255,242,206,0)');
      ctx.save();
      ctx.globalCompositeOperation='lighter';
      ctx.translate(gpr.x,gpr.y); ctx.scale(1,0.44);
      ctx.fillStyle=gg; ctx.beginPath(); ctx.arc(0,0,gr,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }
  // 光柱里翻腾的面粉浮尘
  for (var i=0;i<34;i++){
    var t=hash(i*3.7), s=hash(i*7.9);
    var ph=(T*0.05 + hash(i*5.3)) % 1;
    var wx=a[0]+(b[0]-a[0])*t + inward[0]*dep*s;
    var wz=a[2]+(b[2]-a[2])*t + inward[2]*dep*s;
    var wy=2.28 - drop*s + Math.sin(ph*6.283+i)*0.06;
    var pp2=project([wx,wy,wz],cam,eye);
    if (!pp2) continue;
    var pa=0.10+0.28*hash(i*11.1)*(0.4+0.6*Math.sin(ph*6.283));
    ctx.fillStyle='rgba(255,250,228,'+pa.toFixed(2)+')';
    ctx.beginPath(); ctx.arc(pp2.x,pp2.y,Math.max(0.7,(FOCAL/pp2.z)*0.008),0,Math.PI*2); ctx.fill();
  }
}
/* lv9：大天窗往下打的一道冷光（四棱台光柱 + 地面冷光斑） */
function drawSkyShaft(cam, eye, lv){
  var Hh=ROOM.H;
  var sx0=-2.4, sx1=2.4, sz0=-6.6, sz1=-1.6, k=1.20;
  var top=[[sx0,Hh-0.10,sz0],[sx1,Hh-0.10,sz0],[sx1,Hh-0.10,sz1],[sx0,Hh-0.10,sz1]];
  var bot=[[sx0*k,0.02,sz0*k],[sx1*k,0.02,sz0*k],
           [sx1*k,0.02,sz1*k],[sx0*k,0.02,sz1*k]];
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  for (var i=0;i<4;i++){
    var j=(i+1)%4;
    // 四棱台的每一面都按高度切 6 段：玩家站到天窗底下时顶点会落到近平面之后，
    // 不分段就会把整屏涂成一层冷光（手机上直接卡死）
    beamBands(cam,eye, top[i],top[j],bot[j],bot[i], 6, 'rgba(196,222,255,0.055)');
  }
  ctx.restore();
  var cp=project([0,0.02,(sz0+sz1)/2],cam,eye);
  if (!cp) return;
  var r=(FOCAL/cp.z)*2.6;
  if (r<5) return;
  if (r>W) r=W;                     // 站在光斑正中时半径会炸到上千像素，按屏幕宽收口
  var g=ctx.createRadialGradient(cp.x,cp.y,1,cp.x,cp.y,r);
  g.addColorStop(0,'rgba(206,228,255,0.30)');
  g.addColorStop(0.55,'rgba(196,220,255,0.13)');
  g.addColorStop(1,'rgba(190,214,255,0)');
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  ctx.translate(cp.x,cp.y); ctx.scale(1,0.42);
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.fill();
  ctx.restore();
}

function drawAtmosphere(cam, eye, lv, T, S){
  // 地平线一带的暖光：避免地面 / 下半墙死黑（夜灯房间要留出对比，压到很淡）
  var night = isNightRoom(lv);
  // 镜面地板的房间不铺这么厚的环境光（会把黑大理石洗成灰板）
  var ambK = (lv.room && lv.room.floor==='mirror') ? 0.72 : 1;
  var g=ctx.createLinearGradient(0, H*0.24, 0, H);
  g.addColorStop(0,'rgba(0,0,0,0)');
  g.addColorStop(0.5, hexA(lv.room.light, (night?0.045:0.10)*ambK));
  g.addColorStop(1,  hexA(lv.room.light, (night?0.015:0.03)*ambK));
  ctx.fillStyle=g; ctx.fillRect(0,H*0.24,W,H*0.76);
  drawWindowLight(cam, eye, lv);
  if (!night && !lv.room.blinds) drawSunShaft(cam, eye, lv);
  // 关卡特有空气层：窗外轻轨剪影 / 面粉光柱 / 天窗冷光
  if (lv.room.trainPass) drawTrainPass(cam, eye, lv, T);
  if (lv.room.flourBeam) drawFlourBeam(cam, eye, lv, T);
  if (lv.room.skylight) drawSkyShaft(cam, eye, lv);
  // 木百叶的房间：阳光被叶缝切成条状硬影（墙面一道、地面一道）
  if (lv.room.blinds){
    drawBlindWallBands(cam, eye, lv);
    drawBlindFloorBands(cam, eye, lv);
  }
  // 房间整体的暖空气感（很淡；地面主光已经由各吊灯光池负责）
  var cxp=CX, cyp=H*0.86;
  var rg=ctx.createRadialGradient(cxp,cyp,10,cxp,cyp,W*0.5);
  rg.addColorStop(0, hexA(lv.room.light,(night?0.035:0.07)*ambK));
  rg.addColorStop(1, hexA(lv.room.light,0));
  ctx.fillStyle=rg; ctx.fillRect(0,H*0.46,W,H*0.54);
  // 灯笼把周围一圈墙/顶照暖：没有这层，灯只是"贴"在空气里
  if (night){
    var lamps=roomLamps(lv);
    for (var i=0;i<lamps.length;i++){
      var lp=project([lamps[i][0], ROOM.H-0.74, lamps[i][1]], cam, eye);
      if (!lp) continue;
      var lr=(FOCAL/lp.z)*1.9;
      if (lr<4) continue;
      var lg2=ctx.createRadialGradient(lp.x,lp.y,1,lp.x,lp.y,lr);
      lg2.addColorStop(0,'rgba(255,150,86,0.16)');
      lg2.addColorStop(0.45,'rgba(255,120,60,0.07)');
      lg2.addColorStop(1,'rgba(255,110,50,0)');
      ctx.fillStyle=lg2; ctx.fillRect(lp.x-lr,lp.y-lr,lr*2,lr*2);
    }
  }
  // 机房：空气里的体积雾（工矿灯把浮尘照亮，一进门就有"深、脏、闷"的空间感）
  if (lv.room && lv.room.fog){
    var lamps3=roomLamps(lv);
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    for (var f2=0; f2<lamps3.length; f2++){
      var fp2=project([lamps3[f2][0], ROOM.H-0.62, lamps3[f2][1]], cam, eye);
      if (!fp2) continue;
      var fr2=(FOCAL/fp2.z)*2.4;
      if (fr2<6) continue;
      var fg2=ctx.createRadialGradient(fp2.x,fp2.y,1,fp2.x,fp2.y,fr2);
      fg2.addColorStop(0,'rgba(255,206,150,0.10)');
      fg2.addColorStop(0.42,'rgba(255,186,130,0.045)');
      fg2.addColorStop(1,'rgba(255,180,120,0)');
      ctx.save(); ctx.translate(fp2.x,fp2.y); ctx.scale(1,1.85);
      ctx.fillStyle=fg2; ctx.beginPath(); ctx.arc(0,0,fr2,0,Math.PI*2); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    // 一层贴在屏幕下沿的薄雾（雾沉在地面附近）
    var mist=ctx.createLinearGradient(0,H*0.44,0,H);
    mist.addColorStop(0,'rgba(150,150,150,0)');
    mist.addColorStop(0.62,'rgba(146,148,148,0.055)');
    mist.addColorStop(1,'rgba(132,136,138,0.10)');
    ctx.fillStyle=mist; ctx.fillRect(0,H*0.44,W,H*0.56);
  }
}
function drawDust(cam, eye, T, count){
  var n = count || 16;
  ctx.save();
  for (var k=0;k<n;k++){
    var h1=hash(k*3.1), h2=hash(k*7.7+2), h3=hash(k*5.3+9);
    var fz=0.9+h2*6.5;
    var lx=(h1-0.5)*5.0;
    var ly=0.35+((h3+T*0.035)%1)*2.4;
    var px=cam.x + cam.f[0]*fz + cam.r[0]*lx;
    var pz=cam.z + cam.f[2]*fz + cam.r[2]*lx;
    var py=ly + eye*0.0;
    var pr=project([px,py,pz],cam,eye);
    if (!pr) continue;
    var a=0.06+0.10*h3;
    ctx.fillStyle='rgba(255,242,214,'+a+')';
    ctx.beginPath(); ctx.arc(pr.x,pr.y, Math.max(0.6,(FOCAL/pr.z)*0.006), 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();
}
function drawVignette(lv){
  var night = isNightRoom(lv);
  if (night){
    // 夜场调色：整体压暗并偏暖一档，画面对比才压得住（概念图是"暗里有光"）
    ctx.save();
    ctx.globalCompositeOperation='multiply';
    ctx.fillStyle='#CBB394';
    ctx.fillRect(0,0,W,H);
    ctx.restore();
  }
  var g=ctx.createRadialGradient(CX, CY*0.92, H*0.32, CX, CY, W*0.72);
  g.addColorStop(0,'rgba(0,0,0,0)');
  g.addColorStop(0.72, night?'rgba(6,4,3,0.26)':'rgba(8,6,4,0.16)');
  g.addColorStop(1, night?'rgba(5,4,3,0.62)':'rgba(8,6,4,0.46)');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
}

function drawWalls(cam, eye, lv, walls, yaw){
  var step=2;
  var maxZ = Math.hypot(ROOM.X,ROOM.Z)*1.4;
  // 水平射线用未俯仰的前向（墙面竖直，命中与 pitch 无关）
  var fx=Math.sin(yaw), fz=-Math.cos(yaw);
  var rx=Math.cos(yaw), rz=Math.sin(yaw);
  for (var sx=0; sx<W; sx+=step){
    var ndx=(sx-CX)/FOCAL;
    var dir=[ fx+rx*ndx, 0, fz+rz*ndx ];
    var dl=Math.hypot(dir[0],dir[2]); dir[0]/=dl; dir[2]/=dl;
    var best=null, bt=1e9;
    for (var wi=0; wi<walls.length; wi++){
      var w=walls[wi];
      var denom = dir[0]*w.N[0]+dir[2]*w.N[2];
      // denom<0：射线迎着墙面法线走（朝这面墙去）
      if (denom >= -1e-6) continue;
      var t=((w.O[0]-cam.x)*w.N[0]+(w.O[2]-cam.z)*w.N[2]) / denom;
      if (t<=NEAR || t>=bt) continue;
      var hx=cam.x+dir[0]*t, hz=cam.z+dir[2]*t;
      var u=(hx-w.O[0])*w.U[0]+(hz-w.O[2])*w.U[2];
      if (u<0 || u>w.len) continue;
      bt=t; best={ w:w, u:u, t:t };
    }
    if (!best) continue;
    var tex=buildWallTex(lv, best.w);
    var yTop=project([best.w.O[0]+best.w.U[0]*best.u, ROOM.H, best.w.O[2]+best.w.U[2]*best.u], cam, eye);
    var yBot=project([best.w.O[0]+best.w.U[0]*best.u, 0, best.w.O[2]+best.w.U[2]*best.u], cam, eye);
    if (!yTop || !yBot) continue;
    var top=Math.min(yTop.y,yBot.y), bot=Math.max(yTop.y,yBot.y);
    if (tex){
      var tx=clamp(Math.round(best.u/best.w.len*(tex.width-1)),0,tex.width-1);
      try { ctx.drawImage(tex, tx,0,1,tex.height, sx, top, step, bot-top); }
      catch(e){ ctx.fillStyle=lv.room.wallCol; ctx.fillRect(sx,top,step,bot-top); }
    } else { ctx.fillStyle=lv.room.wallCol; ctx.fillRect(sx,top,step,bot-top); }
    var fog=clamp((best.t-2.2)/maxZ,0,1)*0.22;
    if (fog>0.01){ ctx.fillStyle='rgba(6,6,10,'+fog+')'; ctx.fillRect(sx,top,step,bot-top); }
  }
}

/* 灯具光晕：位置直接取 roomLamps（与天花板吊灯、地面光池同一坐标），
 * 半径按灯具远近缩放，近处的灯罩外沿还会带一圈暖边，光源不再凭空漂浮。 */
function drawLampGlow(cam, eye, lv){
  var lamps=roomLamps(lv);
  var night = isNightRoom(lv);
  var gy = ROOM.H - (night?0.74:0.50);
  for (var i=0;i<lamps.length;i++){
    var L=lamps[i];
    var p=project([L[0], gy, L[1]], cam, eye);
    if (!p) continue;
    var r=(FOCAL/p.z)*(night?1.5:1.0);
    if (r<2) continue;
    var g=ctx.createRadialGradient(p.x,p.y,1,p.x,p.y,r);
    if (night){
      g.addColorStop(0, 'rgba(255,146,84,0.30)');
      g.addColorStop(0.30, 'rgba(255,110,58,0.14)');
      g.addColorStop(0.70, hexA(lv.room.light,0.05));
      g.addColorStop(1, hexA(lv.room.light,0));
    } else {
      g.addColorStop(0, hexA(lv.room.light,0.34));
      g.addColorStop(0.35, hexA(lv.room.light,0.14));
      g.addColorStop(0.72, hexA(lv.room.light,0.04));
      g.addColorStop(1, hexA(lv.room.light,0));
    }
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,r,0,Math.PI*2); ctx.fill();
  }
}

/* 身后的门：南墙正中一扇老木门（门套 + 双扇 + 门芯板 + 铜拉手），
 * 提醒出口方向，也给房间一个"有进有出"的落点。 */
function doorQuad(cam, eye, z, x0, y0, x1, y1){
  var pts=[[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]]
    .map(function(p){ return worldToCam(p,cam,eye); });
  return clipNearToScreen(pts);
}
function drawDoor(cam, eye, lv){
  var z=ROOM.Z-0.03;
  var base=lv.room.wallCol;
  // 门套
  fillPoly(doorQuad(cam,eye,z,-0.68,0,0.68,2.26), shade(base,-0.60));
  fillPoly(doorQuad(cam,eye,z,-0.63,0,0.63,2.20), shade(base,-0.44));
  // 两块门扇
  fillPoly(doorQuad(cam,eye,z,-0.58,0.01,-0.012,2.12), shade(base,-0.24));
  fillPoly(doorQuad(cam,eye,z, 0.012,0.01, 0.58,2.12), shade(base,-0.20));
  // 门芯板：每扇上下各一块，凹进去一圈
  var pn=[[-0.50,1.22,-0.10,1.98],[-0.50,0.24,-0.10,1.06],
          [ 0.10,1.22, 0.50,1.98],[ 0.10,0.24, 0.50,1.06]];
  for (var i=0;i<pn.length;i++){
    var q=pn[i];
    fillPoly(doorQuad(cam,eye,z,q[0],q[1],q[2],q[3]), shade(base,-0.05));
    fillPoly(doorQuad(cam,eye,z,q[0]+0.02,q[1]+0.02,q[2]-0.02,q[3]-0.02), shade(base,-0.18));
  }
  // 中缝
  fillPoly(doorQuad(cam,eye,z,-0.012,0.01,0.012,2.12), shade(base,-0.66));
  // 门缝透出的暖光（门后有人间烟火）
  fillPoly(doorQuad(cam,eye,z,-0.56,0,0.56,0.014), 'rgba(255,200,130,0.30)');
  // 铜拉手
  var hz=z-0.01;
  var h1=project([-0.075,1.02,hz],cam,eye), h2=project([0.075,1.02,hz],cam,eye);
  var rr = h1 ? clamp((FOCAL/h1.z)*0.028, 1.6, 9) : 3;
  for (var h=0;h<2;h++){
    var hp = h?h2:h1; if(!hp) continue;
    ctx.fillStyle='#C8A24A';
    ctx.beginPath(); ctx.arc(hp.x,hp.y,rr,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='rgba(255,240,190,0.55)';
    ctx.beginPath(); ctx.arc(hp.x-rr*0.28,hp.y-rr*0.28,rr*0.38,0,Math.PI*2); ctx.fill();
  }
  // 门口地面一小片光
  var sp=project([0,0.01,z-0.5],cam,eye);
  if (sp){
    var rx=(FOCAL/sp.z)*0.85, ry=(FOCAL/sp.z)*0.24;
    var g=ctx.createRadialGradient(sp.x,sp.y,1,sp.x,sp.y,rx);
    g.addColorStop(0,'rgba(255,206,140,0.14)'); g.addColorStop(1,'rgba(255,206,140,0)');
    ctx.save(); ctx.translate(sp.x,sp.y); ctx.scale(1,ry/rx);
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,rx,0,Math.PI*2); ctx.fill();
    ctx.restore();
  }
}

/* ---------------- 传送门（北墙尽头） ----------------
 * 未通关：灰暗门洞轮廓 + 「打开保险柜后开启」牌；
 * 通关后：白色光拱脉动 + 地面光环 + 上升光点，走进去进下一关。 */
function drawPortal(S, cam, eye, T){
  var z = -ROOM.Z + 0.05;
  var open = !!S.portalOpen;
  var pulse = 0.55 + 0.45*Math.sin(T*2.6);
  var w=0.9, h=2.6;
  var corners=[[PORTAL.x-w,0.001,z],[PORTAL.x+w,0.001,z],[PORTAL.x+w,h,z],[PORTAL.x-w,h,z]]
    .map(function(p){return worldToCam(p,cam,eye);});
  var scr=clipNearToScreen(corners);
  if (!open){
    // 未开启：一扇封死的铁栅石门（石框 + 铁栅 + 横梁 + 铜锁板 + 微弱蓝符文）
    var outer=[[PORTAL.x-w-0.18,0.001,z],[PORTAL.x+w+0.18,0.001,z],
               [PORTAL.x+w+0.18,h+0.22,z],[PORTAL.x-w-0.18,h+0.22,z]]
      .map(function(p){return worldToCam(p,cam,eye);});
    fillPoly(clipNearToScreen(outer), shade(S.lv.room.wallCol,-0.58));
    var inner=[[PORTAL.x-w+0.06,0.001,z],[PORTAL.x+w-0.06,0.001,z],
               [PORTAL.x+w-0.06,h-0.06,z],[PORTAL.x-w+0.06,h-0.06,z]]
      .map(function(p){return worldToCam(p,cam,eye);});
    fillPoly(clipNearToScreen(inner), '#2E241C');
    // 门内暗处一点微光，像后面有走廊
    var cm0=project([PORTAL.x, h*0.62, z+0.02], cam, eye);
    if (cm0){
      var gg0=ctx.createRadialGradient(cm0.x,cm0.y,2,cm0.x,cm0.y,(FOCAL/cm0.z)*1.0);
      gg0.addColorStop(0,'rgba(140,170,200,0.28)');
      gg0.addColorStop(1,'rgba(140,170,200,0)');
      ctx.fillStyle=gg0; ctx.fillRect(0,0,W,H);
    }
    // 门两侧壁灯投影，先给门框一点照明，铁栅才看得清
    for (var sl=-1; sl<=1; sl+=2){
      var sp2=project([PORTAL.x+sl*(w+0.55), 2.0, z+0.05], cam, eye);
      if (!sp2) continue;
      var sr=(FOCAL/sp2.z)*0.85;
      var sg=ctx.createRadialGradient(sp2.x,sp2.y,1,sp2.x,sp2.y,sr);
      sg.addColorStop(0,'rgba(255,206,130,0.26)');
      sg.addColorStop(1,'rgba(255,206,130,0)');
      ctx.fillStyle=sg; ctx.beginPath(); ctx.arc(sp2.x,sp2.y,sr,0,Math.PI*2); ctx.fill();
    }
    // 石框亮边
    var os=clipNearToScreen(outer);
    if (os.length>=3){
      ctx.strokeStyle='rgba(158,132,96,0.55)'; ctx.lineWidth=3;
      ctx.beginPath(); ctx.moveTo(os[0][0],os[0][1]);
      for (var oi=1;oi<os.length;oi++) ctx.lineTo(os[oi][0],os[oi][1]);
      ctx.closePath(); ctx.stroke();
    }
    // 铁栅：竖 5 根 + 横 2 道
    var barCol='rgba(182,192,206,0.88)';
    ctx.strokeStyle=barCol; ctx.lineWidth=2;
    for (var bx=-0.72; bx<=0.73; bx+=0.36){
      var a2=project([PORTAL.x+bx, 0.03, z+0.01], cam, eye);
      var b2=project([PORTAL.x+bx, h-0.08, z+0.01], cam, eye);
      if (!a2||!b2) continue;
      ctx.beginPath(); ctx.moveTo(a2.x,a2.y); ctx.lineTo(b2.x,b2.y); ctx.stroke();
    }
    ctx.lineWidth=2.4;
    for (var ry=0.42; ry<=1.9; ry+=0.74){
      var a3=project([PORTAL.x-w+0.04, ry, z+0.01], cam, eye);
      var b3=project([PORTAL.x+w-0.04, ry, z+0.01], cam, eye);
      if (!a3||!b3) continue;
      ctx.beginPath(); ctx.moveTo(a3.x,a3.y); ctx.lineTo(b3.x,b3.y); ctx.stroke();
    }
    // 铜锁板 + 锁孔
    var lk=project([PORTAL.x, 1.0, z+0.015], cam, eye);
    if (lk){
      var lsc=FOCAL/lk.z;
      ctx.fillStyle='rgba(190,156,74,0.95)';
      ctx.fillRect(lk.x-lsc*0.07, lk.y-lsc*0.05, lsc*0.14, lsc*0.10);
      ctx.fillStyle='rgba(40,32,20,0.9)';
      ctx.beginPath(); ctx.arc(lk.x, lk.y+lsc*0.005, Math.max(1,lsc*0.014), 0, Math.PI*2); ctx.fill();
    }
    var pcm=project([PORTAL.x, h*0.5, z+0.02], cam, eye);
    if (pcm){
      var sc2=FOCAL/pcm.z, rr2=sc2*0.5;
      ctx.save();
      ctx.translate(pcm.x,pcm.y);
      ctx.strokeStyle='rgba(140,200,240,'+(0.18+0.10*pulse)+')'; ctx.lineWidth=Math.max(1,sc2*0.012);
      ctx.beginPath(); ctx.arc(0,0,rr2,0,Math.PI*2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,0,rr2*0.72,0,Math.PI*2); ctx.stroke();
      for (var ri=0;ri<8;ri++){
        var ra=ri/8*Math.PI*2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra)*rr2*0.74, Math.sin(ra)*rr2*0.74);
        ctx.lineTo(Math.cos(ra)*rr2*0.98, Math.sin(ra)*rr2*0.98); ctx.stroke();
      }
      ctx.restore();
    }
  }
  if (open){
    if (scr.length>=3){
      var ys=scr.map(function(s){return s[1];});
      var g=ctx.createLinearGradient(0,Math.min.apply(null,ys),0,Math.max.apply(null,ys));
      g.addColorStop(0,'rgba(255,255,255,'+(0.92*pulse+0.08)+')');
      g.addColorStop(0.7,'rgba(235,240,255,'+(0.6*pulse+0.2)+')');
      g.addColorStop(1,'rgba(255,224,160,'+(0.45*pulse+0.15)+')');
      ctx.beginPath(); ctx.moveTo(scr[0][0],scr[0][1]);
      for(var i=1;i<scr.length;i++) ctx.lineTo(scr[i][0],scr[i][1]);
      ctx.closePath(); ctx.fillStyle=g; ctx.fill();
    }
    var pc=project([PORTAL.x, h*0.55, z], cam, eye);
    if (pc){
      var r=(FOCAL/pc.z)*1.5;
      var gg=ctx.createRadialGradient(pc.x,pc.y,r*0.2,pc.x,pc.y,r*1.8);
      gg.addColorStop(0,'rgba(255,255,255,'+(0.30*pulse)+')');
      gg.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=gg; ctx.beginPath(); ctx.arc(pc.x,pc.y,r*1.8,0,Math.PI*2); ctx.fill();
    }
    // 地面光环：用屏幕空间椭圆（透视四边形在相机贴近时会因近平面裁剪炸开）
    var base=project([PORTAL.x, 0.02, z+1.6], cam, eye);
    if (base){
      var rx=(FOCAL/base.z)*1.1, ry=(FOCAL/base.z)*0.32;
      ctx.strokeStyle='rgba(255,255,255,'+(0.5+0.4*pulse)+')'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.ellipse(base.x, base.y, rx, ry, 0, 0, Math.PI*2); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,'+(0.06+0.06*pulse)+')';
      ctx.beginPath(); ctx.ellipse(base.x, base.y, rx, ry, 0, 0, Math.PI*2); ctx.fill();
      // 第二圈
      ctx.strokeStyle='rgba(255,255,255,'+(0.25+0.25*pulse)+')'; ctx.lineWidth=1.4;
      ctx.beginPath(); ctx.ellipse(base.x, base.y, rx*1.5, ry*1.5, 0, 0, Math.PI*2); ctx.stroke();
    }
    // 上升光点
    for (var k=0;k<6;k++){
      var fy=((T*0.5+k*0.17)%1)*h;
      var fp=project([PORTAL.x+(hash(k*7+Math.floor(T))*2-1)*w*0.7, fy, z+0.06], cam, eye);
      if (fp){ ctx.fillStyle='rgba(255,255,255,'+(0.5+0.4*pulse)+')';
        ctx.beginPath(); ctx.arc(fp.x,fp.y,Math.max(1.5,(FOCAL/fp.z)*0.02),0,Math.PI*2); ctx.fill(); }
    }
  } else {
    if (scr.length>=3){
      ctx.beginPath(); ctx.moveTo(scr[0][0],scr[0][1]);
      for(var i2=1;i2<scr.length;i2++) ctx.lineTo(scr[i2][0],scr[i2][1]);
      ctx.closePath();
      ctx.fillStyle='rgba(14,12,10,0.9)'; ctx.fill();
      ctx.strokeStyle='rgba(200,200,210,0.35)'; ctx.lineWidth=2; ctx.stroke();
    }
    var pc2=project([PORTAL.x, h+0.3, z], cam, eye);
    if (pc2){
      ctx.fillStyle='rgba(244,239,228,0.65)';
      ctx.font='700 '+Math.round(clamp((FOCAL/pc2.z)*0.14,10,20))+'px '+FONT;
      ctx.textAlign='center'; ctx.fillText('传送门 · 打开保险柜后开启', pc2.x, pc2.y);
      ctx.textAlign='left';
    }
  }
}

/* ---------------- 家具：多部件模型渲染 ----------------
 * 家具全部来自 t_models.js：桌有腿、椅有背、柜有门、床有垫——
 * 不再是灰方块。部件=世界盒体（支持局部/整体旋转、透明材质、
 * 自发光光晕），画布/牌匾等平面件再叠程序化图案（字画/海报/地图）。
 */
var MODELS = require('./t_models.js');

/* 材质键 → 颜色（theme 跟随房间配色；rgba=透明；EMIT 键发光） */
var MAT = {
  wood:'#7A5230', wdark:'#54341C', woodLight:'#9A6B3E',
  bamboo:'#C9A45C', bambooWeave:'#B8934E',
  paper:'#EFE6CE', paperCream:'#F4EBD3', red:'#C0392B', gold:'#D8A93C', brass:'#C8963E',
  porcelain:'#F2EDE2', tin:'#9FA6AD', marble:'#D8D2C4', straw:'#B9975B',
  lampGreen:'#3E7A4A', lampSoft:'#FFE9B8', screenFab:'#EAD9B0',
  bookRed:'#8A3B2E', bookBlue:'#33567E', bookGreen:'#4A7050', boxGreen:'#7A8A5A',
  boxKraft:'#A88C60', paperBag:'#C9B08A',
  quilt:'#E8E4DC', quiltOld:'#4A6E8A', pillow:'#F2F2EE', pillowOld:'#D8CFA8',
  mframe:'#3F4652', mwhite:'#D9DDE2', mdark:'#262A30', metal:'#8E969E',
  metalGrey:'#8C949C', metalLight:'#A8B0B8', safetyYellow:'#D8A020',
  consoleTop:'#2E343C', gaugeFace:'#E8E4D8', monitorOn:'#4A7E9A', monitor:'#24282E',
  indicator:'#5A2020', indicatorOn:'#FF6040', ledGreen:'#40C060', cable:'#5A5F66',
  dangerSign:'#D8A020', switchLever:'#E8E4D8',
  stone:'#8C8478', stoneGrey:'#767066', stoneMane:'#7E7668', wok:'#3A3A3A',
  oil:'rgba(214,180,96,0.8)', ember:'#FF8A40',
  clothOld:'#8A8474', clothBlue:'#5A708C', enamel:'#E8E8EC', thermos:'#C9B98A',
  ceramic:'#8A6A4A', ceramicLid:'#6E5238', dough:'#EADFC0', twist:'#C89858',
  flourBag:'#D8CBB0', flourBagTied:'#C4B69A', basket:'#B08C50',
  boardWood:'#8A6438', boardText:'#EFE6C8', coins:'#D8B040', panMetal:'#B8BEC4',
  toolRed:'#C05040', toolBlue:'#4060A0', bolt:'#9AA0A6',
  frameDark:'#2E2A26', canvasBlank:'#E8E0CC', canvasRoll:'#DCD4BC',
  sketchPaper:'#F0E8D0', paintBox:'#8A6A4A', palette:'#C8B090',
  sprayRed:'#D05040', sprayBlue:'#4070C0', sprayYellow:'#E0B840',
  paintBlue:'#3E6AA8', paintYellow:'#D8B030', paintRed:'#C04838',
  paintWhite:'#E8E4DC', paintGreen:'#4A8050', paintBlack:'#2A2A2A',
  paintMix:'#7A7060', bucket:'#9AA0A6', brush:'#B08C50',
  posterA:'#C05040', posterB:'#3E6AA8', aluminum:'#B8BEC4',
  deckWood:'#6E5A44', railWood:'#7E6648', scopeGreen:'#3E5A4A',
  mapPaper:'#E8E0C8', mapLine:'#9A8A60', signBoard:'#C8A870',
  plantPine:'#3E6A48', plant:'#4A8050', plantD:'#35603C', plantL:'#5E9660', log:'#6A5238', pot:'#8A5A3E', vaseBlue:'#4A6E9A',
  trainRed:'#C8402E', tvShell:'#4A4038', appliance:'#C8CDD2',
  kCabinet:'#5A6E62', kCounter:'#D8D2C4', sink:'#A8B0B8', stoveTop:'#3A3A3E', kDoor:'#6E8274',
  fridgeNote:'#E8D870', bookMix:'#8A6A5A', shoeA:'#6E5A4A', shoeB:'#9AA0A6',
  newspaper:'#E4DCC8', sepia:'#B09A78', goldFrame:'#B8963C', certPaper:'#F0E8CC',
  greenFelt:'#2E5A3E', blackBakelite:'#2A2622', clockFace:'#F0EAD8', ink:'#2A2A2A',
  inkRed:'#A8281E', redCal:'#C8452E', goldCup:'#E0B84A', goldPlaque:'#C8963E',
  safeBody:'#5A6068', safeDoor:'#6E747C', steel:'#B8BEC4', safeLabel:'#C8A840',
  beadWood:'#8A5A2E', slate:'#3A3E3A', artPic:'#A88A5A',
  throwPillow:'#C88A3E', cushionOld:'#8C7C68',
  sofaGray:'#7E828C', sofaCushion:'#969AA4', sofaOld:'#7A6A5A',
  /* 床品 / 收纳 / 文具（原来缺色会掉成灰块） */
  sheet:'#E4E7EA', mhead:'#3A414C', mwdoor:'#E2E5E9', bottle:'#C8B06A',
  redSilk:'#B8402E', candy:'#E8B85A', clayFig:'#C8794A', woodRoller:'#C9A46A',
  rug:'#7A4A38', rugInner:'#8E5A42',
  /* 宝藏：保险柜门框 / 门面纹样 / 宝箱纹样 */
  safeDoorFrame:'#3E444C', safeArt:'#C8A040', chestArt:'#D8B45A',
  scrollArt:'#EFE4C6', docArt:'#F2ECDC', bannerArt:'#F1E7CE', calGrid:'#F6F0E0',
  brick:'#8A4E3C', jarClay:'#9A6E50', jarLid:'#6E4E34',
  /* 概念图重做要用的陈设色：辣椒/玉米/茶叶 */
  chiliRed:'#B8321E', cornYellow:'#CF9E3E', cornHusk:'#C2B27A', teaLeaf:'#3E5A2E',
  woodDeep:'#3B2515',
  /* 概念图重做：观景厅（深皮沙发 / 黑大理石 / 黄铜） */
  leatherDark:'#2A201B', leatherMid:'#3C2E25', marbleDark:'#15171C', marbleLight:'#6E7684',
  marbleVein:'#101218',
  /* 概念图重做：老办公室（墨绿柜 / 账簿 / 肖像） */
  greenCab:'#2D4636', greenCabLight:'#3B5A46', greenCabDark:'#203124',
  ledgerCover:'#4B3524', ledgerPaper:'#D9CCA9', portraitArt:'#8C7C62',
  /* 概念图重做：索道机房（锈红飞轮 / 锈绿钢板 / 油桶） */
  rust:'#A2552F', rustDark:'#78381E', rustLight:'#BE6E40', steelGreen:'#45574A', steelGreenLight:'#526755',
  steelGreenDark:'#32453A', drumRust:'#7A4A2C', drumRustDark:'#5E3620',
  /* 概念图重做：lv7 穿楼客厅（碎花壁纸 / 拼花地板 / 鱼缸 / 蕾丝 / 波斯毯） */
  tvStatic:'#7E8C9A',
  laceCloth:'#EFE9DA', laceTrim:'#DCD2BE', lacePillow:'#E2DACB',
  tankWater:'#3FD2CC', tankGlass:'rgba(186,246,244,0.26)', tankLamp:'#BFF8F4',
  gravel:'#B8A882', fishRed:'#D8503C', fishGold:'#E0A83C', waterPlant:'#3E8060',
  thermosRed:'#B83028', cork:'#C8A870',
  persianNavy:'#232F4E', persianRed:'#8E2A28', persianRed2:'#A8402E', persianGold:'#C9A24A',
  /* 概念图重做：lv8 麻花铺（铜天平 / 算盘 / 麻花 / 纸幡） */
  mahua:'#D4A052', mahuaDark:'#AE7C34', beamWood:'#5A3A20',
  tinRed:'#B03A2E', tinGold:'#D0A040',
  flagPaper:'#C0392B', flagInk:'#2A1A14',
  /* 概念图重做：lv9 涂鸦工作室（颜料 / 油漆桶 / 滑板 / 天窗） */
  drumPaint:'#3E6AA8', drumPaint2:'#C04838', drumPaintLid:'#2A3038',
  deckBoard:'#4A4E58', deckGrip:'#2A2A30', wheel:'#E8D8B8',
  scopeGreen:'#2E4A44', scopeGlass:'#9CC6E0', scopeTube:'#C6D2D8',
  /* 主题跟随件（下面 resolveMat 特判） */
  lamp:'@light', sofaFabric:'@acc', cushion:'@accL', chairFabric:'@accL',
  wallGraf:'@graf', canvasArt:'@art', screen:'@screenP',
  glass:'rgba(190,220,245,0.30)', mglass:'rgba(200,225,250,0.35)',
  trainGlass:'rgba(200,225,250,0.45)', quiltBlue:'@qblue'
};
/* 自发光材质（画完盒体叠一团光） */
var EMIT = { lamp:1, lampSoft:1, ember:1, indicatorOn:1, monitorOn:1, tvStatic:1,
             ledGreen:1, oil:0, gold:0, coins:0, tankWater:1, tankLamp:1 };
var QBLUE = '#4A6E8A';
function resolveMat(lv, m){
  var v = MAT[m];
  if (v === undefined) return '#9A9088';
  if (v === '@light') return lv.room.light;
  if (v === '@acc')  return shade(lv.room.accent,-0.15);
  if (v === '@accL') return shade(lv.room.accent, 0.18);
  if (v === '@qblue') return QBLUE;
  if (v === '@screenP') return '#DFCFA8';
  if (v === '@graf') return shade(lv.room.accent, 0.25);
  if (v === '@art')  return shade(lv.room.accent, 0.3);
  return v;
}
function isTransparent(c){ return typeof c==='string' && c.indexOf('rgba')===0; }

/* 模型几何：全部委托给 t_models（渲染与逻辑碰撞共用同一份，绝不错位） */
function propYaw(p){ return MODELS.__yaw(p, ROOM); }
function propModel(p){ return MODELS.__model(p); }
/* 兼容传 prop 对象或 kind 字符串，返回 [w,h,d] */
function boxSize(p){
  if (p && p.kind) return MODELS.__boxSize(p, ROOM);
  var mo = MODELS.__get(p); return mo ? [mo.w,mo.h,mo.d] : [0.5,0.5,0.5];
}
function propCenter(p){ return MODELS.__center(p, ROOM); }
function propAABB(p){ return MODELS.__aabb(p, ROOM); }
function propColor(lv, kind){ return resolveMat(lv, 'wood'); }   // 兼容旧调用

/* 局部→世界：先部件绕自身 pivot 的 ry（度），再模型 yaw，再平移
 * yBase = 模型底面高度：部件 y 是「距底面」的局部值，必须加上底面高，
 * 否则挂墙件/放柜面的小件会被画到地面高度（挂历、灯笼贴地）。 */
function partToWorld(pt, m, c, yBase){
  var x=pt[0], z=pt[2];
  if (pt.ry){
    var a=(pt.ry[0])*Math.PI/180, px=pt.ry[1], pz=pt.ry[2];
    var dx=x-px, dz=z-pz, ca=Math.cos(a), sa=Math.sin(a);
    x = px + dx*ca - dz*sa;  z = pz + dx*sa + dz*ca;
  }
  var cm=Math.cos(m), sm=Math.sin(m);
  return [ c[0] + x*cm + z*sm, pt[1] + (yBase||0), c[2] - x*sm + z*cm ];
}
function baseY(center, mo){ return center[1] - mo.h/2; }
/* 部件尺寸也要随 ry/yaw 换轴（小件近似：直接旋转 AABB 外接） */
function partWorldBox(pt, sz, m, c){
  var hx=sz[0]/2, hz=sz[2]/2, cx0=0, cz0=0;
  var pts=[[cx0-hx,cz0-hz],[cx0+hx,cz0-hz],[cx0+hx,cz0+hz],[cx0-hx,cz0+hz]];
  var minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9;
  for (var i=0;i<4;i++){
    var q=partToWorld([pts[i][0],0,pts[i][1]], m, [0,0,0]);
    if(q[0]<minX)minX=q[0]; if(q[0]>maxX)maxX=q[0];
    if(q[2]<minZ)minZ=q[2]; if(q[2]>maxZ)maxZ=q[2];
  }
  var wc=partToWorld([cx0,pt[1],cz0], m, c);
  return [wc[0], pt[1], wc[2], (maxX-minX), sz[1], (maxZ-minZ)];
}

function isRug(p){ return p.kind==='rugRect' || p.kind==='rugRound' || p.kind==='rugPersian'; }

/* 接触阴影：两层叠——外层大而淡（环境遮蔽），内层贴底边更实；
 * 影子朝背光侧偏一点（窗光在 window 那面墙），家具才有"压在地上"的重量。 */
function drawContactShadow(p, cam, eye, lv){
  var bb=propAABB(p); if(!bb) return;
  var w=bb.mx[0]-bb.mn[0], d=bb.mx[2]-bb.mn[2];
  if (w<0.28 || d<0.28) return;
  var ox=0, oz=0;
  if (lv && lv.room.window){
    var wd=lv.room.window;
    if (wd==='e') ox=-0.15; else if (wd==='w') ox=0.15;
    else if (wd==='n') oz=0.15; else if (wd==='s') oz=-0.15;
  }
  var pts=[[bb.mn[0]+ox,0.008,bb.mn[2]+oz],[bb.mx[0]+ox,0.008,bb.mn[2]+oz],
           [bb.mx[0]+ox,0.008,bb.mx[2]+oz],[bb.mn[0]+ox,0.008,bb.mx[2]+oz]];
  var sx=[], sy=[];
  for (var i=0;i<4;i++){
    var pr=project(pts[i],cam,eye);
    if (!pr) return;
    sx.push(pr.x); sy.push(pr.y);
  }
  var x0=Math.min.apply(null,sx), x1=Math.max.apply(null,sx);
  var y0=Math.min.apply(null,sy), y1=Math.max.apply(null,sy);
  var cx=(x0+x1)/2, cy=(y0+y1)/2;
  var rx=Math.max(3,(x1-x0)/2), ry=Math.max(2,(y1-y0)/2);
  ctx.save();
  // 外层：大一圈的柔和暗部
  ctx.save();
  ctx.translate(cx,cy); ctx.scale(rx*1.22, ry*1.34);
  var g=ctx.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,'rgba(12,8,5,0.20)');
  g.addColorStop(0.62,'rgba(12,8,5,0.10)');
  g.addColorStop(1,'rgba(12,8,5,0)');
  ctx.fillStyle=g;
  ctx.beginPath(); ctx.arc(0,0,1,0,Math.PI*2); ctx.fill();
  ctx.restore();
  // 内层：紧贴底面，接触点更实
  ctx.save();
  ctx.translate(cx,cy+ry*0.06); ctx.scale(rx*0.80, ry*0.78);
  var g2=ctx.createRadialGradient(0,0,0,0,0,1);
  g2.addColorStop(0,'rgba(9,6,4,0.42)');
  g2.addColorStop(0.7,'rgba(9,6,4,0.18)');
  g2.addColorStop(1,'rgba(9,6,4,0)');
  ctx.fillStyle=g2;
  ctx.beginPath(); ctx.arc(0,0,1,0,Math.PI*2); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawProps(S, cam, eye, T){
  var items=[], rugs=[];
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    var mo=propModel(p); if(!mo) continue;
    var center=propCenter(p);
    var c=worldToCam(center,cam,eye);
    if (c.z<=NEAR) continue;
    // 挂墙件（y 高的）不投影，避免墙上凭空出现地面阴影
    if ((p.wall==='w'||p.wall==='e'||p.wall==='n'||p.wall==='s') && (p.pos[1]||0)>0.6) {
      items.push({ p:p, mo:mo, center:center, z:c.z, shadow:false });
    } else {
      items.push({ p:p, mo:mo, center:center, z:c.z, shadow:!isRug(p) });
    }
    if (isRug(p)) rugs.push(items[items.length-1]);
  }
  // 吊灯/灯笼也进同一份纵深队列：柱子、屏风挡在前面时才不会被灯压过去
  var lamps=roomLamps(S.lv);
  for (i=0;i<lamps.length;i++){
    var tp=project([lamps[i][0], ROOM.H-0.5, lamps[i][1]], cam, eye);
    if (tp) items.push({ lamp:lamps[i], z:tp.z, shadow:false });
  }
  // 地毯先铺，再摆家具，避免地毯压住家具腿
  rugs.sort(function(a,b){ return b.z-a.z; });
  for (i=0;i<rugs.length;i++) drawModel(rugs[i].p, rugs[i].mo, rugs[i].center, cam, eye, S, T);
  items = items.filter(function(it){ return it.lamp || !isRug(it.p); });
  items.sort(function(a,b){ return b.z-a.z; });
  for (i=0;i<items.length;i++){
    var it=items[i];
    if (it.lamp){ drawFixtureAt(it.lamp, cam, eye, S.lv); continue; }
    if (it.shadow) drawContactShadow(it.p, cam, eye, S.lv);
    drawModel(it.p, it.mo, it.center, cam, eye, S, T);
    if (it.p.kind==='safe' || it.p.kind==='chest') drawTreasureDecor(it.p, it.mo, it.center, cam, eye, S, T);
    drawMarker(it.p, it.mo, it.center, cam, eye, S, T);
    if (typeof window!=='undefined' && window.__TID){
      var dbg=project(it.center, cam, eye);
      if (dbg){ ctx.fillStyle='#00FF88'; ctx.font='10px monospace'; ctx.fillText(it.p.id+':'+it.p.kind, dbg.x, dbg.y); }
    }
  }
  // 桌面光池：灯笼/吊灯把桌面烤亮一块，茶具才不会"浮"在暗面上
  var tg = S.lv.room.tableGlow;
  if (tg){
    for (i=0;i<tg.length;i++){
      var tq=tg[i];
      var tpr=project([tq[0], tq[1], tq[2]], cam, eye);
      if (!tpr) continue;
      var trx=(FOCAL/tpr.z)*tq[3];
      if (trx<4) continue;
      var tgl=ctx.createRadialGradient(tpr.x,tpr.y,1,tpr.x,tpr.y,trx);
      tgl.addColorStop(0, hexA(S.lv.room.light,0.30));
      tgl.addColorStop(0.5, hexA(S.lv.room.light,0.13));
      tgl.addColorStop(1, hexA(S.lv.room.light,0));
      ctx.save(); ctx.translate(tpr.x,tpr.y); ctx.scale(1,0.40);
      ctx.fillStyle=tgl; ctx.beginPath(); ctx.arc(0,0,trx,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }
}

/* 宝藏演出：保险柜转盘刻度 + 开柜时的宝光；宝箱盖缝透金光 */
function drawTreasureDecor(p, mo, center, cam, eye, S, T){
  var m=propYaw(p);
  var front=partToWorld([0, mo.h*0.55, (mo.d/2)+0.02], m, center, baseY(center, mo));
  var pr=project(front,cam,eye); if(!pr) return;
  var sc=FOCAL/pr.z;
  var solved=!!S.solved;
  var pulse=0.5+0.5*Math.sin(T*2.2);
  var isSafe=p.kind==='safe';
  var glowR=sc*(solved?1.0:0.34);
  if (glowR>3){
    var g=ctx.createRadialGradient(pr.x,pr.y,1,pr.x,pr.y,glowR);
    var a0=solved?0.40:(0.08+0.07*pulse);
    g.addColorStop(0,'rgba(255,208,110,'+a0+')');
    g.addColorStop(1,'rgba(255,208,110,0)');
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(pr.x,pr.y,glowR,0,Math.PI*2); ctx.fill();
  }
  if (isSafe && !solved){
    var r=sc*0.115;
    ctx.save(); ctx.translate(pr.x,pr.y);
    ctx.strokeStyle='rgba(255,226,150,'+(0.28+0.20*pulse)+')';
    ctx.lineWidth=Math.max(1, sc*0.006);
    ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.stroke();
    for (var i=0;i<12;i++){
      var a=i/12*Math.PI*2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a)*r*1.15, Math.sin(a)*r*1.15);
      ctx.lineTo(Math.cos(a)*r*1.38, Math.sin(a)*r*1.38);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (solved) drawTreasureBurst(pr, sc, T);
}
function drawTreasureBurst(pr, sc, T){
  var R=Math.max(16, sc*0.62);
  ctx.save();
  ctx.translate(pr.x,pr.y);
  ctx.globalCompositeOperation='lighter';
  for (var i=0;i<10;i++){
    var a=i/10*Math.PI*2 + T*0.32;
    var len=R*(0.85+0.55*Math.abs(Math.sin(T*1.7+i)));
    var g=ctx.createLinearGradient(0,0,Math.cos(a)*len,Math.sin(a)*len);
    g.addColorStop(0,'rgba(255,214,120,0.55)');
    g.addColorStop(1,'rgba(255,214,120,0)');
    ctx.strokeStyle=g; ctx.lineWidth=Math.max(2, sc*0.02);
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*len, Math.sin(a)*len); ctx.stroke();
  }
  for (i=0;i<8;i++){
    var ph=(T*0.42+i/8)%1;
    var x=Math.sin(T*1.4+i*1.7)*R*0.55;
    var y=-ph*R*1.5;
    ctx.fillStyle='rgba(255,240,180,'+(0.8*(1-ph))+')';
    var rr=Math.max(1, sc*0.028*(1-ph*0.45));
    ctx.beginPath(); ctx.arc(x,y,rr,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

function drawModel(p, mo, center, cam, eye, S, T){
  var m = propYaw(p);
  var parts = mo.parts;
  var yb = baseY(center, mo);
  // 部件排序：按「离相机最近的那一面」排（远→近），而不是按部件中心。
  // 大件套小件、半透明门板叠在家具前时，按中心排会出现透穿 / 前后错位。
  var f0=cam.f[0], f1=cam.f[1], f2=cam.f[2];
  var arr=[];
  for (var i=0;i<parts.length;i++){
    var pt=parts[i];
    var wc=partToWorld([pt.p[0], pt.p[1], pt.p[2]], m, center, yb);
    var cz=worldToCam(wc,cam,eye).z;
    var hx = pt.t==='c' ? pt.r : pt.s[0]/2;
    var hy = pt.t==='c' ? pt.h/2 : pt.s[1]/2;
    var hz = pt.t==='c' ? pt.r : pt.s[2]/2;
    var rad = Math.hypot(hx*f0, hy*f1, hz*f2);
    arr.push({ pt:pt, wc:wc, z:cz, near:cz-rad });
  }
  arr.sort(function(a,b){ return b.near-a.near; });
  for (i=0;i<arr.length;i++){
    var q=arr[i], t=q.pt;
    var col=resolveMat(S.lv, t.m);
    if (t.t==='c'){
      var sz=[t.r*2, t.h, t.r*2];
      if (t.m==='lamp'||t.m==='lampSoft'){ drawLampGlowAt(q.wc, cam, eye); }
      drawPrism(q.wc, sz, col, cam, eye, t.seg||8, m, S.lv);
    } else {
      if (t.m==='lamp'||t.m==='ember'||t.m==='lampSoft') drawLampGlowAt(q.wc, cam, eye);
      drawBox(q.wc, [t.s[0],t.s[1],t.s[2]], col, cam, eye, m, isTransparent(col), S.lv);
      // 地毯：顶面叠织纹与包边，别只剩一块纯色板
      if (t.m==='rug'){
        var tq=topFaceQuad(t, [t.s[0],t.s[1],t.s[2]], m, center, cam, eye, yb);
        if (tq) drawRugTop(tq);
      } else if (WOODMAT[t.m] && !t.ry && t.s[0]*t.s[2]>=0.45){
        // 大面积木质台面：叠木纹走向，避免整块纯色"积木感"
        var gq=topFaceQuad(t, [t.s[0],t.s[1],t.s[2]], m, center, cam, eye, yb);
        if (gq) drawGrainTop(gq, i*1.7+center[0]);
      }
      // 平面艺术件：正面叠图案（牌匾/画布/海报/地图/照片）
      var artKind = ARTFACE[t.m];
      if (artKind){
        var fp=frontFaceQuad(t, [t.s[0],t.s[1],t.s[2]], m, center, cam, eye, yb);
        if (fp) drawArt(artKind, S.lv, fp, t.m);
      }
    }
  }
}

/* 木纹：沿台面横向画几条带轻微起伏的纹理（深淡各半），大面积木件不再是一块色板 */
var WOODMAT = { wood:1, wdark:1, woodLight:1, boardWood:1, deckWood:1, railWood:1,
                beadWood:1, log:1, bamboo:1, bambooWeave:1 };
function drawGrainTop(q, seed){
  ctx.save();
  ctx.beginPath(); ctx.moveTo(q[0][0],q[0][1]);
  for (var i=1;i<4;i++) ctx.lineTo(q[i][0],q[i][1]);
  ctx.closePath(); ctx.clip();
  ctx.lineWidth=1;
  for (var k=0;k<6;k++){
    var v=0.12+k*0.15;
    ctx.strokeStyle = (k%2) ? 'rgba(28,16,8,0.14)' : 'rgba(255,238,204,0.10)';
    ctx.beginPath();
    for (var s=0;s<=8;s++){
      var u=s/8;
      var p=quadPoint(q, u, v + (hash(seed+k*3.1+s*1.7)-0.5)*0.028);
      if (s===0) ctx.moveTo(p[0],p[1]); else ctx.lineTo(p[0],p[1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/* 部件顶面的屏幕四边形（地毯织纹用） */
function topFaceQuad(t, sz, m, center, cam, eye, yb){
  var hx=sz[0]/2, hy=sz[1]/2, hz=sz[2]/2;
  var lp=[[t.p[0]-hx,t.p[1]+hy,t.p[2]-hz],[t.p[0]+hx,t.p[1]+hy,t.p[2]-hz],
          [t.p[0]+hx,t.p[1]+hy,t.p[2]+hz],[t.p[0]-hx,t.p[1]+hy,t.p[2]+hz]];
  var scr=[];
  for (var i=0;i<4;i++){
    var w=partToWorld(lp[i], m, center, yb);
    var cc=worldToCam(w, cam, eye);
    if (cc.z<=NEAR) return null;
    scr.push([CX+(cc.x/cc.z)*FOCAL, CY-(cc.y/cc.z)*FOCAL]);
  }
  return scr;
}
/* 四角双线性插值：q=[左上,右上,右下,左下] 的屏幕坐标 */
function quadPoint(q,u,v){
  var ax=q[0][0]+(q[1][0]-q[0][0])*u, ay=q[0][1]+(q[1][1]-q[0][1])*u;
  var bx=q[3][0]+(q[2][0]-q[3][0])*u, by=q[3][1]+(q[2][1]-q[3][1])*u;
  return [ax+(bx-ax)*v, ay+(by-ay)*v];
}
/* 地毯织纹：经纬两组细线 + 双层包边 + 四角团花 */
function drawRugTop(q){
  ctx.save();
  ctx.beginPath(); ctx.moveTo(q[0][0],q[0][1]);
  for (var i=1;i<4;i++) ctx.lineTo(q[i][0],q[i][1]);
  ctx.closePath(); ctx.clip();
  var t;
  ctx.lineWidth=1;
  ctx.strokeStyle='rgba(255,240,214,0.045)';
  for (t=0.06; t<0.96; t+=0.07){
    var a=quadPoint(q,t,0.02), b=quadPoint(q,t,0.98);
    ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]); ctx.stroke();
  }
  ctx.strokeStyle='rgba(0,0,0,0.075)';
  for (t=0.06; t<0.96; t+=0.07){
    var c=quadPoint(q,0.02,t), d=quadPoint(q,0.98,t);
    ctx.beginPath(); ctx.moveTo(c[0],c[1]); ctx.lineTo(d[0],d[1]); ctx.stroke();
  }
  // 包边：外深内浅两道
  for (var k=0;k<2;k++){
    var u0=0.05+k*0.03;
    ctx.lineWidth=k?1:2;
    ctx.strokeStyle=k?'rgba(255,240,206,0.18)':'rgba(26,16,10,0.38)';
    var p1=quadPoint(q,u0,u0), p2=quadPoint(q,1-u0,u0), p3=quadPoint(q,1-u0,1-u0), p4=quadPoint(q,u0,1-u0);
    ctx.beginPath();
    ctx.moveTo(p1[0],p1[1]); ctx.lineTo(p2[0],p2[1]);
    ctx.lineTo(p3[0],p3[1]); ctx.lineTo(p4[0],p4[1]);
    ctx.closePath(); ctx.stroke();
  }
  ctx.fillStyle='rgba(226,196,140,0.26)';
  for (k=0;k<4;k++){
    var cu=(k%2)?0.80:0.20, cv=(k<2)?0.20:0.80;
    var cp=quadPoint(q,cu,cv);
    ctx.beginPath(); ctx.arc(cp[0],cp[1],2.4,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

/* 部件"朝房内"那一面的屏幕四边形（近似的正对面） */
function frontFaceQuad(t, sz, m, center, cam, eye, yb){
  var hx=sz[0]/2, hy=sz[1]/2, hz=sz[2]/2;
  var lp=[[t.p[0]-hx,t.p[1]+hy,t.p[2]+hz+0.006],[t.p[0]+hx,t.p[1]+hy,t.p[2]+hz+0.006],
          [t.p[0]+hx,t.p[1]-hy,t.p[2]+hz+0.006],[t.p[0]-hx,t.p[1]-hy,t.p[2]+hz+0.006]];
  var scr=[];
  for (var i=0;i<4;i++){
    var w=partToWorld(lp[i], m, center, yb);
    var cc=worldToCam(w, cam, eye);
    if (cc.z<=NEAR) return null;
    scr.push([CX+(cc.x/cc.z)*FOCAL, CY-(cc.y/cc.z)*FOCAL]);
  }
  return scr;
}
var CAMREF=null, EYEREF=ROOM.EYE;   // drawModel 调用前设置（简化传参）
var ARTFACE = {
  paper:null, boardText:'board', mapPaper:'map', mapLine:'map', sepia:'photo',
  certPaper:'cert', canvasArt:'canvas', wallGraf:'graffiti', posterA:'poster',
  posterB:'poster', sketchPaper:'sketch', newspaper:'news', screenFab:null,
  clockFace:'clock', fridgeNote:'note', safeLabel:'label', boardWood:null,
  safeArt:'safeArt', chestArt:'chestArt', screen:'inkPanel',
  scrollArt:'scrollArt', docArt:'doc', bannerArt:'bannerArt', calGrid:'calGrid',
  redCal:'calendar', inkRed:null, paperCream:'note', artPic:'photo',
  portraitArt:'portrait'
};

/* 暖光混色：把材质颜色按光照强度往房间灯光色拉一点，避免"塑料平涂" */
function tintToLight(col, lightHex, amt){
  var a=hex2rgb(col), b=hex2rgb(lightHex);
  return rgb2hex(a[0]+(b[0]-a[0])*amt, a[1]+(b[1]-a[1])*amt, a[2]+(b[2]-a[2])*amt);
}
/* 面亮度：主光 + 高度衰减（越贴地越暗，充当假 AO） */
function faceShade(d, y){
  var h=clamp(y/2.0, 0, 1);
  return -0.30 + d*0.64 - (1-h)*0.14;
}
function strokeEdges(scr, area){
  if (area<420) return;
  ctx.strokeStyle='rgba(14,10,8,0.22)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(scr[0][0],scr[0][1]);
  for (var i=1;i<scr.length;i++) ctx.lineTo(scr[i][0],scr[i][1]);
  ctx.closePath(); ctx.stroke();
}
/* 透明盒体（继承原 drawBox 结构 + 旋转 + alpha） */
function drawBox(center, sz, col, cam, eye, yaw, transp, lv){
  var c=Math.cos(yaw||0), s=Math.sin(yaw||0);
  var hx=sz[0]/2, hy=sz[1]/2, hz=sz[2]/2;
  var loc=[[ -hx,-hy,-hz],[hx,-hy,-hz],[hx,-hy,hz],[-hx,-hy,hz],
           [-hx,hy,-hz],[hx,hy,-hz],[hx,hy,hz],[-hx,hy,hz]];
  var v=[];
  for (var i=0;i<8;i++){
    var lx=loc[i][0],ly=loc[i][1],lz=loc[i][2];
    v.push([ center[0]+lx*c+lz*s, center[1]+ly, center[2]-lx*s+lz*c ]);
  }
  drawBoxWorld(v, col, cam, eye, transp, lv);
}
/* 八棱柱（圆桌/缸/灯笼身） */
function drawPrism(center, sz, col, cam, eye, seg, yaw, lv){
  var r=sz[0]/2, hh=sz[1]/2;
  var bot=[],top=[];
  for (var i=0;i<seg;i++){
    var a=(yaw||0)+i/seg*Math.PI*2;
    bot.push([center[0]+Math.cos(a)*r, center[1]-hh, center[2]+Math.sin(a)*r]);
    top.push([center[0]+Math.cos(a)*r, center[1]+hh, center[2]+Math.sin(a)*r]);
  }
  var faces=[];
  for (i=0;i<seg;i++){
    var j=(i+1)%seg;
    faces.push({idx:[top[i],top[j],bot[j],bot[i]], n:[Math.cos(i/seg*Math.PI*2+(yaw||0)+Math.PI/seg),0,Math.sin(i/seg*Math.PI*2+(yaw||0)+Math.PI/seg)]});
  }
  faces.push({idx:top.slice(), n:[0,1,0]});
  faces.sort(function(f1,f2){ return fdepth(f2,cam,eye)-fdepth(f1,cam,eye); });
  var light=[0.3,0.9,0.35], ll=Math.hypot(light[0],light[1],light[2]);
  light=[light[0]/ll,light[1]/ll,light[2]/ll];
  for (var k=0;k<faces.length;k++){
    var f=faces[k];
    var fc=[0,0,0]; for(var q2=0;q2<f.idx.length;q2++){ fc[0]+=f.idx[q2][0];fc[1]+=f.idx[q2][1];fc[2]+=f.idx[q2][2]; }
    fc=[fc[0]/f.idx.length, fc[1]/f.idx.length, fc[2]/f.idx.length];
    var to=[cam.x-fc[0], eye-fc[1], cam.z-fc[2]];
    if (f.n[0]*to[0]+f.n[1]*to[1]+f.n[2]*to[2] <= 0) continue;
    var cps=f.idx.map(function(pt){ return worldToCam(pt,cam,eye); });
    if (!cps.filter(function(cc){return cc.z>NEAR;}).length) continue;
    var d=clamp(f.n[0]*light[0]+f.n[1]*light[1]+f.n[2]*light[2],0,1);
    var scr=clipNearToScreen(cps); if (scr.length<3) continue;
    var c2 = lv ? tintToLight(col, lv.room.light, 0.05+0.10*d) : col;
    fillPoly(scr, shade(c2, faceShade(d, fc[1])));
    strokeEdges(scr, 0);
  }
}
function fdepth(f,cam,eye){
  var z=0; for(var i=0;i<f.idx.length;i++){ z+=worldToCam(f.idx[i],cam,eye).z; }
  return z/f.idx.length;
}
function drawBoxWorld(v, col, cam, eye, transp, lv){
  var faces=[
    { idx:[4,5,6,7], n:[0,1,0] }, { idx:[0,3,2,1], n:[0,-1,0] },
    { idx:[0,1,5,4], n:[0,0,-1] }, { idx:[2,3,7,6], n:[0,0,1] },
    { idx:[1,2,6,5], n:[1,0,0] }, { idx:[3,0,4,7], n:[-1,0,0] }
  ];
  var order=faces.map(function(f){
    var fc=[0,0,0]; for(var k=0;k<4;k++){ fc[0]+=v[f.idx[k]][0];fc[1]+=v[f.idx[k]][1];fc[2]+=v[f.idx[k]][2]; }
    fc=[fc[0]/4,fc[1]/4,fc[2]/4];
    var a=v[f.idx[0]],b=v[f.idx[1]],c3=v[f.idx[2]];
    var n=[ (b[1]-a[1])*(c3[2]-b[2])-(b[2]-a[2])*(c3[1]-b[1]),
            (b[2]-a[2])*(c3[0]-b[0])-(b[0]-a[0])*(c3[2]-b[2]),
            (b[0]-a[0])*(c3[1]-b[1])-(b[1]-a[1])*(c3[0]-b[0]) ];
    return { f:f, fc:fc, n:n, z:worldToCam(fc,cam,eye).z };
  }).sort(function(A,B){ return B.z-A.z; });
  var light=[0.3,0.9,0.35]; var ll=Math.hypot(light[0],light[1],light[2]);
  light=[light[0]/ll,light[1]/ll,light[2]/ll];
  for (var oi=0;oi<order.length;oi++){
    var e=order[oi], f=e.f, n=e.n;
    var nl=Math.hypot(n[0],n[1],n[2]); if (nl<1e-6) continue;
    n=[n[0]/nl,n[1]/nl,n[2]/nl];
    var center0=e.fc;
    var toCam=[cam.x-center0[0], eye-center0[1], cam.z-center0[2]];
    if (n[0]*toCam[0]+n[1]*toCam[1]+n[2]*toCam[2] <= 0) continue;
    var cps=f.idx.map(function(vi){ return worldToCam(v[vi],cam,eye); });
    if (!cps.filter(function(cc){return cc.z>NEAR;}).length) continue;
    var scr=clipNearToScreen(cps); if (scr.length<3) continue;
    var d=clamp(n[0]*light[0]+n[1]*light[1]+n[2]*light[2],0,1);
    if (transp){
      var aa = alphaOf(col);
      ctx.globalAlpha=aa; fillPoly(scr, col); ctx.globalAlpha=1;
    } else {
      var c2 = lv ? tintToLight(col, lv.room.light, 0.04+0.08*d) : col;
      var area=Math.abs((scr[1][0]-scr[0][0])*(scr[2][1]-scr[0][1])-(scr[2][0]-scr[0][0])*(scr[1][1]-scr[0][1]));
      // 顶面吃顶光，贴地部分再压一层（假 AO），纯色块才有体积
      fillPoly(scr, shade(c2, faceShade(d, center0[1]) + (n[1]>0.5 ? 0.08 : 0)));
      if (area>700){
        // 倒角高光：大面沿轮廓描一道浅色，像磨过的棱
        ctx.strokeStyle='rgba(255,246,220,'+(0.07+0.13*Math.max(0,n[1])).toFixed(3)+')';
        ctx.lineWidth=1;
        ctx.beginPath(); ctx.moveTo(scr[0][0],scr[0][1]);
        for (var si=1;si<scr.length;si++) ctx.lineTo(scr[si][0],scr[si][1]);
        ctx.closePath(); ctx.stroke();
      }
      strokeEdges(scr, area);
    }
  }
}
function alphaOf(col){
  var ci=col.lastIndexOf(','); var cp=col.indexOf(')');
  var a=parseFloat(col.slice(ci+1,cp)); return isNaN(a)?0.35:a;
}

/* 平铺件兼容：rug 用模型自带扁盒即可，无需特判 */

function drawLampGlowAt(center, cam, eye){
  var p=project([center[0], center[1], center[2]], cam, eye);
  if(!p) return;
  var r=(FOCAL/p.z)*0.6;
  var g=ctx.createRadialGradient(p.x,p.y,2,p.x,p.y,r);
  g.addColorStop(0,'rgba(255,214,140,0.32)');
  g.addColorStop(1,'rgba(255,214,140,0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,r,0,Math.PI*2); ctx.fill();
}

/* ---------------- 平面艺术图案 ----------------
 * fp=屏幕四边形；用外接矩形近似绘制内容（墙面件基本正对，够用） */
function drawArt(kind, lv, fp, m){
  var xs=fp.map(function(q){return q[0];}), ys=fp.map(function(q){return q[1];});
  var x=Math.min.apply(null,xs), y=Math.min.apply(null,ys);
  var w=Math.max.apply(null,xs)-x, h=Math.max.apply(null,ys)-y;
  if (w<8||h<8) return;
  var sd=hash(kind.length*7+Math.round(x)*13);
  ctx.save();
  ctx.beginPath(); ctx.rect(x,y,w,h); ctx.clip();
  if (kind==='canvas'){        // 油画：山城剪影+色块
    ctx.fillStyle='#E8E0C8'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle=shade(lv.room.accent,-0.1);
    for (var i=0;i<4;i++){ var bh=h*(0.25+hash(sd+i)*0.4);
      ctx.fillRect(x+w*i/4, y+h-bh, w/4+1, bh); }
    ctx.fillStyle='#4A6E8A'; ctx.fillRect(x,y+h*0.62,w,h*0.38);
    ctx.fillStyle='#F0E0A0'; ctx.globalAlpha=0.7;
    for (i=0;i<8;i++) ctx.fillRect(x+w*hash(sd+i*3), y+h*0.68+h*hash(sd+i*5)*0.25, 2, 2);
  } else if (kind==='graffiti'){ // 涂鸦：喷漆色块+弧线
    ctx.fillStyle='#B8BEC4'; ctx.fillRect(x,y,w,h);
    var cols=['#D05040','#4070C0','#E0B840','#4A8050','#C05040'];
    for (i=0;i<7;i++){ ctx.fillStyle=cols[i%cols.length]; ctx.globalAlpha=0.85;
      ctx.beginPath();
      ctx.ellipse(x+w*hash(sd+i*2), y+h*hash(sd+i*3), w*(0.08+hash(sd+i)*0.16), h*(0.06+hash(sd+i*7)*0.14), hash(sd+i*11)*3, 0, Math.PI*2);
      ctx.fill(); }
    ctx.globalAlpha=1; ctx.strokeStyle='#2A2A2A'; ctx.lineWidth=Math.max(1.5,w*0.02);
    ctx.beginPath(); ctx.moveTo(x+w*0.1,y+h*0.7);
    ctx.bezierCurveTo(x+w*0.35,y+h*0.2,x+w*0.6,y+h*0.9,x+w*0.9,y+h*0.4); ctx.stroke();
  } else if (kind==='photo'){    // 老照片：棕灰天际线
    ctx.fillStyle='#C4B090'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#8A7A60';
    for (i=0;i<6;i++){ var bh2=h*(0.2+hash(sd+i)*0.5);
      ctx.fillRect(x+w*i/6, y+h-bh2, w/6+1, bh2); }
    ctx.fillStyle='rgba(60,50,36,0.5)'; ctx.fillRect(x,y+h*0.75,w,h*0.06);
    ctx.fillStyle='#6E5A40';   // 解放碑塔形
    ctx.fillRect(x+w*0.5-2, y+h*0.28, 4, h*0.5);
  } else if (kind==='map'){      // 地图：路网+江线
    ctx.fillStyle='#E8E0C8'; ctx.fillRect(x,y,w,h);
    ctx.strokeStyle='rgba(120,100,60,0.7)'; ctx.lineWidth=1;
    for (i=0;i<5;i++){ ctx.beginPath(); ctx.moveTo(x, y+h*hash(sd+i));
      ctx.lineTo(x+w, y+h*hash(sd+i+9)); ctx.stroke(); }
    ctx.strokeStyle='#5A8AB0'; ctx.lineWidth=Math.max(2,w*0.03);
    ctx.beginPath(); ctx.moveTo(x, y+h*0.68);
    ctx.bezierCurveTo(x+w*0.3,y+h*0.5,x+w*0.55,y+h*0.8,x+w,y+h*0.62); ctx.stroke();
  } else if (kind==='board'){    // 木牌字行
    ctx.fillStyle='#8A6438'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#3A2E20';
    for (i=0;i<5;i++) ctx.fillRect(x+w*0.12, y+h*(0.12+i*0.16), w*(0.6+hash(sd+i)*0.26), Math.max(1.5,h*0.045));
  } else if (kind==='calendar'){
    ctx.fillStyle='#C8452E'; ctx.fillRect(x,y,w,h*0.3);
    ctx.fillStyle='#F4EBD3'; ctx.fillRect(x,y+h*0.34,w,h*0.64);
    ctx.fillStyle='#3A2A20';
    for (var r2=0;r2<4;r2++) for (var c2=0;c2<7;c2++)
      ctx.fillRect(x+w*(0.06+c2*0.135), y+h*(0.4+r2*0.15), w*0.06, h*0.05);
  } else if (kind==='cert'){
    ctx.fillStyle='#F0E8CC'; ctx.fillRect(x,y,w,h);
    ctx.strokeStyle='#B8963C'; ctx.lineWidth=2; ctx.strokeRect(x+w*0.06,y+h*0.06,w*0.88,h*0.88);
    ctx.fillStyle='#A8281E'; ctx.font='700 '+Math.max(8,h*0.16)+'px '+FONT; ctx.textAlign='center';
    ctx.fillText('奖状', x+w/2, y+h*0.3);
    ctx.fillStyle='#6A6258';
    for (i=0;i<3;i++) ctx.fillRect(x+w*0.18, y+h*(0.42+i*0.14), w*0.64, Math.max(1,h*0.03));
    ctx.textAlign='left';
  } else if (kind==='clock'){
    ctx.fillStyle='#F0EAD8'; ctx.beginPath();
    ctx.arc(x+w/2,y+h/2,Math.min(w,h)*0.42,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='#3A3228'; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(x+w/2,y+h/2); ctx.lineTo(x+w/2,y+h*0.28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x+w/2,y+h/2); ctx.lineTo(x+w*0.66,y+h*0.52); ctx.stroke();
  } else if (kind==='poster'){
    ctx.fillStyle = m==='posterA' ? '#C05040' : '#3E6AA8'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#F0E8D0'; ctx.font='700 '+Math.max(7,h*0.12)+'px '+FONT;
    ctx.fillText('ART', x+w*0.1, y+h*0.22);
    ctx.fillStyle='rgba(255,235,160,0.8)';
    ctx.beginPath(); ctx.arc(x+w*0.5,y+h*0.6,w*0.18,0,Math.PI*2); ctx.fill();
  } else if (kind==='sketch'){
    ctx.fillStyle='#F0E8D0'; ctx.fillRect(x,y,w,h);
    ctx.strokeStyle='#7A6A50'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(x+w*0.1,y+h*0.8);
    for (i=1;i<8;i++) ctx.lineTo(x+w*i/8, y+h*(0.8-hash(sd+i)*0.5));
    ctx.stroke();
  } else if (kind==='news'){
    ctx.fillStyle='#E4DCC8'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#5A5248';
    ctx.fillRect(x+w*0.08,y+h*0.08,w*0.84,Math.max(2,h*0.1));
    for (i=0;i<4;i++) ctx.fillRect(x+w*0.08, y+h*(0.28+i*0.16), w*(0.75+hash(sd+i)*0.17), Math.max(1,h*0.05));
  } else if (kind==='doc'){
    // 手写单据 / 排班表 / 门牌：抬头红条 + 墨线 + 红章
    ctx.fillStyle='#F2ECDC'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='rgba(180,60,40,0.85)';
    ctx.fillRect(x+w*0.12,y+h*0.10,w*0.76,Math.max(1.5,h*0.07));
    ctx.fillStyle='rgba(60,52,44,0.55)';
    for (var di=0;di<5;di++){
      var lw=w*(0.5+hash(sd+di)*0.34);
      ctx.fillRect(x+w*0.12, y+h*(0.26+di*0.13), lw, Math.max(1,h*0.035));
    }
    ctx.strokeStyle='rgba(190,70,50,0.8)'; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.02);
    var sxr=x+w*0.62, syr=y+h*0.60, srr=Math.min(w,h)*0.14;
    ctx.beginPath(); ctx.arc(sxr,syr,srr,0,Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.arc(sxr,syr,srr*0.62,0,Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sxr-srr*0.6,syr); ctx.lineTo(sxr+srr*0.6,syr); ctx.stroke();
  } else if (kind==='scrollArt'){
    // 水墨挂轴：竖向墨痕 + 朱印
    ctx.fillStyle='#EFE4C6'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='rgba(30,26,22,0.10)'; ctx.fillRect(x,y,w,h*0.06);
    ctx.strokeStyle='rgba(38,34,30,0.72)'; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.05);
    var cols2=3, per=2;
    for (var ci2=0;ci2<cols2;ci2++){
      var cxp2=x+w*(0.26+ci2*0.24);
      for (var gi=0;gi<per;gi++){
        var gy2=y+h*(0.18+gi*0.32);
        ctx.beginPath();
        ctx.moveTo(cxp2-w*0.045, gy2);
        ctx.bezierCurveTo(cxp2+w*0.05, gy2+h*0.03, cxp2-w*0.05, gy2+h*0.09, cxp2+w*0.03, gy2+h*0.14);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cxp2-w*0.04, gy2+h*0.07);
        ctx.lineTo(cxp2+w*0.04, gy2+h*0.07);
        ctx.stroke();
      }
    }
    ctx.fillStyle='rgba(180,60,40,0.85)';
    ctx.fillRect(x+w*0.72, y+h*0.74, w*0.09, h*0.09);
  } else if (kind==='bannerArt'){
    // 朱笔条幅：浅纸 + 竖排大字块 + 印章
    ctx.fillStyle='#F1E7CE'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='rgba(40,34,28,0.82)';
    for (var bi2=0;bi2<3;bi2++){
      var by2=y+h*(0.10+bi2*0.27);
      ctx.fillRect(x+w*0.30, by2, w*0.4, Math.max(2,h*0.16));
      ctx.fillRect(x+w*0.24, by2+Math.max(2,h*0.05), w*0.52, Math.max(1,h*0.04));
      ctx.fillRect(x+w*0.24, by2+Math.max(2,h*0.11), w*0.52, Math.max(1,h*0.04));
    }
    ctx.fillStyle='rgba(180,58,40,0.9)';
    ctx.fillRect(x+w*0.36, y+h*0.90, w*0.28, Math.max(2,h*0.05));
  } else if (kind==='calGrid'){
    // 挂历下半月历格
    ctx.fillStyle='#F6F0E0'; ctx.fillRect(x,y,w,h);
    ctx.strokeStyle='rgba(90,80,66,0.45)'; ctx.lineWidth=1;
    var gr=4, gc=6;
    for (var ri=0;ri<gr;ri++){
      for (var cj=0;cj<gc;cj++){
        var gx3=x+w*(cj+0.12)/gc, gy3=y+h*(ri+0.12)/gr;
        var gw3=w/gc*0.76, gh3=h/gr*0.72;
        ctx.strokeRect(gx3,gy3,gw3,gh3);
        if (hash(sd+ri*9+cj)>0.78){ ctx.fillStyle='rgba(190,60,44,0.8)'; ctx.fillRect(gx3+gw3*0.6,gy3+gh3*0.15,Math.max(1,gw3*0.22),Math.max(1,gh3*0.2)); }
      }
    }
  } else if (kind==='portrait'){
    // 老经理的油画像：深棕底 + 半身剪影 + 白衬衫硬领 + 领带
    var pg7=ctx.createLinearGradient(0,y,0,y+h);
    pg7.addColorStop(0,'#5C4A34'); pg7.addColorStop(0.55,'#3E3122'); pg7.addColorStop(1,'#2A2116');
    ctx.fillStyle=pg7; ctx.fillRect(x,y,w,h);
    // 肩背
    ctx.fillStyle='rgba(26,22,18,0.92)';
    ctx.beginPath();
    ctx.moveTo(x+w*0.18, y+h);
    ctx.quadraticCurveTo(x+w*0.20, y+h*0.62, x+w*0.5, y+h*0.60);
    ctx.quadraticCurveTo(x+w*0.80, y+h*0.62, x+w*0.82, y+h);
    ctx.closePath(); ctx.fill();
    // 头 + 脸的光
    var hx7=x+w*0.5, hy7=y+h*0.38, hr7=Math.min(w,h)*0.16;
    ctx.fillStyle='#7A5A40';
    ctx.beginPath(); ctx.ellipse(hx7,hy7,hr7*0.82,hr7,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='rgba(196,158,116,0.55)';
    ctx.beginPath(); ctx.ellipse(hx7-hr7*0.22,hy7-hr7*0.10,hr7*0.44,hr7*0.62,0,0,Math.PI*2); ctx.fill();
    // 头发
    ctx.fillStyle='rgba(28,24,20,0.85)';
    ctx.beginPath(); ctx.ellipse(hx7,hy7-hr7*0.72,hr7*0.84,hr7*0.44,0,0,Math.PI*2); ctx.fill();
    // 白衬衫硬领 + 领带
    ctx.fillStyle='#E8E2D0';
    ctx.beginPath();
    ctx.moveTo(x+w*0.40, y+h*0.80); ctx.lineTo(x+w*0.50, y+h*0.72);
    ctx.lineTo(x+w*0.60, y+h*0.80); ctx.lineTo(x+w*0.56, y+h*0.94);
    ctx.lineTo(x+w*0.44, y+h*0.94); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#5A2020';
    ctx.fillRect(x+w*0.485, y+h*0.80, w*0.030, h*0.18);
  } else if (kind==='label' || kind==='note'){
    ctx.fillStyle= kind==='note'? '#E8D870' : '#C8A840';
    ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#4A3E28';
    ctx.fillRect(x+w*0.15,y+h*0.3,w*0.7,Math.max(1,h*0.14));
    ctx.fillRect(x+w*0.15,y+h*0.6,w*0.45,Math.max(1,h*0.12));
  } else if (kind==='safeArt'){
    // 保险柜门面：烤漆底 + 金色回纹边框 + 山城刻花 + 铜铭牌
    ctx.fillStyle='#454B54'; ctx.fillRect(x,y,w,h);
    var pad=Math.max(1,Math.min(w,h)*0.085);
    var gold='rgba(216,178,86,0.92)';
    ctx.strokeStyle=gold; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.028);
    ctx.strokeRect(x+pad, y+pad, w-pad*2, h-pad*2);
    ctx.lineWidth=Math.max(1,Math.min(w,h)*0.018);
    // 回纹：内外双框 + 沿边小回字
    var step=Math.max(6, w/7);
    for (var gx2=x+pad+step*0.6; gx2<x+w-pad-step*0.4; gx2+=step){
      var s2=Math.min(step*0.34, h*0.09);
      ctx.strokeRect(gx2, y+pad+pad*0.5, s2, s2);
      ctx.strokeRect(gx2, y+h-pad-pad*0.5-s2, s2, s2);
    }
    // 山城剪影刻花
    ctx.fillStyle='rgba(214,180,96,0.55)';
    var wy=y+h*0.52;
    ctx.beginPath(); ctx.moveTo(x+w*0.18, wy+h*0.16);
    for (var bi=0;bi<7;bi++){
      ctx.lineTo(x+w*(0.18+bi*0.10), wy+h*(0.16-(bi%2?0.10:0.03)-hash(sd+bi)*0.05));
    }
    ctx.lineTo(x+w*0.88, wy+h*0.18); ctx.closePath(); ctx.fill();
    // 铭牌
    ctx.fillStyle='rgba(196,160,66,0.95)';
    ctx.fillRect(x+w*0.32, y+h*0.16, w*0.36, Math.max(2,h*0.07));
    ctx.fillStyle='rgba(60,48,28,0.8)';
    ctx.fillRect(x+w*0.35, y+h*0.175, w*0.30, Math.max(1,h*0.035));
  } else if (kind==='chestArt'){
    // 宝箱正面：木底 + 铜箍 + 回纹 + 锁面宝相花纹
    ctx.fillStyle='#6A4A2E'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='rgba(226,190,104,0.95)';
    ctx.fillRect(x+w*0.06,y,w*0.075,h);
    ctx.fillRect(x+w*0.865,y,w*0.075,h);
    ctx.strokeStyle='rgba(226,190,104,0.9)'; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.03);
    ctx.strokeRect(x+w*0.18,y+h*0.12,w*0.64,h*0.76);
    // 回纹角饰
    var cw=Math.min(w*0.12,h*0.2);
    var corners=[[x+w*0.18,y+h*0.12,1,1],[x+w*0.82-cw,y+h*0.12,-1,1],
                 [x+w*0.18,y+h*0.88-cw,1,-1],[x+w*0.82-cw,y+h*0.88-cw,-1,-1]];
    for (var ci=0;ci<4;ci++){
      var cc=corners[ci];
      ctx.strokeRect(cc[0],cc[1],cw,Math.min(cw,h*0.18));
      ctx.strokeRect(cc[0]+cc[2]*Math.min(cw,h*0.18)*0.35, cc[1]+cc[3]*Math.min(cw,h*0.18)*0.35,
                     Math.min(cw,h*0.18)*0.65, Math.min(cw,h*0.18)*0.65);
    }
    // 锁扣宝相花
    ctx.fillStyle='rgba(240,206,110,0.95)';
    var lx=x+w*0.5, ly=y+h*0.5, lr=Math.min(w,h)*0.16;
    ctx.beginPath();
    for (var pi=0; pi<8; pi++){
      var a2=pi/8*Math.PI*2;
      ctx.moveTo(lx,ly);
      ctx.arc(lx+Math.cos(a2)*lr*0.55, ly+Math.sin(a2)*lr*0.55, lr*0.42, 0, Math.PI*2);
    }
    ctx.fill();
    ctx.fillStyle='rgba(90,60,26,0.9)';
    ctx.beginPath(); ctx.arc(lx,ly,lr*0.2,0,Math.PI*2); ctx.fill();
  } else if (kind==='inkPanel'){
    // 纱面水墨：淡底 + 远处山影 + 竹枝 + 朱印
    ctx.fillStyle='#DFCFA8'; ctx.fillRect(x,y,w,h);
    var sigma=ctx.createLinearGradient(0,y+h*0.35,0,y+h);
    sigma.addColorStop(0,'rgba(52,48,42,0)');
    sigma.addColorStop(1,'rgba(52,48,42,0.20)');
    ctx.fillStyle=sigma; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='rgba(48,44,40,0.16)';
    ctx.beginPath(); ctx.moveTo(x, y+h*0.64);
    for (var mi=1;mi<=5;mi++)
      ctx.lineTo(x+w*mi/5, y+h*(0.64-(mi%2?0.09:0.03)-hash(sd+mi)*0.05));
    ctx.lineTo(x+w, y+h*0.74); ctx.lineTo(x, y+h*0.74); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='rgba(36,32,28,0.52)'; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.02);
    for (var bi3=0;bi3<2;bi3++){
      var bx2=x+w*(0.30+bi3*0.30);
      ctx.beginPath(); ctx.moveTo(bx2, y+h*0.96); ctx.lineTo(bx2+w*0.03, y+h*0.28); ctx.stroke();
      for (var li=0;li<4;li++){
        var ly2=y+h*(0.36+li*0.15);
        ctx.beginPath(); ctx.moveTo(bx2+w*0.015, ly2);
        ctx.quadraticCurveTo(bx2+w*0.10, ly2-h*0.045, bx2+w*0.16, ly2-h*0.065); ctx.stroke();
      }
    }
    ctx.fillStyle='rgba(170,52,36,0.85)';
    ctx.fillRect(x+w*0.74, y+h*0.86, w*0.07, h*0.07);
  }
  ctx.restore();
}

/* 保险柜在模型库里已是多部件，这里只补：转盘指针 + 通关变绿状态 */
function drawSafeFace(p, center, sz, cam, eye, S, T){
  var mo=propModel(p); if(!mo) return;
  var m=propYaw(p), c=center;
  var front=partToWorld([0, 0.06, (mo.d/2)+0.02], m, c, baseY(c, mo));
  var pr=project(front,cam,eye);
  if(!pr) return;
  var r=clamp((FOCAL/pr.z)*0.10, 5, 46);
  ctx.fillStyle= S.solved? 'rgba(127,208,138,0.9)' : 'rgba(20,22,26,0.85)';
  ctx.beginPath(); ctx.arc(pr.x,pr.y,r,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#E8C060'; ctx.lineWidth=Math.max(1,r*0.16);
  ctx.beginPath(); ctx.arc(pr.x,pr.y,r*0.66,0,Math.PI*2); ctx.stroke();
  var a=T*1.6;
  ctx.strokeStyle='#F0D98A'; ctx.lineWidth=Math.max(1.4,r*0.13);
  ctx.beginPath(); ctx.moveTo(pr.x,pr.y);
  ctx.lineTo(pr.x+Math.cos(a)*r*0.6, pr.y+Math.sin(a)*r*0.6); ctx.stroke();
}
function safeFrontPoint(center, sz){ return center; }

/* 发光标记 */
function drawMarker(p, mo, center, cam, eye, S, T){
  var st=clueState(p, S);
  if (st==='done' || st==='deco') return;
  var top=[center[0], center[1]+mo.h/2+0.16, center[2]];
  var pr=project(top,cam,eye);
  if(!pr) return;
  var pulse=0.6+0.4*Math.sin(T*3+pr.x*0.05);
  var r=clamp((FOCAL/pr.z)*0.05*pulse, 2.5, 20);
  var colA = st==='key' ? 'rgba(140,220,255,' : (st==='todo' ? 'rgba(255,225,130,' : 'rgba(255,210,110,');
  var g=ctx.createRadialGradient(pr.x,pr.y,1,pr.x,pr.y,r*2.4);
  g.addColorStop(0,colA+(0.7*pulse)+')');
  g.addColorStop(1,colA+'0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(pr.x,pr.y,r*2.4,0,Math.PI*2); ctx.fill();
  ctx.fillStyle= st==='key' ? '#BFE8FF' : '#FFE08A';
  ctx.beginPath(); ctx.arc(pr.x,pr.y,r,0,Math.PI*2); ctx.fill();
  if (S.hint===p.id){
    ctx.strokeStyle='#7FD08A'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(pr.x,pr.y,r*2.6,0,Math.PI*2); ctx.stroke();
  }
}

function clueState(p, S){
  if (p.key) return 'key';
  var has=false, allDone=true;
  if (p.clue){ has=true; if(!clueGot(S,p.clue)) allDone=false; }
  if (p.clue2){ has=true; if(!clueGot(S,p.clue2)) allDone=false; }
  if (has) return allDone?'done':'todo';
  if (p.kind==='safe') return 'safe';
  return 'deco';
}
function clueGot(S,id){ for(var i=0;i<S.clues.length;i++) if(S.clues[i].id===id) return S.clues[i].got; return true; }

/* ---------------- 射线拾取（模型 AABB + 重要件优先） ---------------- */
function pickable(p){
  return p.kind!=='rug' && p.kind!=='rugRound' && p.kind!=='rugRect' &&
         (p.clue || p.clue2 || p.key || p.locked || p.kind==='safe' || p.deco);
}
function pickProp(S, sx, sy){
  // 相机必须和 renderRoom 完全一致（含默认俯角 PITCH0），否则点选和画面错位
  var eye=ROOM.EYE, cam=camBasis(S.yaw, (S.pitch||0)+PITCH0);
  cam.x=S.px||0; cam.z=S.pz||0;
  var cx=(sx-CX)/FOCAL, cy=(CY-sy)/FOCAL;
  var dir=[
    cam.f[0]+cam.r[0]*cx+cam.u[0]*cy,
    cam.f[1]+cam.r[1]*cx+cam.u[1]*cy,
    cam.f[2]+cam.r[2]*cx+cam.u[2]*cy
  ];
  var best=null, bt=1e9, bestImp=null, bi=1e9;
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i];
    if (!pickable(p)) continue;
    var bb=propAABB(p); if(!bb) continue;
    var t=rayAABB([cam.x,eye,cam.z], dir, bb.mn, bb.mx);
    if (t===null || t<=NEAR) continue;
    if (t<bt){ bt=t; best=p.id; }
    var important = !!(p.clue||p.clue2||p.key||p.locked||p.kind==='safe');
    if (important && t<bi){ bi=t; bestImp=p.id; }
  }
  return bestImp || best;
}
function rayAABB(o, d, mn, mx){
  var tmin=-1e9, tmax=1e9;
  for (var a=0;a<3;a++){
    if (Math.abs(d[a])<1e-9){
      if (o[a]<mn[a] || o[a]>mx[a]) return null;
    } else {
      var t1=(mn[a]-o[a])/d[a], t2=(mx[a]-o[a])/d[a];
      if (t1>t2){ var tt=t1; t1=t2; t2=tt; }
      if (t1>tmin) tmin=t1;
      if (t2<tmax) tmax=t2;
      if (tmin>tmax) return null;
    }
  }
  return tmin>0 ? tmin : (tmax>0 ? tmax : null);
}

/* 碰撞盒（逻辑层用） */
function getColliders(S){
  if (S && S.colliders) return S.colliders;   // t_world.enter 已按同一份几何算好
  var out=[];
  for (var i=0;i<S.props.length;i++){
    var p=S.props[i]; var mo=propModel(p);
    if (!mo || !mo.solid) continue;
    var bb=propAABB(p); if(bb && bb.bottom<0.45) out.push(bb);
  }
  return out;
}
function hitsBox(bb, x, z, pad){ return MODELS.__hits(bb, x, z, pad); }

/* ---------------- 照片墙封面（选关页用） ---------------- */
function drawCover(c, img, x, y, w, h, r){
  c.save();
  rr(c,x,y,w,h,r); c.clip();
  if (img && img.width){
    var ir=img.width/img.height, br=w/h, sw,sh,sxo,syo;
    if (ir>br){ sh=img.height; sw=sh*br; sxo=(img.width-sw)/2; syo=0; }
    else { sw=img.width; sh=sw/br; sxo=0; syo=(img.height-sh)/2; }
    c.drawImage(img, sxo,syo,sw,sh, x,y,w,h);
  } else { c.fillStyle='#22304a'; c.fillRect(x,y,w,h); }
  c.fillStyle='rgba(10,14,30,0.28)'; c.fillRect(x,y,w,h);
  c.restore();
}
function rr(c,x,y,w,h,r){
  c.beginPath();
  c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r);
  c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath();
}

module.exports = {
  bindContext: bindContext, setImages: setImages,
  renderRoom: renderRoom, drawCover: drawCover, pickProp: pickProp,
  project: project, camBasis: camBasis, makeCam: makeCam, worldToCam: worldToCam,
  propCenter: propCenter, boxSize: boxSize,
  getColliders: getColliders, hitsBox: hitsBox,
  W:W, H:H, FOCAL:FOCAL, NEAR:NEAR, FONT:FONT, ROOM:ROOM, PORTAL:PORTAL, rr:rr, shade:shade
};
