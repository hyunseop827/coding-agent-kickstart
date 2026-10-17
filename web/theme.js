/* Theme switch (docs/UI_THEME.md). A classic script in <head>, before the stylesheet, so the page is
 * painted once in the right theme. The stored choice is system | light | dark; "system" follows the OS.
 * Only an explicit light or dark choice is written to localStorage, under its own key. */
(function(){
  var KEY='workflow-studio.theme',MODES=['system','light','dark'];
  var LABELS={system:'시스템',light:'라이트',dark:'다크'},BAR_COLORS={dark:'#111514',light:'#f6f7f5'};
  var root=document.documentElement,light=window.matchMedia?window.matchMedia('(prefers-color-scheme: light)'):null;
  var mode='system';
  function read(){try{var value=window.localStorage.getItem(KEY);return MODES.indexOf(value)>0?value:'system';}catch(error){return 'system';}}
  function write(){try{if(mode==='system')window.localStorage.removeItem(KEY);else window.localStorage.setItem(KEY,mode);}catch(error){}}
  function apply(){
    var theme=mode==='system'?(light&&light.matches?'light':'dark'):mode;
    root.setAttribute('data-theme',theme);
    var bar=document.querySelector('meta[name="theme-color"]');
    if(bar)bar.setAttribute('content',BAR_COLORS[theme]);
    var button=document.getElementById('theme-button');
    if(button){
      button.textContent='테마: '+LABELS[mode];
      button.title='누를 때마다 시스템 → 라이트 → 다크 순으로 바뀝니다.';
      button.hidden=false;
    }
  }
  mode=read();
  apply();
  document.addEventListener('DOMContentLoaded',apply);
  document.addEventListener('click',function(event){
    var target=event.target;
    if(!target||!target.closest||!target.closest('#theme-button'))return;
    mode=MODES[(MODES.indexOf(mode)+1)%MODES.length];
    write();apply();
  });
  window.addEventListener('storage',function(event){if(event.key===KEY||event.key===null){mode=read();apply();}});
  if(light){
    var follow=function(){if(mode==='system')apply();};
    if(light.addEventListener)light.addEventListener('change',follow);else if(light.addListener)light.addListener(follow);
  }
})();
