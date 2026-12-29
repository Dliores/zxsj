/* ui/views/screen.js —— 「读屏」页：星历图色识别 / F8-F11 流程 / 快捷键与悬浮提示 / 键鼠辅助 */
'use strict';

let zxScanResult = null;
let zxMacroText = '还没有录制动作';
let zxStatus = null;
let zxKeys = null;
let zxOverlayCfg = {enabled:true, top:true};
let zxMatch = null;
let zxBackups = [];
let zxRolePick = '';   // 回填目标角色 id：跟随当前 UID 角色自动切换，没有当前角色就留空；也可手动在下拉框改
let zxAutoUid = '';    // 最近一次同步用的完整 UID（避免重复切换/重复提示；也用于判断当前角色何时消失）
let zxLastApply = null;   // 上一次填入/自动填入的撤销快照（供「撤销上次填入」恢复旧值）

/* ===== 读屏页 · 当前角色信息卡（内容同角色总览明细卡；页内可贴左 / 贴右） ===== */
let zxDockSide = 'right';
try{ if(localStorage.getItem('zxDockSide')==='left') zxDockSide='left'; }catch(e){}
let zxDockKey = '';           // 已渲染卡片的「角色|任务范围」签名：状态刷新时只在变了才重绘
let zxLastOverlayBrief = '';  // 上次推给原生悬浮窗的当前角色信息（避免重复发送）
let zxResultFold = false;     // 读屏页「识别明细」是否折叠（只影响展示，不影响识别/写入）
try{ if(localStorage.getItem('zxResultFold')==='1') zxResultFold=true; }catch(e){}
function zxResultFoldBar(){
  return '<div class="zx-toolbar zx-screen-bar" style="margin-bottom:6px">'+
    '<button class="zx-btn" data-act="scr-fold-result">'+(zxResultFold?'▸ 展开识别明细':'▾ 收起识别明细')+'</button>'+
    '<span class="zx-note" style="margin:0">'+(zxResultFold?'明细已折叠，只显示摘要；点按钮展开':'识别明细可折叠，收起后只留摘要')+'</span></div>';
}

function zxDockSpan(){ return (typeof detailSpan!=='undefined') ? detailSpan : 'all'; }
function zxSetDockSide(v){
  const side = v==='left' ? 'left' : 'right';
  if(side===zxDockSide) return false;
  zxDockSide = side;
  try{ localStorage.setItem('zxDockSide', side); }catch(e){}
  return true;
}
/* 当前角色：优先剪贴板 UID 命中的角色（zxStatus.boundUid）；没有 UID 时退回手动选的回填目标 */
function zxCurRole(){
  const list = (typeof allRoles==='function') ? allRoles() : [];
  const uid = String((zxStatus && zxStatus.boundUid) || '').trim();
  if(uid){
    const hit = list.find(function(x){ return String(x.role.uid||'')===uid; });
    if(hit) return hit;
  }
  if(zxRolePick){
    const hit = list.find(function(x){ return x.role.id===zxRolePick; });
    if(hit) return hit;
  }
  return null;
}
function zxCurDockEmptyHTML(){
  return '<div class="scr-dock-empty">还没有当前角色。在游戏里<b>复制角色 14 位 UID</b>，已绑定角色即开始自动识别（星历3步 / 背包3步 / 风云1步）；'+
    '未绑定时 <b>20 秒内</b>复制文字昵称可自动绑定，超时会清空剪贴板，需在「编辑 → 添加角色」人工绑定后重新复制 UID。这里会显示周活跃、日常 / 周常完成度和资源，同样的内容也会显示在悬浮窗。</div>';
}
function zxCurDockBodyHTML(){
  const hit = zxCurRole();
  if(!hit) return zxCurDockEmptyHTML();
  /* 直接复用角色总览的明细卡：周活跃 / 任务打卡 / □ 计划 / 卡片内切换（含资源）全都一致 */
  if(typeof detailRoleHTML!=='function') return '<div class="scr-dock-empty">当前角色：'+esc(hit.role.name)+'</div>';
  return detailRoleHTML(hit, {items:[hit]});
}
function zxCurDockHTML(){
  const hit = zxCurRole();
  zxDockKey = (hit?hit.role.id:'')+'|'+zxDockSpan();
  return '<aside class="scr-dock '+(zxDockSide==='left'?'left':'right')+'" id="scrCurDock">'+
    '<div class="scr-dock-hd"><span>当前角色 <small id="scrCurDockName">'+(hit?esc(hit.role.name):'未识别')+'</small></span>'+
    '<span class="scr-dock-side">'+
      '<button type="button" class="'+(zxDockSide==='left'?'on':'')+'" data-act="scr-dock-side" data-v="left" title="当前角色卡固定在页面左侧">贴左</button>'+
      '<button type="button" class="'+(zxDockSide==='right'?'on':'')+'" data-act="scr-dock-side" data-v="right" title="当前角色卡固定在页面右侧">贴右</button>'+
    '</span></div><div id="scrCurDockBody">'+zxCurDockBodyHTML()+'</div></aside>';
}
/* 状态推送 / 识别刷新时更新卡片：角色或任务范围没变就不重绘，避免冲掉正在输入的背包数字框 */
function zxRefreshDock(force){
  const box = document.getElementById('scrCurDockBody');
  if(!box) return;
  const hit = zxCurRole();
  const key = (hit?hit.role.id:'')+'|'+zxDockSpan();
  if(!force && key===zxDockKey) return;
  zxDockKey = key;
  box.innerHTML = zxCurDockBodyHTML();
  const nm = document.getElementById('scrCurDockName');
  if(nm) nm.textContent = hit ? hit.role.name : '未识别';
}

/* 当前角色信息摘要（纯文本）：推到原生悬浮窗常驻显示，同时可给读屏页复用 */
function zxBriefNames(names, n){
  const arr = names||[];
  if(!arr.length) return '';
  const s = arr.slice(0, n).join('、');
  return arr.length>n ? (s+' 等'+arr.length+'项') : s;
}
function zxCurRoleBrief(){
  const hit = zxCurRole();
  if(!hit) return '当前角色：未识别（复制 UID 自动识别）';
  let st = null;
  try{ st = ovRoleStat(hit); }catch(e){ st = null; }
  if(!st) return '当前角色：'+hit.role.name;
  const where = [hit.acc?hit.acc.name:'', hit.root?hit.root.name:(hit.node?hit.node.name:'')].filter(Boolean).join(' · ');
  const L = [];
  L.push('当前角色：'+hit.role.name+(hit.role.job?(' · '+hit.role.job):'')+(where?('（'+where+'）'):''));
  L.push('周活跃 '+st.w.total+'/'+st.w.target+(st.w.gap>0?('（还差 '+st.w.gap+'）'):'（已达标 ✓）')+
    ' · 今日活跃 '+st.d.got+'/'+st.d.full+
    ' · 日常活跃 '+st.w.dGot+'/'+st.w.dFull+' · 周常活跃 '+st.w.wGot+'/'+st.w.wFull);
  /* 梯度奖励（活跃宝箱）：已达档位打 ✓ */
  try{
    const tiers=(actCfg().tiers||[]).slice().sort((a,b)=>(+a.at||0)-(+b.at||0));
    if(tiers.length){
      const hitT=tiers.filter(t=>st.w.total>=(+t.at||0));
      L.push('梯度奖励 已达 '+hitT.length+'/'+tiers.length+(hitT.length?('：'+hitT.map(t=>'✓'+t.name).join(' ')):''));
    }
  }catch(e){}
  /* 日常 / 周常逐项（同角色卡：☐ 未完成 0/3 · ✓ 已完成） */
  const mkLine=(m,title,k)=>{
    const tasks=(data.tasks&&data.tasks[m])||[];
    if(!tasks.length) return;
    let done=0;
    const parts=tasks.map(t=>{
      let v=0;
      try{ v=getVal(m,k,hit.role.id,t.id,t.max); }catch(e){ v=0; }
      const ok=v>=t.max;
      if(ok) done++;
      return (ok?'✓ ':'☐ ')+t.name+(ok?'':(' '+v+'/'+t.max));
    });
    L.push(title+' '+done+'/'+tasks.length+'：'+parts.join(' · '));
  };
  mkLine('daily','日常',viewDate);
  mkLine('weekly','周常',viewWeek);
  /* 资源：清辉寻珍玉、银两袋、包裹银两、资源获取上限 */
  const res = [];
  if(st.qingBag!=null || st.qingStore!=null){
    res.push('清辉寻珍玉 包裹 '+(st.qingBag==null?'—':st.qingBag)+' / 仓库 '+(st.qingStore==null?'—':st.qingStore));
  }
  const bagCap = +((st.bag||{}).cap)||0;
  const bagName = dungeonCfg().dropName||'银两袋';
  const capList=(st.resItems||[]).filter(i=>i.set);
  /* 资源上限里已录了同名项（如「每周银两袋 6/10」）时，以读屏值为准，
     不再重复显示副本统计那行（否则会出现 0/10 与 6/10 并存） */
  if(bagCap>0 && !capList.some(i=>i.name===bagName)) res.push(bagName+' '+st.bag.got+'/'+bagCap);
  if(st.silverOwn!==null && st.silverOwn!==undefined) res.push('包裹银两 '+moneyStr(st.silverOwn));
  const capParts=capList.map(i=>i.name+' '+(i.got==null?0:i.got)+'/'+(i.max==null?'—':i.max));
  if(capParts.length) res.push('上限：'+capParts.join(' · '));
  if(res.length) L.push('资源：'+res.join(' · '));
  return L.join('\n');
}
/* 悬浮窗富卡片数据（与读屏页角色卡同源同结构）：原生悬浮窗不再用纯文字平铺，
   按这份 JSON 画成 标签 + 周活跃进度条 + 梯度奖励宝箱 + 日常/周常勾选行 + 资源 的卡片 */
