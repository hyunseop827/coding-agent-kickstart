import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync,statSync,unlinkSync,realpathSync,chmodSync,copyFileSync,symlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {resolveStage1,CONTEXT_MARKER} from '../web/stage1-config.mjs';
import {buildStage1Spec} from '../web/stage1-package.mjs';
import {posixLauncher,posixWindowsStub,POSIX_ENV_VARS} from '../web/stage1-launcher-posix.mjs';
import {CLAUDE_TRUST_HINT} from '../web/stage1-config.mjs';
import {POSIX,sq,hostTool,tempDir,stage1State,writeProject,tree,makeStubs,calls,baseEnv,runLauncher,runInTerminal,terminalSkipReason,RECORDED_ENV} from './stage1-posix-fixture.mjs';
import {CONTEXT_CASES} from './stage1-windows-helpers.mjs';

// The real macOS `workflow` from buildStage1Files, run with a stub bin directory as its whole PATH (no
// Node.js) and a temp HOME. Fake open only records its arguments, so no Terminal or Ghostty window is opened.
const skip=POSIX?false:'the POSIX launcher needs a POSIX shell';
const ttySkip=POSIX?terminalSkipReason()??false:skip;
const DASH=hostTool('dash'),BASH=hostTool('bash'),ZSH=hostTool('zsh');
// Shells for the flows where shells differ (traps, read, redirections): the shebang /bin/sh, then dash,
// bash and zsh (the macOS login shell, for "zsh workflow"; the launcher switches it to sh emulation).
const SHELLS=[null,...[DASH,BASH,ZSH].filter(Boolean)];
const shellName=shell=>shell?path.basename(shell):'/bin/sh';

const LANGUAGE='Respond to the user in the language of the project documents.';
const PROMPT={
  claudeWindow:id=>`You are agent ${id}. Follow the startup steps in AGENTS.md as agent ${id}. Read the documents with your Read tool, not with shell commands. ${LANGUAGE}`,
  codexWindow:id=>`You are agent ${id}. Follow the startup steps in AGENTS.md as agent ${id}. ${LANGUAGE}`,
  claudeSetup:id=>`You are agent ${id}. The project description is empty and you are its setup agent: read .workflow/PROJECT_CONTEXT.md with your Read tool, not with shell commands, and follow its setup steps now. ${LANGUAGE}`,
  codexSetup:id=>`You are agent ${id}. The project description is empty and you are its setup agent: read .workflow/PROJECT_CONTEXT.md and follow its setup steps now. ${LANGUAGE}`,
};
// The agent ID as the CLI's own instructions, before every other argument (setup session and windows).
const IDENTITY=(cli,id)=>{
  const text=`You are workflow agent ${id} in this project folder. Follow AGENTS.md as agent ${id}. Your role document is .workflow/agents/${id}.md.`;
  return cli==='claude'?['--append-system-prompt',text]:['-c','developer_instructions='+text];
};
// Every variable the launcher removes, plus TERM=dumb (removed) and KEEP_ME (kept).
const DIRTY=Object.fromEntries([...POSIX_ENV_VARS.map(name=>[name,'from-parent']),['TERM','dumb'],['GIT_EDITOR','true'],['KEEP_ME','kept']]);
const CLEAN=Object.fromEntries([...POSIX_ENV_VARS.map(name=>[name,'<unset>']),['TERM','<unset>'],['GIT_EDITOR','<unset>'],['KEEP_ME','kept'],['CLAUDE_CODE_DISABLE_TERMINAL_TITLE','<unset>']]);
// A Claude Code window also gets CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1, so Claude Code keeps the 'Workflow <X>' title.
const windowEnv=cli=>({...CLEAN,CLAUDE_CODE_DISABLE_TERMINAL_TITLE:cli==='claude'?'1':'<unset>'});

function project(t,{state={},stubs={},parent='p'}={}){
  const dir=tempDir(t),base=path.join(dir,parent);
  mkdirSync(base,{recursive:true});
  const {root}=writeProject(base,stage1State(state));
  const {bin,log,survived,shell}=makeStubs(path.join(dir,'stubs'),stubs);
  const home=path.join(dir,'home');mkdirSync(home);
  return {dir,root,real:realpathSync(root),bin,log,survived,shell,home,env:baseEnv(bin,home)};
}
const plan=text=>text.trimEnd().split('\n').map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]);
const of=(log,tool)=>calls(log).filter(item=>item.tool===tool);
const commandPath=(real,id)=>path.join(real,'.workflow/runtime/start',id+'.command');
// The end of a .command: the CLI as a child under an empty INT handler. Status 0 (/exit, /quit) ends the
// script, so the window closes; any other status prints the notice and starts the user's shell.
const TRAP='trap \':\' INT';
// The notice names the agent's own .command (relative to the project folder the shell is left in): a bare
// claude or codex there would start without the agent ID, the model and the first instruction.
const NOTICE=(status,id)=>`CLI가 끝났습니다(종료 코드 ${status}). 이 담당을 다시 시작하려면 .workflow/runtime/start/${id}.command 를, 창을 닫으려면 exit 를 입력하세요.`;
const ENDING=id=>['s=$?','if [ "$s" -eq 0 ]; then exit 0; fi',`printf '%s\\n' '' "${NOTICE('$s',id)}"`,'exec "${SHELL:-/bin/sh}" -i'];
const commandTail=text=>{
  const lines=text.trimEnd().split('\n'),at=lines.indexOf(TRAP);
  return {trap:lines[at],cli:lines[at+1],ending:lines.slice(at+2),path:lines.find(line=>line.startsWith('PATH='))};
};
/** Runs a .command as Terminal or Ghostty would (no terminal here), with SHELL set to the fake login shell. */
const runCommand=(s,command,cwd,env=s.env)=>spawnSync(command,[],{cwd,env:{...env,SHELL:s.shell},encoding:'utf8',timeout:20000});
const added=(before,after)=>after.filter(item=>!before.includes(item));
// A git repository above the temp directory would change every git=not-repo expectation.
function insideGit(dir){
  for(let current=dir;;current=path.dirname(current)){
    if(existsSync(path.join(current,'.git')))return true;
    if(path.dirname(current)===current)return false;
  }
}
const gitSkip=skip||(insideGit(realpathSync(os.tmpdir()))&&'the temp directory is inside a Git repository');
const ttyGitSkip=ttySkip||gitSkip;

test('posixLauncher takes only a valid macOS spec; both scripts are POSIX sh with LF and call commands by name',()=>{
  const spec=buildStage1Spec(resolveStage1(stage1State({count:3,models:['claude-opus-4[1m]','','gpt-5.1:high']})));
  const solo=buildStage1Spec(resolveStage1(stage1State({count:1})));
  for(const script of [posixLauncher(spec),posixLauncher(solo),posixWindowsStub()]){
    assert.ok(script.startsWith('#!/bin/sh\n'));
    assert.doesNotMatch(script,/\r|\uFEFF/);
    assert.doesNotMatch(script,/\beval\b|osascript|\bnode\b|workflow\.mjs/);
    const absolute=new Set([...script.matchAll(/(?<![\w.$-])\/(?:usr|bin|sbin|opt|Library)\/[\w./-]*/g)].map(match=>match[0]));
    assert.ok([...absolute].every(item=>['/bin/sh','/usr/bin/git'].includes(item)),[...absolute].join(' '));
  }
  const edit=(index,change)=>({...spec,agents:spec.agents.map((agent,position)=>position===index?{...agent,...change}:agent)});
  for(const broken of [{...spec,os:'windows'},{...spec,hasMenu:false},{...spec,contextMarker:'<!-- x -->'},{...spec,agents:[]},{...spec,agents:[...spec.agents,{...spec.agents[0],id:'D'},{...spec.agents[0],id:'E'}]},
    edit(1,{model:"x' ; touch pwned ; '"}),edit(0,{windowPrompt:'Read $(touch pwned)'}),edit(0,{setupPrompt:null}),edit(0,{id:'B'}),edit(0,{cli:'sh'}),
    edit(0,{documents:{...spec.agents[0].documents,window:['../outside.md']}}),edit(0,{documents:{...spec.agents[0].documents,setup:['a b.md']}}),
    // The identity arguments: the CLI's own flag, safe text, and for Codex the developer_instructions key.
    edit(0,{identityArgs:null}),edit(0,{identityArgs:['-c',spec.agents[0].identityArgs[1]]}),edit(0,{identityArgs:[spec.agents[0].identityArgs[0],"You are A' ; touch pwned ; '"]}),
    edit(1,{identityArgs:['-c','model=x']}),edit(1,{identityArgs:[...spec.agents[1].identityArgs,'extra']}),
    {...solo,hasMenu:true},{...solo,agents:[{...solo.agents[0],setupPrompt:PROMPT.codexSetup("A")}]},null,undefined])
    assert.throws(()=>posixLauncher(broken),/Invalid stage-1 launcher spec/);
});

