import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,statSync,unlinkSync,rmSync,realpathSync,chmodSync,symlinkSync,openSync,copyFileSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {resolveStage1,CLAUDE_TRUST_HINT} from '../web/stage1-config.mjs';
import {buildStage1Spec} from '../web/stage1-package.mjs';
import {posixLauncher,POSIX_ENV_VARS} from '../web/stage1-launcher-posix.mjs';
import {POSIX,sq,hostTool,tempDir,stage1State,writeProject,tree,makeStubs,calls,baseEnv,runInTerminal,terminalSkipReason} from './stage1-posix-fixture.mjs';

// The Linux `workflow` from buildStage1Files. What it shares with the macOS one (arguments, required files, CLIs, Git,
// the setup menu) is tested in tests/stage1-launcher-posix.test.mjs; here is what differs: finding the terminal app,
// asking it for a window and checking that the window runs. The apps are fakes, and so is the process tree: the test
// copy of the script reads a temp folder instead of /proc, so everything but the last test also runs on macOS.
const skip=POSIX?false:'the POSIX launcher needs a POSIX shell';
const ttySkip=POSIX?terminalSkipReason()??false:skip;
const SHELLS=[null,...['dash','bash','zsh'].map(hostTool).filter(Boolean)];
const shellName=shell=>shell?path.basename(shell):'/bin/sh';
const DIRTY=Object.fromEntries([...POSIX_ENV_VARS.map(name=>[name,'from-parent']),['TERM','dumb'],['GIT_EDITOR','true'],['KEEP_ME','kept']]);
const plan=text=>Object.fromEntries(text.trimEnd().split('\n').map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]));
const of=(log,tool)=>calls(log).filter(item=>item.tool===tool);
const windowFile=(real,id)=>path.join(real,'.workflow/runtime/start',id+'.sh');
const byHand=(real,ids)=>'담당마다 새 터미널 창이나 탭을 열고 그 담당의 명령을 실행하세요:\n'+ids.map(id=>`  sh ${sq(windowFile(real,id))}\n`).join('');

// konsole, ptyxis and qterminal get the file through a variable (they replace $NAME or ${NAME} in their arguments).
const VIA_SH=['/bin/sh','-c','exec /bin/sh "$workflow_file"'];
/** What each terminal app is started with to run `/bin/sh <file>` in a new window. */
const COMMANDS={
  'xdg-terminal-exec':file=>['/bin/sh',file],
  'x-terminal-emulator':file=>['-e','/bin/sh',file],
  ptyxis:()=>['--',...VIA_SH],
  'gnome-terminal':file=>['--window','--','/bin/sh',file],
  kgx:file=>['-e','/bin/sh '+sq(file)],
  konsole:()=>['--separate','-e',...VIA_SH],
  'xfce4-terminal':file=>['--disable-server','-x','/bin/sh',file],
  'mate-terminal':file=>['--disable-factory','-x','/bin/sh',file],
  lxterminal:file=>['--no-remote','-e','/bin/sh',file],
  qterminal:()=>['-w','/','-e','/bin/sh','$workflow_file'],
  'cosmic-term':file=>['-e','/bin/sh',file],
  velocitty:file=>['--new-window','--','/bin/sh',file],
  tilix:file=>['--new-process','-e','/bin/sh '+sq(file)],
  terminator:file=>['-u','-x','/bin/sh',file],
  ghostty:file=>['-e','/bin/sh',file],
  kitty:file=>['-o','startup_session=none','/bin/sh',file],
  alacritty:file=>['-e','/bin/sh',file],
  foot:file=>['/bin/sh',file],
  wezterm:file=>['start','--always-new-process','--','/bin/sh',file],
  xterm:(file,id)=>['-T','Workflow '+id,'-e','/bin/sh',file],
};
const FALLBACK=Object.keys(COMMANDS);

