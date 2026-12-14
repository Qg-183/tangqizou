/* ============================================================
 * run_data.js —— 跑酷数据表（纯数据，无平台依赖，可在 node 里直接测）
 *
 * 地标段 / 障碍 / 道具 / 复活题库 / 方言台词
 * ============================================================ */

/* ---------------- 路线：一条街 ----------------
 * 一条跑道跑到底会腻，所以把跑道切成「街」：每条街 600 米，跑到街界就换景。
 * 前 8 条是手工做的地标街；第 9 条往后由地名词库组合生成，调色在主色上做明暗偏移。
 *
 * 为什么是"生成"而不是"再写 200 条"：
 *   距离没有上限，玩家可以一直跑。用手写表就一定要么写到头（跑完没路），
 *   要么取模循环（跑两圈就认出重复）。生成器用 idx 做种子，
 *   跑到第 300 条街也照样有名字、有颜色，永远不会"没有下一段"。
 *
 * KEEP = 24 是缓存圈数：生成街的对象与渐变按 24 条一循环复用，
 * 内存是常数，而视觉上一条街要跑 14 公里才会遇到同一条。
 */
var ROUTE = {
  LEN: 600,            // 一条街多长（米）
  KEEP: 24,            // 生成街缓存条数（内存上限，与"能不能继续跑"无关）
  NAME_A: ['白象','储奇','鲁祖','望龙','金紫','石板','化龙','打铜','棉花','领事','月台','枣子','双溪','海棠','黄荆','枇杷'],
  NAME_B: ['街','巷','坡','坎','坝','湾','堡','坪','坊','道']
};

var ZONES = [
  { id:'hongya',  base:'hongya',  tone:0, name:'洪崖洞', sub:'吊脚楼',   sky:['#1B2A3A','#3A4A5C'], wall:'#6B4A32' },
  { id:'jiefang', base:'jiefang', tone:0, name:'解放碑', sub:'十字金街', sky:['#243040','#5A6470'], wall:'#7C7A72' },
  { id:'liziba',  base:'liziba',  tone:0, name:'李子坝', sub:'轻轨穿楼', sky:['#2C3644','#6E7A86'], wall:'#8A8378' },
  { id:'shibati', base:'shibati', tone:0, name:'十八梯', sub:'老城石阶', sky:['#3A2E26','#6A5544'], wall:'#8B7355' },
  { id:'chaotian',base:'chaotian',tone:0, name:'朝天门', sub:'两江交汇', sky:['#1E2E38','#4E6A72'], wall:'#6E7C80' },
  { id:'huangjue',base:'huangjue',tone:0, name:'黄桷坪', sub:'涂鸦一条街', sky:['#2E2A3E','#6A5A78'], wall:'#7A6A88' },
  { id:'ciqikou', base:'ciqikou', tone:0, name:'磁器口', sub:'古镇码头', sky:['#3A2E22','#7E6440'], wall:'#9A8058' },
  { id:'xihao',   base:'xihao',   tone:0, name:'下浩里', sub:'南岸老街', sky:['#1E2A30','#4A6470'], wall:'#6E7A6A' }
];

var ZONE_LEN = ROUTE.LEN;      // 老名字，留给还没改的调用点

/* 在主色上做明暗偏移：tone ∈ [-1, 1]，负偏暗、正偏亮，顺带一点冷暖 */
function toneHex(hex, k){
  if (!k) return hex;
  var r = parseInt(hex.substr(1, 2), 16);
  var g = parseInt(hex.substr(3, 2), 16);
  var b = parseInt(hex.substr(5, 2), 16);
  var m = 1 + k * 0.34;
  function p(v){
    v = Math.max(0, Math.min(255, Math.round(v)));
    var s = v.toString(16);
    return s.length < 2 ? '0' + s : s;
  }
  return '#' + p(r * m + k * 10) + p(g * m + k * 3) + p(b * m - k * 12);
}

var ROUTE_CACHE = {};

function routeOf(idx){
  idx = Math.max(0, Math.floor(idx || 0));
  if (idx < ZONES.length) return ZONES[idx];
  var k = idx % ROUTE.KEEP;
  if (ROUTE_CACHE[k]) return ROUTE_CACHE[k];
  var b = ZONES[k % ZONES.length];
  // 五档明暗：(1..5)/3-1 → -0.67 … 0.67，不至于调成另一条街
  var tone = (((k * 3) % 5) + 1) / 3 - 1;
  /* 名字用 16×10 的组合表取第 pair 个。乘 37 再取模是为了让相邻的街
   * 落在表的两头——直接 k%16 会让第 9、10 条街撞成同一个名字。 */
  var pair = (k * 37) % (ROUTE.NAME_A.length * ROUTE.NAME_B.length);
  var ai = pair % ROUTE.NAME_A.length;
  var bi = Math.floor(pair / ROUTE.NAME_A.length) % ROUTE.NAME_B.length;
  var r = {
    id: 'r' + k,
    base: b.id,
    tone: tone,
    name: ROUTE.NAME_A[ai] + ROUTE.NAME_B[bi],
    sub: '第 ' + (idx + 1) + ' 条街',
    sky: [toneHex(b.sky[0], tone), toneHex(b.sky[1], tone)],
    wall: toneHex(b.wall, tone)
  };
  ROUTE_CACHE[k] = r;
  return r;
}

function routeAt(m){
  return routeOf(Math.floor(Math.max(0, m) / ROUTE.LEN));
}

/* 汤距（米）→ 汤面在屏幕上的顶部 y（背后视角：汤从镜头身后、也就是屏幕下缘追上来）。
 * 满槽（gap = GAP_MAX）时汤面在屏幕外底缘之下，看不见；
 * 汤逼近（gap → 0）时汤面涨到屏幕中上部，把人下半截都泡进去。
 * 不做线性出画：满槽时汤已经退出屏幕，玩家会忘了后面还有锅，
 * 所以用一条略微内收的曲线，让"危险始终在场"。 */
