/* main.js —— 启动：定时器 / 全局监听 / 首次渲染 */
'use strict';

/* 月卡倒计时：每秒只刷新带 data-clock-end 的小文本，不整页重绘 */
let lastGameDay=todayStr(0);
setInterval(function(){
  document.querySelectorAll('[data-clock-end]').forEach(function(el){ el.textContent=clockOf(+el.dataset.clockEnd); });
  /* 跨过 08:00 / 周三 08:00 自动切到新周期（默认未完成）；用户手动翻到历史日期时不打断 */
  const td=todayStr(0), tw=weekKeyOf(td);
  if(td!==lastGameDay){
    if(viewDate===lastGameDay){ viewDate=td; viewWeek=tw; }
    lastGameDay=td;
    if(tab==='task'||tab==='role') render();
  }
  updateFollowPanel();
},1000);
window.addEventListener('scroll',updateFollowPanel,{passive:true});
window.addEventListener('resize',updateFollowPanel);
if(_startTab){ tab=_startTab; }
loadSilver();   /* 先读缓存，页面立即显示上次银价 */
applyTheme();   /* 背景图 / 框体颜色透明度 */
render();
if(window._migratedDirty){ window._migratedDirty=false; save(); }   /* 迁移改写了历史数据（如风云箱子反转）→ 立即写回 */
syncFromServer();   /* 浏览器无存档时从 data.json 恢复 */
refreshSilver(false);  /* 启动时自动刷新一次银价（失败则保留缓存） */
