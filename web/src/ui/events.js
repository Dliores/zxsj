/* ui/events.js —— 事件总线：dblclick / click / 右键 / change / 导入 */
'use strict';


/* 双击：加角色 / 删角色 / 删节点 */
document.addEventListener('dblclick',function(e){
  const add=e.target.closest('[data-dbl="add-role"]');
  if(add){ e.preventDefault(); openRoleModal(add.dataset.node); return; }
  const del=e.target.closest('[data-dbl="del-role"]');
  if(del){
    e.preventDefault(); e.stopPropagation();
    const f=findNode(del.dataset.node);
    if(!f) return; const ci=+del.dataset.ci, c=f.node.roles[ci];
    if(!c) return;
    openDeleteConfirm('确认删除角色',
      '即将删除角色「'+esc(c.name)+'」'+(c.uid?'（UID '+esc(c.uid)+'）':'')+'。<br>'+
      '将<b>同时清除</b>该角色的打卡记录、读屏时间戳、副本进度 / 掉落、计划与多开组引用；删除前系统会自动备份存档（data.json.prev）。此操作不可撤销。',
      function(){
        const n=purgeRoleData([c.id]);
        f.node.roles.splice(ci,1);
        save(); render();
        toast('已删除角色「'+c.name+'」，并清除 '+n+' 项关联数据');
      });
    return;
  }
  const dn=e.target.closest('[data-dbl="del-node"]');
  if(dn){
    e.preventDefault(); e.stopPropagation();
    const f=findNode(dn.dataset.node);
    if(!f) return;
    const arr=f.parent?f.parent.children:f.acc.regions;
    const idx=arr.findIndex(n=>n.id===f.node.id);
    if(idx<0) return;
    const ids=collectNodeRoleIds(f.node);
    openDeleteConfirm('确认删除大区',
      '即将删除「'+esc(f.node.name)+'」及其全部下级与 <b>'+ids.length+'</b> 个角色。<br>'+
      '将<b>同时清除</b>这些角色的打卡记录、读屏时间戳、副本进度 / 掉落、计划与多开组引用；删除前系统会自动备份存档（data.json.prev）。此操作不可撤销。',
      function(){
        const n=purgeRoleData(ids);
        arr.splice(idx,1);
        save(); render();
        toast('已删除「'+f.node.name+'」（'+ids.length+' 个角色），并清除 '+n+' 项关联数据');
      });
    return;
  }
});

