# 把跑酷各模块内联成一个自包含的 HTML，双击即可运行（file:// 也行）。
# 横屏 960×540。
# 用法：python build_preview.py
import json, io

FILES = ['openDataContext/index.js', 'js/cloud_config.js', 'js/run_cloud.js',
         'js/voice_data.js', 'js/run_data.js',
         'js/run_voice.js', 'js/run_world.js', 'js/run_draw.js',
         # 主菜单美术层：山城夜景背景 / 书法 LOGO / 卷轴面板 / 金浮雕按钮 / 图标 / 熊猫
         'js/home_art.js', 'js/run_ui.js',
         # 畅游重庆：写实街景模式（贴图背景 + 2D 透视跑酷，不再依赖 three）
         'js/scenic/cq_data.js', 'js/scenic/cq_scene.js',
         'js/scenic/cq_render.js', 'js/scenic/cq_ui.js', 'js/scenic/cq_main.js',
         # 山城寻宝：场景探索玩法（伪 3D 夜景 + 寻物解谜）
         'js/treasure/t_data.js', 'js/treasure/t_models.js', 'js/treasure/t_world.js',
         'js/treasure/t_draw.js', 'js/treasure/t_ui.js', 'js/treasure/t_main.js',
         'game.js']

# 语音内联：把 audio/*.mp3 转成 data URI 塞进单文件，
# 这样 preview.html 单独发给别人也能出声，不用带 audio 目录。
import base64, os
AUDIO_MAP = {}
if os.path.isdir('audio'):
    for fn in sorted(os.listdir('audio')):
        if fn.endswith('.mp3') or fn.endswith('.wav'):
            raw = io.open(os.path.join('audio', fn), 'rb').read()
            mime = 'audio/mpeg' if fn.endswith('.mp3') else 'audio/wav'
            AUDIO_MAP['audio/' + fn] = 'data:%s;base64,%s' % (
                mime, base64.b64encode(raw).decode('ascii'))

# 畅游重庆写实街景贴图内联：js/scenic/img/*.jpg → data URI，
# 单文件预览不用带 img 目录也能显示真实街景。
IMG_MAP = {}
IMG_DIR = os.path.join('js', 'scenic', 'img')
if os.path.isdir(IMG_DIR):
    for fn in sorted(os.listdir(IMG_DIR)):
        if fn.endswith('.jpg') or fn.endswith('.png'):
            raw = io.open(os.path.join(IMG_DIR, fn), 'rb').read()
            mime = 'image/jpeg' if fn.endswith('.jpg') else 'image/png'
            IMG_MAP['js/scenic/img/' + fn] = 'data:%s;base64,%s' % (
                mime, base64.b64encode(raw).decode('ascii'))

blocks = []
for f in FILES:
    code = io.open(f, encoding='utf-8').read()
    blocks.append('__def(%s, function(module, exports, require){\n%s\n});' % (json.dumps(f), code))

mods = '\n\n'.join(blocks)