function zxCurRoleCardData(){
  const hit = zxCurRole();
  const regionOf=(h)=>[h.root?h.root.name:(h.node?h.node.name:''),
    (h.node&&h.root&&h.node.name&&h.root.name&&h.node.name!==h.root.name)?h.node.name:''].filter(Boolean).join(' · ');
  if(!hit) return {};
  const role={name:hit.role.name||'', job:hit.role.job||'', uid:String(hit.role.uid||''), id:hit.role.id||'',
    region:regionOf(hit), account:(hit.acc?hit.acc.name:'')};
  let st=null;
  try{ st=ovRoleStat(hit); }catch(e){ st=null; }
  if(!st) return {v:1, role:role};
  let readAt='';
  try{
    const zm=((data.zxMeta&&data.zxMeta.roles&&data.zxMeta.roles[hit.role.id])||null);
    if(zm&&zm.at){
      const zd=new Date(+zm.at), p=function(n){ return String(n).padStart(2,'0'); };
      readAt=p(zd.getMonth()+1)+'-'+p(zd.getDate())+' '+p(zd.getHours())+':'+p(zd.getMinutes());
    }
  }catch(e){}
  let tiers=[];
  try{
    tiers=(actCfg().tiers||[]).slice().sort((a,b)=>(+a.at||0)-(+b.at||0)).map(function(t){
      const at=+t.at||0;
      return {name:t.name||'', at:at, range:at+' - '+moneyStr(t.val), hit:st.w.total>=at};
    });
  }catch(e){ tiers=[]; }
  const mkTasks=function(m,k){
    const tasks=(data.tasks&&data.tasks[m])||[];
    return {date:k||'', rows:tasks.map(function(t){
      let v=0;
      try{ v=getVal(m,k,hit.role.id,t.id,t.max); }catch(e){ v=0; }
      const mx=+t.max||1, vv=+v||0;
      return {name:t.name||'', val:vv, max:mx, done:vv>=mx};
    })};
  };
  const rb=hit.role.bag||{}, item=rb.item||{}, money=rb.money||{};
  const bagCap=+((st.bag||{}).cap)||0, bagGot=+((st.bag||{}).got)||0;
  const bagName=(dungeonCfg().dropName||'银两袋');
  const resItems=(st.resItems||[]).filter(function(i){ return i.set; }).map(function(i){
    return {name:i.name, got:(i.got==null?0:i.got), max:(i.max==null?null:i.max), full:!!i.full};
  });
  /* 悬浮窗资源卡：资源上限已有与副本掉落同名项（如「每周银两袋 6/10」）时，
     以读屏值为准，隐藏副本统计那行，避免同一物品出现「0/10」和「6/10」两条冲突显示 */
  const bagDup=resItems.some(function(i){ return i.name===bagName; });
  return {v:1, role:role, readAt:readAt,
    act:{total:st.w.total, target:st.w.target, gap:st.w.gap,
      dGot:st.w.dGot, dFull:st.w.dFull, wGot:st.w.wGot, wFull:st.w.wFull,
      todayGot:st.d.got, todayFull:st.d.full},
    tiers:tiers,
    daily:mkTasks('daily', viewDate),
    weekly:mkTasks('weekly', viewWeek),
    res:{
      qing:(st.qingBag!=null||st.qingStore!=null)?{bag:(st.qingBag==null?null:st.qingBag),
        store:(st.qingStore==null?null:st.qingStore)}:null,
      bagName:bagName, bagGot:(bagDup?0:bagGot), bagCap:(bagDup?0:bagCap),
      silverText:(st.silverOwn!==null&&st.silverOwn!==undefined)?moneyStr(st.silverOwn):'',
      jadeText:(st.jadeOwn!==null&&st.jadeOwn!==undefined)?String(st.jadeOwn):'',
      items:resItems
    }};
}
function zxPushOverlayRole(force){
  if(typeof zxNativeOp!=='function' || !window.__zxNative) return;
  let txt='';
  try{ txt = JSON.stringify(zxCurRoleCardData()); }catch(e){ txt = '{}'; }
  if(!force && txt===zxLastOverlayBrief) return;
  zxLastOverlayBrief = txt;
  zxNativeOp('setCurRole', txt);
}

/* 读屏写入时间戳（data.zxMeta）：记录每次自动/手动填入的时间、来源、项数；只做元数据，不改值 */
function zxMetaEnsure(){
  if(!data.zxMeta || typeof data.zxMeta!=='object') data.zxMeta={};
  ['tasks','bag','roles'].forEach(function(k){
    if(!data.zxMeta[k] || typeof data.zxMeta[k]!=='object') data.zxMeta[k]={};
  });
  return data.zxMeta;
}
function zxMetaSet(map, key, val){
  const m = zxMetaEnsure();
  if(val===null || val===undefined) delete m[map][key];
  else m[map][key] = val;
}
function zxTimeStr(ms){
  const d = new Date(+ms||0);
  if(isNaN(d.getTime())) return '';
  const p = function(n){ return String(n).padStart(2,'0'); };
  return p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
}
/* 最近一次读屏写入（任意角色）：读屏页状态卡显示用 */
function zxMetaLatest(){
  const rl = (data.zxMeta && data.zxMeta.roles) || {};
  let best = null, rid = '';
  Object.keys(rl).forEach(function(k){
    const m = rl[k];
    if(m && m.at && (!best || +m.at > +best.at)){ best = m; rid = k; }
  });
  if(!best) return null;
  const hit = allRoles().find(function(x){ return x.role.id===rid; });
  return {rid:rid, m:best, name:hit ? hit.role.name : rid};
}

/* 把「回填到所选角色」跳到当前角色（剪贴板 UID / 已绑定角色）；没有当前角色就留空。
   - UID 变化且命中库内角色 → 自动切到该角色（手动改过下拉框后，同一 UID 的状态刷新不会覆盖）；
   - UID 变化但不在存档 / 尚未绑定昵称，或当前 UID 失效（过期、清空）→ 回填目标清空留白；
   - 状态里本来就没有当前 UID → 不动（保留手动选择）。 */
function zxSyncRoleByUid(uid){
  uid = String(uid||'').trim();
  if(uid === zxAutoUid) return false;
  const had = !!zxAutoUid;
  zxAutoUid = uid;
  const sel = document.getElementById('scrRoleSel');
  if(!uid){
    /* 当前角色消失（过期 / 切换到未绑定的 UID）：留空 */
    if(had && zxRolePick && typeof toast==='function') toast('当前没有对应角色（UID 失效或未绑定），回填目标已留空');
    zxRolePick = '';
    if(sel) sel.value = '';
    return false;
  }
  const hit = allRoles().find(x=>String(x.role.uid||'')===uid);
  if(!hit){
    /* 当前 UID 没有对应角色：留空，避免误写到别的角色 */
    if(zxRolePick && typeof toast==='function') toast('当前 UID 尾号 '+uid.slice(-4)+' 没有对应角色，回填目标已留空');
    zxRolePick = '';
    if(sel) sel.value = '';
    return false;
  }
  if(zxRolePick!==hit.role.id){
    zxRolePick = hit.role.id;
    if(typeof toast==='function') toast('已跳到当前角色：'+hit.acc.name+' · '+hit.node.name+' · '+hit.role.name);
  }
  if(sel) sel.value = zxRolePick;
  return true;
}

