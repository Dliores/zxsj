/* ui/views/dungeon.js —— 「打本」页渲染 */
'use strict';

/* 打本角色选择区：与打卡页同款「按手机号/按大区 → 分组卡片 → 角色长条」，点角色选中当前号 */
function dgRoleCardsHTML(roles,sel){
  const by=dungeonCfg().sortBy||'phone';
  if(dgUndoneOnly) roles=roles.filter(x=>dgUndoneOf(x.role.id).length>0);
  if(dgCatSel||dgOneDg) roles=roles.filter(x=>dgPassDgFilter(x.role));
  if(roleQueryActive()) roles=roles.filter(x=>roleMatch(x.role));
  const groups={};  /* key -> {label, sub, items} */
  roles.forEach(x=>{
    const gk=by==='region'?(x.root?x.root.name:'—'):(x.acc?x.acc.name:'—');
    const sk=by==='region'?(x.acc?x.acc.name:'—'):(x.root?x.root.name:'—');
    (groups[gk]||(groups[gk]={label:gk,subs:{},n:0}));
    (groups[gk].subs[sk]||(groups[gk].subs[sk]=[])).push(x);
    groups[gk].n++;
  });
  const keys=Object.keys(groups).sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}));
  let h='<div class="dg-rolewrap">';
  if(!keys.length) h+='<div class="zx-note">'+(roleQueryActive()?('没有匹配「'+esc(roleQuery.trim())+'」的角色（支持昵称或 UID），<button class="zx-link" data-act="role-search-clear">清除查找</button>'):(dgOneDg?'没有「这个副本还没打」的角色了，全部打完 ✓':dgCatSel?'该类别副本全部打完 ✓':dgUndoneOnly?'没有「还有副本没打」的角色了，全部打完 ✓':'还没有角色，请到「编辑」添加。'))+'</div>';
  keys.forEach(gk=>{
    const g=groups[gk], sks=Object.keys(g.subs);
    h+='<div class="acc-block"><div class="acc-hd">'+esc(g.label)+'<span class="tag">'+g.n+' 角色 · '+sks.length+(by==='region'?' 手机号':' 大区')+'</span></div>';
    sks.forEach(sk=>{
      const list=g.subs[sk];
      h+='<div class="reg-box dg-reg"><div class="reg-hd">'+esc(sk)+'<span class="cnt">'+list.length+' 角色</span></div><div class="dg-rgrid">';
      list.forEach(x=>{
        const on=x.role.id===sel, dim=!dgFiltered(x.role), done=dropRemindOf(x.role.id).length===0;
        const cnts=dgCatCounts(x.role.id), undone=dgUndoneOf(x.role.id);
        let tip='';
        if(dgOneDg){ let nm=dgOneDg; dungeonCfg().cats.forEach(c=>(c.dungeons||[]).forEach(d=>{ if(d.id===dgOneDg) nm=d.name; })); tip='未打：'+nm; }
        else if(dgUndoneOnly&&undone.length) tip='未打：'+undone.slice(0,4).join('/')+(undone.length>4?' +'+(undone.length-4):'');
        h+='<div class="role dg-rsel'+(on?' on':'')+(dim?' dim':'')+'" data-act="dg-sel" data-id="'+x.role.id+'" title="'+esc(x.acc.name+' / '+(x.root?x.root.name:''))+'">'+
           '<span>'+(x.role.job?'<span class="job-badge">'+esc(x.role.job)+'</span>':'')+'<span class="nm">'+esc(x.role.name)+'</span>'+(on?'<span class="st">当前</span>':'')+'</span>'+
           dgCardLine(x.role.id)+
           (tip?'<span class="dg-rundone">'+esc(tip)+'</span>':'')+'</div>';
      });
      h+='</div></div>';
      /* 内联展开：选中的角色所在组下方直接显示副本区 */
      if(list.some(x=>x.role.id===sel)) h+=dgDungeonPanelHTML(dungeonCfg(),sel);
    });
    h+='</div>';
  });
  return h+'</div>';
}
/* 打本筛选条：只放在右侧固定随动面板，滚动时始终可见 */
function dgFilterBarHTML(){
  const cfg=dungeonCfg();
  let h='<div class="dg-filter"><span class="dg-fl">查找</span>'+roleSearchBoxHTML(true)+'</div>'+
     '<div class="dg-filter"><span class="dg-fl">定位</span>'+
     ['C','T','奶'].map(p=>'<button class="dg-fb'+(dgPos.indexOf(p)>=0?' on':'')+'" data-act="dg-pos" data-v="'+p+'">'+p+'</button>').join('')+
     (dgPos.length?'<button class="dg-fc" data-act="dg-pos-clear">清除</button>':'')+
     '<span class="dg-sep"></span>'+
     '<button class="dg-fb'+(dgUndoneOnly?' on':'')+'" data-act="dg-undone" title="只显示还有副本没打过的角色">只看未打</button>'+
     '<span class="dg-sep"></span><span class="dg-fl">顺序</span>'+
     [['phone','按手机号'],['region','按大区']].map(o=>
       '<button class="dg-fb'+((cfg.sortBy||'phone')===o[0]?' on':'')+'" data-act="dg-sort" data-v="'+o[0]+'">'+o[1]+'</button>').join('')+
     '</div>';
  /* 副本筛选：类别完全按「副本配置」实际顺序与名字生成（改名/增删都自动跟随），每个后面 + 展开具体副本 */
  h+='<div class="dg-filter dg-fcat"><span class="dg-fl">副本</span>';
  (cfg.cats||[]).forEach(c=>{
    h+='<button class="dg-fb'+(dgCatSel===c.id?' on':'')+'" data-act="dg-catsel" data-v="'+esc(c.id)+'" title="筛选「'+esc(c.name)+'」副本没打的号">'+esc(c.name)+'</button>'+
       '<button class="dg-fplus" data-act="dg-catplus" data-v="'+esc(c.id)+'" title="展开「'+esc(c.name)+'」的具体副本，筛某个副本没打的号">+</button>';
    if(dgCatSel===c.id){
      (c.dungeons||[]).forEach(dg=>{
        h+='<button class="dg-fdg'+(dgOneDg===dg.id?' on':'')+'" data-act="dg-onedg" data-v="'+esc(dg.id)+'" title="筛出「'+esc(dg.name)+'」还没打的号">'+esc(dg.name)+(dg.limit==='weekly'?'·周':'')+'</button>';
      });
    }
  });
  if(dgCatSel||dgOneDg) h+='<button class="dg-fc" data-act="dg-dgclear">清除</button>';
  h+='</div>';
  return h;
}
/* 内联副本面板：次数 + 各配置类别副本，插在选中角色所在分组下方 */
function dgDungeonPanelHTML(cfg,sel){
  if(!sel) return '';
  let h='<div class="dg-inline'+(dgPanelFold?' fold':'')+'">';
  const mx=+cfg.dropMaxTotal||0, total=dpTotal(sel);
  h+='<div class="dg-inline-hd" data-act="dg-fold" title="点击收起/展开副本区">'+
     '<span class="dg-fold-ic">'+(dgPanelFold?'▸':'▾')+'</span>副本区 · 当前角色'+
     (mx>0?'<span class="dg-inline-total">'+esc(cfg.dropName||'特殊掉落')+' <b>'+total+' / '+mx+'</b>'+(total>=mx?' ✓':'')+'</span>':'')+
     '<span class="dg-inline-tip">'+(dgPanelFold?'已收起 · 点此展开':'左键+1 / 右键−1 · 点此收起')+'</span></div>';
  if(dgPanelFold) return h+'</div>';
  /* 次数统计：只列打过的类别，没打的不显示 */
  let cntHTML='';
  (cfg.cats||[]).forEach(cat=>{
    let n=0; (cat.dungeons||[]).forEach(dg=>{
      if((dg.levels||[]).length) (dg.levels||[]).forEach(lv=>{ n+=dgVal(sel,dg,lv); });
      else n+=dgVal(sel,dg,'');
    });
    if(n>0) cntHTML+='<span class="dg-cnt">'+esc(cat.name)+' <b>'+n+'</b></span>';
  });
  if(cntHTML) h+='<div class="dg-counts"><span class="dg-fl">已打次数</span>'+cntHTML+'</div>';
  /* 各类副本（按配置顺序） */
  (cfg.cats||[]).forEach((cat,ci)=>{
    h+='<div class="dg-cat"><div class="dg-cat-hd">'+esc(cat.name)+'<small>'+(cat.dungeons||[]).length+' 个副本</small></div>';
    h+='<div class="dg-grid">';
    (cat.dungeons||[]).forEach(dg=>{
      const open=dgOpen[dg.id];
      const multi=(dg.levels||[]).length>0;
      const done=sel&&!multi?dgDone(sel,dg,''):false;
      h+='<div class="dg-box'+(done?' done':'')+'" '+
         (multi?'data-act="dg-toggle" data-id="'+dg.id+'"':'data-act="dg-hit" data-id="'+dg.id+'"')+'>'+
         '<div class="dg-box-hd"><b>'+esc(dg.name)+'</b>'+
         (dg.act?'<span class="dg-act" title="打一次给的活跃">+'+(+dg.act)+'活跃</span>':'')+
         '<span class="dg-lim">'+(dg.limit==='weekly'?'每周一次':dg.limit==='any'?'不限次数':'每日一次')+'</span>'+
         (multi?'<span class="dg-tw">'+(open?'▾':'▸')+'</span>':'')+'</div>';
      /* 掉落改为全局累计（面板头显示总数），副本框只提示每次掉几个 */
      if((+dg.dropPer||0)>0) h+='<div class="dg-drop">'+esc(cfg.dropName||'袋子')+' x'+(+dg.dropPer||1)+(dg.floorMin?' ≥'+dg.floorMin+'层':'')+(dg.actGate==='floor'?' ·活跃同门槛':'')+'</div>';
      else if(+dg.dropPer===0) h+='<div class="dg-drop off">不给'+esc(cfg.dropName||'袋子')+'</div>';
      if(!multi){
        const n=dgVal(sel,dg,'');
        h+='<div class="dg-box-val">'+(n>0?('✓ 已打 '+n+' 次'):'○ 未打')+'</div>';
      }else{
        h+='<div class="dg-box-val">'+(dg.levels||[]).length+' 层 · 点开逐层打</div>';
        if(open){
          h+='<div class="dg-levels">';
          (dg.levels||[]).forEach(lv=>{
            const dn=dgVal(sel,dg,lv);
            h+='<button class="dg-lv'+(dn>0?' done':'')+'" data-act="dg-hit" data-id="'+dg.id+'" data-lv="'+esc(lv)+'">'+esc(lv)+(dn>0?' ✓':'')+'</button>';
          });
          h+='</div>';
        }
      }
      h+='</div>';
    });
    h+='</div></div>';
  });
  return h+'</div>';
}
function dungeonViewHTML(){
  const cfg=dungeonCfg(), roles=dgRoles(), sel=cfg.selRole;
  const selRole=roles.find(x=>x.role.id===sel);
  let h='<div class="zx-note">先在下面<b>选中当前要打的号</b>（高亮），再点副本框：左键 +1（高亮=打过一次），右键 −1。<b>每日一次</b>的当天打了就给活跃和掉落，重复点不再给；<b>每周一次</b>按周同理；<b>不限次数</b>每次都给。每日副本每天 8 点重置，每周副本周三 8 点重置。</div>';
  if(roleQueryActive()){
    const hit=roles.filter(x=>roleMatch(x.role)).length;
    h+='<div class="zx-note">查找「'+esc(roleQuery.trim())+'」：命中 <b>'+hit+'</b> 个角色 · <button class="zx-link" data-act="role-search-clear">清除查找</button></div>';
  }
  /* 当前选中角色 */
  h+='<div class="dg-cur">'+(selRole?
      '<span class="dg-cur-tag">当前角色</span><b>'+esc(selRole.role.name)+'</b>'+
      (selRole.role.job?'<span class="job-badge">'+esc(selRole.role.job)+'</span>':'')+
      '<small>'+esc(selRole.acc?selRole.acc.name:'')+' · '+esc(selRole.root?selRole.root.name:'')+'</small>':
      '<span class="dg-cur-tag">未选角色</span><span class="dg-hint">点下面任一角色卡片开始打本</span>')+'</div>';
  /* 特殊掉落提醒（顶部）：活跃够 + 掉落没满 → 提醒；满了/活跃不够 → 不提示 */
  if(selRole){
    const w=weekAct(selRole.role.id,viewWeek), rd=dropRemindOf(selRole.role.id);
    const dn=esc(cfg.dropName||'特殊掉落'), mx=+cfg.dropMaxTotal||0, total=dpTotal(selRole.role.id);
    if(mx>0 && w.gap<=0){
      if(rd.length){
        h+='<div class="dg-drop-alert"><b>'+dn+'提醒</b>：周活跃已达标，'+dn+'目前 <b>'+total+'/'+mx+'</b>，还差 '+rd[0].gap+' 个，继续打本即可</div>';
      }else{
        h+='<div class="dg-drop-ok">周活跃已达标，'+dn+'已攒满 '+total+'/'+mx+' ✓</div>';
      }
    }
  }
  /* 角色选择区：按手机号/大区分组卡片；选中角色的组下方内联展开副本区 */
  h+=dgRoleCardsHTML(roles,sel);
  return h;
}

