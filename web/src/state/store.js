/* state/store.js —— data 本体 + 读取 / 保存 */
'use strict';

/* 迁移改写了历史数据（如风云箱子完成度反转）：启动后由 main.js 写回 localStorage 与 data.json，
   不只是留在内存里 —— 否则不操作一次的话磁盘上一直是旧语义。
   注意：这两行必须在 load() 之前执行（load() 里 migrate 会调用 _noteMigrated 置位；
   挂 window 上而不是 let，是因为 store.js 在 load() 执行时局部 let 还处于 TDZ）。 */
window._migratedDirty=false;
function _noteMigrated(hadFlag, after){
  /* migrate() 是原地修改：必须在迁移前先取 hadFlag（旧数据没有 _fyBoxInvertFix） */
  if(after && after._fyBoxInvertFix && !hadFlag) window._migratedDirty=true;
}
let data=load();
function save(immediate){
  try{ localStorage.setItem(STANDALONE?FILE_KEY:STORE_KEY,JSON.stringify(data)); }catch(e){ toast('保存失败：存储空间可能已满'); }
  /* 双写：本地即写即用，data.json 落地由 server.py 落盘（演示/网页直开绝不外发） */
  if(IS_DEMO||STANDALONE) return;
  if(_saveT){ clearTimeout(_saveT); _saveT=null; }
  if(immediate) saveToServer();
  else _saveT=setTimeout(saveToServer,700);
}
let _saveT=null, _srvErrAt=0;
function saveToServer(){
  try{
    fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){ return r.json(); })
      .then(function(j){ if(!j||!j.ok) throw new Error('bad'); })
      .catch(function(){
        const now=Date.now();
        if(now-_srvErrAt>60000){ _srvErrAt=now; toast('data.json 落地失败（本地 localStorage 仍正常），稍后自动重试'); }
      });
  }catch(e){
    const now=Date.now();
    if(now-_srvErrAt>60000){ _srvErrAt=now; toast('data.json 落地失败（本地 localStorage 仍正常），稍后自动重试'); }
  }
}
/* 关闭 / 退出时立即落盘：不走 700ms 防抖，用同步 POST 把当前 data 写进 data.json。
   QtWebEngine 在窗口收进托盘、退出或页面卸载时会调用，避免最后一次改动只留在 localStorage。 */
function flushSaveSync(){
  if(IS_DEMO||STANDALONE) return true;
  if(_saveT){ clearTimeout(_saveT); _saveT=null; }
  if(!data || !data.accounts) return true;
  try{
    const x=new XMLHttpRequest();
    x.open('POST','/api/data',false);
    x.setRequestHeader('Content-Type','application/json');
    x.send(JSON.stringify(data));
    return x.status>=200 && x.status<300;
  }catch(e){ return false; }
}
window.__zxFlushSave=flushSaveSync;
window.addEventListener('beforeunload',flushSaveSync);
window.addEventListener('pagehide',flushSaveSync);

/* 启动对账：浏览器存储是空的而服务器有存档（清缓存/换浏览器）→ 采用 data.json 并重绘 */
function syncFromServer(){
  if(IS_DEMO||STANDALONE) return;
  fetch('/api/data').then(function(r){ return r.json(); }).then(function(j){
    if(!j||!j.ok||!j.data||!j.data.accounts) return;
    let local=null; try{ local=JSON.parse(localStorage.getItem(STORE_KEY)||'null'); }catch(e){}
    if(!local){
      const hadFlag=!!j.data._fyBoxInvertFix;
      data=migrate(j.data)||j.data;
      _noteMigrated(hadFlag, data);
      try{ localStorage.setItem(STORE_KEY,JSON.stringify(data)); }catch(e){}
      applyTheme();
      render();
      if(window._migratedDirty){ window._migratedDirty=false; save(); }
      toast('已从 data.json 恢复存档（'+(j.savedAt||'')+'）');
    }
  }).catch(function(){});
}

/* 删除角色 / 大区时级联清除该角色的全部关联数据（按 roleId 索引的各表）；返回清理项数。
   服务端每次保存前会自动把旧存档备份到 data.json.prev，便于误删后恢复。 */
function purgeRoleData(ids){
  const set={};
  (Array.isArray(ids)?ids:[ids]).forEach(function(x){ if(x) set[String(x)]=true; });
  const idsArr=Object.keys(set);
  if(!idsArr.length) return 0;
  const hit=function(k){
    if(!k) return false;
    for(let i=0;i<idsArr.length;i++){
      const rid=idsArr[i];
      if(k===rid || k.indexOf(rid+'|')===0) return true;
    }
    return false;
  };
  let removed=0;
  /* exceptions.daily / weekly：按日期分表，键为 roleId|taskId */
  if(data.exceptions && typeof data.exceptions==='object'){
    Object.keys(data.exceptions).forEach(function(mode){
      const tbl=data.exceptions[mode];
      if(!tbl || typeof tbl!=='object') return;
      Object.keys(tbl).forEach(function(day){
        const row=tbl[day];
        if(!row || typeof row!=='object') return;
        Object.keys(row).forEach(function(k){ if(hit(k)){ delete row[k]; removed++; } });
        if(!Object.keys(row).length) delete tbl[day];
      });
    });
  }
  /* zxMeta.tasks / bag / roles：读屏写入时间戳与来源 */
  if(data.zxMeta && typeof data.zxMeta==='object'){
    ['tasks','bag','roles'].forEach(function(sec){
      const tbl=data.zxMeta[sec];
      if(!tbl || typeof tbl!=='object') return;
      Object.keys(tbl).forEach(function(k){ if(hit(k)){ delete tbl[k]; removed++; } });
    });
  }
  /* dungeons.prog / drops / manual / bagExtra / selRole */
  const dg=data.dungeons;
  if(dg && typeof dg==='object'){
    ['prog','drops','manual','bagExtra'].forEach(function(sec){
      const tbl=dg[sec];
      if(!tbl || typeof tbl!=='object') return;
      Object.keys(tbl).forEach(function(k){ if(hit(k)){ delete tbl[k]; removed++; } });
    });
    if(hit(dg.selRole)) dg.selRole='';
  }
  /* plan.daily / weekly：键为 roleId */
  if(data.plan && typeof data.plan==='object'){
    ['daily','weekly'].forEach(function(sec){
      const tbl=data.plan[sec];
      if(!tbl || typeof tbl!=='object') return;
      Object.keys(tbl).forEach(function(k){ if(hit(k)){ delete tbl[k]; removed++; } });
    });
  }
  /* multi.picks / multi.saved：在线组与已保存多开组里的角色引用 */
  if(data.multi && typeof data.multi==='object'){
    if(Array.isArray(data.multi.picks)){
      const before=data.multi.picks.length;
      data.multi.picks=data.multi.picks.filter(function(p){ return !(p && hit(p.roleId)); });
      removed+=before-data.multi.picks.length;
    }
    if(Array.isArray(data.multi.saved)){
      data.multi.saved.forEach(function(g){
        if(!g || !Array.isArray(g.picks)) return;
        const before=g.picks.length;
        g.picks=g.picks.filter(function(p){ return !(p && hit(p.roleId)); });
        removed+=before-g.picks.length;
      });
    }
  }
  return removed;
}
/* 收集一个大区（含全部下级）下的角色 id */
function collectNodeRoleIds(node,out){
  out=out||[];
  if(!node) return out;
  (node.roles||[]).forEach(function(r){ if(r && r.id) out.push(r.id); });
  (node.children||[]).forEach(function(ch){ collectNodeRoleIds(ch,out); });
  return out;
}

