// Turns Chromium's screenshots into small files of at most 256 colours, a PNG or (the demo) a GIF: no program for it has
// to be installed.
import {crc32,deflateSync,inflateSync} from 'node:zlib';

const part=(color,shift)=>color>>>shift&255;

/** 8-bit RGB or RGBA PNG → {width,height,pixels}; a pixel is 0xRRGGBBAA, and 0 where nothing is. */
function readPng(file) {
  let at=8,width=0,height=0,size=0;const data=[];
  while(at<file.length){
    const length=file.readUInt32BE(at),type=file.toString('latin1',at+4,at+8),body=file.subarray(at+8,at+8+length);at+=length+12;
    if(type==='IHDR'){
      width=body.readUInt32BE(0);height=body.readUInt32BE(4);size={2:3,6:4}[body[9]];
      if(body[8]!==8||!size||body[12])throw new Error('8비트 RGB/RGBA PNG만 읽습니다');
    }else if(type==='IDAT')data.push(body);
  }
  const raw=inflateSync(Buffer.concat(data)),stride=width*size,pixels=new Uint32Array(width*height);
  let above=new Uint8Array(stride);
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)],line=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1));
    for(let i=0;i<stride;i++){
      const a=i<size?0:line[i-size],b=above[i],c=i<size?0:above[i-size];
      if(filter===1)line[i]+=a;else if(filter===2)line[i]+=b;else if(filter===3)line[i]+=(a+b)>>1;
      else if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);line[i]+=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
    }
    for(let x=0,i=0;x<width;x++,i+=size){const alpha=size===4?line[i+3]:255;pixels[y*width+x]=alpha?line[i]<<24|line[i+1]<<16|line[i+2]<<8|alpha:0;}
    above=line;
  }
  return {width,height,pixels};
}

/** Median cut: at most `most` colours, each the most frequent one of its group, so that flat areas keep their exact colour. */
function pickColors(counts,most) {
  const measure=colors=>{
    let shift=0,spread=-1,weight=0;
    for(const s of [24,16,8,0]){let low=255,high=0;for(const c of colors){low=Math.min(low,part(c,s));high=Math.max(high,part(c,s));}if(high-low>spread){spread=high-low;shift=s;}}
    for(const c of colors)weight+=counts.get(c);
    return {colors,shift,score:spread*Math.sqrt(weight)};
  };
  const groups=[measure([...counts.keys()])];
  while(groups.length<most){
    const group=groups.reduce((a,b)=>b.score>a.score?b:a);
    if(!group.score)break;
    const colors=group.colors.sort((a,b)=>part(a,group.shift)-part(b,group.shift)),middle=(part(colors[0],group.shift)+part(colors.at(-1),group.shift))/2;
    const cut=colors.findIndex(c=>part(c,group.shift)>middle);
    groups.splice(groups.indexOf(group),1,measure(colors.slice(0,cut)),measure(colors.slice(cut)));
  }
  return groups.map(group=>group.colors.reduce((a,b)=>counts.get(b)>counts.get(a)?b:a));
}

/** The place in `colors` of the one closest to each colour that is counted. */
const closest=(counts,colors)=>new Map([...counts.keys()].map(color=>{
  let least=Infinity,best=0;
  colors.forEach((c,i)=>{const far=[[24,2],[16,4],[8,3],[0,4]].reduce((sum,[s,weight])=>sum+weight*(part(c,s)-part(color,s))**2,0);if(far<least){least=far;best=i;}});
  return [color,best];
}));

export function smallPng(file) {
  const {width,height,pixels}=readPng(file),counts=new Map();
  for(const color of pixels)counts.set(color,(counts.get(color)||0)+1);
  const colors=pickColors(counts,256),place=closest(counts,colors),rows=Buffer.alloc((width+1)*height),head=Buffer.alloc(13);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)rows[y*(width+1)+x+1]=place.get(pixels[y*width+x]);
  head.writeUInt32BE(width,0);head.writeUInt32BE(height,4);head.set([8,3],8);
  const chunk=(type,body)=>{const out=Buffer.alloc(body.length+12);out.writeUInt32BE(body.length,0);out.write(type,4,'latin1');out.set(body,8);out.writeUInt32BE(crc32(out.subarray(4,-4)),body.length+8);return out;};
  return Buffer.concat([file.subarray(0,8),chunk('IHDR',head),chunk('PLTE',Buffer.from(colors.flatMap(c=>[part(c,24),part(c,16),part(c,8)]))),chunk('tRNS',Buffer.from(colors.map(c=>part(c,0)))),chunk('IDAT',deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}

function lzw(indexes) {
  const out=[],block=[];let bits=0,held=0,width=9,next=258,table=new Map();
  const flush=()=>{if(block.length)out.push(Buffer.from([block.length,...block.splice(0)]));};
  const put=code=>{bits|=code<<held;held+=width;while(held>=8){block.push(bits&255);bits>>>=8;held-=8;if(block.length===255)flush();}};
  put(256);
  let prefix=indexes[0];
  for(let i=1;i<indexes.length;i++){
    const key=prefix<<8|indexes[i],code=table.get(key);
    if(code!==undefined){prefix=code;continue;}
    put(prefix);prefix=indexes[i];
    if(next<4096){table.set(key,next);if(next++===1<<width)width++;}
    else{put(256);table=new Map();width=9;next=258;}
  }
  put(prefix);put(257);if(held)block.push(bits&255);flush();
  return Buffer.concat([Buffer.from([8]),...out,Buffer.from([0])]);
}

/** frames: [{png,ms}] of one size → a GIF that loops for ever. Every frame after the first holds only the pixels that
    changed; the rest is transparent and keeps what was there. */
export function writeGif(frames) {
  // What each frame changes (where, to which colour) and its box. A GIF pixel is there or not, never half.
  let width,height,last;const counts=new Map();
  const changes=frames.map(({png,ms})=>{
    const picture=readPng(png),pixels=picture.pixels.map(color=>part(color,0)<128?0:color|255),places=[];({width,height}=picture);
    let left=width,top=height,right=-1,bottom=-1;
    for(let i=0;i<pixels.length;i++){
      const color=pixels[i];if(!color||last&&color===last[i])continue;
      places.push(i);counts.set(color,(counts.get(color)||0)+1);
      const x=i%width,y=(i-x)/width;if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
    }
    last=pixels;
    return {ms,places,colors:places.map(i=>pixels[i]),box:places.length?[left,top,right-left+1,bottom-top+1]:[0,0,1,1]};
  });
  const CLEAR=255,colors=pickColors(counts,CLEAR),place=closest(counts,colors);
  const word=n=>[n&255,n>>8],palette=Buffer.alloc(768);colors.forEach((c,i)=>palette.set([part(c,24),part(c,16),part(c,8)],i*3));
  const out=[Buffer.from('GIF89a'),Buffer.from([...word(width),...word(height),0xf7,0,0]),palette,Buffer.from([0x21,0xff,11,...Buffer.from('NETSCAPE2.0'),3,1,0,0,0])];
  for(const {ms,places,colors,box:[left,top,w,h]} of changes){
    const area=new Uint8Array(w*h).fill(CLEAR);
    places.forEach((i,n)=>{const x=i%width;area[((i-x)/width-top)*w+x-left]=place.get(colors[n]);});
    out.push(Buffer.from([0x21,0xf9,4,0x05,...word(Math.round(ms/10)),CLEAR,0,0x2c,...word(left),...word(top),...word(w),...word(h),0]),lzw(area));
  }
  return Buffer.concat([...out,Buffer.from([0x3b])]);
}
