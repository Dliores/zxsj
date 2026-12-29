/* domain/auction.js —— 拍卖竞价计算：人数比例表 / 净收益 */
'use strict';

/* ===== 拍卖竞价页 ===== */
function aucCfg(){ return data.auction||(data.auction=clone(DEFAULT_AUCTION)); }
/* 按人数查比例表：5~25 精确匹配，范围外夹到边界 */
function aucRatio(n){
  n=Math.max(5,Math.min(25,Math.round(+n||10)));
  const r=AUCTION_RATIOS.find(x=>x[0]===n)||AUCTION_RATIOS[AUCTION_RATIOS.length-1];
  return {people:r[0],agg:r[1],con:r[2],limit:r[3]};
}
/* 拍卖核心计算：
   物品拍卖行价 V；人数 n；系统手续费比例 fee（默认5%，拍卖行也按同比例扣）
   我拍到：卖拍卖行到手 V*(1-fee)，净收益 = 到手 - 出价B
   我没拍到：别人出价的 (1-fee) 平分给 n-1 人，我拿分成
   三档出价：激进=下限 V*agg，保守=建议 V*con，上限=V*limit
   收益相等临界：V*(1-fee) - B = B*(1-fee)/(n-1)  →  B = V*(n-1)/(n-1+1/(1-fee))... 用比例表 limit 近似 */
function aucCalc(){
  const c=aucCfg(), V=Math.max(0,+c.price||0), n=Math.max(2,+c.people||10), fee=Math.max(0,Math.min(0.5,+c.fee||0.05));
  const minInc=Math.max(0,+c.minInc||0), keep=1-fee, r=aucRatio(n), denom=(n-1)+keep;
  /* Excel 比例表三档价 */
  const tableBid={agg:Math.round(V*r.agg),con:Math.round(V*r.con),limit:Math.round(V*r.limit)};
  /* 公式推导三档（加价规则：每次在上一次出价基础上 ×1.1）
     下限：别人加价到 1.1B 后，他拍到净收益 = 他拿分成 → V*keep-1.1B=B*keep/(n-1) */
  const low=Math.max(0,Math.round(V*keep*(n-1)/(1.1*(n-1)+keep)));
  const formulaBid={agg:low,con:Math.round(low*1.03),limit:Math.round(V*keep*(n-1)/denom)};
  /* 加价计算器：别人出 otherBid → 我要出 = 别人出价 × 1.1 */
  const other=Math.max(0,+c.otherBid||0), myNext=Math.round(other*1.1);
  const bid=Math.max(0,+c.bid||0)||tableBid.con;
  const calc=(B)=>{
    const b=Math.max(0,+B||0), sysFee=Math.round(b*fee), pool=b-sysFee;
    const share=pool/(n-1), sale=Math.round(V*keep), net=Math.round(sale-b);
    return {bid:b,sysFee:sysFee,pool:pool,share:share,sale:sale,net:net,diff:Math.round(net-share)};
  };
  return {V:V,n:n,fee:fee,keep:keep,r:r,minInc:minInc,tableBid:tableBid,formulaBid:formulaBid,
    other:other,myNext:myNext,bid:bid,cur:calc(bid),
    tiers:[
      {key:'agg',name:'激进',bid:tableBid.agg,fbid:formulaBid.agg,calc:calc(tableBid.agg),desc:'下限：出到这个价，别人加价后收益不如拿分成，就不会跟你抢'},
      {key:'con',name:'保守',bid:tableBid.con,fbid:formulaBid.con,calc:calc(tableBid.con),desc:'建议：在下限上加 3% 安全垫，稳一点拿到'},
      {key:'limit',name:'上限',bid:tableBid.limit,fbid:formulaBid.limit,calc:calc(tableBid.limit),desc:'临界：再高就不如让给别人拍、你拿分成'}
    ]};
}
/* 简洁金额：>=1万显示「x.xx万」，否则带千分位 */
function aucMoney(v){
  const n=Math.round(+v||0), a=Math.abs(n);
  if(a>=10000) return (n/10000).toFixed(2).replace(/\.00$/,'')+'万';
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');
}