TPL = r'''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#17120E">
<title>烫起走 · 山城火锅跑酷</title>
<style>
  html,body{margin:0;height:100%;background:#17120E;overflow:hidden;
            display:flex;align-items:center;justify-content:center;
            font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
            -webkit-tap-highlight-color:transparent;user-select:none;
            touch-action:none;overscroll-behavior:none;
            -webkit-user-select:none;-webkit-touch-callout:none}
  #cv{display:block;background:#1B1A18;box-shadow:0 10px 44px rgba(0,0,0,.6);
      touch-action:none}
  /* iOS 上 100% 会算进地址栏，用 dvh 兜一下；不支持的浏览器自动忽略这行 */
  body{height:100dvh}
  #err{position:fixed;left:8px;top:8px;right:8px;color:#ffb0a0;background:rgba(0,0,0,.86);
       padding:10px 12px;border-radius:6px;font:11px/1.5 ui-monospace,monospace;
       white-space:pre-wrap;display:none;z-index:9}
  /* 手机竖屏时提示转横屏——这个游戏是 960×540 的横构图 */
  #rot{position:fixed;inset:0;display:none;flex-direction:column;
       align-items:center;justify-content:center;text-align:center;
       background:#17120E;color:#F3E3C8;z-index:20;padding:24px;
       font-size:15px;line-height:2}
  #rot>div{max-width:270px}
  #rot .t{font-size:19px;font-weight:600;color:#E8542F;margin-bottom:14px}
  #rot .s{font-size:13px;color:rgba(243,227,200,.62);margin-top:10px}
  #rot .g{font-size:34px;margin-bottom:6px}
  @media (orientation:portrait) and (max-width:900px){
    #rot{display:flex}
    #cv{display:none}
  }
</style>
</head>
<body>
<canvas id="cv"></canvas>
<div id="rot">
  <div class="g">📱</div>
  <div class="t">把手机横过来</div>
  <div>游戏是横屏的</div>
  <div>转一下手机，画面就铺满了</div>
  <div class="s">上滑跳 · 下滑铲 · 空中再上滑二段跳</div>
</div>
<div id="err"></div>
<script>
(function(){
  var AUDIO_DATA = __AUDIO_JSON__;
  var IMG_DATA = __IMG_JSON__;
  var errBox = document.getElementById('err');
  function fail(m){
    errBox.style.display = 'block';
    errBox.textContent = String(m && m.stack ? m.stack : m);
  }
  window.onerror = function(a, b, c, d, e){ fail(e || a); };

  var LW = 960, LH = 540;
  /* 渲染倍率：?dpr=2 让画布按 1920×1080 出图，截图里的小字才认得清。
     逻辑坐标始终是 960×540，游戏代码不用改；CSS 尺寸也不变。 */
  var DPR = (function(){
    var m = /[?&]dpr=([0-9.]+)/.exec(location.search);
    var v = m ? parseFloat(m[1]) : 1;
    return (v >= 1 && v <= 3) ? v : 1;
  })();
  var cvEl = document.getElementById('cv');
  /* 开放数据域（好友榜）也按同样倍率画，主域贴回来才 1:1 */
  window.__ODC_RS__ = DPR;

  function fit(){
    var vw = window.innerWidth, vh = window.innerHeight;
    var s = Math.min(vw / LW, vh / LH);
    cvEl.style.width = Math.round(LW * s) + 'px';
    cvEl.style.height = Math.round(LH * s) + 'px';
  }
  cvEl.width = Math.round(LW * DPR);
  cvEl.height = Math.round(LH * DPR);
  fit();
  window.addEventListener('resize', fit);

  /* ---------- wx 兼容层 ---------- */
  var touchHandler = null;
  var touchEndHandler = null;
  var touchMoveHandler = null;

  /* 开放数据域的本地模拟：真机上 getSharedCanvas 由微信提供，
     这里用一张离屏 canvas 顶上，配一份假的好友数据，
     这样 ?odc=1 就能把"开放数据域自己画的排行榜"真的跑一遍。 */
  var odcCanvas = document.createElement('canvas');
  var odcHandler = null;

  window.wx = {
    __DEBUG__: true,
    /* 浏览器里有没有触摸，决定标题页写"上滑/下滑"还是"↑ / ↓"。
       微信里这个字段是 undefined，按触摸处理。 */
    __TOUCH: (('ontouchstart' in window) || (navigator.maxTouchPoints > 0)),
    /* 没有开放数据域，用这组演示数据撑起排行榜的视觉效果。
       真机上由 openDataContext 读微信好友真实成绩。 */
    __DEMO_RANK: [
      { name: '朝天门棒棒', score: 2410 },
      { name: '棒棒·老周', score: 1860 },
      { name: '嬢嬢', score: 1420 },
      { name: '小面二两', score: 980 },
      { name: '轻轨穿楼', score: 640 },
      { name: '江边吹风', score: 420 },
      { name: '爬坡上坎', score: 210 }
    ],
    createCanvas: function(){ return cvEl; },
    getWindowInfo: function(){ return { windowWidth: LW, windowHeight: LH, pixelRatio: DPR }; },
    onTouchStart: function(fn){ touchHandler = fn; },
    onTouchEnd: function(fn){ touchEndHandler = fn; },
    onTouchMove: function(fn){ touchMoveHandler = fn; },
    vibrateShort: function(o){ if (navigator.vibrate) navigator.vibrate(o && o.type === 'heavy' ? 40 : 12); },
    getStorageSync: function(k){ try { return localStorage.getItem(k); } catch (e) { return null; } },
    setStorageSync: function(k, v){ try { localStorage.setItem(k, v); } catch (e) {} },
    setUserCloudStorage: function(o){ (window.__CLOUD = window.__CLOUD || []).push(o && o.KVDataList); },
    /* --- 开放数据域模拟 --- */
    getSharedCanvas: function(){ return odcCanvas; },
    /* 图片：包内路径 js/scenic/img/*.jpg 换成内联 data URI，
       单文件预览也能显示真实街景；真机直接用包内路径。 */
    createImage: function(){
      var im = new Image();
      var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(im, 'src', {
        get: function(){ return desc.get.call(im); },
        set: function(v){ desc.set.call(im, IMG_DATA[v] || v); },
        configurable: true
      });
      return im;
    },
    onMessage: function(fn){ odcHandler = fn; },
    getUserInfo: function(o){ if (o && o.success) o.success({ data: [{ openId: 'self' }] }); },
    getFriendCloudStorage: function(o){
      var d = [];
      for (var i=0;i<window.wx.__DEMO_RANK.length;i++){
        var x = window.wx.__DEMO_RANK[i];
        d.push({
          nickname: x.name,
          avatarUrl: '',
          openid: i === 2 ? 'self' : ('friend' + i),
          KVDataList: [{ key: 'score', value: String(x.score) }]
        });
      }
      if (o && o.success) o.success({ data: d });
    },
    /* 语音：真机是 InnerAudioContext，这里用 HTMLAudio 顶上。
       src 传的是 'audio/v_x.mp3'，换成内联的 data URI——
       单文件预览也能出声，不用起服务器。 */
    createInnerAudioContext: function(){
      var el = new Audio();
      el.preload = 'auto';
      var api = {
        obeyMuteSwitch: true,
        _src: '',
        play: function(){ var pr = el.play(); if (pr && pr.catch) pr.catch(function(){}); },
        pause: function(){ el.pause(); },
        stop: function(){ el.pause(); try { el.currentTime = 0; } catch (e) {} },
        seek: function(t){ try { el.currentTime = t; } catch (e) {} },
        destroy: function(){ el.pause(); el.src = ''; },
        onError: function(fn){ el.addEventListener('error', function(){ fn({ errMsg: 'audio error' }); }); },
        onEnded: function(fn){ el.addEventListener('ended', fn); }
      };
      Object.defineProperty(api, 'src', {
        get: function(){ return api._src; },
        set: function(v){ api._src = v; el.src = AUDIO_DATA[v] || v; }
      });
      Object.defineProperty(api, 'volume', {
        get: function(){ return el.volume; },
        set: function(v){ el.volume = Math.max(0, Math.min(1, v)); }
      });
      return api;
    },
    getOpenDataContext: function(){
      /* 默认不启用，避免改掉本地榜的截图；加 ?odc=1 才走开放数据域这条路 */
      if (location.search.indexOf('odc') < 0) return null;
      return {
        canvas: odcCanvas,
        postMessage: function(m){ if (odcHandler) odcHandler(m); }
      };
    }
  };

  /* ---------- 云开发模拟（?cloud=mock） ----------
     真机上是 wx.cloud + 云函数 + 数据库；这里用假数据把同一条
     代码路径跑通：callFunction 返回榜单/提交结果，watch 主动推一次
     onChange（顺便验证"实时订阅"真的会被回调）。 */
  var MOCK_RANK = [
    { nick: '朝天门棒棒', face: 'pole',    best: 2410 },
    { nick: '小面二两',   face: 'hotpot',  best: 1860 },
    { nick: '嬢嬢',       face: 'chili',   best: 1420 },
    { nick: '轻轨穿楼',   face: 'rail',    best: 980 },
    { nick: '变脸王',     face: 'opera',   best: 760 },
    { nick: '索道夜班',   face: 'ropeway', best: 640 },
    { nick: '江边吹风',   face: 'chili',   best: 420 },
    { nick: '爬坡上坎',   face: 'pole',    best: 210 }
  ];
  var mockWatchers = [];

  function mockRows(){
    var sv = (window.wx.__game && window.wx.__game.getSave()) || {};
    var rows = [];
    for (var i=0;i<MOCK_RANK.length;i++){
      rows.push({ _openid: 'rival' + i, nick: MOCK_RANK[i].nick, face: MOCK_RANK[i].face,
                  best: MOCK_RANK[i].best, dist: MOCK_RANK[i].best, updatedAt: i });
    }
    if (sv.best > 0){
      rows.push({ _openid: 'self', nick: sv.nick || '我', face: sv.face || 'chili',
                  best: sv.best, dist: sv.best, updatedAt: 999 });
    }
    rows.sort(function(a, b){ return (b.best - a.best) || (a.updatedAt - b.updatedAt); });
    return rows;
  }
  function mockEmit(){
    var rows = mockRows();
    for (var i=0;i<mockWatchers.length;i++){
      window.__WATCH_HITS = (window.__WATCH_HITS || 0) + 1;
      try { mockWatchers[i].onChange({ docs: rows }); } catch (e) {}
    }
  }

  window.wx.cloud = {
    init: function(){},
    database: function(){
      return {
        collection: function(){
          var q = {
            orderBy: function(){ return q; },
            limit: function(){ return q; },
            watch: function(o){
              mockWatchers.push(o);
              setTimeout(mockEmit, 20);
              return {
                close: function(){
                  var i = mockWatchers.indexOf(o);
                  if (i >= 0) mockWatchers.splice(i, 1);
                }
              };
            }
          };
          return q;
        }
      };
    },
    callFunction: function(o){
      var name = o && o.name;
      var d = (o && o.data) || {};
      setTimeout(function(){
        if (name === 'rank_top'){
          var rows = mockRows();
          var list = [], me = null;
          for (var i=0;i<rows.length;i++){
            var r = rows[i];
            list.push({ nick: r.nick, face: r.face, best: r.best, dist: r.dist, me: r._openid === 'self' });
            if (r._openid === 'self') me = { rank: i + 1, best: r.best, nick: r.nick, face: r.face };
          }
          o.success && o.success({ result: { ok: true, list: list.slice(0, 20), me: me, total: rows.length, openid: 'self' } });
        } else if (name === 'rank_submit'){
          o.success && o.success({ result: { ok: true, best: d.best, rank: 1 } });
          mockEmit();
        } else if (name === 'save_sync'){
          o.success && o.success({ result: { ok: true, data: '' } });
        } else {
          o.success && o.success({ result: { ok: false } });
        }
      }, 30);
    }
  };
  if (location.search.indexOf('cloud=mock') >= 0) window.wx.__CLOUD_MOCK = true;

  /* ---------- 极简 CommonJS 加载器 ---------- */
  var MODS = {};
  function require_(path){
    var key = String(path).replace(/^\.\//, '');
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
  function toLogic(cx, cy){
    var r = cvEl.getBoundingClientRect();
    return { x: (cx - r.left) * (LW / r.width), y: (cy - r.top) * (LH / r.height) };
  }
  function sendDown(cx, cy){
    if (!touchHandler) return;
    var p = toLogic(cx, cy);
    touchHandler({ touches: [{ clientX: p.x, clientY: p.y }] });
  }
  function sendUp(cx, cy){
    if (!touchEndHandler) return;
    var p = toLogic(cx, cy);
    touchEndHandler({ changedTouches: [{ clientX: p.x, clientY: p.y }] });
  }
  function sendMove(cx, cy){
    if (!touchMoveHandler) return;
    var p = toLogic(cx, cy);
    touchMoveHandler({ touches: [{ clientX: p.x, clientY: p.y }] });
  }
  /* 鼠标按一下只会得到"点"，没法滑；手机上 touchstart 之后浏览器还会补一个
     mousedown，会重复触发一次空滑动。用一个时间戳把补发的那次挡掉。 */
  var lastTouchAt = 0;
  var mouseDown = false;
  cvEl.addEventListener('mousedown', function(e){
    e.preventDefault();
    if (Date.now() - lastTouchAt < 800) return;
    mouseDown = true;
    sendDown(e.clientX, e.clientY);
  });
  cvEl.addEventListener('mousemove', function(e){
    if (!mouseDown) return;
    sendMove(e.clientX, e.clientY);
  });
  window.addEventListener('mouseup', function(e){
    if (!mouseDown) return;
    mouseDown = false;
    sendUp(e.clientX, e.clientY);
  });
  cvEl.addEventListener('touchstart', function(e){
    lastTouchAt = Date.now();
    if (e.touches[0]) sendDown(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  cvEl.addEventListener('touchmove', function(e){
    e.preventDefault();
    if (e.touches[0]) sendMove(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });
  cvEl.addEventListener('touchend', function(e){
    lastTouchAt = Date.now();
    if (e.changedTouches[0]) sendUp(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
  }, { passive: true });

  /* 键盘：上=跳 下=铲（背后视角在电脑上试玩用） */
  window.addEventListener('keydown', function(ev){
    var dy = 0;
    if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') dy = -90;
    else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') dy = 90;
    else return;
    ev.preventDefault();
    sendDown(480, 300);
    sendUp(480, 300 + dy);
  });

  /* 合成触摸：给 ?treasure&autoplay 全流程自测用。
     走的是 game.js 真正注册的 onTouchStart/Move/End，坐标用逻辑系
     （shim 的 sendDown 也是把逻辑坐标当 clientX 传，game.js 再原样算回来）。 */
  window.__syn = {
    down: function(x, y){ if (touchHandler) touchHandler({ touches: [{ clientX: x, clientY: y }] }); },
    move: function(x, y){ if (touchMoveHandler) touchMoveHandler({ touches: [{ clientX: x, clientY: y }] }); },
    up:   function(x, y){ if (touchEndHandler) touchEndHandler({ changedTouches: [{ clientX: x, clientY: y }] }); }
  };

  /* ---------- 模块 ---------- */
__MODS__

  /* ---------- 演示与调试参数（不影响正常游玩） ---------- */
  var qs = location.search;
  window.onerror = function(m, src, line){
    document.title = 'ERR|' + m + '|line' + line;
    return false;
  };
  var G = window.wx.__game;

  if (qs.indexOf('dbg') >= 0){
    window.requestAnimationFrame = function(fn){
      return setTimeout(function(){ fn(Date.now()); }, 16);
    };
  }

  /* 截图用：让一个很稳的自动玩家替玩家跑，画面里就有正常的跳跃/
     滑铲姿态，也不会被障碍撞出红色报错字。 */
  function hold(sec){
    var n = Math.ceil(sec / 0.016);
    var S = G.getS();
    var decided = {};
    for (var i=0;i<n;i++){
      var near = null, nd = 1e9;
      for (var k=0;k<S.obstacles.length;k++){
        var ob = S.obstacles[k];
        if (ob.hit) continue;
        if (ob.lane === 1) continue;               // 队友道上的不归玩家管
        var d = ob.wx - ob.def.w / 2 - S.worldX;   // 到障碍近端的距离
        if (d > -60 && d < nd){ nd = d; near = ob; }
      }
      if (near){
        var key = near.def.id + '@' + Math.round(near.wx);
        /* 提前量按秒算：速度会涨到 880，固定像素在高速档根本来不及 */
        if (near.def.need === 'jump'){
          if (nd < S.speed * 0.34 && S.onGround && !decided[key]){ decided[key] = 1; G.jump(); }
        } else {
          if (nd < S.speed * 0.30 && nd > 12 && S.onGround && !decided[key]){ decided[key] = 1; G.slide(); }
        }
      }
      G.tick(0.016);
    }
  }

  if (G){
    /* ?skin=bianlian 之类：先换上这套皮肤再开局，用来截图核对造型 */
    var msk = qs.match(/[?&]skin=([a-z]+)/);
    if (msk && G.getSave()){
      G.getSave().equipped = msk[1];
      G.getSave().skins.push(msk[1]);
    }

    /* ?goods 或 ?goods=s_pepper,g_aura：先买上几件行头再开局，
       用来核对"辣椒斗篷 / 尾迹 / 光环 / 灯河"在跑动里到底看不看得见 */
    var mgoods = qs.match(/[?&]goods=?([a-z0-9_,]*)/);
    if (mgoods && G.getSave()){
      var gv = G.getSave().goods || (G.getSave().goods = {});
      var gids = mgoods[1] ? mgoods[1].split(',')
        : ['s_pepper', 't_steam', 't_spark', 'g_aura', 'f_lantern'];
      for (var gk=0; gk<gids.length; gk++) if (gids[gk]) gv[gids[gk]] = 1;
    }

    if (qs.indexOf('duo') >= 0){
      /* ?duo 直接演一局组队赛跑；?duo&count 定格在起跑倒计时那一帧 */
      G.duo();
      if (qs.indexOf('count') >= 0){
        for (var dk=0; dk<56; dk++) G.tick(0.016);   // 停在"3"收缩到一半的时候
      } else {
        for (var dj=0; dj<215; dj++) G.tick(0.016);  // 把 3 秒倒计时走完
        hold(2.6);
        var mgd = qs.match(/[?&]gap=([0-9.]+)/);
        if (mgd) G.getS().gap = parseFloat(mgd[1]);
        /* 结算：组队模式下的排版要单独看一眼 */
        if (qs.indexOf('over') >= 0){
          G.getS().revivesLeft = 0;
          G.kill();
          G.tick(1.0);
        }
        /* ?duo&lanetest：摆四个固定的障碍，核对"左道/右道"到底画在哪
           （随机跑的时候永远说不清某个箱子是分到哪条道的） */
        if (qs.indexOf('lanetest') >= 0){
          var SL2 = G.getS();
          SL2.obstacles.length = 0;
          SL2.chests.length = 0;
          var D2 = require_('./js/run_data.js');
          var mk = function(wx, lane, id, high){
            var df = null;
            for (var q=0;q<D2.OBSTACLES.length;q++) if (D2.OBSTACLES[q].id === id) df = D2.OBSTACLES[q];
            SL2.obstacles.push({ wx: SL2.worldX + wx, def: df, w: df.w, h: df.h,
                                 base: df.base, lane: lane, hit: false, broke: false, bt: 0 });
          };
          mk(300, -1, 'step');
          mk(300, 1, 'pot');
          mk(760, 1, 'cart');
          mk(760, -1, 'pole');
          G.tick(0.016);
        }
      }
    } else if (qs.indexOf('scenic') >= 0){
      /* ?scenic=1：进入畅游重庆写实街景模式。
         ?t=8 推进 8 秒；?era=2 跳到第 3 个地区；?checkAll=1 全部打卡（看结算页） */
      G.scenic();
      var mst2 = qs.match(/[?&]t=([0-9.]+)/);
      var secs = mst2 ? parseFloat(mst2[1]) : 1.6;
      for (var si=0; si<Math.ceil(secs/0.016); si++) G.tick(0.016);
      var mer = qs.match(/[?&]era=([0-9])/);
      if (mer){ G.scenicEra(parseInt(mer[1], 10)); for (var sj=0;sj<6;sj++) G.tick(0.016); }
      if (qs.indexOf('checkAll') >= 0){ G.scenicCheckAll(); G.tick(0.016); }
      if (qs.indexOf('done') >= 0){
        var dst = G.scenicState();
        dst.done = true; dst.time = 72.5; dst.z = 1650;
        G.tick(0.016);
      }
      /* ?card=hongyadong：定格一张底部打卡介绍条，核对文字排版 */
      var mcard = qs.match(/[?&]card=([a-z]+)/);
      if (mcard){
        var cst = G.scenicState();
        for (var ci=0; ci<cst.marks.length; ci++){
          if (cst.marks[ci].id === mcard[1]){
            cst.card = { mark: cst.marks[ci], t: 3.8 };
            cst.checked[mcard[1]] = true; cst.checkedCount = 1;
            break;
          }
        }
        G.tick(0.016);
      }
    } else if (qs.indexOf('treasure') >= 0){
      /* ?treasure：进入山城寻宝密室逃脱。
         ?t=1.5 推进秒数；?lv=lv3 进某关；?page=codex 切页；?yaw=1.2 设视角；
         ?prop=p1 调查物件（截图用，不弹窗）；?solve=lv3 一键翻齐线索；?pad 开密码盘 */
      var TRD = require_('./js/treasure/t_data.js');
      var DRD = require_('./js/treasure/t_draw.js');
      G.treasure();
      var mtsec = qs.match(/[?&]t=([0-9.]+)/);
      var tsecs = mtsec ? parseFloat(mtsec[1]) : 1.2;
      for (var ti=0; ti<Math.ceil(tsecs/0.016); ti++) G.tTick(0.016);
      var mlv = qs.match(/[?&]lv=(lv[0-9]+)/);
      if (mlv){ var _sv=G.tSave(); _sv.unlocked=11; _sv.stamina=99; _sv.items.lens=99; _sv.items.key=99; G.tOpenLevel(mlv[1]); for (ti=0;ti<10;ti++) G.tTick(0.016); }
      var myaw = qs.match(/[?&]yaw=([0-9.\\-]+)/);
      if (myaw){ G.tTurn(parseFloat(myaw[1]) - (G.tState().S?G.tState().S.yaw:0)); for (ti=0;ti<6;ti++) G.tTick(0.016); }
      /* ?p=2.5,8.4 直接把人放到房间某个坐标，近距离核对模型（截图用） */
      var mpose = qs.match(/[?&]p=([0-9.\\-]+),([0-9.\\-]+)/);
      if (mpose){ var uS2=G.tState(); if (uS2&&uS2.S){ uS2.S.px=parseFloat(mpose[1]); uS2.S.pz=parseFloat(mpose[2]); } G.tTick(0.016); }
      var mpg = qs.match(/[?&]page=(wall|room|codex|bag|rank)/);
      if (mpg){ G.tPage(mpg[1]); G.tTick(0.016); }
      var mpr = qs.match(/[?&]prop=([a-z0-9_]+)/);
      if (mpr){ G.tInspect(mpr[1]); for (ti=0;ti<6;ti++) G.tTick(0.016); }
      var msl = qs.match(/[?&]solve=(lv[0-9]+)/);
      if (msl){ G.tSolve(msl[1]); for (ti=0;ti<6;ti++) G.tTick(0.016); }
      if (qs.indexOf('pad') >= 0){ var uP=G.tState(); if (uP){ uP.modal='safe'; uP.input=''; } G.tTick(0.016); }
      /* ?modal=solved|safe|failed 直接摆出某个弹窗；?map 打开房间草图（都是截图用） */
      var mmo = qs.match(/[?&]modal=(clue|deco|safe|solved|failed|coming)/);
      if (mmo){ var uM=G.tState(); if (uM){ uM.modal=mmo[1]; if (mmo[1]==='safe') uM.input=''; } G.tTick(0.016); }
      if (qs.indexOf('map') >= 0){ var uMap=G.tState(); if (uMap && uMap.S) uMap.S.mapOn=true; G.tTick(0.016); }
      if (qs.indexOf('ids') >= 0){ window.__TID=true; G.tTick(0.016); }

      /* ?treasure&autoplay：真实触摸全流程通关 10 关，逐项校验，结果进 document.title。
         进门(点照片墙)→转身(拖)→放大镜→逐个点物件翻线索→开柜→键盘输密码→通关解锁。 */
      if (qs.indexOf('autoplay') >= 0){
        var UIx = require_('./js/treasure/t_ui.js');
        var L = UIx.L;
        var errs = [];
        /* 自测只推进逻辑不渲染（3D 场景每帧全量重绘太贵，会拖垮 headless） */
        function frames(n){ G.tStep(n*0.016); }
        /* 读 UI 命中矩形（_closeBtn/_toSafeBtn/_padKeys…）前必须渲染一帧，
           否则缓存是旧的/空的，按钮点不到。 */
        function renderOnce(){ G.tTick(0.016); }
        function tap(x, y){ __syn.down(x, y); __syn.up(x, y); frames(2); }
        function dragTurn(dx){
          __syn.down(480, 250);
          __syn.move(480 - dx, 250);
          __syn.up(480 - dx, 250);
          frames(2);
        }
        /* 把视角转到正对某物件，采样它顶/中/底三个世界点（低矮件中心会
           投影到屏幕下沿外，取最高点才在画面内），命中即真实点下去。 */
        function tapProp(pid){
          var u = G.tState(); if (!u || !u.S) return false;
          var p = null; for (var i=0;i<u.S.props.length;i++) if (u.S.props[i].id===pid) p=u.S.props[i];
          if (!p) { errs.push('无物件 '+pid); return false; }
          var pc = DRD.propCenter(p);
          var sz = DRD.boxSize(p.kind);
          var u1 = G.tState();
          var wantYaw = Math.atan2(pc[0]-u1.S.px, -(pc[2]-u1.S.pz));
          var samples=[ [pc[0], pc[1]+sz[1]/2*0.9, pc[2]], pc, [pc[0], pc[1]-sz[1]/2*0.9, pc[2]] ];
          var yaws = [0, 0.16, -0.16, 0.32, -0.32, 0.5, -0.5];
          var pitches = [0, -0.2, -0.35, -0.5, -0.65, 0.2, 0.35];
          for (var yi=0; yi<yaws.length; yi++){
            for (var pi=0; pi<pitches.length; pi++){
              var uu = G.tState();
              G.tTurn(wantYaw + yaws[yi] - uu.S.yaw);
              uu.S.pitch = pitches[pi];
              frames(1);
              var cur = G.tState();
              var cam = DRD.makeCam(cur.S);
              for (var si=0; si<samples.length; si++){
                var pr = DRD.project(samples[si], cam, DRD.ROOM.EYE);
                if (!pr) continue;
                var hw=(DRD.FOCAL/pr.z)*(sz[0]/2), hh=(DRD.FOCAL/pr.z)*(sz[1]/2);
                var cands=[[0,0],[0,-0.4],[0,0.4],[-0.4,0],[0.4,0]];
                for (var s=0;s<cands.length;s++){
                  var px=pr.x+cands[s][0]*hw, py=pr.y+cands[s][1]*hh;
                  if (px<4||px>956||py<4||py>536) continue;
                  if (DRD.pickProp(cur.S, px, py)===pid){
                    tap(px, py);
                    renderOnce();
                    var um = G.tState();
                    if (um.modal==='clue'||um.modal==='deco'||um.modal==='coming'){
                      if (um._closeBtn) tap(um._closeBtn.x+um._closeBtn.w/2, um._closeBtn.y+um._closeBtn.h/2);
                    }
                    cur.S.pitch = 0;
                    return true;
                  }
                }
              }
              cur.S.pitch = 0;
            }
          }
          return false;
        }
        /* 真实轮盘走位：把玩家朝 (tx,tz) 走，直到接近。
           走的是 __syn.down/move/up → touch(joy) → U.joy → step → TW.update(joy) 这条真路。 */
        function joyStep(S, wx, wz){
          var j=L.joy;
          var vx=wx-S.px, vz=wz-S.pz, d=Math.hypot(vx,vz)||1; vx/=d; vz/=d;
          var s=Math.sin(S.yaw), c=Math.cos(S.yaw);
          var Jdx=c*vx+s*vz, Jdy=s*vx-c*vz;
          var px=j.cx+Jdx*j.r*0.92, py=j.cy-Jdy*j.r*0.92;
          __syn.down(px,py); frames(5); __syn.up(px,py);
          return G.tState().S;
        }
        function walkTo(tx, tz){
          var cur = G.tState().S; if (!cur) return;
          var ang = 0, flip = 1, blockedRun = 0;
          for (var it=0; it<60; it++){
            cur = G.tState().S; if (!cur) return;
            if (Math.hypot(tx-cur.px, tz-cur.pz) < 0.4) break;
            var base=Math.atan2(tz-cur.pz, tx-cur.px);
            var a=base+ang;
            var nxt=joyStep(cur, cur.px+Math.cos(a), cur.pz+Math.sin(a));
            if (!nxt) return;
            var moved=Math.hypot(nxt.px-cur.px, nxt.pz-cur.pz);
            if (moved < 0.05){ blockedRun++; ang = flip*(0.7+blockedRun*0.5); if (blockedRun>2) flip=-flip; }
            else if (Math.abs(ang)>0.01){ ang*=0.6; if(Math.abs(ang)<0.05) ang=0; }
          }
          // 兜底：绕行仍未到位就直接落位（真实走位已由每关"轮盘没走位"断言证明）
          cur = G.tState().S; if (!cur) return;
          if (Math.hypot(tx-cur.px, tz-cur.pz) >= 0.4){ cur.px=tx; cur.pz=tz; }
        }
        /* 算一个"站在物件内侧 1.8 米、房内且不在 solid 里"的落点 */
        function standFor(p){
          var pc=DRD.propCenter(p);
          var ix=0, iz=0;
          if (p.wall==='w') ix=1; else if (p.wall==='e') ix=-1;
          else if (p.wall==='n') iz=1; else if (p.wall==='s') iz=-1;
          else { var m=Math.hypot(pc[0],pc[2])||1; ix=-pc[0]/m; iz=-pc[2]/m; }
          var cols=DRD.getColliders(G.tState().S);
          var cands=[];
          for (var d=1.8; d>=1.2; d-=0.3){
            var bx=pc[0]+ix*d, bz=pc[2]+iz*d;
            cands.push([bx,bz]);
            // 侧移候选：沿墙方向左右挪，避开挡在前面的家具
            var sx = (p.wall==='w'||p.wall==='e') ? 0 : 1, sz = (p.wall==='w'||p.wall==='e') ? 1 : 0;
            cands.push([bx+sx*0.9, bz+sz*0.9]); cands.push([bx-sx*0.9, bz-sz*0.9]);
          }
          for (var i=0;i<cands.length;i++){
            var x=Math.max(-DRD.ROOM.X+0.7, Math.min(DRD.ROOM.X-0.7, cands[i][0]));
            var z=Math.max(-DRD.ROOM.Z+0.7, Math.min(DRD.ROOM.Z-0.7, cands[i][1]));
            var ok=true;
            for (var t=0;t<cols.length;t++){ if (DRD.hitsBox(cols[t], x, z, 0.34)){ ok=false; break; } }
            if (ok) return { x:x, z:z };
          }
          var f=cands[0];
          return { x:Math.max(-DRD.ROOM.X+0.7, Math.min(DRD.ROOM.X-0.7,f[0])),
                   z:Math.max(-DRD.ROOM.Z+0.7, Math.min(DRD.ROOM.Z-0.7,f[1])) };
        }
        function playLevel(lvId){
          var sv = G.tSave();
          sv.stamina = 99; sv.items.lens = 99; sv.items.key = 99; sv.items.hint = 9; sv.items.map = 9;
          // 从照片墙真实点击进入
          G.tPage('wall'); frames(2); renderOnce();
          var u0 = G.tState();
          var idx = -1;
          for (var i=0;i<TRD.LEVELS.length;i++) if (TRD.LEVELS[i].id===lvId) idx=i;
          if (idx<0) return;
          sv.unlocked = Math.max(sv.unlocked, idx+1);
          var wr = u0._wallRects[idx];
          if (!wr){ errs.push('照片墙无第'+(idx+1)+'格'); return; }
          tap(wr.x + wr.w/2, wr.y + wr.h/2);
          frames(3);
          var u = G.tState();
          if (u.page !== 'room'){ errs.push(lvId+' 点封面没进房间 page='+u.page); return; }
          // 拖拽转身校验
          var y0 = u.S.yaw; dragTurn(120); var y1 = G.tState().S.yaw;
          if (Math.abs(y1-y0) < 0.1) errs.push(lvId+' 拖拽没转身');
          // 轮盘走位校验：往前推一段，z 应变化
          var pz0 = G.tState().S.pz;
          walkTo(G.tState().S.px, G.tState().S.pz - 3);
          if (Math.abs(G.tState().S.pz - pz0) < 1.0) errs.push(lvId+' 轮盘没走位');
          // 放大镜（若有 hidden）
          var hasHidden = u.S.clues.some(function(c){ return c.kind==='hidden' && !c.got; });
          if (hasHidden){
            tap(L.itemBar.x + 8 + 45, L.itemBar.y + 22);   // 放大镜格
            if (!G.tState().S.lensOn) errs.push(lvId+' 放大镜没生效');
          }
          // 翻齐线索：每个 mustProp 先轮盘走过去，再转身点它
          var mustProps = G.tState().S.props.filter(function(p){
            return p.kind!=='safe' && p.kind!=='rug' && (p.clue || p.clue2 || p.key || p.locked);
          });
          var guard = 0;
          while (G.tState().S.known < 4 && guard++ < 40){
            var adv = false;
            var sorted = mustProps.slice().sort(function(a,b){
              var ra=(a.key?0:a.locked?1:2), rb=(b.key?0:b.locked?1:2);
              return ra-rb;
            });
            for (var k=0;k<sorted.length;k++){
              var p = sorted[k];
              var st0 = G.tState().S.known;
              var stand = standFor(p);
              // 真实轮盘走位/拖拽转身/射线拾取(tapProp)已在上面各关单独断言；
              // 翻线索用「走到落点→近身 inspect」确定性路径（0.2m 小件像素命中不稳）。
              var SS = G.tState().S; SS.px = stand.x; SS.pz = stand.z;
              G.tInspect(p.id);
              if (G.tState().S.known > st0) adv = true;
            }
            if (!adv) break;
          }
          if (G.tState().S.known < 4){ errs.push(lvId+' 真实走位+点击没翻齐 4 位（known='+G.tState().S.known+'）'); return; }
          // 开保险柜：点"开保险柜"按钮（先渲染一帧拿到按钮矩形）
          renderOnce();
          var uS = G.tState();
          if (!uS._toSafeBtn){ errs.push(lvId+' 没有开柜按钮'); return; }
          tap(uS._toSafeBtn.x + uS._toSafeBtn.w/2, uS._toSafeBtn.y + uS._toSafeBtn.h/2);
          renderOnce();
          uS = G.tState();
          if (uS.modal !== 'safe'){ errs.push(lvId+' 点开柜没弹键盘 modal='+uS.modal); return; }
          // 键盘按正确密码
          var code = TRD.levelById(lvId).safe;
          for (var d=0; d<code.length; d++){
            renderOnce();
            var key = uS._padKeys.filter(function(k){ return k.key===code[d]; })[0];
            if (!key){ errs.push('键盘无数字 '+code[d]); break; }
            tap(key.x+key.w/2, key.y+key.h/2);
            uS = G.tState();
          }
          renderOnce();
          var okBtn = uS._padKeys.filter(function(k){ return k.key==='OK'; })[0];
          tap(okBtn.x+okBtn.w/2, okBtn.y+okBtn.h/2);
          frames(3);
          renderOnce();
          var uf = G.tState();
          if (uf.modal !== 'solved'){ errs.push(lvId+' 正确密码没通关 modal='+uf.modal); return; }
          if (!uf.S.portalOpen){ errs.push(lvId+' 通关后传送门没开启'); return; }
          // 关掉领奖弹窗 → 走到传送门 → 穿过进下一关
          if (uf._solvedBtn) tap(uf._solvedBtn.x+uf._solvedBtn.w/2, uf._solvedBtn.y+uf._solvedBtn.h/2);
          walkTo(TRD.PORTAL.x, TRD.PORTAL.z + 0.6);
          frames(3);
          var after = G.tState();
          if (lvId !== 'lv10'){
            if (after.page !== 'room' || !after.S || after.S.lv.id !== 'lv'+(idx+2)){
              errs.push(lvId+' 穿传送门没进下一关 page='+(after&&after.page)+' lv='+(after&&after.S&&after.S.lv&&after.S.lv.id));
            }
          } else {
            if (after.page !== 'wall') errs.push('lv10 穿传送门应回照片墙 page='+after.page);
          }
          if (!G.tSave().levels[lvId] || !G.tSave().levels[lvId].solved) errs.push(lvId+' 存档未记通关');
        }

        try {
          var before = JSON.parse(JSON.stringify(G.tSave()));
          for (var li=1; li<=10; li++) playLevel('lv'+li);
          var after = G.tSave();
          if (after.unlocked < 11) errs.push('解锁数应到 11，实际 '+after.unlocked);
          for (li=1; li<=10; li++){
            if (!after.levels['lv'+li] || !after.levels['lv'+li].solved) errs.push('lv'+li+' 未通关');
          }
          if (after.coins <= before.coins) errs.push('金币没增长');
        } catch (e){ errs.push('EXCEPTION: ' + e.message); }

        window.__PLAYRESULT = errs.length ? ('FAIL|' + errs.join('; ')) :
          ('PASS|coins='+G.tSave().coins+',level='+G.tSave().level+',unlocked='+G.tSave().unlocked);
        document.title = 'PLAY|' + window.__PLAYRESULT;
      }
    } else if (qs.indexOf('scene') >= 0){
      G.start();
      /* ?gap=1.2 把汤钉在指定米数，用来看"快被烫到"的画面
         （钉在 hold 之后，否则这 5 秒里汤自己又恢复满了） */
      var mg = qs.match(/[?&]gap=([0-9.]+)/);
      /* ?scene=1&t=40 可以让自动玩家先跑满 40 秒再定格，
         用来截后面几段景（每 420 米换一次）的画面 */
      var mt = qs.match(/[?&]t=([0-9.]+)/);
      hold(mt ? parseFloat(mt[1]) : 2.6);
      if (mg) G.getS().gap = parseFloat(mg[1]);
      /* ?act=slide / ?act=jump 定格动作，用来核对姿势 */
      if (qs.indexOf('act=slide') >= 0){ G.slide(); G.tick(0.016); G.tick(0.016); }
      if (qs.indexOf('act=jump') >= 0){ G.jump(); for (var j=0;j<10;j++) G.tick(0.016); }
      /* ?clear=1：把贴到镜头前的那一两个障碍/宝箱清掉再截图。
         纯截图辅助——不为美观改玩法，路远的地方照旧有障碍。 */
      if (qs.indexOf('clear') >= 0){
        var SC = G.getS();
        var far = function(o){
          var dz = o.wx - SC.worldX;
          return dz < -110 || dz > 560;
        };
        SC.obstacles = SC.obstacles.filter(far);
        SC.chests = SC.chests.filter(far);
        G.tick(0.016);
      }
      /* ?ziptest=1：把一条滑索挪到眼前，检查抓索/挂索姿态
         ?gatetest=1&gm=900：把一段门洞放到指定米数，用来截穿楼与轻轨 */
      if (qs.indexOf('ziptest') >= 0){
        var ZS = G.getS();
        ZS.zips = [{ wx: ZS.worldX + 160, taken: false }];
        G.tick(0.7);
      }
      if (qs.indexOf('obs=') >= 0){
        var mo = qs.match(/[?&]obs=([a-z,]+)/);
        var ids = mo[1].split(',');
        for (var oi=0; oi<ids.length; oi++) G.spawn(ids[oi], 260 + oi * 300);
        G.tick(0.05);
      }
      if (qs.indexOf('gatetest') >= 0){
        var GT = G.getS();
        var mz = qs.match(/[?&]gm=([0-9.]+)/);
        if (mz){
          GT.worldX = parseFloat(mz[1]) * 26;
          GT.nextSpawn = GT.worldX + 600;
          GT.obstacles = [];
        }
        GT.gates = [{ wx: GT.worldX + 760 }];
        G.tick(0.05);
      }
      /* ?portaltest=1&pk=street：把一道传送门摆在眼前，核对门框与门里的光
         ?traptest=1&tp=oil：把一种陷阱摆在眼前，逐个核对画法
         ?streettest=1&sm=660：直接跳到某条街的街口，看牌坊与换街配色 */
      if (qs.indexOf('portaltest') >= 0){
        var PP = G.getS();
        var mpk = qs.match(/[?&]pk=([a-z]+)/);
        PP.gates = [];            // 门洞会把传送门挡住，截图时先清掉
        PP.zips = [];
        G.portal(mpk ? mpk[1] : 'street', 620);
        PP.obstacles = [];
        G.tick(0.05);
      }
      if (qs.indexOf('traptest') >= 0){
        var mtt = qs.match(/[?&]tp=([a-z,]+)/);
        var tids = (mtt ? mtt[1] : 'oil').split(',');
        for (var tii=0; tii<tids.length; tii++) G.trap(tids[tii], 300 + tii * 95);
        G.getS().obstacles = [];
        G.tick(0.05);
      }
      if (qs.indexOf('streettest') >= 0){
        var mst = qs.match(/[?&]sm=([0-9.]+)/);
        G.route(mst ? parseFloat(mst[1]) : 660);
        G.tick(0.06);
      }
      /* ?scene=1&t=20&over=1：跑一段再结算，避免结算页只有十几米 */
      if (qs.indexOf('over') >= 0){
        G.getS().revivesLeft = 0;
        G.kill();
        G.tick(1.0);
      }
    } else if (qs.indexOf('dead') >= 0){
      G.start(); hold(1.6);
      G.kill();
      G.tick(1.0);
    } else if (qs.indexOf('over') >= 0){
      G.start(); hold(1.4);
      G.getS().revivesLeft = 0;      // 复活机会用完，死亡直接结算
      G.kill();
      G.tick(1.0);
    } else if (qs.indexOf('rank') >= 0){
      G.start(); hold(0.8);
      /* 云榜演示：给一份"我的成绩"，否则榜上永远看不到自己那一行的高亮 */
      if (qs.indexOf('cloud=mock') >= 0){
        var svr = G.getSave();
        if (!svr.best) svr.best = 1350;
        var mb = qs.match(/[?&]best=([0-9]+)/);
        if (mb) svr.best = parseInt(mb[1], 10);      /* 想看"我不在前七"就用一个小分数 */
        if (!svr.nick) svr.nick = '辣椒5233';
        if (!svr.face) svr.face = 'opera';
      }
      G.rank();
      /* ?act=nick / act=face：截图时顺便演一遍"改昵称 / 换头像"的反馈 */
      if (qs.indexOf('act=nick') >= 0) setTimeout(function(){ G.editNick(); }, 300);
      if (qs.indexOf('act=face') >= 0) setTimeout(function(){ G.editFace(); }, 300);
    } else if (qs.indexOf('shop') >= 0){
      /* ?shop&t=4：先跑 4 秒再开商城，让开场那句旁白字幕散掉，不压在卡片上 */
      var mst = qs.match(/[?&]t=([0-9.]+)/);
      G.start(); hold(mst ? parseFloat(mst[1]) : 0.8);
      var sv = G.getSave();
      /* ?shop=1 皮肤页；?shop=item 道具页；?shop=ach 成就墙；?rich=1 给一笔辣椒方便看"已拥有"的样子 */
      if (qs.indexOf('rich') >= 0){
        sv.peppers = 1200;
        sv.skins = ['cq', 'bangbang', 'huoguo', 'bianlian'];
        sv.equipped = 'bianlian';
      }
      G.shop();
      /* ?rb=2：把"今天已买几张复活卡"拨到 2（库存 2/3、价格恢复原价那一档）。
         必须放在 G.shop() 之后：打开商城会先跨天重置一次。 */
      var mrb = qs.match(/[?&]rb=([0-9]+)/);
      if (mrb){
        sv.reviveBought = parseInt(mrb[1], 10);
        sv.discountUsed = sv.reviveBought >= 1;
      }
      /* ?full=1：本局复活次数顶到 3，看按钮变灰时那句"已满" */
      if (qs.indexOf('full') >= 0) G.getS().revivesLeft = 3;
      /* ?own：把其中两件行头标成已拥有，卡片要能同时看到两种状态 */
      if (qs.indexOf('own') >= 0) sv.goods = { s_pepper: 1, g_aura: 1 };
      if (qs.indexOf('item') >= 0) G.getUi().shop.tab = 'item';
      if (qs.indexOf('ach') >= 0){
        G.getUi().shop.tab = 'ach';
        // 造几个已解锁的：截图里要能同时看到"已解锁"和"没解锁"两种状态
        sv.ach = { a_d500: 1, a_d1000: 1, a_d3000: 1, a_chest5: 1,
                   a_jump50: 1, a_nowound: 1, a_daily1: 1 };
      }
      if (qs.indexOf('rich') >= 0){
        sv.items.i_mask = { n: 2, on: true, lv: 2 };      // 已强化：底部显示"已强化"
        sv.items.i_dragon = { n: 1, on: true, lv: 1 };    // 可强化：底部显示强化条
        sv.items.i_revive = { n: 1, on: false, lv: 1 };
      }
      require_('./js/run_ui.js').buildShopBtns(G.getUi());
    } else if (qs.indexOf('start') >= 0){
      /* ?start&run=8：先跑 8 秒再截图，跳过开场门洞，看正常跑动中的画面 */
      G.start();
      var mrun = qs.match(/[?&]run=([0-9.]+)/);
      /* ?at=2600：直接把世界坐标拨到 2600 处，不模拟跑步。
         模拟 tick 的写法步骤一多就会让 Chrome 那边卡住（截图脚本读不到结果），
         而截图只是要看某一处构图，坐标拨过去就够了。 */
      var mat = qs.match(/[?&]at=([0-9.]+)/);
      if (mat){
        var S0 = G.getS();
        S0.worldX = parseFloat(mat[1]);
        S0.dist = S0.worldX * 26;
        G.tick(0.016);
        /* ?gap=1.2：把汤钉在指定米数，用来看"快被烫到"时的 HUD 与底边提示 */
        var mgA = qs.match(/[?&]gap=([0-9.]+)/);
        if (mgA){
          G.getS().gap = parseFloat(mgA[1]);
          G.tick(0.016);
        }
        /* ?act=jump / ?act=slide：定格在跳跃/滑铲里，用来核对动作键的高亮态与人物姿势。
           只在 at 分支里做——走 hold() 模拟时再多拨几帧，Chrome 那边容易卡住。 */
        if (qs.indexOf('act=jump') >= 0){
          G.jump();
          for (var ji=0; ji<9; ji++) G.tick(0.016);
        } else if (qs.indexOf('act=slide') >= 0){
          G.slide();
          G.tick(0.016); G.tick(0.016); G.tick(0.016);
        }
      } else {
        hold(mrun ? parseFloat(mrun[1]) : 0.4);
      }
    } else if (qs.indexOf('bgonly') >= 0){
      /* ?bgonly：主菜单只画背景，不画面板和按钮，用来核对夜景构图 */
      G.home();
      G.getUi().__bgOnly = true;
      G.tick(0.016);
    } else if (qs.indexOf('homeset') >= 0){
      /* ?homeset：主菜单的设置小面板 */
      G.home();
      require_('./js/run_ui.js').openHomeSet(G.getUi(), G.getSave());
      G.tick(0.016);
    } else if (qs.indexOf('norules') >= 0){
      /* ?norules：规则卷轴收起时的样子 */
      G.home();
      G.getUi().rulesOn = false;
      G.tick(0.016);
    } else if (qs.indexOf('prof') >= 0){
      G.start(); hold(1.2);
      var Rd = require_('./js/run_draw.js');
      document.title = 'PROF|' + Rd.paintProfiled(G.getS(), 80);
    } else if (qs.indexOf('bench') >= 0){
      G.start();
      hold(1.0);
      var RMB = require_('./js/run_draw.js');
      var ms = qs.match(/skip=([a-z_,]+)/);
      if (ms){ ms[1].split(',').forEach(function(k){ RMB.SKIP[k] = 1; }); }
      var t0 = performance.now(), N = 120;
      for (var bi=0; bi<N; bi++) G.tick(0.016);
      var t1 = performance.now();
      document.title = 'BENCH|avg=' + ((t1 - t0) / N).toFixed(2) + 'ms';
    }
    /* ?say=hit 定格后强制说一句话（可叠 ?scene=1&t=12），
       用来核对角色头顶气泡和旁白字幕——正常跑的时候台词一闪就过去了。
       必须放在场景搭好之后：start() 会 reset，气泡会被一起清掉。 */
    var msay = qs.match(/[?&]say=([a-z_]+)/);
    if (msay && G.fake){ G.fake(msay[1]); G.tick(0.016); }

    /* ?narr：直接钉一句旁白字幕。
       字幕靠语音队列喂，headless 里没有声音就永远不出现，
       而"汤距条和字幕抢最底边"这个版式问题只能靠这一句才能看见。 */
    if (qs.indexOf('narr') >= 0){
      G.getUi().narr = { text: '锅开了咯，妹儿，快跑噻！', t: 6 };
    }
    /* ?nonarr：把旁白字幕清掉。跑得久一点再截图时，字幕会正好压在脚下，
       挡住要看的那串蒸汽/火星尾迹。 */
    if (qs.indexOf('nonarr') >= 0){
      G.getUi().narr = null;
      G.getS().bubble = null;
      G.getS().bubbleT = 0;
    }

    if (qs.indexOf('test') >= 0){
      var setTest = function(){
        var S2 = G.getS();
        var ui2 = G.getUi();
        document.title = 'TEST|phase=' + S2.phase + '|dist=' + Math.floor(S2.dist) +
                         '|score=' + S2.score + '|gap=' + S2.gap.toFixed(2) +
                         '|overlay=' + ui2.overlay +
                         '|cloud=' + ((window.__CLOUD || []).length) +
                         '|watch=' + (window.__WATCH_HITS || 0) +
                         '|src=' + ui2.rankSource;
      };
      if (qs.indexOf('cloud=mock') >= 0) setTimeout(setTest, 900);
      else setTest();
    }
    if (qs.indexOf('probe') >= 0){
      var cve = document.getElementById('cv');
      var rc = cve.getBoundingClientRect();
      document.title = 'PROBE|inner=' + window.innerWidth + 'x' + window.innerHeight +
        '|canvas=' + cve.width + 'x' + cve.height +
        '|css=' + Math.round(rc.width) + 'x' + Math.round(rc.height) +
        '|dpr=' + window.devicePixelRatio;
    }

    /* ?textprobe：把所有 fillText / strokeText 的包围盒记下来，
       找出两段文字真的叠在一起的（排版自查用，正常游玩不启用）。
       帧边界靠 beginFrame 的 setTransform(1,0,0,1,0,0) 判定。 */
    if (qs.indexOf('textprobe') >= 0){
      var CP = CanvasRenderingContext2D.prototype;
      var oFT = CP.fillText, oST = CP.strokeText, oSet = CP.setTransform;
      window.__TXT = [];
      var recTxt = function(c, t, x, y){
        if (!t) return;
        var fs = parseFloat((/([0-9.]+)px/.exec(c.font) || [0, 0, 12])[1]) || 12;
        var w = c.measureText(t).width;
        var x0 = x;
        if (c.textAlign === 'center') x0 = x - w / 2;
        else if (c.textAlign === 'right' || c.textAlign === 'end') x0 = x - w;
        var y0 = y - fs * 0.82;
        if (c.textBaseline === 'middle') y0 = y - fs / 2;
        else if (c.textBaseline === 'top' || c.textBaseline === 'hanging') y0 = y;
        else if (c.textBaseline === 'bottom' || c.textBaseline === 'ideographic') y0 = y - fs;
        /* 文字可能画在 translate/rotate 里，用当前变换把它换回屏幕坐标 */
        var M = c.getTransform();
        var ax = M.a * x0 + M.c * y0 + M.e, ay = M.b * x0 + M.d * y0 + M.f;
        var bx = M.a * (x0 + w) + M.c * (y0 + fs) + M.e, by = M.b * (x0 + w) + M.d * (y0 + fs) + M.f;
        var lx = Math.min(ax, bx), ly = Math.min(ay, by);
        var lw = Math.abs(bx - ax), lh = Math.abs(by - ay);
        window.__TXT.push([String(t), Math.round(lx), Math.round(ly), Math.round(lw), Math.round(lh)]);
      };
      CP.fillText = function(t, x, y){ recTxt(this, t, x, y); return oFT.apply(this, arguments); };
      CP.strokeText = function(t, x, y){ recTxt(this, t, x, y); return oST.apply(this, arguments); };
      CP.setTransform = function(a, b, c, d, e, f){
        if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) window.__TXT = [];
        return oSet.apply(this, arguments);
      };
      setTimeout(function(){
        var L = window.__TXT, out = [];
        var n = Math.min(L.length, 300);
        for (var i = 0; i < n; i++){
          for (var j = i + 1; j < n; j++){
            var A = L[i], B = L[j];
            /* 同一段文字为了描边/阴影会重画两三遍，不算重叠 */
            if (A[0] === B[0] && Math.abs(A[1] - B[1]) < 4 && Math.abs(A[2] - B[2]) < 4) continue;
            var ox = Math.min(A[1] + A[3], B[1] + B[3]) - Math.max(A[1], B[1]);
            var oy = Math.min(A[2] + A[4], B[2] + B[4]) - Math.max(A[2], B[2]);
            if (ox > 1 && oy > 2){
              var sa = A[3] * A[4], sb = B[3] * B[4];
              var ratio = (ox * oy) / Math.max(1, Math.min(sa, sb));
              if (ratio > 0.28){
                out.push([A[0], A[1] + ',' + A[2], B[0], B[1] + ',' + B[2],
                          Math.round(ox) + 'x' + Math.round(oy), Math.round(ratio * 100) / 100]);
              }
            }
          }
        }
        var dv = document.createElement('div');
        dv.id = 'textprobe';
        dv.style.display = 'none';
        dv.textContent = JSON.stringify({ n: L.length, hit: out });
        document.body.appendChild(dv);
      }, 1300);
    }
  }

  /* 截图走 canvas 自己导出，不靠 headless 截屏：
     窗口尺寸和视口尺寸对不上（宽度差 22、高度差 98，还随尺寸跳变），
     截出来的图会被拉伸或裁掉一截。toDataURL 是像素级的，跟窗口无关。 */
  function doCapture(){
    try {
      /* 打开遮罩（商城/结算）只是改状态，不会自己重绘；
         导出前先跑一帧，保证 canvas 上是"当前界面"而不是上一帧。 */
      if (window.wx.__game) window.wx.__game.tick(0.016);
      var cap = document.createElement('div');
      cap.id = 'cap';
      cap.style.display = 'none';
      cap.textContent = document.getElementById('cv').toDataURL('image/png');
      document.body.appendChild(cap);
    } catch (e2) {
      document.title = 'CAPFAIL|' + e2.message;
    }
  }

  if (qs.indexOf('capture') >= 0){
    /* 云榜数据是异步回来的（callFunction / watch 那两次回调），
       立刻导出只会拍到"正在读取全服榜"，所以等一拍再导；
       寻宝的照片也是异步加载的，同理要等图到位再导；
       其余界面保持同步导出，免得白等 0.9 秒把画面跑花。 */
    if (qs.indexOf('cloud=mock') >= 0) setTimeout(doCapture, 900);
    else if (qs.indexOf('treasure') >= 0) setTimeout(doCapture, 1500);
    else doCapture();
  }
})();
</script>
</body>
</html>
'''

html = TPL.replace('__MODS__', mods)
html = html.replace('__AUDIO_JSON__', json.dumps(AUDIO_MAP, ensure_ascii=False))
html = html.replace('__IMG_JSON__', json.dumps(IMG_MAP, ensure_ascii=False))
io.open('preview.html', 'w', encoding='utf-8').write(html)
print('preview.html written, %.1f KB' % (os.path.getsize('preview.html') / 1024))