document.addEventListener('click',function(e){
  const tabBtn=e.target.closest('.zx-tab');
  if(tabBtn){ tab=tabBtn.dataset.tab; render(); return; }
  /* 加角色：单击或双击都弹窗（以前只认双击，点一下没反应像坏了） */
  const addRoleEl=e.target.closest('[data-dbl="add-role"]');
  if(addRoleEl){ openRoleModal(addRoleEl.dataset.node); return; }
  if(e.target.closest('[data-act="role-search-clear"]')){ roleQuery=''; render(true); return; }
  if(e.target.closest('[data-act="ov-search-clear"]')){ ovQuery=''; render(true); return; }
  if(e.target.closest('#taskSel') || e.target.closest('#taskSelSide') || e.target.closest('#taskSelCheck') || e.target.closest('#roleSel')) return;
  const actEl=e.target.closest('[data-act]');
  if(!actEl) return;
  const act=actEl.dataset.act, ai=+actEl.dataset.ai;

  /* ===== 多开协作（新工程新增）===== */
  if(act && act.indexOf('multi-')===0){
    const m=multiCfg();
    if(act==='multi-enable'){
      m.enabled=!m.enabled;
      if(m.enabled){
        const regions=multiRegions();
        if(!regions.length){ m.enabled=false; toast('还没有角色，请先到「编辑」页添加'); render(true); return; }
        if(m.region!=='*' && !multiRegion(m.region)) m.region=regions[0].name;
        m.picks=multiPrunePicks(m.picks);   /* 默认不自动勾选任何角色；已勾选的保留 */
        if(!m.dg) m.dg={catId:'',dgId:'',lv:''};
        toast('多开模式已开启：默认不勾选角色；每个手机号同时只能在线 1 个角色，可跨大区勾选');
      }else{
        toast('多开模式已关闭（原有页面不受影响）');
      }
      save(); render(true); return;
    }
    if(act==='multi-region'){ multiSetRegion(actEl.dataset.region||''); render(true); return; }
    if(act==='multi-pick-role'){
      const accId=actEl.dataset.acc||'', roleId=actEl.dataset.role||'';
      const prev=multiAccPick(accId, roleId);   /* 同手机号原在线角色（如有） */
      const on=multiTogglePick(accId, roleId);
      if(on&&prev){
        const cur=multiAccPick(accId, '');
        toast('同账号只能在线 1 个角色：已从 '+prev.reg+'·'+prev.role.name+' 切换为 '+(cur?cur.reg+'·'+cur.role.name:'新角色'));
      }
      render(true); return;
    }
    if(act==='multi-auto-pick'){
      const rname=m.region||'';
      if(!multiRegion(rname)){ toast('请先选中某一个大区（「全部大区」下不支持一键勾选）'); return; }
      const n=multiAutoPickRegion(rname);
      render(true); toast('已把「'+rname+'」每个手机号第 1 个角色设为在线（'+n+' 个）；这些手机号在其它区的已选会被换下'); return;
    }
    if(act==='multi-clear-region'){
      const rname=m.region||'';
      const n=multiClearRegion(rname);
      render(true); toast(n?('已取消「'+rname+'」的 '+n+' 个已勾选角色，其它大区保留'):'本区没有已勾选的角色'); return;
    }
    if(act==='multi-clear-picks'){ m.picks=[]; save(); render(true); return; }
    if(act==='multi-save-group'){
      const inp=document.getElementById('multiGroupName');
      if(multiSaveGroup(inp?inp.value:'')) render(true);
      return;
    }
    if(act==='multi-load-group'){ if(multiLoadGroup(actEl.dataset.id||'')) render(true); return; }
    if(act==='multi-del-group'){
      const g=m.saved.find(s=>s.id===actEl.dataset.id);
      if(g && confirm('确认删除多开组「'+g.name+'」？（只删组，不会动角色和打卡记录）')){
        multiDelGroup(g.id); render(true); toast('已删除多开组');
      }
      return;
    }
    if(act==='multi-subtab'){
      const v=actEl.dataset.v||'daily';
      if(['daily','weekly','dungeon','overview'].indexOf(v)>=0){ m.subtab=v; save(); }
      render(true); return;
    }
    if(act==='multi-today'){ viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); render(true); return; }
    if(act==='multi-cell'){
      const mode2=(m.subtab==='weekly'?'weekly':'daily');
      const k2=(mode2==='daily'?viewDate:viewWeek);
      const rid=actEl.dataset.rid||'', tid=actEl.dataset.tid||'', max=Math.max(1,+actEl.dataset.max||1);
      multiCellStep(mode2, k2, rid, tid, max, 1);   /* 左键 +1（1 次项直接确定） */
      render(true); return;
    }
    if(act==='multi-row'){
      /* 左键点任务名 = 全组 +1 */
      const mode2=(m.subtab==='weekly'?'weekly':'daily');
      const k2=(mode2==='daily'?viewDate:viewWeek);
      const tid=actEl.dataset.tid||'', max=Math.max(1,+actEl.dataset.max||1);
      const ids=multiSquadIds(); if(!ids.length) return;
      multiRowStep(mode2, k2, ids, tid, max, 1);
      render(true); return;
    }
    if(act==='multi-row-step'){
      /* 任务行「+1 / −1」：全组每个角色各自 +1 / −1，不抹平各自已有进度 */
      const mode2=(m.subtab==='weekly'?'weekly':'daily');
      const k2=(mode2==='daily'?viewDate:viewWeek);
      const tid=actEl.dataset.tid||'', max=Math.max(1,+actEl.dataset.max||1);
      const dir=(actEl.dataset.dir==='-1'?-1:1);
      const ids=multiSquadIds(); if(!ids.length) return;
      const n=multiRowStep(mode2, k2, ids, tid, max, dir);
      if(!n) toast(dir>0?'全组都已经是满进度了':'全组都已经是 0 了');
      render(true); return;
    }
    if(act==='multi-row-done'){
      /* 任务行「全完成 / 清零」 */
      const mode2=(m.subtab==='weekly'?'weekly':'daily');
      const k2=(mode2==='daily'?viewDate:viewWeek);
      const tid=actEl.dataset.tid||'', max=Math.max(1,+actEl.dataset.max||1);
      const on=actEl.dataset.on==='1';
      const ids=multiSquadIds(); if(!ids.length) return;
      multiSetRow(mode2, k2, ids, tid, max, on?max:0);
      render(true); return;
    }
    if(act==='multi-col'){
      const mode2=(m.subtab==='weekly'?'weekly':'daily');
      const k2=(mode2==='daily'?viewDate:viewWeek);
      const rid=actEl.dataset.rid||''; if(!rid) return;
      multiToggleCol(mode2, k2, rid, data.tasks[mode2]||[]);
      render(true); return;
    }
    if(act==='multi-dgcat'){
      const catId=actEl.dataset.cat||'';
      const cat=(dungeonCfg().cats||[]).find(c=>String(c.id)===String(catId));
      if(!cat) return;
      const first=(cat.dungeons||[])[0];
      multiSetDg(catId, first?first.id:'', ''); render(true); return;
    }
    if(act==='multi-dgdg'){ multiSetDg(actEl.dataset.cat||'', actEl.dataset.dg||'', ''); render(true); return; }
    if(act==='multi-dglv'){
      const cur=multiCurDg(); if(!cur) return;
      multiSetDg(cur.cat.id, cur.dg.id, actEl.dataset.lv||''); render(true); return;
    }
    if(act==='multi-dg-one'){
      const cur=multiCurDg(); if(!cur) return;
      const rid=actEl.dataset.rid||'', on=actEl.dataset.on==='1';
      const r=multiDgSetOne(rid, cur.dg, cur.lv, on);
      if(r==='skip') toast(cur.dg.limit==='weekly'?'本周已打过，不再重复记录':'今日已打过，不再重复记录');
      render(true); return;
    }
    if(act==='multi-dg-all'){
      const cur=multiCurDg(); if(!cur) return;
      const on=actEl.dataset.on==='1';
      const ids=multiSquadIds(); if(!ids.length){ toast('先勾选在线角色'); return; }
      const res=multiDgBatch(ids, cur.dg, cur.lv, on);
      if(on) toast('全组通关「'+cur.dg.name+'」：'+res.ok+' 人已记录'+(res.skip?'，'+res.skip+' 人本周期已打过已跳过':''));
      else toast('已撤销全组「'+cur.dg.name+'」本次通关记录（'+res.ok+' 人）');
      render(true); return;
    }
  }

  /* 外观设置 */
  /* 我的计划：任务前 □ 勾选 / 取消（左侧「我的计划 · 提醒」同步） */
  if(act==='plan-toggle'){
    const pm=(actEl.dataset.mode==='weekly'?'weekly':'daily');
    const prid=actEl.dataset.role||'', ptid=actEl.dataset.task||'';
    const pt=(data.tasks[pm]||[]).find(x=>x.id===ptid);
    const pon=planToggle(pm, prid, ptid);
    render(true);
    toast((pon?'已加入计划：':'已取消计划：')+(pt?pt.name:ptid));
    return;
  }
  if(act==='theme-pick-bg'){ if(window.pickBgImage) window.pickBgImage(); else toast('请在原生窗口里使用'); return; }
  if(act==='theme-clear-bg'){ themeCfg().bg=false; if(window.clearBgImage) window.clearBgImage(); applyTheme(); save(); render(true); toast('已移除背景'); return; }
  if(act==='theme-bg-mode'){ themeCfg().bgMode=actEl.dataset.v; applyTheme(); save(); render(true); return; }
  if(act==='theme-reset'){ data.theme=clone(DEFAULT_THEME); applyTheme(); save(); render(true); toast('外观已恢复默认'); return; }

  /* 银价刷新 / 手动填价 */
  if(act==='silver-refresh'){ refreshSilver(true); return; }
  if(act==='silver-manual-toggle'){ showSilverManual=!showSilverManual; render(true); return; }

  /* 拍卖竞价 */
  if(act==='auc-people'){ aucCfg().people=Math.max(2,Math.min(25,+actEl.dataset.v||10)); save(); render(); return; }
  if(act==='auc-use'){ aucCfg().bid=Math.max(0,+actEl.dataset.v||0); save(); render(); return; }

  /* 打本配置：增删类别 / 副本 */
  if(act==='dg-add-cat'){ dungeonCfg().cats.push({id:uid('dc'),name:'新副本类别',dungeons:[]}); save(); render(); return; }
  if(act==='dg-del-cat'){
    if(!confirm('确认删除该副本类别及其下所有副本？打卡次数记录会保留但不显示。')) return;
    dungeonCfg().cats.splice(+actEl.dataset.ci,1); save(); render(); return;
  }
  if(act==='dg-add'){
    const cat=dungeonCfg().cats[+actEl.dataset.ci]; if(!cat) return;
    (cat.dungeons||(cat.dungeons=[])).push({id:uid('dg'),name:'新副本',limit:'daily',levels:[],act:0,dropPer:1}); save(); render(); return;
  }
  if(act==='dg-del'){
    if(!confirm('确认删除该副本？')) return;
    const cat=dungeonCfg().cats[+actEl.dataset.ci]; if(!cat) return;
    cat.dungeons.splice(+actEl.dataset.di,1); save(); render(); return;
  }
  /* 打本页：点当前已选角色=收起/展开切换；点其他角色=切换过去并展开 */
  if(act==='dg-sel'){
    const id=actEl.dataset.id, cur=dungeonCfg().selRole;
    if(cur===id) dgPanelFold=!dgPanelFold;          /* 再点同一个 → 收起/展开 */
    else { dungeonCfg().selRole=id; dgPanelFold=false; save(); }  /* 点别的号 → 展开那个 */
    render(true);
    if(!dgPanelFold) setTimeout(function(){ const p=document.querySelector('.dg-inline'); if(p&&p.scrollIntoView) p.scrollIntoView({behavior:'smooth',block:'nearest'}); },30);
    return;
  }
  if(act==='dg-pos'){ const p=actEl.dataset.v, i=dgPos.indexOf(p); if(i>=0) dgPos.splice(i,1); else dgPos.push(p); render(true); return; }
  if(act==='dg-pos-clear'){ dgPos=[]; render(true); return; }
  if(act==='dg-undone'){ dgUndoneOnly=!dgUndoneOnly; render(true); return; }
  if(act==='dg-sort'){ dungeonCfg().sortBy=actEl.dataset.v; save(); render(true); return; }
  if(act==='dg-fold'){ dgPanelFold=!dgPanelFold; render(true); return; }
  if(act==='dg-catsel'){
    dgCatSel=dgCatSel===actEl.dataset.v?'':actEl.dataset.v; dgOneDg=''; render(true); return;
  }
  if(act==='dg-catplus'){
    const k=actEl.dataset.v; dgCatSel=k; dgOneDg=''; render(true); return;
  }
  if(act==='dg-onedg'){ dgOneDg=dgOneDg===actEl.dataset.v?'':actEl.dataset.v; render(true); return; }
  if(act==='dg-dgclear'){ dgCatSel=''; dgOneDg=''; render(true); return; }
  if(act==='dg-toggle'){ const id=actEl.dataset.id; if(dgOpen[id]) delete dgOpen[id]; else dgOpen[id]=true; render(true); return; }
  if(act==='dg-hit'){
    const cfg=dungeonCfg(), sel=cfg.selRole;
    if(!sel){ toast('先在上面选中当前要打的号'); return; }
    let dg=null; (cfg.cats||[]).forEach(c=>(c.dungeons||[]).forEach(d=>{ if(d.id===actEl.dataset.id) dg=d; }));
    if(!dg) return;
    const lv=actEl.dataset.lv||'';
    const cur=dgVal(sel,dg,lv);
    /* 每日/每周一次：本周期打过就不再重复添加（不给活跃、不给掉落） */
    if(dg.limit!=='any' && cur>0){
      toast(dg.limit==='weekly'?'本周已打过，不再给活跃和掉落':'今日已打过，不再给活跃和掉落'); return;
    }
    dgSet(sel,dg,lv,cur+1);
    if(dgBagGateOk(dg,lv)) dpSet(sel,dg,lv,dpVal(sel,dg,lv)+(+dg.dropPer||1));  /* 掉落随打本累加，天墟需达保底层数 */
    else toast('未达保底层数，本次不计'+(dungeonCfg().dropName||'袋子'));
    render(true);
    return;
  }
  if(act==='ov-view'){ overviewMode=actEl.dataset.v; render(); return; }
  if(act==='ov-sheet'){ ovSheet=actEl.dataset.v; ovColOrder=null; render(); return; }
  if(act==='task-group'){ taskGroup=actEl.dataset.v; openMcNode=null; render(); return; }
  if(act==='mc-badge'){
    if(e.target.closest('.r1')) return;   /* 编辑页折叠标题上的徽标不在此处理 */
    const id=actEl.dataset.node; openMcNode=(openMcNode===id?null:id); render(true); return;
  }
  if(act==='detail-by'){ detailBy=actEl.dataset.v; detailGroup=null;
    if(detailBy==='all' && overviewMode!=='detail') overviewMode='detail'; render(); return; }
  if(act==='detail-span'){ detailSpan=actEl.dataset.v; render(); return; }
  if(act==='ov-mode-type'){ mode=actEl.dataset.mode; viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); render(); return; }
  if(act==='toggle-acc'){
    if(e.target.closest('input,button')) return;   /* 点输入框/按钮不折叠 */
    const id=actEl.dataset.id; if(openAccs.has(id)) openAccs.delete(id); else openAccs.add(id); render(true); return;
  }
  if(act==='mc-set'){
    if(actEl.closest('.r1')) return;
    const f=findNode(actEl.dataset.node); if(!f) return;
    const inp=actEl.parentElement.querySelector('[data-edit="mc-days"]');
    const p=parseMcInput(inp?inp.value:'');
    if(!confirm('确认录入月卡：剩余 '+p.label+'？到期时刻从现在算起。')) return;
    mcSetRemain(f.node,p); save(); render(true); toast('月卡已录入，剩余 '+clockOf(mcOf(f.node).endAt)+'（'+p.label+'）'); return;
  }
  if(act==='mc-renew'){
    if(actEl.closest('.r1')) return;
    const f=findNode(actEl.dataset.node); if(!f) return;
    const i=mcInfo(f.node);
    if(!confirm('确认续费 +'+MC_RENEW_DAYS+' 天？'+(i.expired?'（已归零，从现在起算 30 天）':(i.endMs!==null?'（在当前到期日上叠加 30 天）':'')))) return;
    mcRenew(f.node); save(); render(true); toast('续费成功，剩余 '+clockOf(mcOf(f.node).endAt)); return;
  }
  if(act==='mc-cold'){
    if(actEl.closest('.r1')) return;
    const f=findNode(actEl.dataset.node); if(!f) return;
    const mc=mcOf(f.node), toCold=mc.state!=='cold';
    if(toCold&&!confirm('确认打入冷宫？该大区在统计和打卡页不再显示/计入，数据保留，随时可重拾。')) return;
    mc.state=toCold?'cold':''; save(); render(true); toast(toCold?'已打入冷宫':'已恢复，可重新打卡'); return;
  }
  if(act==='ov-col-up'||act==='ov-col-dn'){
    const id=actEl.dataset.id, cur=ovTasks().map(t=>t.id);
    const i=cur.indexOf(id), j=act==='ov-col-up'?i-1:i+1;
    if(i>=0&&j>=0&&j<cur.length){ [cur[i],cur[j]]=[cur[j],cur[i]]; ovColOrder=cur; render(); }
    return;
  }
  if(act==='ov-col-reset'){ ovColOrder=null; render(); return; }
  if(act==='mode'){ checkMode=false; mode=actEl.dataset.mode; taskId=''; viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); render(); return; }
  if(act==='check-mode'){ checkMode=!checkMode; render(); return; }
  if(act==='check-task'){ checkTaskKey=actEl.dataset.v; render(); return; }
  if(act==='check-filter'){ checkFilter=actEl.dataset.v; render(); return; }
  if(act==='prev'){ if(mode==='daily') viewDate=shiftDate(viewDate,-1); else viewWeek=shiftDate(viewWeek,-7); render(); return; }
  if(act==='next'){ if(mode==='daily') viewDate=shiftDate(viewDate,1); else viewWeek=shiftDate(viewWeek,7); render(); return; }
  if(act==='today'){ viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); render(); return; }
  if(act==='only-pending'){ onlyPending=!onlyPending; render(); return; }
  if(act==='only-incomplete'){ onlyIncomplete=!onlyIncomplete; render(); return; }
  if(act==='all-done'){ const k=curKey(); markAllDone(mode,k); toast('已把本周期全部标为完成'); render(); return; }
  if(act==='toggle-node'){
    const id=actEl.dataset.node;
    if(openNodes.has(id)) openNodes.delete(id); else openNodes.add(id);
    render(true); return;
  }

  /* 底部随动条：整组全勾/全叉 —— 对本组所有角色、当前任务一键设置 */
  if(act==='group-all'){
    const ids=(actEl.dataset.roles||'').split(',').filter(Boolean);
    const m=mode, tid=taskId, task=(data.tasks[m]||[]).find(x=>x.id===tid);
    if(!task) return;
    if(!ids.length){ toast('当前没有可操作的角色'); return; }
    const done=actEl.dataset.v==='done', k=m==='daily'?viewDate:viewWeek;
    ids.forEach(rid=>setVal(m,k,rid,tid,task.max,done?task.max:0));
    save(); render(true);
    toast('本组 '+ids.length+' 个角色已'+(done?'全部打勾 ✓':'全部打叉 ✗'));
    return;
  }

  if(act==='cell-step'){
    const rid=actEl.dataset.role, m=mode, tid=taskId;
    const task=(data.tasks[m]||[]).find(x=>x.id===tid);
    if(!task) return;
    const k=m==='daily'?viewDate:viewWeek, cur=getVal(m,k,rid,tid,task.max);
    setVal(m,k,rid,tid,task.max,Math.max(0,Math.min(task.max,cur+(+actEl.dataset.d||0))));
    render(true); return;
  }
  if(act==='cell'){
    const rid=actEl.dataset.role, m=actEl.dataset.mode||mode, tid=actEl.dataset.task||taskId;
    const task=(data.tasks[m]||[]).find(x=>x.id===tid);
    if(!task) return;
    const k=m==='daily'?viewDate:viewWeek, cur=getVal(m,k,rid,tid,task.max);
    /* v7：默认未完成，左键完成一步（单次 0↔1；次数类 0→1→…→max），右键撤销一步 */
    setVal(m,k,rid,tid,task.max,Math.min(task.max,cur+1));
    render(true); return;
  }

  /* 大区/小区递归排序面板 */
  /* 职业配置 */
  if(act==='job-pos'){ const j=jobsCfg()[+actEl.dataset.i], k=actEl.dataset.pos; if(j){ j[k]=!j[k]; save(); render(true); toast('「'+j.name+'」'+({C:'C',T:'T',milk:'奶'}[k])+'：'+(j[k]?'✓':'取消')); } return; }
  if(act==='job-add'){ jobsCfg().push({name:'新职业',C:true,T:false,milk:false}); save(); render(); toast('已添加职业，改名并勾选定位'); return; }
  if(act==='job-del'){ const i=+actEl.dataset.i; if(i>=0&&i<jobsCfg().length&&confirm('删除职业「'+jobsCfg()[i].name+'」？已有角色上的职业名不受影响。')){ jobsCfg().splice(i,1); save(); render(); toast('已删除职业'); } return; }

  if(act==='rs-toggle'){ const key=actEl.dataset.path; if(rsOpen.has(key)) rsOpen.delete(key); else rsOpen.add(key); render(); return; }
  if(act==='rs-mv-up'||act==='rs-mv-dn'){
    const parts=(actEl.dataset.path||'').split('|');
    const nm=parts.pop(), parent=parts;
    const order=kidsAtPath(parent).map(x=>x.name);
    const i=order.indexOf(nm), j=act==='rs-mv-up'?i-1:i+1;
    if(i>=0&&j>=0&&j<order.length){
      [order[i],order[j]]=[order[j],order[i]];
      setOrderAtPath(parent,order); render();
      toast((parent.length?parent[parent.length-1]:'大区')+' 顺序：'+order.join(' → '));
    }
    return;
  }

  if(act==='add-acc'){
    try{ openAccModal(); }
    catch(err){ console.error('openAccModal',err); addOneBlankAcc(); }
    return;
  }
  if(act==='batch-acc'){ addOneBlankAcc(); return; }
  if(act==='add-reg'){ data.accounts[ai].regions.push(buildRegion('新大区',nextOrd(data.accounts[ai].regions)-1)); save(); render(); toast('已加大区（带官方合服链）；如需空白大区可再编辑'); return; }

  /* 活跃度配置操作 */
  if(act==='act-d-add'){ actCfg().daily.push({id:uid('ad'),taskId:(data.tasks.daily[0]||{}).id||'',times:7,act:20}); save(); render(); return; }
  if(act==='act-d-del'){ actCfg().daily.splice(+actEl.dataset.i,1); save(); render(); return; }
  if(act==='act-d-up'||act==='act-d-dn'){ const arr=actCfg().daily,i=+actEl.dataset.i,j=act==='act-d-up'?i-1:i+1; if(j>=0&&j<arr.length){ [arr[i],arr[j]]=[arr[j],arr[i]]; save(); render(); } return; }
  if(act==='act-w-add'){ actCfg().weekly.push({id:uid('aw'),taskId:(data.tasks.weekly[0]||{}).id||'',steps:[20]}); save(); render(); return; }
  if(act==='act-w-del'){ actCfg().weekly.splice(+actEl.dataset.i,1); save(); render(); return; }
  if(act==='act-w-up'||act==='act-w-dn'){ const arr=actCfg().weekly,i=+actEl.dataset.i,j=act==='act-w-up'?i-1:i+1; if(j>=0&&j<arr.length){ [arr[i],arr[j]]=[arr[j],arr[i]]; save(); render(); } return; }
  if(act==='act-w-step-add'){ const r=actCfg().weekly[+actEl.dataset.i]; if(r){ (r.steps=r.steps||[]).push(r.steps.length?r.steps[r.steps.length-1]:20); save(); render(); } return; }
  if(act==='act-w-step-del'){ const r=actCfg().weekly[+actEl.dataset.i]; if(r&&r.steps.length>1){ r.steps.splice(+actEl.dataset.j,1); save(); render(); } return; }
  if(act==='act-tier-add'){ (actCfg().tiers=actCfg().tiers||[]).push({id:uid('t'),at:100,name:'新奖励',val:0}); save(); render(); return; }
  if(act==='act-tier-del'){ actCfg().tiers.splice(+actEl.dataset.i,1); save(); render(); return; }
  if(act==='add-child'){ const f=findNode(actEl.dataset.node); if(f){ f.node.children.push(mkNode('新合区',3,[],nextOrd(f.node.children))); save(); render(); toast('已增加下级合区'); } return; }
  if(act==='del-acc'){ if(confirm('删除这个账号及其全部数据？')){ data.accounts.splice(ai,1); save(); render(); } return; }

  if(act==='add-task'){ const m=actEl.dataset.m; data.tasks[m].push({id:uid(m==='daily'?'d':'w'),name:'新任务',max:1}); save(); render(); return; }
  if(act==='del-task'){ const m=actEl.dataset.m; data.tasks[m].splice(+actEl.dataset.i,1); save(); render(); return; }
  if(act==='mv-up'||act==='mv-dn'){ const m=actEl.dataset.m,i=+actEl.dataset.i,j=act==='mv-up'?i-1:i+1,arr=data.tasks[m]; if(j>=0&&j<arr.length){ [arr[i],arr[j]]=[arr[j],arr[i]]; save(); render(); } return; }

  if(act==='export-xlsx'){ doExportXlsx(); return; }
  if(act==='export'){ doExport(); return; }
  if(act==='direct-save'){
    if(STANDALONE){ toast('网页直开模式：改动已存在本浏览器，点「保存备份」可导出 JSON'); return; }
    const ok=flushSaveSync(); toast(ok?'已保存到 data.json':'保存失败：data.json 未更新'); return;
  }
  if(act==='quick-save'){ quickSave(); return; }
  if(act==='pick-folder'){ pickFolder(); return; }
  if(act==='import'){ document.getElementById('fileImport').click(); return; }
  if(act==='scr-scan'){ zxScanScreen(false); return; }
  if(act==='scr-scan-ocr'){ zxScanScreen(true); return; }
  /* 录入会话：开始（关联当前 UID，读取+录入）/ 暂停（暂停写入，继续读取）/ 清空（清内存当前值 + 解除 UID 关联） */
  if(act==='scr-start'){
    const uid = String((zxStatus && (zxStatus.boundUid || (zxStatus.session&&zxStatus.session.uid))) || '').trim();
    if(!uid){
      toast('无法开始：还没有 UID —— 先在游戏里复制角色 UID（可再复制文字昵称绑定），再点「开始」');
      return;
    }
    const hitRole = allRoles().find(x=>String(x.role.uid||'')===uid);
    if(!hitRole){
      toast('无法开始：UID 尾号 '+uid.slice(-4)+' 还没绑定角色 —— 复制该角色的文字昵称完成绑定（或先在编辑页填 UID），再点「开始」');
      return;
    }
    if(typeof zxNativeOp==='function' && window.__zxNative) zxNativeOp('startSession');
    toast('▶ 开始读取和录入：关联 UID 尾号 '+uid.slice(-4)+'（自动读屏 + 自动填入已开启）');
    return;
  }
  if(act==='scr-pause'){
    if(typeof zxNativeOp==='function' && window.__zxNative) zxNativeOp('pauseSession');
    toast('⏸ 已暂停录入：继续读取并暂存，不写入 data.json（点「开始」恢复写入）');
    return;
  }
  if(act==='scr-clear-val'){
    zxScanResult = null;
    zxAutoUid = '';
    zxRolePick = '';
    if(typeof zxNativeOp==='function' && window.__zxNative) zxNativeOp('clearSession');
    screenRefresh();
    toast('已清空当前值：暂存 / 识别结果 / UID 关联已清除，读取和录入已停止（data.json 未改动）→ 复制新 UID 后点「开始」进入新一轮');
    return;
  }
  if(act==='scr-apply'){
    /* 回填当前流程的暂存区（复制 UID → PrtSc / Alt+PrtSc 截图累积的结果）到下拉框所选角色。
       原生在时直接让后端走 _write_staged —— 和悬浮窗「填入」完全同一条写入路径
       （周常 + 日常风云箱子 + 包裹资源 + 物品提示框 + 撤销快照 + 时间戳），
       不再用前端旧逻辑只写 weekly（会漏日常/资源，也容易写过期的「识别当前画面」结果）。 */
    const sel=document.getElementById('scrRoleSel'), rid=sel&&sel.value;
    if(!rid) return toast('请先选择目标角色');
    const staged=(zxStatus&&zxStatus.staged)||[];
    const hasStaged=!!(zxStatus&&(zxStatus.hasStaged||staged.length));
    if(typeof zxNativeOp==='function' && window.__zxNative){
      if(hasStaged){ zxNativeOp('fillToRole', rid); return; }
      /* 暂存已被悬浮窗「填入」/ 自动填入清掉：别拿过期的「识别当前画面」结果去写，否则会写错任务 */
      if(!zxScanResult) return toast('暂存为空：先复制 UID，再按 PrtSc / Alt+PrtSc 截图识别');
    }
    let rows=[], src='暂存';
    if(staged.length){
      rows=staged.map(r=>({tid:r.taskId,val:r.val}));
    }else if(zxScanResult){
      const tr=zxScanResult.track;
      src=zxScanResult.category||'当前画面';
      rows=(zxScanResult.rows||[]).map(r=>({tid:r.taskId||('wk_'+tr+r.row),val:r.val}));
    }else{
      return toast('暂无暂存内容：先复制 UID，再按 PrtSc / Alt+PrtSc 截图');
    }
    let n=0;
    rows.forEach(r=>{
      if(r.val===null||r.val===undefined) return;
      const t=(data.tasks.weekly||[]).find(x=>x.id===r.tid);
      if(!t) return;
      setVal('weekly',viewWeek,rid,t.id,t.max,r.val); n++;
    });
    if(staged.length && typeof zxNativeOp==='function') zxNativeOp('clearStaged');   // 清掉后端暂存，免得托盘提交再写一次
    toast(n?('已回填 '+n+' 条（'+src+'）'):'没有可回填的行');
    render(); return;
  }
  if(act==='scr-realtime'){
    const on=!!actEl.checked;
    if(typeof zxNativeOp==='function') zxNativeOp('setRealtime', on);
    if(zxStatus){ zxStatus.auto = zxStatus.auto || {}; zxStatus.auto.scan = on; zxStatus.auto.fill = on; }
    screenRefresh();
    toast(on?'已开启实时自动填入：自动读屏 + 识别通过后直接写入，读屏页与悬浮窗实时同步；手动「填入」按钮保留作兜底':'已切换为手动模式：自动读屏与自动填入已关闭，识别结果暂存后需手动点「填入 / 回填」');
    return;
  }
  if(act==='scr-autofill'){
    const on=!!actEl.checked;
    if(typeof zxNativeOp==='function') zxNativeOp('setAutoFill', on);
    if(zxStatus){ zxStatus.auto = zxStatus.auto || {}; zxStatus.auto.fill = on; }
    screenRefresh();
    toast(on?'已开启自动填入：截图识别（双验 + 指纹 + 置信度≥0.75）以及「识别当前画面 / 识别资源 / 自动读屏」识别完成（指纹 + 置信度≥0.75）都会直接写入 data.json；不通过仍只暂存':'已关闭自动填入：识别结果只暂存，需手动填入');
    return;
  }
  if(act==='scr-fold-result'){
    if(typeof zxResultFold!=='undefined'){
      zxResultFold = !zxResultFold;
      try{ localStorage.setItem('zxResultFold', zxResultFold?'1':'0'); }catch(e){}
      screenRefresh();
      toast(zxResultFold?'识别明细已折叠（只显示摘要）':'识别明细已展开');
    }
    return;
  }
  if(act==='scr-dock-side'){
    if(zxSetDockSide(actEl.dataset.v||'right')){
      render(true);
      toast('当前角色卡已贴在'+(zxDockSide==='left'?'左边':'右边'));
    }
    return;
  }
  if(act==='scr-undo'){ zxUndoLastApply(); return; }
  if(act==='scr-rec'){ zxMacro('record'); return; }
  if(act==='scr-stop'){ zxMacro('stop'); return; }
  if(act==='scr-play'){ zxMacro('play',actEl.dataset.n); return; }
  if(act==='scr-abort'){ zxMacro('abort'); return; }
  if(act==='scr-clear'){ zxMacro('clear'); return; }
  if(act==='scr-overlay-en'||act==='scr-overlay-top'){
    const en = act==='scr-overlay-en' ? !!actEl.checked : !!(zxOverlayCfg&&zxOverlayCfg.enabled);
    const tp = act==='scr-overlay-top' ? !!actEl.checked : !!(zxOverlayCfg&&zxOverlayCfg.top);
    if(typeof zxNativeOp==='function') zxNativeOp('setOverlay', JSON.stringify({enabled:en,top:tp}));
    return;
  }
  if(act==='scr-key-rec'){
    if(typeof zxNativeOp==='function') zxNativeOp('recordKey', actEl.dataset.k);
    return;
  }
  if(act==='scr-key-del'){
    if(!zxKeys) return;
    const k=actEl.dataset.k, c=actEl.dataset.c;
    const next={};
    Object.keys(zxKeys.keys||{}).forEach(function(a){
      next[a]=(zxKeys.keys[a]||[]).filter(function(x){ return !(a===k&&x===c); });
      if(!next[a].length) next[a]=[((zxKeys.actions||[]).find(x=>x.id===a)||{}).default||a.toUpperCase()];
    });
    if(typeof zxNativeOp==='function') zxNativeOp('setKeys', JSON.stringify(next));
    return;
  }
  if(act==='scr-key-default'){
    if(typeof zxNativeOp==='function') zxNativeOp('setKeys', JSON.stringify({capture:['F8'],reset:['F9'],bind:['F10'],match:['F11']}));
    return;
  }
  if(act==='scr-backup-open'){
    const m=document.getElementById('backupModal'); if(m) m.classList.add('show');
    if(typeof zxNativeOp==='function') zxNativeOp('listBackups');
    return;
  }
  if(act==='scr-backup-restore'){
    const file=actEl.dataset.file||'', withData=actEl.dataset.data==='1';
    if(!confirm((withData?'回滚任务匹配基底，并恢复该旧档当时的整个存档？':'只回滚任务匹配基底（不改动角色/任务存档）？')+'\n\n'+file)){ return; }
    if(typeof zxNativeOp==='function') zxNativeOp('restoreBackup', JSON.stringify({file:file, restoreData:withData}));
    toast('已提交旧档回滚，请查看读屏状态流水');
    return;
  }
  if(act==='scr-match-mode'){
    if(zxStatus && zxStatus.matchMode){
      zxMatch=null;
      if(typeof zxNativeOp==='function') zxNativeOp('cancelMatch');
      toast('已退出任务匹配模式');
    }else{
      zxMatch=null;
      if(typeof zxNativeOp==='function') zxNativeOp('startMatch');
      toast('任务匹配已开启：其它识别暂停、剪贴板已清空，请切到游戏目标分类页按 Alt+PrtSc 截图');
    }
    screenRefresh();
    return;
  }
  if(act==='scr-match-save'){ zxSaveMatchFromPage(); return; }
  if(act==='scr-match-cancel'){
    zxMatch=null;
    if(typeof zxNativeOp==='function') zxNativeOp('cancelMatch');
    screenRefresh();
    toast('已取消本次任务匹配');
    return;
  }
  if(act==='scr-match-export'){
    if(!zxMatch){ toast('请先按 Alt+PrtSc 截图加载特征'); return; }
    const out = {
      track:zxMatch.track, category:zxMatch.category,
      rows:(zxMatch.rows||[]).map(function(r){ return {row:r.row, fpHex:r.fpHex, sim:r.sim, changed:r.changed, val:r.val, status:r.status, taskId:r.taskId, name:r.name, max:r.max}; }),
      weeklyTasks:(data.tasks.weekly||[]).map(function(t){ return {id:t.id, name:t.name, alias:t.alias, max:t.max, track:t.track}; }),
    };
    const blob = new Blob([JSON.stringify(out,null,2)], {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'match_features_'+String(zxMatch.track||'zx')+'.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
    toast('已导出逐行特征与设置任务池');
    return;
  }
  if(act==='scr-match-import'){
    const inp = document.getElementById('zxMatchFile');
    if(inp) inp.click();
    return;
  }
  if(act==='clear-ex'){ if(confirm('清空所有打卡记录？账号和任务保留，全部角色会恢复为未完成。')){ data.exceptions={daily:{},weekly:{}}; save(); toast('已清空打卡记录，全部恢复未完成'); render(); } return; }
  if(act==='reset-all'){ if(confirm('恢复初始示例？当前所有数据会被覆盖，建议先导出备份。')){ data=sampleData(); viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); taskId='d1'; openNodes.clear(); save(); render(); } return; }
});

