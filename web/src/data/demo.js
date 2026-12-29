/* data/demo.js —— 演示数据（?demo=1，不碰真实数据） */
'use strict';

/* 演示数据：给 6 个虚构账号、每个 5 大区，填示例昵称角色和部分打卡，只用于预览 */
function demoData(){
  const phones=['0001','0002','0003','0004','0005','0006'];
  const nick=['甲一','乙二','丙三','丁四','戊五','己六','庚七','辛八','壬九','癸十'];
  const accs=phones.map((p,i)=>{
    const a=mkAccount('手机号 '+p);
    let ni=i*3;
    a.regions.forEach((root,ri)=>{
      /* 演示月卡：让段头能看到「剩 N 天」，一个手机号里有的区快到期、有的已到期 */
      const days=[25,2,12,0,18,30][(i+ri)%6];
      root.mc={days:days||30,end:shiftDate(todayStr(0),days),endAt:Date.now()+(days||30)*86400000,state:''};
      walk([root],n=>{
        const cnt=2+(i%2); /* 每个层级 2 或 3 个角色，实际几个占几行 */
        n.roles=mkRoles(cnt).map(c=>{ c.name=nick[ni++%nick.length]; c.uid=''; c.job=JOBS[ni%JOBS.length]; return c; });
      });
    });
    return a;
  });
  const d={version:7,accounts:accs,tasks:clone(DEFAULT_TASKS),exceptions:{daily:{},weekly:{}},act:clone(DEFAULT_ACT),dungeons:clone(DEFAULT_DUNGEONS)};
  /* 演示打本：全局总上限 10，给部分角色预置进度，便于直观看到提醒 */
  d.dungeons.dropName='银两袋子';
  d.dungeons.dropMaxTotal=10;
  d.dungeons.bagVal=20000;
  const kd=todayStr(0), kw=weekKeyOf(kd);
  d.accounts.forEach((a,ai)=>walk(a.regions,n=>n.roles.forEach(c=>{
    const h=parseInt(c.id.slice(-2),36)||0;
    (d.tasks.daily||[]).forEach((t,ti)=>{ if((ai+ti+h)%4!==0)
      (d.exceptions.daily[kd]||(d.exceptions.daily[kd]={}))[c.id+'|'+t.id]=t.max; });
    (d.tasks.weekly||[]).forEach((t,ti)=>{ if((ai+ti+h)%3===0 && ti<4)
      (d.exceptions.weekly[kw]||(d.exceptions.weekly[kw]={}))[c.id+'|'+t.id]=Math.max(1,t.max-1); });
    /* 演示打本进度：前 6 个角色给不同副本预置次数+掉落 */
    if(ai<2 && h%3===0){
      const dgs=d.dungeons.cats[0].dungeons;
      dgs.forEach((dg,di)=>{
        const n=1+((h+di)%3);
        const key=dg.id+'||'+kd;
        (d.dungeons.prog[c.id]||(d.dungeons.prog[c.id]={}))[key]=n;
        (d.dungeons.drops[c.id]||(d.dungeons.drops[c.id]={}))[key]=dgBagGateOk(dg,'')?n*(+dg.dropPer||1):0;
      });
    }
  })));
  return d;
}

