/* ===== 本周要务（星历 4 轨道 + 活跃/袋子双目标）=====
   这一页和「打本」「角色总览」共用同一批记录：
     小项完成度 = data.tasks.weekly  → 打卡页勾的是同一个值，不会双算
     活跃合计   = weekAct()          → 和总览/收益同一套算法
     袋子合计   = 副本来源 + 手工补充 → dpTotal() 已包含手工部分 */
'use strict';

let wkEditing=false;
let wkSelAcc='';    /* 顶部两行选择器当前选中的账号 id */

function wkAccOfRole(rid){
  let accId='';
  allRoles().forEach(function(x){ if(x.role.id===rid) accId=x.acc.id; });
  return accId;
}
/* 顶部两行：上一行选账号，下一行按大区分组列角色；
   月卡本来就挂在大区节点上，所以只给「开过月卡」的大区标状态，到期的单独标明。 */
function wkRoleSelectorsHTML(sel){
  let accId=(wkSelAcc&&data.accounts.some(a=>a.id===wkSelAcc))?wkSelAcc:wkAccOfRole(sel);
  if(!accId&&data.accounts.length) accId=data.accounts[0].id;
  wkSelAcc=accId;
  let h='<div class="wk-rolebox">'+
    '<div class="wk-sel-row"><label>账号</label><select class="wk-accsel" data-act="wk-acc-sel">';
  data.accounts.forEach(function(a){
    h+='<option value="'+a.id+'"'+(a.id===accId?' selected':'')+'>'+esc(a.name)+'</option>';
  });
  h+='</select></div><div class="wk-sel-row"><label>大区角色</label>'+
    '<select class="wk-rolesel" data-act="wk-sel"><option value="">— 选择角色 —</option>';
  const acc=data.accounts.find(a=>a.id===accId);
  if(acc){
    walkVisible(acc.regions,function(n){
      const rs=realRoles(n); if(!rs.length) return;
      const mi=mcInfo(n);
      let tag='';
      if(mi.endMs!==null){
        tag=mi.expired?'【月卡已到期】':(mi.soon?'【即将到期 '+mi.clock+'】':'【月卡 '+mi.clock+'】');
      }
      h+='<optgroup label="'+esc(n.name)+(tag?' '+tag:'')+'">';
      rs.forEach(function(c){
        h+='<option value="'+c.id+'"'+(c.id===sel?' selected':'')+'>'+
           esc(c.name+(c.job?'（'+c.job+'）':''))+'</option>';
      });
      h+='</optgroup>';
    });
  }
  return h+'</select></div></div>';
}

function weeklyViewHTML(){
  const cfg=dungeonCfg();
  const sel=cfg.selRole||'';
  const act=sel?wkGoalAct(sel):null;
  const bag=sel?wkGoalBag(sel):null;

  let h='<div class="wk-wrap">';

  /* ---- 顶部：周 + 账号/大区角色 + 编辑 ---- */
  h+='<div class="wk-top">'+
     '<div class="wk-week"><button class="btn sm" data-act="wk-week" data-v="-1">◀</button>'+
     '<span class="wk-weekv">'+esc(viewWeek)+'</span>'+
     '<button class="btn sm" data-act="wk-week" data-v="1">▶</button>'+
     '<button class="btn sm" data-act="wk-week" data-v="0">本周</button></div>'+
     wkRoleSelectorsHTML(sel)+
     '<button class="btn sm'+(wkEditing?' on':'')+'" data-act="wk-edit-mode">'+(wkEditing?'退出编辑':'编辑要务')+'</button>'+
     '</div>';

  if(!sel){
    return h+'<div class="wk-empty">先在上方选中一个角色。选好后这里显示该角色本周的<b>活跃</b>与<b>银两袋</b>两条进度，以及四条轨道的小项打卡。<br>'+
      '这里的勾选和「打本」「角色总览」是同一本账，不会重复计算。</div></div>';
  }

  /* ---- 双目标 ---- */
  h+=wkGoalsHTML(sel,act,bag);

  /* ---- 四条轨道 ---- */
  h+='<div class="wk-grid">';
  wkTracks().forEach(function(tr){ h+=wkTrackCardHTML(tr,sel); });
  if(wkEditing) h+='<div class="wk-addcard" data-act="wk-add-track">＋ 新增轨道（大项）</div>';
  h+='</div>';

  /* ---- 收益合计 ---- */
  h+=wkIncomeHTML(sel);
  h+='</div>';
  return h;
}