function soupY(gap){
  var k = 1 - Math.max(0, Math.min(1, gap / PHYS.GAP_MAX));   // 0 安全 → 1 被烫
  var far = PHYS.H + 100;       // 安全：完全退出屏幕
  var near = PHYS.GY - 60;      // 被烫：涨到大腿（再高就把角色吞掉，看不见自己没法玩）
  // 线性而不是平方：0.9 米这种"马上要死"的时候，汤必须已经明显压上来
  return far - k * (far - near);
}

/* 老入口：所有绘制代码都按"米"问一句这里是哪一段景。
 * 现在它返回的是一条街——接口不变，内容从 5 段循环变成了无限条。 */
function zoneAt(m){ return routeAt(m); }

/* ---------------- 障碍 ----------------
 * w:  纵深——障碍沿跑道方向的长度（伪 3D 里它扫过玩家的那段时间都在判定）
 * h:  障碍高度
 * base: 悬空障碍的净空（底下能钻过去的高度）
 * need: 'jump' 跳过去 / 'slide' 滑铲钻过去
 * 判定高度分三档，玩家看一眼就知道该做什么：
 *   贴地矮坎（h ≤ 92）    —— 单跳就能过（单跳脚底顶点 ≈ 167）。
 *   高架横梁（base 90-96）—— 必须滑铲。净空 90 上下、滑铲高 56，
 *     底下留出 34px 以上的余量，"弯腰能钻过去"是看得见的；
 *     梁顶画到 142-150、立柱直通梁顶，比单跳顶点还高——想跳必撞。
 *   超高障碍（h ≥ 200）   —— 单跳顶点 167 够不着，必须空中再点一次
 *     二段跳（顶点 ≈ 294）。宽只有 72-86，滞空窗口是算过的。
 * 近景提示符号（run_draw.js）会把这三档直接标在障碍头顶：
 * 单箭头=跳、双箭头=连跳、下箭头=滑铲。
 */
var OBSTACLES = [
  { id:'step',     need:'jump',  base:0,  h:46,  w:96,  tier:1 },
  { id:'tripod',   need:'jump',  base:0,  h:58,  w:72,  tier:1 },
  { id:'tricycle', need:'jump',  base:0,  h:52,  w:60,  tier:1 },
  { id:'pot',      need:'jump',  base:0,  h:70,  w:120, tier:2 },
  { id:'cart',     need:'jump',  base:0,  h:62,  w:96,  tier:2 },
  { id:'barrel',   need:'jump',  base:0,  h:76,  w:76,  tier:2 },
  { id:'stall',    need:'jump',  base:0,  h:66,  w:120, tier:2 },
  { id:'bangbang', need:'jump',  base:0,  h:88,  w:84,  tier:3 },
  { id:'truck',    need:'jump',  base:0,  h:92,  w:170, tier:3 },
  { id:'longstairs', need:'jump', base:0,  h:210, w:56,  tier:3, tall:1 },
  { id:'rockpile',   need:'jump', base:0,  h:200, w:64,  tier:3, tall:1 },
  { id:'pole',     need:'slide', base:88, h:176, w:110, tier:2 },
  { id:'banner',   need:'slide', base:88, h:182, w:190, tier:2 },
  { id:'train',    need:'slide', base:86, h:190, w:230, tier:3 }
];

/* ---------------- 道具（全部取材重庆地方文化） ---------------- */
var ITEMS = [
  { id:'mask',   name:'变脸面具', from:'川剧',     h:150, rare:0.16,
    desc:'5 秒不受伤' },
  { id:'dragon', name:'铜梁龙灯', from:'铜梁龙舞', h:120, rare:0.14,
    desc:'3 秒冲刺撞碎障碍' },
  { id:'silk',   name:'蜀绣飘带', from:'蜀绣',     h:170, rare:0.14,
    desc:'汤退 2 米' },
  { id:'tripe',  name:'毛肚',     from:'火锅',     h:96,  rare:0.20,
    desc:'汤立刻退 2.4 米' },
  { id:'print',  name:'綦江版画', from:'綦江版画', h:168, rare:0.18,
    desc:'8 秒得分翻倍' }
];

/* ---------------- 物理（伪 3D 背后视角，横屏 16:9） ----------------
 * 跑者背对镜头沿跑道向"屏幕里面"跑，火锅红汤从身后（屏幕下缘）追。
 * 逻辑画布 960×540，在微信里按窗口等比缩放，两端不足处留黑边。
 * 透视：scale(z) = CAM_F / (CAM_F + z)，z 是跑道前方距离。
 */
var PHYS = {
  W: 960, H: 540,
  CAM_F: 460,         // 焦距：z=0 处 scale=1，越远越小
  HORIZON: 172,       // 地平线 y（路面与天空的交界）
  GY: 500,            // 玩家脚下（z=0）的地面 y，也是跳跃物理的地面
  ROAD_HALF: 245,     // 路面在 z=0 处的半宽（横屏下铺满下半屏才像一条街）
  AHEAD: 2400,        // 生成/绘制的最远距离
  P_W: 34,            // 玩家碰撞宽（横向上没跑道可躲，只用于拾取半径）
  P_H: 108,           // 玩家站立高
  P_SLIDE_H: 56,      // 滑铲高
  GRAV: 2450,
  JUMP_V: -905,
  JUMP2_V: -790,
  SPEED0: 330,        // 起始跑速 px/s（沿跑道）
  SPEED_MAX: 720,     // 常规段速度上限（距离驱动还能再涨，见 DIFF）
  SPEED_HARD: 880,    // 无限模式的硬顶：再快反应时间就不够了
  SPEED_RAMP: 13,     // 每秒加速
  GAP_MAX: 6.2,       // 汤最多退到几米（米）
  M_PER_PX: 1 / 26,   // 26px = 1 米（距离换算）
  HIT_SLOW: 0.62,     // 撞一次减速持续时间
  HIT_NEAR: 1.15,     // 撞一次汤直接逼近多少米
  SLIDE_T: 0.62       // 滑铲持续
};