function screenRoleOptions(){
  const list = allRoles();
  if(zxRolePick && !list.some(x=>x.role.id===zxRolePick)) zxRolePick = '';
  /* 空选项：没有当前角色时下拉框留空（value=""），不再默认显示列表第一个角色 */
  const ph = list.length ? '（无当前角色）' : '（先到「编辑」添加角色）';
  let s = '<option value=""'+(zxRolePick?'':' selected')+'>'+ph+'</option>';
  if(!list.length) return s;
  return s + list.map(x=>'<option value="'+esc(x.role.id)+'"'+(x.role.id===zxRolePick?' selected':'')+'>'+
    esc(x.acc.name)+' · '+esc(x.node.name)+' · '+esc(x.role.name)+
    (String(x.role.uid||'')?'（尾号 '+esc(String(x.role.uid).slice(-4))+'）':'')+'</option>').join('');
}

const zxStatusLabel = {done:'已领取', active:'进行中', accept:'接受任务', unknown:'状态存疑', unclaimed:'已完成未领取'};
/* 没有「已领取」红章但数字已满额的行：不算完成（按 0 记），单独标黄提醒去游戏里点领取 */
function zxStatusCell(row){
  const st = row.status || row.badge || '';
  if(st === 'unclaimed'){
    const sv = (row.seenVal!==null && row.seenVal!==undefined) ? ('（看到 '+row.seenVal+'/'+row.max+'）') : '';
    return '<span class="zx-warn">⚠ 已完成未领取'+esc(sv)+' · 按 0 记</span>';
  }
  return esc(zxStatusLabel[st]||st);
}

/* 星历页面多特征核验（标题模板 / 顶部页签 / 左侧 4 张分类卡 / 行底色 / 行状态）：
   任一不过整页 panel=False，不统计也不录入；这里把每项得分展示出来方便核对 */
function zxPanelFailList(pc){
  if(!pc) return [];
  const out = [];
  if(pc.headerOk === false) out.push('标题');
  if(pc.tabsOk === false) out.push('页签');
  if(pc.cardsPass === false) out.push('分类卡');
  if(pc.rowsBgPass === false) out.push('行底色');
  if(pc.statusPass === false) out.push('行状态');
  return out;
}
function zxPanelCheckText(pc){
  if(!pc) return '';
  const bits = [];
  if(pc.header !== undefined) bits.push('标题 '+Number(pc.header||0).toFixed(2)+(pc.headerOk===false?' ✗':' ✓'));
  if(pc.tabs !== undefined) bits.push('页签 '+Number(pc.tabs||0).toFixed(2)+(pc.tabsOk===false?' ✗':' ✓'));
  if(pc.cards) bits.push('分类卡 '+Number(pc.cardsOk||0)+'/'+pc.cards.length+' '+(pc.cardsPass===false?'✗':'✓'));
  if(pc.rowBgTotal) bits.push('行底色 '+Number(pc.rowBgOk||0)+'/'+pc.rowBgTotal+' '+(pc.rowsBgPass===false?'✗':'✓'));
  if(pc.rowBgTotal) bits.push('行状态 '+Number(pc.statusOk||0)+'/'+pc.rowBgTotal+' '+(pc.statusPass===false?'✗':'✓'));
  return bits.join(' · ');
}

function zxCharNote(r){
  if(!r || (!r.name && !r.job && !r.jobSkipped)) return '';
  const bits = [];
  if(r.name) bits.push('昵称「<b>'+esc(r.name)+'</b>」'+(r.nameScore?('（'+Number(r.nameScore).toFixed(2)+'）'):''));
  if(r.job) bits.push('职业图标：<b>'+esc(r.job)+'</b>'+(r.jobScore?('（'+Number(r.jobScore).toFixed(2)+'）'):''));
  else if(r.jobSkipped) bits.push('职业匹配已跳过'+(r.jobExisting?('（角色已有职业 <b>'+esc(r.jobExisting)+'</b>，不再判断）'):'（'+esc(r.jobSkipReason||'无对应角色')+'）'));
  return '<div class="zx-note">左下角角色：'+bits.join(' · ')+'</div>';
}
function screenResultHTML(){
  const r = zxScanResult;
  const st = (zxStatus && zxStatus.staged) || [];
  /* 没点「识别当前画面」时展示后端暂存区（复制 UID 后按 PrtSc / Alt+PrtSc 截图累计的结果） */
  if(!r && st.length){
    let s = zxResultFoldBar()+'<div class="zx-note">当前暂存 <b>'+st.length+'</b> 项（来自 PrtSc / Alt+PrtSc 截图识别，尚未写入）：'+
      '点「回填到所选角色」或托盘「提交暂存」才会写进 data.json。</div>';
    if(zxResultFold) return s;
    s += '<div class="zx-sec"><table class="zx-tbl"><thead><tr><th>任务</th><th>进度</th><th>状态</th><th>置信度</th></tr></thead><tbody>';
    st.forEach(function(row){
      const t = (data.tasks.weekly||[]).find(x=>x.id===row.taskId);
      const conf = +row.conf || 0;
      const stt = row.status || '';
      s += '<tr><td>'+esc(t?t.name:row.taskId)+'</td><td><b>'+esc(row.val)+' / '+esc(row.max)+'</b></td>'+
        '<td>'+zxStatusCell(row)+'</td><td>'+(conf>=0.75?'✓ ':'⚠ ')+conf.toFixed(2)+'</td></tr>';
    });
    s += '</tbody></table></div>';
    return s;
  }
  if(!r) return '<div class="zx-note">复制 UID 后按 PrtSc / Alt+PrtSc 截图，程序自动读剪贴板识别，这里会显示分类、每行进度、状态和指纹校验；也可以点上面的「识别当前画面」立刻抓一帧（点按钮时会把本窗口临时最小化，截到游戏画面后自动恢复）。</div>';
  const chk = r.check||{};
  const pc = r.panelCheck||null;
  const noPanel = r.error==='no_panel' || r.panel===false;
  let s = zxResultFoldBar()+'<div class="zx-note">窗口 '+esc((r.size||[]).join('×'))+' · 当前分类 <b>'+esc(r.category||'未知')+'</b>（'+esc(r.track||'')+'）'+
    (r.activity!==undefined&&r.activity!==null?' · 本周修炼点约 <b>'+esc(r.activity)+'</b>':'')+
    ' · 基底 '+(chk.ok?'<span class="zx-ok">✓ 一致 v'+esc(chk.baselineVersion||0)+'</span>':'<span class="zx-err">✗ 已变更，需按匹配键更新</span>')+
    (pc?' · 特征核验 '+(pc.ok===false?'<span class="zx-err">✗</span>':'<span class="zx-ok">✓</span>'):'')+'</div>';
  if(pc && zxPanelCheckText(pc)){
    s += '<div class="zx-note">'+esc(zxPanelCheckText(pc))+'</div>';
  }
  if(zxResultFold){
    if(noPanel && r.bag && r.bag.msg){
      s += '<div class="zx-note zx-ok">当前画面是<b>包裹面板</b>：'+esc(r.bag.msg)+'（明细已折叠）</div>';
    }else if(noPanel && r.fw && r.fw.msg){
      s += '<div class="zx-note zx-ok">当前画面是<b>右侧风云箱子</b>：'+esc(r.fw.msg)+'（明细已折叠）</div>';
    }else if(noPanel){
      s += '<div class="zx-note zx-err">当前画面没有找到「星历 · 本周要务」面板（明细已折叠）</div>';
    }
    return s;
  }
  if(!noPanel) s += zxCharNote(r);
  if(noPanel){
    if(r.bag && r.bag.msg){
      s += '<div class="zx-note zx-ok">当前画面是<b>包裹面板</b>（不是星历页，不会计入周常）：'+esc(r.bag.msg)+' · 已并入暂存，点「回填到所选角色」写入（自动填入开启时已自动写）。</div>';
      const caps = (r.bag.cap && typeof r.bag.cap==='object') ? Object.keys(r.bag.cap) : [];
      if(caps.length){
        s += '<div class="zx-note">资源获取上限：'+caps.map(function(nm){
          const o = r.bag.cap[nm]||{};
          return esc(nm)+' <b>'+esc(o.got)+'/'+esc(o.max)+'</b>';
        }).join(' · ')+'</div>';
      }
      const coins = (r.bag.coin && typeof r.bag.coin==='object') ? Object.keys(r.bag.coin) : [];
      if(coins.length){
        s += '<div class="zx-note">代币：'+coins.map(function(nm){ return esc(nm)+' <b>'+esc(r.bag.coin[nm])+'</b>'; }).join(' · ')+'</div>';
      }
      if(r.fw && r.fw.msg){
        s += '<div class="zx-note zx-ok">右侧<b>风云箱子</b>（破雾灵视浮层）：'+esc(r.fw.msg)+' · 已并入暂存（写日常任务「风云箱子」）。</div>';
      }
    } else if(r.fw && r.fw.msg){
      s += '<div class="zx-note zx-ok">当前画面是<b>右侧风云箱子</b>（破雾灵视浮层，不是星历页）：'+esc(r.fw.msg)+' · 已并入暂存，点「回填到所选角色」写入（自动填入开启时已自动写）。</div>';
    } else {
      const fails = zxPanelFailList(pc);
      s += '<div class="zx-note zx-err">当前画面没有找到「星历 · 本周要务」面板'+(fails.length?('（特征核验未过：'+esc(fails.join('、'))+'）'):'')+'：请把游戏切到星历页（或露出包裹窗）并露出画面（别被其它窗口挡住）后再点「识别当前画面」。识别资源（OCR）也需要这个页面。</div>';
    }
    s += zxCharNote(r);
  }
  const rows = r.rows || [];
  const usable = rows.filter(x=>x.val!==null && x.val!==undefined && (+x.conf||0)>=0.5).length;
  if(!noPanel && rows.length && !usable){
    s += '<div class="zx-note zx-warn">这一页没识别到有效进度（置信度都太低 / 进度存疑）：画面可能不完整，或游戏不在「星历 · 本周要务」页。</div>';
  }
  s += '<div class="zx-sec"><table class="zx-tbl"><thead><tr><th>行</th><th>任务</th><th>进度</th><th>状态</th><th>置信度</th><th>指纹</th></tr></thead><tbody>';
  (r.rows||[]).forEach(row=>{
    const tid = row.taskId || ('wk_' + (r.track||'') + row.row);
    const t = (data.tasks.weekly||[]).find(x=>x.id===tid);
    const conf = +row.conf || 0;
    const st = row.status || row.badge || '';
    s += '<tr><td>'+row.row+'</td><td>'+esc(t?t.name:tid)+'</td><td><b>'+(row.val===null?'—':row.val)+' / '+row.max+'</b></td>'+
      '<td>'+zxStatusCell(row)+'</td><td>'+(conf>=0.75?'✓ ':'⚠ ')+conf.toFixed(2)+'</td>'+
      '<td>'+(row.fpMatch===null||row.fpMatch===undefined?'—':(row.fpOk?'<span class="zx-ok">✓ ':'<span class="zx-err">✗ ')+Number(row.fpMatch).toFixed(2)+'</span>')+'</td></tr>';
  });
  s += '</tbody></table></div>';
  if(r.resources){
    const rs = r.resources;
    if(rs.error){
      s += '<div class="zx-note zx-err">资源识别失败：'+esc(String(rs.error))+'</div>';
    } else {
      const vals = [rs.star, rs.amber, rs.top].map(v=>String(v==null?'':v).trim());
      if(!vals.some(Boolean)){
        s += '<div class="zx-note zx-warn">没有读到资源数字：当前画面不是星历界面，或右上 / 底部资源区域不在画面里。</div>';
      } else {
        s += '<div class="zx-note">资源：修炼点 <b>'+esc(rs.star||'—')+'</b> · 琥珀宝匣 <b>'+esc(rs.amber||'—')+'</b> · 右上 <b>'+esc(rs.top||'—')+'</b></div>';
      }
    }
  }
  return s;
}

