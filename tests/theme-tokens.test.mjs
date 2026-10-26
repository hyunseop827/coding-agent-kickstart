import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

/** The color tokens of web/style.css (docs/UI_THEME.md): both themes define the same tokens, raw colors
 * stay inside the two token blocks, theme.js's address-bar colors equal --bg, and every text and
 * control color pair measures what the document says (text 4.5:1, control borders and scrollbar 3:1,
 * WCAG 1.4.3 and 1.4.11). */
const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
const themeScript=readFileSync(new URL('../web/theme.js',import.meta.url),'utf8');
const lines=css.split('\n');
const blockLine=prefix=>{const found=lines.filter(line=>line.startsWith(prefix));assert.equal(found.length,1,prefix);return found[0];};
const tokens=line=>Object.fromEntries([...line.matchAll(/--([a-z-]+):([^;}]+)/g)].map(([,name,value])=>[name,value]));
const themes={dark:tokens(blockLine(':root{color-scheme:dark;')),light:tokens(blockLine(':root[data-theme=light]{color-scheme:light;'))};

const channel=(hex,index)=>parseInt(hex.slice(1+index*2,3+index*2),16)/255;
const luminance=hex=>{const [r,g,b]=[0,1,2].map(index=>channel(hex,index)).map(value=>value<=.03928?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
const contrast=(a,b)=>{const [high,low]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (high+.05)/(low+.05);};

// The seven ANSI colors and lavender, pink and teal are text (icons, step numbers, labels) on every page
// background, cards included. --seg-ink is the letter on a colored segment: the powerline brand (magenta, blue),
// the step chips (magenta, blue, orange, green), the agent badges (green, magenta, yellow, blue) and a done
// workspace (green), the template document badge (teal). The toast's icon is cyan on --toast-bg. Colored icons never
// sit on --select-bg: the copy button and the hovered top-bar buttons are on --input.
const ANSI=['red','green','yellow','blue','magenta','cyan','orange','lavender','pink','teal'];
const TEXT_PAIRS=[
  ['ink','bg'],['ink','surface'],['ink','input'],['ink','toast-bg'],['ink','warn-bg'],['ink','select-bg'],
  ['muted','bg'],['muted','surface'],['muted','select-bg'],['subtle','bg'],['subtle','surface'],['subtle','input'],
  ['accent','bg'],['accent','surface'],['accent','input'],['accent','select-bg'],['on-accent','accent'],['on-accent','accent-dark'],
  ['danger','bg'],['danger','surface'],['danger','danger-bg'],['warn','bg'],['warn-bg','warn'],['file','surface'],
  ['bg','accent'],['bg','ink'],
  ['muted','input'],['accent','toast-bg'],['cyan','toast-bg'],
  ...ANSI.flatMap(color=>[[color,'bg'],[color,'surface'],[color,'input'],[color,'card']]),
  ['ink','card'],['muted','card'],['subtle','card'],['danger','card'],['accent','card'],
  ['seg-ink','blue'],['seg-ink','magenta'],['seg-ink','green'],['seg-ink','yellow'],['seg-ink','orange'],['seg-ink','teal'],
];
// The 설정 진행 donut fills --green over --track, so the done part reads against what is left.
const CONTROL_PAIRS=[['field-line','input'],['field-line','bg'],['field-line','surface'],['field-line','card'],['scroll','bg'],['scroll','surface'],['scroll','input'],['green','track']];

test('both themes define the same color tokens, as plain colors',()=>{
  assert.deepEqual(Object.keys(themes.light).sort(),Object.keys(themes.dark).sort());
  for(const [theme,values] of Object.entries(themes))for(const [name,value] of Object.entries(values))
    if(name!=='color-scheme')assert.match(value,/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/,`${theme} --${name}`);
});

test('raw colors appear only in the two token blocks',()=>{
  const outside=lines.filter(line=>!line.startsWith(':root{color-scheme:dark;')&&!line.startsWith(':root[data-theme=light]{')).join('\n');
  assert.deepEqual(outside.match(/#[0-9a-fA-F]{3,8}\b/g)??[],[]);
});

test('index.html starts the address bar on the dark --bg (the default before theme.js runs)',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  assert.equal(/<meta name="theme-color" content="(#[0-9a-f]{6})">/.exec(html)?.[1],themes.dark.bg);
});

test('theme.js paints the address bar with each theme\'s --bg',()=>{
  const bar=/BAR_COLORS=\{dark:'(#[0-9a-f]{6})',light:'(#[0-9a-f]{6})'\}/.exec(themeScript);
  assert.ok(bar,'BAR_COLORS in theme.js');
  assert.deepEqual([bar[1],bar[2]],[themes.dark.bg,themes.light.bg]);
});

for(const [theme,values] of Object.entries(themes)){
  test(`${theme}: text colors reach 4.5:1 on their backgrounds`,()=>{
    for(const [foreground,background] of TEXT_PAIRS)assert.ok(contrast(values[foreground],values[background])>=4.5,`--${foreground} on --${background}: ${contrast(values[foreground],values[background]).toFixed(2)}`);
  });
  test(`${theme}: field borders and the scrollbar reach 3:1 on what they touch`,()=>{
    for(const [foreground,background] of CONTROL_PAIRS)assert.ok(contrast(values[foreground],values[background])>=3,`--${foreground} on --${background}: ${contrast(values[foreground],values[background]).toFixed(2)}`);
  });
}