test('the scripts pass sh -n and, where installed, dash -n',{skip},()=>{
  const scripts=[posixWindowsStub(),...[1,2,3,4].map(count=>posixLauncher(buildStage1Spec(resolveStage1(stage1State({count,clis:['codex','claude','codex','claude']})))))];
  for(const shell of ['/bin/sh',...(DASH?[DASH]:[])])for(const script of scripts){
    const result=spawnSync(shell,['-n'],{input:script,encoding:'utf8'});
    assert.equal(result.status,0,shell+': '+result.stderr);
  }
});

test('the test PATH is only the stub directory: no Node.js, fake uname, git and CLIs',{skip},t=>{
  const s=project(t);
  const probe=name=>spawnSync('/bin/sh',['-c','command -v "$1"','sh',name],{env:s.env,encoding:'utf8'});
  assert.notEqual(probe('node').status,0,'node must not be on the launcher PATH');
  for(const name of ['uname','open','git','xcode-select','claude','codex'])assert.equal(probe(name).stdout.trim(),path.join(s.bin,name));
});

test('the Windows ZIP workflow: macOS and Linux get the Windows note, Git Bash runs workflow.cmd from its folder',{skip},t=>{
  const s=project(t,{state:{os:'windows',count:2}});
  for(const [uname,extra] of [['Darwin',[]],['Linux',['Linux 실행은 아직 준비 중입니다.']]]){
    const stubs=makeStubs(path.join(s.dir,'stubs-'+uname),{uname});
    const result=runLauncher(s.root,{args:['--dry-run'],env:baseEnv(stubs.bin,s.home)});
    assert.equal(result.status,1,uname);
    assert.equal(result.stderr,['이 ZIP은 Windows용입니다. 웹에서 macOS를 골라 다시 받으세요.',...extra].join('\n')+'\n');
    assert.equal(result.stdout,'');
    assert.deepEqual(calls(stubs.log),[]);
  }
  for(const uname of ['MINGW64_NT-10.0-26100','MSYS_NT-10.0','CYGWIN_NT-10.0']){
    const stubs=makeStubs(path.join(s.dir,'stubs-'+uname),{uname});
    const result=spawnSync(path.join(s.root,'workflow'),['--dry-run','a b'],{cwd:s.dir,env:baseEnv(stubs.bin,s.home),encoding:'utf8'});
    assert.equal(result.status,7,uname+': exec hands back the status of cmd.exe');
    assert.deepEqual(calls(stubs.log).map(({tool,cwd,args})=>({tool,cwd,args})),[{tool:'cmd.exe',cwd:s.real,args:['//c','workflow.cmd','--dry-run','a b']}]);
  }
});

test('--help works before the OS check; an unknown argument stops with exit 2 and touches nothing',{skip},t=>{
  const s=project(t,{stubs:{uname:'Linux'}});
  const before=tree(s.root);
  const help=runLauncher(s.root,{args:['--help'],env:s.env});
  assert.equal(help.status,0);
  assert.match(help.stdout,/^사용법: \.\/workflow \[--dry-run\] \[--help\]\n/);
  assert.match(help.stdout,/--dry-run {4}파일을 쓰거나 Git·CLI·창을 실행하지 않고/);
  assert.match(help.stdout,/담당마다 새 창을 엽니다\.\n {15}창은 실행한 앱에서 열립니다: Ghostty면 Ghostty, 그 밖의 앱과 tmux 안에서는 Terminal\.\n {15}폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal로 엽니다\.\n/);
  assert.doesNotMatch(help.stdout,/Terminal 창/);
  assert.equal(runLauncher(s.root,{args:['--dry-run','--help'],env:s.env}).stdout,help.stdout);
  for(const args of [['--bogus'],['--dry-run','start'],['-n']]){
    const result=runLauncher(s.root,{args,env:s.env});
    assert.equal(result.status,2,args.join(' '));
    assert.equal(result.stderr,`알 수 없는 옵션입니다: ${args.at(-1)}\n사용법: ./workflow [--dry-run] [--help]\n`);
    assert.equal(result.stdout,'');
  }
  assert.deepEqual(calls(s.log),[]);
  assert.deepEqual(tree(s.root),before);
});

test('OS check: only Darwin goes on; Git Bash, Linux and others stop with exit 1 before any other step',{skip},t=>{
  const s=project(t);
  const before=tree(s.root);
  for(const [uname,message] of [
    ['MINGW64_NT-10.0-26100','이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요.'],
    ['MSYS_NT-10.0','이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요.'],
    ['CYGWIN_NT-10.0','이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요.'],
    ['Linux','이 ZIP은 macOS용입니다. Linux 실행은 아직 준비 중이라 지금은 macOS와 Windows만 지원합니다.'],
    ['FreeBSD','이 ZIP은 macOS용입니다. 이 OS(FreeBSD)에서는 실행할 수 없습니다.'],
  ])for(const args of [[],['--dry-run']]){
    const stubs=makeStubs(path.join(s.dir,'stubs-'+uname+args.length),{uname});
    const result=runLauncher(s.root,{args,env:baseEnv(stubs.bin,s.home)});
    assert.deepEqual([result.status,result.stdout,result.stderr],[1,'',message+'\n'],uname);
    assert.deepEqual(calls(stubs.log),[]);
  }
  assert.deepEqual(tree(s.root),before);
});

test('--dry-run prints the plan for 1-4 agents, CLI mixes and model IDs, and writes or runs nothing',{skip:gitSkip},t=>{
  const cases=[
    {count:1,clis:['codex'],models:['gpt-5.1-codex'],context:''},
    {count:2,clis:['claude','codex'],models:['claude-opus-4[1m]','openai/gpt-5.1:high'],context:''},
    {count:3,clis:['codex','codex','claude'],models:['','o3','claude-sonnet-4-5[1m]'],context:'이미 쓴 설명'},
    {count:3,clis:['claude','claude','claude'],models:[],context:''},
    {count:4,clis:['claude','codex','claude','codex'],models:['sonnet','','claude-opus-4[1m]','gpt-5.1:high'],context:''},
  ];
  for(const item of cases){
    const s=project(t,{state:item});
    const before=tree(s.root);
    const result=runLauncher(s.root,{args:['--dry-run'],env:s.env});
    const ids=['A','B','C','D'].slice(0,item.count),clis=[...new Set(item.clis.slice(0,item.count))];
    const empty=item.context==='';
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stderr,'');
    assert.deepEqual(plan(result.stdout),[['mode','dry-run'],['os','macos'],['root',s.real],['agents',ids.join(' ')],
      ...ids.flatMap((id,index)=>[['cli.'+id,item.clis[index]],['model.'+id,item.models[index]??'']]),
      ...clis.map(cli=>['path.'+cli,path.join(s.bin,cli)]),
      ['git','not-repo'],['context',empty?'empty':'filled'],['setup',empty&&item.count>1?'skip':'none'],['terminal','Terminal'],
      ...ids.map(id=>['window.'+id,`.workflow/runtime/start/${id}.command`])],JSON.stringify(item));
    assert.deepEqual(calls(s.log),[],'no git, xcode-select, CLI or open call');
    assert.deepEqual(tree(s.root),before,'no file written');
  }
});