function screenStatusHTML(){
  const st = zxStatus || {};
  const lines = st.lines || [];
  const cl = st.clip || {};
  const lw = zxMetaLatest();
  const pairSec = (+cl.pairSec || 8);
  const ss = st.session || {};
  const sessTxt = ss.state==='running'
    ? ('● 录入中'+(ss.uidTail?(' · UID 尾号 '+ss.uidTail):''))
    : (ss.state==='paused'
      ? ('⏸ 已暂停写入（继续读取）'+(ss.uidTail?(' · UID 尾号 '+ss.uidTail):''))
      : '○ 未开始');
  let s = '<div class="zx-sec"><h3>读屏状态 · 全屏悬浮提示同源</h3>';
  s += '<div class="zx-status-card"><div class="zx-status-head">'+
    '<span class="'+(st.windowActive?'zx-warn':'zx-ok')+'">'+(st.windowActive?('采集中 · 剩余 '+esc(st.windowLeft)+'s · 第 '+esc(st.count)+' 次录入'):'待命')+'</span>'+
    '<span class="'+(ss.state==='running'?'zx-ok':(ss.state==='paused'?'zx-warn':''))+'">录入：'+esc(sessTxt)+'</span>'+
    '<span>绑定：'+(st.boundName?esc(st.boundName)+'（尾号 '+esc(st.boundUidTail)+'）':'未绑定 UID')+'</span>'+
    ((cl && cl.hasUid && !st.boundName) ? '<span class="zx-warn">⚠ 此 UID 未绑定昵称，需要复制昵称（'+pairSec+' 秒内）；超时清空剪贴板并转人工绑定</span>' : '')+
    (st.verify && st.verify.job ? '<span>画面职业：'+esc(st.verify.job)+(st.verify.jobScore?('（'+Number(st.verify.jobScore).toFixed(2)+'）'):'')+'</span>' : ((st.verify && st.verify.jobExisting) ? '<span>角色职业：'+esc(st.verify.jobExisting)+'（已有，不判断）</span>' : ''))+
    '<span>UID+文字昵称：间隔需 ≤'+pairSec+' 秒'+(cl.clipEvent?' · 事件监听已启用':(' · 回退 '+((cl.clipEvents===0)?'轮询':'轮询')))+'</span>'+
    '<span>内存暂存 '+esc(st.stagedCount||0)+' 项（点「回填到所选角色」或悬浮窗「填入」写入）</span>'+
    '<span>自动填入：'+(((st.auto&&st.auto.fill))?'<b class="zx-ok">已开启</b>':'已关闭')+'</span>'+
    (lw?'<span>最近读屏写入：'+esc(lw.name)+' · '+esc(zxTimeStr(lw.m.at))+'（'+(lw.m.src==='auto'?'自动':'手动')+' · '+esc(lw.m.n)+' 项）</span>':'')+
    '</div>';
  lines.slice(-6).forEach(function(l){
    s += '<div class="zx-status-line '+(l.kind==='ok'?'zx-ok':(l.kind==='err'?'zx-err':(l.kind==='warn'?'zx-warn':'')))+'">'+
      '<small>'+esc(l.at||'')+'</small> '+esc(l.text)+'</div>';
  });
  s += '</div>';
  const cfg = zxOverlayCfg||{};
  s += '<div class="zx-toolbar zx-screen-bar">'+
    '<label><input type="checkbox" data-act="scr-overlay-en" '+(cfg.enabled?'checked':'')+'> 启用悬浮提示</label>'+
    '<label><input type="checkbox" data-act="scr-overlay-top" '+(cfg.top?'checked':'')+'> 提示窗口置顶</label>'+
    '<span class="zx-note" style="margin:0">全屏游戏时也能看到状态；可在右下角托盘菜单直接开关。</span></div>';
  s += '</div>';
  return s;
}

