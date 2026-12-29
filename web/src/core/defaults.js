/* core/defaults.js —— 内置默认配置 —— 全部由 data/presets.js 生成，不写死 */
'use strict';

/* 本文件的默认值全部来自 data/presets.js。
   这些只是「第一次打开时长什么样」，之后你在页面上改的都存进 data.json，
   不会再读这里。要整体换版本（比如 S6）→ 改 presets.js 即可。 */

/* 4 条星历轨道 → 摊平成现有任务系统的一张周常任务表。
   任务 id 固定为 wk_<小项id>，这样「本周要务」页和「打卡」页读写同一批记录，
   天然不会重复计算。max = 达成所需次数，只领一次。 */
const WEEKLY_TASKS = PRESET.tracks.reduce((out, t) => {
  t.tasks.forEach(k => out.push({
    id: 'wk_' + k.id,
    name: t.name + (k.name || ''),
    alias: t.alias || '',
    track: t.id,
    desc: k.desc || '',
    max: k.need || 1
  }));
  return out;
}, []);

const DAILY_TASKS = [
  /* 风云箱子：每天 8 点 +1 个，最多累计 3 个（破雾灵祝 / 破雾玄匣·珍） */
  { id: 'd6', name: '仙府演武（挂机收菜）', max: 1 },
  { id: 'd8', name: '风云箱子', max: 3 }
];

const DEFAULT_TASKS = { daily: DAILY_TASKS, weekly: WEEKLY_TASKS };

/* 活跃度配置。
   weekly.steps = 第 1..N 次各给多少活跃：小项要累计 need 次才结算，
   所以前 need-1 个为 0、最后一个为 act → 天然实现「3/3 才给，多打不加」。 */
const DEFAULT_ACT = {
  target: 2000,
  priority: [],
  remindTasks: [],
  remindGap: 0,
  tiers: PRESET.tiers.map((t, i) => ({ id: 't' + (i + 1), at: t.at, name: t.name, val: t.val, items: t.items || '' })),
  daily: [
    { id: 'ad1', taskId: 'd2', times: 7, act: 20 },
    { id: 'ad2', taskId: 'd7', times: 7, act: 10 }
  ],
  weekly: PRESET.tracks.reduce((out, t) => {
    t.tasks.forEach(k => {
      const steps = [];
      for (let i = 0; i < (k.need || 1) - 1; i++) steps.push(0);
      steps.push(k.act || 0);
      out.push({ id: 'aw_' + k.id, taskId: 'wk_' + k.id, steps: steps });
    });
    return out;
  }, [])
};

/* 职业表：7 门派 × 2 心法（含 S5 新门派「青丘」），C/T/奶 定位可多选。 */
const JOBS = PRESET.jobs.map(x => x.name.split('·')[0]).filter((v, i, a) => a.indexOf(v) === i);
const DEFAULT_JOBS = clone(PRESET.jobs);
/* jobsCfg 挂在 data 上（04 原版 797 行的逻辑，读时惰性初始化） */
function jobsCfg(){ return data.jobs||(data.jobs=clone(DEFAULT_JOBS)); }
/* 职业名列表：编辑页角色职业下拉、加角色弹窗都用它。
   原项目只有 jobsCfg、漏了这个函数，一旦渲染到角色 chips（展开手机号、加角色、
   新建手机号后自动展开）就抛 ReferenceError，整页渲染中断、界面看着像没反应。 */
function jobNames(){ return jobsCfg().map(j=>j&&j.name).filter(Boolean); }

/* 副本表：沿用现有 prog / drops 结构，额外带上天墟相关的三个字段
   （floorMin 保底层数、actMode 活跃门槛、need 奖励位数、bosses 奖励位名称）。
   act 一律 0 —— 活跃度只走周常任务，避免和「本周要务」双算。 */
const DEFAULT_DUNGEONS = {
  cats: clone(PRESET.dungeonCats).map(c => {
    c.dungeons = (c.dungeons || []).map(d => ({
      id: d.id, name: d.name, diff: d.diff || '普通',
      limit: 'weekly', levels: d.layers || [], act: 0,
      dropPer: d.dropPer || 0,
      need: d.need || 1, bosses: d.bosses || [],
      floorMin: d.floorMin || 0, actMode: d.actMode || 'off'
    }));
    return c;
  }),
  prog: {}, drops: {}, manual: {}, selRole: '', sortBy: '', catsOrder: [],
  dropName: PRESET.bag.name,
  dropMaxTotal: PRESET.bag.cap,
  bagVal: PRESET.bag.value
};

/* 拍卖竞价：人数 → 激进/保守/上限 比例（来自诛仙世界.xlsx Sheet3） */
const AUCTION_RATIOS = [
  [5, 0.6909, 0.7116, 0.7599], [6, 0.7196, 0.7412, 0.7876], [7, 0.7424, 0.7647, 0.8106],
  [8, 0.7602, 0.7830, 0.8286], [9, 0.7738, 0.7969, 0.8427], [10, 0.7773, 0.8006, 0.8550],
  [11, 0.7871, 0.8107, 0.8650], [12, 0.7937, 0.8175, 0.8732], [13, 0.7989, 0.8229, 0.8801],
  [14, 0.8033, 0.8274, 0.8860], [15, 0.8071, 0.8313, 0.8911], [16, 0.8097, 0.8340, 0.8950],
  [17, 0.8130, 0.8374, 0.9008], [18, 0.8159, 0.8404, 0.9038], [19, 0.8185, 0.8430, 0.9063],
  [20, 0.8209, 0.8456, 0.9085], [21, 0.8225, 0.8472, 0.9099], [22, 0.8247, 0.8494, 0.9103],
  [23, 0.8262, 0.8509, 0.9106], [24, 0.8277, 0.8525, 0.9110], [25, 0.8291, 0.8540, 0.9120]
];
const DEFAULT_AUCTION = {
  price: 46500, people: 10, bid: 0, fee: 0.05, buyout: 0, minInc: 10000, otherBid: 0
};

