/* ==========================================================================
   presets.js —— 预置数据（S5「雾隐长生」）

   ★ 这里全部是「初始值」，不是写死的规则。
     页面上每一项都能改名、改数字、增删条目；改了存进 data.json，
     下次打开用你自己的，不再读这里。
     想整套换版本（S6 来了）就改这个文件，或者在页面上逐个改。

   数据来源：用户提供的游戏截图 + 官方 S5 更新公告（17173，2026-12-16）。
   ========================================================================== */

const PRESET = {

  /* ------------------------------------------------------------ 赛季 */
  season: {
    id: 'S5',
    name: '雾隐长生',
    startAt: '2026-12-16',
    levelCap: 75,
    note: '四条轨道自由选择，任意一条走满都能达成周活跃目标（游戏内原文「自在仙途」）'
  },

  /* ------------------------------------------------- 职业（7 门派 × 2 心法）
     工具原来只有 5 个门派、没分支，定位不准。
     按官方职业调整公告补齐，并新增 S5 门派「青丘」。
     C / T / milk 可多选，编辑页「职业与定位」能改能删。 */
  jobs: [
    { name: '青云·雷', C: true,  T: false, milk: false },
    { name: '青云·剑', C: true,  T: false, milk: false },
    { name: '鬼王·罡', C: false, T: true,  milk: false },
    { name: '鬼王·煞', C: true,  T: false, milk: false },
    { name: '灵汐·灵', C: true,  T: false, milk: false },
    { name: '灵汐·汐', C: false, T: false, milk: true  },
    { name: '天音·镇', C: false, T: true,  milk: false },
    { name: '天音·净', C: false, T: false, milk: true  },
    { name: '焚香·炎', C: true,  T: false, milk: false },
    { name: '焚香·咒', C: true,  T: false, milk: false },
    { name: '合欢·月', C: true,  T: false, milk: false },
    { name: '合欢·影', C: true,  T: false, milk: false },
    { name: '青丘·翎', C: true,  T: false, milk: false },  /* S5 新职业：远程弓箭 */
    { name: '青丘·狐', C: false, T: true,  milk: false }   /* S5 新职业：近战灵狐护盾 */
  ],

  /* ------------------------------------------- 星历 · 本周要务（4 轨道）
     track = 大项，task = 小项。
     need  = 达成所需次数（游戏里的 x/3、x/10、x/20）
     act   = 完成后一次性给的活跃度积分（只领一次，多打不加）
     alias = 昵称，填了显示成「名字（昵称）」，留空不显示括号 */
  tracks: [
    {
      id: 'zx', name: '斩妖诛邪', alias: '孤星启明·锋芒',
      tasks: [
        { id: 'zx1', name: '（一）', alias: '', need: 3,  act: 600,
          desc: '本周通关 3 次雾隐长生版本 5人大型副本（鬼戏幻伶台、碎妄覆长生）' },
        { id: 'zx2', name: '（二）', alias: '', need: 3,  act: 600,
          desc: '本周通关 3 次雾隐长生版本 10人团本（千骸化烈蛊、酆都问生死、冥殿断轮回）' },
        { id: 'zx3', name: '（三）', alias: '', need: 3,  act: 800,
          desc: '本周累计通关任意天墟秘境 3 次' }
      ]
    },
    {
      id: 'fs', name: '浮生闲趣', alias: '舜华',
      tasks: [
        { id: 'fs1', name: '（一）', alias: '', need: 2,  act: 200,
          desc: '本周完成 尸雾侵袭 / 邪枭事件 / 伏魔净煞，合计 2 次' },
        { id: 'fs2', name: '（二）', alias: '', need: 3,  act: 500,
          desc: '本周累计领取 破雾灵祝 3 次（也是银两袋来源之一）' },
        { id: 'fs3', name: '（三）', alias: '', need: 10, act: 600,
          desc: '本周累计参与 瘴地诡录·靖邪 10 次（死亡沼泽，每天 8 点刷新，每批随机 6 个事件）' },
        { id: 'fs4', name: '（四）', alias: '', need: 20, act: 700,
          desc: '本周累计 寻珍 20 次' }
      ]
    },
    {
      id: 'wd', name: '问道试龙', alias: '玉尾·壹',
      tasks: [
        /* 截图里没展开，留空。编辑页自己加小项即可。 */
      ]
    },
    {
      id: 'qx', name: '群雄争锋', alias: '一阶·锻身',
      tasks: [
        { id: 'qx1', name: '（一）', alias: '', need: 3, act: 200,
          desc: '本周累计参与 烽行险道 3 次（北荒战云限时玩法）' },
        { id: 'qx2', name: '（二）', alias: '', need: 1, act: 500,
          desc: '本周参与 暮野封妖 1 次' },
        { id: 'qx3', name: '（三）', alias: '', need: 5, act: 600,
          desc: '本周累计完成 北荒战云 5 次' },
        { id: 'qx4', name: '（四）', alias: '', need: 1, act: 700,
          desc: '本周参与 帮派联赛 / 冥滩问战 1 次' }
      ]
    }
  ],

  /* 每条轨道走满都是 2000 活跃 —— 用来校验你改完数字有没有填错 */
  trackTotals: { zx: 2000, fs: 2000, qx: 2000 },

  /* ------------------------------------------------ 周活跃档位（真实数值）
     游戏原文：完成周常任务获取活跃度积分，达成积分后获得对应奖励。
     val = 该档直接发的银两 */
  tiers: [
    { at: 500,  name: '活跃宝箱①', val: 750,
      items: '银两×750、社交碎片×30、仙引灵券×1、云游珍藏盲盒Ⅰ×1、元气×400' },
    { at: 1000, name: '活跃宝箱②', val: 2000,
      items: '银两×2000、全精符×20、仙引灵券×1、云游珍藏盲盒Ⅰ×1、元气×600' },
    { at: 1500, name: '活跃宝箱③', val: 5000,
      items: '银两×5000、玄阴月魄×4、云游珍藏盲盒Ⅰ×1、精魄自选礼包·良×15、元气×800' },
    { at: 2000, name: '活跃宝箱④', val: 12250,
      items: '银两×12250、机巧囊·一×1、云游珍藏盲盒Ⅱ×2、精魄自选礼包·珍×20、元气×1200' }
  ],

  /* ------------------------------------------------ 银两袋（独立一条线） */
  bag: {
    name: '每周银两袋',
    cap: 10,
    value: 10000,   /* 使用：获得 10000 银两 */
    desc: '珍品·货币物品·拾取后绑定。在小队副本、天墟秘境、团队副本、竞技应龙以上段位获胜获取，每周最多 10 个，不可售店。',
    /* 四个官方「获取途径」，仅作勾选/填写时的提示标签 */
    sources: ['副本宝箱', '荒陆争锋', '龙骧竞斗', '破雾灵祝']
  },

  /* ------------------------------------------------------- 副本清单
     diff  = 难度系列（普通 / 困难 / 天墟）
     need  = 本周奖励位数量（游戏里的 0/3 指 3 个 Boss 的奖励，不是打 3 次本）
     bosses= 奖励位名称，仅作显示备注，可留空
     act   = 打满 need 给多少活跃；0 = 不给活跃（活跃一律走「本周要务」）
     dropPer= 每次通关掉几个银两袋（0/1/2/3/4 下拉） */
  dungeonCats: [
    {
      id: 'd5n', name: '5人小队 · 普通',
      dungeons: [
        { id: 'n5d', name: '鬼戏幻伶台', diff: '普通', need: 3, bosses: [], act: 0, dropPer: 0 },
        { id: 'n5e', name: '碎妄覆长生', diff: '普通', need: 3, bosses: [], act: 0, dropPer: 0 }
      ]
    },
    {
      id: 'd5h', name: '5人小队 · 困难',
      dungeons: [
        { id: 'h5d', name: '鬼戏幻伶台', diff: '困难', need: 3, bosses: [], act: 0, dropPer: 1 },
        { id: 'h5e', name: '碎妄覆长生', diff: '困难', need: 3, bosses: [], act: 0, dropPer: 1 }
      ]
    },
    {
      id: 'd10n', name: '10人团队 · 普通',
      dungeons: [
        { id: 'n10a', name: '千骸化烈蛊', diff: '普通', need: 1, bosses: [], act: 0, dropPer: 0 }
      ]
    },
    {
      id: 'd10h', name: '10人团队 · 困难',
      dungeons: [
        { id: 'h10a', name: '千骸化烈蛊', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 },
        { id: 'h10b', name: '酆都问生死', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 },
        { id: 'h10c', name: '冥殿断轮回', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 }
      ]
    },
    {
      id: 'ddyn', name: '动态困难',
      dungeons: [
        { id: 'dy1', name: '酆都问生死', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 },
        { id: 'dy2', name: '冥殿断轮回', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 },
        { id: 'dy3', name: '千骸化烈蛊', diff: '困难', need: 1, bosses: [], act: 0, dropPer: 1 },
      ]
    },
    {
      id: 'dtx', name: '天墟秘境', special: 'tianxu',
      dungeons: [
        {
          id: 'tx1', name: '天墟秘境', diff: '天墟', need: 3, bosses: [],
          act: 0, dropPer: 1,
          layers: ['第1层','第2层','第3层','第4层','第5层','第6层','第7层','第8层','第9层','第10层'],
          floorMin: 5,      /* 保底层数：≥ 此层才给银两袋（截图「本周低保层为第5层」） */
          actMode: 'off'    /* off=天墟不给活跃 / any=任何层都给 / floor=≥保底层才给 */
        }
      ]
    }
  ],

  /* 旧版本（S4 碧落凡心）副本，仅作对照，不再默认启用 */
  legacyDungeons: ['幽灵船', '苍梧山', '忘川河', '天音阁', '天虚秘境'],

  /* ------------------------------------------- 材料周获取上限（包裹面板）
     仅作对照参考，编辑页可增删 */
  weekCaps: [
    { name: '无常玄铁袋',   cap: 40 },
    { name: '月露凝珠袋',   cap: 100 },
    { name: '每周银两袋',   cap: 10 },
    { name: '玄冥石',       cap: 200 },
    { name: '冥沼魂晶',     cap: 6000 },
    { name: '机巧囊·一',    cap: 92 },
    { name: '机巧囊·二',    cap: 4 }
  ],

  /* 大区（沿用你原来的官方合服链，没变） */
  regions: ['世外桃源', '瑶光沁雪', '浮生若梦', '风华绝代', '一剑诛仙']
};

/* 校验：轨道合计应该等于 2000，改错数字时控制台会提醒 */
if (typeof console !== 'undefined') {
  PRESET.tracks.forEach(function (t) {
    var sum = t.tasks.reduce(function (a, b) { return a + (b.act || 0); }, 0);
    var expect = PRESET.trackTotals[t.id];
    if (expect && sum !== expect) {
      console.warn('[presets] 轨道「' + t.name + '」活跃合计 ' + sum + '，应为 ' + expect);
    }
  });
}