/* ---------- 双目标卡 ---------- */
function wkGoalsHTML(sel,act,bag){
  const cfg=dungeonCfg(), bagVal=+cfg.bagVal||0;
  let h='<div class="wk-goals">';

  /* 活跃 */
  const aPct=act.target?Math.min(100,Math.round(act.got/act.target*100)):0;
  h+='<div class="wk-goal g-act">'+
     '<div class="wk-gtitle">活跃度<span class="wkgsub">按周累计，达档位直接发银两</span></div>'+
     '<div class="wk-gnum">'+act.got+'<small> / '+act.target+'</small>'+
       (act.gap>0?'<em class="wk-gap">还差 '+act.gap+'</em>':'<em class="wk-ok">已达标</em>')+'</div>'+
     '<div class="wk-bar"><i style="width:'+aPct+'%"></i></div>'+
     '<div class="wk-tiers">';
  wkTiers(sel).forEach(function(t){
    h+='<div class="wk-tier'+(t.got?' hit':'')+'" title="'+esc(t.desc)+'">'+
       '<span class="tk">'+t.at+'</span><span class="tv">'+(t.silver?esc(t.silver):moneyStr(t.val))+'</span>'+
       (t.got?'<span class="td">✓</span>':'')+'</div>';
  });
  h+='</div></div>';

  /* 袋子 */
  const bPct=bag.cap?Math.min(100,Math.round(bag.got/bag.cap*100)):0;
  h+='<div class="wk-goal g-bag">'+
     '<div class="wk-gtitle">'+esc(cfg.dropName||'银两袋')+'<span class="wkgsub">副本宝箱 + 荒陆争锋 / 龙骧竞斗 / 破雾灵祝</span></div>'+
     '<div class="wk-gnum">'+bag.got+'<small> / '+(bag.cap||'∞')+'</small>'+
       (bag.cap&&bag.got>=bag.cap?'<em class="wk-ok">已满</em>':(bag.raw>bag.cap?'<em class="wk-warn">超出 '+bag.raw+'</em>':''))+'</div>'+
     '<div class="wk-bar b-bag"><i style="width:'+bPct+'%"></i></div>'+
     '<div class="wk-bagcalc">'+
       '<span>副本 <b>'+bag.fromDungeon+'</b></span><span class="pl">+</span>'+
       '<span>其他 <input type="number" class="wk-extra" data-act="wk-extra" min="0" max="99" value="'+bag.extra+'"></span>'+
       '<span class="pl">=</span><span>合计 <b>'+bag.raw+'</b></span>'+
       (bagVal?'<span class="pl">·</span><span>每个 '+moneyStr(bagVal)+' 两</span>':'')+
     '</div>'+
     '<div class="wk-bagnote">「其他」直接填数字即可，打本页记不到的来源（荒陆争锋获胜、龙骧竞斗、破雾灵祝…）都算在这里。'+
     '超出周上限不会重复计钱。</div>'+
     '</div>';

  h+='</div>';
  return h;
}

