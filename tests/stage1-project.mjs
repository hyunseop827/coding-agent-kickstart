// Shared by the unit tests and the browser E2E: a complete configuration, its files in a folder, and what --dry-run printed.
import {mkdtempSync,mkdirSync,writeFileSync,chmodSync,readdirSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStage1Defaults,AGENT_IDS} from '../web/stage1-config.mjs';
import {buildStage1Files} from '../web/stage1-package.mjs';

export function tempDir(t,prefix='stage1-'){
  const dir=mkdtempSync(path.join(os.tmpdir(),prefix));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

/** A complete configuration. Where `clis` has none, an agent keeps the CLI of createStage1Defaults (A Claude Code, B Codex, C Claude Code, D Codex). */
export function stage1State({os:target='macos',count=2,name='앱',context='',common='',clis=[],models=[],roles=[],documents=[]}={}){
  const value=createStage1Defaults();
  Object.assign(value,{os:target,project:{name,context},agentCount:count,commonInstructions:common});
  AGENT_IDS.forEach((id,index)=>Object.assign(value.agents[id],{cli:clis[index]??value.agents[id].cli,model:models[index]??'',roleName:roles[index]??id+' 역할',roleDocument:documents[index]??id+' 역할 문서'}));
  return value;
}
/** The file of buildStage1Files at `name` inside the project folder. */
export const fileOf=(files,name)=>files.find(item=>item.path.split('/').slice(1).join('/')===name);

/** Writes the download under `parent` with each entry's mode; returns the project root. */
export function writeProject(parent,state){
  const files=buildStage1Files(state);
  for(const file of files){
    const target=path.join(parent,file.path);
    mkdirSync(path.dirname(target),{recursive:true});
    writeFileSync(target,file.content);
    if(file.mode!==undefined)chmodSync(target,file.mode);
  }
  return {root:path.join(parent,files[0].path.split('/')[0]),files};
}

/** The key=value lines of --dry-run, whatever else it printed (launch.ps1 has no stderr of its own). */
export const parsePlan=stdout=>Object.fromEntries(stdout.split(/\r?\n/).filter(line=>/^[a-z][a-z.ABCD]*=/.test(line)).map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));

/** Relative paths of every file and directory under `root`. */
export function tree(root,base=root){
  return readdirSync(root,{withFileTypes:true}).flatMap(item=>{
    const file=path.join(root,item.name),relative=path.relative(base,file);
    return item.isDirectory()?[relative+'/',...tree(file,base)]:[relative];
  }).sort();
}
