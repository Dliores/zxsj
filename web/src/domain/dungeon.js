/* domain/dungeon.js —— 打本领域逻辑：次数 / 有效次数 / 掉落 / 筛选 */
'use strict';

/* ===== 打本页 ===== */
function dungeonCfg(){ return data.dungeons||(data.dungeons=clone(DEFAULT_DUNGEONS)); }
/* 打本次数：按 角色 → 副本+层+周期 记；周期用日期(每日)或周三(每周) */
/* 周期：daily=当天，weekly=本周，any=不限次数（按本周累计，本周内不封顶） */
function dgPeriod(dg){ return dg.limit==='daily'?viewDate:viewWeek; }
function dgKey(dg,lv,period){ return dg.id+'|'+(lv||'')+'|'+(period||dgPeriod(dg)); }
function dgVal(rid,dg,lv,period){ const p=dungeonCfg().prog; return (p[rid]&&p[rid][dgKey(dg,lv,period)])||0; }
function dgSet(rid,dg,lv,n,period){ const p=dungeonCfg().prog; if(!p[rid]) p[rid]={};
  const k=dgKey(dg,lv,period); if(n<=0) delete p[rid][k]; else p[rid][k]=n; save(); }
function dgDone(rid,dg,lv){ return dgVal(rid,dg,lv)>0; }
/* ===== 有效次数 ===== */
/* 某副本的有效次数：weekly 本周1次/层，daily 本周7天每天1次/层，any 本周累计每次都算 */
function dgEffCount(rid,dg,weekKey){
  const lvs=(dg.levels||[]).length?dg.levels:[''];
  let eff=0,cap=0;
  if(dg.limit==='weekly'){
    lvs.forEach(lv=>{ eff+=Math.min(1,dgVal(rid,dg,lv,weekKey)); });
    cap=lvs.length;
  }else if(dg.limit==='any'){
    lvs.forEach(lv=>{ eff+=dgVal(rid,dg,lv,weekKey); });
    cap=eff;
  }else{
    weekDays(weekKey).forEach(d=>lvs.forEach(lv=>{ eff+=Math.min(1,dgVal(rid,dg,lv,d)); }));
    cap=lvs.length*7;
  }
  return {eff,cap};
}
/* 角色卡片上的各类打本次数：按配置顺序，只列打过的（>0） */
function dgCatCounts(rid){
  const out=[];
  (dungeonCfg().cats||[]).forEach(cat=>{
    let n=0; (cat.dungeons||[]).forEach(dg=>{
      if((dg.levels||[]).length) (dg.levels||[]).forEach(lv=>{ n+=dgVal(rid,dg,lv); });
      else n+=dgVal(rid,dg,'');
    });
    if(n>0) out.push({name:cat.name,n:n});
  });
  return out;
}
/* 某角色还没打的副本名（用于「只看未打」筛选与卡片提示） */
function dgUndoneOf(rid){
  const out=[];
  (dungeonCfg().cats||[]).forEach(c=>(c.dungeons||[]).forEach(dg=>{
    let n=0;
    if((dg.levels||[]).length) (dg.levels||[]).forEach(lv=>{ n+=dgVal(rid,dg,lv); });
    else n+=dgVal(rid,dg,'');
    if(n<=0) out.push(dg.name);
  }));
  return out;
}
/* 特殊掉落：随副本周期记（daily 按日 / weekly 按周），打本 +1 时按 dropPer 自动累加 */
function dpVal(rid,dg,lv){ const d=dungeonCfg().drops; return (d[rid]&&d[rid][dgKey(dg,lv)])||0; }
function dpSet(rid,dg,lv,n){ const d=dungeonCfg().drops; if(!d[rid]) d[rid]={};
  const k=dgKey(dg,lv); if(n<=0) delete d[rid][k]; else d[rid][k]=n; save(); }
