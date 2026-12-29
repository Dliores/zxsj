/* export/folder.js —— 固定文件夹保存（File System Access + IndexedDB） */
'use strict';


/* ===== 固定文件夹保存（File System Access API）=====
   选一次目录并授权，之后点「保存备份」直接覆盖同一个文件，不再弹窗。
   目录句柄存 IndexedDB（localStorage 存不了）。不支持的浏览器降级到普通下载。 */
const SAVE_FILENAME='牛马打工日记_备份.json';
const FSDB='zxsj-save-db', FSSORE='handles', FSKEY='backupDir';
let dirHandle=null;
function fsSupported(){ return !!(window.indexedDB && window.showDirectoryPicker); }
function openFsDb(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open(FSDB,1);
    r.onupgradeneeded=()=>{ r.result.createObjectStore(FSSORE); };
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
  });
}
async function loadDirHandle(){
  if(!fsSupported()) return null;
  try{
    const db=await openFsDb();
    return await new Promise(res=>{
      const tx=db.transaction(FSSORE,'readonly'); const rq=tx.objectStore(FSSORE).get(FSKEY);
      rq.onsuccess=()=>res(rq.result||null); rq.onerror=()=>res(null);
    });
  }catch(e){ return null; }
}
async function storeDirHandle(h){
  const db=await openFsDb();
  return new Promise((res,rej)=>{
    const tx=db.transaction(FSSORE,'readwrite'); tx.objectStore(FSSORE).put(h,FSKEY);
    tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error);
  });
}
function refreshSaveDock(){
  const el=document.getElementById('saveDockFolder'); if(!el) return;
  el.innerHTML='data.json 自动保存 · '+(
    fsSupported()
      ? (dirHandle?('备份文件夹：<b>'+esc(dirHandle.name)+'</b> · 每次覆盖 '+esc(SAVE_FILENAME)):'备份文件夹：<b>未设置</b>（点「选择文件夹」授权一次）')
      : '当前不支持固定备份文件夹，点「保存备份」将下载到默认文件夹');
}
async function pickFolder(){
  if(!fsSupported()){ toast('当前浏览器/打开方式不支持固定文件夹，请用 Edge 或 Chrome 通过 127.0.0.1 打开'); return; }
  try{
    const h=await window.showDirectoryPicker({mode:'readwrite'});
    const perm=await h.queryPermission({mode:'readwrite'});
    if(perm!=='granted'){ const p=await h.requestPermission({mode:'readwrite'}); if(p!=='granted'){ toast('未获得文件夹写入权限'); return; } }
    await storeDirHandle(h); dirHandle=h; refreshSaveDock();
    toast('已设置固定文件夹「'+h.name+'」');
  }catch(e){ if(e.name!=='AbortError') toast('选择文件夹失败：'+e.message); }
}
async function quickSave(){
  const text=JSON.stringify(data,null,2);
  if(fsSupported() && dirHandle){
    try{
      let perm=await dirHandle.queryPermission({mode:'readwrite'});
      if(perm!=='granted') perm=await dirHandle.requestPermission({mode:'readwrite'});
      if(perm!=='granted'){ toast('文件夹权限已失效，请重新点「选择文件夹」'); return; }
      const fh=await dirHandle.getFileHandle(SAVE_FILENAME,{create:true});
      const ws=await fh.createWritable(); await ws.write(text); await ws.close();
      toast('已保存到「'+dirHandle.name+' / '+SAVE_FILENAME+'」（覆盖）'); return;
    }catch(e){ toast('保存失败：'+e.message+'；请重新选择文件夹'); return; }
  }
  /* 降级：普通下载 */
  doExport();
}
