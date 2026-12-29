/* domain/multi.js —— 多开协作（新工程新增）
   跨大区多个手机号、多个角色同时在线编辑：
   - 在线组 = 一批角色（picks: [{accId, roleId}]），可跨大区、跨手机号任意勾选，默认不勾选
   - data.multi.region 只是「当前浏览的大区」（'*' = 全部大区），切换它不会清空已勾选角色
   - 批量打卡 / 批量打本都走原有数据记录（data.exceptions / dungeons.prog / drops），
     所以「本周要务」「打卡」「角色总览」「打本」各页看到的完全一致，不会另记一套账
   - 多开组可保存 / 载入 / 删除（data.multi.saved） */
'use strict';

/* 读取并补全多开配置（迁移层已兜底，这里再防一手旧对象） */
function multiCfg(){
  if(!data.multi || typeof data.multi!=='object') data.multi={};
  const m=data.multi;
  if(typeof m.enabled!=='boolean') m.enabled=false;
  if(typeof m.region!=='string') m.region='';
  if(!Array.isArray(m.picks)) m.picks=[];
  if(!Array.isArray(m.saved)) m.saved=[];
  if(['daily','weekly','dungeon','overview'].indexOf(m.subtab)<0) m.subtab='daily';
  if(!m.dg || typeof m.dg!=='object') m.dg={catId:'',dgId:'',lv:''};
  if(m.dg.catId===undefined) m.dg.catId='';
  if(m.dg.dgId===undefined) m.dg.dgId='';
  if(m.dg.lv===undefined) m.dg.lv='';
  return m;
}

/* 全部可选角色（跨大区、跨手机号），按 账号 → 大区 → 角色 顺序
   返回 [{acc, root, node, role, reg}]，reg 为大区名 */
function multiAllRoles(){
  const out=[];
  (data.accounts||[]).forEach(a=>{
    (a.regions||[]).forEach(root=>{
      if(nodeColdLocal(root)) return;
      const reg=root.name||'(未命名大区)';
      walkVisible([root], n=>realRoles(n).forEach(c=>out.push({acc:a, root:root, node:n, role:c, reg:reg})));
    });
  });
  return out;
}

/* 可用大区列表：按大区名把不同手机号合并（与 Excel 总览表同一套归组口径）
   返回 [{name, accounts:[{acc, root, roles:[{role, node}]}]}]，只含至少有 1 个真实角色的大区 */
function multiRegions(){
  const map={}, order=[];
  (data.accounts||[]).forEach(a=>{
    (a.regions||[]).forEach(root=>{
      if(nodeColdLocal(root)) return;
      const roles=[];
      walkVisible([root], n=>realRoles(n).forEach(c=>roles.push({role:c, node:n})));
      if(!roles.length) return;
      const key=root.name||'(未命名大区)';
      if(!map[key]){ map[key]={name:key, accounts:[]}; order.push(key); }
      map[key].accounts.push({acc:a, root:root, roles:roles});
    });
  });
  return order.map(k=>map[k]);
}
function multiRegion(name){ return multiRegions().find(r=>r.name===name)||null; }

/* 某个大区下参与多开的手机号数量（用于大区选择条上的角标） */
function multiRegionAccCount(name){
  const r=multiRegion(name); return r?r.accounts.length:0;
}

/* 给该大区每个手机号取第 1 个真实角色（仅作「快捷勾选」用，不再默认自动勾） */
function multiDefaultPicks(regionName){
  const r=multiRegion(regionName); const picks=[];
  if(r) r.accounts.forEach(x=>{ if(x.roles.length) picks.push({accId:x.acc.id, roleId:x.roles[0].role.id}); });
  return picks;
}

/* 去掉已失效的选择（角色被删 / 节点进冷宫），不去限制大区 —— 支持跨区勾选；
   同时强制「同账号（同手机号 / 通行证）唯一在线」：每个手机号最多保留 1 个角色，重复时保留先出现的那个 */
function multiPrunePicks(picks){
  const valid={};
  multiAllRoles().forEach(o=>{ valid[String(o.acc.id)+'|'+String(o.role.id)]=true; });
  const seen={}, accSeen={}, out=[];
  (picks||[]).forEach(p=>{
    const k=String(p.accId)+'|'+String(p.roleId), ak=String(p.accId);
    if(valid[k]&&!seen[k]&&!accSeen[ak]){ seen[k]=true; accSeen[ak]=true; out.push({accId:p.accId, roleId:p.roleId}); }
  });
  return out;
}

