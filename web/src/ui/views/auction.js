/* ui/views/auction.js —— 「拍卖竞价」页渲染 + 收益对比图 */
'use strict';

/* 拍卖收益对比图：三档出价 + 当前出价，柱状显示「我的净收益」与「队友每人分成」 */
function aucChartHTML(a){
  const rows=a.tiers.concat([{key:'cur',name:'当前出价',bid:a.bid,calc:a.cur}]);
  const vals=[]; rows.forEach(t=>{ vals.push(t.calc.net,t.calc.share); });
  const mx=Math.max(1,...vals.map(Math.abs)), H=200, base=160;
  let h='<div class="auc-chart"><div class="auc-chart-legend">'+
    '<span><i class="auc-lg net"></i>我的净收益</span><span><i class="auc-lg share"></i>队友每人分成</span></div>'+
    '<svg viewBox="0 0 680 220" width="100%" preserveAspectRatio="xMidYMid meet">';
  h+='<line x1="46" y1="'+base+'" x2="664" y2="'+base+'" stroke="var(--line)" stroke-width="1"/>';
  h+='<text x="46" y="18" class="auc-ax">两</text>';
  const slot=150, w=44;
  rows.forEach((t,i)=>{
    const x=70+i*slot, netH=Math.max(1,Math.abs(t.calc.net)/mx*120), shH=Math.max(1,Math.abs(t.calc.share)/mx*120);
    const isCur=t.key==='cur';
    h+='<rect x="'+x+'" y="'+(base-netH)+'" width="'+w+'" height="'+netH+'" fill="var(--jade)" opacity="'+(isCur?'1':'.72')+'" rx="3"><title>'+esc(t.name)+' 我的净收益 '+aucMoney(t.calc.net)+'</title></rect>';
    h+='<rect x="'+(x+w+6)+'" y="'+(base-shH)+'" width="'+w+'" height="'+shH+'" fill="var(--gold)" opacity="'+(isCur?'1':'.62')+'" rx="3"><title>'+esc(t.name)+' 队友每人分成 '+aucMoney(t.calc.share)+'</title></rect>';
    h+='<text x="'+(x+w/2)+'" y="'+(base+16)+'" text-anchor="middle" class="auc-ax">'+esc(t.name.replace(/（.*?）/,'')).slice(0,5)+'</text>';
    h+='<text x="'+(x+w+3)+'" y="'+(base+32)+'" text-anchor="middle" class="auc-ax2">'+aucMoney(t.bid)+'</text>';
  });
  h+='</svg></div>';
  return h;
}
function auctionViewHTML(){
  const a=aucCalc(), c=aucCfg(), r=a.r;
  let h='<div class="zx-note">副本掉落物品进团队拍卖，<b>出价高者拿物品</b>。你出价的系统抽 5% 手续费，剩下平分给其他队员；你拍到后把物品挂拍卖行卖（同样扣 5%）。三档出价同时给出<b>你的 Excel 比例表价</b>和<b>按加价规则推导的价</b>（每次在上一次出价基础上 ×1.1），方便对照。人数 5~25 任意填。</div>';
  /* 输入区 */
  h+='<div class="auc-input"><div class="auc-i"><label>物品拍卖行价（两）</label>'+
    '<input type="number" data-edit="auc-price" value="'+c.price+'" min="0" step="100"></div>'+
    '<div class="auc-i"><label>副本人数（5~25）</label>'+
    '<input type="number" data-edit="auc-people" value="'+c.people+'" min="2" max="25" step="1">'+
    '<div class="auc-quick">'+[5,10,15,20,25].map(n=>'<button class="auc-qb'+(+c.people===n?' on':'')+'" data-act="auc-people" data-v="'+n+'">'+n+'人</button>').join('')+'</div></div>'+
    '<div class="auc-i"><label>我的出价（两，留空=用保守价）</label>'+
    '<input type="number" data-edit="auc-bid" value="'+(c.bid||'')+'" min="0" step="100" placeholder="'+a.tableBid.con+'"></div>'+
    '<div class="auc-i auc-i-sm"><label>手续费 %</label>'+
    '<input type="number" data-edit="auc-fee" value="'+(+c.fee*100)+'" min="0" max="50" step="1"></div></div>';
  /* 加价计算器 */
  h+='<div class="auc-next"><div class="auc-next-hd">加价计算器 <small>每次在上一次出价基础上 ×1.1</small></div>'+
    '<div class="auc-next-body"><label>别人当前出价（两）</label>'+
    '<input type="number" data-edit="auc-other" value="'+(c.otherBid||'')+'" min="0" step="100" placeholder="0">'+
    '<span class="auc-next-eq">'+aucMoney(a.other)+' × 1.1 = <b>'+aucMoney(a.myNext)+'</b></span>'+
    '<button class="auc-use" data-act="auc-use" data-v="'+a.myNext+'"'+(a.myNext<=0?' disabled':'')+'>用 '+aucMoney(a.myNext)+' 出价</button></div>'+
    '<div class="auc-next-tip">例：别人顶到 20 万 → 你要出 20 万 × 1.1 = 22 万。</div></div>';
  /* 当前出价结果 */
  const cur=a.cur;
  h+='<div class="auc-result"><div class="auc-r-hd">当前出价 <b>'+aucMoney(cur.bid)+'</b> 两'+
    '<small>（'+a.n+'人 · 比例表：激进 '+r.agg+' / 保守 '+r.con+' / 上限 '+r.limit+'）</small></div>'+
    '<div class="auc-rgrid">'+
      '<div class="auc-cell"><span>系统抽成 '+Math.round(a.fee*100)+'%</span><b>'+aucMoney(cur.sysFee)+'</b></div>'+
      '<div class="auc-cell"><span>可分给队友</span><b>'+aucMoney(cur.pool)+'</b></div>'+
      '<div class="auc-cell"><span>队友每人分成</span><b>'+aucMoney(cur.share)+'</b></div>'+
      '<div class="auc-cell"><span>卖拍卖行到手</span><b>'+aucMoney(cur.sale)+'</b></div>'+
      '<div class="auc-cell hi"><span>我的净收益</span><b>'+aucMoney(cur.net)+'</b></div>'+
      '<div class="auc-cell '+(cur.diff>=0?'good':'bad')+'"><span>净收益 − 分成</span><b>'+(cur.diff>=0?'+':'')+aucMoney(cur.diff)+'</b></div>'+
    '</div>'+
    '<div class="auc-verdict">'+(cur.diff>=0
      ? '拍下来更划算：你拍到卖掉，比让给别人拍、你拿分成，多赚 <b>'+aucMoney(cur.diff)+'</b> 两。'
      : '让给别人拍更划算：你拿分成比自己拍到卖掉还多 <b>'+aucMoney(-cur.diff)+'</b> 两。')+
    '</div></div>';
  /* 三档出价卡片：Excel 表价 vs 公式推导价 */
  h+='<h3 class="auc-h3">三档出价对比 <small>每档上方=你的 Excel 表价，下方=按加价规则推导价；点「用这个」填入出价</small></h3>';
  h+='<div class="auc-tiers">';
  a.tiers.forEach(t=>{
    const cc=t.calc, df=t.bid-t.fbid;
    h+='<div class="auc-tier'+(t.key==='con'?' rec':'')+'">'+
      '<div class="auc-t-name">'+esc(t.name)+(t.key==='con'?'<span class="auc-rec-tag">建议</span>':'')+'</div>'+
      '<div class="auc-t-bid">'+aucMoney(t.bid)+' <small>两</small><span class="auc-from">Excel 表价</span></div>'+
      '<div class="auc-t-formula">推导价 <b>'+aucMoney(t.fbid)+'</b> <small>（差 '+(df>=0?'+':'')+aucMoney(df)+'）</small></div>'+
      '<div class="auc-t-desc">'+esc(t.desc)+'</div>'+
      '<div class="auc-t-line"><span>我的净收益</span><b>'+aucMoney(cc.net)+'</b></div>'+
      '<div class="auc-t-line"><span>队友每人分成</span><b>'+aucMoney(cc.share)+'</b></div>'+
      '<div class="auc-t-line"><span>差额</span><b class="'+(cc.diff>=0?'good':'bad')+'">'+(cc.diff>=0?'+':'')+aucMoney(cc.diff)+'</b></div>'+
      '<button class="auc-use" data-act="auc-use" data-v="'+t.bid+'">用这个出价</button></div>';
  });
  h+='</div>';
  h+=aucChartHTML(a);
  h+='<details class="auc-table"><summary>出价比例信息表（5~25人，来自你的 Excel Sheet3）</summary>'+
    '<table><thead><tr><th>人数</th><th>激进(下限)</th><th>保守(建议)</th><th>上限</th></tr></thead><tbody>'+
    AUCTION_RATIOS.map(x=>'<tr'+(+x[0]===a.n?' class="on"':'')+'><td>'+x[0]+'</td><td>'+x[1]+'</td><td>'+x[2]+'</td><td>'+x[3]+'</td></tr>').join('')+
    '</tbody></table></details>';
  return h;
}