function project(t,{state={},stubs={},parent='p',parents=['bash']}={}){
  const dir=tempDir(t,'stage1-linux-'),base=path.join(dir,parent),proc=path.join(dir,'proc');
  mkdirSync(base,{recursive:true});mkdirSync(proc);
  const {root}=writeProject(base,stage1State({os:'linux',context:'설명',...state}));
  const file=path.join(root,'workflow'),text=readFileSync(file,'utf8');
  assert.equal(text.split('/proc/').length,2,'one place reads /proc');
  writeFileSync(file,text.replace('/proc/',proc+'/'));
  const {bin,log,survived,shell}=makeStubs(path.join(dir,'stubs'),{uname:'Linux',terminals:{xterm:'runs'},...stubs});
  const home=path.join(dir,'home');mkdirSync(home);
  const s={dir,root,real:realpathSync(root),bin,log,survived,shell,home,proc,env:baseEnv(bin,home,{DISPLAY:':0'})};
  under(s,parents);
  return s;
}
/** The processes above ./workflow, nearest first: <pid> (<name>) <state> <parent pid> ..., as in /proc/<pid>/stat. */
function under(s,parents){
  parents.forEach((name,index)=>{
    mkdirSync(path.join(s.proc,String(700+index)),{recursive:true});
    writeFileSync(path.join(s.proc,String(700+index),'stat'),`${700+index} (${name}) S ${index+1<parents.length?701+index:1} 700 700 34816 700 4194304 100 0\n`);
  });
}
// The launcher's own entry needs its pid: the starter writes it and becomes the launcher (exec keeps the pid).
function start(s,{args=[],shell=null}={}){
  const file=path.join(s.dir,'start.sh');
  writeFileSync(file,`mkdir -p ${sq(s.proc)}/$$ && printf '%s (workflow) S 700 1 1 0 -1 4194304 1 0\\n' "$$" > ${sq(s.proc)}/$$/stat\nexec "$@"\n`);
  return ['/bin/sh',file,...(shell?[shell,'workflow']:['./workflow']),...args];
}
function run(s,{args,shell,env=s.env}={}){
  const [command,...list]=start(s,{args,shell});
  const result=spawnSync(command,list,{cwd:s.root,env,input:'',encoding:'utf8',timeout:60000});
  if(result.error)throw result.error;
  return result;
}
const terminalOf=(s,options={})=>{
  const result=run(s,{...options,args:['--dry-run']});
  assert.deepEqual([result.status,result.stderr],[0,''],result.stdout);
  return plan(result.stdout).terminal;
};
const all=kind=>Object.fromEntries(FALLBACK.map(name=>[name,kind]));

test('the Linux script: a valid Linux spec only, POSIX sh, no absolute path but /bin/sh and /proc, nothing of macOS',{skip},()=>{
  for(const count of [1,2,3,4]){
    const spec=buildStage1Spec(resolveStage1(stage1State({os:'linux',count,clis:['codex','claude','codex','claude']}))),script=posixLauncher(spec);
    assert.ok(script.startsWith('#!/bin/sh\n'));
    assert.doesNotMatch(script,/\r|\uFEFF|\beval\b|\bnode\b/);
    assert.doesNotMatch(script,/xcode-select|\.command|env -i|\bopen -a|Terminal|Ghostty/);
    const absolute=new Set([...script.matchAll(/(?<![\w.$-])\/(?:usr|bin|sbin|opt|etc|proc)\/[\w./-]*/g)].map(match=>match[0]));
    assert.deepEqual([...absolute].sort(),['/bin/sh','/proc/']);
    for(const shell of ['/bin/sh',...SHELLS.filter(Boolean)]){
      const result=spawnSync(shell,['-n'],{input:script,encoding:'utf8'});
      assert.equal(result.status,0,shell+': '+result.stderr);
    }
    assert.throws(()=>posixLauncher({...spec,os:'windows'}),/Invalid stage-1 launcher spec/);
  }
});

test('OS check: only Linux goes on; the others are told which OS to choose, before any other step',{skip},t=>{
  const s=project(t),before=tree(s.root);
  for(const [uname,message] of [
    ['Darwin','이 ZIP은 Linux용입니다. 웹에서 macOS를 골라 다시 받으세요.'],
    ['MINGW64_NT-10.0-26100','이 ZIP은 Linux용입니다. 웹에서 Windows를 골라 다시 받으세요.'],
    ['FreeBSD','이 ZIP은 Linux용입니다. 이 OS(FreeBSD)에서는 실행할 수 없습니다.'],
  ])for(const args of [[],['--dry-run']]){
    const stubs=makeStubs(path.join(s.dir,'stubs-'+uname+args.length),{uname});
    const result=run(s,{args,env:baseEnv(stubs.bin,s.home)});
    assert.deepEqual([result.status,result.stdout,result.stderr],[1,'',message+'\n'],uname);
    assert.deepEqual(calls(stubs.log),[]);
  }
  assert.deepEqual(tree(s.root),before);
  const help=run(s,{args:['--help']});
  assert.equal(help.status,0);
  assert.match(help.stdout,/담당마다 새 창을 엽니다\.\n {15}창은 \.\/workflow를 실행한 터미널 앱에서 열립니다\. 모르는 앱이나 tmux 안이면 시스템의 기본 터미널에서 엽니다\.\n {15}창을 열 수 없으면\(SSH 등\) 담당마다 실행할 명령을 보여 줍니다\.\n/);
});

