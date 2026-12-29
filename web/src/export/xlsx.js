/* export/xlsx.js —— 纯前端生成真实 xlsx（离线、无外部库） */
'use strict';

loadDirHandle().then(h=>{ dirHandle=h; refreshSaveDock(); });

/* ===== 导出真实 Excel（纯前端生成 xlsx，离线可用、无外部库） =====
   三张表：1总表 / 2日常表 / 3周常表，数据直接取自网页当前三表，所见即所得 */
function clockText(ms){
  if(!ms) return '';
  const r=Math.max(0,ms-Date.now());
  const d=Math.floor(r/86400000),h=Math.floor((r%86400000)/3600000),m=Math.ceil((r%3600000)/60000);
  return String(d).padStart(2,'0')+':'+String(h).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
}
/* 导出表列：大区 / 手机号 / 角色 / 职业 / 合区 / 活跃 / 月卡倒计时 / 任务列… / 到期时间(隐藏) */
function ovExportData(which){
  const old=ovSheet; ovSheet=which; const ts=ovTasks(); ovSheet=old;
  const groups={};
  data.accounts.forEach(a=>a.regions.filter(root=>!nodeCold(root)).forEach(root=>{
    const gname=root.name;
    walkVisible([root],n=>realRoles(n).forEach(c=>{
      (groups[gname]||(groups[gname]=[])).push({a:a,node:n,role:c,root:root});
    }));
  }));
  const label=which==='daily'?'日常活跃':(which==='weekly'?'周常活跃':'周活跃');
  const header=['大区','手机号','角色','职业','合区',label,'月卡倒计时']
    .concat(ts.map(t=>(t._m==='daily'?'日常·':'周常·')+t.name)).concat(['到期时间(隐藏)']);
  const rows=[], blocks=[];
  /* 黑框分组：按「大区 + 手机号」把连续行框成一块，随数据自动生成 */
  let curKey=null, curStart=2;
  Object.keys(groups).sort((x,y)=>ordOf(groups[x][0].root)-ordOf(groups[y][0].root)||x.localeCompare(y,'zh',{numeric:true})).forEach(gname=>{
    groups[gname].forEach(x=>{
      const phone=x.a.name.replace(/^手机号\s*/,'');
      const gkey=gname+''+phone;
      if(gkey!==curKey){
        if(curKey!==null) blocks.push({r1:curStart,r2:rows.length+1,ci:blocks.length%4});
        curKey=gkey; curStart=rows.length+2;
      }
      const endMs=mcInfo(x.node).endMs;
      /* Excel 序列号：毫秒时间戳 → 以 1899-12-30 为起点的天数（含小数） */
      const serial=endMs?((endMs-Date.UTC(1899,11,30))/86400000):null;
      const endCol=colLt(header.length);
      const f=serial?{f:'IF('+endCol+'{r}="","",IF('+endCol+'{r}<=NOW(),"00:00:00",'+
        'TEXT(INT('+endCol+'{r}-NOW()),"00")&":"&TEXT(INT(MOD(('+endCol+'{r}-NOW())*24,24)),"00")&":"&'+
        'TEXT(INT(MOD(('+endCol+'{r}-NOW())*1440,60)),"00")))',v:clockText(endMs)}:null;
      const r=[gname,x.a.name.replace(/^手机号\s*/,''),
        x.role.name+(x.role.uid?' UID '+x.role.uid:''),
        x.role.job||'',
        x.node!==x.root?x.node.name:''];
      const w=weekAct(x.role.id,viewWeek);
      r.push(which==='daily'?w.dGot:(which==='weekly'?w.wGot:w.total));
      r.push(f?{f:f.f,v:f.v}:'');
      ts.forEach(t=>{
        const kk=t._m==='daily'?viewDate:viewWeek;
        const v=getVal(t._m,kk,x.role.id,t.id,t.max);
        r.push(v>=t.max?'✓':(v>0?(v+'/'+t.max):(t.max>1?'0/'+t.max:'✗')));
      });
      r.push(serial);
      rows.push(r);
    });
  });
  if(curKey!==null) blocks.push({r1:curStart,r2:rows.length+1,ci:blocks.length%4});
  return {header:header,rows:rows,tasks:ts,label:label,blocks:blocks};
}
const CRC_T=(function(){ const t=new Uint32Array(256);
  for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1); t[n]=c>>>0; }
  return t; })();
