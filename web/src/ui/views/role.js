/* ui/views/role.js —— 「角色总览」：明细视图（在线组 / 按大区 / 按手机号 / 多区）/ 组状态总览 / 任务前计划 □ */
'use strict';

/* 背包 → 资源代币页的固定记录项（按游戏内「包裹 → 资源代币」顺序；第二个值是默认上限，仅作占位提示） */
const BAG_CAP_ITEMS=[
  ['无常玄铁袋',40],['月露凝珠袋',100],['每周银两袋',10],['玄冥石',200],
  ['冥沼魂晶',6000],['机巧囊·一·限',92],['机巧囊·二·限',4]
];
const BAG_COIN_ITEMS=['帮贡','试龙玉','云赏点','净魔玉','通仙令','仙园币','武勋币','九霄令牌','游仙玉','璇玑令','神通钱','金魂晶'];
const BAG_MONEY_ITEMS=['银两','诛仙古玉'];   /* 包裹最下角货币栏（银两 + 古玉） */
const BAG_ITEM_ITEMS=['清辉寻珍玉'];          /* 背包可叠物品堆叠数（物品提示框里的「包裹/仓库」） */

function viewSwitchHTML(){
  return '<div class="ov-switch">'+
    '<button class="'+(overviewMode==='detail'?'on':'')+'" data-act="ov-view" data-v="detail">明细视图（在线组 / 按大区 / 按手机号）</button>'+
    '<button class="'+(overviewMode==='excel'?'on':'')+'" data-act="ov-view" data-v="excel">Excel 总览表（全部角色）</button>'+
  '</div>';
}
/* 资源（背包）卡片：每角色独立记录，存 role.bag = {cap:{品名:{got,max}}, coin:{代币名:数值}} */
function bagCardHTML(x){
  const b=x.role.bag||{}, cap=b.cap||{}, coin=b.coin||{}, money=b.money||{}, item=b.item||{}, rid=esc(x.role.id);
  let h='<div class="rk res-card"><div class="t">资源 · 背包</div>'+
    '<div class="p">按游戏「包裹 → 资源代币」页填写，改完自动保存 · 上限/代币留空按未记录</div>';
  h+='<div class="res-sec"><span>资源获取上限</span><em>已获取 / 上限</em></div><div class="res-cap-list">';
  BAG_CAP_ITEMS.forEach(it=>{
    const nm=it[0], o=cap[nm]||{};
    h+='<div class="res-row"><span class="lbl">'+esc(nm)+'</span><span class="res-pair">'+
      '<input type="number" min="0" inputmode="numeric" data-edit="res-cap" data-rid="'+rid+'" data-nm="'+esc(nm)+'" data-k="got" value="'+esc(o.got==null?'':o.got)+'" placeholder="0">'+
      '<em>/</em>'+
      '<input type="number" min="0" inputmode="numeric" data-edit="res-cap" data-rid="'+rid+'" data-nm="'+esc(nm)+'" data-k="max" value="'+esc(o.max==null?'':o.max)+'" placeholder="'+it[1]+'">'+
      '</span></div>';
  });
  h+='</div><div class="res-sec"><span>代币</span><em>可填数字或「18.89万」</em></div><div class="res-coin-grid">';
  BAG_COIN_ITEMS.forEach(nm=>{
    const val=coin[nm]==null?'':coin[nm];
    h+='<label class="res-coin"><span>'+esc(nm)+'</span>'+
      '<input type="text" inputmode="decimal" data-edit="res-coin" data-rid="'+rid+'" data-nm="'+esc(nm)+'" value="'+esc(val)+'" placeholder="0"></label>';
  });
  h+='</div><div class="res-sec"><span>货币</span><em>包裹最下角</em></div><div class="res-coin-grid">';
  BAG_MONEY_ITEMS.forEach(nm=>{
    const val=money[nm]==null?'':money[nm];
    h+='<label class="res-coin"><span>'+esc(nm)+'</span>'+
      '<input type="text" inputmode="decimal" data-edit="res-money" data-rid="'+rid+'" data-nm="'+esc(nm)+'" value="'+esc(val)+'" placeholder="0"></label>';
  });
  h+='</div><div class="res-sec"><span>背包物品</span><em>包裹 / 仓库</em></div><div class="res-cap-list">';
  BAG_ITEM_ITEMS.forEach(nm=>{
    const o=item[nm]||{};
    h+='<div class="res-row"><span class="lbl">'+esc(nm)+'</span><span class="res-pair">'+
      '<input type="number" min="0" inputmode="numeric" data-edit="res-item" data-rid="'+rid+'" data-nm="'+esc(nm)+'" data-k="bag" value="'+esc(o.bag==null?'':o.bag)+'" placeholder="0">'+
      '<em>/</em>'+
      '<input type="number" min="0" inputmode="numeric" data-edit="res-item" data-rid="'+rid+'" data-nm="'+esc(nm)+'" data-k="store" value="'+esc(o.store==null?'':o.store)+'" placeholder="0">'+
      '</span></div>';
  });
  h+='</div></div>';
  return h;
}
/* 明细视图：按大区 或 手机号 分组，一次只显示一组内的全部角色 */
function detailRoleHTML(x,seg,hit){
  const w=weekAct(x.role.id,viewWeek), d=dayAct(x.role.id,viewDate);
  const pct=Math.min(100,Math.round(w.total/(w.target||1)*100));
  const tiers=(actCfg().tiers||[]).slice().sort((a,b)=>(+a.at||0)-(+b.at||0));
  const tierHTML=tiers.length?'<div class="sub" style="margin-top:6px">梯度奖励：'+tiers.map(t=>{
      const hit=w.total>=(+t.at||0);
      return '<span class="tier-chip '+(hit?'hit':'')+'" title="'+moneyStr(t.val)+'">'+(hit?'✓ ':'')+esc(t.name||'')+'（'+t.at+' · '+moneyStr(t.val)+'）</span>';
    }).join('')+'</div>':'';
  const locked=mcInfo(x.node).locked;
  const span=detailSpan;
  const hdStat=span==='res'?w.total:(span==='all'?w.total:(span==='daily'?spanStat(x.role.id,viewWeek,'daily').act:spanStat(x.role.id,viewWeek,'weekly').act));
  /* 卡片头只留角色名+UID+活跃；手机号/大区/月卡移到分段标题上 */
  /* 每张卡片打随动标记：滚动到哪张卡，侧边就显示它属于哪个大区、哪个手机号 */
  const isPhone=detailBy==='phone';
  const cp=isPhone?(x.acc?x.acc.name:''):(x.root?x.root.name:'');
  const cs=isPhone?(x.root?x.root.name:''):(x.acc?x.acc.name:'');
  /* 卡片沿用所在段的总角色数/待补数，避免随动看板把「2 角色」显示成「1 角色」 */
  const cctx=ctxAttrs({p:cp,s:cs,pl:isPhone?'手机号':'大区',sl:isPhone?'大区':'手机号',
    cnt:seg?seg.items.length:1,pend:seg?pendingOf(seg.items.map(y=>y.role),curKey()):0,
    mc:mcShort(x.node),end:mcEndMs(mcOf(x.node))||0});
  const regionFull=(x.root?x.root.name:'')+(x.node!==x.root?(' · '+x.node.name):'');
  /* 最近一次读屏识别写入时间（data.zxMeta.roles）：提示这张卡的进度是什么时候由读屏自动/手动写入的 */
  const zmeta=((data.zxMeta&&data.zxMeta.roles&&data.zxMeta.roles[x.role.id])||null);
  let zchip='';
  if(zmeta&&zmeta.at){
    const zd=new Date(+zmeta.at), zp=n=>String(n).padStart(2,'0');
    const zt=zp(zd.getMonth()+1)+'-'+zp(zd.getDate())+' '+zp(zd.getHours())+':'+zp(zd.getMinutes());
    zchip=' <small class="dr-zxmeta" title="最近一次读屏识别写入：'+(zmeta.src==='auto'?'自动填入':'手动填入')+' · '+esc(String(zmeta.n||0))+' 项">读屏 '+esc(zt)+'</small>';
  }
  let h='<div class="detail-role'+(hit?' hit':'')+'"'+cctx+'><div class="detail-role-hd">'+
    (regionFull?'<span class="dr-region" title="'+esc(regionFull)+'">'+esc(regionFull)+'</span>':'')+
    (x.role.job?'<span class="job-badge">'+esc(x.role.job)+'</span>':'')+esc(x.role.name)+
    (x.role.uid?' <small>UID '+esc(x.role.uid)+'</small>':'')+
    ' <small class="dr-id" title="角色 ID（可复制到快速查找）">ID '+esc(x.role.id)+'</small>'+zchip+
    '<small>'+(span==='all'||span==='res'?'周活跃':(span==='daily'?'日常活跃':'周常活跃'))+' '+hdStat+'</small>'+'</div>';
  h+='<div class="act-card">';
  const p=priorityStat(x.role.id,viewWeek);
  if(p){
    h+='<div class="hd" style="color:var(--gold)">优先任务 <b>'+p.done+'</b> / '+p.total+'（'+p.pct+'%）<em>给活跃 '+p.act+(p.actFull?' / '+p.actFull:'')+'</em></div>'+
       '<div class="bar"><i style="width:'+p.pct+'%;background:var(--gold)"></i></div>';
  }
  if(span==='all'||span==='res'){
    /* 总活跃（或资源视图也保留周活跃总览）：周活跃总览 + 日常/周常/今日细分 */
    h+='<div class="hd">周活跃 <b>'+w.total+'</b> / '+w.target+
       '<em>'+(w.gap?'还差 '+w.gap:'已达标 ✓')+'</em></div>'+
       '<div class="bar"><i style="width:'+pct+'%"></i></div>'+
       '<div class="sub">日常活跃 <b>'+w.dGot+'</b>（满 '+w.dFull+'）· 周常活跃 <b>'+w.wGot+'</b>（满 '+w.wFull+'）· 今日活跃 <b>'+d.got+'</b></div>'+
       tierHTML;
  }else{
    /* 只看日常 / 只看周常：只显示对应范围，不混另一类 */
    const s=spanStat(x.role.id,viewWeek,span);
    const label=span==='daily'?'日常':'周常';
    h+='<div class="hd">'+label+'完成 <b>'+s.done+'</b> / '+s.total+' 次'+
       '<em>'+(s.done>=s.total?'已满 ✓':('还差 '+(s.total-s.done)))+'</em></div>'+
       '<div class="bar"><i style="width:'+s.pct+'%"></i></div>'+
       '<div class="sub">'+label+'活跃 <b>'+s.act+'</b> / '+s.full+
       (span==='daily'?(' · 今日活跃 <b>'+d.got+'</b>'):'')+'</div>';
  }
  h+='</div>';
  /* 卡片内任务范围切换（周活跃卡与日常/周常卡之间）：全部 / 日常 / 周常 / 资源 就地切换，
     不用再滑回页面顶部找「任务」那一排按钮；与顶部按钮共用 detailSpan 状态 */
  h+='<div class="detail-span-bar">'+
    [['all','全部'],['daily','日常'],['weekly','周常'],['res','资源']].map(function(it){
      return '<button type="button" class="detail-span-btn'+(span===it[0]?' on':'')+'" data-act="detail-span" data-v="'+it[0]+'"'+
        (it[0]==='res'?' title="切换到背包资源（资源获取上限 / 代币 / 包裹物品）"':'')+'>'+it[1]+'</button>';
    }).join('')+'</div>';
  const mk=(m,title)=>{
    const k=m==='daily'?viewDate:viewWeek;
    const tasks=data.tasks[m]||[];
    let rows=tasks.map(t=>{
      const v=getVal(m,k,x.role.id,t.id,t.max), ok=v>=t.max;
      const planned=planHas(m,x.role.id,t.id);
      const attr=locked?'':' data-act="cell" data-role="'+x.role.id+'" data-mode="'+m+'" data-task="'+t.id+'"';
      return '<div class="row'+(planned?' planned':'')+'"'+attr+' title="'+(locked?'月卡已到期，不能打卡':'点击切换完成度（左键 +1，右键 -1）')+'">'+
        '<button type="button" class="plan-cb'+(planned?' on':'')+'" data-act="plan-toggle" data-mode="'+m+'" data-role="'+esc(x.role.id)+'" data-task="'+esc(t.id)+'" '+
        'title="'+(planned?'已加入计划（左侧提醒）；做完后再点一下取消':'加入「我的计划」，左侧会提醒；不影响打卡')+'">'+(planned?'✓':'')+'</button>'+
        '<span class="lbl">'+esc(t.name)+'</span><span class="val '+(ok?'':'miss')+'">'+(ok?'✓':(v+' / '+t.max))+'</span></div>';
    }).join('');
    if(!rows) rows='<div class="row"><span class="lbl">(无任务)</span></div>';
    return '<div class="rk"><div class="t">'+title+'</div><div class="p">'+k+'</div>'+rows+'</div>';
  };
  if(span==='res'){
    /* 资源视图：按「包裹 → 资源代币」页记录资源获取上限（已获取/上限）与代币数量，改动自动保存 */
    h+='<div class="rk-grid">'+bagCardHTML(x)+'</div></div>';
    return h;
  }
  let grid='';
  if(detailSpan!=='weekly') grid+=mk('daily','日常');
  if(detailSpan!=='daily') grid+=mk('weekly','周常');
  h+='<div class="rk-grid">'+grid+'</div></div>';
  return h;
}
function detailGroups(list){
  const map={};
  (list||allRoles()).forEach(x=>{
    /* 按大区用主大区（root）分组，合区角色并入主区；按手机号用账号 */
    const key=detailBy==='region'?x.root.name:x.acc.id;
    const name=detailBy==='region'?x.root.name:x.acc.name;
    (map[key]||(map[key]={name:name,items:[],ord:detailBy==='region'?ordOf(x.root):0})).items.push(x);
  });
  return Object.keys(map).sort((a,b)=>map[a].ord-map[b].ord||map[a].name.localeCompare(map[b].name,'zh',{numeric:true})).map(k=>map[k]);
}
/* 一组内按「手机号」或「大区」分段，段头带月卡信息 */
function detailSegments(items){
  const by=detailBy==='region'?'acc':'region';
  const map={};
  items.forEach(x=>{
    const key=by==='acc'?x.acc.id:(x.root?x.root.id:x.node.id);
    if(!map[key]) map[key]={key:key,label:by==='acc'?x.acc.name:(x.root?x.root.name:x.node.name),node:by==='acc'?(x.root||x.node):(x.root||x.node),items:[]};
    map[key].items.push(x);
  });
  return Object.keys(map).map(k=>map[k]);
}
function segHeadHTML(seg){
  const i=mcInfo(seg.node);
  /* 按大区分组时段是「手机号」，前面补上大区名，让人看清属于哪个大区 */
  const first=seg.items[0]||{};
  const regionName=(detailBy!=='phone'&&first.root)?first.root.name:'';
  const label=regionName?('<b>'+esc(regionName)+'</b> · '+esc(seg.label)):esc(seg.label);
  let mc=mcBadge(seg.node);   /* 徽标统一可点开就地编辑 */
  /* 随动标记：按手机号看时 p=手机号/s=大区；按大区看时 p=大区/s=手机号 */
  const isPhone=detailBy==='phone';
  const p=isPhone?(first.acc?first.acc.name:''):(first.root?first.root.name:'');
  /* 一次看多个大区时，段头只是大区本身，手机号由下面每张角色卡片随动显示 */
  const s=detailBy==='all'?'':seg.label;
  const ctx=ctxAttrs({p:p,s:s,pl:isPhone?'手机号':'大区',sl:(isPhone||detailBy==='all')?'':'手机号',
    cnt:seg.items.length,pend:pendingOf(seg.items.map(x=>x.role),curKey()),mc:mcShort(seg.node),end:mcEndMs(mcOf(seg.node))||0});
  let h='<div class="detail-seg"'+ctx+'><span>'+label+'</span>'+mc+'<small>'+seg.items.length+' 角色</small></div>';
  if(openMcNode&&openMcNode===seg.node.id) h+=mcBadgeEditHTML(seg.node);
  return h;
}
function roleViewHTML(){
  let h=viewSwitchHTML()+incomeBarHTML();
  if(overviewMode==='excel') return h+excelOverviewHTML();
  h+=modeSwitchHTML();
  const roles=allRoles();
  if(!roles.length) return h+'<div class="zx-note">还没有角色，请到「编辑」添加真实昵称的角色。</div>';
  /* 快速查找输入框固定在右侧面板（side.js 的 ovSearchBoxHTML），这里只显示命中结果 */
  if(ovQueryActive()){
    const hits=roles.filter(ovMatch);
    h+='<div class="zx-note ov-hit-note">快速查找「'+esc(ovQuery.trim())+'」：命中 <b>'+hits.length+'</b> 个角色 · <button class="zx-link" data-act="ov-search-clear">清除查找</button></div>';
    if(!hits.length) return h+'<div class="zx-note">没有匹配「'+esc(ovQuery.trim())+'」的角色（支持角色 ID / UID / 昵称 / 手机号）。</div>';
    /* 命中角色铺开显示：按大区 → 手机号分段，卡片高亮 */
    const byRegion={};
    hits.forEach(x=>{
      const k=x.root?x.root.name:x.node.name;
      (byRegion[k]||(byRegion[k]={name:k,items:[],ord:ordOf(x.root)})).items.push(x);
    });
    Object.keys(byRegion).sort((a,b)=>byRegion[a].ord-byRegion[b].ord).forEach(k=>{
      const g=byRegion[k];
      h+='<div class="detail-group-title"'+ctxAttrs({p:g.name,s:'',pl:'大区',sl:'',cnt:g.items.length})+
         '>'+esc(g.name)+' <small>'+g.items.length+' 角色</small></div>';
      const byAcc={};
      g.items.forEach(x=>{
        (byAcc[x.acc.id]||(byAcc[x.acc.id]={key:x.acc.id,label:x.acc.name,node:x.root||x.node,items:[]})).items.push(x);
      });
      Object.keys(byAcc).forEach(ak=>{
        const seg=byAcc[ak];
        h+=segHeadHTML(seg);
        h+='<div class="detail-list">'+seg.items.map(x=>detailRoleHTML(x,seg,true)).join('')+'</div>';
      });
    });
    return h;
  }
  const groups=detailGroups();
  if(detailBy!=='group'){
    if(!detailGroup || !groups.some(g=>(detailBy==='region'?g.name:g.items[0].acc.id)===detailGroup))
      detailGroup=(detailBy==='region'?groups[0].name:groups[0].items[0].acc.id);
  }
  h+='<div class="zx-toolbar"><label>分组</label>'+
      '<button class="zx-btn '+(detailBy==='group'?'on':'')+'" data-act="detail-by" data-v="group" title="用多开页同款选人方式勾选在线角色，汇总这一组的状态">在线组（自选）</button>'+
      '<button class="zx-btn '+(detailBy==='region'?'on':'')+'" data-act="detail-by" data-v="region">按大区</button>'+
      '<button class="zx-btn '+(detailBy==='phone'?'on':'')+'" data-act="detail-by" data-v="phone">按手机号</button>'+
      '<button class="zx-btn '+(detailBy==='all'?'on':'')+'" data-act="detail-by" data-v="all">一次看多个大区</button>';
  if(detailBy==='region'||detailBy==='phone'){
    h+='<select id="detailSel">'+groups.map(g=>{
      const v=detailBy==='region'?g.name:g.items[0].acc.id;
      return '<option value="'+esc(v)+'" '+(v===detailGroup?'selected':'')+'>'+esc(g.name)+'（'+g.items.length+' 角色）</option>';
    }).join('')+'</select>';
  }
  h+='</div>';
  /* 日常 / 周常 / 全部 三项切换（只影响明细卡片显示的任务行） */
  h+='<div class="zx-toolbar"><label>任务</label>'+
      '<button class="zx-btn '+(detailSpan==='all'?'on':'')+'" data-act="detail-span" data-v="all">全部</button>'+
      '<button class="zx-btn '+(detailSpan==='daily'?'on':'')+'" data-act="detail-span" data-v="daily">只看日常</button>'+
      '<button class="zx-btn '+(detailSpan==='weekly'?'on':'')+'" data-act="detail-span" data-v="weekly">只看周常</button>'+
      '<button class="zx-btn '+(detailSpan==='res'?'on':'')+'" data-act="detail-span" data-v="res" title="切换到背包资源（准备录入背包里的东西）">资源</button></div>';
  if(detailBy==='group') return h+ovGroupViewHTML();
  h+='<div class="zx-note">当前：'+esc(detailBy==='region'?'按大区':(detailBy==='phone'?'按手机号':'一次看多个大区'))+
     (detailBy!=='all'?' / <b>'+esc((groups.find(g=>(detailBy==='region'?g.name:g.items[0].acc.id)===detailGroup)||{name:''}).name)+'</b>':'')+
     ' · 共 '+roles.length+' 个角色（默认名「角色 1/2/3」已隐藏）。直接点各角色任务行打勾。</div>';
  if(detailBy==='all'){
    /* 一次看多个大区：所有分组铺开，每组内按手机号分段 */
    groups.forEach(g=>{
      h+='<div class="detail-group-title"'+ctxAttrs({p:g.name,s:'',pl:'大区',sl:'',cnt:g.items.length})+
         '>'+esc(g.name)+' <small>'+g.items.length+' 角色</small></div>';
      detailSegments(g.items).forEach(seg=>{
        h+=segHeadHTML(seg);
        h+='<div class="detail-list">'+seg.items.map(x=>detailRoleHTML(x,seg)).join('')+'</div>';
      });
    });
  }else{
    const g=groups.find(g=>(detailBy==='region'?g.name:g.items[0].acc.id)===detailGroup);
    if(g){
      detailSegments(g.items).forEach((seg,si)=>{
        /* 按手机号时，段与段之间插一条分隔，表示这是另一个大区 */
        if(detailBy==='phone' && si>0) h+='<div class="detail-divider">— 另一个大区：'+esc(seg.label)+' —</div>';
        h+=segHeadHTML(seg);
        h+='<div class="detail-list">'+seg.items.map(x=>detailRoleHTML(x,seg)).join('')+'</div>';
      });
    }
  }
  return h;
}
/* ===== 角色总览「在线组」：多开页同款选人（与多开页共用 data.multi.picks 在线组）
   汇总这一组：做了哪些任务 / 活跃够不够 / 银两拿了多少 / 资源拿够没有 ===== */

