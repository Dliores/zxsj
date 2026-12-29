/* ui/views/excel.js —— Excel 总览表渲染（三表切换 / 列排序） */
'use strict';

/* ===== Excel 总览表：按大区分组，任务横铺成列，行=手机号·角色，格子直接点勾 ===== */
function ovTasks(){
  const d=(data.tasks.daily||[]).map(t=>({...t,_m:'daily'}));
  const w=(data.tasks.weekly||[]).map(t=>({...t,_m:'weekly'}));
  let all=ovSheet==='daily'?d:(ovSheet==='weekly'?w:d.concat(w));
  if(ovColOrder&&ovColOrder.length){
    const rank={}; ovColOrder.forEach((id,i)=>rank[id]=i);
    all.sort((a,b)=>{
      const ra=rank[a.id]===undefined?9999:rank[a.id], rb=rank[b.id]===undefined?9999:rank[b.id];
      return ra-rb || (a._m==='daily'?-1:1);
    });
  }
  return all;
}
function excelOverviewHTML(){
  const ts=ovTasks();
  let h='<div class="zx-toolbar">'+
        '<label>表</label>'+
        '<button class="zx-btn '+(ovSheet==='all'?'on':'')+'" data-act="ov-sheet" data-v="all">总表（日常+周常）</button>'+
        '<button class="zx-btn '+(ovSheet==='daily'?'on':'')+'" data-act="ov-sheet" data-v="daily">日常表</button>'+
        '<button class="zx-btn '+(ovSheet==='weekly'?'on':'')+'" data-act="ov-sheet" data-v="weekly">周常表</button>'+
        '<span class="zx-spacer"></span>'+
        '<button class="zx-btn gold" data-act="export-xlsx" title="把三张表导出成真实 xlsx 文件">导出 Excel</button>'+
        '<button class="zx-btn" data-act="ov-col-reset">恢复列顺序</button>'+
      '</div>';
  if(!ts.length) return h+'<div class="zx-note">任务清单为空，请到「编辑」添加。</div>';
  const k=curKey();
  /* 收集所有有效角色：按主大区分组（跨手机号合并），合区角色归到主大区下并标注来源 */
  const groups={};
  data.accounts.forEach(a=>a.regions.filter(root=>!nodeCold(root)).forEach(root=>{
    const gname=root.name;
    walkVisible([root],n=>realRoles(n).forEach(c=>{
      (groups[gname]||(groups[gname]=[])).push({a:a,node:n,role:c,root:root});
    }));
  }));
  const gnames=Object.keys(groups).sort((x,y)=>ordOf(groups[x][0].root)-ordOf(groups[y][0].root)||x.localeCompare(y,'zh',{numeric:true}));
  if(!gnames.length) return h+'<div class="zx-note">还没有角色，请到「编辑」添加真实昵称的角色。</div>';
  let thead='<tr><th class="ov-fz f-region">大区</th><th class="ov-fz f-phone">手机号</th><th class="ov-fz f-role">角色</th>';
  ts.forEach(t=>{
    thead+='<th title="'+esc(t.name)+'（满 '+t.max+'）"><span class="ov-mtag '+(t._m==='daily'?'d':'w')+'">'+(t._m==='daily'?'日常':'周常')+'</span><span>'+esc(t.name)+'</span>'+
      '<span class="mv"><button data-act="ov-col-up" data-id="'+t.id+'" title="左移">◀</button>'+
      '<button data-act="ov-col-dn" data-id="'+t.id+'" title="右移">▶</button></span></th>';
  });
  const totalLabel=ovSheet==='daily'?'日常活跃':(ovSheet==='weekly'?'周常活跃':'周活跃');
  thead+='<th class="ov-total">'+totalLabel+'</th></tr>';
  /* 手机号 → 底色序号：同一手机号同色，不同手机号不同色 */
  const accOrder=[],accColor={};
  data.accounts.forEach(a=>{ if(accOrder.indexOf(a.id)<0) accOrder.push(a.id); });
  accOrder.forEach((id,i)=>accColor[id]='ov-a'+(i%8));
  let tbody='',ri=0;
  gnames.forEach(gname=>{
    const list=groups[gname];
    list.forEach((x,xi)=>{
      const cls=accColor[x.a.id]+(xi===0?' ov-group':'');
      ri++;
      const locked=mcInfo(x.node).locked;
      tbody+='<tr class="'+cls+'"'+ctxAttrs({p:gname,s:x.a.name,pl:'大区',sl:'手机号',cnt:1,mc:mcShort(x.node),end:mcEndMs(mcOf(x.node))||0})+'>'+
        '<td class="ov-fz f-region">'+esc(gname)+'</td>'+
        '<td class="ov-fz f-phone">'+esc(x.a.name.replace(/^手机号\s*/,''))+'</td>'+
        '<td class="ov-fz f-role">'+(x.role.job?'<span class="job-badge">'+esc(x.role.job)+'</span>':'')+esc(x.role.name)+
          (x.role.uid?'<small>UID '+esc(x.role.uid)+'</small>':'')+
          (x.node!==x.root?'<small>↳ '+esc(x.node.name)+'</small>':'')+'</td>';
      ts.forEach((t,ti)=>{
        const m=t._m, kk=m==='daily'?viewDate:viewWeek;
        const v=getVal(m,kk,x.role.id,t.id,t.max), ok=v>=t.max;
        const c=ok?'ok':(v>0?'part':'miss');
        const st=ok?'✓':(v>0?(v+'/'+t.max):(t.max>1?'0':'✗'));
        tbody+='<td class="ov-cell '+c+' ov-c'+(ti%6)+(locked?' ov-locked':'')+'" '+(locked?'title="月卡已到期，不能打卡"':'data-act="cell" data-role="'+x.role.id+'" data-mode="'+m+'" data-task="'+t.id+'" title="'+esc(x.role.name+' / '+t.name)+'：左键完成一步，右键撤销一步"')+'>'+st+'</td>';
      });
      const w=weekAct(x.role.id,viewWeek);
      const totalVal=ovSheet==='daily'?w.dGot:(ovSheet==='weekly'?w.wGot:w.total);
      const totalFull=ovSheet==='daily'?w.dFull:(ovSheet==='weekly'?w.wFull:w.full);
      tbody+='<td class="ov-total '+(totalVal>=totalFull&&totalFull>0?'ok':'miss')+'" title="'+esc(x.role.name)+'：'+totalLabel+' '+totalVal+'/'+totalFull+'">'+totalVal+'</td></tr>';
    });
  });
  h+='<div class="ov-wrap" id="ovWrap"><table class="ov-table"><thead>'+thead+'</thead><tbody>'+tbody+'</tbody></table></div>';
  h+='<div class="ov-slider-hint"><span>◀ 左移</span><span>拖动滑块横向查看任务列（也可直接横向滚动表格）</span><span>右移 ▶</span></div>'+
     '<input type="range" class="ov-slider" id="ovSlider" min="0" max="1000" value="0" title="横向滚动表格">';
  h+='<div class="ov-legend"><span><i style="background:var(--jade)"></i>已完成 ✓</span>'+
     '<span><i style="background:var(--gold)"></i>次数未满</span>'+
     '<span><i style="background:var(--danger)"></i>未做 ✗</span>'+
     '<span>同一手机号一种底色，不同手机号不同色；任务列之间也有淡色差</span>'+
     '<span>表头 ◀ ▶ 可调整列顺序</span></div>';
  h+='<div class="zx-note">A 列大区（每组只写一次）、B 列手机号、C 列角色，前 3 列固定不随横向滚动；同一大区下、不同手机号的相同大区角色已合并集中显示。点格子直接打勾（次数类左键减 1、右键加满），只打卡不编辑。上方切「总表 / 日常表 / 周常表」——三张表读同一份打卡数据，改任意表其他表同步；最后一列随表显示对应活跃。已打入冷宫的大区不显示；月卡到期的大区格子变暗、不能打卡。</div>';
  return h;
}