/* ---------------- 无限难度 ----------------
 * 距离没有终点，难度也不能到顶就躺平。三条曲线都写成距离的函数：
 *   速度：常规 ramp 到 SPEED_MAX 后，每 1000 米再 +18，直到 SPEED_HARD。
 *         880px/s 时障碍从出现到贴脸只剩 0.9 秒左右，这是人类反应的边界。
 *   密度：生成间隔从 0.80–1.16s 收紧到 0.76–0.92s。
 *         **下限不能再低**——跳跃滞空就有 0.74 秒，间隔压到它以下，
 *         连续两个要跳的障碍就是必死，那是物理死局不是难度。
 *   构成：tier3（棒棒军/车厢这类大障碍）的权重随距离缓慢放开。
 */
var DIFF = {
  SPEED_PER_1000M: 18,   // SPEED_MAX 之后每千米的加速
  SEC_BASE0: 0.80,       // 生成间隔基准（秒）
  SEC_BASE_MIN: 0.76,    // 必须大于跳跃滞空 0.74s
  SEC_RAND0: 0.36,       // 生成间隔随机幅度
  SEC_RAND_MIN: 0.16,
  TIER3_DIST: 2600,      // 距离超过这个数之后 tier3 满权重
  MILESTONE: 500,        // 每跑 500 米弹一次里程碑
  MILESTONE_CHILI: 5     // 里程碑奖励的辣椒
};

/* ---------------- 辣椒经济与宝箱 ----------------
 * 辣椒是唯一货币，但**不直接摆在跑道上**——跑道上是宝箱，
 * 开箱随机出辣椒（小额、纯钱）或道具（要跳的高箱才开）。
 * 收入标定：每 1000 米约 17 组箱，期望 55 币上下（与旧版"撒辣椒"持平），
 * 里程碑每 500 米再 +5；最便宜的皮肤 150 币 ≈ 新手五六局，有奔头又不至于白送。
 * 低箱贴地跑过就开，只出币；高箱悬浮 HIGH_HY，必须跳——
 * 回汤的道具（蜀绣/毛肚）只在高箱里，直着跑白拿不到，"不操作必死"的底线不破。
 */
var CHEST = {
  SPAWN_GAP0: 1180,      // 出箱节奏：相邻两组的基准间距（px）
  SPAWN_RAND: 520,       // 间距随机幅度
  HIGH_HY: 150,          // 高箱悬浮的离地高度（跑着 pc=54 够不着，真跳起来才开得到）
  LOW: [                 // 低箱掉落：全是辣椒，1-4 枚
    { k:'coin', n:1, w:36 },
    { k:'coin', n:2, w:36 },
    { k:'coin', n:3, w:20 },
    { k:'coin', n:4, w:8 }
  ],
  HIGH: [                // 高箱掉落：道具为主，也可能是大额辣椒
    { k:'item', w:45 },
    { k:'coin', n:5, w:33 },
    { k:'coin', n:10, w:22 }
  ],
  PATTERNS: [            // 每组出什么：两低 / 一低 / 一高
    { n:2, high:false, w:45 },
    { n:1, high:false, w:30 },
    { n:1, high:true,  w:25 }
  ]
};

/* ---------------- 滑索「过江龙」 ----------------
 * 跑道上每隔一段架一条索道：跑到起点自动抓住，滑完整条再落地。
 * 索上是纯粹的爽——速度 ×1.55、脚下所有障碍作废、汤还在回，
 * 唯一的操作是"滑铲可以提前松手落地"。组队模式不生成（队友不会用索）。
 * 挂索高度必须高于最高障碍顶（车厢 base82+梁52=134），否则脚会穿模。
 */
var ZIP = {
  FIRST: 2400,        // 第一条索的位置（世界 px）
  GAP0: 5200,         // 两条索之间的基准间距（约 200 米一条，惊喜而非常态）
  GAP_RAND: 2600,     // 间距随机幅度
  LEN: 950,           // 索道长度（px）
  HY: 150,            // 挂索后脚底离地高度（> 134 才不穿模；150 正好让手够到缆）
  SPEED: 1.55,        // 索上速度倍率
  GRAB_R: 40,         // 抓取判定半径（前后）
  RESTORE: 1.2        // 索上汤恢复速率加成（米/秒）
};

/* ---------------- 穿楼门洞 ----------------
 * 每 2 千多米横跨整条路压过来一栋"骑在马路上"的建筑，路从它肚子里穿过。
 * 纯装饰无判定——它的作用是打断"永远同一条街"的单调感：
 * 李子坝段门洞里还有一列轻轨横穿楼体，跑近了正好看见它从头顶轰过去。
 */
var GATE = {
  FIRST: 1500,
  GAP0: 2200,
  GAP_RAND: 1400,
  W: 340             // 门洞纵深
};

/* ---------------- 传送门 ----------------
 * 跑道上立一道门框，跑过去就被送出去一段——这是"路线有很多条"真正落地的地方：
 *   换街门（street）：街口就在前头 260 米以内时，直接把你放到下一条街的街口。
 *   近道门（short） ：往前跳 90–160 米，连带跳过这一段的路障，汤退一步。
 * 两种门都只出现一个、都标着去处，不存在"选错了"——背后视角本来就没法选。
 *
 * 门距必须远大于跳跃距离，否则玩家"跑一半跳一半"，里程数字会变成笑话：
 * 初版 3600px 一道门（约 138 米一跳 125 米），长跑测出来 75% 的里程是跳出来的。
 * 现在一道门平均间隔 520 米，跳 90–160 米，跳出来的比例约两成——是奖励，不是常态。
 *
 * 传送最怕的是"落地撞墙"：所以落点前方 CLEAR_AHEAD 以内全部清空、
 * 所有生成游标推到落点之后，宁可空一小段，也不能让人一出场就贴在障碍上。
 */