test('a missing required file stops before the CLI check, listing every missing file',{skip},t=>{
  const s=project(t,{state:{count:2}});
  for(const file of ['AGENTS.md','.workflow/agents/B.md','.workflow/start/menu.txt'])unlinkSync(path.join(s.root,file));
  for(const args of [[],['--dry-run']]){
    const result=runLauncher(s.root,{args,env:s.env});
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
    assert.equal(result.stderr,'필요한 파일이 없습니다: AGENTS.md\n필요한 파일이 없습니다: .workflow/agents/B.md\n필요한 파일이 없습니다: .workflow/start/menu.txt\nZIP을 다시 풀고 그 폴더에서 실행하세요. 창은 열지 않았습니다.\n');
  }
  assert.deepEqual(calls(s.log),[]);
  assert.ok(!existsSync(path.join(s.root,'.workflow/runtime')));
});

test('missing CLIs are all reported and nothing is opened; claude is also found in ~/.local/bin',{skip},t=>{
  for(const [clis,missing] of [[['claude'],['Codex(codex)를 찾지 못했습니다.']],[[],['Claude Code(claude)를 찾지 못했습니다.','Codex(codex)를 찾지 못했습니다.']]]){
    const s=project(t,{state:{count:3,clis:['claude','codex','claude']},stubs:{clis}});
    const tail=[...missing,'설치하고 로그인한 뒤 새 터미널 창에서 다시 ./workflow 를 실행하세요. 창은 열지 않았습니다.'].join('\n')+'\n';
    const real=runLauncher(s.root,{env:s.env});
    assert.equal(real.status,1);
    assert.equal(real.stderr,tail);
    const dry=runLauncher(s.root,{args:['--dry-run'],env:s.env});
    assert.equal(dry.status,1);
    assert.equal(dry.stderr,tail);
    assert.deepEqual(plan(dry.stdout).filter(([key])=>key.startsWith('path.')),[['path.claude',clis.includes('claude')?path.join(s.bin,'claude'):''],['path.codex','']]);
    assert.equal(plan(dry.stdout).at(-1)[0],'path.codex','the plan stops after path.*, like the real run');
    assert.deepEqual(calls(s.log),[]);
    assert.ok(!existsSync(path.join(s.root,'.workflow/runtime')));
  }
  // The native installer puts claude in ~/.local/bin, which a fresh shell may not have on PATH.
  const s=project(t,{state:{count:1,clis:['claude'],context:'설명'},stubs:{clis:[]}});
  const local=path.join(s.home,'.local/bin/claude');
  mkdirSync(path.dirname(local),{recursive:true});
  const {bin}=makeStubs(path.join(s.dir,'cli-source'),{clis:['claude']});
  writeFileSync(local,readFileSync(path.join(bin,'claude')));chmodSync(local,0o755);
  assert.ok(plan(runLauncher(s.root,{args:['--dry-run'],env:s.env}).stdout).some(([key,value])=>key==='path.claude'&&value===local));
  assert.equal(runLauncher(s.root,{env:s.env}).status,0);
  assert.equal(commandTail(readFileSync(commandPath(s.real,'A'),'utf8')).cli,[local,...IDENTITY('claude','A'),PROMPT.claudeWindow('A')].map(sq).join(' '));
  // The older local install (~/.claude/local/claude) is often only a shell alias, which sh never sees.
  const older=project(t,{state:{count:1,clis:['claude'],context:'설명'},stubs:{clis:[]}});
  const legacy=path.join(older.home,'.claude/local/claude');
  mkdirSync(path.dirname(legacy),{recursive:true});
  writeFileSync(legacy,readFileSync(path.join(bin,'claude')));chmodSync(legacy,0o755);
  assert.equal(Object.fromEntries(plan(runLauncher(older.root,{args:['--dry-run'],env:older.env}).stdout))['path.claude'],legacy);
  assert.equal(runLauncher(older.root,{env:older.env}).status,0);
  assert.equal(commandTail(readFileSync(commandPath(older.real,'A'),'utf8')).cli,[legacy,...IDENTITY('claude','A'),PROMPT.claudeWindow('A')].map(sq).join(' '));
  // ~/.local/bin comes first; a non-executable file does not count.
  const first=path.join(older.home,'.local/bin/claude');
  mkdirSync(path.dirname(first),{recursive:true});writeFileSync(first,'#!/bin/sh\n');
  assert.equal(Object.fromEntries(plan(runLauncher(older.root,{args:['--dry-run'],env:older.env}).stdout))['path.claude'],legacy,'not executable');
  chmodSync(first,0o755);
  assert.equal(Object.fromEntries(plan(runLauncher(older.root,{args:['--dry-run'],env:older.env}).stdout))['path.claude'],first);
});

test('the marker anywhere in PROJECT_CONTEXT.md means an empty description, the same cases as launch.ps1',{skip:gitSkip},t=>{
  const s=project(t,{state:{count:2,context:'설명'}});
  for(const [text,expected] of CONTEXT_CASES){
    writeFileSync(path.join(s.root,'.workflow/PROJECT_CONTEXT.md'),text);
    for(const shell of SHELLS){
      const result=runLauncher(s.root,{shell,args:['--dry-run'],env:s.env});
      assert.equal(result.status,0,result.stderr);
      assert.equal(Object.fromEntries(plan(result.stdout)).context,expected,shellName(shell)+' '+JSON.stringify(text));
    }
  }
});

test('Git without a terminal: repository, declined marker and missing Git are detected without asking',{skip:gitSkip},t=>{
  const gitOf=s=>Object.fromEntries(plan(runLauncher(s.root,{args:['--dry-run'],env:s.env}).stdout)).git;
  const s=project(t,{state:{count:1,context:'설명'}});
  assert.equal(gitOf(s),'not-repo');
  let result=runLauncher(s.root,{env:s.env});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/^- Git: 대화형 터미널이 아니라 저장소 만들기를 묻지 않고 건너뜁니다\.$/m);
  assert.deepEqual(of(s.log,'git'),[],'never runs git without a terminal');
  assert.ok(!existsSync(path.join(s.root,'.workflow/runtime/state')));
  mkdirSync(path.join(s.root,'.workflow/runtime/state'),{recursive:true});writeFileSync(path.join(s.root,'.workflow/runtime/state/git-init-declined'),'');
  assert.equal(gitOf(s),'declined');
  assert.match(runLauncher(s.root,{env:s.env}).stdout,/^- Git: 저장소로 만들지 않기로 했습니다\(다시 묻지 않습니다\)\.$/m);
  mkdirSync(path.join(s.dir,'p/.git'));
  assert.equal(gitOf(s),'repo','a .git above the project folder counts');
  mkdirSync(path.join(s.root,'.git'));
  assert.equal(gitOf(s),'repo');
  assert.match(runLauncher(s.root,{env:s.env}).stdout,/^- Git: 이미 Git 저장소입니다\.$/m);
  const none=project(t,{state:{count:1,context:'설명'},stubs:{git:false}});
  assert.equal(gitOf(none),'missing');
  result=runLauncher(none.root,{env:none.env});
  assert.equal(result.status,0,'a missing Git is only a note');
  assert.match(result.stdout,/^- Git: 찾지 못해 저장소 확인을 건너뜁니다\(xcode-select --install 로 설치할 수 있습니다\)\.$/m);
  assert.equal(of(none.log,'open').length,1);
});

