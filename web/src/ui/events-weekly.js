/* 本周要务页的交互。act 前缀 wk- 与主处理器完全不重叠，独立监听 */
'use strict';

document.addEventListener('click', function(e){
  const el=e.target.closest('[data-act]');
  if(!el) return;
  const act=el.dataset.act;
  if(act!=='wk-week'&&act!=='wk-edit-mode'&&act!=='wk-rec'&&act!=='wk-bump'&&
     act!=='wk-add-track'&&act!=='wk-del-track'&&act!=='wk-add-task'&&act!=='wk-del-task') return;

  if(act==='wk-week'){
    const v=+el.dataset.v;
    viewDate=v===0?todayStr():shiftDate(viewDate,v*7);
    viewWeek=weekKeyOf(viewDate);
    render(true); return;
  }

  if(act==='wk-edit-mode'){ wkEditing=!wkEditing; render(true); toast(wkEditing?'编辑模式：改名 / 增删小项 / 填昵称':'已退出编辑'); return; }

  if(act==='wk-rec'){ wkToggleRec(el.dataset.kind,el.dataset.id); render(true); return; }

  if(act==='wk-bump'){
    const t=wkTaskById(el.dataset.id);
    if(!t){ toast('小项不存在'); return; }
    const rid=dungeonCfg().selRole;
    if(!rid){ toast('先在上面选一个角色'); return; }
    const cur=getVal('weekly',viewWeek,rid,t.id,t.max);
    /* 左键 +1；已经打满再点一下 = 清零，方便误操作后直接复位 */
    const next=cur>=t.max?0:cur+1;
    setVal('weekly',viewWeek,rid,t.id,t.max,next);
    render(true);
    if(next===0) toast('「'+(t.alias||t.name)+'」已清零');
    else if(next>=t.max) toast('「'+(t.alias||t.name)+'」达成 → 活跃 +'+wkTaskAct(t.id));
    return;
  }

  if(act==='wk-add-track'){ wkAddTrack(); render(true); toast('已新增轨道，点「编辑要务」改名'); return; }
  if(act==='wk-del-track'){
    const tr=wkTrackById(el.dataset.id);
    if(!tr) return;
    if(!confirm('删除轨道「'+tr.name+'」以及它下面所有小项？')) return;
    wkDelTrack(tr.id); render(true); toast('已删除'); return;
  }
  if(act==='wk-add-task'){ wkAddTask(el.dataset.id); render(true); return; }
  if(act==='wk-del-task'){
    const t=wkTaskById(el.dataset.id);
    if(!t) return;
    if(!confirm('删除小项「'+(t.alias||t.name)+'」？它的活跃配置也一起删。')) return;
    wkDelTask(t.id); render(true); toast('已删除'); return;
  }
});

/* 右键撤销一步 */
document.addEventListener('contextmenu', function(e){
  const el=e.target.closest('[data-act="wk-bump"]');
  if(!el) return;
  e.preventDefault();
  const t=wkTaskById(el.dataset.id); if(!t) return;
  const rid=dungeonCfg().selRole; if(!rid) return;
  const cur=getVal('weekly',viewWeek,rid,t.id,t.max);
  setVal('weekly',viewWeek,rid,t.id,t.max,Math.max(0,cur-1));
  render(true);
});

/* 输入类：改数据但不整页重绘，避免输入框失焦 */
document.addEventListener('change', function(e){
  const el=e.target.closest('[data-act]');
  if(!el) return;
  const act=el.dataset.act;

  if(act==='wk-acc-sel'){
    wkSelAcc=el.value;
    const acc=data.accounts.find(a=>a.id===wkSelAcc);
    let first='';
    if(acc) walkVisible(acc.regions,function(n){
      if(!first){ const rs=realRoles(n); if(rs.length) first=rs[0].id; }
    });
    const cfg=dungeonCfg(); cfg.selRole=first; save(); render(true); return;
  }
  if(act==='wk-sel'){
    const cfg=dungeonCfg(); cfg.selRole=el.value; wkSelAcc=wkAccOfRole(el.value)||wkSelAcc; save(); render(true); return;
  }
  if(act==='wk-extra'){
    const rid=dungeonCfg().selRole; if(!rid) return;
    wkSetBagExtra(rid,el.value);
    render(true);
    toast('手工袋子：'+wkBagExtra(rid)+' 个'); return;
  }

  if(act==='wk-track-name'){ const t=wkTrackById(el.dataset.id); if(t){ t.name=el.value.trim()||t.name; save(); } return; }
  if(act==='wk-track-alias'){ const t=wkTrackById(el.dataset.id); if(t){ t.alias=el.value.trim(); save(); } return; }
  if(act==='wk-task-name'){ const t=wkTaskById(el.dataset.id); if(t){ t.name=el.value.trim()||t.name; save(); } return; }
  if(act==='wk-task-alias'){ const t=wkTaskById(el.dataset.id); if(t){ t.alias=el.value.trim(); save(); } return; }

  if(act==='wk-task-max'){
    const t=wkTaskById(el.dataset.id); if(!t) return;
    const n=Math.max(1,Math.min(99,+el.value||1));
    t.max=n;
    /* steps 长度跟着 max 走，保持「只有最后一次才给活跃」 */
    wkSetTaskAct(t.id, wkTaskAct(t.id));
    /* 已有进度压到新上限 */
    const rid=dungeonCfg().selRole;
    if(rid){ const cur=getVal('weekly',viewWeek,rid,t.id,99); if(cur>n) setVal('weekly',viewWeek,rid,t.id,n,n); }
    render(true); return;
  }
  if(act==='wk-task-act'){
    const t=wkTaskById(el.dataset.id); if(!t) return;
    wkSetTaskAct(t.id,Math.max(0,+el.value||0));
    render(true); return;
  }
});
