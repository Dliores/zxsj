/* domain/money.js —— 银价与换算：自动源 / 缓存 / 手填 / 人民币 */
'use strict';

/* 金额显示：≥1万 用「x.xx万两」，否则「x两」 */
function moneyStr(n){
  n=+n||0;
  return n>=10000?(n/10000).toFixed(n%10000===0?0:2)+'万两':n+'两';
}

/* ===== 银价（元/万银）：来源 GitHub 开源项目，实时抓取 7881 挂单加权均价，每 5 分钟更新 ===== */
const SILVER_URL='https://kirarikaryuu.github.io/zxsj-silver-price/data.js';
const SILVER_CACHE_KEY='zxsj-silver-price-cache';
const SILVER_MANUAL_KEY='zxsj-silver-manual';
/* 内置参考价（2026-12-04 实测 7881 加权均价，元/万银）：网络不通时兜底，保证打开就有人民币金额 */
const DEFAULT_SILVER={rates:{'风华绝代':0.7254,'浮生若梦':0.7158,'一剑诛仙':0.7159,'世外桃源':0.7218,'瑶光沁雪':0.7085},update:'',fetchedAt:0,source:'default'};
let silver={rates:{},update:'',fetchedAt:0,source:''};  /* rates: 大区名 → 元/万银；source: default/cache/auto */
let manualSilver={};   /* 手动填的银价（大区名 → 元/万银），优先级高于自动源；yxdr.com 等网站查到后可填这里 */
let silverLoading=false;
let showSilverManual=false;
function loadSilver(){
  try{ const s=localStorage.getItem(SILVER_CACHE_KEY);
    if(s){ const o=JSON.parse(s); if(o&&o.rates&&Object.keys(o.rates).length)
      silver={rates:o.rates||{},update:o.update||'',fetchedAt:o.fetchedAt||0,source:'cache'}; }
    const m=localStorage.getItem(SILVER_MANUAL_KEY);
    if(m){ const o=JSON.parse(m); if(o&&typeof o==='object') manualSilver=o; }
  }catch(e){}
  if(!Object.keys(silver.rates).length) silver=Object.assign({},DEFAULT_SILVER,{rates:Object.assign({},DEFAULT_SILVER.rates)});
}
function saveSilver(){
  try{ localStorage.setItem(SILVER_CACHE_KEY,JSON.stringify(silver)); }catch(e){}
}
function saveManualSilver(){ try{ localStorage.setItem(SILVER_MANUAL_KEY,JSON.stringify(manualSilver)); }catch(e){} }
/* 拉银价：用 script 标签加载（data.js 是 window.__HISTORY__=...，天然跨域，file:// 也能用） */
function refreshSilver(manual){
  if(silverLoading) return;
  silverLoading=true;
  const btn=document.querySelector('.silver-refresh');
  if(btn){ btn.disabled=true; btn.textContent='刷新中…'; }
  if(manual) toast('正在刷新银价…');
  const done=function(ok,msg){
    silverLoading=false;
    const b=document.querySelector('.silver-refresh');
    if(b){ b.disabled=false; b.textContent='↻ 刷新银价'; }
    if(msg) toast(msg);
    if(ok) render(true);
  };
  try{
    const old=document.getElementById('silverScript'); if(old) old.remove();
    delete window.__HISTORY__;
    const sc=document.createElement('script');
    sc.id='silverScript';
    sc.src=SILVER_URL+'?t='+Date.now();
    let finished=false;
    const timer=setTimeout(()=>{ if(finished) return; finished=true;
      sc.remove(); done(false,'银价刷新超时，仍显示上次数据'); },12000);
    sc.onload=function(){
      if(finished) return; finished=true; clearTimeout(timer);
      try{
        const h=window.__HISTORY__;
        if(!h||!h.servers) throw new Error('数据格式异常');
        const rates={};
        Object.keys(h.servers).forEach(function(name){
          const s=h.servers[name];
          if(s&&s.latest&&+s.latest.avg>0) rates[name]=+s.latest.avg;
        });
        if(!Object.keys(rates).length) throw new Error('没有有效银价');
        silver={rates:rates,update:h.lastUpdate||'',fetchedAt:Date.now(),source:'auto'};
        saveSilver(); sc.remove();
        done(true,manual?('银价已刷新 · '+Object.keys(rates).length+' 个大区'):'');
      }catch(e){ sc.remove(); done(false,'银价解析失败：'+e.message); }
    };
    sc.onerror=function(){ if(finished) return; finished=true; clearTimeout(timer);
      sc.remove(); done(false,'银价源暂时不可用，仍显示上次数据'); };
    document.head.appendChild(sc);
  }catch(e){ done(false,'银价刷新失败：'+e.message); }
}
/* 取某大区银价（元/万银）：手动填 > 自动源 > 全区均价 */
function rateOf(region){
  if(manualSilver[region]!==undefined && +manualSilver[region]>0) return +manualSilver[region];
  if(silver.rates[region]!==undefined) return +silver.rates[region];
  const vals=Object.keys(silver.rates).map(k=>+silver.rates[k]).filter(v=>v>0);
  return vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:0;
}
/* 两 → 人民币：银价单位元/万银，所以 两/10000*rate */
function toCny(liang,region){ return (+liang||0)/10000*rateOf(region); }
function cnyStr(n){ n=+n||0; return '¥'+n.toFixed(2); }
function silverTimeStr(){
  if(silver.source==='default') return '内置参考价（点↻更新）';
  if(!silver.fetchedAt) return '未获取';
  const d=new Date(silver.fetchedAt);
  const t=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
  return (silver.source==='cache'?'缓存 ':'实时 ')+t;
}
