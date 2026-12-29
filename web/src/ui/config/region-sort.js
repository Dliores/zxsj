/* ui/config/region-sort.js —— 编辑页 · 大区 / 合区递归排序面板 */
'use strict';

/* ===== 编辑页顶部：大区排序面板（跨所有手机号，按大区名统一 ord） ===== */
const rsOpen=new Set();  /* 排序面板里展开小区的大区名 */
function allRegionNames(){
  const names=[];
  data.accounts.forEach(a=>(a.regions||[]).forEach(r=>{ if(names.indexOf(r.name)<0) names.push(r.name); }));
  return names;
}
function regionOrdMap(){
  const m={};
  data.accounts.forEach(a=>(a.regions||[]).forEach(r=>{ if(m[r.name]===undefined||ordOf(r)<m[r.name]) m[r.name]=ordOf(r); }));
  return m;
}
function setRegionOrder(names){
  names.forEach((name,i)=>{
    data.accounts.forEach(a=>(a.regions||[]).forEach(r=>{ if(r.name===name) r.ord=i+1; }));
  });
  save();
}
/* ===== 递归路径工具：path 是从大区往下的名字数组，如 ['世外桃源','明月天涯'] ===== */
/* 按名字路径找节点（在某账号内） */
function nodeAtPath(acc,path){
  let node=(acc.regions||[]).find(r=>r.name===path[0]);
  for(let i=1;i<path.length&&node;i++) node=(node.children||[]).find(c=>c.name===path[i]);
  return node;
}
/* 某路径下的直接子节点（跨所有手机号去重，取最小 ord）+ 是否有下级 */
function kidsAtPath(path){
  const map={};
  data.accounts.forEach(a=>{
    const p=path.length?nodeAtPath(a,path):null;
    const nodes=path.length?(p?(p.children||[]):[]):(a.regions||[]);
    nodes.forEach(ch=>{
      const hk=(ch.children||[]).length>0, hr=hasRealRoleDeep(ch);
      if(map[ch.name]===undefined) map[ch.name]={name:ch.name,ord:ordOf(ch),hasKids:hk,hasRole:hr};
      else {
        if(ordOf(ch)<map[ch.name].ord) map[ch.name].ord=ordOf(ch);
        if(hk) map[ch.name].hasKids=true;
        if(hr) map[ch.name].hasRole=true;
      }
    });
  });
  return Object.keys(map).map(k=>map[k]).sort((x,y)=>x.ord-y.ord||x.name.localeCompare(y.name,'zh'));
}
/* 设置某路径下子节点的顺序（按名字同步到所有手机号） */
function setOrderAtPath(path,names){
  names.forEach((nm,i)=>{
    data.accounts.forEach(a=>{
      const p=path.length?nodeAtPath(a,path):null;
      const nodes=path.length?(p?(p.children||[]):[]):(a.regions||[]);
      nodes.forEach(ch=>{ if(ch.name===nm) ch.ord=i+1; });
    });
  });
  save();
}
/* 递归渲染某路径下的所有层级（最多渲染实际存在的层级） */
function sortTreeHTML(path,level){
  const kids=kidsAtPath(path);
  if(!kids.length) return '';
  let h='<div class="rs-subs lv'+level+'">';
  kids.forEach((k,j)=>{
    const childPath=path.concat([k.name]);
    const key=childPath.join('|');
    const open=rsOpen.has(key);
    h+='<div class="reg-sort-row sub lv'+level+'"><span class="rs-num">'+(j+1)+'</span>'+
       '<span class="rs-name'+(k.hasKids?' rs-toggle':'')+'" '+(k.hasKids?'data-act="rs-toggle" data-path="'+esc(key)+'" title="展开/折叠下一级"':'')+'>'+
       (k.hasKids?'<span class="tw">'+(open?'▾':'▸')+'</span>':'')+esc(k.name)+
       '<span class="rs-tag'+(k.hasRole?' yes':'')+'">'+(k.hasRole?'有角色':'空')+'</span></span>'+
       '<span class="rs-mv"><button data-act="rs-mv-up" data-path="'+esc(key)+'" '+(j===0?'disabled':'')+' title="上移">▲</button>'+
       '<button data-act="rs-mv-dn" data-path="'+esc(key)+'" '+(j===kids.length-1?'disabled':'')+' title="下移">▼</button></span></div>';
    if(open&&k.hasKids) h+=sortTreeHTML(childPath,level+1);
  });
  return h+'</div>';
}
function regionSortPanelHTML(){
  const roots=kidsAtPath([]);
  /* 没大区时不再整个隐藏，保留面板并提示，避免看起来像功能消失 */
  if(!roots.length) return '<div class="zx-sec"><h3>大区排序（优先级）</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">当前还没有任何大区。请到下方「手机号 → 大区」给某个手机号<b>添加大区</b>，这里就会出现排序列表。</div></div>';
  let h='<div class="zx-sec"><h3>大区排序（优先级）</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">数字小的排前面，决定同组内的顺序；改动会同步到<b>所有手机号</b>里的同名节点。实际显示时<b>有真实角色的节点自动排在前面</b>，空节点（只有占位「角色 N」）排后面。<b>点名字</b>可逐级展开小区服、下一级，每层都能单独排序。</div>'+
    '<div class="reg-sort-list">';
  roots.forEach((r,i)=>{
    const key=r.name, open=rsOpen.has(key);
    h+='<div class="reg-sort-row"><span class="rs-num">'+(i+1)+'</span>'+
       '<span class="rs-name'+(r.hasKids?' rs-toggle':'')+'" '+(r.hasKids?'data-act="rs-toggle" data-path="'+esc(key)+'" title="展开/折叠下一级"':'')+'>'+
       (r.hasKids?'<span class="tw">'+(open?'▾':'▸')+'</span>':'')+esc(r.name)+
       '<span class="rs-tag'+(r.hasRole?' yes':'')+'">'+(r.hasRole?'有角色':'空')+'</span></span>'+
       '<span class="rs-mv"><button data-act="rs-mv-up" data-path="'+esc(key)+'" '+(i===0?'disabled':'')+' title="上移">▲</button>'+
       '<button data-act="rs-mv-dn" data-path="'+esc(key)+'" '+(i===roots.length-1?'disabled':'')+' title="下移">▼</button></span></div>';
    if(open&&r.hasKids) h+=sortTreeHTML([r.name],1);
  });
  h+='</div></div>';
  return h;
}

