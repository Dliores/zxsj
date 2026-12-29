/* ui/follow.js —— 随动上下文条 / 滚动侧边看板 */
'use strict';

/* ===== 随动上下文：段头打标 → 滚动时更新顶部居中条与侧边看板 ===== */
function ctxAttrs(o){
  const g=k=>esc(o[k]==null?'':o[k]);
  /* roles=本组角色 id（逗号分隔），供底部随动条「整组全勾/全叉」使用 */
  return ' data-ctx="1" data-c-p="'+g('p')+'" data-c-s="'+g('s')+'" data-c-pl="'+g('pl')+'"'+
         ' data-c-sl="'+g('sl')+'" data-c-cnt="'+g('cnt')+'" data-c-pend="'+g('pend')+'" data-c-mc="'+g('mc')+'"'+
         ' data-c-end="'+(o.end||0)+'" data-c-roles="'+g('roles')+'"';
}
function mcShort(node){
  const i=mcInfo(node);
  if(i.endMs===null) return '';
  return i.expired?'00:00:00':i.clock;
}
let ctxEls=[];
function refreshCtx(){
  ctxEls=Array.prototype.slice.call(document.querySelectorAll('[data-ctx]'));
  updateFollowPanel();
}
function curCtx(){
  if(!ctxEls.length) return null;
  /* 判定线放在视口偏上位置：滚到哪一段，就以那一段为当前 */
  const line=Math.min(210,Math.max(120,window.innerHeight*0.34));
  let cur=null;
  for(let i=0;i<ctxEls.length;i++){
    if(ctxEls[i].getBoundingClientRect().top<=line) cur=ctxEls[i]; else break;
  }
  return cur||ctxEls[0];
}
function followState(){
  const c=curCtx();
  const t=(tasksCur().find(x=>x.id===taskId)||{});
  const s={mode:mode==='daily'?'日常':'周常', date:mode==='daily'?viewDate:viewWeek,
    task:t.name||'', group:taskGroup==='phone'?'按手机号':'按大区',
    p:'',s:'',pl:'',sl:'',cnt:'',pend:'',mc:'',end:0,roles:''};
  if(c){
    s.p=c.dataset.cP||''; s.s=c.dataset.cS||''; s.pl=c.dataset.cPl||'';
    s.sl=c.dataset.cSl||''; s.cnt=c.dataset.cCnt||''; s.pend=c.dataset.cPend||'';
    s.mc=c.dataset.cMc||''; s.end=+c.dataset.cEnd||0; s.roles=c.dataset.cRoles||'';
  }
  return s;
}
function updateFollowPanel(){
  const fb=document.getElementById('followBar'), fbot=document.getElementById('followBottom'), box=document.getElementById('followBox');
  if(!fb&&!fbot&&!box) return;
  if(tab==='edit'||tab==='screen'||tab==='multi'){ [fb,fbot].forEach(el=>{ if(el){ el.innerHTML=''; el.style.display='none'; } }); return; }
  const s=followState(), has=!!s.p;
  const y=window.scrollY||document.documentElement.scrollTop||0;
  /* 顶部条：简洁标识「当前大区 / 手机号」+ 分组切换，不再堆角色数/待补/月卡 */
  if(fb){
    fb.style.display=y<80?'none':'';
    let grp='';
    if(tab==='task'){
      grp='<span class="fb-grp">'+
        '<button class="'+(taskGroup==='phone'?'on':'')+'" data-act="task-group" data-v="phone">按手机号</button>'+
        '<button class="'+(taskGroup==='region'?'on':'')+'" data-act="task-group" data-v="region">按大区</button></span>';
      /* 与每排右侧标识框一致：按手机号分组标手机号，按大区分组标大区名 */
      fb.innerHTML='<span class="fb-k">'+(taskGroup==='phone'?'当前手机号':'当前大区')+'</span><span class="fb-v">'+
        (has?esc(s.p):'—')+'</span>'+grp;
    }else{
      const isGrp=detailBy==='group';
      grp='<span class="fb-grp">'+
        '<button class="'+(isGrp?'on':'')+'" data-act="detail-by" data-v="group">在线组</button>'+
        '<button class="'+(detailBy==='region'?'on':'')+'" data-act="detail-by" data-v="region">按大区</button>'+
        '<button class="'+(detailBy==='phone'?'on':'')+'" data-act="detail-by" data-v="phone">按手机号</button>'+
        '<button class="'+(detailBy==='all'?'on':'')+'" data-act="detail-by" data-v="all">多个大区</button></span>';
      fb.innerHTML='<span class="fb-k">'+(isGrp?'当前在线组':'当前大区')+'</span><span class="fb-v">'+
        (isGrp?('在线 '+multiSquad().length+' 个角色'):(has?esc(s.p)+(s.s?' / '+esc(s.s):''):'—'))+'</span>'+grp;
    }
  }
  /* 底部条：当前分组整块，一键「本组全勾 / 本组全叉」，不用逐个点格子 */
  if(fbot){
    fbot.style.display=y<80?'none':'';
    if(tab==='task'){
      const ids=s.roles||'';
      fbot.innerHTML='<span class="fb-k">整组操作</span><span class="fb-v">'+
        (has?esc(s.p)+(s.s?' · '+esc(s.s):''):'—')+'</span>'+
        (s.cnt?'<span>'+esc(s.cnt)+' 角色</span>':'')+
        '<button class="act-done" data-act="group-all" data-v="done" data-roles="'+esc(ids)+'" title="本组全部角色，当前任务标为已完成">本组全勾 ✓</button>'+
        '<button class="act-clear" data-act="group-all" data-v="clear" data-roles="'+esc(ids)+'" title="本组全部角色，当前任务标为未完成">本组全叉 ✗</button>';
    }else if(tab==='role'&&overviewMode==='excel'){
      fbot.innerHTML='<span class="fb-k">表</span><span class="fb-grp">'+
        '<button class="'+(ovSheet==='all'?'on':'')+'" data-act="ov-sheet" data-v="all">总表</button>'+
        '<button class="'+(ovSheet==='daily'?'on':'')+'" data-act="ov-sheet" data-v="daily">日常表</button>'+
        '<button class="'+(ovSheet==='weekly'?'on':'')+'" data-act="ov-sheet" data-v="weekly">周常表</button></span>';
    }else{
      fbot.innerHTML='<span class="fb-k">任务范围</span><span class="fb-grp">'+
        '<button class="'+(detailSpan==='all'?'on':'')+'" data-act="detail-span" data-v="all">全部</button>'+
        '<button class="'+(detailSpan==='daily'?'on':'')+'" data-act="detail-span" data-v="daily">日常</button>'+
        '<button class="'+(detailSpan==='weekly'?'on':'')+'" data-act="detail-span" data-v="weekly">周常</button>'+
        '<button class="'+(detailSpan==='res'?'on':'')+'" data-act="detail-span" data-v="res">资源</button></span>';
    }
  }
  if(box){
    let h='<div class="fb-hd">随动看板 · 当前位置</div>';
    if(tab==='task'){
      h+='<div class="fb-main">'+esc(s.mode)+' · '+esc(s.task||'未选任务')+'</div>'+
         '<div class="fb-sub">'+esc(s.date)+' · '+esc(s.group)+'</div>';
    }else{
      h+='<div class="fb-main">'+esc(has?(s.p+(s.s?' / '+s.s:'')):'角色总览')+'</div>'+
         '<div class="fb-sub">'+esc(detailBy==='all'?'一次看多个大区':(detailBy==='phone'?'按手机号':'按大区'))+'</div>';
    }
    if(has){
      h+='<div class="fb-sub" style="margin-top:6px">'+
        (s.sl?esc(s.sl)+'：<b>'+esc(s.s)+'</b><br>':'')+
        (s.pl?esc(s.pl)+'：<b>'+esc(s.p)+'</b><br>':'')+
        (s.cnt?esc(s.cnt)+' 角色':'')+(s.pend?' · 待补 <b>'+esc(s.pend)+'</b>':'')+
        (s.end?('<br>月卡 '+clockOf(s.end)):(s.mc?('<br>月卡 '+esc(s.mc)):''))+'</div>';
    }else h+='<div class="fb-sub sp-hint">往下滚动，这里会跟着显示当前大区 / 手机号</div>';
    box.innerHTML=h;
  }
}