test('/usr/bin/git counts as missing while xcode-select -p fails, so the install dialog never appears',{skip:skip||(!existsSync('/usr/bin/git')&&'/usr/bin/git does not exist')||gitSkip},t=>{
  for(const xcode of [false,true]){
    const s=project(t,{state:{count:1,context:'설명'},stubs:{git:false,xcode}});
    const env={...s.env,PATH:s.bin+':/usr/bin'};
    const result=runLauncher(s.root,{args:['--dry-run'],env});
    assert.equal(result.status,0,result.stderr);
    assert.equal(Object.fromEntries(plan(result.stdout)).git,xcode?'not-repo':'missing');
    assert.deepEqual(calls(s.log).map(({tool,args})=>[tool,args]),[['xcode-select',['-p']]]);
  }
});

test('windows: one fresh .command per agent opened with open -a Terminal; each runs its CLI in the project root with a clean environment',{skip},t=>{
  const models=['claude-opus-4[1m]','','openai/gpt-5.1:high'];
  const s=project(t,{state:{count:3,clis:['claude','codex','codex'],models,context:'설명'}});
  const before=tree(s.root);
  const result=runLauncher(s.root,{env:{...s.env,...DIRTY}});
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stderr,'');
  assert.match(result.stdout,/^Workflow Studio \(macOS\) — 담당 3명: A, B, C\n- CLI claude: .+\n- CLI codex: .+\n/);
  assert.match(result.stdout,/\n담당 창을 열었습니다: A B C\n각 창에서 담당이 자기 문서를 읽고 이해한 역할을 짧게 요약한 뒤 요청을 기다립니다\.\n담당끼리 넘길 내용은 받을 담당의 창에 직접 옮겨 주세요\.\n/);
  assert.deepEqual(of(s.log,'open').map(({args,cwd})=>[args,cwd]),['A','B','C'].map(id=>[['-a','Terminal',commandPath(s.real,id)],s.real]));
  // A Terminal that is not running yet starts with the environment of open, and its later windows inherit
  // it: open gets only the basics (no agent-session markers, nothing else of the caller's environment).
  // Real-CLI check, 2026-10-17: a Terminal started from an agent session passed CLAUDE_CODE_CHILD_SESSION
  // on to the Claude Code window, which then saved no transcript.
  for(const call of of(s.log,'open'))assert.deepEqual(call.env,Object.fromEntries(RECORDED_ENV.map(name=>[name,'<unset>'])),'open runs with env -i');
  // Only PATH goes along (launchd gives a newly started app HOME, USER, SHELL, TMPDIR; Terminal sets LANG);
  // the stub shell adds its own PWD, SHLVL and _.
  const openEnv=readFileSync(s.log,'utf8').split('---\n').filter(text=>text.startsWith('tool=open\n')).map(text=>text.split('\n').filter(line=>line.startsWith('envline=')).map(line=>line.slice(8,line.indexOf('=',8))).filter(name=>!['PWD','SHLVL','_','OLDPWD'].includes(name)).sort());
  assert.deepEqual(openEnv,[['PATH'],['PATH'],['PATH']]);
  assert.ok(result.stdout.trimEnd().endsWith(CLAUDE_TRUST_HINT),'a Claude Code window: the trust hint ends the summary');
  assert.deepEqual(added(before,tree(s.root)),['.workflow/runtime/','.workflow/runtime/start/',...['A','B','C'].map(id=>`.workflow/runtime/start/${id}.command`)],'runtime files only');
  const expected={A:[...IDENTITY('claude','A'),'--model','claude-opus-4[1m]',PROMPT.claudeWindow('A')],B:[...IDENTITY('codex','B'),PROMPT.codexWindow('B')],C:[...IDENTITY('codex','C'),'--model','openai/gpt-5.1:high',PROMPT.codexWindow('C')]};
  for(const [id,args] of Object.entries(expected)){
    const file=commandPath(s.real,id),text=readFileSync(file,'utf8'),tail=commandTail(text);
    assert.equal(statSync(file).mode&0o777,0o700);
    assert.ok(text.startsWith('#!/bin/sh\n'));
    // Not exec: Terminal and Ghostty append "; exit" to the line they type, so the window would end with the CLI.
    assert.deepEqual([tail.trap,tail.cli,tail.ending],[TRAP,[path.join(s.bin,id==='A'?'claude':'codex'),...args].map(arg=>arg==='--model'?arg:sq(arg)).join(' '),ENDING(id)]);
    assert.equal(tail.path,`PATH=${sq(s.bin)}; export PATH`,'the PATH the CLI was found with');
    assert.doesNotMatch(text,/\r|^exec '/m);
    // Terminal and Ghostty run the file by its absolute path; a relative start from its own folder works too.
    for(const [command,cwd] of [[file,'/'],['./'+id+'.command',path.dirname(file)]]){
      const before=calls(s.log).length;
      const run=runCommand(s,command,cwd,{...s.env,...DIRTY});
      assert.equal(run.status,0,run.stderr);
      // The fake CLI exits 0 like /exit and /quit: the script ends there (no notice, no shell), so the window closes.
      assert.deepEqual([run.stdout,run.stderr],[`\x1b]0;Workflow ${id}\x07`,''],'window title only');
      const cli=id==='A'?'claude':'codex';
      assert.deepEqual(calls(s.log).slice(before).map(({tool,cwd,args,env})=>[tool,cwd,args,env]),[[cli,s.real,args,windowEnv(cli)]],id);
    }
  }
  // A TERM other than dumb is kept; the next run writes the files again.
  writeFileSync(commandPath(s.real,'A'),'#!/bin/sh\nexit 9\n');
  assert.equal(runLauncher(s.root,{env:s.env}).status,0);
  assert.equal(runCommand(s,commandPath(s.real,'A'),'/').status,0);
  assert.equal(calls(s.log).at(-1).env.TERM,'xterm-256color');
});

