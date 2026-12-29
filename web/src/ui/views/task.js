/* ui/views/task.js —— 「打卡」页渲染：格子 / 活跃条 / 节点体 */
'use strict';

function priorityTipHTML(roleId){
  const p=priorityStat(roleId,viewWeek);
  if(!p) return '';
  return '优先任务 '+p.done+' / '+p.total+'（'+p.pct+'%）· 给活跃 '+p.act+(p.actFull?' / '+p.actFull:'')+'　';
}
function actTip(c){
  const w=weekAct(c.id,viewWeek), d=dayAct(c.id,viewDate);
  return esc(c.name+(c.uid?' · UID '+c.uid:''))+
    '｜'+priorityTipHTML(c.id)+
    '周活跃 '+w.total+' / '+w.target+(w.gap?'（差 '+w.gap+'）':'（已达标 ✓）')+
    '｜今日活跃 '+d.got+'｜左键打勾完成，右键撤销';
}
function cellHTML(c,max,k,locked){
  const v=getVal(mode,k,c.id,taskId,max), ok=v>=max;
  const cls=ok?'ok':(v>0?'part':'miss');
  const st=ok?'✓':(v>0?(v+'/'+max):(max>1?'0/'+max:'✗'));
  if(onlyPending && ok) return '';
  const jb=c.job?'<span class="job-badge">'+esc(c.job)+'</span>':'';
  if(locked) return '<div class="role ov-locked" title="月卡已到期，不能打卡；请到编辑页续费或打入冷宫">'+
           '<span>'+jb+'<span class="nm">'+esc(c.name)+'</span>'+(c.uid?'<span class="uid">UID '+esc(c.uid)+'</span>':'')+'</span>'+
           '<span class="st '+cls+'">'+st+' · 停</span></div>';
  /* 次数类（如风云箱子 0/3）：给显式 − / + 按钮，点哪格都能直接选 0~max */
  const step=max>1
    ? '<span class="cell-step">'+
      '<button type="button" data-act="cell-step" data-role="'+c.id+'" data-d="-1" title="减 1">−</button>'+
      '<button type="button" data-act="cell-step" data-role="'+c.id+'" data-d="1" title="加 1">+</button></span>'
    : '';
  return '<div class="role'+(max>1?' role-step':'')+'" data-act="cell" data-role="'+c.id+'" title="'+actTip(c)+'">'+
           '<span>'+jb+'<span class="nm">'+esc(c.name)+'</span>'+(c.uid?'<span class="uid">UID '+esc(c.uid)+'</span>':'')+'</span>'+
           '<span class="st '+cls+'">'+st+'</span>'+step+'</div>';
}
/* 角色格子后面的活跃条：显示该节点每个角色的周活跃 / 差额 */
function actStripHTML(node,rs){
  if(!rs) rs=realRoles(node);
  if(!rs.length) return '';
  let chips=rs.map(c=>{
    const w=weekAct(c.id,viewWeek), ok=w.gap<=0;
    return '<span class="act-chip '+(ok?'ok':'miss')+'" title="'+actTip(c)+'">'+
           (c.job?'<span class="job-badge">'+esc(c.job)+'</span>':'')+
           esc(c.name)+' <b>'+w.total+'</b>/'+w.target+(ok?' ✓':' · 差'+w.gap)+'</span>';
  }).join('');
  return '<div class="act-strip"><span class="act-strip-hd">周活跃</span>'+chips+'</div>';
}
function addRoleBtn(nodeId){
  return '<button class="role-add dbl" data-dbl="add-role" data-node="'+nodeId+'" title="点击添加角色（昵称 + 可选 UID）">＋ 添加角色</button>';
}

