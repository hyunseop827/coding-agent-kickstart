// The drawn pictures of README.md, each [name, width, height, html] in CSS pixels. pictures.mjs takes them in the colours
// (tokens of web/style.css) and the font of the site.
// One language for all: the four dots of the logo go on as four lines, one for each agent. A line is who works, a ring is
// what they do, "나" is the user, an orange line a sub-agent.
// Drawn by hand, so nothing notices when they no longer tell the truth: change TEMPLATES here when the way a template works
// changes, and TERMS when the terms of use do. Of the cards, only the names and numbers of the templates come from web/.
import {readFileSync} from 'node:fs';
import {STAGE1_TEMPLATES} from '../../web/stage1-templates.mjs';

const AGENTS=[['A','pixel-green','green'],['B','pixel-mauve','magenta'],['C','pixel-yellow','yellow'],['D','pixel-blue','blue']]; // letter, line, what the letter stands on
const PICK='\uf0ae',ZIP='\uf187',GO='❯',DONE='\uf00c';
const LOGO=decodeURIComponent(/rel="icon" href="data:image\/svg\+xml,([^"]+)"/.exec(readFileSync(new URL('../../web/index.html',import.meta.url),'utf8'))[1]);

export const STYLE=`
*{box-sizing:border-box}
body{margin:0;font-family:var(--font);line-height:1;color:var(--ink);-webkit-font-smoothing:antialiased;font-variant-ligatures:none}
svg{display:block}
.sheet{position:relative;overflow:hidden}
.sheet::after{content:"";position:absolute;inset:0;border-radius:inherit;border:1.5px solid var(--line)}
.map{position:absolute;left:0;top:58px;width:420px;height:208px}
.sheet>svg,.map>svg{position:absolute;left:0;top:0}
.head{position:absolute;left:20px;right:20px;top:15px;display:flex;align-items:center;gap:9px;height:24px;font-size:18px;font-weight:700;white-space:nowrap}
.head i{padding:5px 9px;border-radius:99px;background:var(--ink);color:var(--seg-ink);font-size:12px;font-style:normal}
.head b{margin-left:auto;color:var(--accent);font-size:13px}
.about{position:absolute;left:20px;top:47px;font-size:13.5px;white-space:nowrap}
.mid{position:absolute;transform:translate(-50%,-50%);white-space:nowrap}
.station{display:grid;place-items:center;border-radius:50%;border:5px solid var(--ink);background:var(--surface)}
.letter{display:grid;place-items:center;border-radius:99px;color:var(--seg-ink);font-weight:700}
.window{position:absolute;border:2px solid var(--line);border-radius:14px;background:var(--surface);box-shadow:0 8px 20px var(--shadow)}
.title{position:absolute;display:flex;align-items:center;height:26px;overflow:hidden;border:1px solid var(--line);border-radius:99px;background:var(--input);font-size:13px;font-weight:700;white-space:nowrap}
.title b{display:grid;place-items:center;height:26px;padding:0 7px 0 10px;color:var(--seg-ink)}
.title span{padding:0 11px 0 8px}
.title u{width:18px;height:7px;margin-left:11px;border-radius:9px;background:var(--pixel-orange)}
.label{font-size:13px;font-weight:700}
.user{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--ink);color:var(--seg-ink);font-size:14px;font-weight:700}
.user.small{width:24px;height:24px;border-radius:8px;font-size:13px}
.end{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--ink);color:var(--seg-ink);font-size:22px}
.note{display:flex;align-items:center;height:24px;padding:0 10px;border:1.5px solid var(--field-line);border-radius:99px;background:var(--input);font-size:13px;font-weight:700}
.field{display:flex;align-items:center;gap:3px;width:58px;height:24px;padding-left:9px;border:1.5px solid var(--field-line);border-radius:7px;background:var(--input);font-size:13px;font-weight:700}
.field i{width:2px;height:14px}
.feature{display:grid;justify-items:center;font-size:12px}
.feature b{margin:10px 0 8px;font-size:15px}
`;

