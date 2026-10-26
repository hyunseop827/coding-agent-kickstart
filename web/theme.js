/* Theme switch (docs/UI_THEME.md). A classic script in <head>, before the stylesheet, so the page is
 * painted once in the right theme. The stored choice is system | light | dark; "system" follows the OS.
 * Only an explicit light or dark choice is written to localStorage, under its own key. */
(function(){
  var KEY='workflow-studio.theme',MODES=['system','light','dark'];
  // BAR_COLORS are the --bg values of style.css (tests/theme-tokens.test.mjs keeps them equal).
  var LABELS={light:'라이트',dark:'다크'},BAR_COLORS={dark:'#11111b',light:'#dce0e8'};
  var root=document.documentElement,light=window.matchMedia?window.matchMedia('(prefers-color-scheme: light)'):null;
  var mode='system',theme='dark';
  function read(){try{var value=window.localStorage.getItem(KEY);return MODES.indexOf(value)>0?value:'system';}catch(error){return 'system';}}
  function write(){try{if(mode==='system')window.localStorage.removeItem(KEY);else window.localStorage.setItem(KEY,mode);}catch(error){}}
  function label(){return '테마: '+(mode==='system'?'시스템('+LABELS[theme]+')':LABELS[mode]);}
  function apply(){
    theme=mode==='system'?(light&&light.matches?'light':'dark'):mode;
    root.setAttribute('data-theme',theme);
    var bar=document.querySelector('meta[name="theme-color"]');
    if(bar)bar.setAttribute('content',BAR_COLORS[theme]);
    var button=document.getElementById('theme-button');
    if(button){
      button.textContent=label();
      button.title='누를 때마다 시스템 → 라이트 → 다크 순으로 바뀝니다.';
    }
  }
  /** Said once per click (a new node each time), like the page's own toast messages. */
  function announce(){
    var live=document.getElementById('announcer'),text=document.createElement('span');
    if(!live)return;
    text.textContent=label();
    live.replaceChildren(text);
  }
  function reread(){mode=read();apply();}
  mode=read();
  apply();
  // Relabel as soon as the button is parsed (readyState interactive comes before module scripts run).
  document.addEventListener('readystatechange',function(){if(document.readyState==='interactive')apply();});
  document.addEventListener('DOMContentLoaded',apply);
  document.addEventListener('click',function(event){
    var target=event.target;
    if(!target||!target.closest||!target.closest('#theme-button'))return;
    mode=MODES[(MODES.indexOf(mode)+1)%MODES.length];
    write();apply();announce();
  });
  window.addEventListener('storage',function(event){if(event.key===KEY||event.key===null)reread();});
  // A page restored from the back/forward cache missed storage events while it was away.
  window.addEventListener('pageshow',function(event){if(event.persisted)reread();});
  if(light){
    var follow=function(){if(mode==='system')apply();};
    if(light.addEventListener)light.addEventListener('change',follow);else if(light.addListener)light.addListener(follow);
  }
})();