document.addEventListener('contextmenu',function(e){
  /* 多开工作台：任务名右键 = 全组 −1（每个角色各自 −1，0 则不变） */
  const mrow=e.target.closest('[data-act="multi-row"]');
  if(mrow){
    e.preventDefault();
    const mm=multiCfg();
    const mode2=(mm.subtab==='weekly'?'weekly':'daily');
    const k2=(mode2==='daily'?viewDate:viewWeek);
    const tid=mrow.dataset.tid||'', max=Math.max(1,+mrow.dataset.max||1);
    const ids=multiSquadIds(); if(ids.length) multiRowStep(mode2, k2, ids, tid, max, -1);
    render(true);
    return;
  }
  /* 多开工作台：矩阵格子右键 −1（与左键 +1 对称） */
  const mcell=e.target.closest('[data-act="multi-cell"]');
  if(mcell){
    e.preventDefault();
    const mm=multiCfg();
    const mode2=(mm.subtab==='weekly'?'weekly':'daily');
    const k2=(mode2==='daily'?viewDate:viewWeek);
    const rid=mcell.dataset.rid||'', tid=mcell.dataset.tid||'', max=Math.max(1,+mcell.dataset.max||1);
    multiCellStep(mode2, k2, rid, tid, max, -1);
    render(true);
    return;
  }
  const dh=e.target.closest('[data-act="dg-hit"]');
  if(dh){
    e.preventDefault();
    const cfg=dungeonCfg(), sel=cfg.selRole;
    if(!sel){ toast('先在上面选中当前要打的号'); return; }
    let dg=null; (cfg.cats||[]).forEach(c=>(c.dungeons||[]).forEach(d=>{ if(d.id===dh.dataset.id) dg=d; }));
    if(!dg) return;
    const lv=dh.dataset.lv||'';
    dgSet(sel,dg,lv,Math.max(0,dgVal(sel,dg,lv)-1));
    if(dgBagGateOk(dg,lv)) dpSet(sel,dg,lv,Math.max(0,dpVal(sel,dg,lv)-(+dg.dropPer||1)));  /* 右键撤销同步减掉落 */
    render(true);
    return;
  }
  const cell=e.target.closest('[data-act="cell"]');
  if(!cell) return;
  e.preventDefault();
  const rid=cell.dataset.role, m=cell.dataset.mode||mode, tid=cell.dataset.task||taskId;
  const task=(data.tasks[m]||[]).find(x=>x.id===tid);
  if(!task) return;
  const k=m==='daily'?viewDate:viewWeek, cur=getVal(m,k,rid,tid,task.max);
  setVal(m,k,rid,tid,task.max,Math.max(0,cur-1));
  render(true);
});

