/* ui/config/act.js —— 编辑页 · 活跃度配置面板 */
'use strict';

/* 活跃度配置：目标 + 日常项(任务/次数/每次活跃) + 周常项(任务/阶梯) */
function actConfigHTML(){
  const cfg=actCfg(), dTasks=data.tasks.daily||[], wTasks=data.tasks.weekly||[];
  const opts=(list,sel)=>list.map(t=>'<option value="'+t.id+'" '+(t.id===sel?'selected':'')+'>'+esc(t.name)+'</option>').join('');
  let h='<div class="zx-sec"><h3>活跃度配置（周活跃目标 · 自行决定怎么凑）</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">周活跃 = 日常活跃 + 周常活跃，达到目标即算完成。规则全由你定，不写死：日常项可改每周次数（默认 7，次数受限的项目改小），周常项可设「第 1 次给多少、第 2 次给多少…」并往下加。</div>';
  h+='<div class="zx-item"><span class="lbl">周活跃目标</span>'+
     '<input class="times" type="number" min="1" max="99999" value="'+(cfg.target||2000)+'" data-edit="act-target" style="flex:0 0 84px">'+
     '<span class="lbl">活跃</span></div>';
  /* 自定义优先任务：勾选「先做这些就能快速过 2000」的那组任务 */
  const pri=cfg.priority||[], allTasks=dTasks.concat(wTasks);
  h+='<div class="pri-sec"><h4>自定义优先任务（先做这些，简单快省事地过周活跃目标）</h4>'+
     '<div class="zx-note" style="margin:0 2px 8px">勾选一组「优先做」的任务，打卡页/明细/总览会提示<b>优先做这些任务</b>，并显示这组任务的完成度和能给的活跃，周活跃作为辅助。不勾选则不显示。</div>'+
     '<div class="pri-list">'+allTasks.map(t=>{
       const on=pri.indexOf(t.id)>=0;
       return '<label class="pri-item '+(on?'on':'')+'"><input type="checkbox" data-edit="act-priority" data-id="'+t.id+'" '+(on?'checked':'')+'>'+
         '<span>'+esc(t.name)+'</span><small>'+(t._m||(dTasks.indexOf(t)>=0?'日':'周'))+'</small></label>';
     }).join('')+'</div></div>';
  /* 说明：原「待补提醒」已从角色总览移除，改为任务前的 □「我的计划」+ 左侧提醒（data.plan）。
     remindTasks / remindGap 字段保留以兼容旧存档，不再在这里配置。 */
  h+='<h4>日常活跃（每天可做；每周计入次数，默认 7）</h4>';
  (cfg.daily||[]).forEach((r,i)=>{
    h+='<div class="act-row">'+
       '<select data-edit="act-d-task" data-i="'+i+'">'+opts(dTasks,r.taskId)+'</select>'+
       '<span class="unit">每周</span><input class="times" type="number" min="1" max="99" value="'+(r.times||7)+'" data-edit="act-d-times" data-i="'+i+'" title="每周计入次数，默认7；有次数限制的项目改小">'+
       '<span class="unit">次 ×</span><input class="actv" type="number" min="0" max="9999" value="'+(r.act||0)+'" data-edit="act-d-act" data-i="'+i+'" title="每次给多少活跃">'+
       '<span class="unit">活跃</span>'+
       '<div class="zx-mv"><button data-act="act-d-up" data-i="'+i+'">▲</button><button data-act="act-d-dn" data-i="'+i+'">▼</button></div>'+
       '<button class="zx-del" data-act="act-d-del" data-i="'+i+'">✕</button></div>';
  });
  h+='<button class="zx-add" data-act="act-d-add">+ 添加日常活跃</button>';
  h+='<h4>周常活跃（按次数阶梯给活跃，可往下加）</h4>';
  (cfg.weekly||[]).forEach((r,i)=>{
    const steps=(r.steps||[]);
    h+='<div class="act-row"><select data-edit="act-w-task" data-i="'+i+'">'+opts(wTasks,r.taskId)+'</select>'+
       '<div class="act-steps">';
    steps.forEach((v,j)=>{
      h+='<span class="act-step">第'+(j+1)+'次<input type="number" min="0" max="9999" value="'+(v||0)+'" data-edit="act-w-step" data-i="'+i+'" data-j="'+j+'">'+
         '<button class="zx-del" data-act="act-w-step-del" data-i="'+i+'" data-j="'+j+'" title="删除这一档">×</button></span>';
    });
    h+='<button class="zx-mini" data-act="act-w-step-add" data-i="'+i+'">+ 加一档</button></div>'+
       '<div class="zx-mv"><button data-act="act-w-up" data-i="'+i+'">▲</button><button data-act="act-w-dn" data-i="'+i+'">▼</button></div>'+
       '<button class="zx-del" data-act="act-w-del" data-i="'+i+'">✕</button></div>';
  });
  h+='<button class="zx-add" data-act="act-w-add">+ 添加周常活跃</button>';
  h+='<div class="zx-note">满活跃 = 日常(每周次数×每次活跃 之和) + 周常(各档活跃之和)。若满活跃仍低于目标，提示会显示「还差 X」，请继续加项或调大数值。</div>';
  /* 周活跃梯度奖励 */
  h+='<h4>周活跃梯度奖励（达到对应活跃给什么、值多少两，可增删改；会计入角色总览的预期收益）</h4>';
  (cfg.tiers||[]).slice().sort((a,b)=>(+a.at||0)-(+b.at||0)).forEach(t=>{
    const i=(cfg.tiers||[]).findIndex(x=>x.id===t.id);
    h+='<div class="act-row">'+
       '<span class="unit">达到</span><input class="times" type="number" min="1" max="99999" value="'+(t.at||0)+'" data-edit="act-tier-at" data-i="'+i+'" title="达到多少活跃">'+
       '<span class="unit">活跃 →</span>'+
       '<input type="text" data-edit="act-tier-name" data-i="'+i+'" value="'+esc(t.name||'')+'" style="flex:1;background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:6px;padding:5px 8px;font-size:12px;outline:none" placeholder="奖励名称">'+
       '<input type="number" class="times" min="0" max="9999999" value="'+(+t.val||0)+'" data-edit="act-tier-val" data-i="'+i+'" title="这个奖励值多少两" style="flex:0 0 96px">'+
       '<span class="unit">两</span>'+
       '<button class="zx-del" data-act="act-tier-del" data-i="'+i+'">✕</button></div>';
  });
  h+='<button class="zx-add" data-act="act-tier-add">+ 添加梯度</button>';
  h+='</div>';
  return h;
}