/* 某手机号当前在线的角色（可排除某个 roleId，用于提示「已从 X 切到 Y」）
   返回 {acc, root, node, role, reg} 或 null */
function multiAccPick(accId, exceptRoleId){
  const m=multiCfg();
  const pick=m.picks.find(p=>String(p.accId)===String(accId)&&String(p.roleId)!==String(exceptRoleId||''));
  if(!pick) return null;
  return multiAllRoles().find(o=>String(o.acc.id)===String(pick.accId)&&String(o.role.id)===String(pick.roleId))||null;
}

/* 切换「浏览的大区」：只换视角，绝不动已勾选的角色（'*' 表示看全部大区） */
function multiSetRegion(name){
  const m=multiCfg();
  m.region=name||'*';
  m.picks=multiPrunePicks(m.picks);
  save();
}

/* 勾选 / 取消某个角色（可跨大区、可同号多选）
   同账号唯一性：一个手机号同时只能在线 1 个角色 —— 勾其它区的角色时自动换下旧角色 */
function multiTogglePick(accId, roleId){
  const m=multiCfg();
  const i=m.picks.findIndex(p=>String(p.accId)===String(accId)&&String(p.roleId)===String(roleId));
  if(i>=0){
    m.picks.splice(i,1); m.picks=multiPrunePicks(m.picks); save();
    return false;   /* 本次是取消勾选 */
  }
  m.picks=m.picks.filter(p=>String(p.accId)!==String(accId));   /* 换下同手机号已选的其它角色 */
  m.picks.push({accId:accId, roleId:roleId});
  m.picks=multiPrunePicks(m.picks);
  save();
  return true;   /* 本次是勾上（并替换了该号原在线角色，如有） */
}

/* 快捷：把某大区每个手机号的第 1 个角色设为在线（其它大区里这些手机号的已选角色会被换下；
   其它手机号的已选保留） */
function multiAutoPickRegion(name){
  const m=multiCfg(), r=multiRegion(name); if(!r) return 0;
  const accIds={};
  r.accounts.forEach(x=>{ accIds[String(x.acc.id)]=true; });
  const keep=m.picks.filter(p=>!accIds[String(p.accId)]);
  const add=multiDefaultPicks(name);
  m.picks=keep.concat(add);
  m.picks=multiPrunePicks(m.picks);
  save();
  return add.length;
}

/* 清空某大区的已勾选角色（其它大区保留） */
function multiClearRegion(name){
  const m=multiCfg(), r=multiRegion(name); if(!r) return 0;
  const inReg={};
  r.accounts.forEach(x=>x.roles.forEach(o=>{ inReg[String(x.acc.id)+'|'+String(o.role.id)]=true; }));
  const before=m.picks.length;
  m.picks=m.picks.filter(p=>!inReg[String(p.accId)+'|'+String(p.roleId)]);
  save();
  return before-m.picks.length;
}

/* 当前已勾选的角色（可跨大区，按 账号 → 大区 → 角色 顺序），
   返回 [{acc, root, node, role, reg}] */
function multiSquad(){
  const m=multiCfg();
  const pick={};
  m.picks.forEach(p=>{ pick[String(p.accId)+'|'+String(p.roleId)]=true; });
  return multiAllRoles().filter(o=>pick[String(o.acc.id)+'|'+String(o.role.id)]);
}
function multiSquadIds(){ return multiSquad().map(x=>x.role.id); }
function multiSquadAccCount(){
  const seen={}; multiSquad().forEach(x=>{ seen[x.acc.id]=true; });
  return Object.keys(seen).length;
}
function multiSquadRegCount(){
  const seen={}; multiSquad().forEach(x=>{ seen[x.reg]=true; });
  return Object.keys(seen).length;
}
/* 某大区已勾选多少个角色（浏览区角标用） */
function multiRegionPickedCount(name){
  return multiSquad().filter(x=>x.reg===name).length;
}