var PORTAL = {
  FIRST: 6000,         // 第一道门（px，约 230 米）
  GAP0: 14000,         // 门与门的基准间距（约 540 米，跑二十来秒才遇一道）
  GAP_RAND: 6000,
  W: 110,              // 门框纵深（px）
  TRIGGER: 44,         // 穿过判定的前后半宽
  SHORT_MIN: 90,       // 近道门跳过多少米
  SHORT_MAX: 160,
  STREET_MIN: 150,     // 换街门没赶上街口时，退化成一次更远的近道
  STREET_MAX: 230,
  BOUND_CAP: 260,      // 距街口在这个范围内才值得"换街"
  GAP_GIVE: 0.5,       // 穿门后汤退多少米（原来 1.1：躺平玩家直跑撞进门也能白嫖，
                       //  实测把"完全不操作"的死亡中位数从 16 秒推到 52 秒；
                       //  奖励减半后主动穿门依然划算，躺平不再形成不死平衡）
  DOUBLE: 8,           // 换街门的双倍分时长（秒）
  CLEAR_AHEAD: 950,    // 落点前方清空多少 px
  INVULN: 0.7          // 落地短暂无敌，防止"刚出来就被门后的东西撞"
};

/* 一道门会把玩家送到哪：纯函数，给定里程、门型和一次掷骰就能算出来。
 * 绘制层要拿它写门楣上的字，逻辑层要拿它做传送——两边必须算出同一个答案，
 * 所以这段不能各写一份。 */
function portalPlan(dist, kind, roll){
  var nextM = (Math.floor(Math.max(0, dist) / ROUTE.LEN) + 1) * ROUTE.LEN;
  var toBound = nextM - dist;
  if (kind === 'street' && toBound <= PORTAL.BOUND_CAP && toBound > 20){
    return { m: toBound + 6, kind:'street', toM: nextM + 6,
             name: routeAt(nextM + 6).name, route: routeAt(nextM + 6) };
  }
  var lo = (kind === 'street') ? PORTAL.STREET_MIN : PORTAL.SHORT_MIN;
  var hi = (kind === 'street') ? PORTAL.STREET_MAX : PORTAL.SHORT_MAX;
  var m = lo + (roll || 0) * (hi - lo);
  var toM = dist + m;
  return { m: m, kind:'short', toM: toM, name: routeAt(toM).name, route: routeAt(toM) };
}

/* ---------------- 陷阱 ----------------
 * 陷阱和障碍的区别不在几何，在代价：
 *   障碍撞了只是扣汤；陷阱撞了是给你挂一个状态，让你在接下来两三秒里更难受。
 * 判定仍然只有"跳过去 / 铲过去"两种，操作不变，但要重新判断值不值得硬吃。
 *
 *   oil   油污   —— 后厨泔水桶洒的，踩上去打滑：减速到 40%，持续 1.5 秒
 *   nail  钉板   —— 工地散落的模板带钉，扎脚：汤直接近 0.85 米
 *   hole  塌陷坑 —— 路面塌了一块，掉进去：汤近 2.2 米 + 减速（最痛的一种）
 *   press 落锤   —— 打桩机横梁，必须滑铲：被砸中会晕 0.7 秒，期间按不动
 */
var TRAPS = [
  { id:'oil',   name:'油污',   need:'jump',  base:0,  h:34,  w:210, tier:1,
    slowT:1.5, slowK:0.40, gap:0,    stun:0,   msg:'脚底抹油，稳不住！' },
  { id:'nail',  name:'钉板',   need:'jump',  base:0,  h:40,  w:150, tier:2,
    slowT:0,   slowK:1,    gap:0.85, stun:0,   msg:'扎到脚杆了！' },
  { id:'hole',  name:'塌陷坑', need:'jump',  base:0,  h:52,  w:230, tier:3,
    slowT:0.9, slowK:0.55, gap:2.2,  stun:0,   msg:'路面塌了，掉进去了！' },
  { id:'press', name:'落锤',   need:'slide', base:88, h:120, w:180, tier:2,
    slowT:0.7, slowK:1,    gap:1.1,  stun:0.5, msg:'遭砸了一锤，眼前发黑' }
];

var TRAP = {
  RATE: 0.26,          // 生成时有多大比例是陷阱（走的是同一个生成游标）
  FIRST_M: 40          // 前 40 米不出陷阱，先让玩家熟悉基础障碍
};

var ECON = {
  SKINS_SAVE_KEY: 'tangqizou_save_v2',
  OLD_BEST_KEY: 'tangqizou_best_v1',  // 旧版最高分，升级存档时搬过来
  DAILY_MULT: 3                       // 每日挑战的辣椒倍率（同一条赛道只值这个价）
};

/* ---------------- 锅气 ----------------
 * 连开箱不断档就攒锅气，撞一次清零。锅气不只是数字：它给分数倍率，
 * 攒到 5 层触发「爆炒」——三秒无敌、自动吸箱。这一条把"为了连开去跳高箱"
 * 从炫技变成了正经策略：高箱难开，但只有它能把锅气推上去。
 * 上限 10 层是为了让倍率不至于失控（满层 +80%，不是无限的）。
 */
var WOK = {
  MAX: 5,
  BURST: 5,          // 攒到几层触发爆炒（也是上限，攒满就炸）
  BURST_T: 3.0,      // 爆炒持续
  SCORE_PER: 0.10,   // 每层 +10% 分数（满层 +50%，爆炒期间再叠 50%）
  ABSORB_R: 180,     // 爆炒时的吸箱半径（纵深 px）
  BREAK_T: 4.0       // 断连保护：超过这么久没开箱，锅气自己散掉
};

