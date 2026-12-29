/* domain/monthcard.js —— 月卡倒计时：到期时刻 / 冷宫 / 续费 / 徽标 / 提醒 */
'use strict';

/* ===== 月卡倒计时（挂在大区节点上，主区/每个合区各自独立） =====
   节点字段：mc={days:30, end:'YYYY-MM-DD', endAt:毫秒时间戳, state:''|'cold'}
   显示格式：天:时:分，例如 30:00:00 / 28:15:56；归零后 00:00:00 */
function mcOf(n){ return n.mc||(n.mc={days:30,end:'',endAt:0,state:''}); }
function mcEndMs(mc){
  if(mc.endAt) return +mc.endAt;
  if(!mc.end) return null;
  /* 兼容旧数据：只有日期时按到期日 00:00 算 */
  return new Date(mc.end+'T00:00:00').getTime();
}
function clockOf(ms){
  if(ms===null||ms===undefined) return '';
  const r=Math.max(0,ms-Date.now());
  /* 按分钟向上取整，避免刚录入 30 天时因几毫秒误差显示成 29:23:59 */
  const mins=Math.ceil(r/60000);
  const d=Math.floor(mins/1440), h=Math.floor((mins%1440)/60), m=mins%60;
  return String(d).padStart(2,'0')+':'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
}
/* 带 data-clock-end 的静态文本，由定时器每秒刷新，不用整页重绘 */
function clockHTML(ms){
  if(ms===null||ms===undefined) return '';
  return '<span class="mc-clock" data-clock-end="'+ms+'">'+clockOf(ms)+'</span>';
}
function mcInfo(n){
  const mc=mcOf(n), endMs=mcEndMs(mc), remain=endMs===null?null:endMs-Date.now();
  const left=remain===null?null:Math.ceil(remain/86400000);
  return {days:+mc.days||30, end:mc.end||'', endMs:endMs, remain:remain, clock:clockOf(endMs), left:left,
    cold:mc.state==='cold',
    expired:remain!==null&&remain<=0,
    soon:remain!==null&&remain>0&&left<=3,
    renew:remain!==null&&remain<=0,       /* 归零 → 自动标「可续费月卡」 */
    locked:(mc.state!=='cold')&&remain!==null&&remain<=0};  /* 归零后不能打卡 */
}
function nodeCold(n){ const mc=n.mc; return !!(mc&&mc.state==='cold'); }
function mcSet(n,days){
  const mc=mcOf(n); let d=parseInt(days,10); if(!(d>=1)) d=30;
  mc.days=d; mc.endAt=Date.now()+d*86400000; mc.end=fmtUTC(new Date(mc.endAt));
  if(mc.state==='cold') mc.state='';
}
/* 解析月卡录入值：
   - 6 位数字「天天时时分分」= 剩余时长（如 151213 = 15天12小时13分），按当前时刻往后算到期
   - 其它（1-365）= 天数，从当前时刻算 n 天（兼容旧用法）
   返回 {ok, days, hours, mins, ms, label} */
