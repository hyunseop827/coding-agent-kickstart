// Makes the pictures of README.md in docs/images/, each in a dark and a light version, two pixels to a CSS pixel:
//   npm run build && node tools/readme/pictures.mjs [name] …      (every picture without a name; "template" makes all template-*)
// Needs the browser of the E2E tests (AGENTS.md 7) and a Mac: Hangul is drawn with the system's own font.
// Colours, font, logo and screenshot are the site's own (web/, dist/): run it again when they change. What the cards of the
// templates and the terms show is written in scenes.mjs: when that changes on the site, change it there first.
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {startStaticServer} from '../../e2e/support.mjs';
import {smallPng,writeGif} from './pixels.mjs';
import {SCENES,STYLE} from './scenes.mjs';

const {chromium}=createRequire(new URL('../../e2e/x.mjs',import.meta.url))('playwright');
const ROOT=new URL('../../',import.meta.url),OUT=new URL('docs/images/',ROOT),read=(file,as)=>readFileSync(new URL(file,ROOT),as);
const css=read('web/style.css','utf8'),fonts=[['Regular','400'],['Bold','600 800']].map(([name,weight])=>`@font-face{font-family:"JetBrains Mono Nerd";src:url(data:font/woff2;base64,${read(`web/fonts/JetBrainsMonoNLNerdFontMono-${name}.woff2`,'base64')});font-weight:${weight}}`).join('');
// The site's tokens, and the colour of GitHub's page behind the pictures.
const look=Object.fromEntries([['dark',/:root\{(color-scheme:dark;[^}]*)\}/,'#0d1117'],['light',/:root\[data-theme=light\]\{([^}]*)\}/,'#fff']]
  .map(([theme,tokens,page])=>[theme,`${fonts}:root{${tokens.exec(css)[1]};${/--font:[^;}]*/.exec(css)[0]};--page:${page}}`]));

async function open(browser,theme,width,height,html) {
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:2,colorScheme:theme});
  await page.setContent(html);await page.addStyleTag({content:look[theme]});
  await page.evaluate(()=>Promise.all([400,700].map(weight=>document.fonts.load(`${weight} 16px "JetBrains Mono Nerd"`,'Aa한글'))));
  return page;
}
async function draw(browser,theme,width,height,html) {
  const page=await open(browser,theme,width,height,`<!doctype html><html lang="ko"><style>${STYLE}</style>${html}`);
  return smallPng(await page.screenshot({omitBackground:true}));
}

// name → [type, (browser, theme) → bytes]
const PICTURES=new Map(SCENES.map(([name,width,height,html])=>[name,['png',(browser,theme)=>draw(browser,theme,width,height,html)]]));
// The real page with everything chosen, in a thin round frame.
PICTURES.set('site',['png',async(browser,theme)=>{
  const server=await startStaticServer();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:2,colorScheme:theme,reducedMotion:'reduce',locale:'ko-KR'});
    await page.goto(server.origin+'/');
    await page.check('#os-macos');await page.fill('#project-name','my-app');await page.check('#mode-template');await page.check('#template-1');
    await page.selectOption('#cli-A','claude');await page.selectOption('#cli-B','codex');
    await page.evaluate(()=>{document.activeElement.blur();scrollTo(0,0);return document.fonts.ready;});
    const shot=(await page.screenshot()).toString('base64');
    return draw(browser,theme,880,550,`<div class="sheet" style="border-radius:18px"><img src="data:image/png;base64,${shot}" width="880" height="550" alt="" style="display:block"></div>`);
  }finally{await server.close();}
}]);
// The four steps as a moving picture: one still per moment of demo.html.
PICTURES.set('demo',['gif',async(browser,theme)=>{
  const page=await open(browser,theme,800,450,read('tools/readme/demo.html','utf8')),times=await page.evaluate(()=>frames()),stills=[];
  for(let i=0;i+1<times.length;i++){await page.evaluate(t=>show(t),times[i]);stills.push({ms:times[i+1]-times[i],png:await page.screenshot({omitBackground:true})});}
  return writeGif(stills);
}]);

const wanted=process.argv.slice(2),is=(name,want)=>name===want||name.startsWith(want+'-'),names=[...PICTURES.keys()];
const unknown=wanted.filter(want=>!names.some(name=>is(name,want)));
if(unknown.length)throw new Error(`모르는 그림: ${unknown.join(', ')} (${names.join(', ')})`);
mkdirSync(OUT,{recursive:true});
const browser=await chromium.launch();
try{
  await Promise.all(names.filter(name=>!wanted.length||wanted.some(want=>is(name,want))).flatMap(name=>['dark','light'].map(async theme=>{
    const [type,make]=PICTURES.get(name),bytes=await make(browser,theme),file=`${name}-${theme}.${type}`;
    writeFileSync(new URL(file,OUT),bytes);console.log(file,Math.round(bytes.length/1024)+' KB');
  })));
}finally{await browser.close();}
