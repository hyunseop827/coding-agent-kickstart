import test from 'node:test';
import assert from 'node:assert/strict';
import {createStage1Defaults,resolveStage1,AGENT_IDS,CONTEXT_MARKER,MODEL_PATTERN,OS_CHOICES} from '../web/stage1-config.mjs';
import {buildStage1Files,buildStage1Spec,buildStage1Zip,listStage1Paths,PLACEHOLDER_FOLDER} from '../web/stage1-package.mjs';
import {isSafePrompt} from '../web/stage1-prompts.mjs';
import {createStage1Zip} from '../web/stage1-zip.mjs';
import {spawnSync} from 'node:child_process';

const TEMPLATES=[1,2,3,4].map(count=>({id:'team-'+count,name:count+'명 팀',commonInstructions:'템플릿 지침',
  agents:AGENT_IDS.slice(0,count).map(id=>({id,roleName:'템플릿 '+id,roleDocument:'템플릿 문서 '+id}))}));
function state({os='macos',count=2,mode='custom',name='내 프로젝트',context='',clis=['claude','codex','claude','codex'],models=[]}={}){
  const value=createStage1Defaults();
  Object.assign(value,{os,project:{name,context},agentCount:count,commonInstructions:'공통'});
  AGENT_IDS.forEach((id,index)=>Object.assign(value.agents[id],{cli:clis[index],model:models[index]??'',roleName:id+' 역할',roleDocument:id+' 문서'}));
  if(mode==='template')Object.assign(value,{mode,templateId:'team-'+count,agentCount:1});
  return value;
}
// A is Claude Code in these states, so CLAUDE.md is there whenever an agent is.
function expectedPaths(os,count,claude=count>0){
  const ids=AGENT_IDS.slice(0,count),multi=count>1;
  return ['AGENTS.md',...(claude?['CLAUDE.md']:[]),'README-workflow.md','workflow','workflow.cmd','.workflow/.gitignore','.workflow/PROJECT_CONTEXT.md',
    ...ids.map(id=>`.workflow/agents/${id}.md`),...(os==='windows'?['.workflow/start/launch.ps1']:[]),...(multi?['.workflow/start/menu.txt']:[])];
}
const file=(files,relative)=>files.find(item=>item.path.split('/').slice(1).join('/')===relative);
const SCRIPTS=['workflow','workflow.cmd','.workflow/start/launch.ps1'];

