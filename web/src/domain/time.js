/* domain/time.js —— 游戏日 / 周键 / 日期偏移（每天 8 点切日）—— demoData 运行时要用，必须提前 */
'use strict';

function fmtUTC(d){ return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0'); }
/* 游戏日：本地 08:00 切一天（每日 8 点日常重置、周三 8 点周常重置）。
   08:00 前算前一天，08:00 起算当天；off = 天数偏移。fmtUTC 仍留给月卡到期日显示。 */
function todayStr(off){
  const d=new Date(Date.now()+(off||0)*86400000-8*3600000);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function weekKeyOf(dateStr){
  const [y,m,d]=dateStr.split('-').map(Number);
  const dow=new Date(Date.UTC(y,m-1,d)).getUTCDay();
  const back=(dow-3+7)%7;
  return fmtUTC(new Date(Date.UTC(y,m-1,d-back)));
}
function shiftDate(str,n){ const [y,m,d]=str.split('-').map(Number); return fmtUTC(new Date(Date.UTC(y,m-1,d+n))); }