const svg=(width,height,body)=>`<svg width="${width}" height="${height}">${body}</svg>`;
const mid=(kind,x,y,text,style='')=>`<div class="mid ${kind}" style="left:${x}px;top:${y}px;${style}">${text}</div>`;
const label=(x,y,text)=>mid('label',x,y,text);
/** A path along level and upright lines; every corner is an arc (one radius, or one for each corner). */
const route=(points,radius=16)=>points.map((p,i)=>{
  if(!i||i===points.length-1)return (i?'L':'M')+p;
  const r=radius[i-1]??radius,near=q=>[0,1].map(k=>p[k]+Math.sign(q[k]-p[k])*r),a=near(points[i-1]),b=near(points[i+1]);
  return `L${a}A${r} ${r} 0 0 ${(p[0]-a[0])*(b[1]-p[1])>(p[1]-a[1])*(b[0]-p[0])?1:0} ${b}`;
}).join('');
const line=(points,color,width=8,radius)=>`<path d="${route(points,radius)}" fill="none" stroke="var(--${color})" stroke-width="${width}" stroke-linecap="round"/>`;
/** The site's wallpaper: dots and four soft lights, each at its own place (percent). */
const wall=places=>'background:radial-gradient(var(--wall-dot) 1px,transparent 1.5px) 0 0/22px 22px,'+[['mauve','55% 55%',62],['blue','45% 50%',60],['pink','70% 55%',62],['teal','45% 45%',60]]
  .map(([color,size,end],i)=>`radial-gradient(${size} at ${places[i][0]}% ${places[i][1]}%,var(--wall-${color}),transparent ${end}%)`).join()+',var(--bg)';
const sheet=(width,height,round,places,body)=>`<div class="sheet" style="width:${width}px;height:${height}px;border-radius:${round}px;${wall(places)}">${body}</div>`;

/* The banner: from the logo through 고르기, ZIP and ./workflow, then every line into its own window. A cell of the logo is 5px,
   so a dot, and with it a line, is 10px wide and the next one starts 15px on. */
function banner() {
  const left=46,top=40,pitch=15,level=206,windows=[552,636,720,804],door=272;
  const offset=i=>(1.5-i)*pitch,paths=AGENTS.map((_,i)=>route([[left+(i+1)*pitch,top+83],[left+(i+1)*pitch,level+offset(i)],[windows[i],level+offset(i)],[windows[i],door]],[44+offset(i),26]));
  const lines=AGENTS.map(([,color],i)=>`<path d="${paths[i]}" fill="none" stroke="var(--${color})" stroke-width="10"/>`).join('');
  // The light lies around the four lines; the gaps between them stay as dark (or light) as the wall.
  const gaps=[0,1,2].map(i=>{
    const x=left+(i+1.5)*pitch,y=level+(1-i)*pitch,end=windows[i]-6;
    return `<linearGradient id="gap${i}" gradientUnits="userSpaceOnUse" x1="${end-70}" x2="${end}" y1="0" y2="0"><stop stop-color="var(--bg)"/><stop offset="1" stop-color="var(--bg)" stop-opacity="0"/></linearGradient><path d="${route([[x,top+83],[x,y],[end,y]],44+(1-i)*pitch)}" fill="none" stroke="url(#gap${i})" stroke-width="6"/>`;
  }).join('');
  return sheet(880,384,24,[[8,0],[100,8],[80,108],[-4,96]],
    svg(880,384,`<g style="filter:blur(15px);opacity:.45">${lines}</g>${gaps}`)
    +`<div style="filter:drop-shadow(0 10px 12px var(--shadow))">${AGENTS.map(([,,color],i)=>`<div class="window" style="left:${windows[i]-36}px;top:${door}px;width:72px;height:62px;box-shadow:none"></div>`+mid('',windows[i],door+37,`<span style="color:var(--${color})">${GO}</span><i style="display:inline-block;width:11px;height:22px;margin-left:7px;vertical-align:-3px;background:var(--ink);opacity:.85"></i>`,'font-size:24px;font-weight:700')).join('')}</div>`
    +svg(880,384,lines)
    +`<div style="position:absolute;left:${left}px;top:${top}px;width:80px">${LOGO}</div><div style="position:absolute;left:148px;top:${top+7}px;font-size:52px;line-height:64px;font-weight:700;white-space:nowrap">Coding Agent Kickstart</div>`
    +[[PICK,'고르기',48],[ZIP,'ZIP',48],[GO,'./workflow',42]].map(([sign,text,size],i)=>mid('station',180+i*126,level,sign,`width:76px;height:76px;font-size:${size}px;${sign===GO?'background:var(--ink);color:var(--bg);font-weight:700':''}`)+mid('label',180+i*126,level+61,text,'font-size:20px')).join('')
    +AGENTS.map(([letter,,color],i)=>mid('letter',windows[i],door,letter,`width:38px;height:28px;font-size:18px;background:var(--${color})`)).join('')
    +`<div style="position:absolute;left:${left+5}px;top:${door+75}px;font-size:18px;white-space:nowrap"><span style="color:var(--subtle)">#</span> AI 코딩 에이전트와 시작할 폴더를 만듭니다</div>`+mid('label',(windows[0]+windows[3])/2,door+84,'담당마다 창','font-size:20px'));
}

