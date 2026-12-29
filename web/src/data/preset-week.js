/* 本周要务 —— 轨道/大项元信息 与 袋子手工补充的读写层
   单一数据源：
     data.tracks        大项（可增删改名 + 昵称 + 推荐勾选）
     data.tasks.weekly  小项（打卡页 / Excel / 总览 用的是同一批记录，不会双算）
     data.act.weekly    小项活跃阶梯 steps
     data.bagExtra      手工补充的袋子数（荒陆争锋、龙骧竞斗等非打本页来源） */
'use strict';

function wkTracks(){
  if(!data.tracks || !data.tracks.length) data.tracks=clone(PRESET.tracks);
  return data.tracks;
}
function wkTrackById(id){ return wkTracks().find(function(t){ return t.id===id; })||null; }

/* 小项 = data.tasks.weekly 里带 track 字段的那些 */
function wkTrackTasks(tid){
  return (data.tasks.weekly||[]).filter(function(t){ return t.track===tid; });
}
function wkTaskById(tid){
  return (data.tasks.weekly||[]).find(function(t){ return t.id===tid; })||null;
}

/* 该小项一次性达成的活跃（steps 末位） */
function wkTaskAct(taskId){
  const r=(actCfg().weekly||[]).find(function(x){ return x.taskId===taskId; });
  if(!r) return 0;
  const s=(r.steps||[]);
  return s.length?(+s[s.length-1]||0):0;
}
function wkSetTaskAct(taskId,val){
  let list=actCfg().weekly; if(!list) list=data.act.weekly=[];
  let r=list.find(function(x){ return x.taskId===taskId; });
  const t=wkTaskById(taskId); if(!t) return;
  if(!r){ r={id:uid('aw'),taskId:taskId,steps:[]}; list.push(r); }
  r.steps=wkBuildSteps(t.max,val);
}
/* max 次里只有最后一次给 val，前面补 0 —— 即「打够 max 次才给」 */
function wkBuildSteps(max,val){
  const n=Math.max(1,+max||1), v=Math.max(0,+val||0), out=[];
  for(let i=0;i<n;i++) out.push(i===n-1?v:0);
  return out;
}

/* 推荐：大项级 + 小项级各一个开关，用户自己勾 */
function wkIsRec(obj){ return !!(obj&&obj.rec); }
function wkToggleRec(kind,id){
  if(kind==='track'){ const t=wkTrackById(id); if(t) t.rec=!t.rec; }
  else { const t=wkTaskById(id); if(t) t.rec=!t.rec; }
  save();
}

/* ===== 袋子：副本来源 + 手工补充 ===== */
function wkBagFromDungeon(rid){
  let n=0;
  (dungeonCfg().cats||[]).forEach(function(c){
    (c.dungeons||[]).forEach(function(dg){ n+=wkDgBag(rid,dg); });
  });
  return n;
}
/* 按层门槛算某副本给几个袋子 */
function wkDgBag(rid,dg){
  const lvs=dg.levels||[];
  if(!lvs.length) return dpVal(rid,dg,'');
  let n=0;
  lvs.forEach(function(lv){
    if(!dgBagGateOk(dg,lv)) return;
    n+=dpVal(rid,dg,lv);
  });
  return n;
}
function wkBagExtra(rid){ const e=dungeonCfg().bagExtra; return (e&&+e[rid])||0; }
function wkSetBagExtra(rid,v){
  const cfg=dungeonCfg(); if(!cfg.bagExtra) cfg.bagExtra={};
  v=Math.max(0,parseInt(v,10)||0);
  if(v<=0) delete cfg.bagExtra[rid]; else cfg.bagExtra[rid]=v;
  save();
}

