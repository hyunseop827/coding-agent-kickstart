/* Theme switch (docs/UI_THEME.md). A classic script in <head>, before the stylesheet, so the page is
 * painted once in the right theme. The stored choice is system | light | dark; "system" follows the OS.
 * Only an explicit light or dark choice is written to localStorage, under its own key.
 * The top bar's theme button opens a popover (#theme-menu) of real radios, one per mode; adding a theme is
 * a radio there, its tokens and its #theme-option-name::before icon rule in style.css, its entries below and its
 * name in the no-popover button title (e2e checks the same text). Without popover support the button cycles. */
(function(){
  var KEY='workflow-studio.theme',MODES=['system','light','dark'];
  // BAR_COLORS are the --bg values of style.css (tests/theme-tokens.test.mjs keeps them equal).
  var LABELS={light:'라이트',dark:'다크'},BAR_COLORS={dark:'#11111b',light:'#dce0e8'};
  var root=document.documentElement,light=window.matchMedia?window.matchMedia('(prefers-color-scheme: light)'):null;
  var POPOVER=typeof HTMLElement==='function'&&Object.prototype.hasOwnProperty.call(HTMLElement.prototype,'popover');
  var mode='system',theme='dark',keyChoice=false,focusWasInMenu=false;
  function read(){try{var value=window.localStorage.getItem(KEY);return MODES.indexOf(value)>0?value:'system';}catch(error){return 'system';}}
  function write(){try{if(mode==='system')window.localStorage.removeItem(KEY);else window.localStorage.setItem(KEY,mode);}catch(error){}}
  function label(){return '테마: '+(mode==='system'?'시스템('+LABELS[theme]+')':LABELS[mode]);}
  function radios(){return document.querySelectorAll('input[name="theme-mode"]');}
  function apply(){
    theme=mode==='system'?(light&&light.matches?'light':'dark'):mode;
    root.setAttribute('data-theme',theme);
    var bar=document.querySelector('meta[name="theme-color"]');
    if(bar)bar.setAttribute('content',BAR_COLORS[theme]);
    var button=document.getElementById('theme-button');
    if(button){
      button.textContent=label();
      // Without popovers the button only cycles: it expands nothing, so it is a plain button named by the theme.
      if(!POPOVER){
        button.title='누를 때마다 시스템 → 라이트 → 다크 순으로 바뀝니다.';
        button.removeAttribute('aria-expanded');button.removeAttribute('aria-controls');button.removeAttribute('popovertarget');
      }
    }
    var list=radios();
    for(var index=0;index<list.length;index++)list[index].checked=list[index].value===mode;
  }
  /** Said once per choice (a new node each time), like the page's own toast messages. */
  function announce(){
    var live=document.getElementById('announcer'),text=document.createElement('span');
    if(!live)return;
    text.textContent=label();
    live.replaceChildren(text);
  }
  function choose(value){
    if(MODES.indexOf(value)<0||value===mode)return;
    mode=value;write();apply();announce();
  }
  function menu(){return document.getElementById('theme-menu');}
  function inMenu(node){var box=menu();return Boolean(box&&node&&box.contains(node));}
  /** Closes the menu; focus goes back to the theme button when it was in the menu. */
  function close(){
    var box=menu();
    if(!box||!POPOVER||!box.matches(':popover-open'))return;
    box.hidePopover();
  }
  function reread(){mode=read();apply();}
  mode=read();
  apply();
  // Relabel as soon as the button is parsed (readyState interactive comes before module scripts run).
  document.addEventListener('readystatechange',function(){if(document.readyState==='interactive')apply();});
  document.addEventListener('DOMContentLoaded',apply);
  document.addEventListener('click',function(event){
    var target=event.target;
    if(POPOVER||!target||!target.closest||!target.closest('#theme-button'))return;
    choose(MODES[(MODES.indexOf(mode)+1)%MODES.length]);
  });
  // Arrow keys move the choice and keep the menu open; a click, Space or Enter chooses and closes it. Focus in the
  // menu is always on the checked radio, where Space sends no click, so Space closes it here like Enter.
  document.addEventListener('keydown',function(event){
    if(!inMenu(event.target))return;
    keyChoice=/^Arrow/.test(event.key);
    if(event.key==='Enter'||event.key===' '){event.preventDefault();close();}
  });
  // Focus moved out of the menu by the keyboard (Tab) closes it once the move is done, and focus stays where the user
  // moved it. Shift+Tab from the menu lands on the theme button first, which keeps it open; moving on from there
  // closes it too. Focus that goes nowhere (another window) leaves it open; a click outside is the popover's light
  // dismiss.
  document.addEventListener('focusout',function(event){
    var next=event.relatedTarget,button=document.getElementById('theme-button');
    if(!(inMenu(event.target)||(button&&event.target===button))||!next||inMenu(next)||next===button)return;
    setTimeout(close,0);
  });
  document.addEventListener('pointerdown',function(event){if(inMenu(event.target))keyChoice=false;});
  // A press on the menu but off a choice (its legend, padding, the gaps) would move focus to <body>, and then the arrow
  // keys and Escape's return to the button stop working; focus stays on the checked radio instead.
  document.addEventListener('mousedown',function(event){
    var target=event.target;
    if(inMenu(target)&&!(target.closest&&target.closest('.theme-option')))event.preventDefault();
  });
  // A click on a choice (also the current one, which changes nothing) closes the menu; the change follows.
  document.addEventListener('click',function(event){
    var target=event.target;
    if(POPOVER&&inMenu(target)&&target.name==='theme-mode'&&!keyChoice)close();
  });
  document.addEventListener('change',function(event){
    var target=event.target;
    if(!target||target.name!=='theme-mode'||!target.checked)return;
    choose(target.value);
    if(!keyChoice)close();
  });
  // The popover's toggle events do not bubble, so they are caught on the way down.
  document.addEventListener('beforetoggle',function(event){
    if(event.target===menu()&&event.newState==='closed')focusWasInMenu=inMenu(document.activeElement);
  },true);
  document.addEventListener('toggle',function(event){
    var box=menu(),button=document.getElementById('theme-button');
    if(event.target!==box||!button)return;
    var open=event.newState==='open';
    button.setAttribute('aria-expanded',String(open));
    if(open){
      keyChoice=false;
      var checked=box.querySelector('input[name="theme-mode"]:checked');
      if(checked)checked.focus();
    }else if(focusWasInMenu&&(document.activeElement===document.body||inMenu(document.activeElement)||!document.activeElement))button.focus();
    if(!open)focusWasInMenu=false;
  },true);
  window.addEventListener('storage',function(event){if(event.key===KEY||event.key===null)reread();});
  // A page restored from the back/forward cache missed storage events while it was away.
  window.addEventListener('pageshow',function(event){if(event.persisted)reread();});
  if(light){
    var follow=function(){if(mode==='system')apply();};
    if(light.addEventListener)light.addEventListener('change',follow);else if(light.addListener)light.addListener(follow);
  }
})();