/* 每排 4 个角色格 + 右侧第 5 个标识框：标识框跟着这一排一起上下滚 */
function roleGridHTML(cellArr,label,ctx){
  if(!cellArr.length) return '';
  let h='<div class="role-grid">';
  for(let i=0;i<cellArr.length;i+=4){
    h+='<div class="role-row">'+cellArr.slice(i,i+4).join('');
    if(label) h+='<div class="row-tag"'+ctxAttrs(ctx||{})+' title="本排所属：'+esc(label)+'">'+esc(label)+'</div>';
    h+='</div>';
  }
  return h+'</div>';
}
/* 打卡视图：递归渲染节点（角色格子 + 下级合区折叠） */
function nodeTaskBody(node,k,max,label,ctx){
  if(roleQueryActive() && !nodeHasMatch(node)) return '';
  const locked=mcInfo(node).locked;
  const rs=visibleRoles(node);
  const cellArr=rs.map(c=>cellHTML(c,max,k,locked));
  if(!onlyPending&&!locked&&(!roleQueryActive()||rs.length)) cellArr.push(addRoleBtn(node.id));
  let subsHTML='';
  sortNodes(node.children).filter(ch=>!nodeCold(ch)&&(!roleQueryActive()||nodeHasMatch(ch))).forEach(ch=>{
    const vrs=visibleRoles(ch);
    const open=openNodes.has(ch.id)||roleQueryActive(), cp=pendingOf(vrs,k);
    const body=open?'<div class="sub-body">'+nodeTaskBody(ch,k,max,label,ctx)+'</div>':'';
    subsHTML+='<div class="sub-box"><div class="sub-hd" data-act="toggle-node" data-node="'+ch.id+'" title="点击展开/折叠">'+
      '<span class="tw">'+(open?'▾':'▸')+'</span><span class="nm">'+esc(ch.name)+'</span>'+
      '<span class="cnt">'+vrs.length+' 角色'+(cp?' · <b>'+cp+' 待补</b>':'')+(ch.children.length?' · '+ch.children.length+' 下级':'')+'</span>'+mcBadge(ch)+
      '</div>'+(openMcNode&&openMcNode===ch.id?mcBadgeEditHTML(ch):'')+body+'</div>';
  });
  return roleGridHTML(cellArr,label,ctx)+
         actStripHTML(node,rs)+
         (subsHTML?'<div class="subs-wrap">'+subsHTML+'</div>':'');
}
function taskViewHTML(){
  const ts=tasksCur();
  if(!taskId || !ts.some(t=>t.id===taskId)) taskId=ts.length?ts[0].id:'';
  const cur=ts.find(t=>t.id===taskId), max=cur?cur.max:1, k=curKey();
  const navHTML= mode==='daily'
    ? '<div class="zx-nav"><button data-act="prev">‹</button><span class="d">'+viewDate+'<small>'+weekdayCN(viewDate)+'</small></span><button data-act="next">›</button><button class="zx-btn" data-act="today">今天</button></div>'
    : '<div class="zx-nav"><button data-act="prev">‹</button><span class="d">'+viewWeek+'<small>本周起（周三）</small></span><button data-act="next">›</button><button class="zx-btn" data-act="today">本周</button></div>';
  let h=modeSwitchHTML();
  /* 分组切换：按手机号（现状，下面挂几个大区）/ 按大区（下面挂几个手机号） */
  h+='<div class="zx-toolbar" style="padding:8px 12px;margin-bottom:10px">'+
      '<label>分组</label>'+
      '<button class="zx-btn '+(taskGroup==='phone'?'on':'')+'" data-act="task-group" data-v="phone">按手机号（手机号下几个大区）</button>'+
      '<button class="zx-btn '+(taskGroup==='region'?'on':'')+'" data-act="task-group" data-v="region">按大区（大区下几个手机号）</button>'+
    '</div>';
  h+='<div class="zx-toolbar">'+
      '<label>任务</label><select id="taskSel">'+ts.map(t=>'<option value="'+t.id+'" '+(t.id===taskId?'selected':'')+'>'+esc(t.name)+'（'+t.max+'）</option>').join('')+'</select>'+
      navHTML+'<span class="zx-spacer"></span>'+
      '<button class="zx-btn gold" data-act="all-done">全部标完成</button>'+
      '<button class="zx-btn '+(onlyPending?'on':'')+'" data-act="only-pending">只看待补</button>'+
      '<button class="zx-btn '+(onlyIncomplete?'on':'')+'" data-act="only-incomplete" title="整组全完成的分组直接隐藏">只看未完成</button>'+
    '</div>';
  if(roleQueryActive()){
    const hit=allRoles().filter(x=>roleMatch(x.role)).length;
    h+='<div class="zx-note">查找「'+esc(roleQuery.trim())+'」：命中 <b>'+hit+'</b> 个角色（昵称或 UID）· <button class="zx-link" data-act="role-search-clear">清除查找</button></div>';
  }
  if(!cur){ h+='<div class="zx-note">任务清单为空，请到「编辑」添加。</div>'; return h; }
  /* 宽屏时月卡提醒已移到左侧随动面板，窄屏保留在主页面 */
  h+=mcReminderHTML();
  let blocks='';
  if(taskGroup==='phone'){
    /* 现状：手机号 →（下面几个大区） */
    data.accounts.forEach(a=>{
      let regHTML='';
      const accRoleList=allRoles().filter(x=>x.acc.id===a.id&&roleMatch(x.role));
      const accRoles=accRoleList.length;
      sortNodes(a.regions).filter(r=>!nodeCold(r)&&(!roleQueryActive()||nodeHasMatch(r))&&!(onlyIncomplete&&groupDone(r,k,max))).forEach(r=>{
        const vr=visibleRoles(r), pend=pendingOf(vr,k);
        const rc={p:a.name,s:r.name,pl:'手机号',sl:'大区',cnt:vr.length,pend:pend,
          mc:mcShort(r),end:mcEndMs(mcOf(r))||0,roles:vr.map(c=>c.id).join(',')};
        regHTML+='<div class="reg-box"><div class="reg-hd"'+ctxAttrs(rc)+'>'+esc(r.name)+'<span class="cnt">'+vr.length+' 角色'+
          (pend?' · <b>'+pend+' 待补</b>':'')+(r.children.length?' · '+r.children.length+' 合区':'')+'</span>'+mcBadge(r)+'</div>'+
          nodeTaskBody(r,k,max,a.name,rc)+'</div>';
        if(openMcNode&&openMcNode===r.id) regHTML+=mcBadgeEditHTML(r);
      });
      if(!regHTML) return;
      blocks+='<div class="acc-block"><div class="acc-hd"'+ctxAttrs({p:a.name,s:'',pl:'手机号',sl:'',cnt:accRoles,roles:accRoleList.map(x=>x.role.id).join(',')})+'>'+
        esc(a.name)+'<span class="tag">'+a.regions.length+' 大区</span></div>'+regHTML+'</div>';
    });
  }else{
    /* 按大区：大区 →（下面几个手机号，各自这个大区的角色格子） */
    const byName={};
    data.accounts.forEach(a=>a.regions.filter(r=>!nodeCold(r)&&(!roleQueryActive()||nodeHasMatch(r))&&!(onlyIncomplete&&groupDone(r,k,max))).forEach(r=>{
      (byName[r.name]||(byName[r.name]=[])).push({a:a,node:r});
    }));
    Object.keys(byName).sort((x,y)=>{
      const ox=Math.min.apply(null,byName[x].map(z=>ordOf(z.node))), oy=Math.min.apply(null,byName[y].map(z=>ordOf(z.node)));
      return ox-oy||x.localeCompare(y,'zh',{numeric:true});
    }).forEach(rname=>{
      const list=byName[rname];
      let inner='';
      const total=list.reduce((n,x)=>n+visibleRoles(x.node).length,0);
      const regionRoleIds=list.reduce((arr,x)=>arr.concat(visibleRoles(x.node).map(c=>c.id)),[]);
      list.forEach(x=>{
        const vr=visibleRoles(x.node), pend=pendingOf(vr,k);
        const rc={p:rname,s:x.a.name,pl:'大区',sl:'手机号',cnt:vr.length,pend:pend,
          mc:mcShort(x.node),end:mcEndMs(mcOf(x.node))||0,roles:vr.map(c=>c.id).join(',')};
        inner+='<div class="reg-box" style="margin-left:0"><div class="reg-hd"'+ctxAttrs(rc)+'>'+esc(x.a.name)+'<span class="cnt">'+vr.length+' 角色'+
          (pend?' · <b>'+pend+' 待补</b>':'')+(x.node.children.length?' · '+x.node.children.length+' 合区':'')+'</span>'+mcBadge(x.node)+'</div>'+
          nodeTaskBody(x.node,k,max,rname,rc)+'</div>';
        if(openMcNode&&openMcNode===x.node.id) inner+=mcBadgeEditHTML(x.node);
      });
      blocks+='<div class="acc-block"><div class="acc-hd"'+ctxAttrs({p:rname,s:'',pl:'大区',sl:'',cnt:total,roles:regionRoleIds.join(',')})+'>'+
        esc(rname)+'<span class="tag">'+list.length+' 手机号</span></div>'+inner+'</div>';
    });
  }
  if(!blocks) blocks='<div class="zx-note">'+(onlyIncomplete?'当前任务没有未完成的分组。':(onlyPending?'当前任务没有待补角色。':'还没有账号/角色，请到「编辑」添加。'))+'</div>';
  h+=blocks;
  h+='<div class="zx-note">默认全<b>未完成</b>，做完一个左键打一个勾（次数类左键 +1、右键 −1）。每日 8 点 / 周三 8 点重置后自动回到未完成，方便筛出没做的号重点盯。合区默认折叠，点标题展开；<b>每一级合区都能继续展开</b>并加角色、加下级合区。当前任务：<b>'+esc(cur.name)+'</b></div>';
  return h;
}