/* 货币记录是文本（可能写「18.89万」）→ 数字；空/无效返回 null */
function ovNum(v){
  if(v===null||v===undefined) return null;
  if(typeof v==='number') return isFinite(v)?v:null;
  const s=String(v).trim(); if(!s) return null;
  const m=s.match(/^(-?\d+(?:\.\d+)?)\s*(万)?$/);
  if(!m) return null;
  let n=+m[1]; if(m[2]) n*=10000;
  return n;
}
/* 单个角色在本周期（今日 / 本周）的组状态数据 */
function ovRoleStat(x){
  const rid=x.role.id, w=weekAct(rid,viewWeek), d=dayAct(rid,viewDate);
  const dTasks=data.tasks.daily||[], wTasks=data.tasks.weekly||[];
  const dMiss=[], wMiss=[]; let dDone=0, wDone=0;
  dTasks.forEach(t=>{
    const v=getVal('daily',viewDate,rid,t.id,t.max);
    if(v>=t.max) dDone++; else dMiss.push(t.name+(t.max>1?(' '+v+'/'+t.max):''));
  });
  wTasks.forEach(t=>{
    const v=getVal('weekly',viewWeek,rid,t.id,t.max);
    if(v>=t.max) wDone++; else wMiss.push(t.name+(t.max>1?(' '+v+'/'+t.max):''));
  });
  const bag=wkGoalBag(rid), inc=incomeOf(rid);
  const rb=x.role.bag||{}, cap=rb.cap||{}, item=rb.item||{}, money=rb.money||{};
  const resItems=BAG_CAP_ITEMS.map(it=>{
    const nm=it[0], o=cap[nm]||{};
    const got=(o.got==null||o.got==='')?null:+o.got, max=(o.max==null||o.max==='')?null:+o.max;
    const set=(got!==null||max!==null);
    const full=set&&max!==null&&max>0&&got!==null&&got>=max;
    return {name:nm, got:got, max:max, set:set, full:full};
  });
  const resSet=resItems.filter(i=>i.set);
  return {w:w, d:d, dDone:dDone, dTotal:dTasks.length, dMiss:dMiss, wDone:wDone, wTotal:wTasks.length, wMiss:wMiss,
    bag:bag, inc:inc, silverOwn:ovNum(money['银两']), jadeOwn:ovNum(money['诛仙古玉']),
    resItems:resItems, resSet:resSet, resFull:resSet.filter(i=>i.full), resMiss:resSet.filter(i=>!i.full),
    qingBag:(item['清辉寻珍玉']||{}).bag, qingStore:(item['清辉寻珍玉']||{}).store};
}
/* 组状态卡片：一个角色一张，任务 / 活跃 / 银两 / 资源 一目了然 */
function ovGroupCardHTML(x){
  const s=ovRoleStat(x), w=s.w, d=s.d, mc=mcInfo(x.node);
  const pct=Math.min(100,Math.round(w.total/(w.target||1)*100));
  const bagCap=+s.bag.cap||0, bagGot=s.bag.got;
  const bagFull=bagCap>0&&bagGot>=bagCap, bagLeft=bagCap?Math.max(0,bagCap-bagGot):0;
  const regionFull=(x.root?x.root.name:x.node.name)+(x.node!==x.root?(' · '+x.node.name):'');
  let h='<div class="ovg-card">';
  h+='<div class="ovg-hd"><div class="ovg-who">'+
    '<span class="ovg-reg">'+esc(regionFull)+'</span>'+
    (x.role.job?'<span class="job-badge">'+esc(x.role.job)+'</span>':'')+
    '<b>'+esc(x.role.name)+'</b><small>'+esc(x.acc.name)+'</small></div>'+
    '<span class="ovg-mc">'+(mc.endMs!==null?(mc.expired?'<em class="ovg-err">月卡已到期</em>':('月卡 '+clockHTML(mc.endMs))):'<em class="ovg-dim">月卡未录入</em>')+'</span></div>';
  /* 周活跃 + 今日活跃 */
  h+='<div class="ovg-row"><span class="k">周活跃</span><span class="v"><b class="'+(w.gap>0?'warn':'good')+'">'+w.total+'</b> / '+w.target+'</span>'+
    '<em class="'+(w.gap>0?'ovg-miss':'ovg-ok')+'">'+(w.gap>0?('还差 '+w.gap):'已达标 ✓')+'</em>'+
    '<span class="ovg-barrow"><i style="width:'+pct+'%"></i></span></div>';
  h+='<div class="ovg-row"><span class="k">今日活跃</span><span class="v"><b>'+d.got+'</b> / '+d.full+'</span>'+
    '<em class="ovg-dim">日常活跃 '+w.dGot+' / '+w.dFull+' · 周常 '+w.wGot+' / '+w.wFull+'</em></div>';
  /* 任务：做了哪些、还差哪些 */
  h+='<div class="ovg-row wrap"><span class="k">任务</span><div class="ovg-vwrap">'+
    '<div class="ovg-taskline">日常 <b>'+s.dDone+'</b>/'+s.dTotal+(s.dMiss.length?(' <em class="ovg-miss">待做：'+s.dMiss.map(esc).join('、')+'</em>'):' <em class="ovg-ok">全部完成 ✓</em>')+'</div>'+
    '<div class="ovg-taskline">周常 <b>'+s.wDone+'</b>/'+s.wTotal+(s.wMiss.length?(' <em class="ovg-miss">待做：'+s.wMiss.map(esc).join('、')+'</em>'):' <em class="ovg-ok">全部完成 ✓</em>')+'</div>'+
    '</div></div>';
  /* 银两：每周银两袋 + 本周预计收益 + 包裹银两 */
  h+='<div class="ovg-row wrap"><span class="k">银两</span><div class="ovg-vwrap">'+
    '<div class="ovg-taskline">'+esc(dungeonCfg().dropName||'银两袋')+' <b>'+bagGot+'</b> / '+(bagCap||'∞')+
      (bagCap?(bagFull?' <em class="ovg-ok">拿满 ✓</em>':' <em class="ovg-miss">还差 '+bagLeft+'</em>'):'')+
      '<span class="ovg-sep">·</span>本周预计 <b>'+moneyStr(s.inc.total)+'</b> <em class="ovg-dim">'+cnyStr(toCny(s.inc.total,x.reg))+'</em>'+
      (s.silverOwn!==null?'<span class="ovg-sep">·</span>包裹银两 <b>'+moneyStr(s.silverOwn)+'</b>':'<span class="ovg-sep">·</span><em class="ovg-dim">包裹银两未记录</em>')+
      '</div></div></div>';
  /* 资源：拿够没有 */
  let resHtml;
  if(!s.resSet.length){
    resHtml='<span class="ovg-dim">未录入资源上限（到「资源」里填 已获取/上限）</span>';
  }else{
    resHtml='拿满 <b class="'+(s.resMiss.length?'warn':'good')+'">'+s.resFull.length+'</b> / '+s.resSet.length+' 项'+
      (s.resMiss.length?(' <em class="ovg-miss">未拿满：'+s.resMiss.map(i=>esc(i.name)+' '+(i.got===null?0:i.got)+'/'+(i.max===null?'—':i.max)).join('、')+'</em>'):' <em class="ovg-ok">全部拿满 ✓</em>');
  }
  h+='<div class="ovg-row wrap"><span class="k">资源</span><div class="ovg-vwrap">'+
    '<div class="ovg-taskline">'+resHtml+'</div>'+
    ((s.qingBag!=null||s.qingStore!=null)?('<div class="ovg-taskline ovg-dim">清辉寻珍玉：包裹 '+(s.qingBag==null?'—':esc(s.qingBag))+' · 仓库 '+(s.qingStore==null?'—':esc(s.qingStore))+'</div>'):'')+
    '</div></div>';
  h+='</div>';
  return h;
}
/* 组状态总览：顶部汇总徽章 + 每角色一张卡 */
function ovGroupSummaryHTML(squad){
  const accs={}; squad.forEach(x=>{ accs[x.acc.id]=1; });
  let actOk=0, bagOk=0, resOk=0, bagCapAny=0, resAny=0;
  squad.forEach(x=>{
    const s=ovRoleStat(x);
    if(s.w.gap<=0) actOk++;
    if(+s.bag.cap>0){ bagCapAny++; if(s.bag.got>=+s.bag.cap) bagOk++; }
    if(s.resSet.length){ resAny++; if(!s.resMiss.length) resOk++; }
  });
  let h='<div class="ovg-sum-hd"><h4>组状态总览 <span class="ovg-sum-cnt">'+squad.length+' 个角色 · '+Object.keys(accs).length+' 个手机号</span></h4>'+
    '<div class="ovg-sum-pills">'+
      '<span class="ovg-pill '+(actOk===squad.length?'good':'warn')+'">活跃达标 '+actOk+'/'+squad.length+'</span>'+
      '<span class="ovg-pill '+(bagCapAny&&bagOk===bagCapAny?'good':'warn')+'">银两袋拿满 '+bagOk+'/'+(bagCapAny||squad.length)+'</span>'+
      '<span class="ovg-pill '+(resAny&&resOk===resAny?'good':'warn')+'">资源拿满 '+resOk+'/'+(resAny||squad.length)+'</span>'+
    '</div></div>';
  h+='<div class="ovg-cards">'+squad.map(x=>ovGroupCardHTML(x)).join('')+'</div>';
  return '<div class="mo-sec ovg-sum">'+h+'</div>';
}
/* 在线组视图：选人（与多开页同一套控件/同一份 picks）→ 组状态总览 → 组内角色明细 */
function ovGroupViewHTML(){
  const m=multiCfg();
  const regions=multiRegions();
  if(!regions.length) return '<div class="zx-note">还没有可用的角色，请先到「编辑」页添加。</div>';
  if(m.region!=='*' && !regions.some(r=>r.name===m.region)) m.region='*';
  const viewRegs=(m.region==='*')?regions:regions.filter(r=>r.name===m.region);
  let h='<div class="ovg-pick">'+multiRegionSecHTML(m, regions)+multiPickSecHTML(m, viewRegs, m.region==='*')+'</div>';
  const squad=multiSquad();
  if(!squad.length){
    h+='<div class="zx-note ovg-empty">还没有勾选在线角色：在上方点角色名勾选（与「多开」页的在线组是同一份，在哪边勾都同步）。'+
       '勾好后这里会汇总这一组：做了哪些任务、活跃够不够、银两 / 资源拿了多少、拿够没有。</div>';
    return h;
  }
  h+='<div class="ovg-hint">按这一组在线角色汇总；角色明细里每个任务前的 <b>□</b> 是「我的计划」——勾上后左侧「我的计划 · 提醒」会列出，做完回来取消勾选即可（不影响打卡）。</div>';
  h+=ovGroupSummaryHTML(squad);
  h+='<div class="detail-group-title">组内角色明细 <small>'+squad.length+' 个角色 · 点任务行打勾改进度，点 □ 加入计划</small></div>';
  h+='<div class="detail-list">'+squad.map(x=>detailRoleHTML(x,{items:squad})).join('')+'</div>';
  return h;
}
