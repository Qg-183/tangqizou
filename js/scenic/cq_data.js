/* ============================================================
 * cq_data.js —— 《畅游重庆》数据层（纯数据，不依赖渲染）
 *
 * 一条山城步道串起 10 个重庆真实地区。玩家第一人称沿街慢跑，
 * 两侧的写实街景照片随前进缓缓移动，靠近某地区就打卡介绍。
 * 每个地区一张写实贴图 + 一段重庆话介绍 + 一条冷知识。
 *
 * 所有文字用重庆话书面语，和主跑酷的语音风格一致。
 * 贴图路径 jpg 存 js/scenic/img/，真机打包、预览内联。
 * ============================================================ */

/* ---------------- 十个重庆地区 ----------------
 * id      唯一标识，同时对应贴图文件名 <id>.jpg
 * name    地区名（打卡标题）
 * sub     一句话定位（HUD 顶部小字）
 * side    打卡点在街道哪一侧：-1 左 / 1 右
 * intro   打卡介绍正文（重庆话）
 * fact    冷知识，突出文化科普定位
 * voice   打卡时播放的现有语音 id（复用跑酷语音，见 voice_data.js）
 * img     贴图路径
 */
var AREAS = [
  {
    id:'chaotianmen', name:'朝天门', sub:'两江交汇 · 重庆的起点', side:-1,
    intro:'朝天门，长江和嘉陵江碰头的地方。早年下重庆，就要从这里上岸。',
    fact:'两江在这里清浑分明，看起像一口鸳鸯锅，是重庆"两江夜游"的开船处。',
    voice:'km3', img:'js/scenic/img/chaotianmen.jpg'
  },
  {
    id:'laifushi', name:'来福士', sub:'水晶连廊 · 站起两江头上', side:1,
    intro:'来福士，几栋高楼顶上横起一座桥。站上去，脚下就是两江。',
    fact:'顶部"水晶连廊"横跨 4 座塔楼，离地约 250 米，可以 270 度俯瞰朝天门。',
    voice:'chest5', img:'js/scenic/img/laifushi.jpg'
  },
  {
    id:'jiefangbei', name:'解放碑', sub:'渝中半岛 · 重庆的心头肉', side:1,
    intro:'解放碑，重庆人的心头肉。早年间围着它逛一圈，就算进城了。',
    fact:'它是全国第一座抗战胜利纪念碑，1950 年改名"人民解放纪念碑"。',
    voice:'land_hint', img:'js/scenic/img/jiefangbei.jpg'
  },
  {
    id:'shibati', name:'十八梯', sub:'山城梯坎 · 老重庆的烟火', side:-1,
    intro:'十八梯，一层一层的梯坎。老重庆的烟火气，全藏在这坡坡坎坎里头。',
    fact:'因从山顶到江边落差约 40 米、曾有十八级大台阶得名，是山城步道的缩影。',
    voice:'street', img:'js/scenic/img/shibati.jpg'
  },
  {
    id:'suodao', name:'长江索道', sub:'空中走廊 · 一根钢索跨江', side:-1,
    intro:'长江索道，一根钢索跨过江。早前上班全靠它，现在排队拍照。',
    fact:'1987 年运营，曾是长江上唯一的空中走廊，被喊作"空中走廊"。',
    voice:'zip', img:'js/scenic/img/suodao.jpg'
  },
  {
    id:'hongyadong', name:'洪崖洞', sub:'吊脚楼 · 崖壁上的千与千寻', side:1,
    intro:'洪崖洞！晚上灯一开，一层一层像吊在崖壁上的千与千寻。',
    fact:'11 层吊脚楼依崖而建，高差 70 多米，是重庆"立体城市"的活样本。',
    voice:'best', img:'js/scenic/img/hongyadong.jpg'
  },
  {
    id:'liziba', name:'李子坝穿楼', sub:'轻轨穿楼 · 8D 名场面', side:1,
    intro:'快看！轻轨从楼头中间穿过去，外地人看了都要愣一下。',
    fact:'轨道 2 号线李子坝站，楼是先把轨道修好再围着盖的，不是硬穿。',
    voice:'portal_street', img:'js/scenic/img/liziba.jpg'
  },
  {
    id:'cikou', name:'磁器口', sub:'古镇老街 · 麻花飘香', side:-1,
    intro:'磁器口，青石板老街。一条街走到底，手上总要提包麻花。',
    fact:'古镇始于宋代，因盛产和转运瓷器得名，是重庆保存最好的老街之一。',
    voice:'over_high', img:'js/scenic/img/cikou.jpg'
  },
  {
    id:'huangjueping', name:'黄桷坪涂鸦街', sub:'艺术街区 · 房子穿花衣裳', side:1,
    intro:'黄桷坪，整条街的墙都是画的，房子都穿起花衣裳。',
    fact:'2007 年由艺术家罗中立带队打造，全长约 1.25 公里，是全球最大涂鸦街。',
    voice:'portal_short', img:'js/scenic/img/huangjueping.jpg'
  },
  {
    id:'nanshan', name:'南山一棵树', sub:'观景制高点 · 满城灯火', side:-1,
    intro:'南山一棵树，看夜景的制高点。整座重庆摊在脚底下，巴适。',
    fact:'观景台因一棵黄桷树得名，能 360 度俯瞰渝中半岛两江夜景。',
    voice:'km5', img:'js/scenic/img/nanshan.jpg'
  }
];

/* ---------------- 玩法参数 ---------------- */
var CFG = {
  WALK_SPEED: 22,        // 自动前进速度（世界单位/秒）
  RUN_SPEED: 38,         // 按住加速
  LATERAL: 24,           // 左右横移速度
  LANE_X: [-6, 0, 6],    // 三条纵向带，靠近打卡点那侧才打卡
  CHECK_RADIUS: 14,      // 打卡的纵向距离阈值
  CHECK_SIDE: 5,         // 打卡的横向距离阈值
  SEGMENT: 150,          // 每个地区的间隔距离
  ROAD_HALF: 13,         // 路面半宽
  CARD_TIME: 4.5,        // 底部介绍条停留秒数
  IMG_FADE: 1.2          // 地区贴图交叉淡入秒数
};

/* 直接按 AREAS 顺序排，并把 z 算好：
 * 场景生成与打卡判定共用同一份坐标，避免两处各算一遍对不上。 */
function order(){
  var out = [], i;
  for (i=0;i<AREAS.length;i++) out.push(AREAS[i]);
  // 地区 i 的路段是 [i*SEGMENT, (i+1)*SEGMENT)，打卡点摆在中点。
  // 这样地标牌出现时，背景正好是同一个地区（不能错到下一个地区去）。
  for (i=0;i<out.length;i++) out[i].z = (i + 0.5) * CFG.SEGMENT;
  return out;
}

function areaIndex(id){
  for (var i=0;i<AREAS.length;i++) if (AREAS[i].id === id) return i;
  return 0;
}

module.exports = {
  AREAS: AREAS,
  LANDMARKS: order(),   // 兼容旧字段名
  CFG: CFG,
  order: order,
  areaIndex: areaIndex
};
