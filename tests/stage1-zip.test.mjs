import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createStage1Zip} from '../web/stage1-zip.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function parseZip(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22;
  assert.equal(view.getUint32(end,true),0x06054b50);
  const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true);let offset=view.getUint32(end+16,true);
  assert.equal(offset+size,end);
  const entries=[];
  for(let index=0;index<count;index++){
    assert.equal(view.getUint32(offset,true),0x02014b50);
    const nameLength=view.getUint16(offset+28,true),local=view.getUint32(offset+42,true),length=view.getUint32(offset+24,true);
    const name=decoder.decode(bytes.subarray(offset+46,offset+46+nameLength));
    assert.equal(view.getUint32(local,true),0x04034b50);
    const localName=view.getUint16(local+26,true),data=bytes.subarray(local+30+localName,local+30+localName+length);
    entries.push({name,madeBy:view.getUint16(offset+4,true),needed:view.getUint16(offset+6,true),flags:view.getUint16(offset+8,true),method:view.getUint16(offset+10,true),attrs:view.getUint32(offset+38,true),content:decoder.decode(data)});
    offset+=46+nameLength;
  }
  return entries;
}
const FILES=[
  {path:'내 프로젝트/README-workflow.md',content:'# 안내\n한글 내용\n'},
  {path:'내 프로젝트/.workflow/.gitignore',content:'runtime/\n'},
  {path:'내 프로젝트/.workflow/empty.txt',content:''},
  {path:'a/b/c/d.txt',content:'\uFEFFbom\r\ncrlf\r\n'},
  {path:'emoji-😀.md',content:'😀 '.repeat(1000)},
];
const ZIP_DIGESTS=['e22f625c68d6be6f735f02a5f16e7530deb6fe186f0e1c21001e5573f38f8514','8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85','e8cb56d970bc66385fded829ef9d0e3977d70e7dc64cdfaed6d9e7adf0b68cb1'];

// The writer's bytes are fixed: the same files always give the same ZIP (taken when the writer
// still matched the earlier generator's createZip byte for byte). Change them only with an intended
// change to the ZIP format.
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
test('entries without mode keep their fixed bytes',()=>{
  const many=Array.from({length:300},(_,index)=>({path:`p/${index}/파일-${index}.txt`,content:'x'.repeat(index)}));
  assert.deepEqual([FILES,[],many].map(files=>sha256(createStage1Zip(files))),ZIP_DIGESTS);
});

test('mode records Unix permissions in the central directory only',()=>{
  const files=[{path:'f/workflow',content:'#!/bin/sh\nexit 0\n',mode:0o755},...FILES,{path:'f/private',content:'x',mode:0o600}];
  const bytes=createStage1Zip(files),entries=parseZip(bytes);
  assert.deepEqual(entries.map(entry=>entry.name),files.map(file=>file.path));
  assert.deepEqual(entries.map(entry=>entry.content),files.map(file=>file.content));
  for(const entry of entries){assert.equal(entry.needed,20);assert.equal(entry.flags,0x800,'UTF-8 names');assert.equal(entry.method,0,'stored');}
  assert.equal(entries[0].madeBy,0x0314);assert.equal(entries[0].attrs,(0o100755*65536)>>>0);
  assert.equal(entries[0].attrs>>>16,0o100755);
  assert.equal(entries.at(-1).madeBy,0x0314);assert.equal(entries.at(-1).attrs>>>16,0o100600);
  for(const entry of entries.slice(1,-1)){assert.equal(entry.madeBy,20);assert.equal(entry.attrs,0);}
  // Only the made-by and attribute fields of moded entries differ from the same files without mode.
  const plain=createStage1Zip(files.map(({path,content})=>({path,content})));
  assert.equal(plain.length,bytes.length);
  const differing=[...bytes.keys()].filter(index=>bytes[index]!==plain[index]);
  assert.ok(differing.length>0&&differing.length<=12,String(differing.length));
});

test('the same input always gives the same bytes',()=>{
  const files=[{path:'r/workflow',content:'x',mode:0o755},...FILES];
  assert.deepEqual(createStage1Zip(files),createStage1Zip(structuredClone(files)));
});

test('unsafe paths, duplicates, bad modes and non-text contents are rejected',()=>{
  for(const path of ['/abs','a\\b','C:x','a:b','a//b','./a','a/./b','a/../b','..','a/','',undefined,7])
    assert.throws(()=>createStage1Zip([{path,content:'x'}]),/안전하지 않거나 중복된 ZIP 경로입니다/,String(path));
  assert.throws(()=>createStage1Zip([{path:'a',content:'1'},{path:'a',content:'2'}]),/안전하지 않거나 중복된/);
  for(const mode of [-1,0o10000,1.5,'755',null,Number.NaN])assert.throws(()=>createStage1Zip([{path:'a',content:'x',mode}]),/ZIP 파일 권한이 올바르지 않습니다/,String(mode));
  for(const content of [undefined,null,3,new Uint8Array(1)])assert.throws(()=>createStage1Zip([{path:'a',content}]),/ZIP 파일 내용은 텍스트여야 합니다/);
  assert.throws(()=>createStage1Zip('x'),/ZIP 파일 수가 올바르지 않습니다/);
  assert.throws(()=>createStage1Zip([null]),/안전하지 않거나/);
});

const available=command=>{const result=spawnSync(command,['-h'],{encoding:'utf8'});return !result.error;};
async function extracted(t,tool,args,folder){
  const base=await mkdtemp(path.join(os.tmpdir(),'workflow-stage1-zip-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const archive=path.join(base,'p.zip'),out=path.join(base,'out');
  await writeFile(archive,createStage1Zip([{path:folder+'/workflow',content:'#!/bin/sh\necho ok\n',mode:0o755},{path:folder+'/README-workflow.md',content:'# 안내\n'}]));
  const result=spawnSync(tool,args(archive,out),{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  return path.join(out,folder);
}
// The README entry here has no mode (a FAT-host entry), and Info-ZIP unzip without Unicode support
// (macOS /usr/bin/unzip) converts such names from the DOS code page whatever the locale, so unzip gets
// an ASCII folder; the stage-1 ZIP gives every entry a mode, and tests/stage1-package.test.mjs runs
// unzip on a Korean folder. ditto (macOS Archive Utility's engine) also checks the Korean name here.
for(const [tool,args,folder] of [['unzip',(archive,out)=>['-q',archive,'-d',out],'folder'],['ditto',(archive,out)=>['-x','-k',archive,out],'한글 폴더']]){
  test(`${tool} restores the executable bit${folder==='folder'?'':' and the UTF-8 folder name'}`,{skip:process.platform==='win32'||!available(tool)?`${tool} is not available`:false},async t=>{
    const root=await extracted(t,tool,args,folder);
    assert.equal((await stat(path.join(root,'workflow'))).mode&0o100,0o100,'owner may execute workflow');
    assert.equal(await readFile(path.join(root,'README-workflow.md'),'utf8'),'# 안내\n');
    assert.equal((await stat(path.join(root,'README-workflow.md'))).mode&0o111,0,'files without mode are not executable');
  });
}
