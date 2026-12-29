/* core/util.js —— 通用工具：uid / clone / esc / 建号建节点 */
'use strict';

let seq=0;
function uid(p){ seq++; return p+'_'+Date.now().toString(36)+'_'+seq.toString(36); }
function clone(o){ return JSON.parse(JSON.stringify(o)); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function mkRoles(n){ const a=[]; for(let i=1;i<=n;i++) a.push({id:uid('c'),name:'角色 '+i,uid:'',job:''}); return a; }
function mkNode(name,n,children,ord){ return {id:uid('n'),ord:ord||0,name:name,roles:mkRoles(n||3),children:children||[]}; }
function nextOrd(nodes){ return (nodes||[]).reduce((m,n)=>Math.max(m,+n.ord||0),0)+1; }
function buildChild(def,i){ return mkNode(def.name,3,(def.children||[]).map(buildChild),i+1); }
function buildRegion(name,i){ return mkNode(name,3,((REGION_TREE[name]||[])).map(buildChild),i+1); }
function mkAccount(name){ return {id:uid('a'),name:name,regions:Object.keys(REGION_TREE).map(buildRegion)}; }
function mkBlankAccount(name){ return {id:uid('a'),name:name,regions:[]}; }
/* 下一个不重名的「手机号 N」 */
function nextBlankAccName(){
  const used={}; (data.accounts||[]).forEach(a=>{ used[a.name]=1; });
  let i=(data.accounts||[]).length+1;
  while(used['手机号 '+i]) i++;
  return '手机号 '+i;
}
/* 按勾选的大区名建号：只建选中的大区（带官方合服链），可为空号 */
/* 按勾选的大区名建号：只建选中的大区（带官方合服链），可为空号 */
function mkAccountWithRegions(name,names){
  return {id:uid('a'),name:name,regions:(names||[]).map((nm,i)=>buildRegion(nm,i+1))};
}
/* 角色查找（打卡页 / 打本页共用）：昵称或 UID 模糊匹配，不区分大小写 */
function roleQueryActive(){ return !!(roleQuery||'').trim(); }
function roleMatch(r){
  const q=(roleQuery||'').trim().toLowerCase();
  if(!q) return true;
  return String((r&&r.name)||'').toLowerCase().indexOf(q)>=0 ||
         String((r&&r.uid)||'').toLowerCase().indexOf(q)>=0 ||
         String((r&&r.id)||'').toLowerCase().indexOf(q)>=0;
}
/* 角色总览「快速查找」：角色 ID（c_xxx）/ UID / 昵称 / 手机号 / 大区名，支持空格多词同时命中 */
function ovQueryActive(){ return !!(ovQuery||'').trim(); }
function ovMatch(x){
  const q=(ovQuery||'').trim().toLowerCase();
  if(!q) return true;
  const r=x.role||{};
  const hay=[r.id,r.uid,r.name,x.acc&&x.acc.name,x.root&&x.root.name,x.node&&x.node.name]
    .map(v=>String(v||'').toLowerCase()).join(' ');
  return q.split(/\s+/).filter(Boolean).every(t=>hay.indexOf(t)>=0);
}
function visibleRoles(node){ return realRoles(node).filter(roleMatch); }
function nodeHasMatch(node){
  if(realRoles(node).some(roleMatch)) return true;
  return (node.children||[]).some(nodeHasMatch);
}