function screenKeysHTML(){
  /* 快捷键设置面板已从界面移除（2026-12-28 17:40）：F8~F11 全局热键方案停用，
     改用 PrtSc / Alt+PrtSc 截图。函数保留，需要恢复热键方案时再挂回页面。 */
  return '';
}
function _screenKeysHTML_legacy(){
  if(!zxKeys) return '';
  const keys = zxKeys.keys||{}, acts = zxKeys.actions||[];
  let s = '<div class="zx-sec"><h3>快捷键设置 · 支持组合键与多键录入</h3>'+
    '<div class="zx-note">点「录入组合键」后按下任意键或组合键（如 <b>F8</b>、<b>Ctrl+Alt+F8</b>）即自动记录；每个操作可绑定多个键。录宏期间读屏热键自动屏蔽。游戏若以管理员运行，程序也需管理员权限才能收到全局按键。</div>';
  acts.forEach(function(a){
    const list = keys[a.id]||[a.default];
    s += '<div class="zx-key-row"><span class="zx-key-name">'+esc(a.label)+'</span><span class="zx-key-chips">';
    list.forEach(function(c){
      s += '<span class="zx-chip">'+esc(c)+' <b data-act="scr-key-del" data-k="'+esc(a.id)+'" data-c="'+esc(c)+'" title="删除这个键">×</b></span>';
    });
    s += '</span><button class="zx-btn" data-act="scr-key-rec" data-k="'+esc(a.id)+'">录入组合键</button></div>';
  });
  s += '<div class="zx-toolbar zx-screen-bar"><button class="zx-btn" data-act="scr-key-default">恢复默认 F8/F9/F10/F11</button></div></div>';
  return s;
}

function zxMatchSpecHTML(){
  const sp = (zxStatus && zxStatus.matchSpec) || null;
  if(!sp) return '';
  const ai = sp.aiAssist || {};
  return '<details class="zx-note"><summary>功能说明（操作步骤 / 给 AI 的理解材料）</summary>'+
    '<div><b>功能：</b>'+esc(sp.purpose||'')+'</div>'+
    '<ol>'+((sp.humanSteps||[]).map(function(x){ return '<li>'+esc(x)+'</li>'; }).join(''))+'</ol>'+
    '<div><b>本地计算：</b>'+esc(sp.localCompute||'')+'</div>'+
    '<div><b>AI 协助（按需）：</b>'+esc(ai.understand||'')+' '+esc(ai.optionalHook||'')+' '+esc(ai.offline||'')+'</div></details>';
}
function zxMatchTaskOpts(sel){
  return (data.tasks.weekly||[]).map(function(x){
    return '<option value="'+esc(x.id)+'" '+(x.id===sel?'selected':'')+'>'+esc(x.id+' · '+x.name)+'</option>';
  }).join('');
}
function screenMatchHTML(){
  const inMode = !!(zxStatus && zxStatus.matchMode);
  if(!zxMatch){
    if(inMode) return '<div class="zx-sec"><h3>任务匹配 · 等待 Alt+PrtSc 截图</h3>'+
      '<div class="zx-note">其它识别截图与自动读屏已停止，系统剪贴板已清空。请把游戏切到星历的目标分类页，按 <b>Alt+PrtSc</b>（或 PrtSc）截图：程序自动加载并做本地特征计算，随后按行号列出识别结果，供人工匹配设置中键入的周常任务。</div>'+
      '<div class="zx-toolbar zx-screen-bar"><button class="zx-btn" data-act="scr-match-cancel">退出任务匹配</button></div>'+
      zxMatchSpecHTML()+'</div>';
    return '<div class="zx-sec"><h3>任务匹配（赛季更新）</h3>'+
      '<div class="zx-note">赛季任务文字 / 字数 / 上限变动时，点上方「<b>任务匹配</b>」：其它识别暂停并清空剪贴板 → 游戏切到目标分类页按 <b>Alt+PrtSc</b> 截图 → 本地计算逐行特征 → 按行号人工对应设置中键入的周常任务并保存新基底。</div>'+
      zxMatchSpecHTML()+'</div>';
  }
  const m = zxMatch;
  const changed = (m.rows||[]).filter(r=>r.changed).length;
  let s = '<div class="zx-sec"><h3>任务匹配 · '+esc(m.category||'')+'</h3>'+
    '<div class="zx-note">共 '+((m.rows||[]).length)+' 行，与基底不一致 <b>'+changed+'</b> 行。请按行号在下拉框中选择设置中已键入的周常任务；只有手动改动任务名或上限才会覆盖设置值。确认无误后点「确定保存更改」。</div>'+
    '<table class="zx-tbl"><thead><tr><th>行</th><th>基底相似度</th><th>对应周常任务</th><th>任务名 / 别称</th><th>上限</th></tr></thead><tbody>';
  (m.rows||[]).forEach(function(r,i){
    const task = (data.tasks.weekly||[]).find(x=>x.id===r.taskId);
    const origNm = task ? (task.name||'') : (r.name||'');
    const origMx = task ? (task.max||r.max||1) : (r.max||1);
    const nm = r.importedName!==undefined ? r.importedName : origNm;
    const mx = r.importedMax!==undefined ? r.importedMax : origMx;
    s += '<tr><td>'+r.row+'</td><td>'+(r.sim===null||r.sim===undefined?'新行':(r.changed?'<span class="zx-err">✗ '+Number(r.sim).toFixed(2)+'</span>':'<span class="zx-ok">✓ '+Number(r.sim).toFixed(2)+'</span>'))+'</td>'+
      '<td><select data-mrow="'+i+'" data-mfield="taskId" class="zx-mini-sel">'+zxMatchTaskOpts(r.taskId)+'</select></td>'+
      '<td><input type="text" data-mrow="'+i+'" data-mfield="name" value="'+esc(nm)+'" data-orig="'+esc(origNm)+'" class="zx-mini-in"></td>'+
      '<td><input type="number" min="1" max="999" data-mrow="'+i+'" data-mfield="max" value="'+esc(mx)+'" data-orig="'+esc(origMx)+'" class="zx-mini-num"></td></tr>';
  });
  s += '</tbody></table><div class="zx-toolbar zx-screen-bar">'+
    '<button class="zx-btn on" data-act="scr-match-save">确定保存更改</button>'+
    '<button class="zx-btn" data-act="scr-match-export">导出特征 JSON</button>'+
    '<button class="zx-btn" data-act="scr-match-import">导入匹配 JSON</button>'+
    '<input type="file" id="zxMatchFile" accept=".json,application/json" style="display:none">'+
    '<button class="zx-btn" data-act="scr-match-cancel">取消</button></div>'+
    zxMatchSpecHTML()+'</div>';
  return s;
}