test('--dry-run: the plan with the terminal app and the window files; nothing is written or run',{skip},t=>{
  const s=project(t,{state:{count:3,clis:['codex','claude','codex'],models:['','opus',''],context:''},parents:['bash','xterm']});
  const before=tree(s.root);
  for(const shell of SHELLS){
    const result=run(s,{shell,args:['--dry-run']});
    assert.deepEqual([result.status,result.stderr],[0,''],shellName(shell));
    const lines=plan(result.stdout);
    assert.deepEqual(['mode','os','root','agents','cli.B','model.B','path.codex','context','setup','terminal','window.A','window.C'].map(key=>lines[key]),
      ['dry-run','linux',s.real,'A B C','claude','opus',path.join(s.bin,'codex'),'empty','skip','xterm','.workflow/runtime/start/A.sh','.workflow/runtime/start/C.sh'],shellName(shell));
  }
  assert.deepEqual(calls(s.log),[]);
  assert.deepEqual(tree(s.root),before);
});

test('the terminal app is the first known one above ./workflow in the process tree, if it is installed',{skip},t=>{
  const s=project(t,{stubs:{terminals:all('runs')}});
  // The kernel cuts a process name at 15 characters: gnome-terminal-server, wezterm-mux-server.
  for(const [name,expected] of [['gnome-terminal-','gnome-terminal'],['ptyxis-agent','ptyxis'],['ptyxis','ptyxis'],['kgx','kgx'],['konsole','konsole'],['xfce4-terminal','xfce4-terminal'],
    ['mate-terminal','mate-terminal'],['ghostty','ghostty'],['kitty','kitty'],['alacritty','alacritty'],['foot','foot'],['wezterm-gui','wezterm'],['wezterm-mux-ser','wezterm'],['xterm','xterm'],
    ['lxterminal','lxterminal'],['qterminal','qterminal'],['cosmic-term','cosmic-term'],['velocitty','velocitty'],['tilix','tilix'],['terminator','terminator'],
    ['x-terminal-emul','x-terminal-emulator']])
    for(const parents of [[name],['bash',name],['fish','sudo','odd (name) S 1 x',name,'systemd']]){
      under(s,parents);
      assert.equal(terminalOf(s),expected,parents.join(' < '));
    }
  // The nearest one counts, and a known name that is not on PATH does not (a Flatpak, for one).
  under(s,['bash','kitty','bash','konsole']);
  assert.equal(terminalOf(s),'kitty');
  unlinkSync(path.join(s.bin,'kitty'));
  assert.equal(terminalOf(s),'konsole');
  for(const shell of SHELLS)assert.equal(terminalOf(s,{shell}),'konsole',shellName(shell));
});

test('no known terminal above it (tmux, an editor, an unreadable tree): the system default, then the known ones in order',{skip},t=>{
  const s=project(t,{stubs:{terminals:all('runs')}});
  for(const parents of [['bash','tmux: server'],['zsh','code'],['konsolex'],['xterm-like'],['(xterm)']]){
    under(s,parents);
    assert.equal(terminalOf(s),FALLBACK[0],parents.join(' < '));
  }
  // The walk ends quietly at a missing or odd entry.
  for(const text of [null,'','700\n','700 (bash) S 700 1\n','700 (bash) S\n','700 (bash) S x\n','700 (bash) S -5 1\n']){
    const file=path.join(s.proc,'700/stat');
    if(text===null)unlinkSync(file);else writeFileSync(file,text);
    for(const shell of SHELLS)assert.equal(terminalOf(s,{shell}),FALLBACK[0],shellName(shell)+' '+JSON.stringify(text));
  }
  under(s,['bash','code']);
  for(const [index,name] of FALLBACK.entries()){
    assert.equal(terminalOf(s),name);
    unlinkSync(path.join(s.bin,name));
    if(index+1===FALLBACK.length)assert.equal(terminalOf(s),'none');
  }
});

test('x-terminal-emulator: a known app behind the link is asked itself, any other one through the link',{skip},t=>{
  const s=project(t,{stubs:{terminals:{}},parents:['bash','code']}),link=path.join(s.bin,'x-terminal-emulator'),apps=path.join(s.dir,'apps');
  symlinkSync(hostTool('readlink'),path.join(s.bin,'readlink'));mkdirSync(apps);
  const program=file=>{writeFileSync(file,'#!/bin/sh\n');chmodSync(file,0o755);};
  for(const [target,app,expected] of [['gnome-terminal.wrapper','gnome-terminal','gnome-terminal'],['terminator','terminator','terminator'],
    ['open-wezterm-here','wezterm','wezterm'],['lxterm','lxterm','x-terminal-emulator'],['konsole',null,'x-terminal-emulator'],['x-terminal-emulator',null,'x-terminal-emulator']]){
    program(path.join(apps,target));symlinkSync(path.join(apps,target),link);
    if(app)program(path.join(s.bin,app));
    for(const shell of SHELLS)assert.equal(terminalOf(s,{shell}),expected,target+' '+shellName(shell));
    // The process name of an app that was started through the link.
    under(s,['bash','x-terminal-emul']);assert.equal(terminalOf(s),expected,target);under(s,['bash','code']);
    unlinkSync(link);if(app)unlinkSync(path.join(s.bin,app));
  }
  // Not a link but a script of the user, and no readlink.
  program(link);assert.equal(terminalOf(s),'x-terminal-emulator');
  unlinkSync(path.join(s.bin,'readlink'));assert.equal(terminalOf(s),'x-terminal-emulator');
});

