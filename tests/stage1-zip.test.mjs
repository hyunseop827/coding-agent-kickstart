import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStage1Zip} from '../web/stage1-zip.mjs';

// The writer's bytes are fixed: the same files always give the same ZIP. Change the digests only with an intended
// change to the ZIP format; tests/stage1-package.test.mjs shows that unzip and ditto read the product's ZIP.
const FILES=[
  {path:'내 프로젝트/workflow',content:'#!/bin/sh\nexit 0\n',mode:0o755},
  {path:'내 프로젝트/README-workflow.md',content:'# 안내\n한글 내용\n',mode:0o644},
  {path:'내 프로젝트/.workflow/empty.txt',content:'',mode:0o644},
  {path:'a/b/c/d.txt',content:'\uFEFFbom\r\ncrlf\r\n',mode:0o600},
  {path:'emoji-😀.md',content:'😀 '.repeat(1000),mode:0o644},
];
const ZIP_DIGESTS=['bd95b19993bd2b8c6cf5a736b66e3331be5f2f0dce81012101a8e1607e472dd5','8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85','7543d9fe03f025e245d0e2558fca5a1618a93b3e6ce979bb59818d3924a28a03'];
test('the same files always give the same bytes',()=>{
  const many=Array.from({length:300},(_,index)=>({path:`p/${index}/파일-${index}.txt`,content:'x'.repeat(index),mode:0o644}));
  assert.deepEqual([FILES,[],many].map(files=>createHash('sha256').update(createStage1Zip(files)).digest('hex')),ZIP_DIGESTS);
});

test('unsafe paths, duplicates, bad modes and non-text contents are rejected',()=>{
  for(const path of ['/abs','a\\b','C:x','a:b','a//b','./a','a/./b','a/../b','..','a/','',undefined,7])
    assert.throws(()=>createStage1Zip([{path,content:'x',mode:0o644}]),/안전하지 않거나 중복된 ZIP 경로입니다/,String(path));
  assert.throws(()=>createStage1Zip([{path:'a',content:'1',mode:0o644},{path:'a',content:'2',mode:0o644}]),/안전하지 않거나 중복된/);
  for(const mode of [-1,0o10000,1.5,'755',null,undefined,Number.NaN])assert.throws(()=>createStage1Zip([{path:'a',content:'x',mode}]),/ZIP 파일 권한이 올바르지 않습니다/,String(mode));
  for(const content of [undefined,null,3,new Uint8Array(1)])assert.throws(()=>createStage1Zip([{path:'a',content,mode:0o644}]),/ZIP 파일 내용은 텍스트여야 합니다/);
  assert.throws(()=>createStage1Zip('x'),/ZIP 파일 수가 올바르지 않습니다/);
  assert.throws(()=>createStage1Zip([null]),/안전하지 않거나/);
});
