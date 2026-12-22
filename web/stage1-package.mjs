import {AGENT_IDS,CLI_CHOICES,CLI_LABELS,CONTEXT_MARKER,MODEL_PATTERN,OS_CHOICES,createStage1Defaults,folderNameError,normalizeStage1State,resolveStage1} from './stage1-config.mjs';
import {STAGE1_TEMPLATES} from './stage1-templates.mjs';
import {createStage1Zip} from './stage1-zip.mjs';
import {windowPrompt,setupPrompt,fallbackWindowPrompt,fallbackSetupPrompt,identityArgs} from './stage1-prompts.mjs';
import {windowDocuments,setupDocuments,readmeDocument,agentsDocument,claudeDocument,agentDocument,projectContextDocument} from './stage1-documents.mjs';
import {posixLauncher,posixWindowsStub} from './stage1-launcher-posix.mjs';
import {windowsEntryCmd,windowsLauncherPs1,windowsStubCmd} from './stage1-launcher-windows.mjs';

/** Stage-1 ZIP contents (docs/STAGE1_DESIGN.md 4): every path starts with `<folder name>/`. */
export const PLACEHOLDER_FOLDER='프로젝트 이름';

/** What the launchers may embed: validated tokens and fixed ASCII text only, never user prose
 * (role names reach the terminal through menu.txt). Document paths are relative to .workflow/; both
 * launchers also require the root AGENTS.md. */
export function buildStage1Spec(config){
  if(!OS_CHOICES.includes(config?.os)||!Array.isArray(config.agents)||config.agents.length<1||config.agents.length>4)throw new Error('Invalid stage-1 configuration.');
  const multi=config.agents.length>1;
  const agents=config.agents.map(({id,cli,model},index)=>{
    if(id!==AGENT_IDS[index]||!CLI_CHOICES.includes(cli)||model!==null&&!(typeof model==='string'&&MODEL_PATTERN.test(model)))throw new Error('Invalid stage-1 agent.');
    const target={os:config.os,cli,id};
    return {id,cli,model,identityArgs:identityArgs(target),windowPrompt:windowPrompt(target),setupPrompt:multi?setupPrompt(target):null,
      fallbackWindowPrompt:fallbackWindowPrompt(target),fallbackSetupPrompt:multi?fallbackSetupPrompt(target):null,
      documents:{window:windowDocuments(id),setup:multi?setupDocuments(id):null}};
  });
  return {os:config.os,contextMarker:CONTEXT_MARKER,agents,hasMenu:multi};
}

const menuText=config=>config.agents.map(agent=>`${agent.id} · ${agent.roleName} (${CLI_LABELS[agent.cli]})\n`).join('');

// Every entry has a Unix mode, so the central directory says "made by Unix" (0x0314) for all of them:
// Info-ZIP unzip 6.00 without Unicode support (macOS /usr/bin/unzip) ignores the UTF-8 flag and
// converts the names of FAT-host entries from the DOS code page, which cannot create a Korean folder.
const FILE_MODE=0o644;
// One table for downloads and draft trees. `os` may be null in a draft (no launch.ps1 then).
// `claude` tells whether CLAUDE.md is made (a draft without a configuration lists it while A is Claude Code).
function layout(os,ids,claude){
  const multi=ids.length>1,agent=(c,id)=>c.config.agents.find(item=>item.id===id);
  return [
    {path:'AGENTS.md',make:c=>agentsDocument(c.config)},
    ...(claude?[{path:'CLAUDE.md',make:()=>claudeDocument()}]:[]),
    {path:'README-workflow.md',make:c=>readmeDocument(c.config)},
    {path:'workflow',mode:0o755,make:c=>c.config.os==='windows'?posixWindowsStub():posixLauncher(c.spec)},
    {path:'workflow.cmd',make:c=>c.config.os==='windows'?windowsEntryCmd():windowsStubCmd(c.config.os)},
    {path:'.workflow/.gitignore',make:()=>'runtime/\n'},
    {path:'.workflow/PROJECT_CONTEXT.md',make:c=>projectContextDocument(c.config)},
    ...ids.map(id=>({path:`.workflow/agents/${id}.md`,make:c=>agentDocument(c.config,agent(c,id))})),
    ...(os==='windows'?[{path:'.workflow/start/launch.ps1',make:c=>windowsLauncherPs1(c.spec)}]:[]),
    ...(multi?[{path:'.workflow/start/menu.txt',make:c=>menuText(c.config)}]:[]),
  ];
}
const usesClaude=agents=>agents.some(agent=>agent.cli==='claude');

export function buildStage1Files(state,{templates=STAGE1_TEMPLATES}={}){
  const config=resolveStage1(state,{templates}),context={config,spec:buildStage1Spec(config)};
  return layout(config.os,config.agents.map(agent=>agent.id),usesClaude(config.agents)).map(entry=>({path:config.folderName+'/'+entry.path,content:entry.make(context),mode:entry.mode??FILE_MODE}));
}

/** Paths for the page's file tree. Never throws: a draft that cannot be read lists the defaults,
 * and an invalid project name shows PLACEHOLDER_FOLDER. */
export function listStage1Paths(state,{templates=STAGE1_TEMPLATES}={}){
  let draft;
  try{draft=normalizeStage1State(state);}catch{draft=createStage1Defaults();}
  const folder=folderNameError(draft.project.name)?PLACEHOLDER_FOLDER:draft.project.name;
  let count=draft.agentCount;
  if(draft.mode==='template'){
    const template=Array.isArray(templates)?templates.find(item=>item?.id===draft.templateId):null;
    count=Array.isArray(template?.agents)?Math.min(template.agents.length,AGENT_IDS.length):0;
  }
  const ids=AGENT_IDS.slice(0,count);
  return layout(draft.os,ids,usesClaude(ids.map(id=>draft.agents[id]))).map(entry=>folder+'/'+entry.path);
}

export function buildStage1Zip(state,options={}){
  const files=buildStage1Files(state,options);
  return {bytes:createStage1Zip(files),fileName:files[0].path.split('/')[0]+'.zip'};
}
