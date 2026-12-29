/* ui/shell.js —— 顶部页签与统计条 */
'use strict';

function statHTML(){
  const roles=allRoles(), cnt=countNodes();
  const pd=pendingCount('daily',viewDate), pw=pendingCount('weekly',viewWeek);
  return '<div class="zx-stat">'+
    '<div class="s"><div class="l">账号 / 大区 / 合区</div><div class="n">'+data.accounts.length+' / '+cnt.regions+' / '+cnt.subs+'</div></div>'+
    '<div class="s"><div class="l">角色总数</div><div class="n">'+roles.length+'</div></div>'+
    '<div class="s"><div class="l">今日待补（日常）</div><div class="n '+(pd?'warn':'')+'">'+pd+'</div></div>'+
    '<div class="s"><div class="l">本周待补（周常）</div><div class="n '+(pw?'warn':'')+'">'+pw+'</div></div>'+
  '</div>';
}
function headerTabs(){ document.querySelectorAll('.zx-tab').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab)); }

