/* ui/views/multi.js —— 「多开」页渲染（新工程新增）
   多开模式开关 → 按大区浏览、跨大区勾选在线角色（默认不勾选）→ 底部常驻已勾选数量
   → 多开工作台：日常打卡 / 周常打卡 / 组队打本 / 状态总览 + 多开组保存载入 */
'use strict';

function multiHeroHTML(m){
  return '<div class="mo-hero">'+
    '<div class="mo-hero-main">'+
      '<div class="mo-hero-title">多开协作 <span class="mo-new">新工程</span></div>'+
      '<div class="mo-hero-desc">跨大区、跨手机号把在线的角色勾到一起：选人、打卡、打本、看进度都按「已勾选」的这组角色生效。'+
      '<b class="mo-hero-key">同一手机号同时只能在线 1 个角色</b>（不管在哪个大区），选同号的另一个角色会自动换下旧的。'+
      '这个开关只影响本页；原有「打卡 / 本周要务 / 角色总览 / 打本」全部保留、照常使用，读写的是同一本账。</div>'+
    '</div>'+
    '<button type="button" class="mo-switch'+(m.enabled?' on':'')+'" data-act="multi-enable" title="开启 / 关闭多开模式">'+
      '<span class="mo-switch-dot"></span><span class="mo-switch-tx">'+(m.enabled?'多开模式 · 已开启':'多开模式 · 未开启')+'</span>'+
    '</button>'+
  '</div>';
}

function multiIntroHTML(m){
  const saved=(m.saved||[]).length;
  return '<div class="mo-intro">'+
    '<div class="mo-steps">'+
      '<div class="mo-step"><b>1</b><span><strong>选大区（只是浏览）</strong>：切换大区不会清空已勾选的角色，也可以看「全部大区」</span></div>'+
      '<div class="mo-step"><b>2</b><span><strong>跨区勾选角色（一号一角色）</strong>：默认一个都不勾；一个手机号同时只能在线 1 个角色，点同号在另一个区的角色会自动换下旧的，不同手机号可各选 1 个</span></div>'+
      '<div class="mo-step"><b>3</b><span><strong>批量编辑</strong>：底部常驻已勾选数量；日常 / 周常矩阵左键 +1、右键 −1；打本「全组通关」一次记齐</span></div>'+
    '</div>'+
    '<div class="mo-intro-ft"><button type="button" class="mo-primary" data-act="multi-enable">开启多开模式</button>'+
      (saved?'<span class="mo-saved-tip">已保存 '+saved+' 个多开组，开启后可一键载入</span>':'')+
    '</div>'+
  '</div>';
}

function multiRegionSecHTML(m, regions){
  let totalAcc=0, totalRoles=0;
  regions.forEach(r=>{ totalAcc+=r.accounts.length; r.accounts.forEach(x=>{ totalRoles+=x.roles.length; }); });
  const allOn=m.region==='*';
  const allPick=multiSquad().length;
  let h='<div class="mo-sec"><div class="mo-sec-hd"><h4><em>1</em>浏览大区</h4>'+
    '<span class="mo-sec-sub">切换大区只换视角，不会清空已勾选的角色；副本可跨区组队，所以可以每个大区各选几个</span></div><div class="mo-reg-chips">';
  h+='<button type="button" class="mo-chip mo-chip-reg'+(allOn?' on':'')+'" data-act="multi-region" data-region="*">'+
     '<b>全部大区'+(allPick?'<i class="mo-chip-pick">已选 '+allPick+'</i>':'')+'</b><small>'+totalAcc+' 个手机号 · '+totalRoles+' 个角色</small></button>';
  regions.forEach(r=>{
    const on=!allOn&&r.name===m.region;
    const n=r.accounts.length, total=r.accounts.reduce((s,x)=>s+x.roles.length,0);
    const pk=multiRegionPickedCount(r.name);
    h+='<button type="button" class="mo-chip mo-chip-reg'+(on?' on':'')+'" data-act="multi-region" data-region="'+esc(r.name)+'">'+
       '<b>'+esc(r.name)+(pk?'<i class="mo-chip-pick">已选 '+pk+'</i>':'')+'</b><small>'+n+' 个手机号 · '+total+' 个角色</small></button>';
  });
  h+='</div></div>';
  return h;
}