test('a window CLI that exits 0 ends the window script; any other status leaves the notice and a shell in the project folder',{skip},t=>{
  // Real CLIs (2026-10-25, in a pseudo-terminal): Claude Code 2.1.310 /exit and Ctrl+C twice, Codex 0.163.0 /quit
  // and Ctrl+C at the prompt all exit 0; an unknown option exits 1 (Claude Code) or 2 (Codex), and so does
  // No, exit on Claude Code's folder trust screen (1). 127 is also what sh gives for a CLI that is gone.
  for(const status of [0,1,2,127]){
    const s=project(t,{state:{count:2,clis:['claude','codex'],context:'설명'},stubs:{windowStatus:status}});
    assert.equal(runLauncher(s.root,{env:s.env}).status,0);
    for(const shell of SHELLS)for(const id of ['A','B']){
      const label=`${shellName(shell)} ${id} ${status}`,file=commandPath(s.real,id),cli=id==='A'?'claude':'codex';
      const before=calls(s.log).length;
      const run=spawnSync(shell??file,shell?[file]:[],{cwd:'/',env:{...s.env,SHELL:s.shell},encoding:'utf8',timeout:20000});
      assert.equal(run.status,0,label+': '+run.stderr);
      assert.equal(run.stderr,'',label);
      const after=calls(s.log).slice(before).map(({tool,cwd,args})=>[tool,cwd,args[0]]);
      if(status===0){
        assert.equal(run.stdout,`\x1b]0;Workflow ${id}\x07`,label+': no notice');
        assert.deepEqual(after,[[cli,s.real,IDENTITY(cli,id)[0]]],label+': no shell after the CLI');
      }else{
        assert.equal(run.stdout,`\x1b]0;Workflow ${id}\x07\n${NOTICE(status,id)}\n`,label);
        assert.deepEqual(after,[[cli,s.real,IDENTITY(cli,id)[0]],['shell',s.real,'-i']],label+': the shell after the CLI, in the project folder');
        // The command the notice names, typed in that shell, starts the same agent again.
        const again=runCommand(s,`.workflow/runtime/start/${id}.command`,s.real),call=calls(s.log).at(-2);
        assert.equal(again.status,0,label+': '+again.stderr);
        assert.deepEqual([call.tool,call.cwd,call.args],[cli,s.real,calls(s.log)[before].args],label+': the notice\'s command');
      }
    }
  }
  // A CLI that is gone (here: removed after the launcher found it) is an error too: the shell stays.
  const gone=project(t,{state:{count:1,clis:['codex'],context:'설명'}});
  assert.equal(runLauncher(gone.root,{env:gone.env}).status,0);
  unlinkSync(path.join(gone.bin,'codex'));
  const missing=runCommand(gone,commandPath(gone.real,'A'),'/');
  assert.equal(missing.status,0,missing.stderr);
  assert.ok(missing.stdout.endsWith(`\n${NOTICE(127,'A')}\n`),missing.stdout);
  assert.deepEqual(calls(gone.log).filter(call=>call.tool!=='open').map(({tool,cwd,args})=>[tool,cwd,args]),[['shell',gone.real,['-i']]]);
  // An empty SHELL falls back to /bin/sh -i (here it reads end of input and ends). An unset SHELL is
  // not tried: bash as /bin/sh fills it in from the account, so the user's own login shell would start.
  const s=project(t,{state:{count:1,clis:['codex'],context:'설명'},stubs:{windowStatus:1}});
  assert.equal(runLauncher(s.root,{env:s.env}).status,0);
  const fallback=spawnSync(commandPath(s.real,'A'),[],{cwd:'/',env:{...s.env,SHELL:''},input:'',encoding:'utf8',timeout:20000});
  assert.equal(fallback.status,0,fallback.stderr);
  assert.ok(fallback.stdout.includes(NOTICE(1,'A')),fallback.stdout);
  assert.deepEqual(calls(s.log).map(call=>call.tool),['open','codex'],'the CLI ran; the fake shell did not');
});

test('the windows open in the app ./workflow runs in: Ghostty for TERM_PROGRAM=ghostty, Terminal for anything else',{skip},t=>{
  // Decided once from TERM_PROGRAM (owner decision 2026-10-25); iTerm2, tmux and editors fall back to Terminal.
  // An ASCII project folder: a non-ASCII path always gets Terminal (next test).
  const s=project(t,{state:{count:2,name:'my app',context:'설명'},parent:"q'uote dir"});
  const ALLOW='- 창: Ghostty가 담당 창마다 "Allow Ghostty to execute …?"를 물으면 Allow를 누르세요.\n';
  for(const [value,app] of [['ghostty','Ghostty'],['Apple_Terminal','Terminal'],[undefined,'Terminal'],['iTerm.app','Terminal'],['tmux','Terminal'],['vscode','Terminal'],['Ghostty','Terminal'],['','Terminal']]){
    const env={...s.env,...DIRTY};
    if(value!==undefined)env.TERM_PROGRAM=value;
    const label=String(value);
    const dry=runLauncher(s.root,{args:['--dry-run'],env});
    assert.equal(dry.status,0,label+': '+dry.stderr);
    const lines=plan(dry.stdout);
    assert.deepEqual(lines.slice(-3),[['terminal',app],['window.A','.workflow/runtime/start/A.command'],['window.B','.workflow/runtime/start/B.command']],label);
    const before=calls(s.log).length;
    const result=runLauncher(s.root,{env});
    assert.equal(result.status,0,label+': '+result.stderr);
    const opens=calls(s.log).slice(before);
    assert.deepEqual(opens.map(({tool,args,cwd})=>[tool,args,cwd]),['A','B'].map(id=>['open',['-a',app,commandPath(s.real,id)],s.real]),label);
    // The same env -i for both apps: no agent-session marker and no TERM_PROGRAM reach open.
    for(const call of opens)assert.deepEqual(call.env,Object.fromEntries(RECORDED_ENV.map(name=>[name,'<unset>'])),label);
    const openEnv=readFileSync(s.log,'utf8').split('---\n').filter(text=>text.startsWith('tool=open\n')).slice(-2).map(text=>text.split('\n').filter(line=>line.startsWith('envline=')).map(line=>line.slice(8,line.indexOf('=',8))).filter(name=>!['PWD','SHLVL','_','OLDPWD'].includes(name)).sort());
    assert.deepEqual(openEnv,[['PATH'],['PATH']],label);
    assert.doesNotMatch(result.stdout+result.stderr,/Terminal 창|Ghostty 창/,label);
    // Ghostty asks before it runs each file (Ghostty 1.3.1): said once, just before the windows open.
    assert.equal(result.stdout.split(ALLOW).length-1,app==='Ghostty'?1:0,label);
    if(app==='Ghostty')assert.match(result.stdout,/\n- 창: Ghostty가 [^\n]+\n\n담당 창을 열었습니다: A B\n/,label);
  }
  // Every shell reads it the same way, also zsh running the script in sh emulation, and also with -u
  // (nounset) when TERM_PROGRAM is not set at all (cron, ssh, env -i).
  for(const shell of SHELLS){
    const name=shellName(shell),bare={...s.env};
    delete bare.TERM_PROGRAM;
    for(const [flags,env,app] of [[[],{...s.env,TERM_PROGRAM:'ghostty'},'Ghostty'],[['-u'],bare,'Terminal'],[['-u'],{...bare,TERM_PROGRAM:'ghostty'},'Ghostty']]){
      const result=spawnSync(shell??'/bin/sh',[...flags,'workflow','--dry-run'],{cwd:s.root,env,encoding:'utf8',timeout:20000});
      assert.equal(result.status,0,`${name} ${flags}: ${result.stderr}`);
      assert.equal(result.stderr,'',`${name} ${flags}`);
      assert.equal(Object.fromEntries(plan(result.stdout)).terminal,app,`${name} ${flags}`);
    }
    const before=calls(s.log).length;
    const run=spawnSync(shell??'/bin/sh',['-u','workflow'],{cwd:s.root,env:bare,encoding:'utf8',timeout:20000});
    assert.equal(run.status,0,`${name} -u: ${run.stderr}`);
    assert.deepEqual(calls(s.log).slice(before).map(({tool,args})=>[tool,args[1]]),[['open','Terminal'],['open','Terminal']],`${name} -u`);
  }
});

test('a folder path with non-ASCII text opens Terminal even from Ghostty, which cannot run a file under such a path',{skip},t=>{
  // Real check, 2026-10-25 (Ghostty 1.3.1, macOS 27.0.1): open -a Ghostty on a .command under a Korean folder
  // typed the path into the shell with every non-ASCII byte garbled, and the tab said "no such file or directory".
  for(const [name,parent] of [['앱','p'],['app','한글 폴더'],['app','café']]){
    const s=project(t,{state:{count:2,name,context:'설명'},parent});
    const env={...s.env,TERM_PROGRAM:'ghostty'};
    const dry=runLauncher(s.root,{args:['--dry-run'],env});
    assert.equal(dry.status,0,dry.stderr);
    assert.equal(Object.fromEntries(plan(dry.stdout)).terminal,'Terminal',s.real);
    const result=runLauncher(s.root,{env});
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(of(s.log,'open').map(({args})=>args),['A','B'].map(id=>['-a','Terminal',commandPath(s.real,id)]));
    assert.match(result.stdout,/\n- 창: 폴더 경로에 한글 등 ASCII 밖 글자가 있어 Ghostty 대신 Terminal 창으로 엽니다\(Ghostty가 이런 경로의 파일을 실행하지 못합니다\)\.\n\n담당 창을 열었습니다: A B\n/);
    assert.doesNotMatch(result.stdout,/Allow Ghostty/);
    // Outside Ghostty nothing changes and nothing is said.
    const plain=runLauncher(s.root,{env:s.env});
    assert.equal(plain.status,0,plain.stderr);
    assert.doesNotMatch(plain.stdout,/- 창:/);
    assert.deepEqual(of(s.log,'open').slice(2).map(({args})=>args[1]),['Terminal','Terminal']);
  }
});

