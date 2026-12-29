/* state/ui.js —— 界面状态：页签 / 视图 / 展开 / 筛选 */
'use strict';

let tab='task', mode='daily', viewDate=todayStr(0), viewWeek=weekKeyOf(viewDate);
let taskId='d1', roleViewId=null, onlyPending=false, onlyIncomplete=false;
let overviewMode=/[?&]view=excel/.test(location.search)?'excel':'detail';   /* 角色总览：detail=分组明细，excel=Excel 总览表 */
let detailBy='group';       /* 明细视图分组：group=在线组（自选在线角色，与多开页同款选人/同一份在线组）；region=按大区；phone=按手机号；all=一次看多个大区 */
let detailGroup=null;        /* 当前选中的大区名 / 账号 id */
let detailSpan='all';        /* 明细视图显示范围：all=日常+周常，daily=只看日常，weekly=只看周常，res=资源（背包物品，待录入） */
let taskGroup='phone';       /* 打卡页分组：phone=按手机号（现状，下面挂几个大区），region=按大区（下面挂几个手机号） */
let openMcNode=null;         /* 段头/打卡页月卡徽标点开就地编辑的节点 id */
let ovSheet='all';           /* Excel 总览表三表：all=总表，daily=日常表，weekly=周常表 */
let _startTab=(function(){ const m=location.search.match(/[?&]tab=(weekly|role|edit|task|dungeon|auction|screen|multi)/); return m?m[1]:null; })();
let ovColOrder=null;         /* Excel 总览表列顺序（任务 id 数组，null=按任务默认顺序） */
let roleQuery='';            /* 打卡页/打本页右侧随动查找：角色昵称或 UID */
let ovQuery='';              /* 角色总览页「快速查找」：角色 ID / UID / 昵称 / 手机号，多词空格分隔（同时满足） */
let checkMode=false;         /* 未完成检查：日常/周常两按钮后的第三视图，跨日常+周常按单行任务查未完成角色 */
let checkTaskKey='';         /* 未完成检查选中的任务键：'daily|任务id' / 'weekly|任务id' */
let checkFilter='all';       /* 未完成检查筛选：all=全部（含 0-0）/ undone=只看未完成 / blank=只看 0-0（未录入） */
const openNodes=new Set();   /* 打卡页展开的节点 id，默认全部折叠 */
const openAccs=new Set();    /* 编辑页展开的手机号 id，默认全部折叠 */

