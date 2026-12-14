var U = require('./js/ui.js');

var ui = U.makeUi();
ui.overlay = null;

var S = {
  car: [{id:'a',followUsed:false},{id:'b',followUsed:false}],
  carFloorF: 1, target: 1
};

// 1) 12 个按钮的命中与边界
var hitFloors = [];
for (var k=0;k<12;k++){
  var r = U.__btn ? U.__btn(k) : null;
}
// 用中心点反查
function centerOf(k){
  var cols=4, M=12, gap=6, top=866, h=36, vgap=5;
  var w = (460 - 2*M - (cols-1)*gap) / cols;
  var col = k % cols, row = Math.floor(k / cols);
  return { x: M + col*(w+gap) + w/2, y: top + row*(h+vgap) + h/2, w: w };
}
var okAll = true;
for (var k=0;k<12;k++){
  var c = centerOf(k);
  if (c.x - c.w/2 < 0 || c.x + c.w/2 > 460) { console.log('按钮越界', k); okAll = false; }
  if (c.y + 18 > 1000) { console.log('按钮超出底部', k, c.y); okAll = false; }
  var res = U.hitTest(c.x, c.y, S, ui);
  var expect = (k === 11) ? 'help' : 'floor';
  if (res.type !== expect) { console.log('按钮命中错误', k, res.type); okAll = false; }
  if (res.type === 'floor' && res.f !== k+1) { console.log('楼层号错', k, res.f); okAll = false; }
}

// 2) 槽位与追问按钮
function centerSlot(i){
  var M=12, gap=8, sy=780, sh=78;
  var w = (460 - 2*M - 2*gap)/3;
  return { x: M + i*(w+gap) + w/2, y: sy + 62 };
}
for (var i=0;i<2;i++){
  var cs = centerSlot(i);
  var rr = U.hitTest(cs.x, cs.y, S, ui);
  if (rr.type !== 'ask' || rr.index !== i) { console.log('追问命中错误', i, JSON.stringify(rr)); okAll = false; }
}
var s3 = U.hitTest(centerSlot(2).x, centerSlot(2).y, S, ui);
if (s3.type === 'ask') { console.log('空槽位不该命中追问'); okAll = false; }

// 3) 遮罩命中
ui.overlay = 'start';
var st = U.hitTest(230, 589, S, ui);
if (st.type !== 'start') { console.log('开始按钮命中失败', JSON.stringify(st)); okAll = false; }
ui.overlay = 'end';
var ag = U.hitTest(230, 644, S, ui);
if (ag.type !== 'again') { console.log('再来一班命中失败', JSON.stringify(ag)); okAll = false; }
ui.overlay = 'help';
if (U.hitTest(100, 100, S, ui).type !== 'closeHelp') { console.log('帮助关闭失败'); okAll = false; }

// 4) 空白处不误触
ui.overlay = null;
if (U.hitTest(230, 600, S, ui).type !== 'none') { console.log('地图区域误触', JSON.stringify(U.hitTest(230,600,S,ui))); okAll = false; }

console.log(okAll ? 'HITTEST ALL PASS' : 'HITTEST HAS FAILURES');
