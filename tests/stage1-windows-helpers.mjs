import {existsSync,mkdirSync,readFileSync,statSync,writeFileSync,chmodSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {createStage1Defaults,AGENT_IDS} from '../web/stage1-config.mjs';
import {buildStage1Files} from '../web/stage1-package.mjs';

/** Shared by tests/stage1-windows-format.test.mjs and tests/stage1-launcher-windows.test.mjs. */

export function windowsState({count=2,name='윈도우 앱',context='',clis=['claude','codex','codex'],models=[],os='windows'}={}){
  const state=createStage1Defaults();
  Object.assign(state,{os,project:{name,context},agentCount:count,commonInstructions:'공통 지침'});
  AGENT_IDS.forEach((id,index)=>Object.assign(state.agents[id],{cli:clis[index],model:models[index]??'',roleName:id+' 역할',roleDocument:id+' 역할 문서'}));
  return state;
}
const relative=item=>item.path.split('/').slice(1).join('/');
export const fileOf=(files,name)=>files.find(item=>relative(item)===name);
/** Writes the ZIP's files under `parent` and returns the project folder. */
export function writeProject(parent,state){
  const files=buildStage1Files(state);
  for(const item of files){
    const file=path.join(parent,...item.path.split('/'));
    mkdirSync(path.dirname(file),{recursive:true});
    writeFileSync(file,item.content);
    if(item.mode&&process.platform!=='win32')chmodSync(file,item.mode);
  }
  return {root:path.join(parent,files[0].path.split('/')[0]),files};
}

/** Independent JS version of the launcher's snapshot: JSON.stringify(…, null, 2) with every UTF-16
 * code unit above 0x7F as a lowercase \uXXXX, the rule of the stage-2 context command. */
export const snapshotJson=value=>JSON.stringify(value,null,2).replace(/[^\x00-\x7f]/g,character=>'\\u'+character.charCodeAt(0).toString(16).padStart(4,'0'));
/** A document's `lines` in the snapshot: each line with its LF, and a line of more than 500 code points
 * cut into parts of at most 500 (a surrogate pair is one code point and stays whole). */
export const SNAPSHOT_LINE_LIMIT=500;
export function snapshotLines(text){
  const lines=[];
  for(const line of text.match(/[^\n]*\n|[^\n]+/g)??[]){
    const points=Array.from(line);
    for(let index=0;index<points.length;index+=SNAPSHOT_LINE_LIMIT)lines.push(points.slice(index,index+SNAPSHOT_LINE_LIMIT).join(''));
  }
  return lines;
}
const isFile=file=>{try{return statSync(file).isFile();}catch{return false;}};
/** What launch.ps1 should write for `documents` (relative to .workflow/) plus the optional root documents. */
export function expectedSnapshot(root,agentId,documents,optionalRootDocuments=['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md']){
  const found=[],missingOptionalDocuments=[];
  for(const [name,optional] of [...documents.map(item=>['.workflow/'+item,false]),...optionalRootDocuments.map(item=>[item,true])]){
    const file=path.join(root,...name.split('/'));
    if(!isFile(file)){if(optional){missingOptionalDocuments.push(name);continue;}throw new Error('missing '+name);}
    // Like Get-Content -Encoding UTF8: a leading BOM is dropped; invalid UTF-8 is refused.
    const content=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file));
    if(content.includes('�'))throw new Error('U+FFFD in '+name);
    found.push({path:name,lines:snapshotLines(content)});
  }
  return snapshotJson({schemaVersion:1,agentId,documents:found,missingOptionalDocuments});
}

/** PROJECT_CONTEXT.md contents and whether both launchers must call the description empty: the
 * marker anywhere in the file, whatever surrounds it (CRLF, spaces, U+0085, a BOM, other text).
 * tests/stage1-launcher-posix.test.mjs runs the same cases, so both launchers judge alike. */
export const CONTEXT_CASES=Object.freeze([
  ['<!-- workflow-studio:context-empty -->\n# 프로젝트 설명\n','empty'],
  ['# 제목\r\n<!-- workflow-studio:context-empty -->\r\n','empty'],
  ['# 제목\r<!-- workflow-studio:context-empty -->\r','empty'],
  ['  <!-- workflow-studio:context-empty -->  \n','empty'],
  ['\t<!-- workflow-studio:context-empty -->','empty'],
  ['\uFEFF<!-- workflow-studio:context-empty -->\n','empty'],
  ['설명\n\u0085<!-- workflow-studio:context-empty -->\n','empty'],
  ['설명 <!-- workflow-studio:context-empty --> 안\n','empty'],
  ['# 프로젝트 설명\n\n정리한 설명입니다.\n','filled'],
  ['# 설명\n<!-- workflow-studio:context -->\n<!-- workflow-studio:context-empty --\n','filled'],
  ['','filled'],
]);

/** key=value lines of --dry-run. */
export function parsePlan(stdout){
  return Object.fromEntries(stdout.split(/\r?\n/).filter(line=>/^[a-z][a-z.ABC]*=/.test(line)).map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));
}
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

export const listTree=directory=>existsSync(directory)?readdirSync(directory,{recursive:true}).map(String).sort():[];