/* ---------------- 跑法（开局三选一） ----------------
 * 三种跑法改的都是同一批参数的不同侧面，不是加数值：
 *   稳健——汤回得快、撞了扣得少，适合先熟悉节奏
 *   贪婪——宝箱收益翻倍，代价是汤回得慢、撞一下更疼
 *   灵巧——滑铲更久、二段跳更高，靠操作而不是靠血厚
 */
var STYLES = [
  { id:'steady', name:'稳健', tag:'汤回得快',
    restore:1.4, hitNear:0.78, loot:1.0, slide:1.0, jump2:1.0 },
  { id:'greedy', name:'贪婪', tag:'箱子翻倍',
    restore:0.62, hitNear:1.0, loot:2.0, slide:1.0, jump2:1.0 },
  { id:'nimble', name:'灵巧', tag:'滑铲更久',
    restore:1.0, hitNear:1.0, loot:1.0, slide:1.42, jump2:1.12 }
];

function styleById(id){
  for (var i=0;i<STYLES.length;i++) if (STYLES[i].id === id) return STYLES[i];
  return STYLES[0];
}

/* ---------------- 沸腾 ----------------
 * 汤距低于 BOIL_GAP 时进入沸腾：箱子收益翻倍。这是刻意的风险回报——
 * 想多挣就贴着汤跑，但那样一次失误就没了。危险不再是纯粹的坏消息。
 */
var BOIL = {
  GAP: 2.4,
  LOOT_MULT: 2      // 沸腾时开箱收益倍率
};

/* ---------------- 组队赛跑「搭个伴」 ----------------
 * 两个人一条跑道：玩家跑左道，队友跑右道，倒计时喊完才准动。
 * 三条设计约束，缺一条这个模式就不成立：
 *
 *   1. 一锅汤追两个人。汤距是队伍共用的——队友撞了，你的命也短一截。
 *      如果各算各的血条，"组队"就只是画面里多了一个人。
 *   2. 中间拴一根绳。一人跑太快，绳绷紧把两个人往回拉；
 *      所以不能一个人闷头冲，得等——这是"组队"唯一真正的要求。
 *   3. 倒计时结束才起跑。世界在倒计时里完全静止（速度 0、不生成、不判定），
 *      不是"能跑但看不见"，是真的动不了。
 *
 * LANE 是车道中心相对路面中心的偏移量，单位是「路面半宽的比例」：
 * z=0 处路面半宽 245px，0.46 → 113px，两条道各占一半。
 */
var DUO = {
  COUNT: 3.0,          // 倒计时秒数（3 → 2 → 1 → 起）
  LANE: 0.46,          // 车道中心偏移（× 路面半宽）
  LANE_W: 0.42,        // 单道障碍占路面宽度的比例（整条路障是 1.02）
  ROPE: 240,           // 绳长（px）：两人前后差超过它才开始互相拉
  PULL: 2.4,           // 拉拽强度（每秒把超出的差距拉回多少比例）
  LEAD_SLOW: 0.62,     // 队友落后到极限时，玩家最低只能跑到原速的 62%
  MATE_HIT: 0.72,      // 队友撞一次，全队汤距掉多少米
  MATE_REACT: 0.15,    // 队友平均反应延迟（秒）——比人类快一点，但会失误
  MATE_MISS: 0.09,     // 队友单个障碍的失误率
  /* 提前量不在这里配：判定区宽度固定、滞空时间固定，但"穿过去要多久"随速度变，
   * 低速 0.4 秒、高速 0.15 秒，写死任何常量都有一头是死的。
   * 实际时机由 run_world.js 的 mateWindow() 按物理反算，见那里的注释。 */
  MATE_JIT: 0.05,      // 队友速度的轻微起伏（±5%），不然两人像贴在一起的
  LANE_SWITCH: false   // 玩家不换道：操作还是上跳下滑，零学习成本
};

/* 队友名字池：没有好友数据时从这里取一个，读起来像街上随便喊的一个人 */
var MATE_NAMES = [
  '二娃', '嬢嬢', '棒棒老周', '小面二两',
  '轻轨穿楼', '江边吹风', '爬坡上坎', '十八梯阿婆'
];

/* 队友默认穿另一套行头：两个人穿一样的分不清谁是谁 */
var MATE_SKINS = ['bangbang', 'huoguo', 'bianlian', 'longwu', 'shuxiu'];

/* ---------------- 皮肤（全部取材重庆地域文化） ----------------
 * colors: 跑者骨架各部件配色；extra 标记要画的专属配件。
 * 默认皮肤「重庆妹儿」免费——就是街上随时能撞见的本地人。
 */
var SKINS = [
  { id:'cq',      name:'重庆妹儿',   price:0,   from:'本地人',
    desc:'红头巾、白背心、牛仔裤——街头的重庆妹儿',
    colors:{ top:'#F3EFE4', pants:'#3E5568', head:'#E8B98A', hat:'#D8402A', shoe:'#D8402A', hair:'#2E2823' },
    extra:{} },
  { id:'bangbang', name:'山城棒棒',  price:150, from:'棒棒军',
    desc:'竹棒、草绳、旧胶鞋，一根棒棒挑起半个家',
    colors:{ top:'#C9BCA2', pants:'#5A5648', head:'#D9A97C', hat:'#B8A468', shoe:'#6E6250', hair:'#2E2823' },
    extra:{ pole:1 } },
  { id:'huoguo',  name:'火锅师傅',   price:250, from:'火锅',
    desc:'白帽围裙，手里一把长勺，汤底就是他的江湖',
    colors:{ top:'#F0EDE6', pants:'#4A3E34', head:'#E8B98A', hat:'#FFFFFF', shoe:'#3A322A', hair:'#2E2823' },
    extra:{ apron:1, spoon:1 } },
  { id:'bianlian', name:'川剧变脸',  price:400, from:'川剧',
    desc:'跑起来脸谱跟着变，红脸变金脸再变蓝脸',
    colors:{ top:'#8A2B1E', pants:'#2E2A26', head:'#E8B98A', hat:null, shoe:'#2E2A26', hair:'#2E2823' },
    extra:{ opera:1 } },
  { id:'banhua',  name:'綦江版画',   price:550, from:'綦江版画',
    desc:'一身黑白木刻纹样，跑起来像一幅会动的画',
    colors:{ top:'#F2EFE6', pants:'#1E1C1A', head:'#E8B98A', hat:'#1E1C1A', shoe:'#1E1C1A', hair:'#2E2823' },
    extra:{ print:1 } },
  { id:'longwu',  name:'铜梁龙火',   price:700, from:'铜梁龙舞',
    desc:'披一条龙纹火巾，跑快了身后会带出火星',
    colors:{ top:'#B8451E', pants:'#5A2C1A', head:'#E8B98A', hat:'#E8A03C', shoe:'#5A2C1A', hair:'#2E2823' },
    extra:{ dragoncape:1 } },
  { id:'shuxiu',  name:'蜀绣行头',   price:850, from:'蜀绣',
    desc:'绣纹披帛随步幅飘，针脚里全是山城的水色',
    colors:{ top:'#3E6E5E', pants:'#2A3E3A', head:'#E8B98A', hat:'#E0C878', shoe:'#2A3E3A', hair:'#2E2823' },
    extra:{ silk:1 } }
];
function skinById(id){
  for (var i = 0; i < SKINS.length; i++) if (SKINS[i].id === id) return SKINS[i];
  return SKINS[0];
}

