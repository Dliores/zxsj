/* state/tree.js —— 递归树遍历、序号排序、真实角色判定 */
'use strict';

function sampleData(){
  /* 与示例版 data.json、网页直开共用同一份虚构示例 */
  return exampleData();
}

/* 递归遍历所有节点 */
function walk(nodes,fn){ (nodes||[]).forEach(n=>{ fn(n); walk(n.children,fn); }); }
/* 递归遍历「未被打入冷宫」的节点（冷宫节点及其下级整体跳过） */
function walkVisible(nodes,fn){ (nodes||[]).forEach(n=>{ if(nodeCold(n)) return; fn(n); walkVisible(n.children,fn); }); }
/* 节点排序：有真实角色的排前面；组内再按序号 ord 升序（小的在前），无序号排后面，相同按名字。
   大区/小区通用。冷宫节点不算有角色。 */
function ordOf(n){ const v=+(n&&n.ord); return isFinite(v)&&v>0?v:9999; }
function nodeColdLocal(n){ const mc=n&&n.mc; return !!(mc&&mc.state==='cold'); }
function hasRealRoleDeep(n){
  if(!n||nodeColdLocal(n)) return false;
  if((n.roles||[]).some(isRealRole)) return true;
  return (n.children||[]).some(hasRealRoleDeep);
}
function sortNodes(nodes){
  return (nodes||[]).slice().sort((a,b)=>
    (hasRealRoleDeep(b)?1:0)-(hasRealRoleDeep(a)?1:0) ||
    ordOf(a)-ordOf(b) ||
    String(a.name||'').localeCompare(String(b.name||''),'zh',{numeric:true}));
}
/* 按对象上的 ord 字段排序（用于大区名分组等） */
function sortByOrd(items,getName){ return items.slice().sort((a,b)=>ordOf(a)-ordOf(b)||String(getName?getName(a):a.name||'').localeCompare(String(getName?getName(b):b.name||''),'zh',{numeric:true})); }

/* 默认占位角色（角色 1/2/3）不算数：判定只看昵称，UID 不参与 */
const DEFAULT_ROLE_RE=/^角色\s*\d+$/;
function isRealRole(c){ const n=String(c&&c.name||'').trim(); return !!n && !DEFAULT_ROLE_RE.test(n); }
function realRoles(node){ return (node.roles||[]).filter(isRealRole); }

