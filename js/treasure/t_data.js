/* ============================================================
 * t_data.js —— 《山城寻宝 · 密室逃脱》数据层（纯数据，不依赖渲染 / wx）

 * 玩法：照片墙推门进第一人称 3D 密室，轮盘走动、环顾调查物件
 * 找线索，拼出保险柜 4 位密码开柜；通关后走进房间尽头的白色
 * 传送门进下一关。10 关对应 10 张地标照片，第 11 关敬请期待。

 * kind 全部映射到 t_models.js 的多部件真实模型（圆桌有束腰四足、
 * 圈椅有靠背扶手、柜有门带铜把手、床有床垫床柱、控制台带拨杆
 * 指示灯…），十个场景各用各的家具，不共用模板。

 * 坐标约定（与 t_models 几何一致）：
 *   落地/桌面大件：pos.y = 底面高（地面 0；桌面摆件给台面高）
 *   挂件（plaque/wallArt/calendar/…）：pos.y = 中心高
 *   北墙传送门通道（|x|<1.6, z<-6）与南墙门口（|x|<1.4, z>7）不放 solid

 * 谜题语义与上一版一致（safe 码 / clues 数字 / keyFrom 全部保留）。
 * ============================================================ */

var ITEMS = [
  { id:'lens', name:'放大镜',   icon:'lens', desc:'照一照暗处，藏起来的线索会反光', kind:'lens' },
  { id:'map',  name:'房间草图', icon:'map',  desc:'俯视图标出还没翻过的物件方位', kind:'map' },
  { id:'hint', name:'提示卡',   icon:'hint', desc:'直接说出下一条线索在哪、给什么数字', kind:'hint' },
  { id:'key',  name:'万能钥匙', icon:'key',  desc:'打开一个上锁的抽屉 / 柜子', kind:'key' }
];
function itemById(id){
  for (var i=0;i<ITEMS.length;i++) if (ITEMS[i].id === id) return ITEMS[i];
  return null;
}

var ROOM = { X:7, Z:10, H:3.4, EYE:1.6 };
var PORTAL = { x:0, z:-ROOM.Z+0.4, r:1.1, wall:'n' };