/* ---------------- 商城道具（买一次用一局，开局自动带入） ----------------
 * 全是消耗品：库存 > 0 且开关打开时，开局自动消耗一张并生效。
 * revive_extra 是特例——它把「每局一次复活」扩成两次。
 */
/* ---------------- 商城道具 ----------------
 * lv2 是同一件道具的强化档：不是新道具，是花辣椒把效果往上抬一档。
 * 价格按"贵三倍"定——基础档是尝鲜，强化档是要么真喜欢要么真需要。
 */
var SHOP_ITEMS = [
  { id:'i_mask',   name:'开局·变脸面具', price:30,  from:'川剧',
    desc:'开局自带 5 秒无敌',
    lv2:{ price:90,  desc:'开局自带 8 秒无敌' } },
  { id:'i_dragon', name:'开局·铜梁龙灯', price:40,  from:'铜梁龙舞',
    desc:'开局自带 3 秒冲刺',
    lv2:{ price:110, desc:'开局自带 4.5 秒冲刺' } },
  { id:'i_double', name:'开局·綦江版画', price:45,  from:'綦江版画',
    desc:'开局自带 8 秒双倍分',
    lv2:{ price:120, desc:'开局自带 12 秒双倍分' } },
  { id:'i_tripe',  name:'开局·鲜毛肚',   price:35,  from:'火锅',
    desc:'开局汤立刻退 2.4 米',
    lv2:{ price:95,  desc:'开局汤立刻退 3.6 米' } },
  /* 复活卡走另一套账：不进消耗品库存，买下立刻加本局复活次数。
     每日限购与首张折扣见 REVIVE / reviveOffer()。 */
  { id:'i_revive', name:'复活卡',        price:120, from:'红岩魂', daily:1,
    desc:'本局多一次复活（每日 3 张，首张 6 折）' },

  /* —— 行头与特效（good:1）——
   * 和上面那排消耗品是两件事：买了就永久上身，不用装备、不进库存、不会被消耗。
   * 每一项都在跑动画面里"看得见"，画法在 run_draw.js（drawGoodPreview 供商城复用）。 */
  { id:'s_pepper',  name:'辣椒斗篷', price:220, from:'火锅',     good:1, preview:'pepper',
    desc:'背上一串辣椒，跑起来跟着甩' },
  { id:'t_steam',   name:'蒸汽尾迹', price:160, from:'火锅',     good:1, preview:'steam',
    desc:'脚下留一串白汽，边跑边散' },
  { id:'t_spark',   name:'火油尾迹', price:180, from:'火锅',     good:1, preview:'spark',
    desc:'脚下溅暖橙火星，往上飘' },
  { id:'g_aura',    name:'锅气光环', price:300, from:'火锅',     good:1, preview:'aura',
    desc:'周身一圈金环，近宝箱更亮' },
  { id:'f_lantern', name:'开场灯河', price:260, from:'铜梁龙舞', good:1, preview:'lantern',
    desc:'每局起跑，两侧升起一串灯笼' }
];

/* ---------------- 复活卡（每日限购 + 首张折扣） ----------------
 * 复活卡不再是"买一张存着、开局自动带入"的消耗品：它每天限购 3 张，
 * 当天第一张 6 折（120 → 72），买下立刻把本局复活次数 +1（最多 3 次）。
 *
 * 存档只记三个数，不挂定时器：
 *   shopDay      YYYYMMDD 数字，记"上次结账是哪一天"
 *   reviveBought 今天已经买了几张
 *   discountUsed 今天的折扣用掉没有
 * 跨天不是靠凌晨 0 点的事件，而是靠"读的时候发现日子变了"——
 * 手机杀进程、后台挂三天，下次打开照旧自动重置。
 */
var REVIVE = {
  ID: 'i_revive',
  PRICE: 120,
  LIMIT: 3,        // 每日限购
  OFF: 0.6,        // 当天第一张的折扣
  MAX: 3           // 本局复活次数上限（含开局自带的那一次）
};

/* 北京时间日期数字 YYYYMMDD。和 todayStr 同一口径（UTC+8），
 * 存成数字是为了存档里比较大小就是比先后，不用再解析字符串。 */