/* The cards of the templates: the name, where a click leads, one sentence and a map.
   On a map the user stands at the left edge and what comes out at the right, every agent has its window between them.
   Sub-agents are branches below the agent's line. A thin line with an arrow goes back: asked or done again. */
const card=(places,name,agents,goal,text,map)=>sheet(420,266,18,places,`<div class="head">${name}<i>담당 ${agents}명</i><b>${goal} ${GO}</b></div><div class="about">${text}</div><div class="map">${map}</div>`);
const LEVEL=92,TEXT=LEVEL-25,START=32,END=388;
const ring=(x,y,color,r=8.5)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="var(--surface)" stroke="var(--${color})" stroke-width="4.5"/>`;
const own=(from,to,rings)=>line([[from,LEVEL],[to,LEVEL]],'pixel-green')+rings.map(x=>ring(x,LEVEL,'pixel-green')).join('');
const user=(x,small)=>mid('user'+(small?' small':''),x,LEVEL,'나');
const back=(from,to,low,{color='ink',start=LEVEL,gap=16}={})=>line([[from,start],[from,low],[to,low],[to,LEVEL+gap+4]],color,5)+`<path transform="translate(${to} ${LEVEL+gap})" d="M-5.6 8L0 0L5.6 8Z" fill="var(--${color})" stroke="var(--${color})" stroke-width="2" stroke-linejoin="round"/>`;
const branch=(left,right,low,width=7,reach=18)=>line([[left-reach,LEVEL],[left,LEVEL],[left,low],[right,low],[right,LEVEL],[right+reach,LEVEL]],'pixel-orange',width,reach-3);
const windowOf=(letter,x,width,height,color)=>`<div class="window" style="left:${x}px;top:28px;width:${width}px;height:${height}px"></div><div class="title" style="left:${x+10}px;top:15px"><b style="background:var(--${color})">${letter}</b><span>창</span></div>`;
const windowA=windowOf('A',62,294,165,'green')+'<div class="title" style="right:76px;top:15px"><u></u><span>서브 에이전트</span></div>';
const map=(windows,lines,first,last,texts,rest='')=>windows+svg(420,208,line([[START,LEVEL],[texts[0][0],LEVEL]],'ink')+lines)+user(START)+mid('end',END,LEVEL,DONE)
  +label(START,TEXT,first)+label(END,TEXT,last)+texts.map(([x,text,y=TEXT])=>label(x,y,text)).join('')+rest;

const TEMPLATES=[ // sentence, lights of the card, map
  // Two windows: the user carries the words between them. Both lines reach the merge, because both have to agree.
  ['코드를 바꾼 일은 B가 검증하고, 둘 다 허가해야 병합합니다',[[8,0],[100,12],[78,105],[-5,92]],map(windowOf('A',62,148,96,'green')+windowOf('B',284,72,96,'magenta'),
    back(320,136,164)+line([[182,LEVEL],[320,LEVEL]],'ink')+line([[320,LEVEL-3.5],[END,LEVEL-3.5]],'pixel-green',6)+line([[320,LEVEL+3.5],[END,LEVEL+3.5]],'pixel-mauve',6)+own(90,182,[90,136,182])+ring(320,LEVEL,'pixel-mauve'),
    '할 일','병합',[[90,'설계'],[136,'구현'],[182,'리뷰'],[247,'넘길 말'],[320,'검증']],user(247,true)+mid('note',228,164,'고칠 것이 있으면'))],
  // One window, and a sub-agent for the review.
  ['창 하나에서 만들고, 바꾼 코드는 서브 에이전트가 리뷰합니다',[[60,-5],[105,60],[10,105],[-5,30]],map(windowA,
    branch(184,326,142)+back(291,146,172,{color:'pixel-orange',start:142})+own(98,END,[98,146])+ring(291,142,'pixel-orange'),
    '할 일','병합',[[98,'설계'],[146,'구현'],[291,'리뷰',117]],mid('note',218,172,'고칠 것이 있으면'))],
  // Asked and answered until there is a plan; the user agrees; up to three build side by side.
  ['아이디어를 돌아가는 첫 버전으로 빨리 만듭니다',[[100,-5],[-5,40],[60,110],[105,90]],map(windowA,
    [131,153,175].map((low,i)=>branch(244-i*9,296+i*9,low,6,13)).join('')+back(120,80,134,{gap:8})+own(120,END,[120,205,334])+[131,153,175].map(low=>ring(270,low,'pixel-orange',6.5)).join(''),
    '아이디어','MVP',[[120,'계획'],[163,'승인'],[205,'뼈대'],[332,'통합'],[270,'구현',111],[102,'질문과 답',154]],user(163,true))],
  // The agent only searches. One sub-agent argues against what was found, one mends, a new one attacks what was mended.
  ['커밋이 있는 저장소에서 보안 문제를 찾아 고칩니다',[[-5,60],[70,-5],[100,100],[30,110]],map(windowA,
    branch(126,174,150)+branch(202,260,150)+branch(288,336,150)+line([[150,150],[150,172]],'pixel-orange',5)+line([[142,174],[158,174]],'pixel-orange',5)+own(98,END,[98])+[150,231,312].map(x=>ring(x,150,'pixel-orange')).join(''),
    '범위','보고',[[98,'후보 찾기'],[150,'반박',125],[231,'고치기',125],[312,'검증',125],[195,'거짓 경보',174]])],
  // Asked until nothing is open, then "시작": the agent does the small work, sub-agents the big one.
  ['정할 것이 남지 않을 때까지 묻고, 큰 일을 나눠 시킵니다',[[30,-5],[100,90],[-5,80],[70,110]],map(windowA,
    [140,166].map((low,i)=>branch(222-i*9,286+i*9,low,6,13)).join('')+back(120,80,134,{gap:8})+own(120,END,[120,254,334])+[140,166].map(low=>ring(254,low,'pixel-orange',7)).join(''),
    '할 일','보고',[[120,'명세'],[168,'시작'],[254,'작은 일'],[332,'확인'],[254,'큰 일',117],[102,'질문과 답',154]],user(168,true))],
];

/* 직접 작성: one to four windows, the roles still to be written. */
function blank() {
  const windows=[134,212,290,368],level=LEVEL-12,door=126;
  return card([[8,100],[100,-5],[50,-10],[-5,20]],'직접 작성','1~4','사이트','역할 이름, 역할 문서, 공통 지침을 직접 적습니다',windows.map((x,i)=>`<div class="window" style="left:${x-35}px;top:${door}px;width:70px;height:52px;box-shadow:0 6px 9px var(--shadow);${i?'border-style:dashed':''}"></div>`).join('')
    +svg(420,208,AGENTS.map(([,color],i)=>line([[40,level+(1.5-i)*9],[windows[i],level+(1.5-i)*9],[windows[i],door]],color,6,15)).join('')+`<rect x="75" y="${level-21}" width="18" height="42" rx="9" fill="var(--surface)" stroke="var(--ink)" stroke-width="4"/>`)
    +mid('user',START,level,'나','height:40px')+label(84,level-37,'공통 지침')
    +AGENTS.map(([letter,,color],i)=>mid('letter',windows[i],door,letter,`width:32px;height:24px;font-size:13px;background:var(--${color})`)+mid('field',windows[i],door+32,`역할<i style="background:var(--${color})"></i>`)).join(''));
}

/* The banner's line seen from the side, once for each step: what is behind is coloured, what lies ahead is grey. */
function step(now) {
  const stops=[36,247,458],doors=[649,706,763,820],colored=now===4;
  return `<div style="position:relative;height:72px">`+svg(846,72,AGENTS.map(([,color],i)=>{const y=36+(1.5-i)*9,at=colored?doors[i]:stops[now-1];return `<path d="M${at} ${y}H${doors[i]}" stroke="var(--line)" stroke-width="6"/><path d="M36 ${y}H${at}" stroke="var(--${color})" stroke-width="6"/>`;}).join(''))
    +[PICK,ZIP,GO].map((sign,i)=>mid('station',stops[i],36,sign,`width:54px;height:54px;border-width:4px;font-size:${sign===GO?29:33}px;${sign===GO?'font-weight:700;':''}${i+1===now?'background:var(--ink);color:var(--bg);box-shadow:0 0 0 4px var(--page),0 0 0 7px var(--ink)':i+1>now?'border-color:var(--line);color:var(--field-line)':''}`)).join('')
    +AGENTS.map(([letter,,color],i)=>mid('letter',doors[i],36,letter,`width:36px;height:40px;border-radius:11px;font-size:20px;${colored?`background:var(--${color})`:'background:var(--surface);color:var(--field-line);border:2px solid var(--line)'}`)).join('')+'</div>';
}

/* Pixel pictures, drawn like the logo and the site's OS cards. A letter is a colour. */
const PIXELS={g:'pixel-green',m:'pixel-mauve',y:'pixel-yellow',b:'pixel-blue',r:'danger',w:'ink',l:'field-line'};
const pixels=(rows,cell)=>{
  const paths={};
  rows.split('/').forEach((row,y)=>{for(const {0:run,index:x} of row.matchAll(/([a-z])\1*/g))paths[run[0]]=(paths[run[0]]??'')+`M${x} ${y}h${run.length}v1h-${run.length}z`;});
  const width=rows.indexOf('/'),height=rows.split('/').length;
  return `<svg width="${width*cell}" height="${height*cell}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">${Object.entries(paths).map(([color,d])=>`<path fill="var(--${PIXELS[color]})" d="${d}"/>`).join('')}</svg>`;
};
const FEATURES=[
  ['command','명령 하나','./workflow','................../.gg.............../.ggg............../..ggg............./...ggg............/....ggg.........../.....ggg........../.....ggg........../....ggg.........../...ggg............/..ggg............./.ggg......mmmmmmmm/.gg.......mmmmmmmm/..........mmmmmmmm/................../..................'],
  ['windows','담당마다 창','한 번에 1~4명','wwwwwwwwww......../wgggggggww......../wwwwwwwwww......../w........w......../w....wwwwwwwwwwwww/w....wmmmmmmmmmmmw/w....wwwwwwwwwwwww/w....w...........w/w....w..gg.......w/wwwwww...gg......w/.....w..gg.......w/.....w.......ggg.w/.....w...........w/.....wwwwwwwwwwwww/................../..................'],
  ['templates',`템플릿 ${STAGE1_TEMPLATES.length}개`,'일하는 순서까지','....wwwwwwwwwwwwww/....w............w/....w............w/..wwwwwwwwwwwwww.w/..w............w.w/..w............w.w/wwwwwwwwwwwwww.w.w/w............w.w.w/w.gg.llllll..w.w.w/w............w.w.w/w.mm.llll....w.www/w............w.w../w.yy.lllll...www../w............w..../wwwwwwwwwwwwww..../..................'],
  ['lock','가입 없음','글은 브라우저 안에만','......bbbbbb....../.....bbbbbbbb...../....bbb....bbb..../....bb......bb..../....bb......bb..../....bb......bb..../..bbbbbbbbbbbbbb../..bbbbbbbbbbbbbb../..bbbbbb..bbbbbb../..bbbbb....bbbbb../..bbbbbb..bbbbbb../..bbbbbb..bbbbbb../..bbbbbb..bbbbbb../..bbbbbbbbbbbbbb../..bbbbbbbbbbbbbb../..................'],
];

/* The terms of use at a glance: LICENSE holds the words that count. */
const TERMS=[
  ['yes','green','해도 됩니다','........gg/.......ggg/gg....ggg./ggg..ggg../.gggggg.../..gggg..../...gg.....',['개인 프로젝트에 쓰기','회사 일에 쓰기','고쳐서 쓰기']],
  ['no','danger','안 됩니다','rr....rr/rrr..rrr/.rrrrrr./..rrrr../.rrrrrr./rrr..rrr/rr....rr',['이 사이트·템플릿을 팔기','유료 서비스로 내놓기']],
  ['note','yellow','알아 두세요','yyy/yyy/yyy/yyy/.../yyy/yyy',['보증은 없습니다']],
];
const terms=(color,name,icon,lines)=>sheet(272,138,18,[[4,0],[100,0],[70,110],[-4,100]],`<div class="title" style="left:16px;top:15px"><span style="padding:7px 14px;background:var(--${color});color:var(--seg-ink)">${name}</span></div>`
  +mid('',44,90,pixels(icon,4))+`<div style="position:absolute;left:82px;top:90px;transform:translateY(-50%);font-size:15px;line-height:26px;white-space:nowrap">${lines.join('<br>')}</div>`);

const key=color=>svg(44,20,`<path d="M5 10H39" stroke="var(--${color})" stroke-width="8" stroke-linecap="round"/><circle cx="22" cy="10" r="7" fill="var(--surface)" stroke="var(--${color})" stroke-width="4"/>`);
const button=`<div style="display:flex;align-items:center;justify-content:center;gap:12px;height:52px;border-radius:99px;background:var(--accent);color:var(--on-accent);font-size:19px;font-weight:700"><span>${GO}</span>사이트에서 시작하기</div>`;

export const SCENES=[
  ['banner',880,384,banner()],
  ['button',236,52,button],
  ...[1,2,3,4].map(now=>['step-'+now,846,72,step(now)]),
  ...[['user','ink'],['a','pixel-green'],['b','pixel-mauve'],['sub','pixel-orange']].map(([name,color])=>['key-'+name,44,20,key(color)]),
  ...STAGE1_TEMPLATES.map(({name,agents},i)=>{const [text,places,drawing]=TEMPLATES[i];return ['template-'+(i+1),420,266,card(places,name,agents.length,'시나리오 '+(i+4),text,drawing)];}),
  ['template-own',420,266,blank()],
  ...TERMS.map(([name,...rest])=>['terms-'+name,272,138,terms(...rest)]),
  ...FEATURES.map(([name,title,text,rows])=>['feature-'+name,144,112,`<div class="feature">${pixels(rows,4)}<b>${title}</b>${text}</div>`]),
];