test('each terminal app is asked for a window in its own way; the window runs the CLI in the project folder with a clean environment',{skip},t=>{
  // Spaces, quotes, $ and Korean in the path: the app gets the file as one argument of its own.
  const s=project(t,{state:{count:2,clis:['claude','codex'],models:['claude-opus-4[1m]',''],name:"한글 it's $HOME (1)"},parent:'a "b" ;& c',stubs:{terminals:all('runs')}});
  const terminalMarks={TMUX:'/tmp/tmux-1000/default,1,0',TMUX_PANE:'%1',STY:'1.pts',TERM_PROGRAM:'vscode',TERM_PROGRAM_VERSION:'1',GNOME_TERMINAL_SCREEN:'/org/gnome/Terminal/screen/1',GNOME_TERMINAL_SERVICE:':1.1'};
  for(const [name,command] of Object.entries(COMMANDS)){
    const processName={'gnome-terminal':'gnome-terminal-',wezterm:'wezterm-gui'}[name]??name;
    under(s,['bash',processName]);
    if(['xdg-terminal-exec','x-terminal-emulator'].includes(name)){
      under(s,['bash','code']);
      if(name==='x-terminal-emulator')unlinkSync(path.join(s.bin,'xdg-terminal-exec'));
    }
    const before=calls(s.log).length;
    const result=run(s,{env:{...s.env,...DIRTY,...terminalMarks}});
    assert.deepEqual([result.status,result.stderr],[0,''],name+'\n'+result.stdout);
    assert.ok(result.stdout.includes(`\n- 창: 터미널 앱 ${name}에서 엽니다.\n\n담당 창을 열었습니다: A B\n`),name+'\n'+result.stdout);
    const after=calls(s.log).slice(before);
    assert.deepEqual(after.map(call=>call.tool),['setsid',name,'claude','setsid',name,'codex'],name+': one after another');
    for(const [index,id] of ['A','B'].entries()){
      const [detach,terminal,cli]=after.slice(index*3,index*3+3),args=command(windowFile(s.real,id),id);
      assert.deepEqual(detach.args,['-f',name,...args],name);
      assert.deepEqual([terminal.args,terminal.cwd,terminal.tty],[args,s.real,'no'],name);
      assert.deepEqual([cli.cwd,cli.args.at(-1).slice(0,16)],[s.real,'You are agent '+id+'.'],name);
      for(const call of [terminal,cli]){
        for(const variable of POSIX_ENV_VARS)assert.equal(call.env[variable],'<unset>',name+' '+variable);
        assert.deepEqual([call.env.KEEP_ME,call.env.TERM,call.env.GIT_EDITOR],['kept','<unset>','<unset>'],name);
      }
      assert.deepEqual([terminal.env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE,cli.env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE],['<unset>',id==='A'?'1':'<unset>'],name);
    }
  }
  // What tmux, screen and an editor set for their own terminal does not reach the new windows; the display does.
  const records=readFileSync(s.log,'utf8').split('---\n');
  assert.ok(records.some(text=>text.includes('envline=DISPLAY=:0')));
  // Nor does the variable that hands the window file to some apps reach the CLI.
  assert.ok(records.some(text=>/^envline=workflow_file=/m.test(text)));
  for(const text of records)if(/^tool=(?:claude|codex)$/m.test(text))assert.doesNotMatch(text,/^envline=workflow_file=/m);
  for(const name of Object.keys(terminalMarks))assert.doesNotMatch(records.join(''),new RegExp('^envline='+name+'=','m'));
  assert.equal(statSync(windowFile(s.real,'A')).mode&0o777,0o700);
  assert.deepEqual(tree(path.join(s.root,'.workflow/runtime')),['start/','start/A.opened','start/A.sh','start/B.opened','start/B.sh']);
});