/* ===== 多开组：保存 / 载入 / 删除 ===== */
function multiSaveGroup(name){
  const m=multiCfg();
  const picks=multiPrunePicks(m.picks);
  if(!picks.length){ toast('先勾选至少 1 个角色'); return false; }
  const nm=String(name||'').trim()||('多开组 '+(m.saved.length+1));
  const g={id:uid('mg'), name:nm, region:m.region, picks:picks, at:Date.now()};
  const same=m.saved.findIndex(s=>s.name===nm);
  if(same>=0) m.saved[same]=g; else m.saved.push(g);
  save();
  const sq=multiSquad(), regs={}; sq.forEach(x=>{ regs[x.reg]=true; });
  toast('已保存多开组「'+nm+'」（'+sq.length+' 个角色 · '+Object.keys(regs).length+' 个大区）');
  return true;
}
function multiLoadGroup(id){
  const m=multiCfg();
  const g=m.saved.find(s=>s.id===id); if(!g) return false;
  const picks=multiPrunePicks(g.picks);
  if(!picks.length){ toast('这个多开组的角色都已经不存在了'); return false; }
  m.picks=picks;
  if(g.region && (g.region==='*'||multiRegion(g.region))) m.region=g.region;
  else {
    const first=multiSquad()[0];
    m.region=first?first.reg:(multiRegions()[0]?multiRegions()[0].name:'');
  }
  save();
  toast('已载入多开组「'+g.name+'」：'+multiSquad().length+' 个角色');
  return true;
}
function multiDelGroup(id){
  const m=multiCfg();
  const i=m.saved.findIndex(s=>s.id===id); if(i<0) return false;
  m.saved.splice(i,1); save(); return true;
}

/* ===== 批量打卡（日常 / 周常） =====
   直接写 data.exceptions，与 setVal 的规则一致（0 不落库，累计型日常除外），但整批只 save 一次 */
function multiSetTasks(mode, k, roleIds, tid, max, val){
  const ex=data.exceptions[mode]||(data.exceptions[mode]={});
  val=Math.max(0,Math.min(max,+val||0));
  const keepZero=(mode==='daily'&&max>1);
  (roleIds||[]).forEach(rid=>{
    const key=rid+'|'+tid;
    if(val<=0&&!keepZero){
      if(ex[k]){ delete ex[k][key]; if(!Object.keys(ex[k]).length) delete ex[k]; }
    }else{
      if(!ex[k]) ex[k]={};
      ex[k][key]=val;
    }
  });
  save();
}
/* 单格点击：左键 delta=+1（1 次项左键直接确定），右键 delta=-1；
   到上限后不再增加、到 0 后不再减少（不循环，避免误点归零） */
function multiCellStep(mode, k, rid, tid, max, delta){
  const cur=getVal(mode, k, rid, tid, max);
  const dir=(delta<0?-1:1);
  const next=Math.max(0, Math.min(max, cur+dir));
  if(next!==cur) multiSetTasks(mode, k, [rid], tid, max, next);
  return next;
}
/* 一整行（某任务 × 全部已勾选角色）整体推进：每个角色各自 +delta，独立封顶 / 保底 0
   例：两个角色当前 0/3 与 2/3，全组 +1 后变 1/3 与 3/3 —— 不会把各自已有进度抹平 */
function multiRowStep(mode, k, roleIds, tid, max, delta){
  const dir=(delta<0?-1:1);
  const ex=data.exceptions[mode]||(data.exceptions[mode]={});
  const keepZero=(mode==='daily'&&max>1);
  let changed=0;
  (roleIds||[]).forEach(rid=>{
    const cur=getVal(mode,k,rid,tid,max);
    const next=Math.max(0, Math.min(max, cur+dir));
    if(next===cur) return;
    changed++;
    const key=rid+'|'+tid;
    if(next<=0&&!keepZero){
      if(ex[k]){ delete ex[k][key]; if(!Object.keys(ex[k]).length) delete ex[k]; }
    }else{
      if(!ex[k]) ex[k]={};
      ex[k][key]=next;
    }
  });
  if(changed) save();
  return changed;
}
/* 一整行设满（全组完成）或清零 */
function multiSetRow(mode, k, roleIds, tid, max, val){
  multiSetTasks(mode, k, roleIds, tid, max, val);
}
/* 一整列（某角色 × 当前页签全部任务）：没全完成 → 全设满；已全完成 → 全清 0 */
function multiToggleCol(mode, k, rid, tasks){
  const allDone=tasks.length&&tasks.every(t=>getVal(mode,k,rid,t.id,t.max)>=t.max);
  const ex=data.exceptions[mode]||(data.exceptions[mode]={});
  tasks.forEach(t=>{
    const key=rid+'|'+t.id;
    if(allDone){
      if(ex[k]){ delete ex[k][key]; if(!Object.keys(ex[k]).length) delete ex[k]; }
    }else{
      if(!ex[k]) ex[k]={};
      ex[k][key]=t.max;
    }
  });
  save();
  return !allDone;
}