function crc32(buf){ let c=0xFFFFFFFF; for(let i=0;i<buf.length;i++) c=CRC_T[(c^buf[i])&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function xe(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function colLt(n){ let s=''; while(n>0){ n--; s=String.fromCharCode(65+n%26)+s; n=Math.floor(n/26); } return s; }
/* 样式索引 = ((内容样式*17 + 边框编号)*8 + 底色索引)。底色索引 = 块色0..3 * 2 + 行阶0/1（块内隔行微调） */
function sty(content,bd,ci){ return (content*17+bd)*8+(ci||0); }
function sheetXML(d,which){
  const ts=d.tasks, nd=ts.filter(t=>t._m==='daily').length, ncol=d.header.length;
  /* 列：A大区 B手机号 C角色 D职业 E合区 F活跃 G月卡 H..任务 末列=到期(隐藏) */
  const TASK0=7, END=ncol-1;
  const blocks=d.blocks||[];
  /* 块边框：块内细线、块外围粗黑线。bit0上 bit1右 bit2下 bit3左 */
  const blockAt=rn=>{ for(let i=0;i<blocks.length;i++){ const b=blocks[i]; if(rn>=b.r1&&rn<=b.r2) return b; } return null; };
  const dataBorder=(rn,col)=>{
    const b=blockAt(rn); if(!b) return 1;
    let m=0;
    if(rn===b.r1) m|=1;
    if(col===END-1) m|=2;      /* 最后一个可见数据列的右边框 */
    if(rn===b.r2) m|=4;
    if(col===0) m|=8;
    return m?m+1:1;            /* borderId 2..16 对应 mask 1..15 */
  };
  let h='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<sheetViews><sheetView workbookViewId="0"><pane xSplit="5" ySplit="1" topLeftCell="F2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'+
    '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="11" customWidth="1"/>'+
    '<col min="3" max="3" width="24" customWidth="1"/><col min="4" max="4" width="9" customWidth="1"/>'+
    '<col min="5" max="5" width="16" customWidth="1"/><col min="6" max="6" width="11" customWidth="1"/>'+
    '<col min="7" max="7" width="15" customWidth="1"/>';
  for(let c=8;c<=ncol;c++) h+='<col min="'+c+'" max="'+c+'" width="16" customWidth="1"/>';
  h+='<col min="'+ncol+'" max="'+ncol+'" width="20" hidden="1" customWidth="1"/>';
  h+='</cols><sheetData><row r="1" ht="30" customHeight="1">';
  d.header.forEach((txt,i)=>{
    const c=i>=TASK0&&i<TASK0+nd?1:(i>=TASK0+nd&&i<END?2:3);
    h+='<c r="'+colLt(i+1)+'1" s="'+sty(c,0,0)+'" t="inlineStr"><is><t>'+xe(txt)+'</t></is></c>';
  });
  h+='</row>';
  d.rows.forEach((row,ri)=>{
    const rn=ri+2; h+='<row r="'+rn+'">';
    const curBlk=blockAt(rn);
    const ci=curBlk?((curBlk.ci||0)*2 + ((rn-curBlk.r1)%2)):0;
    row.forEach((val,i)=>{
      const ref=colLt(i+1)+rn;
      if(i===END){ h+='<c r="'+ref+'" s="'+sty(0,0,0)+'"><v>'+(+val||0)+'</v></c>'; return; }
      const bd=dataBorder(rn,i);
      if(val&&typeof val==='object'&&val.f){
        h+='<c r="'+ref+'" s="'+sty(11,bd,ci)+'" t="str"><f>'+xe(val.f.replace(/\{r\}/g,rn))+'</f><v>'+xe(val.v||'')+'</v></c>';
        return;
      }
      let c=4;
      if(i>=TASK0&&i<END) c=val==='✓'?5:(val==='✗'?6:7);
      else if(i===5) c=(+val>=2000)?9:8;
      else if(i===6) c=11;
      else if(i===0) c=10;
      if(typeof val==='number') h+='<c r="'+ref+'" s="'+sty(c,bd,ci)+'"><v>'+val+'</v></c>';
      else h+='<c r="'+ref+'" s="'+sty(c,bd,ci)+'" t="inlineStr"><is><t>'+xe(val)+'</t></is></c>';
    });
    h+='</row>';
  });
  return h+'</sheetData></worksheet>';
}
function makeXlsx(sheets){
  const enc=new TextEncoder(), files=[];
  const add=(n,s)=>files.push({name:n,data:enc.encode(s)});
  add('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
    sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+
    '</Types>');
  add('_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  add('xl/workbook.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+
    sheets.map((x,i)=>'<sheet name="'+xe(x.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+
    '</sheets></workbook>');
  add('xl/_rels/workbook.xml.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+
    '<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  /* 样式：0默认 1日常表头 2周常表头 3活跃表头 4数据 5完成 6未完成 7部分 8活跃 9达标 10大区 11月卡
     每种内容×17种边框(borderId 0无/1细/2..16粗黑外框组合)×8种底色(4块色×2行阶)，索引=内容*17+边框 */
  let bordersXML='<borders count="17">'+
    '<border><left/><right/><top/><bottom/><diagonal/></border>'+
    '<border><left style="thin"><color rgb="FFB7C9BE"/></left><right style="thin"><color rgb="FFB7C9BE"/></right>'+
    '<top style="thin"><color rgb="FFB7C9BE"/></top><bottom style="thin"><color rgb="FFB7C9BE"/></bottom><diagonal/></border>';
  for(let m=1;m<=15;m++){
    const st=b=>(m&b)?'medium':'thin', co=b=>(m&b)?'FF1A1A1A':'FFB7C9BE';
    bordersXML+='<border>'+
      '<left style="'+st(8)+'"><color rgb="'+co(8)+'"/></left>'+
      '<right style="'+st(2)+'"><color rgb="'+co(2)+'"/></right>'+
      '<top style="'+st(1)+'"><color rgb="'+co(1)+'"/></top>'+
      '<bottom style="'+st(4)+'"><color rgb="'+co(4)+'"/></bottom>'+
      '<diagonal/></border>';
  }
  bordersXML+='</borders>';
  const contents=[
    {f:0,fl:0,a:'left'},{f:1,fl:2,a:'center',w:1},{f:1,fl:3,a:'center',w:1},
    {f:1,fl:4,a:'center'},{f:0,fl:5,a:'left'},{f:2,fl:6,a:'center'},
    {f:3,fl:6,a:'center'},{f:4,fl:6,a:'center'},{f:4,fl:5,a:'center'},
    {f:2,fl:5,a:'center'},{f:5,fl:5,a:'left'},{f:4,fl:7,a:'center'}];
  /* 块底色：4 色系 × 2 行阶（同块内相邻行颜色相近但可区分）：fillId 8..11 为行阶0，12..15 为行阶1 */
  const BLOCK_FILL_BASE=[8,9,10,11], CI_N=8;
  let xfsXML='<cellXfs count="'+(contents.length*17*CI_N)+'">';
  contents.forEach((cf,ci0)=>{ for(let bd=0;bd<=16;bd++){ for(let ci=0;ci<CI_N;ci++){
    /* 内容 4..11 为数据/任务区：ci = 块色*2 + 行阶；0..3 为表头/默认，固定色 */
    const bk=ci>>1, sh=ci&1;
    const fl=(ci0>=4)?(BLOCK_FILL_BASE[bk]+(sh?4:0)):cf.fl;
    xfsXML+='<xf numFmtId="0" fontId="'+cf.f+'" fillId="'+fl+'" borderId="'+bd+'" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'+
      '<alignment horizontal="'+cf.a+'" vertical="center"'+(cf.w?' wrapText="1"':'')+'/></xf>';
  }}});
  xfsXML+='</cellXfs>';
  add('xl/styles.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<fonts count="6">'+
      '<font><sz val="11"/><name val="Calibri"/><color rgb="FF1A1A1A"/></font>'+
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>'+
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF1F7A35"/></font>'+
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFC0392B"/></font>'+
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFB57B12"/></font>'+
      '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF1F4A38"/></font>'+
    '</fonts>'+
    '<fills count="16">'+
      '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FF2E6B4F"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FF3A5A78"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FF1F4A38"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F7F3"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFDCEDE3"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFEDF3E8"/><bgColor indexed="64"/></patternFill></fill>'+
      /* 块底色 4 色：相邻块循环，相近但可区分 */
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F8F4"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF6F1E8"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF0F1F8"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF8F0F2"/><bgColor indexed="64"/></patternFill></fill>'+
      /* 行阶1：同一块内相邻行稍亮一档，颜色相近但每行可分 */
      '<fill><patternFill patternType="solid"><fgColor rgb="FFD8E8DD"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE6D6BB"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFD6DDF0"/><bgColor indexed="64"/></patternFill></fill>'+
      '<fill><patternFill patternType="solid"><fgColor rgb="FFEBD8DE"/><bgColor indexed="64"/></patternFill></fill>'+
    '</fills>'+
    bordersXML+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    xfsXML+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  sheets.forEach((x,i)=>add('xl/worksheets/sheet'+(i+1)+'.xml',sheetXML(x,x.which)));
  /* ZIP：store 模式（不压缩），离线可用 */
  const chunks=[],central=[]; let offset=0;
  files.forEach(f=>{
    const name=enc.encode(f.name), crc=crc32(f.data);
    const lh=new Uint8Array(30+name.length), dv=new DataView(lh.buffer);
    dv.setUint32(0,0x04034b50,true); dv.setUint16(4,20,true); dv.setUint16(6,0,true);
    dv.setUint16(8,0,true); dv.setUint16(10,0,true); dv.setUint16(12,0,true);
    dv.setUint32(14,crc,true); dv.setUint32(18,f.data.length,true); dv.setUint32(22,f.data.length,true);
    dv.setUint16(26,name.length,true); dv.setUint16(28,0,true); lh.set(name,30);
    chunks.push(lh,f.data);
    const cd=new Uint8Array(46+name.length), cv=new DataView(cd.buffer);
    cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); cv.setUint16(6,20,true);
    cv.setUint16(8,0,true); cv.setUint16(10,0,true); cv.setUint16(12,0,true); cv.setUint16(14,0,true);
    cv.setUint32(16,crc,true); cv.setUint32(20,f.data.length,true); cv.setUint32(24,f.data.length,true);
    cv.setUint16(28,name.length,true); cv.setUint32(42,offset,true); cd.set(name,46);
    central.push(cd); offset+=lh.length+f.data.length;
  });
  const cdSize=central.reduce((n,c)=>n+c.length,0), eocd=new Uint8Array(22), ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true); ev.setUint16(8,files.length,true); ev.setUint16(10,files.length,true);
  ev.setUint32(12,cdSize,true); ev.setUint32(16,offset,true);
  return new Blob(chunks.concat(central,[eocd]),{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function doExportXlsx(){
  try{
    const sheets=[{name:'1总表',which:'all'},{name:'2日常表',which:'daily'},{name:'3周常表',which:'weekly'}]
      .map(s=>Object.assign({},s,ovExportData(s.which)));
    const blob=makeXlsx(sheets);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='诛仙世界_角色总览'+(IS_DEMO?'_演示':'')+'_'+todayStr(0)+'.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    toast('已导出 Excel：三张表共 '+sheets.reduce((n,s)=>n+s.rows.length,0)+' 行');
  }catch(e){ toast('导出失败：'+e.message); }
}