document.addEventListener('change',function(e){
  const el=e.target;
  if(el.dataset&&el.dataset.silverRegion!==undefined){
    const name=el.dataset.silverRegion, v=parseFloat(el.value);
    if(el.value===''||!(v>0)) delete manualSilver[name]; else manualSilver[name]=v;
    saveManualSilver(); toast('银价已更新：'+name+(v>0?' '+v+' 元/万银':'（恢复自动）')); render(true); return;
  }
  if(el.id==='taskSelCheck'){ checkTaskKey=el.value; render(); return; }
  if(el.id==='taskSel'||el.id==='taskSelSide'){ taskId=el.value; render(); return; }
  if(el.id==='detailSel'){ detailGroup=el.value; render(); return; }
  if(el.id==='scrRoleSel'){ zxRolePick=el.value; if(typeof zxRefreshDock==='function') zxRefreshDock(true); if(typeof zxPushOverlayRole==='function') zxPushOverlayRole(); return; }   /* 手动改回填目标角色；下次 UID 命中会再自动切回 */
  if(el.dataset && el.dataset.planQing!==undefined){
    /* 我的计划 · 挖宝项：手填清辉寻珍玉数量（与读屏读取 / 资源视图同一处） */
    const pq=String(el.value==null?'':el.value).trim();
    if(planSetQing(el.dataset.planQing, pq)) toast(pq!==''?('已填入清辉寻珍玉：'+pq+' 个'):'已清空清辉寻珍玉数量');
    render(true); return;
  }
  const a=el.dataset.edit;
  if(!a) return;
  const v=el.value, ai=+el.dataset.ai;
  const isAct=/^act-/.test(a);   /* 活跃配置改动需要重绘（刷新满活跃/提示），其余字段保持输入流畅 */
  if(a==='acc-name'){ data.accounts[ai].name=v; }
  else if(a==='mc-days'){ const f=findNode(el.dataset.node); if(f) mcOf(f.node).days=Math.max(1,parseMcInput(v).days||30); }
  else if(a==='node-name'){ const f=findNode(el.dataset.node); if(f) f.node.name=v; }
  else if(a==='node-ord'){ const f=findNode(el.dataset.node); if(f){ let n=parseInt(v,10); if(!(n>=1)) n=0; f.node.ord=n; save(); render(true); } }
  else if(a==='role-name'){ const f=findNode(el.dataset.node); if(f) f.node.roles[+el.dataset.ci].name=v; }
  else if(a==='role-uid'){ const f=findNode(el.dataset.node); if(f) f.node.roles[+el.dataset.ci].uid=v; }
  else if(a==='role-job'){ const f=findNode(el.dataset.node); if(f) f.node.roles[+el.dataset.ci].job=v; }
  else if(a==='job-name'){ const j=jobsCfg()[+el.dataset.i]; if(j) j.name=String(v||'').trim()||'新职业'; }
  else if(a==='dg-cat-name'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c) c.name=v; }
  else if(a==='dg-dropname'){ dungeonCfg().dropName=String(v||'').trim()||'特殊掉落'; }
  else if(a==='dg-dropmaxtotal'){ dungeonCfg().dropMaxTotal=Math.max(0,parseInt(v,10)||0); }
  else if(a==='dg-name'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].name=v; }
  else if(a==='dg-limit'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].limit=v; }
  else if(a==='dg-act'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].act=Math.max(0,parseInt(v,10)||0); }
  else if(a==='dg-dropper'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].dropPer=Math.max(0,parseInt(v,10)||0); }
    else if(a==='dg-floormin'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].floorMin=String(v).trim()?(Math.max(0,parseInt(v,10)||0)):0; }
    else if(a==='dg-actgate'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].actGate=(v==='floor'?'floor':'any'); }
    else if(a==='dg-levels'){ const c=dungeonCfg().cats[+el.dataset.ci]; if(c&&c.dungeons[+el.dataset.di]) c.dungeons[+el.dataset.di].levels=String(v||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean); }
  else if(a==='task-name'){ const nv=String(v||'').trim(); if(nv) data.tasks[el.dataset.m][+el.dataset.i].name=nv; else el.value=data.tasks[el.dataset.m][+el.dataset.i].name; }
  else if(a==='task-max'){ let n=parseInt(v,10); if(!(n>=1)) n=1; data.tasks[el.dataset.m][+el.dataset.i].max=n; }
  else if(a==='act-target'){ let n=parseInt(v,10); if(!(n>=1)) n=2000; actCfg().target=n; }
  else if(a==='act-priority'){
    const cfg=actCfg(), pri=cfg.priority||(cfg.priority=[]), id=el.dataset.id;
    if(el.checked){ if(pri.indexOf(id)<0) pri.push(id); } else { const i=pri.indexOf(id); if(i>=0) pri.splice(i,1); }
    save(); render(); return;
  }
  else if(a==='act-remind-task'){
    const cfg=actCfg(), rt=cfg.remindTasks||(cfg.remindTasks=[]), id=el.dataset.id;
    if(el.checked){ if(rt.indexOf(id)<0) rt.push(id); } else { const i=rt.indexOf(id); if(i>=0) rt.splice(i,1); }
    save(); render(); return;
  }
  else if(a==='act-remind-gap'){ let n=parseInt(v,10); if(!(n>=0)) n=0; actCfg().remindGap=n; }
  else if(a==='act-d-task'){ actCfg().daily[+el.dataset.i].taskId=v; }
  else if(a==='act-d-times'){ let n=parseInt(v,10); if(!(n>=1)) n=1; actCfg().daily[+el.dataset.i].times=n; }
  else if(a==='act-d-act'){ let n=parseInt(v,10); if(!(n>=0)) n=0; actCfg().daily[+el.dataset.i].act=n; }
  else if(a==='act-w-task'){ actCfg().weekly[+el.dataset.i].taskId=v; }
  else if(a==='act-w-step'){ let n=parseInt(v,10); if(!(n>=0)) n=0; const r=actCfg().weekly[+el.dataset.i]; if(r&&r.steps) r.steps[+el.dataset.j]=n; }
  else if(a==='act-tier-at'){ let n=parseInt(v,10); if(!(n>=1)) n=1; const t=(actCfg().tiers||[])[+el.dataset.i]; if(t) t.at=n; }
  else if(a==='act-tier-name'){ const t=(actCfg().tiers||[])[+el.dataset.i]; if(t) t.name=v; }
  else if(a==='act-tier-val'){ const t=(actCfg().tiers||[])[+el.dataset.i]; if(t) t.val=Math.max(0,parseInt(v,10)||0); }
  else if(a==='dg-bagval'){ dungeonCfg().bagVal=Math.max(0,parseInt(v,10)||0); }
  else if(a==='res-cap'){
    /* 角色总览 → 资源：资源获取上限 已获取/上限（存 role.bag.cap[品名]={got,max}） */
    const f=findRole(el.dataset.rid); if(!f) return;
    const bag=f.role.bag||(f.role.bag={}), cp=bag.cap||(bag.cap={});
    const nm=el.dataset.nm, o=cp[nm]||(cp[nm]={}), k=el.dataset.k;
    if(v==='') delete o[k]; else o[k]=String(Math.max(0,parseInt(v,10)||0));
    if(o.got==null&&o.max==null) delete cp[nm];
  }
  else if(a==='res-money'){
    /* 角色总览 → 资源：银两（包裹最下角货币栏） */
    const f=findRole(el.dataset.rid); if(!f) return;
    const bag=f.role.bag||(f.role.bag={}), mn=bag.money||(bag.money={});
    const nm=el.dataset.nm, s=String(v||'').trim();
    if(s) mn[nm]=s; else delete mn[nm];
  }
  else if(a==='res-item'){
    /* 角色总览 → 资源：背包物品堆叠数（包裹/仓库，存 role.bag.item[品名]={bag,store}） */
    const f=findRole(el.dataset.rid); if(!f) return;
    const bag=f.role.bag||(f.role.bag={}), it=bag.item||(bag.item={});
    const nm=el.dataset.nm, o=it[nm]||(it[nm]={}), k=el.dataset.k;
    if(v==='') delete o[k]; else o[k]=Math.max(0,parseInt(v,10)||0);
    if(o.bag==null&&o.store==null) delete it[nm];
  }
  else if(a==='res-coin'){
    /* 角色总览 → 资源：代币数量（数字或「18.89万」，原样存字符串） */
    const f=findRole(el.dataset.rid); if(!f) return;
    const bag=f.role.bag||(f.role.bag={}), cn=bag.coin||(bag.coin={});
    const nm=el.dataset.nm, s=String(v||'').trim();
    if(s) cn[nm]=s; else delete cn[nm];
  }
  else if(a==='auc-price'){ aucCfg().price=Math.max(0,+v||0); }
  else if(a==='auc-people'){ aucCfg().people=Math.max(2,Math.min(25,parseInt(v,10)||10)); }
  else if(a==='auc-bid'){ aucCfg().bid=Math.max(0,+v||0); }
  else if(a==='auc-fee'){ aucCfg().fee=Math.max(0,Math.min(0.5,(+v||0)/100)); }
  else if(a==='auc-other'){ aucCfg().otherBid=Math.max(0,+v||0); }
  else if(a==='auc-mininc'){ aucCfg().minInc=Math.max(0,+v||0); }
  save(); if(isAct||tab==='auction') render();
});