function screenViewHTML(){
  const nativeOK = !!window.__zxNative;
  if(zxStatus && zxStatus.boundUid) zxSyncRoleByUid(zxStatus.boundUid);   // 进页面就对上已命中的 UID 角色
  let s = '<div class="zx-sec"><h3>读屏识别 · 星历本周要务</h3>'+
    '<div class="zx-note">纯图色 + 数字模板与任务指纹，<b>不用 OCR、不用 AI</b>：四阈值投票抗背景灰度变化，行长条底色 + 徽章两套容错，活跃用进度条长度反推。'+
    '复制 UID 后按 <b>PrtSc</b> / <b>Alt+PrtSc</b> 截图，程序自动读剪贴板识别；回填目标会自动跳到这个 UID 对应的当前角色，没有对应角色时留空（不会默认选第一个角色）。'+
    '剪贴板为<b>事件驱动即时读取</b>（另有 1 秒兜底）；只认<b>固定 14 位 UID</b>，复制到<b>已绑定角色</b>的 UID 才开始按 <b>星历 3 步 / 背包 3 步 / 风云 1 步</b> 收录，'+
    '未绑定时 <b>20 秒内</b>复制角色<b>文字昵称</b>可自动绑定（绑定与收录分开：绑定完需重新复制 UID 才开始收录）；'+
    '20 秒内没复制昵称则<b>清空系统剪贴板</b>，需人工复制昵称 + UID 在「编辑 → 添加角色」完成绑定，再重新复制 UID。'+
    '复制到与上次<b>不同的 UID</b> 时，也会清空系统剪贴板与上一轮文字 / 图片缓存及未写入暂存。'+
    '<b>默认开启「实时自动填入」</b>（自动读屏 + 识别通过后直接写入，页面与悬浮窗实时同步）；也可在下方总开关切到手动模式，此时结果先暂存内存，由托盘「提交暂存」或本页「回填到所选角色」写入。'+
    '截图识别 + 角色名双验通过 + 指纹一致 + 置信度 ≥0.75 就直接写入 data.json（低置信 / 未通过双验仍只暂存并提示）。'+
    '同一开关下，点「<b>识别当前画面</b> / 识别资源」或自动读屏识别完成（指纹一致 + 置信度 ≥0.75）也会<b>直接写入当前角色 / 下拉框所选角色</b>，不用再点「回填到所选角色」。'+
    '任务名指纹与基底不符时整页暂停写入并提示重新匹配。'+
    '下方的「识别当前画面 / 识别资源」会先把本窗口临时最小化、截取游戏画面后再自动恢复；游戏要停留在「星历 · 本周要务」页。</div>'+
    (!nativeOK?'<div class="zx-note">当前不是原生窗口（网页直开/单文件版），读屏与键鼠辅助不可用，请双击 <b>启动.pyw</b>。</div>':'')+
    '<div class="zx-toolbar zx-screen-bar">'+
      '<button class="zx-btn '+((zxStatus&&zxStatus.session&&zxStatus.session.state==='running')?'on':'')+'" data-act="scr-start" title="开始读取和录入：关联当前 UID 对应角色，开启自动读屏 + 自动填入（UID 需已绑定角色）">▶ 开始</button>'+
      '<button class="zx-btn '+((zxStatus&&zxStatus.session&&zxStatus.session.state==='paused')?'on':'')+'" data-act="scr-pause" title="暂停录入：继续读取并暂存，但不写入 data.json（点「开始」恢复写入）">⏸ 暂停</button>'+
      '<button class="zx-btn" data-act="scr-clear-val" title="清空当前值：清掉内存暂存 / 识别结果 / 当前 UID 关联，停止读取和写入，准备新一轮录入（不改 data.json 里角色数值）">清空</button>'+
      '<button class="zx-btn '+((zxStatus&&zxStatus.matchMode)||zxMatch?'on':'')+'" data-act="scr-match-mode" title="赛季任务变更时：停止其它识别并清空剪贴板 → 游戏切到目标分类页按 Alt+PrtSc 截图 → 本地计算逐行特征 → 按行号人工匹配设置中键入的任务">任务匹配</button>'+
      '<button class="zx-btn" data-act="scr-backup-open" title="查看任务匹配保存前自动留存的旧档，按时间与改动内容回滚">旧档 / 回滚</button>'+
      '<button class="zx-btn" data-act="scr-scan" title="临时最小化本窗口 → 截取游戏画面识别星历任务 → 自动恢复窗口；自动填入开着时识别完直接写入目标角色">识别当前画面</button>'+
      '<button class="zx-btn" data-act="scr-scan-ocr" title="临时最小化本窗口 → 截屏并调用独立子进程 OCR（约 7~15 秒）→ 自动恢复窗口；用完释放约 570MB 内存；自动填入开着时识别完直接写入目标角色">识别资源（慢）</button>'+
      '<select id="scrRoleSel" style="max-width:380px">'+screenRoleOptions()+'</select>'+
      '<button class="zx-btn on" data-act="scr-apply">回填到所选角色</button>'+
      '<label class="zx-autofill" title="总开关（默认开）：同时开关「自动读屏」与「识别通过后自动填入」；关闭后仅保留手动填入，识别结果暂存内存">'+
        '<input type="checkbox" data-act="scr-realtime" '+(((zxStatus&&zxStatus.auto&&zxStatus.auto.scan&&zxStatus.auto.fill))?'checked':'')+'> 实时自动填入</label>'+
      '<label class="zx-autofill" title="开启后：① 复制 UID + PrtSc / Alt+PrtSc 截图，识别通过（角色名双验 + 指纹一致 + 置信度≥0.75）；② 点「识别当前画面 / 识别资源」或自动读屏识别通过（指纹一致 + 置信度≥0.75）；两种情况都直接写入 data.json（当前周 / 今天），不通过仍只暂存，可手动核对填入">'+
        '<input type="checkbox" data-act="scr-autofill" '+(((zxStatus&&zxStatus.auto&&zxStatus.auto.fill))?'checked':'')+'> 识别通过后自动填入</label>'+
      '<button class="zx-btn" data-act="scr-undo" title="把上一次填入/自动填入改回旧值">撤销上次填入</button>'+
    '</div></div>';
  s += screenStatusHTML();
  /* 快捷键设置面板已移除：F8~F11 热键停用，改用 PrtSc / Alt+PrtSc 截图（见文件顶部注释） */
  s += '<div id="screenResult">'+screenResultHTML()+'</div>';
  s += '<div id="screenMatch">'+screenMatchHTML()+'</div>';
  s += '<div class="zx-sec"><h3>键鼠辅助 · 只手动触发</h3>'+
    '<div class="zx-note">录制时点击游戏界面或按键，按 <b>Esc</b> 结束；播放时把鼠标移到屏幕左上角或按 <b>Esc</b> 急停。'+
    '不做自动循环操作，避免游戏反作弊风险。</div>'+
    '<div class="zx-toolbar zx-screen-bar">'+
      '<button class="zx-btn" data-act="scr-rec">开始录制</button>'+
      '<button class="zx-btn" data-act="scr-stop">结束录制</button>'+
      '<button class="zx-btn" data-act="scr-play" data-n="1">执行 1 遍</button>'+
      '<button class="zx-btn" data-act="scr-play" data-n="3">执行 3 遍</button>'+
      '<button class="zx-btn" data-act="scr-abort">急停</button>'+
      '<button class="zx-btn" data-act="scr-clear">清空</button>'+
    '</div><div class="zx-note" id="macroStatus">'+esc(zxMacroText)+'</div></div>';
  /* 页内左右停靠的当前角色卡：贴左 / 贴右可选（设置记在 localStorage.zxDockSide） */
  return '<div class="screen-wrap dock-'+zxDockSide+'"><div class="screen-main">'+s+'</div>'+zxCurDockHTML()+'</div>';
}

function screenRefresh(){
  const a = document.getElementById('screenResult'), b = document.getElementById('screenMatch');
  if(a) a.innerHTML = screenResultHTML();
  if(b) b.innerHTML = screenMatchHTML();
  const stEl = document.querySelector('#viewBody .zx-status-card');
  if(stEl){
    const box = document.createElement('div');
    box.innerHTML = screenStatusHTML();
    const parent = stEl.closest('.zx-sec');
    if(parent && parent.parentNode) parent.parentNode.replaceChild(box.firstElementChild, parent);
  }
  /* 当前角色信息卡 + 原生悬浮窗里的当前角色摘要 */
  if(typeof zxRefreshDock==='function') zxRefreshDock();
  if(typeof zxPushOverlayRole==='function') zxPushOverlayRole();
  /* 开始 / 暂停按钮高亮跟随会话状态（状态推送只局部刷新，不整页重绘） */
  const ss = (zxStatus && zxStatus.session) || {};
  const bS = document.querySelector('[data-act="scr-start"]'), bP = document.querySelector('[data-act="scr-pause"]');
  if(bS && bS.classList) bS.classList.toggle('on', ss.state==='running');
  if(bP && bP.classList) bP.classList.toggle('on', ss.state==='paused');
}

function onZxScan(res){
  zxScanResult = res;
  screenRefresh();
  if(!res) return;
  if(res.error==='no_panel' || res.panel===false){
    if((res.bag && res.bag.msg) || (res.fw && res.fw.msg)){
      const parts = [];
      if(res.bag && res.bag.msg) parts.push(res.bag.msg);
      if(res.fw && res.fw.msg) parts.push('风云箱子：'+res.fw.msg);
      if(res.name || res.job) parts.push('角色 '+(res.name||'?')+(res.job?(' · '+res.job):((res.jobSkipped&&res.jobExisting)?(' · '+res.jobExisting+'（已有职业）'):'')));
      toast('识别到'+(res.bag && res.bag.msg ? '包裹面板' : '右侧风云箱子')+'（不是星历页）：'+parts.join(' · ')+' · 已并入暂存'+(zxStatus && zxStatus.auto && zxStatus.auto.fill ? ' · 自动填入已开启，正在写入' : '，点「回填到所选角色」写入'));
      return;
    }
    toast('没有识别到星历面板'+(zxPanelFailList(res.panelCheck).length?('（特征核验未过：'+zxPanelFailList(res.panelCheck).join('、')+'）'):'')+'：请把游戏切到「星历 · 本周要务」页（或露出包裹窗）并露出画面再点识别');
    return;
  }
  const rows = res.rows || [];
  const usable = rows.filter(x=>x.val!==null && x.val!==undefined && (+x.conf||0)>=0.5).length;
  let msg = (rows.length && !usable)
    ? ('识别置信度太低：画面可能不完整，或不在「星历 · 本周要务」页（'+(res.category||'未知')+'）')
    : ('识别完成：'+(res.category||'未知')+' · '+rows.length+' 行');
  const unc = rows.filter(x=>x.status==='unclaimed');
  if(unc.length) msg += ' · ⚠ '+unc.length+' 行已完成未领取（数字满额但没有红章，按 0 记）';
  if(res.resources){
    const rs = res.resources;
    if(rs.error) msg += ' · 资源识别失败';
    else {
      const vs = [rs.star, rs.amber, rs.top].map(v=>String(v==null?'':v).trim());
      msg += vs.some(Boolean) ? (' · 资源 '+vs.map(v=>v||'—').join(' / ')) : ' · 未读到资源数字';
    }
  }
  toast(msg);
  zxAutoFillScan(res);   /* 开着自动填入：识别完直接把这一帧写进目标角色，不用再点「回填到所选角色」 */
}