function multiGroupRowHTML(m, squad){
  const regs={}; squad.forEach(x=>{ regs[x.reg]=true; });
  let h='<div class="mo-group-row"><label>多开组</label><input id="multiGroupName" type="text" maxlength="24" placeholder="给当前组起个名，如：3 区各 1 个号打本">'+
     '<button type="button" class="mo-btn on" data-act="multi-save-group">保存当前组</button></div>';
  if((m.saved||[]).length){
    h+='<div class="mo-saved-list">';
    m.saved.forEach(g=>{
      const picks=g.picks||[];
      h+='<span class="mo-saved-item"><button type="button" class="mo-saved-load" data-act="multi-load-group" data-id="'+esc(g.id)+'" title="载入这个多开组">'+
         esc(g.name)+' <small>'+picks.length+' 个角色</small></button>'+
         '<button type="button" class="mo-saved-del" data-act="multi-del-group" data-id="'+esc(g.id)+'" title="删除这个多开组">×</button></span>';
    });
    h+='</div>';
  }
  return h;
}

function multiPickSecHTML(m, viewRegs, showRegTitle){
  const picked={};
  m.picks.forEach(p=>{ picked[String(p.accId)+'|'+String(p.roleId)]=true; });
  const single=viewRegs.length===1;
  let h='<div class="mo-sec"><div class="mo-sec-hd"><h4><em>2</em>选择在线角色</h4>'+
    '<span class="mo-sec-sub">默认不勾选；<b>同一手机号同时只能在线 1 个角色</b>（跨大区也一样，点同号另一个角色会自动切换）；不同手机号可各选 1 个；底部常驻显示已勾选数量</span>'+
    '<span class="mo-sec-act">'+
      (single?'<button type="button" class="mo-btn" data-act="multi-auto-pick" title="把本区每个手机号的第 1 个角色设为在线；这些手机号在其它区已选的角色会被换下">本区每号选第 1 个</button>':'')+
      (single?'<button type="button" class="mo-btn" data-act="multi-clear-region">清空本区</button>':'')+
      '<button type="button" class="mo-btn" data-act="multi-clear-picks">清空全部</button>'+
    '</span></div>';
  viewRegs.forEach(rg=>{
    if(showRegTitle){
      const pk=rg.accounts.reduce((s,x)=>s+(x.roles.some(o=>picked[String(x.acc.id)+'|'+String(o.role.id)])?1:0),0);
      h+='<div class="mo-reg-group"><b>'+esc(rg.name)+'</b><small>'+rg.accounts.length+' 个手机号 · 本区在线 '+pk+'</small></div>';
    }
    h+='<div class="mo-acc-grid">';
    rg.accounts.forEach(x=>{
      const anyPick=multiAccPick(x.acc.id);   /* 该手机号全局（含其它大区）当前在线的角色 */
      const elsewhere=!!(anyPick && anyPick.reg!==rg.name);
      h+='<div class="mo-acc'+(anyPick?' has':'')+(elsewhere?' else':'')+'"><div class="mo-acc-hd"><b>'+esc(x.acc.name)+'</b>'+
         '<small>'+esc(rg.name)+' · 在线 '+(anyPick?1:0)+'/'+x.roles.length+
         (elsewhere?'<em class="mo-acc-else">已选 '+esc(anyPick.reg)+'·'+esc(anyPick.role.name)+'（点下面角色可切换）</em>':'')+'</small></div><div class="mo-role-chips">';
      x.roles.forEach((o,idx)=>{
        const on=!!picked[String(x.acc.id)+'|'+String(o.role.id)];
        const alt=!on&&!!anyPick;   /* 同号已有在线角色：点它 = 切换 */
        let tip=esc(rg.name)+' · '+esc(o.role.name)+'（'+esc(o.node.name)+'）';
        if(on) tip+=' · 当前在线，再点取消';
        else if(alt) tip+=' · 点此切换为在线角色（同号 '+esc(anyPick.reg)+'·'+esc(anyPick.role.name)+' 会被换下）';
        else if(idx===0) tip+=' · 该手机号第 1 个角色';
        h+='<button type="button" class="mo-rolechip'+(on?' on':(alt?' alt':''))+'" data-act="multi-pick-role" data-acc="'+esc(x.acc.id)+'" data-role="'+esc(o.role.id)+'" '+
           'title="'+tip+'">'+
           '<span class="mo-cb"></span>'+esc(o.role.name)+(o.role.job?'<i>'+esc(o.role.job)+'</i>':'')+'</button>';
      });
      h+='</div></div>';
    });
    h+='</div>';
  });
  return h+'</div>';
}