/* 外观滑杆 / 取色器：实时生效，不整页重绘，避免拖到一半失焦 */
document.addEventListener('input',function(e){
  const k=e.target.dataset&&e.target.dataset.theme;
  if(!k) return;
  const t=themeCfg(), v=e.target.value;
  if(k==='bg-dim') t.bgDim=(+v)/100;
  else if(k==='panel-alpha') t.panelAlpha=(+v)/100;
  else if(k==='panel-color') t.panelColor=v;
  else if(k==='accent') t.accent=v;
  const val=e.target.parentNode.querySelector('.val');
  if(val&&(k==='bg-dim'||k==='panel-alpha')) val.textContent=Math.round(+v)+'%';
  applyTheme(); save();
});

/* 右侧随动查找：输入即过滤，防抖 + 恢复焦点与光标，中文输入法不打断 */
let _roleSearchTimer=null;
function applyRoleSearch(pos){
  clearTimeout(_roleSearchTimer);
  render(true);
  const el=document.getElementById('roleSearchIn');
  if(el){ el.focus(); try{ el.setSelectionRange(pos,pos); }catch(err){} }
}
document.addEventListener('input',function(e){
  if(e.target.id!=='roleSearchIn'||e.isComposing) return;
  roleQuery=e.target.value;
  const pos=e.target.selectionStart;
  clearTimeout(_roleSearchTimer);
  _roleSearchTimer=setTimeout(()=>applyRoleSearch(pos),90);
});
document.addEventListener('compositionend',function(e){
  if(e.target.id!=='roleSearchIn') return;
  roleQuery=e.target.value;
  applyRoleSearch(e.target.selectionStart);
});

