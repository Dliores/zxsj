/* state/migrate.js —— 历史版本 v2~v7 兼容迁移 */
'use strict';

function normRole(c){ return {id:c.id||uid('c'),name:c.name||'角色',uid:c.uid||'',job:c.job||''}; }
function nodeFromV4(r){
  return {id:r.id||uid('n'),name:r.name||'新大区',roles:(r.roles||[]).map(normRole),
    children:(r.subs||[]).map(s=>({id:s.id||uid('n'),name:s.name||'新合区',roles:(s.roles||[]).map(normRole),children:[]}))};
}
function nodeFromV3(r){
  const gs=r.groups||[]; let mi=gs.findIndex(g=>/\(主\)/.test(g.name)); if(mi<0) mi=0;
  const main=gs[mi];
  return {id:r.id||uid('n'),name:r.name||'新大区',roles:(main&&main.roles||[]).map(normRole),
    children:gs.filter((_,i)=>i!==mi).map(g=>({id:g.id||uid('n'),name:g.name||'新合区',roles:(g.roles||[]).map(normRole),children:[]}))};
}
function nodeFromV2(r){ return {id:r.id||uid('n'),name:r.name||'新大区',roles:(r.roles||[]).map(normRole),children:[]}; }

/* v6 → v7：打卡语义反转
   v6：exceptions 存「未完成例外」，无记录 = 已完成
   v7：exceptions 存「实际完成进度」，无记录 = 未完成（0），完成一个勾一个
   迁移时把 v6 已有周期里没记录的项补成 max，历史完成状态不丢；新周期起默认未完成 */
