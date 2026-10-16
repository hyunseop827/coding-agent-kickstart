/** Stored (uncompressed) ZIP writer. For entries without `mode` the bytes are those of package.mjs
 * createZip (tests/stage1-zip.test.mjs compares them); `mode` adds Unix permissions to the central
 * directory (version made by 0x0314, external attributes of a regular file) so that unzip tools
 * restore an executable `workflow`. The same input always gives the same bytes. */
const encoder=new TextEncoder();
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function record(size){const bytes=new Uint8Array(size);return{bytes,view:new DataView(bytes.buffer)};}
function concat(chunks){const result=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;}
const unsafePath=path=>typeof path!=='string'||path.startsWith('/')||path.includes('\\')||path.includes(':')||path.split('/').some(part=>!part||part==='.'||part==='..');

export function createStage1Zip(files){
  if(!Array.isArray(files)||files.length>65535)throw new Error('ZIP 파일 수가 올바르지 않습니다.');
  const locals=[],centrals=[],names=new Set();let offset=0;
  for(const file of files){
    if(unsafePath(file?.path)||names.has(file.path))throw new Error('안전하지 않거나 중복된 ZIP 경로입니다.');
    if(typeof file.content!=='string')throw new Error('ZIP 파일 내용은 텍스트여야 합니다.');
    const mode=file.mode;
    if(mode!==undefined&&(!Number.isInteger(mode)||mode<0||mode>0o7777))throw new Error('ZIP 파일 권한이 올바르지 않습니다.');
    names.add(file.path);const name=encoder.encode(file.path),data=encoder.encode(file.content);const crc=crc32(data);
    if(name.length>65535)throw new Error('ZIP 파일 이름이 너무 깁니다.');
    const local=record(30);const v=local.view;
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
    locals.push(local.bytes,name,data);
    const central=record(46);const c=central.view;
    c.setUint32(0,0x02014b50,true);c.setUint16(4,mode===undefined?20:0x0314,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);
    if(mode!==undefined)c.setUint32(38,((0o100000|mode)<<16)>>>0,true);
    c.setUint32(42,offset,true);
    centrals.push(central.bytes,name);offset+=local.bytes.length+name.length+data.length;
  }
  const directory=concat(centrals),end=record(22);end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,files.length,true);end.view.setUint16(10,files.length,true);end.view.setUint32(12,directory.length,true);end.view.setUint32(16,offset,true);
  return concat([...locals,directory,end.bytes]);
}
