/* domain/plan.js —— 「我的计划」：任务前的勾选框（新工程新增）
   data.plan = { daily:{ roleId:[taskId...] }, weekly:{ roleId:[taskId...] } }
   语义：勾上 = 自己要规划做这件事（左侧「我的计划 · 提醒」列出，做完后回来取消勾选）；
        取消勾选只移出计划，不会改打卡进度；打卡进度仍由 data.exceptions 单独记录。 */
'use strict';

function planCfg(){
  if(!data.plan || typeof data.plan!=='object') data.plan={};
  if(!data.plan.daily || typeof data.plan.daily!=='object') data.plan.daily={};
  if(!data.plan.weekly || typeof data.plan.weekly!=='object') data.plan.weekly={};
  return data.plan;
}
function planMode(m){ return m==='weekly'?'weekly':'daily'; }
function planTask(mode, tid){ return (data.tasks[planMode(mode)]||[]).find(t=>t.id===tid)||null; }
/* 某角色某模式下已勾选的任务 id（按任务表顺序，自动过滤已删除任务） */
function planList(mode, roleId){
  const m=planMode(mode), p=planCfg()[m];
  const arr=Array.isArray(p[String(roleId)])?p[String(roleId)]:[];
  const out=[];
  (data.tasks[m]||[]).forEach(t=>{ if(arr.indexOf(t.id)>=0) out.push(t.id); });
  return out;
}
function planHas(mode, roleId, tid){ return planList(mode,roleId).indexOf(tid)>=0; }
/* 勾上 / 取消。返回 true = 本次加入计划，false = 本次移出计划 */
function planToggle(mode, roleId, tid){
  const m=planMode(mode);
  if(!roleId||!planTask(m,tid)) return false;
  const p=planCfg()[m], arr=planList(m,roleId);
  const i=arr.indexOf(tid);
  if(i>=0){
    arr.splice(i,1);
    if(arr.length) p[roleId]=arr; else delete p[roleId];
    save();
    return false;
  }
  arr.push(tid);
  p[roleId]=arr;
  save();
  return true;
}
/* 挖宝类任务（如「浮生闲趣（四）挖宝」）：进度不看次数，看背包里「清辉寻珍玉」数量（读屏从包裹/仓库读取） */
function planIsDigTask(t){ return !!(t && /挖宝|寻珍/.test(String(t.name||'')+String(t.desc||''))); }
function planQingOfRole(role){
  const it=(((role||{}).bag||{}).item||{})['清辉寻珍玉']||{};
  return {bag:(it.bag==null||it.bag==='')?'':it.bag, store:(it.store==null||it.store==='')?'':it.store};
}
/* 手动填「清辉寻珍玉」数量（写进 role.bag.item['清辉寻珍玉'].bag，和读屏读取/资源视图是同一处） */
function planSetQing(roleId, val){
  const f=findRole(roleId); if(!f) return false;
  const bag=f.role.bag||(f.role.bag={}), it=bag.item||(bag.item={});
  const s=String(val==null?'':val).trim();
  const o=it['清辉寻珍玉']||(it['清辉寻珍玉']={});
  if(s==='') delete o.bag; else o.bag=Math.max(0,parseInt(s,10)||0);
  if(o.bag==null&&o.store==null) delete it['清辉寻珍玉'];
  save();
  return true;
}
/* 计划项列表（按当前 viewDate / viewWeek 判断做完没有）
   roleIds 省略/为空 = 全部角色。
   返回 [{roleId, roleName, accName, reg, mode, taskId, taskName, val, max, remain, done, k, dig, qingBag, qingStore}]
   remain = 还差几次（未完成次数）；dig=true 表示挖宝类任务，进度看背包里的清辉寻珍玉数量 */
function planItems(roleIds){
  const want=(roleIds&&roleIds.length)?roleIds.map(String):null;
  const out=[], p=planCfg();
  allRoles().forEach(x=>{
    const rid=x.role.id;
    if(want && want.indexOf(String(rid))<0) return;
    ['daily','weekly'].forEach(m=>{
      const arr=p[m][rid];
      if(!Array.isArray(arr)||!arr.length) return;
      const k=m==='daily'?viewDate:viewWeek;
      (data.tasks[m]||[]).forEach(t=>{
        if(arr.indexOf(t.id)<0) return;
        const v=getVal(m,k,rid,t.id,t.max);
        const q=planQingOfRole(x.role);
        out.push({roleId:rid, roleName:x.role.name, accName:x.acc.name, reg:(x.root?x.root.name:x.node.name),
          mode:m, taskId:t.id, taskName:t.name, val:v, max:t.max, remain:Math.max(0,t.max-v), done:v>=t.max, k:k,
          dig:planIsDigTask(t), qingBag:q.bag, qingStore:q.store});
      });
    });
  });
  return out;
}
/* 左侧提醒排序：未完成的放前面（日常优先），已完成的后放（方便取消勾选） */
function planSortItems(items){
  return items.slice().sort((a,b)=>{
    if(a.done!==b.done) return a.done?1:-1;
    if(a.mode!==b.mode) return a.mode==='daily'?-1:1;
    return 0;
  });
}
