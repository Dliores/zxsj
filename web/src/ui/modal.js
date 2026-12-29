/* ui/modal.js —— 角色弹窗 / 建号弹窗 / 键盘 */
'use strict';


/* 角色弹窗 */
let pendingNodeId=null;
let roleModalOpenedAt=0;
let roleHeartbeatTimer=null;
function openRoleModal(nodeId){
  if(!findNode(nodeId)) return;
  pendingNodeId=nodeId;
  roleModalOpenedAt=Date.now();
  document.getElementById('roleNameIn').value='';
  document.getElementById('roleUidIn').value='';
  document.getElementById('roleJobIn').innerHTML='<option value="">— 不选 —</option>'+jobNames().map(j=>'<option value="'+esc(j)+'">'+esc(j)+'</option>').join('');
  document.getElementById('roleJobIn').value='';
  document.getElementById('roleModal').classList.add('show');
  /* 打开即清空剪贴板，并进入「复制 UID + 昵称自动分类填入」模式 */
  if(typeof zxNativeOp==='function') zxNativeOp('addRoleBegin');
  /* 每 2 秒给原生侧发心跳；页面刷新/异常导致弹窗消失时，原生看门狗 8 秒内自动退出该模式 */
  if(roleHeartbeatTimer) clearInterval(roleHeartbeatTimer);
  roleHeartbeatTimer=setInterval(function(){
    if(!document.getElementById('roleModal').classList.contains('show')){
      clearInterval(roleHeartbeatTimer); roleHeartbeatTimer=null; return;
    }
    if(typeof zxNativeOp==='function') zxNativeOp('addRoleHeartbeat');
  },2000);
  setTimeout(()=>document.getElementById('roleNameIn').focus(),40);
}
function closeRoleModal(){
  document.getElementById('roleModal').classList.remove('show');
  pendingNodeId=null;
  if(roleHeartbeatTimer){ clearInterval(roleHeartbeatTimer); roleHeartbeatTimer=null; }
  /* 取消 / 保存都清空剪贴板并恢复正常读屏 */
  try{ if(typeof zxNativeOp==='function') zxNativeOp('addRoleEnd'); }catch(e){}
}
/* 页面刷新/关闭前兜底退出添加角色模式，避免原生侧一直卡在填表模式 */
window.addEventListener('pagehide',function(){
  if(roleHeartbeatTimer){ clearInterval(roleHeartbeatTimer); roleHeartbeatTimer=null; }
  try{ if(typeof zxNativeOp==='function') zxNativeOp('addRoleEnd'); }catch(e){}
});
/* 原生剪贴板识别到 UID / 昵称 → 自动分类填入添加角色弹窗 */
window.onZxAddRoleCapture = function(o){
  if(!document.getElementById('roleModal').classList.contains('show')) return;
  if(o && o.uid) document.getElementById('roleUidIn').value=o.uid;
  if(o && o.nick){
    document.getElementById('roleNameIn').value=o.nick;
    if(typeof allRoles==='function'){
      const hit=allRoles().find(x=>x.role.name===o.nick && x.role.job);
      if(hit) document.getElementById('roleJobIn').value=hit.role.job;
    }
  }
  const bits=[];
  if(o && o.uid) bits.push('UID');
  if(o && o.nick) bits.push('昵称');
  if(bits.length) toast('✓ 添加角色 · 已自动填入'+bits.join(' + '));
};
function submitRoleModal(){
  if(!pendingNodeId) return;
  const name=document.getElementById('roleNameIn').value.trim();
  const uidVal=document.getElementById('roleUidIn').value.trim();
  const job=document.getElementById('roleJobIn').value;
  if(!name){ toast('请输入昵称'); return; }
  const f=findNode(pendingNodeId);
  if(!f){ closeRoleModal(); return; }
  f.node.roles.push({id:uid('c'),name:name,uid:uidVal,job:job});
  try{ save(true); }finally{ closeRoleModal(); render(); toast('已添加角色「'+name+'」'); }
}
document.getElementById('roleOk').addEventListener('click',submitRoleModal);
document.getElementById('roleCancel').addEventListener('click',closeRoleModal);
document.getElementById('roleModal').addEventListener('click',e=>{
  /* 刚打开 350ms 内不因遮罩点击关闭，避免双击按钮的第二下把弹窗点没 */
  if(e.target.id==='roleModal' && Date.now()-roleModalOpenedAt>350) closeRoleModal();
});