/* 角色总览「快速查找」：输入即筛，防抖 + 恢复焦点与光标，中文输入法不打断 */
let _ovSearchTimer=null;
function applyOvSearch(pos){
  clearTimeout(_ovSearchTimer);
  render(true);
  const el=document.getElementById('ovSearchIn');
  if(el){ el.focus(); try{ el.setSelectionRange(pos,pos); }catch(err){} }
}
document.addEventListener('input',function(e){
  if(e.target.id!=='ovSearchIn'||e.isComposing) return;
  ovQuery=e.target.value;
  const pos=e.target.selectionStart;
  clearTimeout(_ovSearchTimer);
  _ovSearchTimer=setTimeout(()=>applyOvSearch(pos),90);
});
document.addEventListener('compositionend',function(e){
  if(e.target.id!=='ovSearchIn') return;
  ovQuery=e.target.value;
  applyOvSearch(e.target.selectionStart);
});

document.getElementById('fileImport').addEventListener('change',function(e){
  const f=e.target.files && e.target.files[0];
  if(!f) return;
  const rd=new FileReader();
  rd.onload=function(){
    try{
      const d=migrate(JSON.parse(rd.result));
      if(!d) throw new Error('格式不对');
      data=d; viewDate=todayStr(0); viewWeek=weekKeyOf(viewDate); taskId=''; openNodes.clear();
      save(); toast('导入成功'); render();
    }catch(err){ toast('导入失败：'+err.message); }
    e.target.value='';
  };
  rd.readAsText(f,'utf-8');
});

