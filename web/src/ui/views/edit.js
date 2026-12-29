/* ui/views/edit.js —— 「编辑」页骨架：节点头 / 角色 chips / 下级编辑 */
'use strict';

function detailSpanLabel(){ return detailSpan==='res'?'资源':(detailSpan==='all'?'周活跃':(detailSpan==='daily'?'日常':'周常')); }

/* 编辑页：节点头 + 角色 chips（增删双击） */
function jobOptions(cur){ return '<option value="">职业</option>'+jobNames().map(j=>'<option value="'+esc(j)+'"'+(cur===j?' selected':'')+'>'+esc(j)+'</option>').join('')+(cur&&jobNames().indexOf(cur)<0?'<option value="'+esc(cur)+'" selected>'+esc(cur)+'（已移除职业）</option>':''); }
function roleChipsHTML(node){
  let s='<div class="edit-roles">';
  node.roles.forEach((c,ci)=>{
    s+='<div class="zx-role-chip">'+
      '<input class="rn" type="text" data-edit="role-name" data-node="'+node.id+'" data-ci="'+ci+'" value="'+esc(c.name)+'" title="角色昵称">'+
      '<input class="ru" type="text" data-edit="role-uid" data-node="'+node.id+'" data-ci="'+ci+'" value="'+esc(c.uid||'')+'" placeholder="UID" title="UID（可填可不填）">'+
      '<select class="rj" data-edit="role-job" data-node="'+node.id+'" data-ci="'+ci+'" title="职业（可填可不填）">'+jobOptions(c.job)+'</select>'+
      '<button class="zx-del dbl" data-dbl="del-role" data-node="'+node.id+'" data-ci="'+ci+'" title="双击弹出确认删除角色（同时清除该角色全部数据）">✕</button></div>';
  });
  s+='<button class="zx-mini dbl" data-dbl="add-role" data-node="'+node.id+'" title="点击添加角色（昵称 + 可选 UID/职业）">＋ 添加角色</button></div>';
  return s;
}
function mcEditRow(node){
  const i=mcInfo(node);
  let h='<div class="mc-row"><span>月卡</span>'+
    '<input type="text" inputmode="numeric" value="'+i.days+'" data-edit="mc-days" data-node="'+node.id+'" title="照倒计时填 6 位：天天时时分分（如 151213 = 15天12小时13分）；或填天数（如 30）">'+
    '<button data-act="mc-set" data-node="'+node.id+'">录入/重设</button>'+
    '<button data-act="mc-renew" data-node="'+node.id+'">续费 +'+MC_RENEW_DAYS+' 天</button>';
  if(i.end) h+='<span>到期 '+esc(i.end)+(i.endMs!==null?(' · 剩 '+clockHTML(i.endMs)):'')+'</span>';
  else h+='<span>（未录入）</span>';
  h+='<button class="'+(i.cold?'on':'')+'" data-act="mc-cold" data-node="'+node.id+'" title="统计不计、打卡页不显示，数据保留、可随时重拾">'+(i.cold?'✓ 打入冷宫':'暂时打入冷宫')+'</button>';
  h+='</div>';
  return h;
}
function nodeEditHead(node,isRoot){
  const cls=isRoot?'zx-tree-reg':'';
  let h='<div class="'+cls+'"><div class="r2">'+
    '<input type="number" class="ord-input" data-edit="node-ord" data-node="'+node.id+'" value="'+(node.ord||'')+'" min="1" max="9999" title="排号：数字小的排前面（打卡/总览/编辑都按这个顺序）">'+
    '<input type="text" data-edit="node-name" data-node="'+node.id+'" value="'+esc(node.name)+'">'+
    '<button class="zx-mini" data-act="add-child" data-node="'+node.id+'" title="在当前大区下新增一个下级合区">+ 增加大区</button>'+
    (isRoot?'<button class="zx-del dbl" data-dbl="del-node" data-node="'+node.id+'" title="双击弹出确认删除大区（含下级角色与全部数据）">✕</button>':'')+
    '</div>'+roleChipsHTML(node)+mcEditRow(node)+'</div>';
  return h;
}
function childrenEditHTML(node){
  if(!node.children.length) return '';
  let h='<div class="child-list">';
  sortNodes(node.children).forEach(ch=>{
    const open=openNodes.has(ch.id);
    h+='<div class="zx-tree-sub"><div class="rsub" data-act="toggle-node" data-node="'+ch.id+'" title="点击展开/折叠">'+
      '<span class="tw">'+(open?'▾':'▸')+'</span><span class="ord-tag">'+(ch.ord||'—')+'</span><span class="nm">'+esc(ch.name)+'</span>'+
      '<span class="cnt">'+ch.roles.length+' 角色'+(ch.children.length?' · '+ch.children.length+' 下级':'')+'</span></div>';
    if(open){
      h+='<div class="sub-edit">'+nodeEditHead(ch,false)+childrenEditHTML(ch)+
         '<button class="zx-mini" data-act="add-child" data-node="'+ch.id+'" title="在此合区下再加下级">+ 增加下级合区</button></div>';
    }
    h+='</div>';
  });
  return h+'</div>';
}
function editViewHTML(){
  let h=themeConfigHTML()+regionSortPanelHTML()+jobConfigHTML()+
    '<div class="zx-sec"><h3>手机号 → 大区 → 合区（可无限下级） → 角色</h3>'+
        '<div class="zx-note" style="margin:0 2px 10px">手机号<b>默认折叠</b>，点标题展开，展开后内容不变；数量不固定，随时添加。角色「添加」<b>单击</b>「＋ 添加角色」即可弹窗填昵称 + 可选 UID，删除仍需<b>双击 ✕</b>。每个大区/合区都有独立月卡倒计时。</div>';
  h+='<div class="zx-addrow" style="margin-bottom:10px">'+
     '<button class="zx-add" data-act="add-acc">+ 添加手机号（自选大区）</button>'+
     '<button class="zx-add" data-act="batch-acc">+ 添加 1 个手机号（空号）</button></div>';
  data.accounts.forEach((a,ai)=>{
    const open=openAccs.has(a.id);
    const realCount=(function(){let n=0;walkVisible(a.regions,nd=>{n+=realRoles(nd).length;});return n;})();
    h+='<div class="zx-tree-acc"><div class="r1 acc-fold" data-act="toggle-acc" data-id="'+a.id+'" title="点击展开/折叠该手机号">'+
       '<span class="tw">'+(open?'▾':'▸')+'</span>'+
       '<input type="text" data-edit="acc-name" data-ai="'+ai+'" value="'+esc(a.name)+'">'+
       '<span class="cnt">'+a.regions.length+' 大区 · '+realCount+' 角色</span>'+
       '<button class="zx-mini" data-act="add-reg" data-ai="'+ai+'">+ 大区</button>'+
       '<button class="zx-del" data-act="del-acc" data-ai="'+ai+'" title="删除手机号">✕</button></div>';
    if(open){
      sortNodes(a.regions).forEach(r=>{
        h+=nodeEditHead(r,true)+childrenEditHTML(r);
      });
    }
    h+='</div>';
  });
  const sec=(m,title)=>{
    const list=data.tasks[m]||[];
    let s='<div class="zx-sec"><h3>'+title+'</h3>';
    list.forEach((t,i)=>{
      s+='<div class="zx-item"><input type="text" class="tname" value="'+esc(t.name)+'" data-edit="task-name" data-m="'+m+'" data-i="'+i+'" title="直接修改任务名称">'+
         '<input class="times" type="number" min="1" max="99" value="'+t.max+'" data-edit="task-max" data-m="'+m+'" data-i="'+i+'" title="每周/每日可做次数（满次数）">'+
         '<div class="zx-mv"><button data-act="mv-up" data-m="'+m+'" data-i="'+i+'">▲</button><button data-act="mv-dn" data-m="'+m+'" data-i="'+i+'">▼</button></div>'+
         '<button class="zx-del" data-act="del-task" data-m="'+m+'" data-i="'+i+'">✕</button></div>';
    });
    s+='<button class="zx-add" data-act="add-task" data-m="'+m+'">+ 添加任务</button></div>';
    return s;
  };
  h+=sec('daily','日常任务（每日 8 点重置）')+sec('weekly','周常任务（周三 8 点重置）');
  h+=dungeonConfigHTML();
  h+=actConfigHTML();
  h+='<div class="zx-sec"><h3>数据</h3><div class="zx-backup">'+
     '<button class="zx-bk" data-act="export-xlsx">导出 Excel（三表）</button>'+
     '<button class="zx-bk" data-act="export">导出 JSON 备份</button>'+
     '<button class="zx-bk" data-act="import">导入 JSON</button>'+
     '<button class="zx-bk danger" data-act="clear-ex">清空打卡（全部恢复未完成）</button>'+
     '<button class="zx-bk danger" data-act="reset-all">恢复初始示例</button>'+
     '</div><div class="zx-note">数据保存在本机浏览器。换电脑或清缓存前请先<b>导出备份</b>。</div></div>';
  return h;
}