test('file sets per OS, agent count and mode: one root folder, no Node.js runner, menu only for 2-4 agents',()=>{
  for(const os of OS_CHOICES)for(const count of [1,2,3,4])for(const mode of ['custom','template']){
    const label=`${os} ${count} ${mode}`,input=state({os,count,mode});
    const files=buildStage1Files(input,{templates:TEMPLATES});
    assert.deepEqual(files.map(item=>item.path),expectedPaths(os,count).map(item=>'내 프로젝트/'+item),label);
    assert.deepEqual(listStage1Paths(input,{templates:TEMPLATES}),files.map(item=>item.path),label+': the tree shows the download');
    for(const item of files){
      assert.ok(item.path.startsWith('내 프로젝트/'),item.path);
      assert.doesNotMatch(item.path,/\.mjs$|workflow\.mjs|node_modules/);
      assert.equal(typeof item.content,'string');
      // Every entry has a Unix mode (made by Unix), so unzip without Unicode support keeps UTF-8 names.
      assert.equal(item.mode,item.path==='내 프로젝트/workflow'?0o755:0o644,item.path);
    }
    assert.equal(file(files,'.workflow/.gitignore').content,'runtime/\n');
    assert.equal(file(files,'CLAUDE.md').content,'@AGENTS.md\n');
    assert.match(file(files,'AGENTS.md').content,/^# 작업 방식 — 내 프로젝트\n/);
    assert.match(file(files,'AGENTS.md').content,mode==='template'?/## 공통 지침\n\n템플릿 지침\n/:/## 공통 지침\n\n공통\n/);
    if(count>1){
      const menu=file(files,'.workflow/start/menu.txt').content;
      const names=mode==='template'?AGENT_IDS.slice(0,count).map(id=>'템플릿 '+id):AGENT_IDS.slice(0,count).map(id=>id+' 역할');
      assert.equal(menu,AGENT_IDS.slice(0,count).map((id,index)=>`${id} · ${names[index]} (${['Claude Code','Codex','Claude Code','Codex'][index]})\n`).join(''),label);
    }
    const readme=file(files,'README-workflow.md').content;
    assert.match(readme,/\.\/workflow/);assert.doesNotMatch(readme,/node|workflow\.mjs/i);
    if(os==='windows')assert.match(readme,/\.\\workflow\.cmd/);
    if(mode==='template')assert.match(file(files,'.workflow/agents/A.md').content,/^# A 담당 — 템플릿 A\n\n템플릿 문서 A\n$/);
  }
});

test('CLAUDE.md only when a Claude Code agent exists',()=>{
  for(const os of OS_CHOICES){
    const codex=buildStage1Files(state({os,count:2,clis:['codex','codex']}));
    assert.deepEqual(codex.map(item=>item.path),expectedPaths(os,2,false).map(item=>'내 프로젝트/'+item));
    assert.deepEqual(listStage1Paths(state({os,count:2,clis:['codex','codex']})),codex.map(item=>item.path));
    // Only the agents shown count: a hidden Claude Code slot makes no CLAUDE.md.
    assert.deepEqual(buildStage1Files(state({os,count:1,clis:['codex','claude']})).map(item=>item.path),expectedPaths(os,1,false).map(item=>'내 프로젝트/'+item));
    assert.ok(file(buildStage1Files(state({os,count:2,clis:['codex','claude']})),'CLAUDE.md'));
  }
});

test('launcher files keep their formats: sh with LF, ASCII CRLF cmd without BOM, ps1 with BOM and CRLF',()=>{
  for(const os of OS_CHOICES)for(const count of [1,4]){
    const files=buildStage1Files(state({os,count}));
    const sh=file(files,'workflow').content,cmd=file(files,'workflow.cmd').content;
    assert.ok(sh.startsWith('#!/bin/sh\n'));assert.doesNotMatch(sh,/\r/);assert.ok(!sh.startsWith('\uFEFF'));
    assert.match(cmd,/^[\x00-\x7f]*$/,'ASCII .cmd');assert.doesNotMatch(cmd,/(?<!\r)\n/,'CRLF only');assert.ok(cmd.endsWith('\r\n'));
    if(os==='windows'){
      const ps1=file(files,'.workflow/start/launch.ps1').content;
      assert.ok(ps1.startsWith('\uFEFF'));assert.doesNotMatch(ps1,/(?<!\r)\n/);
    }
  }
});

// dash is the strictest POSIX sh commonly installed (Ubuntu /bin/sh); skipped where it is missing.
const dash=process.platform!=='win32'&&!spawnSync('dash',['-c','exit 0']).error;
test('every sh script passes a dash syntax check',{skip:dash?false:'dash is not available'},()=>{
  for(const os of OS_CHOICES)for(const count of [1,2,3]){
    const script=file(buildStage1Files(state({os,count})),'workflow').content;
    const result=spawnSync('dash',['-n'],{input:script,encoding:'utf8'});
    assert.equal(result.status,0,`${os} ${count}: ${result.stderr}`);
  }
});

// Every user-written field carries unique markers (ZQ1-ZQ9, 고유표식) inside shell, cmd and PowerShell
// metacharacters; none may reach a launcher script, whatever the launcher itself contains.
const HOSTILE=["’‘‚‛ZQ1","$(touch ZQ2)","`ZQ3`","a;b&c|ZQ4","%PATH%ZQ5","!x!ZQ6","^ZQ7","'ZQ8\"","ZQ9 고유표식역할","<ZQ10>","ZQ11\\ 고유표식"];
test('user text never appears in workflow, workflow.cmd or launch.ps1, whatever it contains',()=>{
  for(const os of OS_CHOICES)for(const count of [1,2,3,4]){
    // % [ ] ` are not allowed in a project name (3.3); the other fields still carry %PATH% and backticks.
    const name="’$(ZQ0);&!x!^ #~ {y} (1) 고유표식폴더";
    const input=state({os,count,name,context:HOSTILE.join('\n')});
    input.commonInstructions=HOSTILE.join('\n')+'\n고유표식공통';
    AGENT_IDS.forEach((id,index)=>Object.assign(input.agents[id],{roleName:HOSTILE[index*3]+' '+HOSTILE[index*3+1],roleDocument:HOSTILE.join('\n')+'\n줄\n바꿈 고유표식문서'}));
    const files=buildStage1Files(input);
    assert.ok(file(files,'.workflow/PROJECT_CONTEXT.md').content.includes('$(touch ZQ2)'),'documents keep the text');
    assert.ok(file(files,'README-workflow.md').content.includes(name));
    for(const relative of SCRIPTS){
      const script=file(files,relative)?.content;
      if(script===undefined)continue;
      const label=`${os} ${count} ${relative}`;
      assert.doesNotMatch(script,/ZQ\d|고유표식|[’‘‚‛]/,label);
      for(const text of [name,...HOSTILE,...AGENT_IDS.map(id=>input.agents[id].roleName)])assert.ok(!script.includes(text),label+': '+text);
    }
  }
});

test('spec: a Linux agent starts with the same CLI options and first instruction as a macOS one',()=>{
  const agents=os=>buildStage1Spec(resolveStage1(state({os,count:4,clis:['claude','codex','claude','codex']}))).agents;
  assert.deepEqual(agents('linux'),agents('macos'));
});

test('spec: validated tokens and fixed ASCII prompts only, documents relative to .workflow/, setup only for 2-4 agents',()=>{
  const resolved=resolveStage1(state({os:'windows',count:3,clis:['claude','codex','codex'],models:['claude-opus-4[1m]','','gpt-5.1:high']}));
  const spec=buildStage1Spec(resolved);
  assert.deepEqual(Object.keys(spec),['os','contextMarker','agents','hasMenu']);
  assert.equal(spec.os,'windows');assert.equal(spec.contextMarker,CONTEXT_MARKER);assert.equal(spec.hasMenu,true);
  assert.deepEqual(spec.agents.map(agent=>[agent.id,agent.cli,agent.model]),[['A','claude','claude-opus-4[1m]'],['B','codex',null],['C','codex','gpt-5.1:high']]);
  const [a,b]=spec.agents;
  // The agent ID also goes in as the CLI's own instructions, so /clear, /new and compaction keep it (real CLIs, 2026-10-18).
  assert.deepEqual(a.identityArgs,['--append-system-prompt','You are workflow agent A in this project folder. Follow AGENTS.md as agent A. Your role document is .workflow/agents/A.md.']);
  assert.deepEqual(b.identityArgs,['-c','developer_instructions=You are workflow agent B in this project folder. Follow AGENTS.md as agent B. Your role document is .workflow/agents/B.md.']);
  assert.equal(a.windowPrompt,'You are agent A. Follow the startup steps in AGENTS.md as agent A. Read the documents with your Read tool, not with shell commands. Respond to the user in the language of the project documents.');
  assert.equal(a.setupPrompt,'You are agent A. The project description is empty and you are its setup agent: read .workflow/PROJECT_CONTEXT.md with your Read tool, not with shell commands, and follow its setup steps now. Respond to the user in the language of the project documents.');
  assert.equal(a.fallbackWindowPrompt,a.windowPrompt);
  // Windows Codex: read-only reads of the ASCII snapshot (by line range when a CLI cuts the long output), and the
  // guards the stage-2 start needed in real runs (no converting command, helper script, reader file or copy, no
  // encoding change) before any rule is read.
  assert.equal(b.windowPrompt,'You are agent B. Follow the startup steps in AGENTS.md as agent B. Read your documents from .workflow/runtime/context/B.json first, with read-only commands. It is ASCII-escaped JSON with one document line per JSON line: read the escaped text directly as the documents, and if the output is cut, read the rest by line range. Do not convert it with other commands, create helper scripts, reader files or converted copies, or change encoding settings. Do not use shell commands to read the .md files it copies. Respond to the user in the language of the project documents.');
  assert.equal(b.setupPrompt,'You are agent B. The project description is empty and you are its setup agent: read .workflow/runtime/context/setup-B.json with read-only commands and follow the setup steps in it now. It is ASCII-escaped JSON with one document line per JSON line: read the escaped text directly as the documents, and if the output is cut, read the rest by line range. Do not convert it with other commands, create helper scripts, reader files or converted copies, or change encoding settings. Do not use shell commands to read the .md files it copies. Respond to the user in the language of the project documents.');
  assert.equal(b.fallbackWindowPrompt,'You are agent B. Follow the startup steps in AGENTS.md as agent B. The files are UTF-8 Markdown, so read them as UTF-8 text (in PowerShell use Get-Content -Raw -Encoding UTF8). Do not create helper scripts, reader files or converted copies of the documents, and do not change encoding settings. Respond to the user in the language of the project documents.');
  assert.match(b.fallbackSetupPrompt,/^You are agent B\. The project description is empty and you are its setup agent: read \.workflow\/PROJECT_CONTEXT\.md and follow its setup steps now\. The files are UTF-8 Markdown/);
  // Every first prompt says which language to answer in: the prompt is English, the documents Korean.
  for(const agent of spec.agents)for(const prompt of [agent.windowPrompt,agent.setupPrompt,agent.fallbackWindowPrompt,agent.fallbackSetupPrompt])assert.ok(prompt.endsWith('Respond to the user in the language of the project documents.'),prompt);
  assert.deepEqual(b.documents,{window:['PROJECT_CONTEXT.md','agents/B.md'],setup:['PROJECT_CONTEXT.md','agents/B.md']});
  for(const agent of spec.agents){
    assert.deepEqual(Object.keys(agent),['id','cli','model','identityArgs','windowPrompt','setupPrompt','fallbackWindowPrompt','fallbackSetupPrompt','documents']);
    for(const prompt of [agent.identityArgs[1],agent.windowPrompt,agent.setupPrompt,agent.fallbackWindowPrompt,agent.fallbackSetupPrompt])assert.ok(isSafePrompt(prompt),prompt);
    assert.ok(agent.model===null||MODEL_PATTERN.test(agent.model));
  }
  assert.doesNotMatch(JSON.stringify(spec),/[^\x20-\x7e]/,'the spec is ASCII');
  assert.doesNotMatch(JSON.stringify(spec),/역할|문서|프로젝트/,'no user prose');
  const solo=buildStage1Spec(resolveStage1(state({os:'macos',count:1,clis:['codex']})));
  assert.equal(solo.hasMenu,false);
  assert.deepEqual(solo.agents.map(({setupPrompt,fallbackSetupPrompt,documents})=>[setupPrompt,fallbackSetupPrompt,documents.setup]),[[null,null,null]]);
  assert.equal(solo.agents[0].windowPrompt,'You are agent A. Follow the startup steps in AGENTS.md as agent A. Respond to the user in the language of the project documents.');
  assert.equal(solo.agents[0].fallbackWindowPrompt,solo.agents[0].windowPrompt);
  // Defense in depth: an unvalidated configuration is refused.
  for(const broken of [{...resolved,os:'freebsd'},{...resolved,agents:[]},{...resolved,agents:[{...resolved.agents[0],model:'bad model'}]},{...resolved,agents:[{...resolved.agents[0],id:'B'}]},{...resolved,agents:[{...resolved.agents[0],cli:'sh'}]}])
    assert.throws(()=>buildStage1Spec(broken));
});

test('first prompts: every case is safe and the safety check refuses metacharacters',()=>{
  for(const ch of ['"',"'",'`','$','%','!','^','&','|','<','>',';','\\','\n','\r','\t','’','가'])assert.equal(isSafePrompt('Read x'+ch+'y'),false,JSON.stringify(ch));
  for(const text of ['','-Read x',' Read x','Read x ','a'.repeat(601),undefined,7])assert.equal(isSafePrompt(text),false,String(text));
  assert.equal(isSafePrompt('a'.repeat(600)),true);
  assert.equal(isSafePrompt('Read .workflow/START-A.md (as UTF-8), then wait: ok?'),true);
});

test('folder-name problems block the download; the tree never throws and shows a placeholder',()=>{
  for(const [name,pattern] of [['',/프로젝트 이름을 입력해주세요/],['a/b',/쓸 수 없습니다/],['a%OS%b',/% \[ \] ` 를 쓸 수 없습니다/],['[web-app] 앱',/% \[ \] ` 를 쓸 수 없습니다/],['앱\uFFFD',/깨진 문자/],['CON',/Windows 예약 이름/],['.git',/\.으로 시작할 수 없습니다/],['x ',/앞뒤에 공백/]]){
    assert.throws(()=>buildStage1Files(state({name})),pattern,name);
    assert.throws(()=>buildStage1Zip(state({name})),pattern,name);
    assert.ok(listStage1Paths(state({name})).every(item=>item.startsWith(PLACEHOLDER_FOLDER+'/')),name);
  }
  for(const draft of [null,undefined,{},{schemaVersion:2},'x',createStage1Defaults(),{...createStage1Defaults(),mode:'template',templateId:'missing'}]){
    const paths=listStage1Paths(draft);
    assert.ok(Array.isArray(paths)&&paths.length>0);
    assert.ok(paths.every(item=>item.startsWith(PLACEHOLDER_FOLDER+'/')));
  }
  // No OS yet: no launch.ps1; template not found: no agent files.
  assert.deepEqual(listStage1Paths(createStage1Defaults()),expectedPaths(null,2).map(item=>PLACEHOLDER_FOLDER+'/'+item));
  assert.deepEqual(listStage1Paths({...createStage1Defaults(),mode:'template',templateId:'missing'}),expectedPaths(null,0).map(item=>PLACEHOLDER_FOLDER+'/'+item));
  assert.deepEqual(listStage1Paths({...state({os:'windows',count:3}),project:{name:'앱',context:''}}),expectedPaths('windows',3).map(item=>'앱/'+item));
});

test('the ZIP is <folder>.zip, deterministic, every entry made by Unix, and only workflow is executable',()=>{
  const input=state({os:'windows',count:2,name:'한글 앱'});
  const {bytes,fileName}=buildStage1Zip(input);
  assert.equal(fileName,'한글 앱.zip');
  assert.deepEqual(bytes,createStage1Zip(buildStage1Files(input)));
  assert.deepEqual(buildStage1Zip(structuredClone(input)).bytes,bytes);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22;
  let offset=view.getUint32(end+16,true);const entries=[];
  for(let index=0;index<view.getUint16(end+10,true);index++){
    const length=view.getUint16(offset+28,true);
    entries.push([new TextDecoder().decode(bytes.subarray(offset+46,offset+46+length)),view.getUint16(offset+4,true),view.getUint32(offset+38,true)>>>16]);
    offset+=46+length;
  }
  assert.deepEqual(entries.filter(([,,mode])=>mode!==0o100644),[['한글 앱/workflow',0x0314,0o100755]]);
  assert.ok(entries.every(([,madeBy])=>madeBy===0x0314),'no FAT-host (made by 20) entry');
  assert.equal(entries.length,buildStage1Files(input).length);
});

// macOS /usr/bin/unzip is Info-ZIP 6.00 without Unicode support: it ignores the UTF-8 flag and runs the
// DOS code page conversion on FAT-host names, so a Korean folder failed for every entry but workflow
// (exit 2, one file). With every entry made by Unix the names are taken as they are.
const unzip=process.platform!=='win32'&&!spawnSync('unzip',['-v']).error;
test('unzip extracts every file of a Korean-named ZIP with workflow executable',{skip:unzip?false:'unzip is not available'},async t=>{
  const {mkdtemp,writeFile,readFile,stat,rm}=await import('node:fs/promises');
  const os=await import('node:os'),path=await import('node:path');
  const base=await mkdtemp(path.join(os.tmpdir(),'stage1-unzip-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  for(const target of OS_CHOICES)for(const name of ['한글앱','내 앱 (1) {x}']){
    const input=state({os:target,count:3,name}),files=buildStage1Files(input),archive=path.join(base,target+'.zip'),out=path.join(base,target+'-'+files.length+'-'+name.length);
    await writeFile(archive,buildStage1Zip(input).bytes);
    for(const env of [{LANG:'C',LC_ALL:'C'},{LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}]){
      await rm(out,{recursive:true,force:true});
      const result=spawnSync('unzip',['-q',archive,'-d',out],{encoding:'utf8',env:{...process.env,...env}});
      assert.equal(result.status,0,`${target} ${name} ${env.LANG}: ${result.stdout}${result.stderr}`);
      for(const item of files){
        const extracted=path.join(out,...item.path.split('/'));
        assert.equal(await readFile(extracted,'utf8'),item.content,item.path);
        assert.equal((await stat(extracted)).mode&0o111,item.mode===0o755?0o111:0,item.path+' execute bits');
      }
    }
  }
});