const backupCloseBtn=document.getElementById('backupClose');
if(backupCloseBtn) backupCloseBtn.addEventListener('click',function(){
  const m=document.getElementById('backupModal'); if(m) m.classList.remove('show');
});

/* 任务匹配：导入 AI / 本地算出的对应关系（只回填表格，必须人工点「确定保存更改」才写入） */
document.addEventListener('change',function(e){
  if(!e.target || e.target.id!=='zxMatchFile') return;
  const f=e.target.files && e.target.files[0];
  if(!f) return;
  const rd=new FileReader();
  rd.onload=function(){
    try{
      if(!zxMatch) throw new Error('请先截图加载特征');
      const obj=JSON.parse(rd.result);
      const byRow={};
      (obj.rows||[]).forEach(function(r){ if(r && r.row!=null) byRow[+r.row]=r; });
      let n=0;
      (zxMatch.rows||[]).forEach(function(r,i){
        const u=byRow[+r.row];
        if(!u) return;
        if(u.taskId) r.taskId=String(u.taskId);
        if(u.name){ r.name=String(u.name); r.importedName=String(u.name); }
        if(u.max!=null){ r.max=+u.max; r.importedMax=+u.max; }
        if(u.fpHex||u.fp) r.fpHex=u.fpHex||u.fp;
        n++;
      });
      if(!n) throw new Error('没有可用的行对应关系');
      if(typeof screenRefresh==='function') screenRefresh();
      toast('已回填 '+n+' 行匹配建议，请人工核对后点「确定保存更改」');
    }catch(err){ toast('导入匹配失败：'+err.message); }
    e.target.value='';
  };
  rd.readAsText(f,'utf-8');
});