/* ===== 天墟门槛 ===== */
/* "第5层" → 5；拿不到数字按 0 算 */
function dgFloorIdx(lv){ const m=String(lv||'').match(/\d+/); return m?+m[0]:0; }
/* 给不给袋子 */
function dgBagGateOk(dg,lv){
  const min=+dg.floorMin||0;
  if(!min) return true;
  return dgFloorIdx(lv)>=min;
}
/* 给不给活跃：off=随便打；floor=和袋子同一门槛 */
function dgActGateOk(dg,lv){
  if(dg.actGate!=='floor') return true;
  return dgBagGateOk(dg,lv);
}
/* 该副本本周「算活跃」的有效次数（过滤掉不达标层） */
function dgActCount(rid,dg,weekKey){
  const st=dgEffCount(rid,dg,weekKey);
  if(dg.actGate!=='floor') return st;
  const lvs=(dg.levels||[]).length?dg.levels:[''];
  let eff=0,cap=0;
  lvs.forEach(function(lv){
    const ok=dgActGateOk(dg,lv);
    if(dg.limit==='daily'){
      weekDays(weekKey).forEach(function(d){
        if(ok) eff+=Math.min(1,dgVal(rid,dg,lv,d));
      });
      if(ok) cap+=7;
    }else{
      if(ok){ eff+=Math.min(1,dgVal(rid,dg,lv,weekKey)); cap+=1; }
    }
  });
  if(dg.limit==='any'){ eff=0; lvs.forEach(function(lv){ if(dgActGateOk(dg,lv)) eff+=dgVal(rid,dg,lv,weekKey); }); cap=eff; }
  return {eff:eff,cap:cap};
}

/* ===== 大项 / 小项 增删改 ===== */
function wkAddTrack(){ wkTracks().push({id:uid('tk'),name:'新轨道',alias:'',rec:false}); save(); }
function wkDelTrack(id){
  data.tracks=wkTracks().filter(function(t){ return t.id!==id; });
  data.tasks.weekly=(data.tasks.weekly||[]).filter(function(t){
    if(t.track!==id) return true;
    /* 顺手摘掉它的活跃配置 */
    data.act.weekly=(actCfg().weekly||[]).filter(function(r){ return r.taskId!==t.id; });
    return false;
  });
  save();
}
function wkAddTask(tid){
  const list=data.tasks.weekly||(data.tasks.weekly=[]);
  const n=list.filter(function(t){ return t.track===tid; }).length+1;
  const id=uid('wk');
  list.push({id:id,name:'（'+['一','二','三','四','五','六','七','八','九','十'][Math.min(n-1,9)]+'）',alias:'',max:1,track:tid});
  wkSetTaskAct(id,0);
  save();
  return id;
}
function wkDelTask(id){
  data.tasks.weekly=(data.tasks.weekly||[]).filter(function(t){ return t.id!==id; });
  data.act.weekly=(actCfg().weekly||[]).filter(function(r){ return r.taskId!==id; });
  save();
}
/* 小项改名后同步 04 遗留的名字写法 */
function wkTaskLabel(t){
  const tr=t.track?wkTrackById(t.track):null;
  const head=tr?(tr.name+(tr.alias?'·'+tr.alias:'')):(t.name||'');
  return head+(t.name?' '+t.name:'');
}

/* ===== 两个目标 ===== */
function wkGoalAct(rid){
  const w=weekAct(rid,viewWeek);
  return {got:w.total,target:w.target||+actCfg().target||2000,gap:w.gap,full:w.full};
}
function wkGoalBag(rid){
  const cfg=dungeonCfg(), cap=+cfg.dropMaxTotal||0;
  const from=wkBagFromDungeon(rid), extra=wkBagExtra(rid);
  const raw=from+extra;
  return {fromDungeon:from,extra:extra,raw:raw,got:cap?Math.min(raw,cap):raw,cap:cap};
}
/* 档位达成明细 */
function wkTiers(rid){
  const total=wkGoalAct(rid).got;
  return (actCfg().tiers||[]).slice().sort(function(a,b){ return (+a.at||0)-(+b.at||0); })
    .map(function(t){ return {name:t.name,at:+t.at||0,val:+t.val||0,desc:t.desc||'',got:total>=(+t.at||0),silver:t.silver||''}; });
}