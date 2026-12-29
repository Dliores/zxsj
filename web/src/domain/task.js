/* domain/task.js —— 任务完成度读写：getVal / setVal / 待办统计 */
'use strict';

function curKey(){ return mode==='daily'?viewDate:viewWeek; }
function tasksCur(){ return data.tasks[mode]||[]; }
function allRoles(){
  const out=[];
  data.accounts.forEach(a=>a.regions.forEach(root=>walkVisible([root],n=>realRoles(n).forEach(c=>out.push({acc:a,root:root,node:n,role:c})))));
  return out;
}
function findRole(id){
  for(const a of data.accounts){
    let res=null;
    walkVisible(a.regions,n=>{ if(!res){ const c=n.roles.find(x=>x.id===id); if(c) res={acc:a,node:n,role:c}; } });
    if(res) return res;
  }
  return null;
}
function findNode(id){
  for(const a of data.accounts){
    let res=null;
    (function rec(nodes,parent){
      for(const n of nodes||[]){
        if(n.id===id){ res={node:n,acc:a,parent:parent}; return true; }
        if(rec(n.children,n)) return true;
      }
      return false;
    })(a.regions,null);
    if(res) return res;
  }
  return null;
}
/* 累计型日常（max>1，如风云箱子：每天 8 点 +1 个，最多囤 3 个 / 3 天）：
   当天没有显式记录时，从最近一次有记录的历史游戏日推导：
   每过一天「未打」+1（即已完成 -1），下限 0、上限 max；超过 max 天仍封顶 max 次未打。
   例：今天 3/3（全打完）→ 明天 8 点 2/3 → 后天 1/3 → 大后天 0/3（封顶）。 */
function accumPrevVal(m,k,roleId,tid,max){
  if(m!=='daily'||!(max>1)) return 0;
  const ex=data.exceptions[m];
  if(!ex) return 0;
  const key=roleId+'|'+tid;
  let cur=k;
  for(let back=1;back<=max;back++){
    cur=shiftDate(cur,-1);
    const row=ex[cur];
    if(row&&row[key]!==undefined) return Math.max(0,Math.min(max,(+row[key])-back));
  }
  return 0;   /* max 天内无记录 = 已攒满 max 次未打 = 0/max */
}
/* v7：exceptions 存「实际完成进度」——无记录 = 0（未完成），完成一个勾一个；
   每日 8 点 / 周三 8 点进入新周期后没有记录，自然全部回到未完成；
   累计型日常（max>1）走 accumPrevVal 按天递推，不清零。 */
function getVal(m,k,roleId,tid,max){
  const ex=data.exceptions[m];
  if(ex&&ex[k]){
    const v=ex[k][roleId+'|'+tid];
    if(v!==undefined) return +v;
  }
  return accumPrevVal(m,k,roleId,tid,max);
}
function setVal(m,k,roleId,tid,max,val){
  const ex=data.exceptions[m];
  val=Math.max(0,Math.min(max,+val||0));
  const key=roleId+'|'+tid;
  /* 累计型任务 0 也要留痕，否则隔天推导会跳过「今天没打」这一天 */
  const keepZero=(m==='daily'&&max>1);
  if(val<=0&&!keepZero){
    if(ex[k]){ delete ex[k][key]; if(!Object.keys(ex[k]).length) delete ex[k]; }
  }else{
    if(!ex[k]) ex[k]={};
    ex[k][key]=val;
  }
  save();
}
/* 本周期全部标为完成：v7 要显式写满，不能靠删记录（删记录=未完成） */
function markAllDone(m,k){
  const ex=data.exceptions[m], ts=data.tasks[m]||[];
  allRoles().forEach(x=>ts.forEach(t=>{
    if(!ex[k]) ex[k]={};
    ex[k][x.role.id+'|'+t.id]=t.max;
  }));
  save();
}
function pendingOf(roles,k){
  const ts=tasksCur(); let n=0;
  (roles||[]).filter(isRealRole).forEach(c=>ts.forEach(t=>{ if(getVal(mode,k,c.id,t.id,t.max)<t.max) n++; }));
  return n;
}
/* 整组是否全部完成（含下级合区）：供「只看未完成」按组隐藏用 */
function groupDone(node,k,max){
  const rs=[];
  walkVisible([node],n=>realRoles(n).forEach(c=>rs.push(c)));
  return rs.length>0 && rs.every(c=>getVal(mode,k,c.id,taskId,max)>=max);
}
function pendingCount(m,k){
  /* v7：默认未完成，所以按「所有角色 × 所有任务」统计，不能只遍历已有记录 */
  const roles=allRoles(), tasks=data.tasks[m]||[];
  let n=0;
  roles.forEach(x=>tasks.forEach(t=>{ if(getVal(m,k,x.role.id,t.id,t.max)<t.max) n++; }));
  return n;
}