/* 直接建 1 个空手机号（无弹窗，点了立刻出现，展开后可加大区） */
function addOneBlankAcc(){
  const a=mkBlankAccount(nextBlankAccName());
  data.accounts.push(a);
  openAccs.add(a.id);
  save(); closeAccModal(); render();
  setTimeout(()=>{
    const el=document.querySelector('.acc-fold[data-id="'+a.id+'"]');
    if(el&&el.scrollIntoView) el.scrollIntoView({behavior:'smooth',block:'center'});
  },60);
  toast('已添加「'+a.name+'」（空号），加 大区 即可');
}

/* 建号弹窗：勾选大区 */
function openAccModal(){
  document.getElementById('accNameIn').value=nextBlankAccName();
  const picked=Object.keys(REGION_TREE);
  document.getElementById('accRegList').innerHTML=picked.map((nm)=>
    '<label><input type="checkbox" class="acc-cb" value="'+esc(nm)+'">'+esc(nm)+'</label>').join('');
  document.getElementById('accModal').classList.add('show');
  setTimeout(()=>document.getElementById('accNameIn').focus(),40);
}
function closeAccModal(){ document.getElementById('accModal').classList.remove('show'); }
function submitAccModal(){
  let name=document.getElementById('accNameIn').value.trim();
  if(!name) name=nextBlankAccName();
  const picked=Array.prototype.slice.call(document.querySelectorAll('#accRegList .acc-cb:checked')).map(x=>x.value);
  let a;
  try{ a=mkAccountWithRegions(name,picked); }
  catch(err){ console.error('mkAccountWithRegions',err); addOneBlankAcc(); return; }
  data.accounts.push(a);
  openAccs.add(a.id);                 /* 新建号默认展开，方便马上加大区/角色 */
  save(); closeAccModal(); render();
  setTimeout(()=>{
    const el=document.querySelector('.acc-fold[data-id="'+a.id+'"]');
    if(el&&el.scrollIntoView){ el.scrollIntoView({behavior:'smooth',block:'center'}); }
  },60);
  toast('已添加「'+name+'」'+(picked.length?('（'+picked.length+' 个大区）'):'（空号）'));
}
document.getElementById('accOk').addEventListener('click',submitAccModal);
document.getElementById('accCancel').addEventListener('click',closeAccModal);
document.getElementById('accSelAll').addEventListener('click',()=>{ document.querySelectorAll('#accRegList .acc-cb').forEach(c=>c.checked=true); });
document.getElementById('accSelNone').addEventListener('click',()=>{ document.querySelectorAll('#accRegList .acc-cb').forEach(c=>c.checked=false); });
document.getElementById('accModal').addEventListener('click',e=>{ if(e.target.id==='accModal') closeAccModal(); });

/* 删除角色 / 删除大区二次确认弹窗：双击 ✕ 只是打开确认，必须再点「确认删除」才执行 */
let delConfirmAction=null;
let delConfirmOpenedAt=0;
function openDeleteConfirm(title,body,onConfirm){
  delConfirmAction=onConfirm||null;
  delConfirmOpenedAt=Date.now();
  document.getElementById('delConfirmTitle').textContent=title||'确认删除';
  document.getElementById('delConfirmBody').innerHTML=body||'';
  document.getElementById('delConfirmModal').classList.add('show');
}
function closeDeleteConfirm(){
  delConfirmAction=null;
  document.getElementById('delConfirmModal').classList.remove('show');
}
document.getElementById('delConfirmCancel').addEventListener('click',closeDeleteConfirm);
document.getElementById('delConfirmOk').addEventListener('click',()=>{
  const fn=delConfirmAction;
  closeDeleteConfirm();
  if(fn) fn();
});
document.getElementById('delConfirmModal').addEventListener('click',e=>{
  /* 刚打开 350ms 内不因遮罩点击关闭，避免双击按钮的第二下把弹窗点没 */
  if(e.target.id==='delConfirmModal' && Date.now()-delConfirmOpenedAt>350) closeDeleteConfirm();
});
document.addEventListener('keydown',e=>{
  if(document.getElementById('delConfirmModal').classList.contains('show')){
    if(e.key==='Escape') closeDeleteConfirm();  /* 删除类操作不支持 Enter 确认，防误触 */
    return;
  }
  const accOpen=document.getElementById('accModal').classList.contains('show');
  if(accOpen){ if(e.key==='Escape') closeAccModal(); if(e.key==='Enter') submitAccModal(); return; }
  if(!document.getElementById('roleModal').classList.contains('show')) return;
  if(e.key==='Escape') closeRoleModal();
  if(e.key==='Enter') submitRoleModal();
});
