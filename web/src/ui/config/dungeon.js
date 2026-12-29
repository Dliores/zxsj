/* ui/config/dungeon.js —— 编辑页 · 打本配置面板 */
'use strict';

/* 打本配置：四类副本 → 具体副本名 / 每日|每周限制 / 活跃 / 层数 */
function dungeonConfigHTML(){
  const cfg=dungeonCfg();
  let s='<div class="zx-sec"><h3>打本 · 副本配置</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">'+
    '副本类别（默认 5人小队 / 10人团本 / 25人动态 / 5人天虚秘境，可改名、增删，打本页面会按这里的顺序和名字自动显示）。每个副本填<b>名字</b>、设<b>限制（每日一次 / 每周一次 / 不限次数）</b>、打一次给的<b>活跃度</b>。'+
    '<b>每日一次</b>：当天打一次给「活跃 + 特殊掉落」，再打不给（不能重复添加）；<b>每周一次</b>同理按周算；<b>不限次数</b>：每次打都给。<br>'+
    '天虚秘境这类有多层的，在「层数」里用逗号分开（如 第1层,第2层,第3层），打本页会逐层列出。<br>'+
    '<b>特殊掉落</b>：打一次自动累加「每次掉落个数」，所有副本加起来累计到「总上限」即可（如上限 10、已有 9 个，再打个掉 2 个的本仍显示 10）；周活跃已达标但没攒满时会在打本页顶部和左侧提醒。<br>'+
    '<b>活跃归类</b>：整块打本活跃自动归类——每日本进日常活跃，每周本/不限次数进周常活跃，按各副本的有效次数×活跃计算，不遗漏、也不双算。</div>'+
    '<div class="zx-item" style="margin-bottom:10px"><span class="lbl">特殊掉落名称</span>'+
    '<input type="text" data-edit="dg-dropname" value="'+esc(cfg.dropName||'特殊掉落')+'" placeholder="如 银两袋子" style="flex:0 0 140px">'+
    '<span class="lbl" style="margin-left:12px">每个值</span>'+
    '<input type="number" class="dg-dropv" data-edit="dg-bagval" value="'+(+cfg.bagVal||0)+'" min="0" max="99999999" title="每个袋子值多少两（用于预期收益）" style="flex:0 0 98px">'+
    '<span class="unit">两</span>'+
    '<span class="lbl" style="margin-left:12px">总上限</span>'+
    '<input type="number" class="dg-dropv" data-edit="dg-dropmaxtotal" value="'+(+cfg.dropMaxTotal||0)+'" min="0" max="99999" title="这些副本最多能掉几个；0=不提醒" style="flex:0 0 84px"></div>';
  (cfg.cats||[]).forEach((cat,ci)=>{
    s+='<div class="dg-cfg-cat"><div class="dg-cfg-hd">'+
       '<input type="text" data-edit="dg-cat-name" data-ci="'+ci+'" value="'+esc(cat.name)+'" title="副本类别名">'+
       '<span class="cnt">'+(cat.dungeons||[]).length+' 个副本</span>'+
       '<button class="zx-del" data-act="dg-del-cat" data-ci="'+ci+'" title="删除该类别">✕</button></div>';
    (cat.dungeons||[]).forEach((dg,di)=>{
      s+='<div class="dg-cfg-row">'+
         '<input type="text" data-edit="dg-name" data-ci="'+ci+'" data-di="'+di+'" value="'+esc(dg.name)+'" placeholder="副本名" title="副本名">'+
         '<select data-edit="dg-limit" data-ci="'+ci+'" data-di="'+di+'" title="限制">'+
           '<option value="daily"'+(dg.limit==='daily'||!dg.limit?' selected':'')+'>每日一次</option>'+
           '<option value="weekly"'+(dg.limit==='weekly'?' selected':'')+'>每周一次</option>'+
           '<option value="any"'+(dg.limit==='any'?' selected':'')+'>不限次数</option></select>'+
         '<input type="number" class="dg-actv" data-edit="dg-act" data-ci="'+ci+'" data-di="'+di+'" value="'+(+dg.act||0)+'" min="0" max="9999" title="打一次给的活跃度">'+
         '<span class="lbl">活跃</span>'+
         '<span class="lbl">掉</span>'+
         '<select data-edit="dg-dropper" data-ci="'+ci+'" data-di="'+di+'" title="打一次给几个袋子；0=不给袋子" style="flex:0 0 60px">'+[0,1,2,3,4].map(v=>'<option value="'+v+'"'+((+dg.dropPer||1)===v?' selected':'')+'>'+v+'个</option>').join('')+'</select>'+
    '<input type="number" class="dg-dropv" data-edit="dg-floormin" data-ci="'+ci+'" data-di="'+di+'" value="'+(+dg.floorMin||'')+'" min="0" max="99" placeholder="保底层" title="保底层数：达到该层数才给袋子；留空=任意层都给（天墟用）">'+
    '<select data-edit="dg-actgate" data-ci="'+ci+'" data-di="'+di+'" title="打这本给的活跃，要不要也卡保底层数" style="flex:0 0 78px">'+
      '<option value="any"'+(dg.actGate!=='floor'?' selected':'')+'>活跃:任意</option>'+
      '<option value="floor"'+(dg.actGate==='floor'?' selected':'')+'>活跃:≥保底</option>'+
    '</select>'+
         '<input type="text" class="dg-lvs" data-edit="dg-levels" data-ci="'+ci+'" data-di="'+di+'" value="'+esc((dg.levels||[]).join(','))+'" placeholder="层数(逗号分开)" title="有多层才填，逗号分开">'+
         '<button class="zx-del" data-act="dg-del" data-ci="'+ci+'" data-di="'+di+'" title="删除该副本">✕</button></div>';
    });
    s+='<button class="zx-add" data-act="dg-add" data-ci="'+ci+'">+ 添加副本到「'+esc(cat.name)+'」</button></div>';
  });
  s+='<button class="zx-add" data-act="dg-add-cat">+ 添加副本类别</button></div>';
  return s;
}
