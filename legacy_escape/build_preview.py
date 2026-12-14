# 把 data.js / scenes.js / ui.js / game.js 内联成一个自包含的 HTML，
# 双击即可运行（file:// 也行），方便演示和发给别人。
import json, io

FILES = ['js/data.js', 'js/actor.js', 'js/scenes.js', 'js/ui.js', 'game.js']

blocks = []
for f in FILES:
    code = open(f, encoding='utf-8').read()
    blocks.append('__def(%s, function(module, exports, require){\n%s\n});' % (json.dumps(f), code))

mods = '\n\n'.join(blocks)

html = '''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>一楼是几楼 · 小游戏版</title>
<style>
  html,body{margin:0;height:100%%;background:#232019;overflow:hidden;
            display:flex;align-items:center;justify-content:center;
            font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
            -webkit-tap-highlight-color:transparent;user-select:none}
  #cv{display:block;background:#F4EFE4;box-shadow:0 10px 40px rgba(0,0,0,.55)}
  #err{position:fixed;left:8px;top:8px;right:8px;color:#ffb0a0;background:rgba(0,0,0,.86);
       padding:10px 12px;border-radius:6px;font:11px/1.5 ui-monospace,monospace;
       white-space:pre-wrap;display:none;z-index:9}
</style>
</head>
<body>
<canvas id="cv"></canvas>
<div id="err"></div>
<script>
(function(){
  var errBox = document.getElementById('err');
  function fail(m){
    errBox.style.display = 'block';
    errBox.textContent = String(m && m.stack ? m.stack : m);
  }
  window.onerror = function(a, b, c, d, e){ fail(e || a); };

  var LW = 460, LH = 1000;                 // 逻辑画布尺寸，与 scenes.js 一致
  var cvEl = document.getElementById('cv');

  /* ---------- 尺寸自适应：按屏幕等比缩放，居中 ---------- */
  function fit(){
    var vw = window.innerWidth, vh = window.innerHeight;
    var s = Math.min(vw / LW, vh / LH);
    cvEl.style.width = Math.round(LW * s) + 'px';
    cvEl.style.height = Math.round(LH * s) + 'px';
  }
  cvEl.width = LW;
  cvEl.height = LH;
  fit();
  window.addEventListener('resize', fit);

  /* ---------- wx 兼容层 ---------- */
  var touchHandler = null;
  window.wx = {
    __DEBUG__: true,
    createCanvas: function(){ return cvEl; },
    getWindowInfo: function(){ return { windowWidth: LW, windowHeight: LH, pixelRatio: 1 }; },
    onTouchStart: function(fn){ touchHandler = fn; },
    vibrateShort: function(o){ if (navigator.vibrate) navigator.vibrate(o && o.type === 'heavy' ? 40 : 12); }
  };

  /* ---------- 极简 CommonJS 加载器 ---------- */
  var MODS = {};
  function require_(path){
    var key = String(path).replace(/^\\.\\//, '');
    if (key in MODS) return MODS[key];
    for (var k in MODS){
      if (k.slice(-(key.length + 1)) === '/' + key) return MODS[k];
    }
    throw new Error('module not found: ' + key);
  }
  function __def(name, factory){
    var module = { exports: {} };
    factory(module, module.exports, require_);
    MODS[name] = module.exports;
  }

  /* ---------- 输入 ---------- */
  function send(cx, cy){
    if (!touchHandler) return;
    var r = cvEl.getBoundingClientRect();
    var x = (cx - r.left) * (LW / r.width);
    var y = (cy - r.top) * (LH / r.height);
    touchHandler({ touches: [{ clientX: x, clientY: y }] });
  }
  cvEl.addEventListener('mousedown', function(e){ e.preventDefault(); send(e.clientX, e.clientY); });
  cvEl.addEventListener('touchstart', function(e){
    if (e.touches[0]) send(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });

  /* ---------- 模块 ---------- */
%s

  /* ---------- 演示用参数（不影响正常游玩） ---------- */
  var qs = location.search;
  var G = window.wx.__game;
  if (qs.indexOf('dbg') >= 0){
    window.requestAnimationFrame = function(fn){
      return setTimeout(function(){ fn(Date.now()); }, 16);
    };
  }
  if (G){
    if (qs.indexOf('auto') >= 0) G.start();
    var mf = qs.match(/[?&]f=(\\d+)/);
    if (mf){
      G.start();
      var f = parseInt(mf[1], 10);
      var S0 = G.getS();
      S0.carFloorF = f; S0.target = f; S0.dwell = true; S0.doorOpen = 1; S0.doorFlash = 0.9;
    }
    if (qs.indexOf('car') >= 0){
      G.start();
      var S1 = G.getS();
      S1.doorOpen = 0; S1.dwell = false; S1.carFloorF = 6.2; S1.target = 6.2;
      S1.car = [S1.guests[0], S1.guests[1]];
      for (var ci=0; ci<S1.car.length; ci++){
        S1.car[ci].phase = 'ride';
        S1.car[ci].talking = (ci === 0);
      }
    }
    if (qs.indexOf('test') >= 0){
      G.start();
      var seq = [4, 9, 6, 11, 1, 9, 11];
      for (var ti=0; ti<seq.length; ti++) G.arrive(seq[ti]);
      var S2 = G.getS(), okc=0, lostc=0, othc=0;
      for (var gi=0; gi<S2.guests.length; gi++){
        var ph = S2.guests[gi].phase;
        if (ph === 'ok') okc++; else if (ph === 'lost') lostc++; else othc++;
      }
      document.title = 'TEST|score=' + S2.score + '|ok=' + okc + '|lost=' + lostc +
                       '|other=' + othc + '|phase=' + S2.phase;
    }
    if (qs.indexOf('bench') >= 0){
      var Sc = require_('./js/scenes.js');
      var Uu = require_('./js/ui.js');
      var Dd = require_('./js/data.js');
      var Cx = cvEl.getContext('2d');
      Sc.bindContext(Cx);
      Sc.setState(G.getS());
      var N = 100, t0 = performance.now();
      for (var bi=0; bi<N; bi++){
        Sc.paint(bi * 0.016);
        Uu.draw(Cx, G.getS(), Dd.FLOORS, G.getUi());
      }
      var t1 = performance.now();
      document.title = 'BENCH|avg=' + ((t1-t0)/N).toFixed(2) + 'ms';
    }
    if (qs.indexOf('move') >= 0){
      G.start();
      var S3 = G.getS();
      S3.doorOpen = 0; S3.dwell = false; S3.carFloorF = 3.4; S3.target = 11;
      S3.moveFrom = 3.4; S3.moveT = 1.1; S3.moveDur = Math.abs(11 - 3.4) * 0.26 + 0.3;
    }
    if (qs.indexOf('three') >= 0){
      G.start();
      var S4 = G.getS();
      S4.car = [S4.guests[0], S4.guests[1], S4.guests[2]];
      for (var qi2=0; qi2<3; qi2++) S4.car[qi2].phase = 'ride';
    }
    if (qs.indexOf('teach') >= 0){
      // 第一次送错的教学时刻
      G.start();
      var S6 = G.getS();
      S6.car = [S6.guests[0]];
      S6.guests[0].phase = 'ride';
      S6.guests[3].phase = 'gone';
      S6.bub = []; S6.bubQ = [];
      G.arrive(11);
    }
    if (qs.indexOf('crack') >= 0){
      // 路过的楼层：门只开一条缝
      G.start();
      var S5 = G.getS();
      S5.car = [S5.guests[0], S5.guests[1]];
      for (var q5=0;q5<2;q5++) S5.car[q5].phase = 'ride';
      S5.carFloorF = 3; S5.target = 3; S5.dwell = true;
      S5.doorMax = 0.16; S5.doorOpen = 0.16;
    }
    if (qs.indexOf('help') >= 0) G.getUi().overlay = 'help';
    if (qs.indexOf('end') >= 0){
      G.start();
      var seq = [4, 9, 6, 11, 1, 9, 11];
      for (var i=0;i<seq.length;i++) G.arrive(seq[i]);
    }
  }
})();
</script>
</body>
</html>
''' % mods

open('preview.html', 'w', encoding='utf-8').write(html)
print('preview.html written, %.1f KB' % (len(html.encode('utf-8'))/1024))