test('a .command keeps the PATH ./workflow found the CLI with, for a CLI started through /usr/bin/env',{skip:skip||(!existsSync('/usr/bin/env')&&'/usr/bin/env does not exist')},t=>{
  // An npm install is a "#!/usr/bin/env node" script: the window looks node up again in its own PATH.
  // Terminal and Ghostty start the window from their own environment, not from the shell that ran ./workflow.
  const s=project(t,{state:{count:1,clis:['codex'],context:'설명'}});
  const npm=path.join(s.dir,'npm bin'),node=path.join(s.dir,"node 'bin'");
  mkdirSync(npm);mkdirSync(node);
  // The fake codex (it records to the same log) moves out of the stub folder and gets an env shebang.
  writeFileSync(path.join(npm,'codex'),readFileSync(path.join(s.bin,'codex'),'utf8').replace(/^#!\/bin\/sh\n/,'#!/usr/bin/env fakenode\n'));
  chmodSync(path.join(npm,'codex'),0o755);unlinkSync(path.join(s.bin,'codex'));
  writeFileSync(path.join(node,'fakenode'),'#!/bin/sh\nexec /bin/sh "$@"\n');chmodSync(path.join(node,'fakenode'),0o755);
  const launcherPath=[s.bin,npm,node].join(':');
  const result=runLauncher(s.root,{env:{...s.env,PATH:launcherPath}});
  assert.equal(result.status,0,result.stderr);
  const text=readFileSync(commandPath(s.real,'A'),'utf8');
  assert.equal(commandTail(text).path,`PATH=${sq(launcherPath)}; export PATH`);
  // The window's own PATH has /usr/bin/env but not fakenode; the CLI still starts.
  const before=calls(s.log).length;
  const run=runCommand(s,commandPath(s.real,'A'),'/',{...s.env,PATH:'/usr/bin:/bin'});
  assert.equal(run.status,0,run.stderr);
  assert.doesNotMatch(run.stderr,/fakenode/);
  const after=calls(s.log).slice(before);
  assert.deepEqual(after.map(({tool,cwd,args})=>[tool,cwd,args]),[['codex',s.real,[...IDENTITY('codex','A'),PROMPT.codexWindow('A')]]]);
});

test('a failing open is reported with the command to run by hand',{skip},t=>{
  const s=project(t,{state:{count:2,context:'설명'},stubs:{open:1}});
  const result=runLauncher(s.root,{env:s.env});
  assert.equal(result.status,1);
  for(const id of ['A','B']){
    assert.ok(result.stderr.includes(`${id} 담당 창을 열지 못했습니다. 새 터미널 창에서 다음 명령을 실행하세요:\n  ${sq(commandPath(s.real,id))}\n`),result.stderr);
    assert.ok(existsSync(commandPath(s.real,id)));
  }
  assert.doesNotMatch(result.stdout,/담당 창을 열었습니다/);
});

test('a .command that cannot be written opens no window at all',{skip},t=>{
  for(const shell of SHELLS){
    const s=project(t,{state:{count:2,context:'설명'}});
    // rm -f cannot remove a non-empty folder, also as root.
    mkdirSync(path.join(s.root,'.workflow/runtime/start/B.command/keep'),{recursive:true});
    const result=runLauncher(s.root,{shell,env:s.env});
    assert.equal(result.status,1,shellName(shell)+': '+result.stderr);
    assert.ok(result.stderr.endsWith('창 실행 파일을 쓰지 못했습니다: .workflow/runtime/start/B.command\n창은 열지 않았습니다.\n'),shellName(shell)+': '+result.stderr);
    assert.deepEqual(of(s.log,'open'),[],shellName(shell));
    assert.doesNotMatch(result.stdout,/담당 창을 열었습니다/);
  }
});

test('a project folder that cannot take .workflow/runtime/start stops before Git and the setup session',{skip},t=>{
  // A file where the folder belongs: mkdir -p fails, also as root.
  for(const shell of SHELLS){
    const s=project(t,{state:{count:2}});
    writeFileSync(path.join(s.root,'.workflow/runtime'),'not a folder');
    const result=runLauncher(s.root,{shell,env:s.env});
    assert.equal(result.status,1,shellName(shell)+': '+result.stderr);
    assert.match(result.stderr,/\.workflow\/runtime\/start 폴더를 만들거나 쓸 수 없습니다\. 프로젝트 폴더에 쓸 수 있는지 확인하세요\. 창은 열지 않았습니다\.\n$/,shellName(shell));
    assert.doesNotMatch(result.stdout,/- Git:|- 프로젝트 설명:/,shellName(shell)+': stops before the Git and description steps');
    assert.deepEqual(calls(s.log),[],shellName(shell));
  }
  // --dry-run still writes nothing and does not look at the folder.
  const dry=project(t,{state:{count:2}});
  writeFileSync(path.join(dry.root,'.workflow/runtime'),'not a folder');
  assert.equal(runLauncher(dry.root,{args:['--dry-run'],env:dry.env}).status,0);
});

test('with a terminal, an unwritable runtime folder stops before the Git question and the setup CLI',{skip:ttySkip||(process.getuid?.()===0&&'root may write anywhere')},t=>{
  const s=project(t,{state:{count:2}});
  // An existing folder without write permission: mkdir -p succeeds, the write test does not.
  const start=path.join(s.root,'.workflow/runtime/start');
  mkdirSync(start,{recursive:true});chmodSync(start,0o555);
  let result;
  try{result=tty(s,{input:'y\n\ny\n'});}finally{chmodSync(start,0o755);}
  const {status,output}=result;
  assert.equal(status,1,output);
  assert.match(output,/\.workflow\/runtime\/start 폴더를 만들거나 쓸 수 없습니다/);
  assert.doesNotMatch(output,/Git 저장소로 만들까요|누구와 정리할까요/);
  assert.deepEqual(calls(s.log),[],'no git init, setup CLI or window');
});

test('a .command moved out of its project stops before the CLI starts',{skip},t=>{
  const s=project(t,{state:{count:1,context:'설명'}});
  assert.equal(runLauncher(s.root,{env:s.env}).status,0);
  // Three folders up from the copy is s.dir, which has no .workflow/agents/A.md.
  const moved=path.join(s.dir,'a/b/c/A.command');
  mkdirSync(path.dirname(moved),{recursive:true});copyFileSync(commandPath(s.real,'A'),moved);chmodSync(moved,0o700);
  const before=calls(s.log).length;
  for(const [command,cwd] of [[moved,'/'],['./A.command',path.dirname(moved)]]){
    const run=runCommand(s,command,cwd);
    assert.equal(run.status,1,run.stderr);
    assert.equal(run.stderr,'프로젝트 폴더를 찾지 못했습니다. 프로젝트 폴더에서 ./workflow 를 다시 실행하세요.\n');
  }
  assert.equal(calls(s.log).length,before,'no CLI or shell call');
});

test('a hostile project path (spaces, quotes, ’, $, backticks, ;&, Korean) reaches the CLI unchanged',{skip},t=>{
  // The project name may not hold % [ ] or a backtick (3.3), so the parent folder carries them.
  const parent=`it's "q" ’‘ $HOME \`touch pwned\` ;& $(touch pwned2) %OS% 100% [x] \`touch pwned3\` 한글 폴더`;
  const name="한글 it's $HOME $(touch pwned4) ;& ’앱 (1) {y} #~=!";
  // The fake CLIs end with an error, so the shell after them shows the folder the window ends up in.
  const s=project(t,{parent,state:{name,count:2,clis:['claude','codex'],models:['claude-opus-4[1m]',''],context:'설명'},stubs:{windowStatus:1}});
  assert.ok(s.real.endsWith(path.join(parent,name)));
  const dry=runLauncher(s.root,{args:['--dry-run'],env:s.env});
  assert.equal(Object.fromEntries(plan(dry.stdout)).root,s.real);
  for(const shell of SHELLS){
    const result=runLauncher(s.root,{shell,env:s.env});
    assert.equal(result.status,0,shellName(shell)+': '+result.stderr);
  }
  assert.deepEqual(of(s.log,'open').map(call=>call.args[2]),SHELLS.flatMap(()=>[commandPath(s.real,'A'),commandPath(s.real,'B')]));
  for(const id of ['A','B']){
    const run=runCommand(s,commandPath(s.real,id),'/');
    assert.equal(run.status,0,run.stderr);
    assert.ok(run.stdout.endsWith(`\n${NOTICE(1,id)}\n`),run.stdout);
    const [call,shell]=calls(s.log).slice(-2);
    assert.deepEqual([call.cwd,call.args],[s.real,id==='A'?[...IDENTITY('claude','A'),'--model','claude-opus-4[1m]',PROMPT.claudeWindow('A')]:[...IDENTITY('codex','B'),PROMPT.codexWindow('B')]]);
    assert.deepEqual([shell.tool,shell.cwd],['shell',s.real],'the shell after the CLI is in the project folder too');
  }
  for(const file of ['pwned','pwned2','pwned3','pwned4'])for(const dir of [s.dir,s.root,path.join(s.dir,parent),'/'])assert.ok(!existsSync(path.join(dir,file)),file);
});

test('dash, bash and zsh run the same plan as /bin/sh',{skip:skip||(SHELLS.length<2&&'neither dash, bash nor zsh is installed')},t=>{
  const s=project(t,{state:{count:3,clis:['codex','claude','codex'],models:['a[1]','b:c/d','']}});
  const outputs=SHELLS.map(shell=>runLauncher(s.root,{shell,args:['--dry-run'],env:s.env}));
  for(const result of outputs)assert.deepEqual([result.status,result.stdout,result.stderr],[outputs[0].status,outputs[0].stdout,outputs[0].stderr]);
  assert.equal(outputs[0].status,0);
});

// ---- With a terminal (script(1)): the Git question and the project-context setup session ----

const tty=(s,{input='',args=[],shell=null,env={}}={})=>runInTerminal(s.root,shell?[shell,'workflow',...args]:['./workflow',...args],{env:{...s.env,...env},input});

test('terminal dry-run: setup=ask only for 2-4 agents with an empty context',{skip:ttySkip},t=>{
  for(const [count,context,setup] of [[1,'','none'],[2,'','ask'],[3,'','ask'],[4,'','ask'],[2,'설명','none']]){
    const s=project(t,{state:{count,context}});
    const {status,output}=tty(s,{args:['--dry-run']});
    assert.equal(status,0,output);
    assert.match(output,new RegExp(`^setup=${setup}$`,'m'),`${count} ${context}`);
    assert.deepEqual(calls(s.log),[]);
  }
});

test('Git question: Y or Enter runs git init, n leaves the decline marker and is not asked again, EOF and bad answers skip',{skip:ttyGitSkip},t=>{
  const QUESTION='Git 저장소로 만들까요? (git init) [Y/n] ';
  for(const answer of ['y\n','\n','YES\n','네\n']){
    const s=project(t,{state:{count:1,context:'설명'}});
    const {status,output}=tty(s,{input:answer});
    assert.equal(status,0,output);
    assert.ok(output.includes(QUESTION));
    assert.match(output,/- Git: 저장소를 만들었습니다\./);
    assert.deepEqual(of(s.log,'git').map(({args,cwd,tty:terminal})=>[args,cwd,terminal]),[[['init','-q'],s.real,'yes']]);
    assert.ok(existsSync(path.join(s.root,'.git')));
    assert.ok(!tty(s,{input:'n\n'}).output.includes(QUESTION),'a repository is not asked about');
  }
  const s=project(t,{state:{count:1,context:'설명'}});
  let result=tty(s,{input:'n\n'});
  assert.equal(result.status,0,result.output);
  assert.match(result.output,/- Git: 저장소로 만들지 않습니다\. 다음부터 묻지 않습니다/);
  assert.ok(existsSync(path.join(s.root,'.workflow/runtime/state/git-init-declined')));
  assert.deepEqual(of(s.log,'git'),[]);
  result=tty(s,{input:'y\n'});
  assert.ok(!result.output.includes(QUESTION),'declined: not asked again');
  assert.match(result.output,/- Git: 저장소로 만들지 않기로 했습니다/);
  assert.deepEqual(of(s.log,'git'),[]);
  for(const input of ['\x04','maybe\nx\n?\n']){
    const other=project(t,{state:{count:1,context:'설명'}});
    result=tty(other,{input});
    assert.equal(result.status,0,result.output);
    assert.match(result.output,/- Git: 답이 없어 이번에는 건너뜁니다\./);
    assert.ok(!existsSync(path.join(other.root,'.workflow/runtime/state')),'no marker without an answer');
    assert.deepEqual(of(other.log,'git'),[]);
    assert.equal(of(other.log,'open').length,1);
  }
  const failing=project(t,{state:{count:1,context:'설명'},stubs:{gitInit:false}});
  result=tty(failing,{input:'y\n'});
  assert.equal(result.status,0);
  assert.match(result.output,/- Git: git init에 실패했습니다\. 저장소 없이 계속합니다\./);
  assert.equal(of(failing.log,'open').length,1);
});

test('a decline marker that cannot be written is only a warning, in every shell',{skip:ttyGitSkip},t=>{
  for(const shell of SHELLS){
    const s=project(t,{state:{count:1,context:'설명'}});
    // A dangling link: -e is false, so the question is asked, and the write fails even as root.
    mkdirSync(path.join(s.root,'.workflow/runtime/state'),{recursive:true});
    symlinkSync(path.join(s.dir,'missing/declined'),path.join(s.root,'.workflow/runtime/state/git-init-declined'));
    const {status,output}=tty(s,{shell,input:'n\n'});
    assert.equal(status,0,shellName(shell)+'\n'+output);
    assert.ok(output.includes('Git 저장소로 만들까요? (git init) [Y/n] '),shellName(shell));
    assert.match(output,/- Git: 거절을 기록하지 못했습니다\. 다음에 다시 묻습니다\./,shellName(shell));
    assert.doesNotMatch(output,/cannot create|[Nn]o such file|Directory nonexistent/,'the shell error stays quiet');
    assert.deepEqual(of(s.log,'git'),[]);
    assert.equal(of(s.log,'open').length,1,shellName(shell)+': the window still opens');
  }
});

test('one agent with an empty context: no question, its window does the setup',{skip:ttySkip},t=>{
  const s=project(t,{state:{count:1,clis:['codex']}});
  mkdirSync(path.join(s.root,'.git'));
  const {status,output}=tty(s);
  assert.equal(status,0,output);
  assert.doesNotMatch(output,/누구와 정리할까요|번호를 고르세요/);
  assert.match(output,/- 프로젝트 설명: 비어 있습니다\. A 담당이 창에서 시작하자마자 함께 정리합니다\./);
  assert.deepEqual(calls(s.log).map(call=>call.tool),['open']);
  assert.ok(readFileSync(path.join(s.root,'.workflow/PROJECT_CONTEXT.md'),'utf8').startsWith(CONTEXT_MARKER+'\n'));
});

test('two to four agents with an empty context: the menu from menu.txt, then the chosen CLI in this terminal',{skip:ttySkip},t=>{
  const roles=['$(touch pwned) `touch pwned2` 설계','a;b&c|d ’‘ 구현',"it's 리뷰 %PATH% !x!",'`touch pwned` 테스트 ^%x%'];
  for(const shell of SHELLS)for(const [count,input,pick] of [[2,'2\n','B'],[3,'\n','A'],[3,'c\n','C'],[4,'4\n','D'],[4,'d\n','D']]){
    const label=`${shellName(shell)} ${count} ${JSON.stringify(input)}`;
    const s=project(t,{state:{count,clis:['claude','codex','codex','claude'],models:['claude-opus-4[1m]','gpt-5.1:high','','sonnet'],roles}});
    mkdirSync(path.join(s.root,'.git'));
    const {status,output}=tty(s,{shell,input,env:DIRTY});
    assert.equal(status,0,label+'\n'+output);
    const menu=readFileSync(path.join(s.root,'.workflow/start/menu.txt'),'utf8').trimEnd().split('\n');
    assert.equal(menu.length,count);
    assert.ok(output.includes('누구와 정리할까요? 고른 담당이 이 터미널에서 질문하고 설명을 씁니다.\n'+menu.map((line,index)=>`  ${index+1}) ${line}\n`).join('')+'번호를 고르세요 [Enter=1]: '),label+'\n'+output);
    const setups=calls(s.log).filter(call=>call.tool!=='open');
    const index='ABCD'.indexOf(pick),model=['claude-opus-4[1m]','gpt-5.1:high','','sonnet'][index],cli=['claude','codex','codex','claude'][index];
    assert.deepEqual(setups.map(({tool,cwd,args,env,tty:terminal})=>({tool,cwd,args,env,terminal})),
      [{tool:cli,cwd:s.real,args:[...IDENTITY(cli,pick),...(model?['--model',model]:[]),cli==='claude'?PROMPT.claudeSetup(pick):PROMPT.codexSetup(pick)],env:CLEAN,terminal:'yes'}],label);
    assert.match(output,new RegExp(`${pick} 담당과 프로젝트 설명을 정리합니다\\. 끝나면 CLI를 종료하세요\\(Claude Code는 /exit, Codex는 /quit\\)\\.`));
    assert.match(output,/- 프로젝트 설명: 정리되었습니다\./);
    assert.ok(output.includes(CLAUDE_TRUST_HINT),'the setup message carries the Claude Code trust hint');
    assert.deepEqual(of(s.log,'open').map(call=>call.args[2]),['A','B','C','D'].slice(0,count).map(id=>commandPath(s.real,id)),'windows after the setup');
    for(const file of ['pwned','pwned2'])assert.ok(!existsSync(path.join(s.root,file))&&!existsSync(path.join(s.dir,file)),'menu labels are only printed');
  }
});

test('the menu asks again on bad input and cancels after three tries or on EOF, opening nothing',{skip:ttySkip},t=>{
  for(const [input,tries] of [['x\n9\nD\n',3],['0\n\x04',1],['\x04',0]]){
    const s=project(t,{state:{count:2}});
    mkdirSync(path.join(s.root,'.git'));
    const {status,output}=tty(s,{input});
    assert.equal(status,1,output);
    assert.equal(output.split('1~2 중에서 번호를 고르세요.').length-1,tries,JSON.stringify(input));
    assert.match(output,/정리할 담당을 고르지 않아 멈춥니다\. 창은 열지 않았습니다\./);
    assert.deepEqual(calls(s.log),[]);
    // The folder is checked (made) before Git and the menu; no window file is written.
    assert.deepEqual(tree(path.join(s.root,'.workflow/runtime/start')),[]);
  }
});

test('a context still empty after the setup asks [y/N]; Ctrl+C in the setup CLI does not stop the launcher',{skip:ttySkip},t=>{
  const QUESTION='프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N] ';
  for(const [input,opens] of [['1\ny\n',true],['1\n\n',false],['1\nn\n',false],['1\n\x04',false]]){
    const s=project(t,{state:{count:2},stubs:{setup:'none'}});
    mkdirSync(path.join(s.root,'.git'));
    const {status,output}=tty(s,{input});
    assert.ok(output.includes(QUESTION),output);
    assert.equal(status,opens?0:1,JSON.stringify(input)+'\n'+output);
    assert.equal(of(s.log,'open').length,opens?2:0);
    if(!opens)assert.match(output,/창을 열지 않았습니다\. \.\/workflow 를 다시 실행하면 정리할 담당을 다시 고를 수 있습니다\./);
  }
  // The fake CLI sends SIGINT to its whole process group, as Ctrl+C in a terminal does. The launcher's empty
  // handler keeps it alive, while the CLI still gets the default action (an ignored SIGINT would survive exec).
  for(const shell of SHELLS){
    const s=project(t,{state:{count:2},stubs:{setup:'sigint'}});
    mkdirSync(path.join(s.root,'.git'));
    const {status,output}=tty(s,{shell,input:'\ny\n'});
    assert.equal(status,0,shellName(shell)+'\n'+output);
    assert.ok(output.includes(QUESTION));
    assert.deepEqual(calls(s.log).map(call=>call.tool),['claude','open','open'],shellName(shell));
    assert.ok(!existsSync(s.survived),shellName(shell)+': the setup CLI was stopped by SIGINT, not left ignoring it');
  }
});

test('a filled context opens the windows without the menu',{skip:ttySkip},t=>{
  const s=project(t,{state:{count:3,context:'이미 쓴 설명'}});
  mkdirSync(path.join(s.root,'.git'));
  const {status,output}=tty(s);
  assert.equal(status,0,output);
  assert.doesNotMatch(output,/누구와 정리할까요/);
  assert.match(output,/- 프로젝트 설명: 작성되어 있습니다\./);
  assert.deepEqual(calls(s.log).map(call=>call.tool),['open','open','open']);
});

test('Ctrl+C in a window reaches the CLI, not the window script: the CLI\'s status decides whether the window stays',{skip:ttySkip},t=>{
  // The fake CLI sends SIGINT to its process group, as Ctrl+C in Terminal does, so the window script gets it
  // too and runs its empty handler. The handler keeps the .command alive while the CLI still gets the default
  // action (an ignored SIGINT would survive exec). Killed by SIGINT, the CLI ends with 130, so the window stays.
  // Real CLIs catch Ctrl+C instead: Claude Code stops on the second one at an empty prompt, Codex on the first,
  // both with 0, and the window script ends there too ('caught').
  for(const shell of SHELLS)for(const window of ['sigint','caught']){
    const label=shellName(shell)+' '+window;
    const s=project(t,{state:{count:1,clis:['codex'],context:'설명'},stubs:{window}});
    assert.equal(runLauncher(s.root,{env:s.env}).status,0);
    const file=commandPath(s.real,'A');
    const {status,output}=runInTerminal(path.dirname(file),shell?[shell,file]:[file],{env:{...s.env,SHELL:s.shell}});
    assert.equal(status,0,label+'\n'+output);
    const cli=['codex',s.real,[...IDENTITY('codex','A'),PROMPT.codexWindow('A')],'yes'];
    const after=calls(s.log).filter(call=>call.tool!=='open').map(({tool,cwd,args,tty:terminal})=>[tool,cwd,args,terminal]);
    if(window==='sigint'){
      assert.deepEqual(after,[cli,['shell',s.real,['-i'],'yes']],label);
      assert.ok(output.includes(NOTICE(130,'A')),label+'\n'+output);
      assert.ok(!existsSync(s.survived),label+': the CLI was stopped by SIGINT, not left ignoring it');
    }else{
      assert.deepEqual(after,[cli],label+': no shell after a CLI that ended with 0');
      assert.doesNotMatch(output,/CLI가 끝났습니다/,label+'\n'+output);
    }
  }
});