function shopDayOf(now){
  var d = new Date((now || Date.now()) + 8 * 3600 * 1000);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

/* 跨天重置：打开商城、购买这类天然的时刻调一次。
 * 返回 true 表示这次真的翻了一天，界面可以据此提示"新的一天"。 */
function rollShopDay(save, now){
  if (!save) return false;
  var d = shopDayOf(now);
  if (save.shopDay === d) return false;
  save.shopDay = d;
  save.reviveBought = 0;
  save.discountUsed = false;
  return true;
}

/* 复活卡的报价与可买状态：纯函数，界面和扣款共用一份。
 * 两边各算一遍必然有一天会走偏——"按钮写 72、扣了 120"这种账对不上最难查。 */
function reviveOffer(save, peppers, revivesLeft){
  var bought = (save && save.reviveBought) || 0;
  var off = !(save && save.discountUsed) && bought < 1;
  var price = off ? Math.round(REVIVE.PRICE * REVIVE.OFF) : REVIVE.PRICE;
  var left = Math.max(0, REVIVE.LIMIT - bought);
  var has = (peppers === undefined) ? 999999 : peppers;
  var full = left <= 0;
  var maxed = (revivesLeft === undefined) ? false : revivesLeft >= REVIVE.MAX;
  var afford = has >= price;
  var reason = full ? '今日已买满' : (maxed ? '本局已满 3 次' : (afford ? '' : '辣椒不够'));
  return {
    price: price, base: REVIVE.PRICE, save: REVIVE.PRICE - price,
    off: off, bought: bought, left: left, limit: REVIVE.LIMIT,
    full: full, maxed: maxed, afford: afford,
    can: !full && !maxed && afford, reason: reason
  };
}

/* ---------------- 日期（每日挑战用） ----------------
 * 固定按 UTC+8 算"今天"：设备时区各不相同，但所有人必须落在同一天，
 * 否则东八区以外的玩家会提前或延后拿到第二天的赛道。
 */
function todayStr(now){
  var d = new Date((now || Date.now()) + 8 * 3600 * 1000);
  var m = d.getUTCMonth() + 1;
  var dd = d.getUTCDate();
  return d.getUTCFullYear() + '-' + (m < 10 ? '0' + m : m)
       + '-' + (dd < 10 ? '0' + dd : dd);
}

/* 连续完成天数：把 "YYYY-MM-DD" 按天差往前数。
 * 只数到断档为止——"累计跑了 10 天"和"连着跑 10 天"是两件事，
 * 后者才是习惯，前者只是玩过。 */
function streakOf(days){
  if (!days || !days.length) return 0;
  var arr = days.slice().sort();
  var n = 1;
  for (var i = arr.length - 1; i > 0; i--){
    var a = Date.parse(arr[i] + 'T00:00:00Z');
    var b = Date.parse(arr[i-1] + 'T00:00:00Z');
    if (Math.round((a - b) / 86400000) === 1) n++;
    else break;
  }
  return n;
}

/* ---------------- 成就 ----------------
 * 30 条，五组各 6 条。设计原则：
 *   1. 每条都要能说清"我做了什么"，不写"累计登录 7 天"这种跟玩法无关的
 *   2. 奖励给辣椒，不给能力——成就不该影响平衡
 *   3. 条件读两种数据：S（本局状态）和 st（SAVE.stats 累计值）
 * scope 只是给 UI 分组用的标签，判定统一走 test()。
 */
var ACH = [
  /* —— 距离：跑得远 —— */
  { id:'a_d500',   g:'距离', name:'第一口汤',   desc:'单局跑到 500 米',   reward:5,
    test:function(S){ return S.dist >= 500; } },
  { id:'a_d1000',  g:'距离', name:'过了一条街', desc:'单局跑到 1000 米',   reward:10,
    test:function(S){ return S.dist >= 1000; } },
  { id:'a_d3000',  g:'距离', name:'三千米',     desc:'单局跑到 3000 米',   reward:20,
    test:function(S){ return S.dist >= 3000; } },
  { id:'a_d5000',  g:'距离', name:'五千米',     desc:'单局跑到 5000 米',   reward:35,
    test:function(S){ return S.dist >= 5000; } },
  { id:'a_d10000', g:'距离', name:'万米',       desc:'单局跑到 10000 米',  reward:60,
    test:function(S){ return S.dist >= 10000; } },
  { id:'a_d20000', g:'距离', name:'不回头',     desc:'单局跑到 20000 米',  reward:120,
    test:function(S){ return S.dist >= 20000; } },

  /* —— 操作：手上的活 —— */
  { id:'a_jump50',  g:'操作', name:'弹得高',   desc:'单局跳 50 次',            reward:10,
    test:function(S){ return S.nJump >= 50; } },
  { id:'a_slide30', g:'操作', name:'钻得低',   desc:'单局滑铲 30 次',          reward:10,
    test:function(S){ return S.nSlide >= 30; } },
  { id:'a_nowound', g:'操作', name:'一根汗毛不掉', desc:'1000 米内一次不撞',   reward:25,
    test:function(S){ return S.dist >= 1000 && S.hits === 0; } },
  { id:'a_trap4',   g:'操作', name:'该来的都来', desc:'一局踩满 4 种陷阱还活着', reward:30,
    test:function(S){ return S.phase !== 'dead' && S.trapsHit && Object.keys(S.trapsHit).length >= 4; } },
  { id:'a_zip5',    g:'操作', name:'飞过切',   desc:'单局抓 5 次滑索',          reward:15,
    test:function(S){ return S.nZip >= 5; } },
  { id:'a_chest5',  g:'操作', name:'手气恁个好', desc:'单局开满 5 个宝箱',      reward:15,
    test:function(S){ return S.pick >= 5; } },

  /* —— 道具：路上的东西都用过 —— */
  { id:'a_u_mask',   g:'道具', name:'变脸',   desc:'累计用 10 次变脸面具', reward:15,
    test:function(S, st){ return (st.itemUse.mask || 0) >= 10; } },
  { id:'a_u_dragon', g:'道具', name:'龙灯',   desc:'累计用 10 次铜梁龙灯', reward:15,
    test:function(S, st){ return (st.itemUse.dragon || 0) >= 10; } },
  { id:'a_u_silk',   g:'道具', name:'飘带',   desc:'累计用 10 次蜀绣飘带', reward:15,
    test:function(S, st){ return (st.itemUse.silk || 0) >= 10; } },
  { id:'a_u_tripe',  g:'道具', name:'毛肚',   desc:'累计用 10 次鲜毛肚',   reward:15,
    test:function(S, st){ return (st.itemUse.tripe || 0) >= 10; } },
  { id:'a_u_print',  g:'道具', name:'版画',   desc:'累计用 10 次綦江版画', reward:15,
    test:function(S, st){ return (st.itemUse.print || 0) >= 10; } },
  { id:'a_shop500',  g:'道具', name:'集市常客', desc:'累计在集市花掉 500 辣椒', reward:30,
    test:function(S, st){ return (st.shopSpent || 0) >= 500; } },

  /* —— 探索：山城有多大 —— */
  { id:'a_street10', g:'探索', name:'走街串巷', desc:'单局走过 10 条街',      reward:25,
    test:function(S){ return S.routeIdx >= 9; } },
  { id:'a_portal10', g:'探索', name:'抄近道',   desc:'累计穿 10 次传送门',    reward:20,
    test:function(S, st){ return (st.portals || 0) >= 10; } },
  { id:'a_gate20',   g:'探索', name:'穿楼过洞', desc:'累计穿 20 个门洞',      reward:15,
    test:function(S, st){ return (st.gates || 0) >= 20; } },
  { id:'a_style3',   g:'探索', name:'三种活法', desc:'三种跑法各跑过一局',    reward:20,
    test:function(S, st){ return Object.keys(st.styles || {}).length >= 3; } },
  { id:'a_street30', g:'探索', name:'走遍山城', desc:'累计走过 30 条街',      reward:40,
    test:function(S, st){ return (st.streets || 0) >= 30; } },

  /* —— 挑战：难一点的事 —— */
  { id:'a_daily1',  g:'挑战', name:'第一天',   desc:'完成一次每日挑战',       reward:15,
    test:function(S, st){ return (st.days || []).length >= 1; } },
  { id:'a_daily3',  g:'挑战', name:'连着三天', desc:'连续三天完成每日挑战',   reward:50,
    test:function(S, st){ return streakOf(st.days) >= 3; } },
  { id:'a_revive',  g:'挑战', name:'又活过来了', desc:'第一次复活成功',       reward:10,
    test:function(S){ return !!S.revived; } },
  { id:'a_near',    g:'挑战', name:'擦边',     desc:'汤距低于 0.3 米还活过 5 秒', reward:40,
    test:function(S){ return S.nearT >= 5; } },
  { id:'a_duo2k',   g:'挑战', name:'不掉队',   desc:'组队模式跑到 2000 米',   reward:30,
    test:function(S){ return !!(S.duo && S.duo.on) && S.dist >= 2000; } },
  { id:'a_skin5',   g:'挑战', name:'衣柜塞满', desc:'集齐 5 套皮肤',          reward:100,
    test:function(S, st, save){ return save.skins.length >= 5; } }
];

function achById(id){
  for (var i=0;i<ACH.length;i++) if (ACH[i].id === id) return ACH[i];
  return null;
}

/* ---------------- 方言台词 ---------------- */
var LINES = {
  start:  ['烫起走！', '锅开了，快跑！'],
  run:    ['巴适得板', '雄起！', '搞快点嘛', '莫回头'],
  hit:    ['哎哟喂！', '烫到脚杆了！', '糟了嘛'],
  item:   ['要得！', '巴适！', '这个稳当'],
  near:   ['烫到屁股了！', '快点快点！'],
  revive: ['又活过来了！', '命大得很'],
  over:   ['全烫熟了…', '跑不脱了']
};

/* ---------------- 语音（重庆话） ----------------
 * 音频与清单在 voice_data.js，由 gen_voice.py 生成。
 * 这里只做 id -> 条目的索引，顺带把播放顺序所需的信息补齐。
 */
var VOICE_LIST = require('./voice_data.js').VOICE;

var VOICE_MAP = {};
(function(){
  for (var i=0;i<VOICE_LIST.length;i++) VOICE_MAP[VOICE_LIST[i].id] = VOICE_LIST[i];
})();

function voiceById(id){
  return VOICE_MAP[id] || null;
}

/* ---------------- 排行与存档键 ---------------- */
var STORE_KEY = ECON.SKINS_SAVE_KEY;
var CLOUD_KEY = 'score';

module.exports = {
  ZONE_LEN: ZONE_LEN,
  ZONES: ZONES,
  zoneAt: zoneAt,
  ROUTE: ROUTE,
  routeOf: routeOf,
  routeAt: routeAt,
  soupY: soupY,
  OBSTACLES: OBSTACLES,
  ITEMS: ITEMS,
  PHYS: PHYS,
  DIFF: DIFF,
  ECON: ECON,
  WOK: WOK,
  STYLES: STYLES,
  styleById: styleById,
  BOIL: BOIL,
  DUO: DUO,
  MATE_NAMES: MATE_NAMES,
  MATE_SKINS: MATE_SKINS,
  CHEST: CHEST,
  ZIP: ZIP,
  GATE: GATE,
  PORTAL: PORTAL,
  portalPlan: portalPlan,
  TRAPS: TRAPS,
  TRAP: TRAP,
  SKINS: SKINS,
  skinById: skinById,
  SHOP_ITEMS: SHOP_ITEMS,
  REVIVE: REVIVE,
  shopDayOf: shopDayOf,
  rollShopDay: rollShopDay,
  reviveOffer: reviveOffer,
  todayStr: todayStr,
  streakOf: streakOf,
  ACH: ACH,
  achById: achById,
  LINES: LINES,
  VOICE: VOICE_LIST,
  voiceById: voiceById,
  STORE_KEY: STORE_KEY,
  CLOUD_KEY: CLOUD_KEY
};
