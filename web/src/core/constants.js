/* core/constants.js —— 存储键名 / 演示模式 / 官方合服递归树 */
'use strict';

const KEY='zxsj-account-region-v2';
/* 演示模式：?demo=1 时用独立存储，绝不碰真实数据 */
const DEMO_KEY='zxsj-account-region-demo-v2';
const IS_DEMO=/[?&]demo=1/.test(location.search);
const STORE_KEY=IS_DEMO?DEMO_KEY:KEY;
/* 双击 index.html 直接打开（file://，没有内嵌服务）：使用独立示例存档键，
   避免读到 Edge 里旧版网页遗留的 localStorage，也不往服务器写 data.json。 */
const STANDALONE=location.protocol==='file:';
const FILE_KEY='zxsj-standalone-example-v1';

/* 官方两次合服链（递归）：主服 <- 一级合区 <- 更早的小区 */
const REGION_TREE={
  '世外桃源':[{name:'明月天涯',children:[
    {name:'三界凡尘'},{name:'六道轮回'},{name:'绮梦天华'},{name:'紫电青霜'},{name:'情撼九天'}]}],
  '瑶光沁雪':[{name:'唯我独尊',children:[
    {name:'幻月御风'},{name:'金风玉露'},{name:'龙渊墨雪'},{name:'九霄龙吟'},{name:'天下无双'}]}],
  '浮生若梦':[{name:'星河入梦',children:[{name:'君临天下'}]}],
  '风华绝代':[],
  '一剑诛仙':[]
};