/* ---------- 单条轨道 ---------- */
function wkTrackCardHTML(tr,sel){
  const tasks=wkTrackTasks(tr.id);
  const selF=findRole(sel), qing=planQingOfRole(selF?selF.role:null);
  let done=0,actGot=0,actFull=0;
  tasks.forEach(function(t){
    const c=getVal('weekly',viewWeek,sel,t.id,t.max);
    if(c>=t.max) done++;
    const v=wkTaskAct(t.id);
    actFull+=v; if(c>=t.max) actGot+=v;
  });
  const full=tasks.length&&done===tasks.length;

  let h='<div class="wk-track'+(full?' full':'')+(wkIsRec(tr)?' rec':'')+'">';
  h+='<div class="wk-thd">';
  if(wkEditing){
    h+='<input class="wk-in nm" data-act="wk-track-name" data-id="'+tr.id+'" value="'+esc(tr.name)+'">'+
       '<input class="wk-in al" data-act="wk-track-alias" data-id="'+tr.id+'" placeholder="昵称(可空)" value="'+esc(tr.alias||'')+'">'+
       '<button class="btn xs danger" data-act="wk-del-track" data-id="'+tr.id+'">删</button>';
  }else{
    h+='<span class="wk-tname">'+esc(tr.name)+'</span>'+
       (tr.alias?'<span class="wk-talias">（'+esc(tr.alias)+'）</span>':'');
  }
  h+='<span class="wk-tcnt">'+done+'/'+tasks.length+'</span>'+
     '<button class="wk-star'+(wkIsRec(tr)?' on':'')+'" data-act="wk-rec" data-kind="track" data-id="'+tr.id+'" title="标记为本周推荐">'+
     (wkIsRec(tr)?'★':'☆')+'</button>';
  h+='</div>';

  h+='<div class="wk-tsum"><span class="ts">活跃 +'+actGot+' / '+actFull+'</span>'+
     (full?'<span class="tf">轨道已完成</span>':'')+'</div>';

  h+='<div class="wk-items">';
  tasks.forEach(function(t){
    const cur=getVal('weekly',viewWeek,sel,t.id,t.max);
    const ok=cur>=t.max, v=wkTaskAct(t.id);
    const planned=planHas('weekly',sel,t.id);
    h+='<div class="wk-item'+(ok?' done':'')+(wkIsRec(t)?' rec':'')+(planned?' planned':'')+'">';
    if(!wkEditing){
      h+='<button class="wk-plan'+(planned?' on':'')+'" data-act="plan-toggle" data-mode="weekly" data-role="'+esc(sel)+'" data-task="'+esc(t.id)+'" '+
         'title="'+(planned?'已加入「我的计划」（左侧提醒）；做完后再点取消，不影响打卡':'加入「我的计划」：左侧会提醒，不妨碍打卡')+'">'+(planned?'✓':'')+'</button>';
    }
    h+='<button class="wk-plus" data-act="wk-bump" data-id="'+t.id+'" title="点一次 +1，达到 '+t.max+' 次算完成">'+
       (ok?'✓':'+')+'</button>';
    h+='<div class="wk-imain">';
    if(wkEditing){
      h+='<input class="wk-in nm" data-act="wk-task-name" data-id="'+t.id+'" value="'+esc(t.name)+'">'+
         '<input class="wk-in al" data-act="wk-task-alias" data-id="'+t.id+'" placeholder="昵称" value="'+esc(t.alias||'')+'">'+
         '需要<input class="wk-in tiny" type="number" data-act="wk-task-max" data-id="'+t.id+'" value="'+t.max+'" min="1" max="99">'+
         '活跃<input class="wk-in tiny" type="number" data-act="wk-task-act" data-id="'+t.id+'" value="'+v+'" min="0" max="99999">'+
         '<button class="btn xs danger" data-act="wk-del-task" data-id="'+t.id+'">删</button>';
    }else{
      h+='<div class="wk-idesc">'+esc(t.name)+(t.alias?'<span class="al">（'+esc(t.alias)+'）</span>':'')+
         (t.desc?'<span class="ds">'+esc(t.desc)+'</span>':'')+'</div>';
      h+='<div class="wk-meta"><span class="wk-cnt">'+cur+' / '+t.max+'</span>'+
         '<span class="wk-av">+'+v+'</span>'+
         (planIsDigTask(t)?('<span class="wk-qing" title="背包里的清辉寻珍玉数量（读屏从包裹/仓库读取，也可在左侧「我的计划」里手填）">清辉寻珍玉 '+
           ((qing.bag!==''||qing.store!=='')?(qing.bag!==''&&qing.store!==''?('包裹 '+esc(qing.bag)+' · 仓库 '+esc(qing.store)):(qing.bag!==''?('包裹 '+esc(qing.bag)+' 个'):('仓库 '+esc(qing.store)+' 个'))):'未读取')+'</span>'):'')+'</div>';
    }
    h+='</div>';
    h+='<button class="wk-star sm'+(wkIsRec(t)?' on':'')+'" data-act="wk-rec" data-kind="task" data-id="'+t.id+'">'+
       (wkIsRec(t)?'★':'☆')+'</button>';
    h+='<div class="wk-pbar"><i style="width:'+(t.max?Math.min(100,Math.round(cur/t.max*100)):0)+'%"></i></div>';
    h+='</div>';
  });
  if(!tasks.length) h+='<div class="wk-noitem">还没有小项'+(wkEditing?'，点下面「＋小项」添加':'（点右上「编辑要务」添加）')+'</div>';
  if(wkEditing) h+='<div class="wk-add" data-act="wk-add-task" data-id="'+tr.id+'">＋ 小项</div>';
  h+='</div></div>';
  return h;
}

/* ---------- 收益合计 ---------- */
function wkIncomeHTML(sel){
  const inc=incomeOf(sel), cfg=dungeonCfg();
  const act=wkGoalAct(sel), bag=wkGoalBag(sel);
  let h='<div class="wk-income">';
  h+='<div class="wi-row"><span class="wl">活跃档位银两</span><span class="wv">'+moneyStr(inc.tier)+' 两</span>'+
     '<span class="ws">当前 '+act.got+'/'+act.target+'</span></div>';
  h+='<div class="wi-row"><span class="wl">'+esc(cfg.dropName||'银两袋')+'</span><span class="wv">'+
     moneyStr(inc.bagAmt)+' 两</span><span class="ws">'+bag.got+'/'+(bag.cap||'∞')+' × '+moneyStr(inc.per||0)+'</span></div>';
  h+='<div class="wi-row tot"><span class="wl">本周预期合计</span><span class="wv">'+moneyStr(inc.total)+' 两</span>'+
     '<span class="ws">'+cnyStr(inc.total)+'</span></div>';
  h+='<div class="wi-tip">两条线<b>互不阻塞</b>：活跃没满也可以继续刷袋子，袋子满了也可以继续凑活跃。'+
     '两个都到位就可以停手。</div>';
  h+='</div>';
  return h;
}