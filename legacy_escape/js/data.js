/* ============================================================
 * data.js —— 关卡数据（纯数据，无平台依赖）
 * ============================================================ */

var FLOORS = [
  {n:1,  name:'临江路 · 江边', tag:'1楼', scene:'river'},
  {n:2,  name:'老街小吃',      scene:'food'},
  {n:3,  name:'夜市摊',        scene:'night'},
  {n:4,  name:'轻轨连廊',      tag:'1楼', scene:'rail'},
  {n:5,  name:'观景平台',      scene:'view'},
  {n:6,  name:'老茶馆',        scene:'tea'},
  {n:7,  name:'江景客栈',      scene:'inn'},
  {n:8,  name:'民俗街',        scene:'market'},
  {n:9,  name:'外廊阳台',      scene:'balcony'},
  {n:10, name:'电梯机房',      scene:'machine'},
  {n:11, name:'沧白路 · 顶楼', tag:'1楼', scene:'road'}
];

var GUEST_DEFS = [
  {id:'a', name:'游客 小陈', color:'#C0492B', from:1, kind:'tourist', seed:0.4,
   quote:'师傅，我去 1 楼，我要坐轻轨。',
   belief:[1,4,11], truth:4,
   follow:'我说的 1 楼是轻轨站那层，出站就能坐车那种。',
   teach:'哎等一下，这儿是江边！我说的 1 楼是能坐轻轨那层。',
   mutter:['轻轨站到底在哪层哦…','我导航上显示的是一楼啊。']},
  {id:'b', name:'王孃孃', color:'#7A6FBF', from:11, kind:'niang', seed:1.9,
   quote:'我到 1 楼，去江边坐船。',
   belief:[1,4,11], truth:1,
   follow:'我在这楼住了三十年，1 楼当然是最下面江边那层咯。',
   teach:'哎哟，江边在最底下嘛，这儿哪来的船哦。',
   mutter:['师傅快点嘛，我灶上还烧起水的。','这个电梯慢得很哦。']},
  {id:'c', name:'外卖 小刘', color:'#1D7A66', from:6, kind:'courier', seed:3.1,
   quote:'1 楼，送到沧白路那个 1 楼。',
   belief:[1,11], truth:11,
   follow:'单子上写起的：沧白路 1 号 1 楼。',
   teach:'师傅，沧白路是顶上那条马路，1 楼在 11 楼上头。',
   mutter:['单子要超时了，我真的要遭。','还有几分钟哦师傅…']},
  {id:'d', name:'摄影师 老李', color:'#3B7EA8', from:1, kind:'tourist', seed:4.6,
   quote:'我去能看江的那层，拍夜景。',
   belief:[1,5,9], truth:9,
   follow:'我要拍索道过江，位置得高，但别顶楼那层。',
   teach:'这儿太矮了，索道过江拍不到。',
   mutter:['今晚雾大，不晓得拍得到不。','索道几点收班来着…']},
  {id:'e', name:'学生 小周', color:'#B98418', from:9, kind:'student', seed:5.8,
   quote:'我去 1 楼，我同学说他就在 1 楼。',
   belief:[1,4,11], truth:11,
   follow:'他发的照片上有个牌子，写着「11F 沧白路」。',
   teach:'我同学发的照片上写着 11F，不是这儿啊。',
   mutter:['我同学说他在 1 楼等我…哪个 1 楼嘛。','他到底在哪层哦。']}
];

var CAP = 3;
var TOTAL_TIME = 180;
var PATIENCE = 55;

var PRAISE = [
  '要得，师傅你懂行！',
  '就是这个 1 楼，谢谢咯！',
  '巴适，你比导航靠谱。',
  '算你懂山城，给你点个赞。'
];

var COMPLAIN = [
  '你个憨包！这是 {f}F，我说的 1 楼不是这个！',
  '哎哟，你把我送到哪点来了嘛，我走都走不回去。',
  '这是 {f}F 啊师傅，我说的是 1 楼……算了算了。'
];

module.exports = {
  FLOORS: FLOORS,
  GUEST_DEFS: GUEST_DEFS,
  CAP: CAP,
  TOTAL_TIME: TOTAL_TIME,
  PATIENCE: PATIENCE,
  PRAISE: PRAISE,
  COMPLAIN: COMPLAIN
};
