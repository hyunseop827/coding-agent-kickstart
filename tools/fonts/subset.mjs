// Makes web/fonts/*.woff2 from the original TTF files (web/fonts/SOURCES.txt says which; git show 3c0b8ce:web/fonts/… has them):
//   node tools/fonts/subset.mjs <original.ttf> <out.woff2>
// Run it again for both weights when web/ uses a new icon (tests/fonts.test.mjs names the missing one).
// Kept: every letter and symbol up to U+FFFF, and of the ten thousand icons (private use) only those web/ uses.
// Outlines, hints and widths stay as they are. Node built-ins only, so there is nothing to install.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {brotliCompressSync,brotliDecompressSync,constants} from 'node:zlib';
import {fileURLToPath} from 'node:url';

const WEB=fileURLToPath(new URL('../../web/',import.meta.url));
const isIcon=code=>(code>=0xE000&&code<=0xF8FF)||code>=0xF0000;
/** The private-use code points in web/'s own files: as characters, HTML references and CSS escapes. */
export function usedIcons(){
  const text=readdirSync(WEB).filter(name=>/\.(?:html|css|m?js)$/.test(name)).map(name=>readFileSync(WEB+name,'utf8')).join('\n');
  const codes=[...text].map(char=>char.codePointAt(0));
  for(const [,code] of text.matchAll(/(?:&#x|\\u?\{?)([0-9a-f]{4,6})/gi))codes.push(parseInt(code,16));
  return [...new Set(codes.filter(isIcon))].sort((a,b)=>a-b);
}

const u16=(...values)=>{const out=Buffer.alloc(values.length*2);values.forEach((value,i)=>out.writeUInt16BE(value&0xFFFF,i*2));return out;};
const u32=(...values)=>{const out=Buffer.alloc(values.length*4);values.forEach((value,i)=>out.writeUInt32BE(value>>>0,i*4));return out;};
const align=(data,size)=>Buffer.concat([data,Buffer.alloc(-data.length&(size-1))]);

function readTables(font){
  const tables={};
  for(let at=12,end=at+16*font.readUInt16BE(4);at<end;at+=16)tables[font.toString('latin1',at,at+4)]=font.subarray(font.readUInt32BE(at+8),font.readUInt32BE(at+8)+font.readUInt32BE(at+12));
  return tables;
}
/** code point → glyph of a cmap table's Windows subtables (formats 4 and 12). */
function readCmap(cmap){
  const map=new Map();
  for(let i=0;i<cmap.readUInt16BE(2);i++){
    if(cmap.readUInt16BE(4+8*i)!==3)continue;
    const table=cmap.subarray(cmap.readUInt32BE(8+8*i)),format=table.readUInt16BE(0);
    if(format===12)for(let g=0,at=16;g<table.readUInt32BE(12);g++,at+=12)
      for(let code=table.readUInt32BE(at),glyph=table.readUInt32BE(at+8);code<=table.readUInt32BE(at+4);)map.set(code++,glyph++);
    else if(format===4)for(let seg=0,size=table.readUInt16BE(6);seg<size;seg+=2){
      const start=table.readUInt16BE(16+size+seg),delta=table.readUInt16BE(16+2*size+seg),at=16+3*size+seg,offset=table.readUInt16BE(at);
      for(let code=start;code<=table.readUInt16BE(14+seg)&&code<0xFFFF;code++){
        const glyph=offset?table.readUInt16BE(at+offset+2*(code-start)):code;
        if(glyph)map.set(code,offset&&!glyph?0:(glyph+delta)&0xFFFF);
      }
    }
  }
  return map;
}
/** One format 4 subtable: runs of code points whose glyph numbers rise with them (the page uses no icon above U+FFFF). */
function writeCmap(pairs){
  const runs=[];
  for(const [code,glyph] of pairs){const run=runs.at(-1);if(run&&code===run.end+1&&glyph-code===run.delta)run.end=code;else runs.push({start:code,end:code,delta:glyph-code});}
  runs.push({start:0xFFFF,end:0xFFFF,delta:1});
  const n=runs.length,log=Math.floor(Math.log2(n)),range=2*2**log;
  const table=Buffer.concat([u16(4,16+8*n,0,2*n,range,log,2*n-range,...runs.map(run=>run.end),0,...runs.map(run=>run.start),...runs.map(run=>run.delta),...runs.map(()=>0))]);
  return Buffer.concat([u16(0,1,3,1),u32(12),table]);
}

/** The component records of a composite glyph: the offset of each glyph number in its data. */
function components(data){
  const at=[];
  if(data.length&&data.readInt16BE(0)<0)for(let pos=10,flags=0x20;flags&0x20;){
    flags=data.readUInt16BE(pos);at.push(pos+2);
    pos+=4+(flags&1?4:2)+(flags&8?2:flags&0x40?4:flags&0x80?8:0);
  }
  return at;
}
const standardName=(post,glyph)=>{const name=post.readUInt16BE(34+2*glyph);return name<258?name:0;};
function subset(font,icons){
  const tables=readTables(font),{head,hhea,maxp,hmtx,loca,glyf}=tables,long=head.readInt16BE(50);
  const offset=glyph=>long?loca.readUInt32BE(glyph*4):loca.readUInt16BE(glyph*2)*2,outline=glyph=>glyf.subarray(offset(glyph),offset(glyph+1));
  const map=readCmap(tables.cmap),lost=icons.filter(code=>!map.has(code));
  if(lost.length)throw new Error('not in this font: '+lost.map(code=>'U+'+code.toString(16)).join(' '));
  const kept=[...map].filter(([code])=>code<=0xFFFF&&(!isIcon(code)||icons.includes(code))).sort((a,b)=>a[0]-b[0]);
  // Glyph 0 (.notdef) stays first; a composite brings its parts (the list grows while it is read).
  const glyphs=[...new Set([0,...kept.map(([,glyph])=>glyph)])];
  for(const glyph of glyphs)for(const at of components(outline(glyph))){const part=outline(glyph).readUInt16BE(at);if(!glyphs.includes(part))glyphs.push(part);}
  const number=new Map(glyphs.map((glyph,i)=>[glyph,i])),data=[],offsets=[0];
  for(const glyph of glyphs){
    const copy=Buffer.from(outline(glyph));
    for(const at of components(copy))copy.writeUInt16BE(number.get(copy.readUInt16BE(at)),at);
    data.push(align(copy,4));offsets.push(offsets.at(-1)+data.at(-1).length);
  }
  const wide=hhea.readUInt16BE(34),advance=glyph=>hmtx.readUInt16BE(4*Math.min(glyph,wide-1)),bearing=glyph=>hmtx.readUInt16BE(glyph<wide?4*glyph+2:4*wide+2*(glyph-wide));
  const patched=(table,...edits)=>{const copy=Buffer.from(table);for(const [at,value] of edits)copy.writeUInt16BE(value,at);return copy;};
  return {
    cmap:writeCmap(kept.map(([code,glyph])=>[code,number.get(glyph)])),
    head:patched(head,[50,1]),hhea:patched(hhea,[34,glyphs.length]),hmtx:u16(...glyphs.flatMap(glyph=>[advance(glyph),bearing(glyph)])),
    maxp:patched(maxp,[4,glyphs.length]),name:tables.name,'OS/2':patched(tables['OS/2'],[64,kept[0][0]],[66,kept.at(-1)[0]]),
    // The standard glyph names stay (the others become .notdef): without the name "o" Chromium on macOS draws small text differently.
    post:Buffer.concat([tables.post.subarray(0,32),u16(glyphs.length,...glyphs.map(glyph=>standardName(tables.post,glyph)))]),
    'cvt ':tables['cvt '],fpgm:tables.fpgm,glyf:Buffer.concat(data),loca:u32(...offsets),prep:tables.prep,gasp:tables.gasp,
  };
}

// WOFF2 (www.w3.org/TR/WOFF2): a header, a directory and all tables in one Brotli stream. glyf and loca go in untransformed
// (version 3), which costs a few KB against a full encoder.
const TAGS=['cmap','head','hhea','hmtx','maxp','name','OS/2','post','cvt ','fpgm','glyf','loca','prep','CFF ','VORG','EBDT','EBLC','gasp'];
const HEADER=48;
function base128(value){const out=[value&0x7F];while(value>>>=7)out.unshift(0x80|value&0x7F);return Buffer.from(out);}
function writeWoff2(tables){
  const names=TAGS.filter(tag=>tables[tag]);
  const directory=Buffer.concat(names.flatMap(tag=>[Buffer.from([TAGS.indexOf(tag)|(tag==='glyf'||tag==='loca'?0xC0:0)]),base128(tables[tag].length)]));
  const raw=Buffer.concat(names.map(tag=>tables[tag]));
  const body=brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:11,[constants.BROTLI_PARAM_MODE]:constants.BROTLI_MODE_FONT,[constants.BROTLI_PARAM_LGWIN]:22,[constants.BROTLI_PARAM_SIZE_HINT]:raw.length}});
  const file=align(Buffer.concat([directory,body]),4),plain=12+16*names.length+names.reduce((sum,tag)=>sum+align(tables[tag],4).length,0);
  return Buffer.concat([Buffer.from('wOF2'),u32(0x10000,HEADER+file.length),u16(names.length,0),u32(plain,body.length),u16(1,0),u32(0,0,0,0,0),file]);
}
/** The code points of a WOFF2 file made here. */
export function woff2CodePoints(file){
  let at=HEADER;
  const sizes=[];
  for(let i=0;i<file.readUInt16BE(12);i++){
    const tag=TAGS[file[at++]&0x3F];let size=0,byte;
    do{byte=file[at++];size=size*128+(byte&0x7F);}while(byte&0x80);
    sizes.push([tag,size]);
  }
  const raw=brotliDecompressSync(file.subarray(at,at+file.readUInt32BE(20)));
  let from=0;
  for(const [tag,size] of sizes){if(tag==='cmap')return new Set(readCmap(raw.subarray(from,from+size)).keys());from+=size;}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [,,source,target]=process.argv,file=writeWoff2(subset(readFileSync(source),usedIcons()));
  writeFileSync(target,file);
  console.log(`${target}: ${woff2CodePoints(file).size} characters, ${file.length} bytes`);
}
