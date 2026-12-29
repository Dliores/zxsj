/* domain/day.js —— 单日活跃与节点计数 */
'use strict';

/* 某角色某天的日常活跃（用于"日活跃"提示） */
function dayAct(roleId,dateStr){
  const cfg=actCfg(), dTasks=data.tasks.daily||[];
  let got=0,full=0;
  (cfg.daily||[]).forEach(r=>{
    const t=dTasks.find(x=>x.id===r.taskId); if(!t) return;
    const once=Math.max(0,+r.act||0);
    got+=getVal('daily',dateStr,roleId,t.id,t.max)*once;
    full+=t.max*once;
  });
  return {got,full};
}
function countNodes(){
  let regions=0,subs=0;
  data.accounts.forEach(a=>a.regions.forEach(r=>{ regions++; walk(r.children,n=>{subs++;}); }));
  return {regions,subs};
}

