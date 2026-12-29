/* ui/config/theme.js —— 外观设置：背景图（平铺/截取/拉伸）+ 框体颜色与透明度 */
'use strict';

const DEFAULT_THEME = {
  bg: false, bgMode: 'cover', bgDim: 0.55,
  panelColor: '#151f2b', panelAlpha: 0.9, accent: '#5fc9a6'
};
function themeCfg(){
  if(!data.theme) data.theme=clone(DEFAULT_THEME);
  Object.keys(DEFAULT_THEME).forEach(k=>{ if(data.theme[k]===undefined) data.theme[k]=DEFAULT_THEME[k]; });
  return data.theme;
}
function themeHexAlpha(hex,a){
  const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||''));
  if(!m) return 'rgba(21,31,43,'+a+')';
  const n=parseInt(m[1],16);
  return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
}
function applyTheme(){
  if(typeof data==='undefined'||!data) return;
  const t=themeCfg(), rs=document.documentElement.style;
  rs.setProperty('--panel', themeHexAlpha(t.panelColor, +t.panelAlpha));
  rs.setProperty('--panel2', themeHexAlpha(t.panelColor, Math.min(1, +t.panelAlpha+0.08)));
  rs.setProperty('--jade', t.accent||DEFAULT_THEME.accent);
  rs.setProperty('--jade-dim', themeHexAlpha(t.accent||DEFAULT_THEME.accent, 0.35));
  const hasBg=!!t.bg && !!window.__zxBgUrl;
  rs.setProperty('--bg-img', hasBg?('url("'+window.__zxBgUrl+'")'):'none');
  rs.setProperty('--bg-size', t.bgMode==='tile'?'auto':(t.bgMode==='stretch'?'100% 100%':'cover'));
  rs.setProperty('--bg-repeat', t.bgMode==='tile'?'repeat':'no-repeat');
  rs.setProperty('--bg-dim', hasBg?String(+t.bgDim):'0');
}
function themeConfigHTML(){
  const t=themeCfg(), pct=x=>Math.round(+x*100)+'%';
  return '<div class="zx-sec"><h3>外观 · 背景与框体</h3>'+
    '<div class="zx-note" style="margin:0 2px 10px">背景图支持<b>平铺</b>、<b>铺满截取</b>、<b>拉伸</b>；框体颜色与透明度实时生效，只改显示，不动记录。</div>'+
    '<div class="theme-row"><span>背景图片</span>'+
      '<button data-act="theme-pick-bg">'+(t.bg?'更换图片':'选择图片')+'</button>'+
      (t.bg?'<button data-act="theme-clear-bg">移除背景</button>':'')+
      '<small>'+(t.bg?'已设置（web/theme-bg.png）':'未设置')+'</small></div>'+
    '<div class="theme-row"><span>背景方式</span>'+
      [['tile','平铺'],['cover','铺满截取'],['stretch','拉伸']].map(o=>
        '<button class="'+(t.bgMode===o[0]?'on':'')+'" data-act="theme-bg-mode" data-v="'+o[0]+'">'+o[1]+'</button>').join('')+
      '<label>压暗 <input type="range" min="0" max="90" step="5" value="'+Math.round(+t.bgDim*100)+'" data-theme="bg-dim"><b class="val">'+pct(t.bgDim)+'</b></label></div>'+
    '<div class="theme-row"><span>框体颜色</span>'+
      '<input type="color" value="'+esc(t.panelColor)+'" data-theme="panel-color">'+
      '<label>不透明度 <input type="range" min="20" max="100" step="5" value="'+Math.round(+t.panelAlpha*100)+'" data-theme="panel-alpha"><b class="val">'+pct(t.panelAlpha)+'</b></label></div>'+
    '<div class="theme-row"><span>强调色</span>'+
      '<input type="color" value="'+esc(t.accent)+'" data-theme="accent">'+
      '<button data-act="theme-reset">恢复默认</button></div>'+
    '</div>';
}