function parseMcInput(raw){
  const s=String(raw==null?'':raw).trim();
  if(/^\d{6}$/.test(s)){
    const d=parseInt(s.slice(0,2),10), h=parseInt(s.slice(2,4),10), m=parseInt(s.slice(4,6),10);
    const ms=((d*24+h)*60+m)*60000;
    if(ms>0) return {ok:true,days:d,hours:h,mins:m,ms:ms,label:d+'天'+h+'小时'+m+'分',mode:'duration'};
  }
  let d=parseInt(s,10); if(!(d>=1)) d=30;
  return {ok:true,days:d,hours:0,mins:0,ms:d*86400000,label:d+'天',mode:'days'};
}
/* 按「剩余时长」录入：直接设置到期时刻 = 现在 + 时长 */
function mcSetRemain(n,parsed){
  const mc=mcOf(n);
  mc.days=parsed.days||1;           /* 输入框显示值，取解析出的天数；续费固定 +30 天与此无关 */
  mc.endAt=Date.now()+parsed.ms;
  mc.end=fmtUTC(new Date(mc.endAt));
  if(mc.state==='cold') mc.state='';
}
const MC_RENEW_DAYS=30;  /* 续费固定加 30 天，与当前剩余天数无关 */
function mcRenew(n){
  const mc=mcOf(n), info=mcInfo(n);
  /* 没到期：在现有到期时刻上叠 30 天；已到期/未录入：从现在起算 30 天 */
  const base=(info.endMs!==null&&!info.expired)?info.endMs:Date.now();
  mc.endAt=base+MC_RENEW_DAYS*86400000; mc.end=fmtUTC(new Date(mc.endAt));
  mc.days=MC_RENEW_DAYS;  /* 输入框显示值同步为固定 30 */
  if(mc.state==='cold') mc.state='';
}
/* 月卡徽标：可点开就地编辑（段头/打卡页/编辑页通用） */
function mcBadgeEditHTML(node){
  const i=mcInfo(node);
  let h='<div class="mc-inline"><span>月卡</span>'+
    '<input type="text" inputmode="numeric" value="'+i.days+'" data-edit="mc-days" data-node="'+node.id+'" title="照倒计时填 6 位：天天时时分分（如 151213 = 15天12小时13分）；或填天数（如 30）">'+
    '<button data-act="mc-set" data-node="'+node.id+'">录入/重设</button>'+
    '<button data-act="mc-renew" data-node="'+node.id+'">续费 +'+MC_RENEW_DAYS+' 天</button>';
  if(i.end) h+='<span>到期 '+esc(i.end)+(i.endMs!==null?(' · 剩余 '+clockHTML(i.endMs)):'')+'</span>';
  h+='<button class="'+(i.cold?'':'danger')+'" data-act="mc-cold" data-node="'+node.id+'">'+(i.cold?'✓ 已打入冷宫 · 点此恢复':'暂时打入冷宫')+'</button></div>';
  return h;
}
/* 月卡提醒：compact=true 输出侧边精简版（只留徽标，点开就地续费） */
function mcReminderHTML(compact){
  const expired=[],soon=[];
  const seen={};
  data.accounts.forEach(a=>walkVisible(a.regions,n=>{
    const i=mcInfo(n); if(i.left===null) return;  /* 未录入不提醒 */
    const key=a.id+'|'+n.id; if(seen[key]) return; seen[key]=1;
    const row={a:a,node:n,i:i};
    if(i.cold) return;              /* 冷宫节点不提醒 */
    if(i.expired) expired.push(row); else if(i.soon) soon.push(row);
  }));
  if(!expired.length&&!soon.length) return '';
  const badgeBtn=(row)=>{
    return '<span class="mc-badge '+(row.i.expired?'renew':'soon')+'" data-act="mc-badge" data-node="'+row.node.id+'" title="点开就地录入/续费">'+esc(row.a.name.replace(/^手机号\s*/,''))+' · '+esc(row.node.name)+' · '+clockHTML(row.i.endMs)+'</span>';
  };
  let h='<div class="mc-remind'+(compact?' side-mc':' mc-remind-main')+'">'+
    (compact?'':'<h4>月卡提醒 · 到期 / 即将到期（点条目就地续费或打入冷宫）</h4>');
  expired.forEach(row=>{ h+='<div class="mr-row">'+badgeBtn(row)+
    (compact?'':'<b>'+esc(row.a.name)+' / '+esc(row.node.name)+'</b>已到期 '+(row.i.end?('（'+esc(row.i.end)+'）'):'')+' · 不能打卡')+'</div>'; });
  soon.forEach(row=>{ h+='<div class="mr-row">'+badgeBtn(row)+
    (compact?'':'<b>'+esc(row.a.name)+' / '+esc(row.node.name)+'</b>剩余 '+clockHTML(row.i.endMs)+(row.i.end?('（到期 '+esc(row.i.end)+'）'):''))+'</div>'; });
  /* 就地编辑区：展开的节点 */
  if(openMcNode){ const f=findNode(openMcNode); if(f) h+=mcBadgeEditHTML(f.node); }
  h+='</div>';
  return h;
}
function mcBadge(n){
  const i=mcInfo(n), tip=' · 点开就地录入/续费/打入冷宫';
  if(i.cold) return '<span class="mc-badge cold" data-act="mc-badge" data-node="'+n.id+'" title="到期 '+esc(i.end||'未设置')+' · 数据保留，可随时恢复'+tip+'">暂时打入冷宫</span>';
  if(i.expired) return '<span class="mc-badge renew" data-act="mc-badge" data-node="'+n.id+'" title="到期 '+esc(i.end)+' · 月卡已归零，不能打卡'+tip+'">可续费月卡 · 00:00:00</span>';
  if(i.endMs!==null) return '<span class="mc-badge '+(i.soon?'soon':'')+'" data-act="mc-badge" data-node="'+n.id+'" title="到期日 '+esc(i.end)+'，剩余天数:时:分'+tip+'">月卡 '+clockHTML(i.endMs)+(i.soon?' · 即将到期':'')+'</span>';
  return '<span class="mc-badge none" data-act="mc-badge" data-node="'+n.id+'" title="点开就地录入月卡'+tip+'">月卡未录入</span>';
}