var LEVELS = [
  {
    id:'lv1', area:'chaotianmen', name:'朝天门 · 江景茶馆大厅',
    img:'js/scenic/img/chaotianmen.jpg',
    room:{ wallCol:'#33241A', floorCol:'#3E2A1B', accent:'#8A2B1E', light:'#FFC46A', night:1,
           window:'e', theme:'茶馆', floor:'wood', wall:'wood',
           lattice:[8,10],
           lamps:[[-2.4,-6.2],[2.4,-6.2],[-2.4,5.6],[2.4,5.6]],
           lanterns:[[0,-6.4],[0,-4.3],[0,-2.2],[0,-0.1]],
           tableGlow:[[0,0.84,0.3,1.15]] },
    brief:'挑高的江景茶馆大厅，临窗看两江交汇。掌柜把宝藏在保险柜，密码散在满屋的讲究里。',
    safe:'2018', alarm:1, time:0, reward:{ coins:80, exp:50 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,2]], text:'墙上茶牌：「毛肚二两」——头一位，二。' },
      { id:'cl2', kind:'direct', digits:[[1,0]], text:'桌上一只盖碗，碗底刻着编号，圈起来的是 0。' },
      { id:'cl3', kind:'direct', digits:[[2,1]], text:'条幅「第一楼」被朱笔圈了「一」。' },
      { id:'cl4', kind:'calc',   digits:[[3,8]], text:'挂历「2018 戊戌年」，尾数就是 8。' }
    ],
    props:[
      // 堂中主桌区：圆桌居中，四把圈椅正对桌面，椅子离桌沿留一臂距离
      { id:'d7', kind:'rugRect', wall:'floor', pos:[0, 0.002, 0.3],  deco:'堂中一块圆角地毯，围着主桌。' },
      { id:'d1', kind:'roundtable',wall:'floor', pos:[0, 0, 0.3], deco:'四人八仙圆桌，束腰刻回字纹，桌面转盘磨得发亮。' },
      { id:'d2', kind:'teaset',  wall:'floor', pos:[-0.15, 0.80, 0.3], deco:'盖碗茶还温着，茶海里有泡开的毛尖。' },
      { id:'p2', kind:'bowl',    wall:'floor', pos:[0.5, 0.80, 0.3], clue:'cl2', name:'碗底编号' },
      { id:'d3', kind:'chair',   wall:'floor', pos:[1.35, 0, 0.3],  rot:-Math.PI/2, deco:'圈椅，三弯靠背正扶手肘。' },
      { id:'d4', kind:'chair',   wall:'floor', pos:[-1.35, 0, 0.3], rot:Math.PI/2, deco:'圈椅。' },
      { id:'d5', kind:'chair',   wall:'floor', pos:[0, 0, 1.75],  rot:Math.PI, deco:'圈椅。' },
      { id:'d6', kind:'chair',   wall:'floor', pos:[0, 0, -1.15], deco:'圈椅。' },
      // 西墙线索带：茶牌 / 条幅 / 字画 / 博古架 / 茶柜，全部贴墙
      { id:'p1', kind:'plaque',  wall:'w', pos:[-6.9, 1.5, -3.0], clue:'cl1', name:'手写茶牌' },
      { id:'p3', kind:'banner',  wall:'w', pos:[-6.9, 2.1, 1.2],  clue:'cl3', name:'朱笔条幅' },
      { id:'d8', kind:'scroll',  wall:'w', pos:[-6.9, 1.6, -0.6], deco:'墙上字画：两江汇处一壶春。' },
      { id:'d9', kind:'curioshelf',wall:'w', pos:[-6.6, 0, 4.0],  deco:'博古架，瓷瓶和旧茶样摆得错落。' },
      { id:'d10',kind:'teacabinet',wall:'w', pos:[-6.6, 0, 6.6],  deco:'实木茶柜，铜把手包浆温润。' },
      { id:'d11',kind:'tincan',  wall:'floor', pos:[-6.5, 1.15, 6.6], deco:'柜顶锡罐，今年的蒙顶甘露。' },
      // 东墙条案：窗下一条长几，案上青瓷瓶/锡罐/书盒，撑住窗下一段空墙
      { id:'d21',kind:'altarTable',wall:'e', pos:[6.55, 0, -4.2], deco:'窗下条案，案子翘头，案上摆青瓷大瓶。' },
      // 东窗：条凳正对窗外，挂历挂在窗与柜台之间
      { id:'p4', kind:'calendar',wall:'e', pos:[6.9, 2.0, 7.0],  clue:'cl4', name:'老挂历' },
      { id:'d12',kind:'bench',   wall:'floor', pos:[5.6, 0, -1.6], rot:-Math.PI/2, deco:'窗边观景条凳，正对朝天门锁。' },
      // 生活气：屏风隔出后堂，柜台贴南墙，灯笼挂檐下
      { id:'d13',kind:'screen',  wall:'floor', pos:[3.0, 0, 6.4], deco:'竹骨纱面屏风，隔出后堂动静两区。' },
      { id:'d14',kind:'counter', wall:'floor', pos:[-4.2, 0, 8.4], deco:'门口茶水柜台，搪瓷缸倒扣着晾。' },
      { id:'d15',kind:'lantern', wall:'e', pos:[6.9, 2.5, -6.8],  deco:'檐下红灯笼，穗子磨得发白。' },
      { id:'d16',kind:'lantern', wall:'w', pos:[-6.9, 2.5, 8.2], deco:'门边又一盏灯笼。' },
      { id:'d17',kind:'plant',   wall:'floor', pos:[5.9, 0, 8.6], deco:'墙角一盆黄葛树盆景。' },
      // 宝藏角：保险柜贴东墙，柜前一只木胎宝箱（带铜箍回纹）
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],   name:'掌柜的保险柜' },
      { id:'d18',kind:'chest',   wall:'floor', pos:[5.2, 0, 8.4], rot:-Math.PI/2, deco:'柜前的樟木宝箱，箱盖刻着回纹，铜锁扣擦得发亮。' },
      { id:'d19',kind:'basket',  wall:'floor', pos:[1.4, 0, 8.8], deco:'门边竹筐，装着没拆的茶饼。' },
      { id:'d20',kind:'plant',   wall:'floor', pos:[-2.6, 0, 8.8], deco:'柜台旁一盆兰草。' },
      // 空间层次：两根深色圆柱压住堂中轴线（柱础是整块青石），入口一段半高矮柜隔出玄关
      { id:'z1', kind:'carvedPillar', wall:'floor', pos:[-2.45, 0, 0.0], deco:'深色圆木承重柱，柱础是雕过的青石鼓。' },
      { id:'z2', kind:'carvedPillar', wall:'floor', pos:[ 2.45, 0, 0.0], deco:'对称的另一根圆柱，柱身被几代茶客摸得发亮。' },
      { id:'z3', kind:'lowDivider',wall:'floor', pos:[-4.0, 0, 6.6], deco:'半高矮柜，把门口的迎客玄关和大堂隔开。' },
      { id:'c1', kind:'bookStack', wall:'floor', pos:[-6.45, 1.15, 6.2], deco:'柜顶摊着几本旧茶谱。' }
    ]
  },
  {
    id:'lv2', area:'laifushi', name:'来福士 · 水晶连廊观景厅',
    img:'js/scenic/img/laifushi.jpg',
    room:{ wallCol:'#232B3C', floorCol:'#0D0F12', accent:'#4A90D9', light:'#BFE0FF',
           window:'w', theme:'观景', floor:'mirror', wall:'plaster', glass:'w',
           lamps:[[-2.6,-6.0],[2.6,-6.0],[-2.6,4.6],[2.6,4.6]] },
    brief:'离地两百五十米的水晶连廊观景厅，脚下就是朝天门。密码藏在住客的讲究里。',
    safe:'2507', alarm:1, time:0, reward:{ coins:90, exp:55 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,2]], text:'床头柜上的房卡套批注「连廊 2 段」——千位 2。' },
      { id:'cl2', kind:'calc',   digits:[[1,5]], text:'「横跨 4 塔，每塔约 60 米」取半：4+1=5，百位 5。' },
      { id:'cl3', kind:'direct', digits:[[2,0]], text:'望远镜投币口贴着「体验 0 元」——十位 0。' },
      { id:'cl4', kind:'hidden', digits:[[3,7]], text:'东床头柜抽屉里一张登机牌，座位 7A。', needLens:true }
    ],
    props:[
      // 西侧玻璃幕墙前的会客区：深色皮长条沙发面窗、玻璃茶几居中、单人椅侧向
      { id:'d2', kind:'rugRound',wall:'floor', pos:[-4.2, 0.002, -1.6], deco:'沙发区一块深蓝圆地毯。' },
      { id:'d1', kind:'viewSofa',wall:'floor', pos:[-3.9, 0, -1.6], rot:-Math.PI/2, deco:'深色皮长条观景沙发，三人并排正对江面。' },
      { id:'d3', kind:'coffee',  wall:'floor', pos:[-5.5, 0, -1.6], rot:Math.PI/2, deco:'玻璃茶几，摆着欢迎果盘。' },
      { id:'d4', kind:'viewChair',wall:'floor', pos:[-4.2, 0, 0.8], rot:-Math.PI/2, deco:'深色皮单人椅。' },
      { id:'p3', kind:'brassScope',wall:'floor', pos:[-5.9, 0, -4.8], clue:'cl3', name:'黄铜投币望远镜' },
      // 镜头一带的标志陈设：深色大理石圆柱把会客区与睡眠区撑开
      { id:'z3', kind:'marbleColumn',wall:'floor', pos:[-5.2, 0, 4.6], deco:'深色大理石圆柱，柱身能照出窗外的灯火。' },
      { id:'z4', kind:'marbleColumn',wall:'floor', pos:[ 5.2, 0, 4.6], deco:'对称的另一根大理石圆柱。' },
      // 睡眠区（南）：床头贴南墙，两只床头柜分列左右
      { id:'d5', kind:'bed',     wall:'floor', pos:[3.9, 0, 8.2], rot:Math.PI, deco:'观景大床，床头一整面落地窗。' },
      { id:'d6', kind:'nightstand',wall:'floor', pos:[2.45, 0, 9.0], deco:'西床头柜。' },
      { id:'p1', kind:'cardcase',wall:'floor', pos:[2.45, 0.56, 9.0], clue:'cl1', name:'房卡套' },
      { id:'d7', kind:'bedsideLamp',wall:'floor', pos:[1.85, 0, 9.1], deco:'床头落地灯，压着暖光。' },
      { id:'p4', kind:'drawers', wall:'floor', pos:[5.45, 0, 9.0], rot:Math.PI, clue:'cl4', name:'东床头柜抽屉' },
      // 收纳与吧台区，全部贴墙（衣柜移到北墙，不再挡住玻璃幕墙）
      { id:'d8', kind:'wardrobe',wall:'n', pos:[-6.3, 0, -9.4], deco:'嵌入式衣柜，镜面柜门。' },
      { id:'d9', kind:'minibar', wall:'floor', pos:[6.4, 0, -0.8], rot:-Math.PI/2, deco:'迷你吧，两杯未收的香槟。' },
      { id:'d10',kind:'tvcab',   wall:'n', pos:[-3.4, 0, -9.3], deco:'悬空电视柜。' },
      { id:'d11',kind:'tv',      wall:'n', pos:[-3.4, 0.5, -9.4], deco:'挂壁电视正播江面航拍。' },
      { id:'p2', kind:'poster',  wall:'e', pos:[6.9, 1.9, 1.8],  clue:'cl2', name:'连廊说明牌' },
      { id:'d12',kind:'arcLamp', wall:'floor', pos:[-6.2, 0, 1.8], deco:'弧形落地灯，灯罩探到沙发边。' },
      { id:'d13',kind:'potted',  wall:'floor', pos:[6.2, 0, 5.4], deco:'琴叶榕，叶子擦得发亮。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],    name:'嵌入式保险柜' },
      { id:'d14',kind:'chest',   wall:'floor', pos:[5.9, 0, 6.6], rot:-Math.PI/2, deco:'床尾一只藏青漆宝箱，铜箍上錾着连廊纹。' },
      { id:'d16',kind:'stool',   wall:'floor', pos:[5.2, 0, 1.6], deco:'窗边一只小圆凳。' },
      { id:'d17',kind:'plant',   wall:'floor', pos:[-5.6, 0, -7.6], deco:'角落一盆散尾葵。' },
      // 空间层次：两道半高矮柜把观景厅分成会客区 / 睡眠区
      { id:'z1', kind:'lowDivider',wall:'floor', pos:[-3.6, 0, 3.4], deco:'观景厅与睡眠区之间的半高隔断柜。' },
      { id:'z2', kind:'lowDivider',wall:'floor', pos:[ 3.6, 0, 3.6], deco:'另一侧隔断，柜面搁着一瓶干花。' }
    ]
  },
  {
    id:'lv3', area:'jiefangbei', name:'解放碑 · 老百货经理室',
    img:'js/scenic/img/jiefangbei.jpg',
    room:{ wallCol:'#4A3E30', floorCol:'#392616', accent:'#C9A24A', light:'#FFD98A',
           window:'e', theme:'办公', floor:'wood', wall:'plaster',
           office:1, blinds:'e',
           lamps:[[-2.4,-6.4],[2.4,-6.4],[-2.4,3.4],[2.4,3.4]] },
    brief:'1950 年的老百货公司经理室，转椅还是皮面的。当年柜员的暗号，就是现在的密码。',
    safe:'1950', alarm:1, time:0, reward:{ coins:100, exp:60 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,1],[1,9]], text:'奖杯底座刻着「1950 · 人民解放纪念碑」，前两位 19。' },
      { id:'cl2', kind:'direct', digits:[[2,5],[3,0]], text:'（同一奖杯）后两位 50。' },
      { id:'cl3', kind:'calc',   digits:[[2,5]], text:'排班表「三班倒，每班 5 小时」——十位 5。' },
      { id:'cl4', kind:'hidden', digits:[[3,0]], text:'算盘底下压着纸条「个位归零」。', needLens:true }
    ],
    props:[
      // 办公核心区（西北）：班台靠北，皮椅在台后，访客椅在台前
      { id:'d1', kind:'officeDesk',wall:'floor', pos:[-3.4, 0, -7.6], deco:'绿呢面大班台，抽屉铜拉手。' },
      { id:'d2', kind:'oldphone',wall:'floor', pos:[-4.0, 0.78, -7.7], deco:'转盘电话，听筒搁在叉架上。' },
      { id:'d3', kind:'deskLamp',wall:'floor', pos:[-2.8, 0.78, -7.4], deco:'绿罩台灯，一开就是半个世纪。' },
      { id:'d4', kind:'leatherChair',wall:'floor', pos:[-3.4, 0, -9.0], deco:'皮转椅，扶手包浆发亮。' },
      { id:'d5', kind:'chair',   wall:'floor', pos:[-4.5, 0, -5.1], rot:Math.PI, deco:'访客椅。' },
      { id:'d6', kind:'chair',   wall:'floor', pos:[-2.3, 0, -5.1],  rot:Math.PI, deco:'访客椅。' },
      { id:'d7', kind:'rugRect', wall:'floor', pos:[-3.4, 0.002, -6.0], deco:'办公桌下一块暗红地毯。' },
      // 西墙荣誉区：条几奖杯（线索）+ 奖状 + 照片 + 挂钟，自北向南排开
      { id:'d8', kind:'sideTable',wall:'w', pos:[-6.4, 0, -1.2], deco:'陈列条几，摆着奖杯。' },
      { id:'p1', kind:'trophy',  wall:'floor', pos:[-6.4, 0.78, -1.2], clue:'cl1', clue2:'cl2', name:'老奖杯' },
      { id:'d9', kind:'certificate',wall:'w', pos:[-6.9, 1.5, 1.0], deco:'1956 年先进商业单位奖状。' },
      { id:'d10',kind:'framedPhoto',wall:'w', pos:[-6.9, 1.6, 2.8], deco:'解放碑黑白老照片。' },
      { id:'d11',kind:'clock',   wall:'w', pos:[-6.9, 2.3, 4.6], deco:'挂钟停在 3 点 15。' },
      // 西墙北段：老经理的油画像（概念图上那幅人像）+ 账本堆
      { id:'d21',kind:'portrait',wall:'w', pos:[-6.9, 1.95, -3.6], deco:'老经理的油画像，金框边角磨出了铜色。' },
      { id:'d22',kind:'ledgerStack',wall:'floor', pos:[-6.45, 0.78, 2.62], deco:'几本厚账簿摞着，最上面那本还摊开。' },
      // 东窗档案区：档案架与文件柜靠墙，排班表挂在窗旁（窗是木百叶）
      { id:'p2', kind:'roster',  wall:'e', pos:[6.9, 1.7, -6.6], clue:'cl3', name:'排班表' },
      { id:'d12',kind:'archiveShelf',wall:'e', pos:[6.5, 0, -8.2], deco:'档案架，牛皮纸卷宗一摞摞。' },
      { id:'d13',kind:'filingCabinet',wall:'e', pos:[6.5, 0, 7.0], deco:'铁皮文件柜，贴着封条。' },
      // 计算角（西南）：小几摆算盘与账簿，贴西墙
      { id:'d14',kind:'sideTable',wall:'w', pos:[-6.4, 0, 3.0], deco:'靠边小几，摆算盘和账簿。' },
      { id:'p3', kind:'abacus',  wall:'floor', pos:[-6.4, 0.78, 3.0], clue:'cl4', name:'算盘' },
      { id:'d15',kind:'newspaperRack',wall:'floor', pos:[4.4, 0, 8.4], deco:'旧报纸架，头版是百货公司开业。' },
      { id:'d16',kind:'plantPot',wall:'floor', pos:[6.2, 0, -5.6], deco:'一盆文竹，养得很精神。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],    name:'保险柜' },
      { id:'d17',kind:'chest',   wall:'floor', pos:[5.2, 0, 8.3], rot:-Math.PI/2, deco:'铁皮包角的老宝箱，箱面压着百货公司的回纹徽记。' },
      { id:'d18',kind:'stool',   wall:'floor', pos:[-5.8, 0, 5.4], deco:'墙角一只旧木凳。' },
      { id:'d19',kind:'framedPhoto',wall:'w', pos:[-6.9, 1.7, 6.2], deco:'墙上员工合影，1956 年摄于柜台前。' },
      { id:'d20',kind:'plantPot',wall:'floor', pos:[6.2, 0, 7.4], deco:'窗台边一盆吊兰。' },
      // 整面墨绿抽屉文件柜：北墙一整排 + 南墙一排，档案室的老底子
      { id:'d23',kind:'greenFiling',wall:'n', pos:[3.5, 0, -9.4], deco:'整面墨绿抽屉文件柜，六只抽屉的铜标签框都还亮。' },
      { id:'d24',kind:'greenFiling',wall:'s', pos:[-4.6, 0, 9.4], deco:'南墙另一排墨绿文件柜，抽屉缝里塞着旧单据。' },
      // 空间层次：两根包木立柱 + 临窗矮柜，办公区与会客区分明
      { id:'z1', kind:'pillar',    wall:'floor', pos:[-2.45, 0, 0.4], deco:'经理室承重柱，包着深色木饰面。' },
      { id:'z2', kind:'pillar',    wall:'floor', pos:[ 2.45, 0, 0.4], deco:'对称的另一根。' },
      { id:'z3', kind:'lowDivider',wall:'floor', pos:[ 3.9, 0, 4.4], deco:'半高文件矮柜，隔出临窗会客角。' },
      { id:'c1', kind:'bookStack', wall:'floor', pos:[-3.0, 0.78, -7.9], deco:'班台上摞着待批的报表。' },
      { id:'c2', kind:'noteStack', wall:'floor', pos:[-2.85, 0.78, -7.2], deco:'一叠便笺，压着半截铅笔。' },
      { id:'c3', kind:'ledgerStack',wall:'floor', pos:[-4.15, 0.78, -7.6], deco:'班台靠窗那头压着两本厚账簿。' }
    ]
  },
  {
    id:'lv4', area:'shibati', name:'十八梯 · 吊脚楼老宅堂屋',
    img:'js/scenic/img/shibati.jpg',
    room:{ wallCol:'#57432D', floorCol:'#4A4436', accent:'#9A5A2E', light:'#FFDCA6',
           window:'w', theme:'民居', floor:'stone', wall:'stone',
           flagstone:1, fixture:'lantern', lattice:[7,9], nocurtain:1, sunPatch:1,
           lamps:[[-2.4,-6.2],[2.4,-6.2],[-2.4,4.0],[2.4,4.0]] },
    brief:'坡坡坎坎里的老宅堂屋，落差四十米。老太婆把嫁妆锁在柜里，口诀留在一屋的烟火气里。',
    safe:'4018', alarm:1, time:0, reward:{ coins:110, exp:65 },
    clues:[
      { id:'cl1', kind:'calc',   digits:[[0,4],[1,0]], text:'窗下石阶：「山顶到江边落差约 40 米」——前两位 40。' },
      { id:'cl2', kind:'direct', digits:[[2,1],[3,8]], text:'神龛牌位「十八梯」——后两位 18。' },
      { id:'cl3', kind:'lock',   digits:[[1,0]], text:'针线笸箩锁扣里，绣样背面写着十位 0。', keyFrom:'p6' },
      { id:'cl4', kind:'hidden', digits:[[0,4]], text:'灶膛灰里扒出一块炭条写的 4。', needLens:true }
    ],
    props:[
      // 堂屋中央：方桌配两把竹椅，东西对坐
      { id:'d15',kind:'rugRect', wall:'floor', pos:[0, 0.002, 1.0], deco:'方桌下一块靛蓝土布毯。' },
      { id:'d1', kind:'woodTable',wall:'floor', pos:[0, 0, 1.0], deco:'方桌，桌面刀痕里嵌着陈年米汤。' },
      { id:'d2', kind:'enamelSet',wall:'floor', pos:[0.2, 0.76, 1.0], deco:'桌角搪瓷缸和竹壳热水瓶。' },
      { id:'d3', kind:'bambooChair',wall:'floor', pos:[-1.0, 0, 1.0], rot:Math.PI/2, deco:'竹椅。' },
      { id:'d4', kind:'bambooChair',wall:'floor', pos:[1.0, 0, 1.0],  rot:-Math.PI/2, deco:'竹椅。' },
      { id:'d5', kind:'loom',    wall:'w', pos:[-6.4, 0, 3.6], deco:'织布机还绷着半匹蓝染布。' },
      // 东墙：石阶 / 神龛 / 碗架 / 嫁妆柜，一线排开
      { id:'p1', kind:'stairs',  wall:'e', pos:[6.6, 0, -3.6], clue:'cl1', name:'窗下石阶' },
      { id:'p2', kind:'shrine',  wall:'e', pos:[6.7, 0, -0.8], clue:'cl2', name:'神龛牌位' },
      { id:'d6', kind:'dishRack', wall:'e', pos:[6.6, 0, 3.4], deco:'碗架，粗瓷碗摞得整整齐齐，架上还有陶罐和竹篮。' },
      // 东墙木楼梯：吊脚楼的结构核心，靠墙通向上层，梯口不挡堂屋中轴
      { id:'d19',kind:'woodStairs',wall:'n', pos:[-3.2, 0, -9.3], deco:'通往上层的木楼梯，踏面被脚底磨出凹槽。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],  name:'樟木嫁妆柜（带铁锁）' },
      // 西墙生活区：木格窗 / 老灶 / 笸箩 / 晾架 / 储物箱
      { id:'d7', kind:'latticeWindow',wall:'w', pos:[-6.9, 1.6, -8.6], deco:'木格窗，窗外是层层叠叠的梯坎。' },
      { id:'p4', kind:'stove',   wall:'floor', pos:[-5.9, 0, -1.6], rot:Math.PI/2, clue:'cl4', name:'老灶膛' },
      { id:'p3', kind:'basket',  wall:'floor', pos:[-6.3, 0, 1.6], clue:'cl3', name:'针线笸箩', locked:true },
      { id:'d8', kind:'dryingRack',wall:'floor', pos:[-5.9, 0, 5.6], deco:'竹晾架搭着蓝布帕子。' },
      { id:'d9', kind:'storageChest',wall:'floor', pos:[-5.7, 0, 8.2], deco:'樟木储物箱，铜扣带香。' },
      // 卧室角（东北）：四柱床床头贴北墙，床头小凳与腌菜坛分列
      { id:'d10',kind:'oldBed',  wall:'floor', pos:[4.4, 0, -7.9], deco:'四柱老木床，承尘枋刻并蒂莲。' },
      { id:'d11',kind:'jar',     wall:'floor', pos:[3.0, 0, -8.6], deco:'床头一只腌菜坛，坛口压着青石板。' },
      { id:'p6', kind:'jar',     wall:'floor', pos:[6.1, 0, -6.2], key:'k1', name:'腌菜坛（坛沿卡着一把钥匙）' },
      { id:'d12',kind:'lantern', wall:'w', pos:[-6.9, 2.4, 7.4], deco:'堂屋梁下红灯笼。' },
      { id:'d13',kind:'plant',   wall:'floor', pos:[2.4, 0, 8.6], deco:'门边一盆仙人掌。' },
      { id:'d14',kind:'chest',   wall:'floor', pos:[5.4, 0, 8.2], rot:-Math.PI/2, deco:'嫁妆宝箱，箱盖描着缠枝莲，四角包铜。' },
      { id:'d16',kind:'bench',   wall:'floor', pos:[-5.9, 0, -7.2], rot:Math.PI/2, deco:'靠墙一条长木凳，坐着择菜用。' },
      { id:'d17',kind:'framedPhoto',wall:'w', pos:[-6.9, 1.8, -7.6], deco:'墙上褪色的全家福，玻璃有一道裂纹。' },
      { id:'d18',kind:'basket',  wall:'floor', pos:[2.6, 0, 4.4], deco:'地上竹篮，晾着两把干辣椒。' },
      // 檐下挂的辣椒串 / 玉米串（露明木梁下，老宅的烟火气）
      { id:'d20',kind:'cornString', wall:'w', pos:[-6.85, 2.42, -4.6], deco:'梁下挂的一串老玉米，粒都晒硬了。' },
      { id:'d21',kind:'chiliString',wall:'w', pos:[-6.85, 2.30, -3.4], deco:'梁下挂的红辣椒串。' },
      { id:'d22',kind:'chiliString',wall:'e', pos:[ 6.85, 2.42,  1.6], deco:'另一串红辣椒，挂在碗架上方。' },
      // 老物件补充：灶边的坛坛罐罐（替换掉原来那些现代感太强的箱柜）
      { id:'d23',kind:'jar',     wall:'floor', pos:[-6.5, 0, -3.4], deco:'灶边一只泡菜坛，坛沿养着一圈水。' },
      { id:'d24',kind:'basket',  wall:'floor', pos:[-6.4, 0, -4.8], deco:'竹筐里码着红薯。' },
      // 空间层次：堂屋立柱 + 隔开灶间的半高木柜
      { id:'z1', kind:'pillar',    wall:'floor', pos:[-2.45, 0, 0.0], deco:'堂屋立柱，柱础是整块青石。' },
      { id:'z2', kind:'pillar',    wall:'floor', pos:[ 2.45, 0, 0.0], deco:'另一根立柱，柱身贴着红纸。' },
      { id:'z3', kind:'lowDivider',wall:'floor', pos:[-4.0, 0, 5.4], deco:'半高木柜，把灶间烟火和堂屋客位分开。' }
    ]
  },
  {
    id:'lv5', area:'suodao', name:'长江索道 · 空中机房',
    img:'js/scenic/img/suodao.jpg',
    room:{ wallCol:'#333A44', floorCol:'#23282C', accent:'#D8402A', light:'#FF9A6A',
           window:'e', theme:'机房', floor:'concrete', wall:'concrete',
           steel:1, oil:1, fog:1, cage:1,
           lamps:[[-2.8,-6.2],[2.8,-6.2],[-2.8,2.6],[2.8,2.6]] },
    brief:'1987 年的索道机房，一根钢索跨江。值班老把式把备件柜密码设成了机房的命门数字。',
    safe:'1987', alarm:2, time:0, reward:{ coins:120, exp:70 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,1],[1,9]], text:'通车铭牌「1987 年建成」——前两位 19。' },
      { id:'cl2', kind:'direct', digits:[[2,8],[3,7]], text:'（同一铭牌）后两位 87。' },
      { id:'cl3', kind:'calc',   digits:[[2,8]], text:'转速表「每 8 秒过一基塔」——十位 8。' },
      { id:'cl4', kind:'hidden', digits:[[3,7]], text:'工具箱夹层一张车票存根，座位 7。', needLens:true }
    ],
    props:[
      // 控制区（北墙偏西，避开正中传送门）：主控台靠墙，值班椅在台前
      { id:'d1', kind:'console', wall:'floor', pos:[-3.4, 0, -8.7], deco:'主控制台，一排老式拨杆开关。' },
      { id:'d2', kind:'leatherChair',wall:'floor', pos:[-3.4, 0, -7.2], rot:Math.PI, deco:'值班椅，扶手上盘着旧毛毯。' },
      { id:'p1', kind:'plate',   wall:'w', pos:[-6.9, 1.7, -4.6], clue:'cl1', clue2:'cl2', name:'通车铭牌' },
      { id:'d3', kind:'monitor', wall:'w', pos:[-6.9, 1.6, -1.8], deco:'六块小屏对着江面，轿厢一点点挪。' },
      { id:'p2', kind:'gauge',   wall:'e', pos:[6.9, 1.6, -7.0], clue:'cl3', name:'转速表' },
      // 检修区（东墙）：维修台贴墙，零件盒上架，工具箱落地
      { id:'d4', kind:'workbench',wall:'e', pos:[5.9, 0, 0.8], deco:'维修台，扳手按号挂背板。' },
      { id:'d5', kind:'partsBox',wall:'floor', pos:[5.8, 0.90, 0.8], deco:'零件盒里是滑轮与绳卡。' },
      { id:'p3', kind:'toolbox', wall:'floor', pos:[5.4, 0, 3.8], clue:'cl4', name:'工具箱' },
      { id:'d6', kind:'cabinet', wall:'e', pos:[6.5, 0, -8.4], deco:'工具柜，安全黄漆。' },
      // 配电区（西墙）+ 索具
      { id:'d7', kind:'electricCab',wall:'w', pos:[-6.5, 0, 2.8], deco:'配电柜，高压警示牌。' },
      { id:'d8', kind:'hardHatRack',wall:'floor', pos:[-5.6, 0, 5.4], deco:'安全帽架：一黄一红。' },
      { id:'d9', kind:'toolbox', wall:'floor', pos:[-2.2, 0, 6.4], deco:'地上的索具备件箱。' },
      { id:'d10',kind:'cable',   wall:'n', pos:[-3.2, 2.2, -9.9], deco:'钢索穿墙而出，江风从洞口灌进来。' },
      { id:'d11',kind:'cable',   wall:'n', pos:[3.2, 2.2, -9.9],  deco:'另一根承重索。' },
      { id:'d12',kind:'lamp',    wall:'floor', pos:[3.6, 0, -5.8], deco:'落地探照灯，光柱扫过江面。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],     name:'备件保险柜' },
      { id:'d13',kind:'chest',   wall:'floor', pos:[5.4, 0, 7.6], rot:-Math.PI/2, deco:'军绿铁皮宝箱，黄漆喷着索道编号。' },
      { id:'d14',kind:'toolbox', wall:'floor', pos:[-4.8, 0, -7.0], deco:'控制台旁的备件箱，扳手露在外面。' },
      { id:'d15',kind:'gauge',   wall:'w', pos:[-6.9, 1.5, 5.6], deco:'墙上一只备用压力表，指针贴红区。' },
      { id:'d16',kind:'plantPot',wall:'floor', pos:[6.2, 0, 6.2], deco:'值班室窗台边一盆绿萝。' },
      // 后墙的传动组：两只锈红大飞轮 + 一束垂落的钢缆（一进门就该像机房）
      { id:'d17',kind:'flywheel', wall:'n', pos:[-4.55, 1.20, -9.9], deco:'锈红大飞轮，轮辐上的老漆一块块剥着。' },
      { id:'d18',kind:'flywheel', wall:'n', pos:[-2.65, 1.20, -9.9], deco:'与飞轮同轴的从动轮，转起来带动钢索。' },
      { id:'d19',kind:'steelCable',wall:'n', pos:[2.2, 1.45, -9.9], deco:'一束垂落的承重钢缆，端头挂着配重。' },
      // 绿色配电柜（六只表盘 + 指示灯 + 拉杆）+ 油桶
      { id:'d20',kind:'powerCab',wall:'n', pos:[4.4, 0, -9.4], deco:'绿色配电柜，六只表盘加一排指示灯和拉杆。' },
      { id:'d21',kind:'oilDrum', wall:'floor', pos:[6.3, 0, -4.6], deco:'一只机油桶，桶身两道箍都锈透了。' },
      { id:'d22',kind:'oilDrum', wall:'floor', pos:[6.3, 0, -3.85], deco:'旁边这只剩半桶底油。' },
      { id:'d23',kind:'hardHatRack',wall:'w', pos:[-6.3, 0, -7.6], deco:'备用的安全帽架，一黄一红。' },
      { id:'d24',kind:'gauge',   wall:'e', pos:[6.9, 1.5, 2.9], deco:'维修台正上方的转速表，指针在红区边缘抖。' },
      { id:'d25',kind:'partsBox',wall:'floor', pos:[5.75, 0.90, 0.8], deco:'工作台面上摊开的零件盒，卡箍按号排着。' },
      // 空间层次：机房中央两根工字钢柱 + 检修作业垫
      { id:'z1', kind:'steelColumn',wall:'floor', pos:[-2.5, 0, -0.4], deco:'工字钢立柱，螺栓上还留着出厂漆。' },
      { id:'z2', kind:'steelColumn',wall:'floor', pos:[ 2.5, 0, -0.4], deco:'对称的另一根钢柱。' },
      { id:'z3', kind:'rugRect',   wall:'floor', pos:[0, 0.002, 3.4], deco:'检修作业垫，边角磨得起毛。' },
      { id:'c1', kind:'toolbox',   wall:'floor', pos:[-1.5, 0, 3.4], deco:'垫子上摊开的工具盒。' }
    ]
  },
  {
    id:'lv6', area:'hongyadong', name:'洪崖洞 · 崖壁吊脚楼阁楼',
    img:'js/scenic/img/hongyadong.jpg',
    room:{ wallCol:'#452E28', floorCol:'#5A3830', accent:'#D23827', light:'#FFB35A', night:1,
           window:'e', theme:'吊脚楼', floor:'wood', wall:'wood',
           roof:'slope', roofDrop:0.78,
           lamps:[[-2.4,-6.0],[2.4,-6.0],[-2.4,4.4],[2.4,4.4]] },
    brief:'十一层吊脚楼里的一间阁楼，灯一开就像挂在崖上的千与千寻。层层叠叠，数字也层层叠叠。',
    safe:'1170', alarm:2, time:0, reward:{ coins:130, exp:75 },
    clues:[
      { id:'cl1', kind:'calc',   digits:[[0,1],[1,1]], text:'指示牌「依崖而建，共 11 层」——前两位 11。' },
      { id:'cl2', kind:'calc',   digits:[[2,7],[3,0]], text:'讲解牌「高差七十余米」取整 70——后两位 70。' },
      { id:'cl3', kind:'hidden', digits:[[2,7]], text:'灯笼骨架红签写着「七层」。', needLens:true },
      { id:'cl4', kind:'direct', digits:[[3,0]], text:'柜台上的对账单末位 0。' }
    ],
    props:[
      // 崖壁结构：两根承重横梁压在屋架下
      { id:'d1', kind:'beam',    wall:'floor', pos:[-2.4, 3.0, -3.6], rot:Math.PI/2, deco:'承崖大梁，木纹里嵌着崖灰。' },
      { id:'d2', kind:'beam',    wall:'floor', pos:[2.4, 3.0, -0.6], deco:'又一根横梁。' },
      // 西墙：指示牌 / 灯笼串 / 旧木柜 / 壁灯
      { id:'p1', kind:'sign',    wall:'w', pos:[-6.9, 1.7, -3.4], clue:'cl1', name:'楼层指示牌' },
      { id:'p3', kind:'lantern', wall:'w', pos:[-6.9, 2.3, 0.2], clue:'cl3', name:'崖壁红灯笼' },
      { id:'d3', kind:'lantern', wall:'w', pos:[-6.9, 2.3, -6.2], deco:'一串灯笼的首盏。' },
      { id:'d4', kind:'lantern', wall:'w', pos:[-6.9, 2.3, 3.4], deco:'一串灯笼的中盏。' },
      { id:'d5', kind:'oldCabinet',wall:'w', pos:[-6.6, 0, 5.8], deco:'靠崖旧木柜，柜门铜环。' },
      { id:'d13',kind:'wallLamp',wall:'w', pos:[-6.9, 1.9, 7.8], deco:'暖黄壁灯。' },
      // 中岛生活区：矮脚木桌 + 两只竹凳
      { id:'d15',kind:'rugRect', wall:'floor', pos:[-0.6, 0.002, 0.6], deco:'矮桌下铺一张草席。' },
      { id:'d6', kind:'woodTable',wall:'floor', pos:[-0.6, 0, 0.6], deco:'矮脚木桌，摆着茶点。' },
      { id:'d7', kind:'stool',   wall:'floor', pos:[-1.6, 0, 0.6], deco:'矮竹凳。' },
      { id:'d8', kind:'stool',   wall:'floor', pos:[-0.6, 0, 1.7],  deco:'矮竹凳。' },
      { id:'p4', kind:'counter', wall:'floor', pos:[-2.6, 0, 6.6], clue:'cl4', name:'吊脚柜台台账本' },
      // 东墙：手册牌 / 杂货架 / 糖画摊 / 暗格保险柜
      { id:'p2', kind:'plaque',  wall:'e', pos:[6.9, 1.6, -6.6], clue:'cl2', name:'讲解词手册牌' },
      { id:'d9', kind:'shelf',   wall:'e', pos:[6.5, 0, -8.4], deco:'杂货架，摆着糖画和泥人。' },
      { id:'d10',kind:'clayfigure',wall:'floor', pos:[6.4, 1.14, -8.4], deco:'架上一格一个胖娃儿泥人。' },
      { id:'d11',kind:'sugarcandy',wall:'floor', pos:[5.8, 0, -4.2], deco:'糖画小摊，转盘停在龙。' },
      { id:'d12',kind:'hiddenNook',wall:'floor', pos:[-4.6, 0, 8.2], deco:'地板暗格——撬开有惊喜。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],     name:'崖壁暗格保险柜' },
      { id:'d14',kind:'chest',   wall:'floor', pos:[5.4, 0, 7.6], rot:-Math.PI/2, deco:'柜旁红漆宝箱，箱面描金画着吊脚楼。' },
      { id:'d16',kind:'bench',   wall:'floor', pos:[-5.9, 0, 4.0], rot:Math.PI/2, deco:'靠崖长凳，坐着看江。' },
      { id:'d17',kind:'storageChest',wall:'floor', pos:[6.2, 0, -6.6], deco:'墙角樟木箱，压着旧棉被。' },
      { id:'d18',kind:'basket',  wall:'floor', pos:[-3.4, 0, 5.4], deco:'柜台边竹篮，装着干花椒。' },
      // 圆月洞门：这一关唯一的视觉记忆点——木雕圆框 + 细密花格 + 两侧栏杆，
      // 挂在东墙窗前（窗就在这段墙上），格子里正好透出窗外层层灯火
      { id:'d19',kind:'moongate', wall:'e', pos:[6.9, 1.42, -2.3], deco:'圆月洞门，外圈木雕回纹，门里就是满崖灯火。' },
      // 壁炉（带火光）+ 檐下辣椒玉米串 + 叠放的旧木箱
      { id:'d20',kind:'fireplace',wall:'w', pos:[-6.6, 0, 2.2], deco:'石砌壁炉，炉膛里的炭还红着。' },
      { id:'d21',kind:'chiliString',wall:'w', pos:[-6.85, 2.35, 1.2], deco:'壁炉边挂着红辣椒串。' },
      { id:'d22',kind:'cornString', wall:'w', pos:[-6.85, 2.40, -0.6], deco:'梁下挂的玉米串，檐口风一吹就晃。' },
      { id:'d23',kind:'crate',   wall:'floor', pos:[6.3, 0, 6.4], deco:'角落一只旧木箱，箱板裂着。' },
      { id:'d24',kind:'crate',   wall:'floor', pos:[6.3, 0.40, 6.4], deco:'上面又叠一只小的。' },
      // 矮炕桌上的茶具（有壶有碗，才像个"住着人"的阁楼）
      { id:'c1', kind:'teaset',  wall:'floor', pos:[-0.6, 0.76, 0.6], deco:'矮桌上摆着盖碗茶和茶海。' },
      // 空间层次：吊脚楼承重柱承住屋架，矮柜隔出糖画摊前的歇脚处
      { id:'z1', kind:'pillar',    wall:'floor', pos:[-2.45, 0, -1.6], deco:'吊脚楼承重柱，柱脚垫着石墩。' },
      { id:'z2', kind:'pillar',    wall:'floor', pos:[ 2.45, 0, -1.6], deco:'另一根承重柱，柱上钉着竹钉。' },
      { id:'z3', kind:'lowDivider',wall:'floor', pos:[ 3.5, 0, 2.6], deco:'半高矮柜，隔出糖画摊前的一小块歇脚处。' }
    ]
  },
  {
    id:'lv7', area:'liziba', name:'李子坝 · 穿楼公寓客厅',
    img:'js/scenic/img/liziba.jpg',
    room:{ wallCol:'#5D5244', floorCol:'#6A5B48', accent:'#8A7A68', light:'#FFE4B5',
           window:'e', theme:'穿楼', floor:'parquet', wall:'plaster',
           paper:'floral', trainPass:1,
           lamps:[[-2.4,-5.8],[2.4,-5.8],[-2.4,4.2],[2.4,4.2]] },
    brief:'轨道从客厅中间穿过的公寓。住户说：先把轨道修好，再围着它盖的楼——密码也藏在"穿过"里。',
    safe:'2806', alarm:2, time:60,
    timeNote:'轻轨 60 秒后穿楼而过，那阵震动会震塌藏线索的夹层——限时！',
    reward:{ coins:140, exp:80 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,2],[1,8]], text:'门牌「28 号 · 轨道 2 号线」——前两位 28。' },
      { id:'cl2', kind:'direct', digits:[[2,0],[3,6]], text:'时刻表「末班 06 点整」——后两位 06。' },
      { id:'cl3', kind:'hidden', digits:[[1,8]], text:'沙发垫缝一枚轨道纪念章，背面 8。', needLens:true },
      { id:'cl4', kind:'lock',   digits:[[3,6]], text:'工具箱里车票夹：尾号 6。', keyFrom:'p6' }
    ],
    props:[
      // 客厅区（西）：沙发背靠南墙面向北，茶几与地毯在前面
      { id:'d1', kind:'rugPersian', wall:'floor', pos:[-2.0, 0.002, 6.4], deco:'波斯地毯，深蓝底上织着绛红团花。' },
      { id:'p3', kind:'sofaLace',wall:'floor', pos:[-2.0, 0, 7.4], rot:Math.PI, clue:'cl3', name:'蕾丝沙发' },
      { id:'d2', kind:'coffee',  wall:'floor', pos:[-2.0, 0, 6.0], deco:'茶几上摊着一本轨道杂志。' },
      { id:'d3', kind:'wallRail',wall:'w', pos:[-6.9, 1.2, -2.0], deco:'客厅一侧一道轨道窗，风先到，车再到。' },
      { id:'p1', kind:'doorplate',wall:'w', pos:[-6.9, 1.8, 4.6], clue:'cl1', name:'住户门牌' },
      { id:'p2', kind:'timetable',wall:'e', pos:[6.9, 1.6, -7.0], clue:'cl2', name:'列车时刻表' },
      // 餐厨区（东南）：小餐桌居中，冰箱与一字橱柜贴墙
      { id:'d4', kind:'diningSet',wall:'floor', pos:[4.2, 0, 3.2], deco:'小餐桌配两椅，台面有杯垫圈。' },
      { id:'d5', kind:'fridge',  wall:'e', pos:[6.4, 0, -8.6], deco:'冰箱门上贴着水电单。' },
      { id:'d6', kind:'kitchen', wall:'s', pos:[4.4, 0, 9.4], rot:Math.PI, deco:'一字橱柜，锅还坐在灶上。' },
      // 书房角（西南）：书架贴西墙，车模架上，鞋柜与老电视贴南墙
      { id:'d7', kind:'bookcase',wall:'w', pos:[-6.5, 0, 5.4], deco:'书架，轨道杂志占了半层。' },
      { id:'d8', kind:'modelTrain',wall:'floor', pos:[-6.2, 1.40, 5.4], deco:'架上一列红白车模。' },
      { id:'d9', kind:'shoeCabinet',wall:'floor', pos:[1.8, 0, 9.2], deco:'鞋柜，两双布鞋歪着。' },
      { id:'d10',kind:'tvLace',  wall:'floor', pos:[-3.0, 0, 9.2], rot:Math.PI, deco:'老电视，蕾丝盖布垂在屏前，雪花屏还在响。' },
      { id:'d11',kind:'lamp',    wall:'floor', pos:[4.8, 0, -3.6], deco:'落地灯。' },
      { id:'p6', kind:'plant',   wall:'floor', pos:[5.8, 0, -6.6], key:'k1', name:'大花盆（土里插着一把钥匙）' },
      { id:'p4', kind:'toolbox', wall:'floor', pos:[3.4, 0, -4.6], locked:true, clue:'cl4', name:'上锁的工具箱' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],     name:'轨道检修保险柜' },
      { id:'d12',kind:'chest',   wall:'floor', pos:[5.2, 0, 7.6], rot:-Math.PI/2, deco:'检修宝箱，箱盖刷着 2 号线标志色。' },
      { id:'d13',kind:'framedPhoto',wall:'w', pos:[-6.9, 1.7, 6.6], deco:'墙上全家福，背景是穿过楼的那列车。' },
      { id:'d14',kind:'plant',   wall:'floor', pos:[6.3, 0, 5.4], deco:'窗边一盆绿萝，垂下来半米。' },
      { id:'d15',kind:'stool',   wall:'floor', pos:[5.6, 0, 4.4], deco:'餐桌旁加的一只塑料凳。' },
      // 生活气补陈设：亮青鱼缸（冷光）、红保温瓶×2
      { id:'d16',kind:'fishTank',wall:'floor', pos:[-6.1, 0, 1.6], deco:'亮青色鱼缸，灯一开冷光打在墙上。' },
      { id:'d17',kind:'thermos', wall:'floor', pos:[-2.52, 0.42, 6.18], deco:'茶几上的红保温瓶，瓶塞有点歪。' },
      { id:'d18',kind:'thermos', wall:'floor', pos:[4.42, 0.78, 3.22], deco:'餐桌上又一只红保温瓶。' },
      // 空间层次：客厅 / 餐厨各加一道半高矮柜，茶几上补两件生活小物
      { id:'z1', kind:'lowDivider',wall:'floor', pos:[-3.4, 0, 4.6], deco:'半高鞋柜兼隔断，客厅和餐厨就此分开。' },
      { id:'z2', kind:'lowDivider',wall:'floor', pos:[ 3.4, 0, 5.6], deco:'另一侧隔断，柜面搁着钥匙盘。' },
      { id:'c1', kind:'bookStack', wall:'floor', pos:[-2.2, 0.42, 6.0], deco:'茶几上摊着的轨道杂志。' },
      { id:'c2', kind:'teacup',    wall:'floor', pos:[-1.75, 0.42, 6.1], deco:'半杯凉透的茶。' }
    ]
  },
  {
    id:'lv8', area:'cikou', name:'磁器口 · 麻花铺后屋',
    img:'js/scenic/img/cikou.jpg',
    room:{ wallCol:'#6A5C4A', floorCol:'#42301E', accent:'#B5632C', light:'#FFC070',
           window:'w', theme:'古镇', floor:'stone', wall:'brick',
           ceil:'beam', flourBeam:1,
           lamps:[[-2.4,-6.0],[2.4,-6.0],[-2.4,3.6],[2.4,3.6]] },
    brief:'青石板老街尽头的麻花铺后屋，账本记了三代。老师傅说：老铺的号子，就是柜子的号子。',
    safe:'9612', alarm:2, time:60,
    timeNote:'赶场天人多眼杂，60 秒内破柜，不然老师傅收摊锁门。',
    reward:{ coins:150, exp:85 },
    clues:[
      { id:'cl1', kind:'direct', digits:[[0,9],[1,6]], text:'账台老账本扉页批注「店内自记 96 年开铺」——前两位 96。' },
      { id:'cl2', kind:'direct', digits:[[2,1],[3,2]], text:'价目招牌「陈麻花 · 第 12 代传人」——后两位 12。' },
      { id:'cl3', kind:'hidden', digits:[[0,9]], text:'面粉缸底刻着 9，是老师傅的记号。', needLens:true },
      { id:'cl4', kind:'lock',   digits:[[1,6]], text:'钱箱里地契折角处：6。', keyFrom:'p7' }
    ],
    props:[
      // 制作区（中）：案板居中，两只面缸分列左右，竹筛摆在案上
      { id:'d17',kind:'rugRect', wall:'floor', pos:[0, 0.002, 0.6], deco:'案板下垫一块旧麻布。' },
      { id:'d1', kind:'kneadTable',wall:'floor', pos:[0, 0, 0.6], rot:Math.PI, deco:'大案板，木纹里都是干面。' },
      { id:'d2', kind:'bambooTray',wall:'floor', pos:[0.4, 0.82, 0.6], deco:'竹筛里排着拧好的麻花。' },
      { id:'d3', kind:'flourJar',wall:'floor', pos:[1.9, 0, 0.6], deco:'酱色陶缸，盖子斜搭着。' },
      { id:'p3', kind:'flourJar',wall:'floor', pos:[-1.9, 0, 0.6], clue:'cl3', name:'面粉缸' },
      // 油炸区（西北，避开传送门中轴）：灶贴西墙，面袋靠墙码放
      { id:'d4', kind:'stove',   wall:'floor', pos:[-5.4, 0, -5.2], rot:Math.PI/2, deco:'炸锅还温着，香飘到前街。' },
      { id:'d5', kind:'flourSack',wall:'floor', pos:[-6.2, 0, -2.2], deco:'靠墙面粉袋。' },
      { id:'d6', kind:'flourSack',wall:'floor', pos:[-5.9, 0, -1.4], deco:'面袋扎着口。' },
      // 卖货区（南）：账台小几贴西墙，柜台临街一字排开
      { id:'d7', kind:'sideTable',wall:'w', pos:[-6.4, 0, 3.6], deco:'账台小几，摊着老账本。' },
      { id:'p1', kind:'ledger',  wall:'floor', pos:[-6.4, 0.78, 3.6], clue:'cl1', name:'三代老账本' },
      { id:'p7', kind:'counter', wall:'floor', pos:[-2.0, 0, 5.8], key:'k1', name:'卖货柜台（抽屉里一把钱箱钥匙）' },
      { id:'p4', kind:'cashbox', wall:'floor', pos:[-2.0, 0.95, 5.8], locked:true, clue:'cl4', name:'上锁的钱箱' },
      // 柜台上两件招牌道具：铜天平 + 大算盘（隔着钱箱一左一右）
      { id:'d18',kind:'bronzeBalance',wall:'floor', pos:[-2.62, 0.95, 5.8], deco:'柜台上的铜天平，吊盘里搁着一枚砝码。' },
      { id:'d19',kind:'abacusBig',wall:'floor', pos:[-1.30, 0.95, 5.8], deco:'柜台上的大算盘，九档算珠被摸得发亮。' },
      { id:'d20',kind:'tinBox',  wall:'floor', pos:[-1.42, 0.95, 6.05], deco:'柜台角的印花铁盒，装着零钱。' },
      { id:'d8', kind:'oldScale',wall:'floor', pos:[0.6, 0, 5.8], deco:'老式磅秤，砣绳磨得发亮。' },
      { id:'d9', kind:'basket',  wall:'floor', pos:[1.9, 0, 5.8], deco:'竹筐压着两把麻花。' },
      { id:'d21',kind:'mahuaPile',wall:'floor', pos:[-0.55, 0.82, 0.78], deco:'案板上刚出锅的一堆麻花。' },
      { id:'p2', kind:'sign',    wall:'e', pos:[6.9, 1.8, -0.8], clue:'cl2', name:'陈麻花价目招牌' },
      { id:'d10',kind:'mahuaShelf',wall:'e', pos:[6.5, 0, 2.8], deco:'货架上麻花成品和纸袋码齐。' },
      // 三面木货架堆满麻花（西 / 东 / 北各一排），陈设密度靠这一圈撑起来
      { id:'d22',kind:'mahuaRack',wall:'w', pos:[-6.5, 0, 0.4], deco:'整墙木货架，三层麻花堆得冒尖，夹着布袋和铁盒。' },
      { id:'d23',kind:'mahuaRack',wall:'e', pos:[6.5, 0, -4.0], deco:'东墙又一排货架，麻花一层压一层。' },
      { id:'d24',kind:'mahuaRack',wall:'n', pos:[-3.9, 0, -9.3], deco:'北墙货架，靠门那头的麻花堆得最高。' },
      { id:'d25',kind:'mahuaRack',wall:'n', pos:[ 3.9, 0, -9.3], deco:'北墙对称的另一排货架。' },
      { id:'d26',kind:'mahuaPile',wall:'floor', pos:[4.1, 0.82, 0.6], deco:'案板另一头也堆着一筐麻花。' },
      // 露明木梁下一排红纸幡
      { id:'d27',kind:'paperFlag',wall:'n', pos:[-5.4, 2.60, -9.9], deco:'梁下挂的红纸幡，墨书「陈麻花」。' },
      { id:'d28',kind:'paperFlag',wall:'n', pos:[-4.4, 2.60, -9.9], deco:'又一幅红纸幡。' },
      { id:'d29',kind:'paperFlag',wall:'n', pos:[ 4.4, 2.60, -9.9], deco:'梁下的红纸幡被门风吹得斜一点。' },
      { id:'d30',kind:'paperFlag',wall:'n', pos:[ 5.4, 2.60, -9.9], deco:'最后一幅红纸幡。' },
      { id:'d11',kind:'lantern', wall:'w', pos:[-6.9, 2.5, 6.8], deco:'门楣红灯笼。' },
      { id:'d12',kind:'latticeWindow',wall:'w', pos:[-6.9, 1.7, -6.8], deco:'木窗对着老街，人声顺风飘进来。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],    name:'后屋保险柜' },
      { id:'d13',kind:'chest',   wall:'floor', pos:[5.4, 0, 7.6], rot:-Math.PI/2, deco:'三代传下来的钱箱宝匣，箱面刻着缠枝麻花纹。' },
      { id:'d14',kind:'basket',  wall:'floor', pos:[3.4, 0, 2.4], deco:'竹筐里堆着牛皮纸袋。' },
      { id:'d15',kind:'storageChest',wall:'floor', pos:[-6.1, 0, 7.6], deco:'墙角老木箱，压着过年用的红纸。' },
      { id:'d16',kind:'flourSack',wall:'floor', pos:[4.6, 0, -3.0], deco:'靠门码着一袋新面。' },
      // 空间层次：两根桐油木柱夹住制作区，矮柜隔开账台
      { id:'z1', kind:'pillar',    wall:'floor', pos:[-2.45, 0, 0.6], deco:'铺子中段的木柱，裹着防潮的桐油纸。' },
      { id:'z2', kind:'pillar',    wall:'floor', pos:[ 2.45, 0, 0.6], deco:'另一根木柱，柱上挂着麻绳。' },
      { id:'z3', kind:'lowDivider',wall:'floor', pos:[-4.2, 0, 3.4], deco:'矮柜隔出账台与制作区。' }
    ]
  },
  {
    id:'lv9', area:'huangjueping', name:'黄桷坪 · 涂鸦工作室',
    img:'js/scenic/img/huangjueping.jpg',
    room:{ wallCol:'#3A3A44', floorCol:'#44444E', accent:'#4AA8D8', light:'#C8E8FF',
           window:'e', theme:'艺术', floor:'concrete', wall:'concrete',
           spray:1, paint:1, skylight:1,
           lamps:[[-2.6,-6.0],[2.6,-6.0],[-2.6,3.0],[2.6,3.0]] },
    brief:'整条街的墙都是画的，这间工作室也是。1.25 公里的长卷里，藏着画师留下的四位暗号。',
    safe:'1250', alarm:3, time:90,
    timeNote:'颜料未干，90 秒内看完线索，不然你踩到的画就毁了。',
    reward:{ coins:160, exp:90 },
    clues:[
      { id:'cl1', kind:'calc',   digits:[[0,1],[1,2],[2,5]], text:'草图标注「全长一点二五公里」——前三位 125。' },
      { id:'cl2', kind:'direct', digits:[[3,0]], text:'（同一草图）末尾补零成四位：0。' },
      { id:'cl3', kind:'hidden', digits:[[2,5]], text:'画布背面铅笔稿写着 5。', needLens:true },
      { id:'cl4', kind:'lock',   digits:[[1,2]], text:'颜料柜里购货单号 12。', keyFrom:'p6' }
    ],
    props:[
      // 创作区（中）：创作桌居中，洗笔罐搁桌角
      { id:'d1', kind:'artDesk', wall:'floor', pos:[-0.6, 0, 0.4], rot:Math.PI, deco:'创作桌摊着草图和半干的作品。' },
      { id:'d2', kind:'paintBucket',wall:'floor', pos:[0.35, 0.78, 0.1], deco:'桌边一罐洗笔水，浑得像长江。' },
      { id:'p1', kind:'sketch',  wall:'w', pos:[-6.9, 1.7, -3.0], clue:'cl1', clue2:'cl2', name:'长卷草图' },
      { id:'d3', kind:'graffiti',wall:'w', pos:[-6.6, 0, 0.6], rot:Math.PI/2, deco:'整面墙是 2007 年罗中立带队画的涂鸦。' },
      { id:'p2', kind:'easel',   wall:'floor', pos:[2.6, 0, 2.6], rot:-Math.PI/2, clue:'cl3', name:'画架·画布' },
      { id:'d4', kind:'easel',   wall:'floor', pos:[5.2, 0, -2.4], rot:-Math.PI/2, deco:'另一架：未完成的山城夜景。' },
      { id:'d17',kind:'easel',   wall:'floor', pos:[3.9, 0, -7.2], rot:-Math.PI/2, deco:'第三架画架，画布上是半幅涂鸦小样。' },
      { id:'d5', kind:'ladderA', wall:'floor', pos:[-3.8, 0, -5.4], deco:'人字梯，还挂着几支刷子。' },
      // 储物区（东墙）：颜料柜贴墙，桶上挂着钥匙
      { id:'p4', kind:'paintcab',wall:'e', pos:[6.6, 0, 0.6], clue:'cl4', name:'颜料柜', locked:true },
      { id:'p6', kind:'paintBucket',wall:'floor', pos:[5.8, 0, -1.6], key:'k1', name:'颜料桶（桶沿挂着柜门钥匙）' },
      { id:'d6', kind:'canvasStack',wall:'s', pos:[2.2, 0, 9.2], rot:Math.PI, deco:'画布收纳架，空白与半成品混杂。' },
      // 颜料架（成排颜料瓶）+ 油漆桶堆 + 滑板：把"工作室"堆起来
      { id:'d18',kind:'paintRack',wall:'w', pos:[-6.45, 0, -6.6], deco:'颜料架上成排的颜料瓶，标签都糊了。' },
      { id:'d19',kind:'paintRack',wall:'n', pos:[-3.2, 0, -9.3], deco:'北墙又一架颜料，瓶盖按色相排过。' },
      { id:'d20',kind:'paintRack',wall:'e', pos:[6.45, 0, -6.4], deco:'东墙颜料架，顶上搁着两支喷罐。' },
      { id:'d21',kind:'paintDrums',wall:'floor', pos:[-5.9, 0, 6.2], deco:'角落堆着的油漆桶，桶壁挂着漆痕。' },
      { id:'d22',kind:'paintDrums',wall:'floor', pos:[5.7, 0, 6.4], deco:'又一堆油漆桶，三只叠了两层。' },
      { id:'d23',kind:'skateboard',wall:'floor', pos:[4.7, 0, 8.7], rot:0.4, deco:'滑板平放在地上，砂纸面磨得发白。' },
      // 休息角（南西）：旧沙发背靠南墙，地毯铺在沙发前
      { id:'d8', kind:'rugRect', wall:'floor', pos:[-3.4, 0.002, 6.6], deco:'地上旧毯溅满颜料。' },
      { id:'d7', kind:'oldSofa', wall:'floor', pos:[-3.4, 0, 7.8], rot:Math.PI, deco:'旧布沙发，垫子上都是颜料点。' },
      { id:'d9', kind:'posterWall',wall:'n', pos:[-4.4, 1.7, -9.9], deco:'艺术海报钉在墙上（偏西避开传送门）。' },
      { id:'d10',kind:'plant',   wall:'floor', pos:[6.2, 0, 4.6], deco:'龟背竹，叶上喷了金漆。' },
      { id:'d11',kind:'lamp',    wall:'floor', pos:[6.2, 0, 3.2], deco:'摄影补光灯支在角落。' },
      { id:'d12',kind:'swatch',  wall:'w', pos:[-6.9, 1.5, 5.4], deco:'色卡贴满半面墙，主色是群青。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],     name:'作品登记保险柜' },
      { id:'d13',kind:'chest',   wall:'floor', pos:[5.4, 0, 7.6], rot:-Math.PI/2, deco:'画箱改的宝箱，箱面刷满一层层颜料纹。' },
      { id:'d14',kind:'basket',  wall:'floor', pos:[-5.6, 0, 4.0], deco:'地上竹篓，插着几卷画纸。' },
      { id:'d15',kind:'canvasStack',wall:'floor', pos:[6.0, 0, 6.2], rot:-Math.PI/2, deco:'墙边又一摞画布。' },
      { id:'d16',kind:'stool',   wall:'floor', pos:[-1.6, 0, 3.2], deco:'画架旁一张旧木凳。' },
      // 空间层次：厂房钢柱 + 铺地的工作垫（颜料蹭得到处都是）
      { id:'z1', kind:'steelColumn',wall:'floor', pos:[-2.5, 0, 0.8], deco:'厂房留下的钢柱，柱身被颜料蹭过。' },
      { id:'z2', kind:'steelColumn',wall:'floor', pos:[ 2.5, 0, 0.8], deco:'对称的另一根钢柱。' },
      { id:'z3', kind:'rugRect',   wall:'floor', pos:[0.4, 0.002, 3.4], deco:'画布铺地当工作垫，边角沾满颜料。' }
    ]
  },
  {
    id:'lv10', area:'nanshan', name:'南山一棵树 · 星空观景台',
    img:'js/scenic/img/nanshan.jpg',
    room:{ wallCol:'#3E3428', floorCol:'#4A3A28', accent:'#3E8E5E', light:'#E8D6A8', night:1, open:1,
           window:'w', theme:'观景平台', floor:'deck', wall:'wood',
           hutW:2.2, turned:1, paperLantern:1, worn:1, tree:1,
           lamps:[[-2.6,-6.0],[2.6,-6.0],[-2.6,4.0],[2.6,4.0]] },
    brief:'看夜景的制高点，整座重庆摊在脚底下。守林人的木屋里，密码就是这片灯火的坐标。',
    safe:'3605', alarm:3, time:120,
    timeNote:'天光将亮，120 秒内开柜——天亮后游客涌入，观景台就守不住了。',
    reward:{ coins:200, exp:120 },
    clues:[
      { id:'cl1', kind:'calc',   digits:[[0,3],[1,6],[2,0]], text:'导览图「可 360 度俯瞰渝中半岛」——前三位 360。' },
      { id:'cl2', kind:'direct', digits:[[3,5]], text:'（同一导览图）编号 NO.5 号机位——末位 5。' },
      { id:'cl3', kind:'hidden', digits:[[2,0]], text:'望远镜目镜刻度正对 0。', needLens:true },
      { id:'cl4', kind:'lock',   digits:[[1,6]], text:'巡山日志锁在书桌里：6 号界桩。', keyFrom:'p6' }
    ],
    props:[
      // 北：半开放观景面——整面窗 + 栏杆 + 石狮
      { id:'d0', kind:'window',  wall:'n', pos:[0, 1.9, -9.9], deco:'一整面窗对着渝中半岛，灯火像打翻的星河。' },
      { id:'d1', kind:'railing', wall:'n', pos:[-4.2, 0, -9.5], deco:'观景栏杆（西段）。' },
      { id:'d2', kind:'railing', wall:'n', pos:[4.2, 0, -9.5],  deco:'观景栏杆（东段）。' },
      { id:'d3', kind:'railing', wall:'w', pos:[-6.7, 0, -4.6], rot:Math.PI/2, deco:'侧面栏杆。' },
      { id:'d4', kind:'stoneLion',wall:'floor', pos:[-6.0, 0, -7.8], deco:'小石狮蹲在栏杆头。' },
      // 观景带：两排长椅面北看夜景，中间小圆桌
      { id:'d5', kind:'parkBench',wall:'floor', pos:[-2.9, 0, -8.5], rot:Math.PI, deco:'木长椅正对半岛天际线。' },
      { id:'d6', kind:'parkBench',wall:'floor', pos:[2.9, 0, -8.5], rot:Math.PI, deco:'又一排长椅。' },
      { id:'d7', kind:'deckTable',wall:'floor', pos:[0, 0, -3.6],    deco:'小圆桌配两只椅。' },
      { id:'p2', kind:'scope',   wall:'floor', pos:[-6.4, 0, -2.2], clue:'cl3', name:'观景望远镜' },
      { id:'d19',kind:'astroScope',wall:'floor', pos:[-2.2, 0, 3.2], rot:Math.PI/2, deco:'三脚架天文望远镜，镜筒斜指着牛郎星。' },
      { id:'p1', kind:'guide',   wall:'e', pos:[6.9, 1.7, -3.0], clue:'cl1', clue2:'cl2', name:'景区导览牌' },
      // 木屋服务区（东南）：守林人书桌靠墙，藤椅在桌前
      { id:'p4', kind:'desk',    wall:'floor', pos:[3.4, 0, 3.6], locked:true, clue:'cl4', name:'上锁的守林人书桌' },
      { id:'d8', kind:'chair',   wall:'floor', pos:[3.4, 0, 4.9], rot:Math.PI, deco:'藤椅，扶手上搭着旧毛毯。' },
      { id:'d9', kind:'shelf',   wall:'e', pos:[6.5, 0, 1.2],   deco:'杂物架：望远镜和三脚架。' },
      { id:'p6', kind:'stove',   wall:'floor', pos:[-6.1, 0, 6.8], key:'k1', name:'火塘（火钳旁搁着一把钥匙）' },
      { id:'d10',kind:'board',   wall:'floor', pos:[-6.3, 0, 4.8], deco:'巡山木牌：「一棵树 · 树龄五十年」。' },
      { id:'d11',kind:'logSeat', wall:'floor', pos:[-5.4, 0, 1.8], deco:'一段原木坐凳。' },
      { id:'d12',kind:'potted',  wall:'floor', pos:[6.2, 0, -6.4], deco:'迎客松盆景。' },
      { id:'d13',kind:'lamp',    wall:'floor', pos:[1.8, 0, 0.2],  deco:'暖黄景观灯。' },
      { id:'d14',kind:'clock',   wall:'s', pos:[-1.8, 2.1, 9.9],  deco:'木屋挂钟指向夜里十一点。' },
      { id:'p5', kind:'safe',    wall:'e', pos:[6.6, 0, 8.9],      name:'守林人保险柜' },
      { id:'d15',kind:'chest',   wall:'floor', pos:[5.4, 0, 7.6], rot:-Math.PI/2, deco:'守林人的木宝箱，箱面烙着一棵树和一整片星河。' },
      { id:'d16',kind:'potted',  wall:'floor', pos:[-5.2, 0, 5.6], deco:'屋角一盆罗汉松。' },
      { id:'d17',kind:'logSeat', wall:'floor', pos:[-2.2, 0, 4.0], deco:'又一段原木凳。' },
      { id:'d18',kind:'stoneLion',wall:'floor', pos:[6.0, 0, -7.8], deco:'东侧栏杆头也蹲着一只小石狮。' },
      // 空间层次：廊架木柱把观景台分成远景带与木屋服务区
      { id:'z1', kind:'pillar',    wall:'floor', pos:[-2.6, 0, 2.4], deco:'廊架木柱，缠着一圈老藤。' },
      { id:'z2', kind:'pillar',    wall:'floor', pos:[ 2.6, 0, 2.4], deco:'另一根廊柱，柱头挂着风铃。' }
    ]
  },
  {
    id:'lv11', area:'', name:'第 11 间密室 · 敬请期待',
    img:'', comingSoon:true,
    brief:'下一间密室正在装修——听说藏在更深的山城巷子里。',
    safe:'', alarm:0, time:0, reward:{ coins:0, exp:0 }, clues:[], props:[]
  }
];

function levelById(id){
  for (var i=0;i<LEVELS.length;i++) if (LEVELS[i].id === id) return LEVELS[i];
  return null;
}

var CODE_LEN = 4;
var STAMINA = { MAX: 5, COST_PER_RUN: 1 };
var RANK_SEED = [
  { name:'朝天门棒棒', score:520 },
  { name:'小面二两',   score:430 },
  { name:'索道夜班',   score:360 },
  { name:'洪崖洞主',   score:280 },
  { name:'黄葛树下的猫', score:150 }
];
var STORE_KEY = 'tqz_treasure_v2';

module.exports = {
  ITEMS: ITEMS, itemById: itemById,
  ROOM: ROOM, PORTAL: PORTAL,
  LEVELS: LEVELS, levelById: levelById,
  CODE_LEN: CODE_LEN,
  STAMINA: STAMINA,
  RANK_SEED: RANK_SEED,
  STORE_KEY: STORE_KEY
};