/* ===== 批量打本 =====
   复用打本页同一套规则：每日/每周一次的不重复计；不限次数的可累加；
   掉落按 dropPer 累加，天墟层数不达门槛（dgBagGateOk）不计袋子 */
function multiDgList(){
  const out=[];
  (dungeonCfg().cats||[]).forEach(cat=>{
    (cat.dungeons||[]).forEach(dg=>out.push({cat:cat, dg:dg}));
  });
  return out;
}
function multiFindDg(dgId){
  return multiDgList().find(o=>String(o.dg.id)===String(dgId))||null;
}
function multiDgLevels(dg){
  const lvs=dg.levels||[];
  return lvs.length?lvs:[''];
}
/* 当前选中副本：优先 data.multi.dg，找不到就回退第一个「类别/副本/层」都不落盘，只用于显示 */
function multiCurDg(){
  const m=multiCfg();
  const list=multiDgList();
  if(!list.length) return null;
  let hit=null;
  if(m.dg.catId||m.dg.dgId){
    hit=list.find(o=>(!m.dg.dgId||String(o.dg.id)===String(m.dg.dgId))&&(!m.dg.catId||String(o.cat.id)===String(m.dg.catId)));
  }
  if(!hit) hit=list[0];
  const lvs=multiDgLevels(hit.dg);
  const lv=(m.dg.lv&&lvs.indexOf(m.dg.lv)>=0)?m.dg.lv:lvs[0];
  return {cat:hit.cat, dg:hit.dg, lv:lv, levels:lvs};
}
function multiSetDg(catId, dgId, lv){
  const m=multiCfg();
  m.dg={catId:catId||'', dgId:dgId||'', lv:lv||''};
  save();
}
/* 单角色：通关(on=true) / 撤销(on=false)。返回 'ok' | 'skip' | 'nodg' */
function multiDgSetOne(rid, dg, lv, on){
  if(!dg) return 'nodg';
  const cur=dgVal(rid, dg, lv);
  if(on){
    if(dg.limit!=='any' && cur>0) return 'skip';
    dgSet(rid, dg, lv, cur+1);
    if(dgBagGateOk(dg, lv)) dpSet(rid, dg, lv, dpVal(rid, dg, lv)+(+dg.dropPer||1));
    return 'ok';
  }
  dgSet(rid, dg, lv, 0);
  dpSet(rid, dg, lv, 0);
  return 'ok';
}
/* 全组：通关 / 撤销；返回 {ok, skip}（角色可来自不同大区，副本数据本身按 UID 记，不分大区） */
function multiDgBatch(roleIds, dg, lv, on){
  let ok=0, skip=0;
  (roleIds||[]).forEach(rid=>{
    const r=multiDgSetOne(rid, dg, lv, on);
    if(r==='ok') ok++; else if(r==='skip') skip++;
  });
  save();
  return {ok:ok, skip:skip};
}

/* ===== 总览用：某角色当前周期概况 ===== */
function multiRoleBrief(x){
  const rid=x.role.id, w=weekAct(rid, viewWeek), d=dayAct(rid, viewDate);
  const dailyTasks=data.tasks.daily||[], weeklyTasks=data.tasks.weekly||[];
  const pd=dailyTasks.filter(t=>getVal('daily',viewDate,rid,t.id,t.max)<t.max).length;
  const pw=weeklyTasks.filter(t=>getVal('weekly',viewWeek,rid,t.id,t.max)<t.max).length;
  const cfg=dungeonCfg(), mx=+cfg.dropMaxTotal||0;
  const mc=mcInfo(x.node);
  return {w:w, d:d, pendingDaily:pd, pendingWeekly:pw, drops:dpTotal(rid), dropMax:mx, mc:mc};
}
