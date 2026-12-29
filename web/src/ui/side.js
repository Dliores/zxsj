/* ui/side.js —— 左右侧边面板与操作台 */
'use strict';

/* 右侧随动查找框：打卡页 / 打本页共用，按角色昵称或 UID 过滤 */
function roleSearchBoxHTML(wide){
  return '<div class="role-search'+(wide?' wide':'')+'">'+
    '<input id="roleSearchIn" type="search" autocomplete="off" placeholder="查找角色 / UID" value="'+esc(roleQuery)+'">'+
    (roleQuery?('<button type="button" data-act="role-search-clear" title="清除查找">×</button>'):'')+
    '</div>';
}
/* 角色总览「快速查找」框：固定放在右侧面板，滚动时始终能输入 */
function ovSearchBoxHTML(){
  return '<div class="role-search wide ov-search-in">'+
    '<input id="ovSearchIn" type="search" autocomplete="off" placeholder="ID / UID / 昵称" value="'+esc(ovQuery)+'">'+
    (ovQuery?('<button type="button" data-act="ov-search-clear" title="清除查找">×</button>'):'')+
    '</div>';
}
/* 侧边操作台：上方控件保留，侧边再放一份随动副本（点这里和点上方一样） */
function sideControlsHTML(){
  if(checkMode&&(tab==='task'||tab==='role')){
    const opts=[];
    ['daily','weekly'].forEach(function(m){
      (data.tasks[m]||[]).forEach(function(t){
        opts.push('<option value="'+m+'|'+esc(t.id)+'" '+(m+'|'+t.id===checkTaskKey?'selected':'')+'>'+
          (m==='daily'?'日常 · ':'周常 · ')+esc(t.name)+'（'+esc(t.max)+'）</option>');
      });
    });
    return '<h4>未完成检查 <span style="font-weight:400;color:var(--muted)">· 选择任务</span></h4>'+
      '<select class="sp-ctrl-sel" id="taskSelCheck" title="选择日常或周常任务">'+opts.join('')+'</select>'+
      '<div class="sp-ctrl-date"><button data-act="prev" title="上一周期">‹</button><span>'+
        (checkMode&&checkTaskKey&&checkTaskKey.indexOf('weekly|')===0?viewWeek:viewDate)+'</span>'+
        '<button data-act="next" title="下一周期">›</button><button data-act="today" title="回到今天">今</button></div>'+
      '<div class="sp-ctrl-line">'+
        [['all','全部'],['undone','只看未完成'],['blank','只看 0-0']].map(function(o){
          return '<button class="'+(checkFilter===o[0]?'on':'')+'" data-act="check-filter" data-v="'+o[0]+'">'+o[1]+'</button>';
        }).join('')+'</div>';
  }
  if(tab==='task'){
    const ts=tasksCur();
    let h='<h4>查找角色 <span style="font-weight:400;color:var(--muted)">· 昵称 / UID</span></h4>'+roleSearchBoxHTML()+
      '<div class="sp-ctrl-line">'+
      '<button class="'+(mode==='daily'?'on':'')+'" data-act="mode" data-mode="daily">日常</button>'+
      '<button class="'+(mode==='weekly'?'on':'')+'" data-act="mode" data-mode="weekly">周常</button></div>';
    h+='<div class="sp-ctrl-line">'+
      '<button class="'+(taskGroup==='phone'?'on':'')+'" data-act="task-group" data-v="phone">按手机号</button>'+
      '<button class="'+(taskGroup==='region'?'on':'')+'" data-act="task-group" data-v="region">按大区</button></div>';
    h+='<select class="sp-ctrl-sel" id="taskSelSide" title="切换任务（与上方任务框同步）">'+
      ts.map(t=>'<option value="'+t.id+'" '+(t.id===taskId?'selected':'')+'>'+esc(t.name)+'（'+t.max+'）</option>').join('')+'</select>';
    h+='<div class="sp-ctrl-date"><button data-act="prev" title="上一周期">‹</button><span>'+
      esc(mode==='daily'?viewDate:viewWeek)+'</span><button data-act="next" title="下一周期">›</button>'+
      '<button data-act="today" title="回到今天">今</button></div>';
    h+='<div class="sp-ctrl-line"><button class="'+(onlyPending?'on':'')+'" data-act="only-pending">只看待补</button>'+
      '<button class="'+(onlyIncomplete?'on':'')+'" data-act="only-incomplete">只看未完成</button>'+
      '<button data-act="all-done">全标完成</button></div>';
    return h;
  }
  if(tab==='role'&&overviewMode==='detail'){
    let h='<div class="sp-ctrl-line">'+
      '<button class="'+(detailBy==='group'?'on':'')+'" data-act="detail-by" data-v="group">在线组</button>'+
      '<button class="'+(detailBy==='region'?'on':'')+'" data-act="detail-by" data-v="region">按大区</button>'+
      '<button class="'+(detailBy==='phone'?'on':'')+'" data-act="detail-by" data-v="phone">按手机号</button>'+
      '<button class="'+(detailBy==='all'?'on':'')+'" data-act="detail-by" data-v="all">多个大区</button></div>';
    h+='<div class="sp-ctrl-line">'+
      '<button class="'+(detailSpan==='all'?'on':'')+'" data-act="detail-span" data-v="all">全部</button>'+
      '<button class="'+(detailSpan==='daily'?'on':'')+'" data-act="detail-span" data-v="daily">日常</button>'+
      '<button class="'+(detailSpan==='weekly'?'on':'')+'" data-act="detail-span" data-v="weekly">周常</button>'+
      '<button class="'+(detailSpan==='res'?'on':'')+'" data-act="detail-span" data-v="res">资源</button></div>';
    h+='<div class="sp-ctrl-line">'+
      '<button class="'+(mode==='daily'?'on':'')+'" data-act="mode" data-mode="daily">日常页</button>'+
      '<button class="'+(mode==='weekly'?'on':'')+'" data-act="mode" data-mode="weekly">周常页</button></div>';
    return h;
  }
  if(tab==='role'&&overviewMode==='excel'){
    return '<div class="sp-ctrl-line">'+
      '<button class="'+(ovSheet==='all'?'on':'')+'" data-act="ov-sheet" data-v="all">总表</button>'+
      '<button class="'+(ovSheet==='daily'?'on':'')+'" data-act="ov-sheet" data-v="daily">日常表</button>'+
      '<button class="'+(ovSheet==='weekly'?'on':'')+'" data-act="ov-sheet" data-v="weekly">周常表</button></div>';
  }
  return '';
}
/* 左右侧边面板：左侧月卡提醒 + 我的计划，右侧随动看板 + 操作台 + 优先建议 */
function sidePanelsHTML(){
  if(tab==='edit'||tab==='screen'||tab==='multi') return '';
  const roles=allRoles();
  const mc=mcReminderHTML(true);
  const ctrls=sideControlsHTML();
  let leftInner='<h4>月卡提醒 · 随动</h4>'+
    (mc||'<div class="sp-row sp-hint">暂无到期 / 即将到期月卡。点大区段头的月卡徽标可录入。</div>');
  /* 特殊掉落提醒：活跃达标但某副本掉落没满的角色（只列有上限配置的副本） */
  if(tab==='dungeon'){
    const mx=+dungeonCfg().dropMaxTotal||0;
    leftInner+='<h4 style="margin-top:12px">'+(dungeonCfg().dropName||'特殊掉落')+'提醒 · 活跃达标后</h4>';
    if(!mx) leftInner+='<div class="sp-row sp-hint">还没设总上限，到「编辑 → 副本配置」填「总上限」后才会提醒。</div>';
    else{
      const gaps=roles.map(x=>({x:x,rd:dropRemindOf(x.role.id)})).filter(o=>o.rd.length)
        .sort((a,b)=>a.rd[0].gap-b.rd[0].gap).slice(0,8);
      if(!gaps.length) leftInner+='<div class="sp-row sp-hint">活跃达标的号，'+esc(dungeonCfg().dropName||'特殊掉落')+'都已攒满 ✓</div>';
      else gaps.forEach(o=>{
        leftInner+='<div class="sp-row"><b>'+esc(o.x.role.name)+'</b>（'+esc(o.x.acc.name.replace(/^手机号\s*/,''))+'）<br>'+
          esc(dungeonCfg().dropName||'特殊掉落')+' '+o.rd[0].got+'/'+o.rd[0].max+'（差'+o.rd[0].gap+'）</div>';
      });
    }
  }
  /* 左：我的计划 · 提醒（任务前 □ 勾选出来的；做完后在这里或任务前取消勾选） */
  let planScope=null, planNoRole=false;
  if(tab==='role'&&overviewMode==='detail'&&detailBy==='group'){
    planScope=multiSquad().map(x=>x.role.id);
  }else if(tab==='weekly'){
    const sel=dungeonCfg().selRole||'';
    if(sel) planScope=[sel]; else planNoRole=true;
  }
  leftInner+='<h4 style="margin-top:12px">我的计划 · 提醒 <span class="sp-plan-period">'+esc(viewDate)+' / '+esc(viewWeek)+'</span></h4>';
  if(planNoRole){
    leftInner+='<div class="sp-row sp-hint">先在本周要务上方选中一个角色，这里会列出它的计划提醒。</div>';
  }else{
    const pitems=planSortItems(planItems(planScope));
    if(!pitems.length){
      leftInner+='<div class="sp-row sp-hint">还没有计划项。在任务前点 <b>□</b> 勾上「计划要做」，这里会提醒；做完后取消勾选即可（不影响打卡结果）。</div>';
    }else{
      const shown=pitems.slice(0,12);
      shown.forEach(it=>{
        let body;
        if(it.dig){
          /* 挖宝类任务（浮生闲趣（四）挖宝 等）：显示背包里的清辉寻珍玉数量（读屏读取）；
             没读到数量就让自己填，留空则只当提醒 */
          const hasBag=it.qingBag!=='', hasStore=it.qingStore!=='';
          if(hasBag||hasStore){
            body='<div class="sp-plan-q">清辉寻珍玉 '+(hasBag?('<b>'+esc(it.qingBag)+'</b> 个'):'')+
              (hasBag&&hasStore?' · ':'')+(hasStore?('仓库 <b>'+esc(it.qingStore)+'</b>'):'')+
              ' <small>读屏读取</small>'+(it.done?' <em class="ok">已完成 ✓</em>':'')+'</div>';
          }else{
            body='<div class="sp-plan-q">清辉寻珍玉 <input type="number" min="0" inputmode="numeric" class="sp-plan-in" data-plan-qing="'+esc(it.roleId)+'" placeholder="未读取，可自填"> <small>没数量就当提醒</small></div>';
          }
        }else{
          body='<em class="'+(it.done?'ok':'miss')+'">'+(it.done?'已完成 ✓':('还差 '+it.remain+' 次'))+'</em>';
        }
        leftInner+='<div class="sp-row sp-plan'+(it.done?' done':'')+'">'+
          '<button type="button" class="plan-cb on" data-act="plan-toggle" data-mode="'+it.mode+'" data-role="'+esc(it.roleId)+'" data-task="'+esc(it.taskId)+'" title="点击取消计划（不会取消打卡结果）">✓</button>'+
          '<div class="sp-plan-main"><div class="sp-plan-hd"><b>'+esc(it.roleName)+'</b><small>'+esc(it.accName)+(it.mode==='daily'?' · 日常':' · 周常')+'</small></div>'+
          '<div class="sp-plan-tt">'+esc(it.taskName)+(it.dig?'':(' '+body))+'</div>'+
          (it.dig?body:'')+'</div></div>';
      });
      if(pitems.length>shown.length) leftInner+='<div class="sp-row sp-hint">还有 '+(pitems.length-shown.length)+' 项计划，到对应页面查看</div>';
    }
  }
  /* 打本页右侧只放筛选（固定面板，滚动时始终可见），不放随动看板的名字/说明 */
  let rightInner=tab==='dungeon'
    ? '<h4>打本筛选 <span style="font-weight:400;color:var(--muted)">· 随页面滚动保持可见</span></h4>'+dgFilterBarHTML()
    : '<div class="follow-box" id="followBox"></div>'+
      (ctrls?('<h4>随动操作 · 与上方同步</h4>'+ctrls):'');
  if(tab==='role'&&overviewMode==='detail'){
    /* 角色总览：快速查找固定在右侧面板最上方，滚动时始终可见，不用滑回顶部 */
    rightInner='<h4>快速查找 <span style="font-weight:400;color:var(--muted)">· 角色 ID / UID / 昵称</span></h4>'+
      ovSearchBoxHTML()+
      '<div class="sp-hint sp-ov-tip">空格分隔多词同时匹配，如「世外桃源 0001」；点 × 清除</div>'+
      rightInner;
    /* 右：优先建议 —— 优先任务里还没做完的 */
    const cfg=actCfg();
    const ids=cfg.priority||[];
    rightInner+='<h4 style="margin-top:12px">优先建议 · 快速过目标</h4>';
    if(!ids.length) rightInner+='<div class="sp-row">还没勾选优先任务。<br>到「编辑 → 活跃度配置」勾选「先做这些」的任务，这里会提示先做哪些。</div>';
    else{
      let miss=0, ready=0;
      roles.forEach(x=>{ const p=priorityStat(x.role.id,viewWeek); if(!p) return; const w=weekAct(x.role.id,viewWeek);
        if(p.pct<100){ miss++; } if(w.gap<=0) ready++; });
      const names=ids.map(id=>{ const t=(data.tasks.weekly||[]).find(t=>t.id===id)||(data.tasks.daily||[]).find(t=>t.id===id); return t?t.name:id; });
      rightInner+='<div class="sp-row">优先任务：<b>'+names.map(esc).join('、')+'</b></div>'+
        '<div class="sp-row">共 '+roles.length+' 个角色：<b>'+ready+'</b> 个已达标，<b>'+miss+'</b> 个优先任务未完成</div>'+
        '<div class="sp-row sp-hint">建议：先按优先任务做完，再补周常阶梯，最快过 '+cfg.target+' 活跃。</div>';
    }
  }
  return '<div class="side-panel left" id="sideLeft">'+leftInner+'</div>'+
         '<div class="side-panel right" id="sideRight">'+rightInner+'</div>';
}