/* 某副本的特殊掉落合计（多层副本累加各层） */
function dpOfDg(rid,dg){
  const lvs=dg.levels||[];
  return lvs.length?lvs.reduce((n,lv)=>n+dpVal(rid,dg,lv),0):dpVal(rid,dg,'');
}
/* 特殊掉落全局合计：所有副本掉落加起来，封顶「总上限」（例：已有9，再打掉2个的本，仍显示10） */
function dpTotal(rid){
  const cfg=dungeonCfg();
  /* 副本贡献按门槛过滤后再累加，另加「本周要务」里手动填的其他来源 */
  let n=(typeof wkBagFromDungeon==='function')?wkBagFromDungeon(rid):0;
  if(typeof wkBagExtra==='function') n+=wkBagExtra(rid);
  const mx=+cfg.dropMaxTotal||0;
  return mx>0?Math.min(n,mx):n;
}
/* 特殊掉落提醒：周活跃已达标、全局掉落未到总上限 → 提醒 */
function dropRemindOf(rid){
  /* 活跃与袋子是两条独立的线：活跃没满也照样提醒还差几个袋子，反之亦然 */
  const cfg=dungeonCfg(), mx=+cfg.dropMaxTotal||0;
  if(!mx) return [];
  const got=dpTotal(rid);
  return got<mx?[{got:got,max:mx,gap:mx-got}]:[];
}
/* 角色卡片简略信息：次数按「副本配置」里的实际类别顺序输出纯数字(斜杠分隔) + 活跃(当前/2000) + 特殊掉落(纯数字) */
function dgCardLine(rid){
  const cfg=dungeonCfg();
  /* 严格按配置顺序：第1类→第1个数字，第2类→第2个…；几类就几个数字，不写类别名 */
  const cnt=(cfg.cats||[]).map(cat=>{
    let n=0;
    (cat.dungeons||[]).forEach(dg=>{
      if((dg.levels||[]).length) (dg.levels||[]).forEach(lv=>{ n+=dgVal(rid,dg,lv); });
      else n+=dgVal(rid,dg,'');
    });
    return n;
  }).join('/');
  const w=weekAct(rid,viewWeek), act=w.total+'/'+w.target, full=w.gap<=0;
  return '<span class="dg-card-info">'+
           '<span class="dg-card-nums">'+cnt+'</span>'+
           '<span class="dg-card-act'+(full?' ok':'')+'">'+act+(full?'✓':'')+'</span>'+','+
           '<span class="dg-card-drop">'+dpTotal(rid)+'</span>'+
         '</span>';
}
/* 职业能否担任某定位：读职业表 jobsCfg 的 C/T/奶 勾选 */
function jobCan(job,pos){
  if(!job) return false;
  const r=jobsCfg().find(x=>x.name===job);
  if(!r) return false;
  if(pos==='C') return !!r.C;
  if(pos==='T') return !!r.T;
  if(pos==='奶') return !!r.milk;
  return false;
}
let dgPos=[];   /* 打本选中的定位（可多选） */
let dgUndoneOnly=false;  /* 只看还有副本没打的角色 */
let dgOpen={};  /* 展开的副本 id */
let dgCatSel='';  /* 右侧筛选：选中的副本大类 id（取自 cfg.cats[].id，随配置变），空=全部 */
let dgOneDg='';   /* 右侧筛选：选中的具体副本 id，筛「该副本没打」的号 */
let dgPanelFold=false;  /* 内联副本面板是否收起 */
/* 某角色指定副本是否「没打」（多层则任一层没打即算没打） */
function dgDgUndone(rid,dg){
  const lvs=dg.levels||[];
  if(lvs.length) return lvs.some(lv=>dgVal(rid,dg,lv)<=0);
  return dgVal(rid,dg,'')<=0;
}
/* 角色是否通过「副本类别 + 具体副本」筛选 */
function dgPassDgFilter(role){
  const rid=role.id, cfg=dungeonCfg();
  if(dgOneDg){
    let target=null; (cfg.cats||[]).forEach(c=>(c.dungeons||[]).forEach(d=>{ if(d.id===dgOneDg) target=d; }));
    return target?dgDgUndone(rid,target):true;
  }
  if(dgCatSel){
    const c=(cfg.cats||[]).find(x=>x.id===dgCatSel);
    return c?(c.dungeons||[]).some(dg=>dgDgUndone(rid,dg)):true;
  }
  return true;
}
/* 账号/大区顺序：按编辑页添加先后（data.accounts / regions 的数组顺序） */
function dgOrderKey(x){
  const ai=data.accounts.findIndex(a=>a.id===x.acc.id);
  const ri=x.acc?x.acc.regions.findIndex(r=>r.id===(x.root||x.node).id):-1;
  const by=dungeonCfg().sortBy||'';
  if(by==='phone') return [ai,ri].join('|');
  if(by==='region') return [ri,ai].join('|');
  return [ai,ri].join('|');
}
function dgRoles(){
  let rs=allRoles();
  if(dungeonCfg().sortBy) rs=rs.slice().sort((a,b)=>dgOrderKey(a).localeCompare(dgOrderKey(b),undefined,{numeric:true}));
  /* C/T/奶 选中时，符合的排前面（并给标记），不符合的沉底 */
  if(dgPos.length) rs=rs.slice().sort((a,b)=>{
    const am=dgPos.some(p=>jobCan(a.role.job,p))?0:1, bm=dgPos.some(p=>jobCan(b.role.job,p))?0:1;
    return am-bm;
  });
  return rs;
}
function dgFiltered(role){
  if(!dgPos.length) return true;
  return dgPos.some(p=>jobCan(role.job,p));
}
