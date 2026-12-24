import {readFileSync,statSync} from 'node:fs';
import path from 'node:path';
import {stage1State} from './stage1-project.mjs';

/** Shared by tests/stage1-windows-format.test.mjs and tests/stage1-launcher-windows.test.mjs. */

/** stage1State for Windows, with user text that no launcher may hold. */
export const windowsState=options=>stage1State({os:'windows',name:'윈도우 앱',common:'공통 지침',...options});

/** Independent JS version of the launcher's snapshot: JSON.stringify(…, null, 2) with every UTF-16
 * code unit above 0x7F as a lowercase \uXXXX, the rule launch.ps1 follows (docs/STAGE1_DESIGN.md 7). */
export const snapshotJson=value=>JSON.stringify(value,null,2).replace(/[^\x00-\x7f]/g,character=>'\\u'+character.charCodeAt(0).toString(16).padStart(4,'0'));
/** A document's `lines` in the snapshot: each line with its LF, and a line of more than 500 code points
 * cut into parts of at most 500 (a surrogate pair is one code point and stays whole). */
const SNAPSHOT_LINE_LIMIT=500;
export function snapshotLines(text){
  const lines=[];
  for(const line of text.match(/[^\n]*\n|[^\n]+/g)??[]){
    const points=Array.from(line);
    for(let index=0;index<points.length;index+=SNAPSHOT_LINE_LIMIT)lines.push(points.slice(index,index+SNAPSHOT_LINE_LIMIT).join(''));
  }
  return lines;
}
const isFile=file=>{try{return statSync(file).isFile();}catch{return false;}};
/** What launch.ps1 should write for `documents` (relative to .workflow/). */
export function expectedSnapshot(root,agentId,documents){
  const found=[];
  for(const name of documents.map(item=>'.workflow/'+item)){
    const file=path.join(root,...name.split('/'));
    if(!isFile(file))throw new Error('missing '+name);
    // Like Get-Content -Encoding UTF8: a leading BOM is dropped; invalid UTF-8 is refused.
    const content=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file));
    if(content.includes('�'))throw new Error('U+FFFD in '+name);
    found.push({path:name,lines:snapshotLines(content)});
  }
  return snapshotJson({schemaVersion:2,agentId,documents:found});
}

/** PROJECT_CONTEXT.md contents and whether both launchers must call the description empty: the
 * marker anywhere in the file, whatever surrounds it (CRLF, spaces, U+0085, a BOM, other text).
 * tests/stage1-launcher-posix.test.mjs runs the same cases, so both launchers judge alike. */
export const CONTEXT_CASES=Object.freeze([
  ['<!-- coding-agent-kickstart:context-empty -->\n# 프로젝트 설명\n','empty'],
  ['# 제목\r\n<!-- coding-agent-kickstart:context-empty -->\r\n','empty'],
  ['# 제목\r<!-- coding-agent-kickstart:context-empty -->\r','empty'],
  ['  <!-- coding-agent-kickstart:context-empty -->  \n','empty'],
  ['\t<!-- coding-agent-kickstart:context-empty -->','empty'],
  ['\uFEFF<!-- coding-agent-kickstart:context-empty -->\n','empty'],
  ['설명\n\u0085<!-- coding-agent-kickstart:context-empty -->\n','empty'],
  ['설명 <!-- coding-agent-kickstart:context-empty --> 안\n','empty'],
  ['# 프로젝트 설명\n\n정리한 설명입니다.\n','filled'],
  ['# 설명\n<!-- coding-agent-kickstart:context -->\n<!-- coding-agent-kickstart:context-empty --\n','filled'],
  ['','filled'],
]);

export const decodePowerShellCommand=encoded=>Buffer.from(encoded,'base64').toString('utf16le');

/** PowerShell 7 for the portable checks: WORKFLOW_TEST_PWSH, then pwsh on PATH. Windows itself
 * runs the real Windows PowerShell tests instead. */
export function findPwsh(){
  if(process.platform==='win32')return null;
  const candidates=[process.env.WORKFLOW_TEST_PWSH,...(process.env.PATH||'').split(path.delimiter).filter(Boolean).map(directory=>path.join(directory,'pwsh'))];
  return candidates.find(file=>file&&isFile(file))||null;
}

/** Strips PowerShell comments and single-quoted strings, leaving only code to scan. */
export function powerShellCode(source){
  return source.replace(/^﻿/,'').split(/\r?\n/).map(line=>{
    let code='';
    for(let index=0;index<line.length;index++){
      const character=line[index];
      if(character==="'"){
        let end=index+1;
        for(;end<line.length;end++){if(line[end]==="'"){if(line[end+1]==="'"){end++;continue;}break;}}
        code+="''";index=end;continue;
      }
      if(character==='#')break;
      code+=character;
    }
    return code;
  }).join('\n');
}