function exToV7(d){
  if((d.version||1)>=7) return;
  const roles=[];
  d.accounts.forEach(a=>walk(a.regions,n=>realRoles(n).forEach(c=>roles.push(c))));
  ['daily','weekly'].forEach(m=>{
    const ex=(d.exceptions||{})[m]||{};
    Object.keys(ex).forEach(k=>{
      (d.tasks[m]||[]).forEach(t=>roles.forEach(c=>{
        const key=c.id+'|'+t.id;
        if(ex[k][key]===undefined) ex[k][key]=t.max;
      }));
    });
  });
  d.version=7;
}
/* 迁移 v2/v3/v4 -> v5（递归树） */
function migrate(d){
  if(!d||!d.accounts||!d.tasks) return null;
  /* v8 -> v9：大区/小区加序号 ord（同级内 1..N），老数据按当前顺序编号，保持原顺序 */
  (d.accounts||[]).forEach(a=>{
    (function rec(nodes){
      nodes.forEach((n,i)=>{
        if(n.ord===undefined||n.ord===null||n.ord==='') n.ord=i+1;
        rec(n.children||[]);
      });
    })(a.regions||[]);
  });
  if(!Array.isArray(d.jobs)) d.jobs=clone(DEFAULT_JOBS);  /* v9：职业表（可增删改+定位） */
  if(!d.exceptions) d.exceptions={daily:{},weekly:{}};
  /* 风云箱子：每天 8 点 +1、最多累计 3 个。老存档里手动建的是 max=1，只自动修正一次，
     之后用户自己改次数不会被覆盖。 */
  if(!d._fyBoxFix){
    const fy=(d.tasks.daily||[]).find(t=>t.name==='风云箱子');
    if(fy && fy.max<3) fy.max=3;
    d._fyBoxFix=true;
  }
  if(!d.act) d.act=clone(DEFAULT_ACT);          /* v5 -> v6：补活跃配置 */
  if(d.act.target===undefined) d.act.target=2000;
  if(!Array.isArray(d.act.daily)) d.act.daily=clone(DEFAULT_ACT.daily);
  if(!Array.isArray(d.act.weekly)) d.act.weekly=clone(DEFAULT_ACT.weekly);
  if(!Array.isArray(d.act.tiers)) d.act.tiers=clone(DEFAULT_ACT.tiers);
  (d.act.tiers||[]).forEach(t=>{ if(t.val===undefined) t.val=0; });  /* 梯度奖励的数值（两） */
  if(!Array.isArray(d.act.priority)) d.act.priority=[];
  if(!Array.isArray(d.act.remindTasks)) d.act.remindTasks=[];
  if(d.act.remindGap===undefined) d.act.remindGap=0;
  /* v7 -> v8：补打本配置（老数据不丢，直接挂默认四类） */
  if(!d.dungeons || !Array.isArray(d.dungeons.cats)) d.dungeons=clone(DEFAULT_DUNGEONS);
  if(!d.dungeons.prog) d.dungeons.prog={};
  if(!d.dungeons.drops) d.dungeons.drops={};
  if(d.dungeons.selRole===undefined) d.dungeons.selRole='';
  if(d.dungeons.sortBy===undefined) d.dungeons.sortBy='';
  if(d.dungeons.dropName===undefined) d.dungeons.dropName='特殊掉落';
  if(d.dungeons.dropMaxTotal===undefined) d.dungeons.dropMaxTotal=10;  /* 全局总上限：所有副本加起来最多掉几个 */
  if(d.dungeons.bagVal===undefined) d.dungeons.bagVal=20000;  /* 每个袋子值多少两 */
  if(!Array.isArray(d.dungeons.catsOrder)) d.dungeons.catsOrder=[];
  (d.dungeons.cats||[]).forEach(c=>(c.dungeons||[]).forEach(dg=>{
    if(dg.act===undefined) dg.act=0;
    if(dg.dropPer===undefined) dg.dropPer=1;
    if(dg.dropMax===undefined) dg.dropMax=0;
  }));
  /* 拍卖竞价配置 */
  if(!d.auction) d.auction=clone(DEFAULT_AUCTION);
  if(d.auction.price===undefined) d.auction.price=DEFAULT_AUCTION.price;
  if(d.auction.people===undefined) d.auction.people=DEFAULT_AUCTION.people;
  if(d.auction.bid===undefined) d.auction.bid=0;
  if(d.auction.fee===undefined) d.auction.fee=0.05;
  if(d.auction.buyout===undefined) d.auction.buyout=0;
  if(d.auction.minInc===undefined) d.auction.minInc=10000;
  if(d.auction.otherBid===undefined) d.auction.otherBid=0;
  /* 多开协作（新工程新增）：老存档补默认值，不改变已有数据
     multi = {enabled, region, picks:[{accId,roleId}], saved:[{id,name,region,picks,at}], subtab, dg:{catId,dgId,lv}} */
  if(!d.multi || typeof d.multi!=='object') d.multi={};
  if(typeof d.multi.enabled!=='boolean') d.multi.enabled=false;
  if(typeof d.multi.region!=='string') d.multi.region='';
  if(!Array.isArray(d.multi.picks)) d.multi.picks=[];
  if(!Array.isArray(d.multi.saved)) d.multi.saved=[];
  if(['daily','weekly','dungeon','overview'].indexOf(d.multi.subtab)<0) d.multi.subtab='daily';
  if(!d.multi.dg || typeof d.multi.dg!=='object') d.multi.dg={catId:'',dgId:'',lv:''};
  if(d.multi.dg.catId===undefined) d.multi.dg.catId='';
  if(d.multi.dg.dgId===undefined) d.multi.dg.dgId='';
  if(d.multi.dg.lv===undefined) d.multi.dg.lv='';
  /* 我的计划（任务前勾选框，左侧提醒）：老存档补空表 */
  if(!d.plan || typeof d.plan!=='object') d.plan={daily:{},weekly:{}};
  if(!d.plan.daily || typeof d.plan.daily!=='object') d.plan.daily={};
  if(!d.plan.weekly || typeof d.plan.weekly!=='object') d.plan.weekly={};
  /* 读屏写入时间戳（新工程新增）：记录每次自动/手动填入 time、来源与项数，老存档补空表
     zxMeta = { tasks:{'rid|周键|tid':{at,src,val,conf}}, bag:{'rid|kind|name':{at,src,val}},
                roles:{rid:{at,src,n}} } */
  if(!d.zxMeta || typeof d.zxMeta!=='object') d.zxMeta={};
  ['tasks','bag','roles'].forEach(function(k){ if(!d.zxMeta[k] || typeof d.zxMeta[k]!=='object') d.zxMeta[k]={}; });
  /* 风云箱子完成度修正（2026-12-29）：旧读屏把浮层「当前累积剩余可领 N/3」直接当完成度写进日常，
     实际完成度 = 上限 - 剩余可领（剩余 3/3 → 完成 0/3；剩余 0/3 → 完成 3/3）。
     这里只把此前读屏自动写入、且与 zxMeta 记录一致的条目反转一次；手动打卡/手改的值不动。 */
  if(!d._fyBoxInvertFix){
    const fyBox=(d.tasks&&d.tasks.daily||[]).find(t=>t&&t.name==='风云箱子');
    if(fyBox&&fyBox.id){
      const fmx=Math.max(1,+fyBox.max||3);
      const exD=d.exceptions&&d.exceptions.daily||{};
      const metaT=d.zxMeta&&d.zxMeta.tasks||{};
      Object.keys(metaT).forEach(function(k){
        const p=k.split('|');
        if(p.length!==3 || p[2]!==fyBox.id) return;
        const m=metaT[k];
        if(!m||m.src!=='auto'||m.val===undefined||m.val===null) return;
        const row=exD[p[1]], rk=p[0]+'|'+fyBox.id;
        if(!row||row[rk]===undefined||+row[rk]!==+m.val) return;
        row[rk]=Math.max(0,Math.min(fmx,fmx-(+m.val)));
        m.val=row[rk];
      });
    }
    d._fyBoxInvertFix=true;
  }
  const v=d.version||1;
  if(v>=5 && d.accounts.every(a=>a.regions.every(r=>Array.isArray(r.roles)&&Array.isArray(r.children)))){
    d.accounts.forEach(a=>walk(a.regions,n=>n.roles.forEach(c=>{ if(c.uid===undefined) c.uid=''; if(c.job===undefined) c.job=''; })));
    exToV7(d);
    return d;
  }
  d.accounts.forEach(a=>{
    a.regions=a.regions.map(r=>{
      if(Array.isArray(r.children)) return r;
      if(Array.isArray(r.subs)) return nodeFromV4(r);
      if(Array.isArray(r.groups)) return nodeFromV3(r);
      return nodeFromV2(r);
    });
  });
  exToV7(d);
  return d;
}
function load(){
  if(IS_DEMO){
    /* 演示数据也落盘：关掉程序再打开，月卡倒计时接着上次走，不会重置成 30 天 */
    try{ const s=localStorage.getItem(DEMO_KEY); if(s){ const o=JSON.parse(s), had=!!o._fyBoxInvertFix, d=migrate(o); if(d){ if(typeof _noteMigrated==='function') _noteMigrated(had,d); return d; } } }catch(e){}
    const d=demoData(); try{ localStorage.setItem(DEMO_KEY,JSON.stringify(d)); }catch(e){} return d;
  }
  if(STANDALONE){
    /* 纯网页直开：独立键 + 单示例手机号，绝不受旧版本地缓存干扰 */
    try{ const s=localStorage.getItem(FILE_KEY); if(s){ const o=JSON.parse(s), had=!!o._fyBoxInvertFix, d=migrate(o); if(d){ if(typeof _noteMigrated==='function') _noteMigrated(had,d); return d; } } }catch(e){}
    const d=exampleData(); try{ localStorage.setItem(FILE_KEY,JSON.stringify(d)); }catch(e){} return d;
  }
  try{
    const s=localStorage.getItem(STORE_KEY);
    if(s){ const o=JSON.parse(s), had=!!o._fyBoxInvertFix, d=migrate(o); if(d){ if(typeof _noteMigrated==='function') _noteMigrated(had,d); return d; } }
  }catch(e){}
  return sampleData();
}