/* 「识别当前画面 / 识别资源」识别完成后自动填入。
   条件与后端 auto_fill_scan 一致：autoFill 开、指纹与基底一致、至少一行数值可信；
   目标角色 = 当前角色（UID 命中 / 下拉框所选），由后端走 _write_staged 同一写入路径写「当前周 / 今天」。 */
function zxAutoFillScan(res){
  if(!res || res.error==='no_panel' || res.panel===false) return false;
  if(!(zxStatus && zxStatus.auto && zxStatus.auto.fill)) return false;
  if((res.check||{}).ok === false) return false;          /* 指纹与基底不符：整页不采信，只显示结果 */
  const rows = (res.rows||[]).filter(x=>x.val!==null && x.val!==undefined && (+x.conf||0)>=0.75);
  if(!rows.length) return false;
  if(!(typeof zxNativeOp==='function' && window.__zxNative)) return false;
  const hit = zxCurRole();
  const rid = (hit && hit.role && hit.role.id) || zxRolePick || '';
  if(!rid){ toast('自动填入已跳过：没有目标角色（先复制 UID 或在下拉框选目标角色）'); return false; }
  /* 等这一帧的 toast / 结果表先画出来，再让后端写入（写入完成会走 onZxApplyStaged 再 toast 一次） */
  setTimeout(function(){ zxNativeOp('autoFillScan', rid); }, 0);
  return true;
}
function onZxMacroStatus(msg){
  zxMacroText = msg || '';
  const el = document.getElementById('macroStatus');
  if(el) el.textContent = zxMacroText;
}
function onZxStatus(st){
  const wasMatch = !!(zxStatus && zxStatus.matchMode);
  zxStatus = st;
  if(st.keys) zxKeys = st.keys;
  zxSyncRoleByUid(st.boundUid);   // 复制到库内 UID → 自动把回填目标切到该角色
  if(wasMatch !== !!(st && st.matchMode) && typeof render==='function') render(true);
  else screenRefresh();
}
function onZxKeys(obj){
  zxKeys = obj;
  screenRefresh();
}
function onZxOverlayCfg(cfg){
  zxOverlayCfg = cfg;
  screenRefresh();
}
function onZxMatch(obj){
  zxMatch = obj;
  screenRefresh();
  toast('任务匹配特征已加载：'+((obj.category)||'')+'，请按行号人工匹配周常任务');
}
function zxRenderBackupList(){
  const box = document.getElementById('backupList');
  if(!box) return;
  if(!zxBackups.length){ box.innerHTML='<div class="zx-note">暂无旧档。保存一次任务匹配后会自动生成。</div>'; return; }
  box.innerHTML = zxBackups.map(function(b){
    const ch = (b.changes||[]).map(function(x){ return '<li>'+esc(x)+'</li>'; }).join('');
    return '<div class="zx-sec" style="margin:0 0 10px"><div>'+
      '<b>'+esc(b.at||'')+'</b> · v'+esc(b.oldVersion)+' → v'+esc(b.newVersion)+
      (b.track?(' · '+esc(b.track)):'')+' · '+esc(b.reason||'')+'</div>'+
      '<details><summary>改动选项（'+((b.changes||[]).length)+' 项）</summary><ul style="margin:4px 0 8px">'+ch+'</ul></details>'+
      '<div class="zx-toolbar zx-screen-bar">'+
      '<button class="zx-btn" data-act="scr-backup-restore" data-file="'+esc(b.file)+'" data-data="0">只回滚任务匹配基底</button>'+
      (b.hasData?'<button class="zx-btn on" data-act="scr-backup-restore" data-file="'+esc(b.file)+'" data-data="1">回滚基底 + 当时存档</button>':'')+
      '</div></div>';
  }).join('');
}
function onZxBackupList(obj){
  zxBackups = (obj && obj.items) || [];
  zxRenderBackupList();
}
function onZxBindRole(obj){
  const list = allRoles();
  const hit = list.find(x=>x.role.id===obj.roleId);
  if(!hit) return;
  hit.role.uid = obj.uid;
  save(true);
  /* 刚才 UID 还没绑定角色时下拉框是留空的；绑定后重新按当前 UID 对齐回填目标 */
  zxAutoUid = '';
  const curUid = (zxStatus && zxStatus.boundUid) || obj.uid;
  zxSyncRoleByUid(curUid);
  render();
  toast('✓ 已绑定：'+hit.role.name+' ↔ UID 尾号 '+String(obj.uid||'').slice(-4)+'（UID + 文字昵称配对，已写入 data.json）');
}
/* 左下角昵称识别 + 职业图标匹配成功：自动把职业写进同名角色（后端确认过同名唯一、UID 不冲突） */
function onZxRoleJob(obj){
  if(!obj || !obj.job) return;
  const list = allRoles();
  const hit = (obj.roleId && list.find(x=>x.role.id===obj.roleId))
    || list.find(x=>x.role.name===obj.name);
  if(!hit) return;
  /* 职业匹配只在角色「无职业」时做：已有职业的角色一律不覆盖 */
  if((hit.role.job||'').trim()) return;
  hit.role.job = obj.job;
  save();
  render();
  toast('✓ 昵称「'+(obj.name||hit.role.name)+'」自动匹配职业：'+obj.job+'（'+hit.role.name+'，图标匹配 '+Number(obj.score||0).toFixed(2)+'）');
}
function onZxApplyStaged(obj){
  const list = allRoles();
  /* 目标角色：读屏页「回填到所选角色」显式带 roleId（下拉框所选，可和当前 UID 不是同一个角色）；
     悬浮窗「填入」/ 自动填入只带 roleUid → 按 UID 找角色 */
  const hit = (obj && obj.roleId && list.find(x=>x.role.id===obj.roleId))
    || list.find(x=>String(x.role.uid||'')===String(obj.roleUid||''));
  if(!hit) return;
  zxScanResult = null;   /* 本次暂存已写入：清掉旧的「识别当前画面」结果，避免之后再被当成暂存写一次 */
  const rid = hit.role.id;
  const isAuto = !!obj.auto;
  /* 自动填入：写「当前周 / 今天」，不受页面正在翻看历史周期影响；手动回填保持原行为（写到当前查看周期） */
  const wk = (isAuto && typeof weekKeyOf==='function' && typeof todayStr==='function') ? weekKeyOf(todayStr(0)) : viewWeek;
  const dayK = typeof todayStr==='function' ? todayStr(0) : viewDate;
  const nowMs = Date.now();
  const src = isAuto ? 'auto' : 'manual';
  const prevRoleMeta = (data.zxMeta && data.zxMeta.roles && data.zxMeta.roles[rid])
    ? JSON.parse(JSON.stringify(data.zxMeta.roles[rid])) : null;
  const snap = {roleId:rid, roleName:hit.role.name, auto:isAuto, at:nowMs, changes:0, tasks:[], bag:[], prevRoleMeta:prevRoleMeta};
  let n=0, nb=0, nd=0, same=0;

  /* 只写「真正变化」的项；旧值存进撤销快照（按原始存储恢复，避免破坏累计型任务）；同时记读屏时间戳 data.zxMeta */
  function writeTask(mode, k, tid, max, val, conf){
    const ex = data.exceptions[mode] || (data.exceptions[mode]={});
    const key = rid+'|'+tid;
    const oldRaw = (ex[k] && ex[k][key]!==undefined) ? ex[k][key] : null;
    const oldVal = getVal(mode, k, rid, tid, max);
    const nv = Math.max(0, Math.min(max, +val||0));
    if(oldVal === nv){ same++; return false; }
    const metaKey = rid+'|'+k+'|'+tid;
    const oldMeta = zxMetaEnsure().tasks[metaKey];
    snap.tasks.push({mode:mode, k:k, key:key, old:oldRaw,
      metaKey:metaKey, oldMeta:(oldMeta===undefined?null:JSON.parse(JSON.stringify(oldMeta)))});
    setVal(mode, k, rid, tid, max, nv);
    zxMetaSet('tasks', metaKey, {at:nowMs, src:src, val:nv, conf:(+conf||0)});
    snap.changes++;
    return true;
  }
  (obj.rows||[]).forEach(function(r){
    const t = (data.tasks.weekly||[]).find(x=>x.id===r.taskId);
    if(!t) return;
    if(writeTask('weekly', wk, t.id, t.max, r.val, r.conf)) n++;
  });

  /* 包裹资源（资源代币页 / 普通页截图）：写入 role.bag.cap / coin / money / item，值相同跳过 */
  let bagChanged = false;
  const bg = obj.bag;
  if(bg && typeof bg==='object'){
    const bag = hit.role.bag || (hit.role.bag = {});
    const bagSet = function(kind, name, nv){
      const old = (bag[kind] && bag[kind][name]!==undefined) ? bag[kind][name] : undefined;
      const metaKey = rid+'|'+kind+'|'+name;
      const oldMeta = zxMetaEnsure().bag[metaKey];
      snap.bag.push({kind:kind, name:name, had: old!==undefined,
        old: old===undefined ? null : (typeof old==='object' ? JSON.parse(JSON.stringify(old)) : old),
        metaKey:metaKey, oldMeta:(oldMeta===undefined?null:JSON.parse(JSON.stringify(oldMeta)))});
      if(!bag[kind]) bag[kind]={};
      bag[kind][name] = (typeof nv==='object') ? JSON.parse(JSON.stringify(nv)) : nv;
      zxMetaSet('bag', metaKey, {at:nowMs, src:src,
        val:(typeof nv==='object') ? JSON.parse(JSON.stringify(nv)) : nv});
      snap.changes++; bagChanged = true;
    };
    Object.keys(bg.cap||{}).forEach(function(nm){
      const o = bg.cap[nm] || {};
      const got = parseInt(o.got, 10), mx = parseInt(o.max, 10);
      if(!(got>=0) || !(mx>=0)) return;
      const cur = bag.cap && bag.cap[nm];
      if(cur && cur.got===got && cur.max===mx){ same++; return; }
      bagSet('cap', nm, {got: got, max: mx}); nb++;
    });
    Object.keys(bg.coin||{}).forEach(function(nm){
      const v = String(bg.coin[nm]==null?'':bg.coin[nm]).trim();
      if(!v) return;
      if(bag.coin && bag.coin[nm]!==undefined && String(bag.coin[nm])===v){ same++; return; }
      bagSet('coin', nm, v); nb++;
    });
    Object.keys(bg.money||{}).forEach(function(nm){
      const v = String(bg.money[nm]==null?'':bg.money[nm]).trim();
      if(!v) return;
      if(bag.money && bag.money[nm]!==undefined && String(bag.money[nm])===v){ same++; return; }
      bagSet('money', nm, v); nb++;
    });
    Object.keys(bg.item||{}).forEach(function(nm){
      const o = bg.item[nm] || {};
      const a = parseInt(o.bag, 10), s2 = parseInt(o.store, 10);
      if(!(a>=0) && !(s2>=0)) return;
      const nv = {bag: a>=0?a:0, store: s2>=0?s2:0};
      const cur = bag.item && bag.item[nm];
      if(cur && cur.bag===nv.bag && cur.store===nv.store){ same++; return; }
      bagSet('item', nm, nv); nb++;
    });
  }

  /* 日常任务（风云箱子·破雾玄视浮层「当前累积剩余可领 N/3」）：写入今天这一格的进度 */
  (obj.daily||[]).forEach(function(r){
    const t = (data.tasks.daily||[]).find(x=>x.id===r.taskId);
    if(!t) return;
    if(writeTask('daily', dayK, t.id, t.max, r.val, r.conf)) nd++;
  });

  if(snap.changes>0){
    zxMetaEnsure().roles[rid] = {at:nowMs, src:src, n:snap.changes};
    zxLastApply = snap;      /* 记下撤销快照（只保留最近一次） */
    save();                  /* 任务/资源/时间戳一起落盘（内部 700ms 防抖 POST /api/data） */
    render();
  }
  const parts = [];
  if(n) parts.push(n+' 项周常');
  if(nb) parts.push(nb+' 项资源');
  if(nd) parts.push(nd+' 项日常');
  if(snap.changes>0){
    toast((isAuto?'自动填入 ':'已写入 ')+hit.role.name+(parts.length?(' '+parts.join(' + ')):'')+
      '（已保存到 data.json'+(same?(' · '+same+' 项无变化已跳过'):'')+'）');
  } else {
    toast((isAuto?'自动填入：数值没有变化，未重复写入':'没有需要写入的变化')+'（'+hit.role.name+'）');
  }
}

