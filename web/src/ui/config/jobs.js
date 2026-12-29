/* ui/config/jobs.js —— 编辑页 · 职业配置面板（C / T / 奶） */
'use strict';

/* 职业配置：基础职业 + 自定义增删 + C/T/奶 定位 */
function jobConfigHTML(){
  const jobs=jobsCfg();
  let h='<div class="zx-sec"><h3>职业与定位</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">职业下拉（加角色时选）来自这里；可改名、删除、添加新职业。<b>C / T / 奶</b> 勾选决定打本页按定位筛选时该职业算不算（可多选）。</div>'+
    '<div class="job-cfg-list">';
  jobs.forEach((j,i)=>{
    const pos=[['C','C'],['T','T'],['milk','奶']].map(([k,label])=>
      '<button class="job-pos'+(j[k]?' on':'')+'" data-act="job-pos" data-i="'+i+'" data-pos="'+k+'" title="切换「'+esc(j.name)+'」是否算'+label+'">'+label+'</button>').join('');
    h+='<div class="job-cfg-row">'+
       '<input type="text" data-edit="job-name" data-i="'+i+'" value="'+esc(j.name)+'" placeholder="职业名" title="职业名（改后角色上的职业需手动同步）" style="flex:0 0 100px">'+
       '<span class="lbl">定位</span>'+pos+
       '<button class="zx-del" data-act="job-del" data-i="'+i+'" title="删除该职业">✕</button></div>';
  });
  h+='</div><button class="zx-add" data-act="job-add">+ 添加职业</button></div>';
  return h;
}

