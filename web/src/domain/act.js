/* domain/act.js —— 活跃度计算：周活跃 / 单日 / 优先建议 / 区间统计 */
'use strict';

/* ===== 活跃度计算 =====
   周活跃 = 各日常项活跃 + 各周常项活跃
   日常项：本周7天该任务实际完成次数（受 times 上限）× 每次活跃
   周常项：本周完成次数按阶梯 steps 累加（第1次给 steps[0]、第2次给 steps[1]…） */
function weekDays(weekKey){ const out=[]; for(let i=0;i<7;i++) out.push(shiftDate(weekKey,i)); return out; }
function actCfg(){ return data.act||{target:2000,daily:[],weekly:[]}; }

/* 某角色某周的活跃明细。roleId / weekKey */
/* 整块打本活跃归类：按每个副本自身限制归类——每日本→日常，每周本/不限→周常。
   全部照 dgEffCount 的有效次数×活跃算，不遗漏、也不双算。 */
function dungeonActSplit(roleId,weekKey){
  let dGot=0,dFull=0,wGot=0,wFull=0;
  (dungeonCfg().cats||[]).forEach(c=>(c.dungeons||[]).forEach(dg=>{
    const a=Math.max(0,+dg.act||0); if(!a) return;
    const st=(typeof dgActCount==='function')?dgActCount(roleId,dg,weekKey):dgEffCount(roleId,dg,weekKey);
    const m=(dg.limit==='weekly'||dg.limit==='any')?'weekly':'daily';
    if(m==='weekly'){ wGot+=st.eff*a; wFull+=st.cap*a; }
    else { dGot+=st.eff*a; dFull+=st.cap*a; }
  }));
  return {dGot,dFull,wGot,wFull,totalGot:dGot+wGot};
}
function weekAct(roleId,weekKey){
  const cfg=actCfg(), days=weekDays(weekKey);
  const dTasks=data.tasks.daily||[], wTasks=data.tasks.weekly||[];
  let dGot=0,dFull=0,wGot=0,wFull=0;
  (cfg.daily||[]).forEach(r=>{
    const t=dTasks.find(x=>x.id===r.taskId); if(!t) return;
    const once=Math.max(0,+r.act||0), lim=Math.max(1,+r.times||7);
    let done=0; days.forEach(d=>{ done+=getVal('daily',d,roleId,t.id,t.max); });
    dGot+=Math.min(done,lim)*once;
    dFull+=lim*once;
  });
  (cfg.weekly||[]).forEach(r=>{
    const t=wTasks.find(x=>x.id===r.taskId); if(!t) return;
    const steps=(r.steps||[]).map(v=>Math.max(0,+v||0));
    if(!steps.length) return;
    const done=Math.min(t.max,getVal('weekly',weekKey,roleId,t.id,t.max));
    for(let i=0;i<done;i++) wGot+=(steps[i]!==undefined?steps[i]:steps[steps.length-1]);
    steps.slice(0,t.max).forEach(v=>{ wFull+=v; });
  });
  /* 整块打本活跃并入日常/周常：按副本自身限制 */
  const dg=dungeonActSplit(roleId,weekKey);
  dGot+=dg.dGot; dFull+=dg.dFull; wGot+=dg.wGot; wFull+=dg.wFull;
  const total=dGot+wGot, full=dFull+wFull, target=+cfg.target||2000;
  return {dGot,dFull,wGot,wFull,dungeonGot:dg.totalGot,total,full,target,gap:Math.max(0,target-total)};
}
/* 自定义优先任务完成度：用户勾选的「先做这些就能快速过 2000」那组任务 */
function priorityStat(roleId,weekKey){
  const ids=actCfg().priority||[];
  if(!ids.length) return null;
  let done=0,total=0,act=0,actFull=0;
  const wTasks=data.tasks.weekly||[], dTasks=data.tasks.daily||[];
  const cfg=actCfg();
  ids.forEach(id=>{
    const wt=wTasks.find(t=>t.id===id), dt=dTasks.find(t=>t.id===id);
    let max=0,got=0,actThis=0;
    if(wt){
      max=wt.max; got=getVal('weekly',weekKey,roleId,wt.id,wt.max);
      const rule=(cfg.weekly||[]).find(r=>r.taskId===id);
      if(rule){ const steps=rule.steps||[]; for(let i=0;i<Math.min(got,max);i++) actThis+=(steps[i]!==undefined?steps[i]:(steps[steps.length-1]||0));
        steps.slice(0,max).forEach(v=>actFull+=+v||0); }
    }else if(dt){
      max=dt.max; const days=weekDays(weekKey), lim=7;
      days.forEach(d=>{ got+=getVal('daily',d,roleId,dt.id,dt.max); });
      const rule=(cfg.daily||[]).find(r=>r.taskId===id);
      actThis=Math.min(got,lim)*((rule&&+rule.act)||0); actFull=lim*((rule&&+rule.act)||0);
      got=Math.min(got,lim); max=lim;
    }
    total+=max; done+=got; act+=actThis;
  });
  return {done,total,act,actFull,pct:total?Math.round(done/total*100):0,count:ids.length};
}
/* 按范围统计完成次数与活跃：daily=本周日常各任务完成次数，weekly=本周周常各任务次数 */
function spanStat(roleId,weekKey,span){
  const cfg=actCfg(), days=weekDays(weekKey);
  let done=0,total=0,act=0,full=0;
  if(span==='daily'){
    (cfg.daily||[]).forEach(r=>{
      const t=(data.tasks.daily||[]).find(x=>x.id===r.taskId); if(!t) return;
      const lim=Math.max(1,+r.times||7), once=Math.max(0,+r.act||0);
      let got=0; days.forEach(d=>{ got+=getVal('daily',d,roleId,t.id,t.max); });
      got=Math.min(got,lim); done+=got; total+=lim; act+=got*once; full+=lim*once;
    });
  }else{
    (cfg.weekly||[]).forEach(r=>{
      const t=(data.tasks.weekly||[]).find(x=>x.id===r.taskId); if(!t) return;
      const steps=(r.steps||[]).map(v=>Math.max(0,+v||0)); if(!steps.length) return;
      const got=Math.min(t.max,getVal('weekly',weekKey,roleId,t.id,t.max));
      done+=got; total+=t.max;
      for(let i=0;i<got;i++) act+=(steps[i]!==undefined?steps[i]:steps[steps.length-1]);
      steps.slice(0,t.max).forEach(v=>full+=v);
    });
  }
  return {done,total,act,full,pct:full?Math.round(act/full*100):0};
}
/* 预期收益（统一按「两」）：已达标的周活跃梯度奖励数值 + 已得特殊掉落袋子×每个袋子价值 */
function incomeOf(roleId){
  const w=weekAct(roleId,viewWeek);
  let tier=0; const hit=[];
  (actCfg().tiers||[]).slice().sort((a,b)=>(+a.at||0)-(+b.at||0)).forEach(t=>{
    if(w.total>=(+t.at||0)){ const v=+t.val||0; tier+=v; hit.push({name:t.name||'',val:v}); }
  });
  const bags=dpTotal(roleId), per=+dungeonCfg().bagVal||0;
  return {tier:tier, bags:bags, per:per, bagAmt:bags*per, total:tier+bags*per, hit:hit};
}