/* 撤销上一次填入 / 自动填入：按快照把原始存储恢复成旧值 */
function zxUndoLastApply(){
  if(!zxLastApply) return toast('还没有可撤销的填入记录');
  const u = zxLastApply;
  const hit = allRoles().find(x=>x.role.id===u.roleId);
  if(!hit){ zxLastApply = null; return toast('撤销失败：角色已不存在'); }
  let n = 0;
  (u.tasks||[]).forEach(function(s){
    const ex = data.exceptions[s.mode] || (data.exceptions[s.mode]={});
    if(s.old===null || s.old===undefined){
      if(ex[s.k]){ delete ex[s.k][s.key]; if(!Object.keys(ex[s.k]).length) delete ex[s.k]; }
    } else {
      if(!ex[s.k]) ex[s.k]={};
      ex[s.k][s.key] = s.old;
    }
    if(s.metaKey) zxMetaSet('tasks', s.metaKey, s.oldMeta===undefined ? null : s.oldMeta);
    n++;
  });
  (u.bag||[]).forEach(function(s){
    const bag = hit.role.bag; if(!bag) return;
    if(!s.had || s.old===null){ if(bag[s.kind]) delete bag[s.kind][s.name]; }
    else { if(!bag[s.kind]) bag[s.kind]={}; bag[s.kind][s.name] = s.old; }
    if(s.metaKey) zxMetaSet('bag', s.metaKey, s.oldMeta===undefined ? null : s.oldMeta);
    n++;
  });
  /* 角色最近读屏时间：恢复成写入前的记录（没有就删掉） */
  if(u.prevRoleMeta===null || u.prevRoleMeta===undefined) delete zxMetaEnsure().roles[u.roleId];
  else zxMetaEnsure().roles[u.roleId] = u.prevRoleMeta;
  zxLastApply = null;
  save(); render(true);
  toast('已撤销上次填入：'+hit.role.name+' 恢复 '+n+' 项旧值');
}

function zxSaveMatchFromPage(){
  if(!zxMatch) return;
  const rows = [];
  (zxMatch.rows||[]).forEach(function(m,i){
    const el = function(f){ return document.querySelector('[data-mrow="'+i+'"][data-mfield="'+f+'"]'); };
    const g = function(f){ const e=el(f); return e?e.value:''; };
    const tid = g('taskId') || m.taskId;
    const nmEl = el('name'), mxEl = el('max');
    let nm = String(nmEl?nmEl.value:'').trim();
    let mx = parseInt(mxEl?mxEl.value:'',10);
    if(!(mx>=1)) mx = 1;
    let t = (data.tasks.weekly||[]).find(x=>x.id===tid);
    const nameEdited = nmEl && nm !== String(nmEl.dataset.orig||'');
    const maxEdited = mxEl && mx !== parseInt(mxEl.dataset.orig||'0',10);
    /* 只选对应关系时不覆盖设置里已键入的任务名/上限；只有主动改动输入框才覆盖 */
    if(!t){ t = {id:tid, name:nm||m.name||'新任务', alias:'', max:mx, track:zxMatch.track}; data.tasks.weekly.push(t); }
    else {
      if(nameEdited && nm) t.name = nm;
      if(maxEdited) t.max = mx;
    }
    rows.push({fp:m.fpHex, taskId:tid, name:t.name, max:t.max||mx});
  });
  save(true);
  if(typeof zxNativeOp==='function') zxNativeOp('saveMatch', JSON.stringify({track:zxMatch.track, rows:rows}));
  zxMatch = null;
  render();
  toast('已保存任务匹配并同步到编辑页');
}
