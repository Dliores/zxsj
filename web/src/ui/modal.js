/* ui/modal.js —— 角色弹窗 / 建号弹窗 / 键盘 */
'use strict';


/* 角色弹窗 */
let pendingNodeId=null;
let roleModalOpenedAt=0;
function openRoleModal(nodeId){
  if(!findNode(nodeId)) return;
  pendingNodeId=nodeId;
  roleModalOpenedAt=Date.now();
  document.getElementById('roleNameIn').value='';
  document.getElementById('roleUidIn').value='';
  document.getElementById('roleJobIn').innerHTML='<option value="">— 不选 —</option>'+jobNames().map(j=>'<option value="'+esc(j)+'">'+esc(j)+'</option>').join('');
  document.getElementById('roleJobIn').value='';
  document.getElementById('roleModal').classList.add('show');
  setTimeout(()=>document.getElementById('roleNameIn').focus(),40);
}
function closeRoleModal(){ document.getElementById('roleModal').classList.remove('show'); pendingNodeId=null; }
function submitRoleModal(){
  if(!pendingNodeId) return;
  const name=document.getElementById('roleNameIn').value.trim();
  const uidVal=document.getElementById('roleUidIn').value.trim();
  const job=document.getElementById('roleJobIn').value;
  if(!name){ toast('请输入昵称'); return; }
  const f=findNode(pendingNodeId);
  if(!f){ closeRoleModal(); return; }
  f.node.roles.push({id:uid('c'),name:name,uid:uidVal,job:job});
  save(); closeRoleModal(); render(); toast('已添加角色「'+name+'」');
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
document.addEventListener('keydown',e=>{
  const accOpen=document.getElementById('accModal').classList.contains('show');
  if(accOpen){ if(e.key==='Escape') closeAccModal(); if(e.key==='Enter') submitAccModal(); return; }
  if(!document.getElementById('roleModal').classList.contains('show')) return;
  if(e.key==='Escape') closeRoleModal();
  if(e.key==='Enter') submitRoleModal();
});