test('what the user exported under a name that the script uses never reaches a window with the value of the script',{skip},t=>{
  const s=project(t,{state:{count:4,clis:['claude','codex','codex','codex'],models:['opus','','','']},parents:['konsole'],stubs:{terminals:{konsole:'runs'}}});
  const script=readFileSync(path.join(s.root,'workflow'),'utf8');
  const names=new Set([...script.matchAll(/(?:^|[\s;({])([A-Za-z_]\w*)=/gm),...script.matchAll(/\b(?:for|read -r) ([A-Za-z_]\w*)/g)].map(match=>match[1]));
  assert.ok(['CR','MODEL','L4','name','id','workflow_file'].every(name=>names.has(name)));
  names.delete('IFS');
  assert.ok(script.lastIndexOf('\nunset AGENTS ')<script.indexOf('\nIFS='),'they go before the script sets the first one');
  for(const shell of SHELLS){
    const before=calls(s.log).length,result=run(s,{shell,env:{...s.env,...Object.fromEntries([...names].map(name=>[name,'from-user']))}});
    assert.deepEqual([result.status,result.stderr],[0,''],shellName(shell)+'\n'+result.stdout);
    assert.equal(calls(s.log).length,before+12);
  }
  const clis=readFileSync(s.log,'utf8').split('---\n').filter(text=>/^tool=(?:claude|codex)$/m.test(text));
  assert.equal(clis.length,SHELLS.length*4);
  for(const text of clis)for(const [,name,value] of text.matchAll(/^envline=(\w+)=(.*)$/gm))if(names.has(name))assert.equal(value,'from-user',name);
});

test('a window that does not open: no more are tried, and each remaining agent gets a command that starts it',{skip},t=>{
  for(const shell of SHELLS){
    const label=shellName(shell),s=project(t,{state:{count:3},parents:['konsole'],stubs:{terminals:{konsole:'dead'}}});
    const result=run(s,{shell});
    assert.equal(result.status,1,label);
    assert.equal(result.stderr,'- 창: 열린 것을 확인하지 못한 담당: A B C (이미 창이 보이는 담당은 아래에서 빼세요)\n'+byHand(s.real,['A','B','C']),label);
    assert.doesNotMatch(result.stdout,/담당 창을 열었습니다/,label);
    assert.equal(of(s.log,'konsole').length,1,label+': one app, one try');
    assert.equal(readFileSync(s.log+'.sleep','utf8'),'0.2\n'.repeat(75),label+': 15 seconds in steps of 0.2');
  }
  // The first window opens and the second does not: A counts as opened, B gets its command.
  const s=project(t,{state:{count:2,clis:['codex','codex']},parents:['konsole'],stubs:{terminals:{konsole:'runs'}}});
  const konsole=path.join(s.bin,'konsole'),text=readFileSync(konsole,'utf8');
  writeFileSync(konsole,text.replace('while [','case $workflow_file in *B.sh) exit 0 ;; esac\nwhile ['));
  const result=run(s);
  assert.equal(result.status,1);
  assert.match(result.stdout,/\n담당 창을 열었습니다: A\n/);
  assert.equal(result.stderr,'- 창: 열린 것을 확인하지 못한 담당: B (이미 창이 보이는 담당은 아래에서 빼세요)\n'+byHand(s.real,['B']));
  assert.equal(of(s.log,'codex').length,1);
  // The printed command, pasted into another shell, starts that agent.
  const pasted=spawnSync('/bin/sh',['-c',result.stderr.trimEnd().split('\n').at(-1)],{cwd:'/',env:{...s.env,PATH:s.bin+':/bin'},encoding:'utf8'});
  assert.equal(pasted.status,0,pasted.stderr);
  assert.deepEqual([of(s.log,'codex').length,of(s.log,'codex')[1].cwd],[2,s.real]);
  assert.match(of(s.log,'codex')[1].args.at(-1),/^You are agent B\./);
});

test('the mark of an earlier run does not count: a window that no longer opens is noticed',{skip},t=>{
  const s=project(t,{state:{count:1},parents:['konsole'],stubs:{terminals:{konsole:'runs'}}});
  assert.equal(run(s).status,0);
  assert.ok(existsSync(path.join(s.root,'.workflow/runtime/start/A.opened')));
  writeFileSync(path.join(s.bin,'konsole'),'#!/bin/sh\nexit 0\n');
  const again=run(s);
  assert.equal(again.status,1);
  assert.match(again.stderr,/열린 것을 확인하지 못한 담당: A /);
});

test('no screen, no terminal app or no setsid -f: the commands to run by hand instead of windows, with status 1',{skip},t=>{
  const cases=[
    ['no screen (SSH)',{parents:['bash','sshd'],env:{DISPLAY:undefined}},'- 창: 화면이 없는 세션(SSH 등)이라 담당 창을 열 수 없습니다.\n'],
    ['a terminal above, but no screen',{parents:['xterm'],env:{DISPLAY:undefined}},'- 창: 화면이 없는 세션(SSH 등)이라 담당 창을 열 수 없습니다.\n'],
    ['no terminal app',{parents:['code'],stubs:{terminals:{}}},'- 창: 담당 창을 열 터미널 앱을 찾지 못했습니다.\n'],
    ['BusyBox setsid',{parents:['xterm'],stubs:{setsid:'busybox'}},'- 창: 열린 것을 확인하지 못한 담당: A B (이미 창이 보이는 담당은 아래에서 빼세요)\n'],
    ['no setsid',{parents:['xterm'],stubs:{setsid:null}},'- 창: 열린 것을 확인하지 못한 담당: A B (이미 창이 보이는 담당은 아래에서 빼세요)\n'],
  ];
  for(const [label,{env={},...options},message] of cases)for(const shell of SHELLS){
    const s=project(t,{state:{count:2},...options}),merged={...s.env,...env};
    for(const key of Object.keys(merged))if(merged[key]===undefined)delete merged[key];
    const result=run(s,{shell,env:merged}),name=label+', '+shellName(shell);
    assert.equal(result.status,1,name+'\n'+result.stdout);
    assert.equal(result.stderr,message+byHand(s.real,['A','B']),name);
    assert.doesNotMatch(result.stdout,/담당 창을 열었습니다/,name);
    assert.deepEqual(calls(s.log).filter(call=>['claude','codex','xterm'].includes(call.tool)),[],name);
    assert.equal(existsSync(s.log+'.sleep'),false,name+': nothing to wait for');
    for(const id of ['A','B'])assert.ok(existsSync(windowFile(s.real,id)),name);
  }
  // Wayland alone is a screen too.
  const s=project(t,{parents:['foot'],stubs:{terminals:{foot:'runs'}}});
  const env={...s.env,WAYLAND_DISPLAY:'wayland-0'};delete env.DISPLAY;
  assert.equal(terminalOf(s,{env}),'foot');
  assert.equal(run(s,{env}).status,0);
});

test('Git on Linux: /usr/bin/git is Git, and a missing one names the package manager',{skip},t=>{
  const s=project(t,{state:{count:1},stubs:{git:false,xcode:false},parents:['xterm']});
  const result=run(s);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/^- Git: 찾지 못해 저장소 확인을 건너뜁니다\(배포판의 패키지 관리자로 설치할 수 있습니다\)\.$/m);
  if(existsSync('/usr/bin/git'))assert.notEqual(plan(run(s,{args:['--dry-run'],env:{...s.env,PATH:s.bin+':/usr/bin'}}).stdout).git,'missing');
  assert.deepEqual(of(s.log,'xcode-select'),[]);
});

test('a window whose CLI ends with 0 ends; any other status leaves the notice, which names the .sh, and a shell',{skip},t=>{
  for(const status of [0,3])for(const shell of SHELLS){
    const s=project(t,{state:{count:1,clis:['codex']},stubs:{windowStatus:status},parents:['xterm']}),label=shellName(shell)+' '+status;
    assert.equal(run(s,{env:{...s.env,SHELL:s.shell}}).status,0,label);
    const before=calls(s.log).length,file=windowFile(s.real,'A');
    const window=spawnSync(shell??file,shell?[file]:[],{cwd:'/',env:s.env,encoding:'utf8'});
    assert.deepEqual([window.status,window.stderr],[0,''],label);
    const notice=`\nCLI가 끝났습니다(종료 코드 ${status}). 이 담당을 다시 시작하려면 .workflow/runtime/start/A.sh 를, 창을 끝내려면 exit 를 입력하세요.\n`;
    assert.equal(window.stdout,'\x1b]0;Workflow A\x07'+(status?notice:''),label);
    assert.deepEqual(calls(s.log).slice(before).map(({tool,cwd})=>[tool,cwd]),[['codex',s.real],...(status?[['shell',s.real]]:[])],label);
  }
});

test('with a terminal: the setup session runs here first, then the windows open',{skip:ttySkip},t=>{
  for(const shell of SHELLS){
    const s=project(t,{state:{count:2,clis:['claude','codex'],context:''},parents:['xterm']}),label=shellName(shell);
    mkdirSync(path.join(s.root,'.git'));
    const {status,output}=runInTerminal(s.root,start(s,{shell}),{env:s.env,input:'2\n'});
    assert.equal(status,0,label+'\n'+output);
    assert.ok(output.includes(CLAUDE_TRUST_HINT));
    assert.deepEqual(calls(s.log).map(call=>[call.tool,call.tty]),[['codex','yes'],['setsid','no'],['xterm','no'],['claude','no'],['setsid','no'],['xterm','no'],['codex','no']],label);
    assert.match(output,/- 프로젝트 설명: 정리되었습니다\.\n- 창: 터미널 앱 xterm에서 엽니다\.\n\n담당 창을 열었습니다: A B\n/,label);
  }
});

// Only on Linux: the real /proc, setsid and sleep. A script named like a terminal app is its own process name, so the
// launcher it starts finds it above itself. The build that deploys the site runs this too, so what a build container
// may lack skips the test instead of failing it.
const realSkip=process.platform!=='linux'?'Linux only':!hostTool('setsid')||spawnSync(hostTool('setsid'),['-f','true']).status!==0?'setsid -f is not installed'
  :!/^SigIgn:/m.test(readFileSync('/proc/self/status','utf8'))?'/proc shows no signal masks here':false;
test('on Linux: found through the real /proc, the window is detached from the launcher and does not ignore Ctrl+C',{skip:realSkip},async t=>{
  const s=project(t,{state:{count:2,clis:['codex','codex']}}),file=path.join(s.root,'workflow');
  writeFileSync(file,readFileSync(file,'utf8').replace(s.proc+'/','/proc/'));
  for(const name of ['setsid','sleep']){unlinkSync(path.join(s.bin,name));symlinkSync(hostTool(name),path.join(s.bin,name));}
  // The window stays open for a moment, as a real one does, so the launcher cannot be waiting for its end.
  writeFileSync(path.join(s.bin,'codex'),`#!/bin/sh\n{ readlink /proc/self/cwd; grep SigIgn /proc/$$/status; IFS= read -r stat < /proc/$$/stat; echo "$stat"; echo end; } > ${sq(s.dir)}/window.$$\n${sq(hostTool('sleep'))} 2\n`);
  symlinkSync(hostTool('readlink'),path.join(s.bin,'readlink'));
  const konsole=path.join(s.bin,'konsole');
  writeFileSync(konsole,`#!/bin/sh\ncase $1 in\n  --separate) shift 2; exec "$@" ;;\n  start) ./workflow --dry-run; ./workflow; echo "status $?" ;;\nesac\n`);
  chmodSync(konsole,0o755);
  const result=spawnSync(konsole,['start'],{cwd:s.root,env:s.env,encoding:'utf8',timeout:60000});
  assert.match(result.stdout,/^terminal=konsole$/m,result.stdout+result.stderr);
  assert.match(result.stdout,/담당 창을 열었습니다: A B\n[\s\S]*status 0\n$/,result.stdout+result.stderr);
  // The mark comes before the CLI, so the launcher may have ended before the CLIs have written all of this.
  let windows=[];
  for(const end=Date.now()+20000;Date.now()<end&&windows.length<2;await new Promise(done=>setTimeout(done,100)))
    windows=tree(s.dir).filter(item=>/^window\.\d+$/.test(item)).map(item=>readFileSync(path.join(s.dir,item),'utf8')).filter(text=>text.endsWith('\nend\n'));
  assert.equal(windows.length,2);
  for(const [cwd,ignored,stat] of windows.map(text=>text.split('\n'))){
    assert.equal(cwd,s.real);
    assert.equal(BigInt('0x'+ignored.split('\t')[1])&2n,0n,'SIGINT (signal 2) is not ignored');
    // <state> <parent> <group> <session>: the window script, the parent of the CLI, leads a session of its own.
    const [,parent,,session]=stat.slice(stat.lastIndexOf(')')+2).split(' ');
    assert.equal(session,parent);
  }
});

// Only in the CI job `linux`: the real terminal apps named in WORKFLOW_TEST_TERMINALS, on a virtual screen, with fake
// CLIs. ./workflow is started inside the app, as a user would, so the search, the command line of the app and the
// windows are all real. The two default terminals are used when it is started outside any terminal.
const APPS=process.platform==='linux'?(process.env.WORKFLOW_TEST_TERMINALS??'').split(' ').filter(Boolean):[];
const until=async(check,seconds)=>{
  for(const end=Date.now()+seconds*1000;Date.now()<end;await new Promise(done=>setTimeout(done,100))){const value=check();if(value)return value;}
  return null;
};
for(const app of APPS)test(`real ${app}: ./workflow inside it opens one window per agent there`,async t=>{
  // systemd, which starts what a ptyxis window runs, replaces ${NAME} and $$. xdg-terminal-exec hands it the path itself.
  const folder=app==='xdg-terminal-exec'?"한글 it's $HOME (1)":"한글 it's $HOME ${HOME} $$ (1)";
  const dir=mkdtempSync(path.join(os.tmpdir(),'stage1-app-')),parent=path.join(dir,folder),bin=path.join(dir,'bin'),stop=path.join(dir,'stop');
  mkdirSync(parent);mkdirSync(bin);
  const {root}=writeProject(parent,stage1State({os:'linux',context:'설명',clis:['claude','codex']})),real=realpathSync(root);
  mkdirSync(path.join(root,'.git'));
  // The launcher throws away what the app writes. This copy keeps it, for a failure.
  const file=path.join(root,'workflow'),said=path.join(dir,'said'),quiet='"$@") </dev/null >/dev/null 2>&1';
  let text=readFileSync(file,'utf8'),shown=app;
  assert.equal(text.split(quiet).length,2);
  text=text.replace(quiet,()=>`"$@") </dev/null >>${sq(said)} 2>&1`);
  // The launcher asks the app behind this link. xdg-terminal-exec comes first, so this copy does not know it.
  if(app==='x-terminal-emulator'){
    shown=path.basename(realpathSync(hostTool(app))).replace(/\.wrapper$/,'');
    assert.ok(text.includes(' in xdg-terminal-exec '+app));
    text=text.replace(' in xdg-terminal-exec '+app,' in '+app);
  }
  writeFileSync(file,text);
  // Each CLI notes what it got and the processes above it, and stays until the test ends.
  for(const cli of ['claude','codex']){
    writeFileSync(path.join(bin,cli),`#!/bin/sh
if [ -t 0 ] && [ -t 1 ]; then tty=yes; else tty=no; fi
{ printf 'cli=%s\\ncwd=%s\\nclaudecode=%s\\nkeep=%s\\ntty=%s\\n' ${cli} "$(pwd)" "\${CLAUDECODE-unset}" "\${KEEP_ME-unset}" "$tty"
  grep SigIgn /proc/$$/status
  p=$$; while [ "$p" -gt 1 ]; do IFS= read -r stat < "/proc/$p/stat" || break; name=\${stat#*\\(}; printf 'above=%s\\n' "\${name%\\)*}"; stat=\${stat##*\\) }; stat=\${stat#* }; p=\${stat%% *}; done
  for a in "$@"; do printf 'arg=%s\\n' "$a"; done; echo end
} > ${sq(dir)}/${cli}.log 2>&1
while [ ! -e ${sq(stop)} ]; do sleep 0.2; done
`);
    chmodSync(path.join(bin,cli),0o755);
  }
  const starter=path.join(dir,'start.sh');
  writeFileSync(starter,`cd ${sq(root)} && ./workflow > ${sq(dir)}/out 2>&1; echo "$?" > ${sq(dir)}/status; while [ ! -e ${sq(stop)} ]; do sleep 0.2; done\n`);
  const env={...process.env,PATH:bin+':'+process.env.PATH,CLAUDECODE:'1',KEEP_ME:'kept',workflow_file:starter};
  // On Ubuntu's desktop it opens ptyxis; without the name of a desktop it takes any app.
  if(app==='xdg-terminal-exec')env.XDG_CURRENT_DESKTOP='ubuntu:GNOME';
  const [command,...args]=['xdg-terminal-exec','x-terminal-emulator'].includes(app)?['/bin/sh',starter]:[app,...COMMANDS[app](starter,'0')];
  const keep=openSync(said,'a'),first=spawn(command,args,{env,detached:true,stdio:['ignore',keep,keep]});
  first.on('error',()=>{});first.unref();
  t.after(async()=>{
    // Nobody can look at the screen there: what the app wrote, the last processes with their names, and a picture.
    if(!t.passed){
      console.log(`== ${app} wrote:\n${read('said')}== processes:\n`+spawnSync('/bin/sh',['-c','ps -eo pid,ppid,sid,etimes,comm,args --sort=start_time | tail -n 40 | cut -c1-200'],{encoding:'utf8'}).stdout);
      const screen=process.env.WORKFLOW_TEST_SCREEN;
      if(screen&&existsSync(screen))copyFileSync(screen,path.join(path.dirname(screen),app+'.xwd'));
    }
    writeFileSync(stop,'');await new Promise(done=>setTimeout(done,1000));
    try{process.kill(-first.pid);}catch{}
    rmSync(dir,{recursive:true,force:true});
  });
  const read=name=>existsSync(path.join(dir,name))?readFileSync(path.join(dir,name),'utf8'):'';
  const status=await until(()=>read('status'),45),out=read('out');
  assert.equal(status,'0\n',out||'the first window did not open');
  assert.ok(out.includes(`\n- 창: 터미널 앱 ${shown}에서 엽니다.\n`)&&out.includes('\n담당 창을 열었습니다: A B\n'),out);
  for(const [id,cli] of [['A','claude'],['B','codex']]){
    const log=await until(()=>read(cli+'.log').endsWith('\nend\n')&&read(cli+'.log'),20);
    assert.ok(log,id+' did not start its CLI');
    for(const line of ['cwd='+real,'claudecode=unset','keep=kept','tty=yes'])assert.ok(log.includes(`\n${line}\n`),`${id} ${line}\n${log}`);
    if(app==='xdg-terminal-exec')assert.ok(log.includes('\nabove=ptyxis-agent\n'),log);
    assert.match(log,new RegExp(`\\narg=You are agent ${id}\\.`));
    assert.equal(BigInt('0x'+log.match(/^SigIgn:\s*(\w+)$/m)[1])&2n,0n,id+' ignores Ctrl+C\n'+log);
  }
});
