/* ui/views/silver.js —— 银价手填面板 + 预期收益条 */
'use strict';

/* 手动填银价面板：备选项，可从 yxdr.com / 其他交易网站查比例后填进来，覆盖自动值 */
function silverManualHTML(){
  const names={};
  data.accounts.forEach(a=>a.regions.forEach(r=>{ names[r.name]=1; }));
  Object.keys(silver.rates).forEach(k=>{ names[k]=1; });
  Object.keys(manualSilver).forEach(k=>{ names[k]=1; });
  const regionOrd={}; data.accounts.forEach(a=>a.regions.forEach(r=>{ regionOrd[r.name]=ordOf(r); }));
  const keys=Object.keys(names).sort((a,b)=>(regionOrd[a]||9999)-(regionOrd[b]||9999)||a.localeCompare(b,'zh',{numeric:true}));
  let h='<div class="silver-manual"><div class="sm-hd">'+
    '<b>手动填银价（元/万银）</b><span>填了就覆盖自动值；留空则用自动源。备用查询：<a href="https://www.yxdr.com/bijiaqi/zhuxianshijie" target="_blank" rel="noopener">游戏达人网 · 诛仙世界银两比价 ↗</a></span></div><div class="sm-grid">';
  keys.forEach(function(name){
    const cur=manualSilver[name]!==undefined?manualSilver[name]:'';
    h+='<label>'+esc(name)+' <input type="number" min="0" step="0.0001" placeholder="'+
      (silver.rates[name]?silver.rates[name].toFixed(4):'自动')+'" value="'+cur+'" data-silver-region="'+esc(name)+'"></label>';
  });
  h+='</div></div>';
  return h;
}
/* 角色总览右上角「预期收益」：按大区汇总梯度+掉落，再按各大区银价换算人民币 */
function incomeBarHTML(){
  const roles=allRoles();
  const groups={};
  let tier=0,bagAmt=0,bags=0;
  roles.forEach(x=>{
    const i=incomeOf(x.role.id);
    const region=(x.root&&x.root.name)||'未分组';
    const g=groups[region]||(groups[region]={region:region,tier:0,bags:0,bagAmt:0,cnt:0});
    g.tier+=i.tier; g.bagAmt+=i.bagAmt; g.bags+=i.bags; g.cnt++;
    tier+=i.tier; bagAmt+=i.bagAmt; bags+=i.bags;
  });
  const total=tier+bagAmt;
  const totalCny=Object.keys(groups).reduce((s,k)=>s+toCny(groups[k].tier+groups[k].bagAmt,k),0);
  let srcText;
  if(silver.source==='auto') srcText='✓ 银价：7881 实时 · 更新 '+silverTimeStr();
  else if(silver.source==='cache') srcText='银价：7881 缓存 · '+silverTimeStr()+'（点↻更新）';
  else srcText='银价：内置参考价（点↻拉实时）';
  const tips='只计算：已达标的周活跃梯度奖励 + 已得特殊掉落袋子×每个袋子的价值（两）；人民币=两÷10000×该大区银价（元/万银）';
  let h='<div class="income-bar"><span class="income-tip" title="'+tips+'">预期收益（全部角色）</span>'+
    '<span>梯度 <b>'+moneyStr(tier)+'</b></span><span class="ib-sep">|</span>'+
    '<span>掉落 '+bags+'个 <b>'+moneyStr(bagAmt)+'</b></span><span class="ib-sep">|</span>'+
    '<span>合计 <b>'+moneyStr(total)+'</b></span><span class="ib-sep">|</span>'+
    '<span class="income-rmb">≈ '+cnyStr(totalCny)+'</span>'+
    '<button class="silver-refresh" data-act="silver-refresh" title="银价来源：GitHub 开源项目实时采集 7881 平台挂单，每5分钟更新一次">↻ 刷新银价</button>'+
    '<button class="silver-refresh" data-act="silver-manual-toggle" title="备用：从 yxdr.com 等比价网站查到比例后，手动填各大区银价（覆盖自动值）">手动填银价</button>'+
    '<span class="silver-src '+(silver.source==='auto'?'is-real':(silver.source==='default'?'is-fallback':''))+'" title="银价数据来源：kirarikaryuu/zxsj-silver-price（GitHub Pages），实时采集 7881 交易平台银两挂单加权均价；也可点『手动填银价』用 yxdr.com 查到的比例覆盖">'+srcText+'</span></div>';
  if(showSilverManual) h+=silverManualHTML();
  const names=Object.keys(groups).sort((a,b)=>{
    const va=groups[a].tier+groups[a].bagAmt, vb=groups[b].tier+groups[b].bagAmt; return vb-va;
  });
  if(names.length){
    h+='<div class="income-regions"><span class="income-tip silver-src" title="每个大区按自己的银价换算，合区角色并入主大区">按大区（各区银价分别换算）</span>';
    names.forEach(function(name){
      const g=groups[name], rate=rateOf(name), liang=g.tier+g.bagAmt;
      h+='<div class="ir-card"><div class="ir-hd"><span class="ir-name">'+esc(name)+'</span>'+
        '<span class="ir-rate">'+(rate?rate.toFixed(4):'—')+' 元/万银</span></div>'+
        '<div><span class="ir-val">'+moneyStr(liang)+'</span> <span class="ir-rmb">≈ '+cnyStr(toCny(liang,name))+'</span></div>'+
        '<div class="ir-sub">'+g.cnt+' 角色 · 梯度 '+moneyStr(g.tier)+' · 掉落 '+g.bags+'个</div></div>';
    });
    h+='</div>';
  }
  return h;
}
