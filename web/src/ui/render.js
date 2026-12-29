/* ui/render.js —— 总渲染入口 + 模式切换 + 横移滑块 */
'use strict';

function render(keepScroll){
  headerTabs();
  const df=document.getElementById('demoFlag');
  if(df) df.innerHTML=IS_DEMO?'<span class="demo-flag">演示数据 · 与你的真实数据隔离</span>':(STANDALONE?'<span class="demo-flag">网页示例模式 · 改动仅存本浏览器</span>':'');
  const sd=document.getElementById('saveDockFolder');
  if(sd && STANDALONE) sd.textContent='网页示例模式 · 改动仅存本浏览器，点「保存备份」可导出 JSON';
  const body=document.getElementById('viewBody');
  /* 打勾后整页重绘：连同 Excel 表内部滚动位置一起保存，避免跳回表头 */
  const oldOv=document.getElementById('ovWrap');
  const ovL=keepScroll&&oldOv?oldOv.scrollLeft:0, ovT=keepScroll&&oldOv?oldOv.scrollTop:0;
  const y=keepScroll?(window.scrollY||document.documentElement.scrollTop):0;
  if(checkMode&&(tab==='task'||tab==='role')) body.innerHTML=statHTML()+checkViewHTML();
  else if(tab==='task') body.innerHTML=statHTML()+taskViewHTML();
  else if(tab==='role') body.innerHTML=statHTML()+roleViewHTML();
  else if(tab==='dungeon') body.innerHTML=dungeonViewHTML();
  else if(tab==='auction') body.innerHTML=auctionViewHTML();
  else if(tab==='weekly') body.innerHTML=weeklyViewHTML();
  else if(tab==='screen') body.innerHTML=screenViewHTML();
  else if(tab==='multi') body.innerHTML=multiViewHTML();
  else body.innerHTML=editViewHTML();
  /* 左右提示面板：挂到 root 下，避免被 viewBody 重绘冲掉 */
  const oldL=document.getElementById('sideLeft'), oldR=document.getElementById('sideRight');
  if(oldL) oldL.remove(); if(oldR) oldR.remove();
  const sp=sidePanelsHTML();
  if(sp){ const wrap=document.createElement('div'); wrap.innerHTML=sp;
    while(wrap.firstChild) document.getElementById('zx-root').appendChild(wrap.firstChild); }
  if(keepScroll){ window.scrollTo(0,y); document.documentElement.scrollTop=y; }
  bindOvSlider();
  if(keepScroll&&(ovL||ovT)){
    const ov=document.getElementById('ovWrap');
    if(ov){ ov.scrollLeft=ovL; ov.scrollTop=ovT;
      const sl=document.getElementById('ovSlider');
      if(sl){ const max=ov.scrollWidth-ov.clientWidth; sl.value=max>0?Math.round(ovL/max*1000):0; } }
  }
  refreshCtx();
  /* 当前角色信息有变化就同步到原生悬浮窗（读屏页 / 其他页面打卡改动都会走到这里） */
  if(typeof zxPushOverlayRole==='function') zxPushOverlayRole();
}
/* Excel 表横移滑块：滑块 ↔ 表格滚动 双向同步 */
let _ovSyncing=false;
function bindOvSlider(){
  const wrap=document.getElementById('ovWrap'), sl=document.getElementById('ovSlider');
  if(!wrap||!sl) return;
  sl.oninput=function(){
    if(_ovSyncing) return;
    const max=wrap.scrollWidth-wrap.clientWidth;
    wrap.scrollLeft=max*(+sl.value/1000);
  };
  wrap.onscroll=function(){
    if(_ovSyncing) return;
    const max=wrap.scrollWidth-wrap.clientWidth;
    _ovSyncing=true; sl.value=max>0?Math.round(wrap.scrollLeft/max*1000):0; _ovSyncing=false;
    updateFollowPanel();
  };
  wrap.addEventListener('scroll',updateFollowPanel,{passive:true});
}
function modeSwitchHTML(){
  return '<div class="zx-toolbar">'+
    '<button class="zx-btn '+(mode==='daily'&&!checkMode?'on':'')+'" data-act="mode" data-mode="daily">日常（每日 8 点重置）</button>'+
    '<button class="zx-btn '+(mode==='weekly'&&!checkMode?'on':'')+'" data-act="mode" data-mode="weekly">周常（周三 8 点重置）</button>'+
    '<button class="zx-btn '+(checkMode?'on':'')+'" data-act="check-mode" title="按单项任务查所有角色的完成进度（0-上限）；未录入显示 0-0">未完成检查</button>'+
  '</div>';
}
function weekdayCN(str){ const [y,m,d]=str.split('-').map(Number); return ['周日','周一','周二','周三','周四','周五','周六'][new Date(Date.UTC(y,m-1,d)).getUTCDay()]; }