/* 底部常驻：已勾选角色数量 + 已勾选角色明细（跨区勾选时不怕看不见） */
function multiSelBarHTML(squad){
  const n=squad.length;
  const accs={}, regs={};
  squad.forEach(x=>{ accs[x.acc.id]=1; regs[x.reg]=1; });
  let h='<div class="mo-selbar'+(n?' has':'')+'"><div class="mo-selbar-row">'+
    '<div class="mo-selbar-sum"><span class="mo-selbar-cnt"><b>'+n+'</b> 个角色已勾选</span>'+
    '<small>'+(n?Object.keys(regs).length+' 个大区 · '+Object.keys(accs).length+' 个手机号':'还没勾选：在上方点角色名即可（可切换大区跨区勾选）')+'</small></div>';
  if(n){
    h+='<div class="mo-selbar-chips">'+squad.map(x=>
      '<button type="button" class="mo-selchip" data-act="multi-pick-role" data-acc="'+esc(x.acc.id)+'" data-role="'+esc(x.role.id)+'" title="点击取消勾选">'+
      '<span class="mo-selchip-reg">'+esc(x.reg)+'</span><b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+'</small><i>×</i></button>').join('')+'</div>';
    h+='<button type="button" class="mo-btn" data-act="multi-clear-picks">清空全部</button>';
  }
  return h+'</div></div>';
}

function multiMatrixHTML(m, squad, mode){
  const k=mode==='daily'?viewDate:viewWeek;
  const tasks=data.tasks[mode]||[];
  const ids=squad.map(x=>x.role.id);
  if(!tasks.length) return '<div class="zx-note">还没有'+(mode==='daily'?'日常':'周常')+'任务，请到「编辑」页添加。</div>';
  let h='<div class="mo-mat-note">'+
    '<b>整组</b>：任务行点「+1 / −1」= 全组每个角色各自 +1 / −1（各自封顶、不会抹平已有进度），左键任务名也是全组 +1，右键任务名是全组 −1；「全完成」= 全组直接拉满，「清零」= 全组归零。'+
    '<b>单人</b>：点格子左键 +1、右键 −1（1 次项左键 = 确定打勾，到上限 / 到 0 不再变）。点角色名 = 该角色全部'+(mode==='daily'?'日常':'周常')+'任务 全完成 ↔ 清零。</div>';
  h+='<div class="mo-mat-wrap"><table class="mo-mat"><thead><tr><th class="mo-mat-task">'+(mode==='daily'?'日常任务':'周常任务')+'</th>';
  squad.forEach(x=>{
    const done=tasks.filter(t=>getVal(mode,k,x.role.id,t.id,t.max)>=t.max).length;
    const act=mode==='weekly'?weekAct(x.role.id,viewWeek):null;
    h+='<th class="mo-mat-role"><button type="button" data-act="multi-col" data-rid="'+esc(x.role.id)+'" '+
       'title="点一下：这个角色的全部'+(mode==='daily'?'日常':'周常')+'任务 —— 没全完成就全勾满，已全完成就全清">'+
       '<b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+'</small><small>'+esc(x.reg)+'</small><em>'+done+'/'+tasks.length+(act?' · 活跃 '+act.total:'')+'</em></button></th>';
  });
  h+='</tr></thead><tbody>';
  tasks.forEach(t=>{
    const rowDone=ids.filter(rid=>getVal(mode,k,rid,t.id,t.max)>=t.max).length;
    h+='<tr><th class="mo-mat-task"><button type="button" class="mo-task-main" data-act="multi-row" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" '+
       'title="左键：全组 +1（每个角色各自 +1，满则不变）；右键：全组 −1">'+
       '<span class="mo-tname">'+esc(t.name)+'</span><small>满 '+esc(t.max)+(t.alias?' · '+esc(t.alias):'')+' · '+rowDone+'/'+ids.length+' 人完成</small></button>'+
       '<div class="mo-task-acts">'+
         '<button type="button" data-act="multi-row-step" data-dir="1" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" title="全组 +1：每个已勾选角色各自 +1（满则不变）">+1</button>'+
         '<button type="button" data-act="multi-row-step" data-dir="-1" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" title="全组 −1：每个已勾选角色各自 −1（0 则不变）">−1</button>'+
         '<button type="button" data-act="multi-row-done" data-on="1" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" title="全组完成：所有已勾选角色这项直接设满">全完成</button>'+
         '<button type="button" data-act="multi-row-done" data-on="0" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" title="全组清零">清零</button>'+
       '</div></th>';
    squad.forEach(x=>{
      const v=getVal(mode,k,x.role.id,t.id,t.max);
      const cls=v>=t.max?'ok':(v>0?'part':'miss');
      h+='<td><button type="button" class="mo-cell '+cls+'" data-act="multi-cell" data-rid="'+esc(x.role.id)+'" data-tid="'+esc(t.id)+'" data-max="'+esc(t.max)+'" '+
         'title="'+esc(x.role.name+' · '+t.name+'：'+v+' / '+t.max)+'（左键 +1，右键 −1）">'+(t.max<=1?(v>=t.max?'✓':'·'):(v+'/'+t.max))+'</button></td>';
    });
    h+='</tr>';
  });
  h+='</tbody></table></div>';
  return h;
}

function moDgLimitLabel(dg){ return dg.limit==='daily'?'每日一次':(dg.limit==='weekly'?'每周一次':'不限次数'); }

function multiDungeonHTML(m, squad){
  const cur=multiCurDg();
  if(!cur) return '<div class="zx-note">「编辑 → 副本配置」里还没有副本。</div>';
  const cats=(dungeonCfg().cats||[]).filter(c=>(c.dungeons||[]).length);
  let h='<div class="mo-dg-pick">';
  h+='<div class="mo-dg-line"><span>类别</span>';
  cats.forEach(c=>{
    const on=String(c.id)===String(cur.cat.id);
    h+='<button type="button" class="mo-chip'+(on?' on':'')+'" data-act="multi-dgcat" data-cat="'+esc(c.id)+'">'+esc(c.name)+'</button>';
  });
  h+='</div><div class="mo-dg-line"><span>副本</span>';
  (cur.cat.dungeons||[]).forEach(dg=>{
    const on=String(dg.id)===String(cur.dg.id);
    h+='<button type="button" class="mo-chip'+(on?' on':'')+'" data-act="multi-dgdg" data-cat="'+esc(cur.cat.id)+'" data-dg="'+esc(dg.id)+'">'+esc(dg.name)+'</button>';
  });
  h+='</div>';
  if(cur.levels.length>1||cur.levels[0]!==''){
    h+='<div class="mo-dg-line"><span>层数</span>';
    cur.levels.forEach(lv=>{
      const on=lv===cur.lv;
      h+='<button type="button" class="mo-chip'+(on?' on':'')+'" data-act="multi-dglv" data-lv="'+esc(lv)+'">'+esc(lv||'默认')+'</button>';
    });
    h+='</div>';
  }
  h+='</div>';
  const cfg=dungeonCfg();
  h+='<div class="mo-dg-target"><div class="mo-dg-tmain"><b>'+esc(cur.dg.name)+'</b>'+
     '<small>'+esc(cur.cat.name)+' · '+moDgLimitLabel(cur.dg)+(cur.levels[0]!==''?' · '+esc(cur.lv):'')+' · 每次掉 '+esc(cur.dg.dropPer||1)+' 个'+(cfg.dropName?'「'+esc(cfg.dropName)+'」':'')+' · 副本不限大区，全组可来自不同区</small></div>'+
     '<div class="mo-dg-tact"><button type="button" class="mo-primary sm" data-act="multi-dg-all" data-on="1">全组通关</button>'+
     '<button type="button" class="mo-btn" data-act="multi-dg-all" data-on="0">全组撤销</button></div></div>';
  h+='<div class="mo-dg-list">';
  squad.forEach(x=>{
    const rid=x.role.id;
    const cnt=dgVal(rid, cur.dg, cur.lv);
    const done=cnt>0;
    const drop=dpVal(rid, cur.dg, cur.lv);
    const limited=cur.dg.limit!=='any';
    h+='<div class="mo-dg-row'+(done?' on':'')+'"><div class="mo-dg-who"><b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+' · '+esc(x.reg)+(x.node.name!==x.reg?' · '+esc(x.node.name):'')+'</small></div>'+
       '<div class="mo-dg-state">'+(done?'<span class="mo-on">已通关'+(limited?'':' × '+cnt)+'</span>':'<span class="mo-off">未通关</span>')+
       (drop?'<small>掉落 +'+drop+'</small>':'')+'</div>'+
       '<div class="mo-dg-act">'+
         ((limited&&done)?'':'<button type="button" class="mo-btn on" data-act="multi-dg-one" data-rid="'+esc(rid)+'" data-on="1">通关</button>')+
         (done?'<button type="button" class="mo-btn" data-act="multi-dg-one" data-rid="'+esc(rid)+'" data-on="0">撤销</button>':'')+
       '</div></div>';
  });
  h+='</div>';
  return h;
}

function multiOverviewHTML(squad){
  const cfg=dungeonCfg();
  let h='<div class="mo-ov-wrap"><table class="mo-ov"><thead><tr>'+
    '<th>角色</th><th>周活跃</th><th>今日活跃</th><th>日常待补</th><th>周常待补</th><th>'+esc(cfg.dropName||'掉落')+'</th><th>月卡</th>'+
    '</tr></thead><tbody>';
  squad.forEach(x=>{
    const b=multiRoleBrief(x), w=b.w, mc=b.mc;
    h+='<tr><td><div class="mo-ov-role"><b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+' · '+esc(x.reg)+'</small></div></td>'+
       '<td><span class="mo-ov-num '+(w.gap>0?'warn':'good')+'">'+w.total+' / '+w.target+'</span><small class="mo-ov-sub">'+(w.gap>0?'差 '+w.gap:'已达标')+'</small></td>'+
       '<td><span class="mo-ov-num">'+b.d.got+'</span><small class="mo-ov-sub">/ '+b.d.full+'</small></td>'+
       '<td>'+(b.pendingDaily?'<span class="mo-ov-badge warn">'+b.pendingDaily+' 项未完成</span>':'<span class="mo-ov-badge ok">全部完成</span>')+'</td>'+
       '<td>'+(b.pendingWeekly?'<span class="mo-ov-badge warn">'+b.pendingWeekly+' 项未完成</span>':'<span class="mo-ov-badge ok">全部完成</span>')+'</td>'+
       '<td><span class="mo-ov-num">'+b.drops+'</span><small class="mo-ov-sub">/ '+(b.dropMax||'∞')+'</small></td>'+
       '<td>'+(mc.endMs!==null?(mc.expired?'<span class="mo-ov-badge err">已到期</span>':'<span class="mo-ov-badge'+(mc.soon?' warn':'')+'">'+clockHTML(mc.endMs)+'</span>'):'<span class="mo-ov-badge">未录入</span>')+'</td></tr>';
  });
  h+='</tbody></table></div>';
  return h;
}

function multiWorkHTML(m, squad){
  const sub=m.subtab||'daily';
  const regs={}; squad.forEach(x=>{ regs[x.reg]=true; });
  let h='<div class="mo-sec mo-work"><div class="mo-work-hd">'+
    '<h4><em>3</em>多开工作台 <span class="mo-squad-cnt">'+Object.keys(regs).length+' 个大区 · '+multiSquadAccCount()+' 个手机号 · '+squad.length+' 个角色</span></h4>'+
    '<div class="mo-subtabs">'+
      [['daily','日常打卡'],['weekly','周常打卡'],['dungeon','组队打本'],['overview','状态总览']].map(t=>
        '<button type="button" class="mo-subtab'+(sub===t[0]?' on':'')+'" data-act="multi-subtab" data-v="'+t[0]+'">'+t[1]+'</button>').join('')+
    '</div></div>';
  h+='<div class="mo-squad-line">'+squad.map(x=>'<span class="mo-squad-chip"><b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+' · '+esc(x.reg)+'</small></span>').join('')+'</div>';
  if(sub==='daily'||sub==='weekly') h+=multiMatrixHTML(m, squad, sub);
  else if(sub==='dungeon') h+=multiDungeonHTML(m, squad);
  else h+=multiOverviewHTML(squad);
  return h+'</div>';
}

function multiViewHTML(){
  const m=multiCfg();
  let h='<div class="mo-wrap">';
  h+=multiHeroHTML(m);
  if(!m.enabled){
    h+=multiIntroHTML(m);
    return h+'</div>';
  }
  const regions=multiRegions();
  if(!regions.length){
    h+='<div class="zx-note">还没有可用的角色。请先到「编辑」页添加手机号、大区和角色。</div></div>';
    return h;
  }
  /* 浏览区兜底：未选 / 已失效则回到第一个大区 */
  if(m.region!=='*' && !regions.some(r=>r.name===m.region)) m.region=regions[0].name;
  h+='<div class="mo-period"><span>操作周期</span><b>今日 '+esc(viewDate)+'</b><i>·</i><b>本周 '+esc(viewWeek)+'</b>'+
     '<button type="button" class="mo-link" data-act="multi-today">回到今天 / 本周</button></div>';
  h+=multiRegionSecHTML(m, regions);
  const viewRegs=(m.region==='*')?regions:regions.filter(r=>r.name===m.region);
  h+=multiPickSecHTML(m, viewRegs, m.region==='*');
  const squad=multiSquad();
  if(squad.length){
    h+='<div class="mo-sec">'+multiGroupRowHTML(m, squad)+'</div>';
    h+=multiWorkHTML(m, squad);
  } else {
    h+='<div class="mo-sec">'+multiGroupRowHTML(m, squad)+'</div>';
    h+='<div class="zx-note mo-hint">还没有勾选在线角色：在上方点角色名即可（可切换大区跨区勾选）；底部会一直显示已勾选数量。</div>';
  }
  h+=multiSelBarHTML(squad);
  return h+'</div>';
}
