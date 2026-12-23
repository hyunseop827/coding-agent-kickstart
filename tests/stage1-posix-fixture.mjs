// Shared fixture for tests/stage1-launcher-posix.test.mjs and tests/stage1-launcher-linux.test.mjs: real stage-1
// files in a temp project, a stub bin directory (fake uname, open, git, xcode-select, claude, codex, cmd.exe; for
// Linux also setsid, sleep and terminal apps) as the whole PATH, and an optional terminal through script(1). Nothing
// here opens a window or runs a real CLI.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,chmodSync,readFileSync,existsSync,symlinkSync,linkSync,copyFileSync,rmSync,constants} from 'node:fs';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {AGENT_SESSION_ENV_VARS} from '../web/stage1-config.mjs';
import {tree} from './stage1-project.mjs';
export * from './stage1-project.mjs';

export const sq=value=>"'"+String(value).replaceAll("'","'\\''")+"'";
export const POSIX=process.platform!=='win32',skip=POSIX?false:'the POSIX launcher needs a POSIX shell';
// What a stub records about its process; TERM and KEEP_ME show that only the listed variables go, and
// CLAUDE_CODE_DISABLE_TERMINAL_TITLE that a Claude Code window keeps its Workflow title.
export const RECORDED_ENV=[...AGENT_SESSION_ENV_VARS,'TERM','GIT_EDITOR','KEEP_ME','CLAUDE_CODE_DISABLE_TERMINAL_TITLE'];

/** Host tool path through the test runner's own PATH, or null. */
export function hostTool(name){
  if(!POSIX)return null;
  const result=spawnSync('/bin/sh',['-c','command -v "$1"','sh',name],{encoding:'utf8'});
  const found=result.status===0?result.stdout.trim():'';
  return found.startsWith('/')?found:null;
}

// Shells for the flows where shells differ (traps, read, redirections): the shebang /bin/sh, then dash,
// bash and zsh (the macOS login shell, for "zsh workflow"; the launcher switches it to sh emulation).
export const SHELLS=[null,...['dash','bash','zsh'].map(hostTool).filter(Boolean)];
export const shellName=shell=>shell?path.basename(shell):'/bin/sh';
// Every variable the launcher removes, plus TERM=dumb (removed) and KEEP_ME (kept).
export const DIRTY=Object.fromEntries([...AGENT_SESSION_ENV_VARS.map(name=>[name,'from-parent']),['TERM','dumb'],['GIT_EDITOR','true'],['KEEP_ME','kept']]);

const TOOLS=['grep','chmod','mkdir','rm','env'].map(name=>[name,hostTool(name)]),ENV=TOOLS.at(-1)[1];
function record(tool,log){
  return [
    '{',
    `  printf 'tool=%s\\n' ${sq(tool)}`,
    `  printf 'cwd=%s\\n' "$(pwd -P)"`,
    `  for a in "$@"; do printf 'arg=%s\\n' "$a"; done`,
    // The exported environment (bash keeps an unexported TERM=dumb of its own when TERM is unset).
    `  ${sq(ENV)} | while IFS= read -r line; do printf 'envline=%s\\n' "$line"; done`,
    `  if [ -t 0 ]; then printf 'tty=yes\\n'; else printf 'tty=no\\n'; fi`,
    `  printf '%s\\n' ---`,
    `} >> ${sq(log)}`,
  ].join('\n');
}
// macOS checks every newly written executable on its first run (about 0.2 s each), and never again. So every stub is a link
// to one small script that runs the text file next to it: the text is only read, never checked. (A copy where the build
// machine's temporary folder takes no hard links: these tests decide whether the site is deployed.)
const link=(from,to)=>{try{linkSync(from,to);}catch{copyFileSync(from,to,constants.COPYFILE_EXCL);}};
let runner;
function stubRunner(){
  if(!runner){
    const dir=mkdtempSync(path.join(os.tmpdir(),'stage1-stub-'));
    process.on('exit',()=>rmSync(dir,{recursive:true,force:true}));
    runner=path.join(dir,'run');writeFileSync(runner,'#!/bin/sh\n. "$0.stub"\n');chmodSync(runner,0o555);
  }
  return runner;
}
function writeScript(file,body){writeFileSync(file+'.stub',body+'\n');link(stubRunner(),file);}
/** The stub `from` under another name or in another folder; its calls still go to the same log. */
export function copyStub(from,to){copyFileSync(from+'.stub',to+'.stub');link(from,to);}

// What a fake terminal does with its command line: it runs the program, given as separate words or as one string (kgx,
// tilix), and like qterminal puts the variable in.
const RUN_PROGRAM=String.raw`
while [ "$#" -gt 0 ]; do
  case $1 in
    /bin/sh) if [ "$2" = '$workflow_file' ]; then set -- /bin/sh "$workflow_file"; fi; exec "$@" ;;
    "/bin/sh "*) exec /bin/sh -c "$1" ;;
  esac
  shift
done
exit 8`;
const CONTEXT_FILLED='# 프로젝트 설명\n\n정리한 설명입니다.\n';
/**
 * Stub bin directory that is the launcher's whole PATH (no Node.js). Options:
 * uname: what `uname -s` prints; open: exit status of the fake open; xcode: whether `xcode-select -p`
 * succeeds; git: false leaves git out; gitInit: whether `git init` succeeds; clis: fake CLIs to provide;
 * setup: what a fake CLI does when started with a setup prompt: 'fill' rewrites
 * PROJECT_CONTEXT.md without the marker, 'sigint' sends SIGINT to its process group like Ctrl+C
 * and, only if it is still alive afterwards (SIGINT ignored), writes the `survived` file,
 * anything else leaves the file as it is; window: the same for any other prompt ('sigint' or nothing),
 * or 'caught': it catches the SIGINT it sends to its process group and exits 0 there, like a real CLI that
 * Ctrl+C at an empty prompt ends; windowStatus: the exit status of a fake CLI started with any other prompt
 * (0, like /exit and /quit); terminals: fake Linux terminal apps by name, {name: 'runs'|'dead'}: 'runs' runs the
 * program it is given (what starts with /bin/sh on its command line, or one string that does), as a window would,
 * 'dead' only records its call;
 * setsid: 'util-linux', 'busybox' (no -f option) or null (not installed).
 * `shell` is a fake login shell for SHELL: it records its call like the other stubs (tool 'shell').
 */
export function makeStubs(dir,{uname='Darwin',open=0,xcode=true,git=true,gitInit=true,clis=['claude','codex'],setup='fill',window=null,windowStatus=0,terminals={},setsid='util-linux'}={}){
  const bin=path.join(dir,'bin'),log=path.join(dir,'calls.log'),survived=path.join(dir,'cli-survived-sigint'),shell=path.join(dir,'login-shell');
  mkdirSync(bin,{recursive:true});
  writeScript(path.join(bin,'uname'),`printf '%s\\n' ${sq(uname)}`);
  writeScript(path.join(bin,'open'),record('open',log)+`\nexit ${open}`);
  writeScript(path.join(bin,'xcode-select'),record('xcode-select',log)+(xcode?"\nprintf '%s\\n' /Library/Developer/CommandLineTools":'\nexit 2'));
  if(git)writeScript(path.join(bin,'git'),record('git',log)+`\nif [ "$1" = init ]; then ${gitInit?'mkdir .git':'exit 1'}; fi`);
  writeScript(path.join(bin,'cmd.exe'),record('cmd.exe',log)+'\nexit 7');
  // Fake Linux terminals. The real setsid -f runs the app in the background; here it stays in front, so a test never
  // has to wait for a window. sleep only notes its argument in <log>.sleep: a window that never opens costs no 15 seconds.
  if(uname==='Linux'){
    if(setsid)writeScript(path.join(bin,'setsid'),record('setsid',log)+(setsid==='busybox'?'\nexit 1':'\n[ "$1" = -f ] || exit 9\nshift\nexec "$@"'));
    writeScript(path.join(bin,'sleep'),`printf '%s\\n' "$1" >> ${sq(log+'.sleep')}`);
    for(const [name,kind] of Object.entries(terminals))writeScript(path.join(bin,name),record(name,log)+(kind==='runs'?RUN_PROGRAM:''));
  }
  // Outside bin, so it is never found on PATH; only SHELL names it.
  writeScript(shell,record('shell',log));
  const sigint=`kill -s INT 0; printf '' > ${sq(survived)}; exit 0`;
  const onSetup={fill:`printf '%s' ${sq(CONTEXT_FILLED)} > .workflow/PROJECT_CONTEXT.md`,sigint}[setup]??':';
  // exit 5 only if the handler did not run: the window script would then show the notice with 5.
  const onWindow={sigint,caught:"trap 'exit 0' INT; kill -s INT 0; exit 5"}[window]??':';
  for(const cli of clis)writeScript(path.join(bin,cli),record(cli,log)+`\ncase "$*" in *'its setup agent'*) ${onSetup} ;; *) ${onWindow}; exit ${Number(windowStatus)} ;; esac`);
  // Only the external commands the launcher and these stubs need besides the fakes.
  for(const [name,found] of TOOLS){
    if(!found)throw new Error('missing host tool '+name);
    symlinkSync(found,path.join(bin,name));
  }
  return {bin,log,survived,shell};
}

/** Stub invocations in call order: {tool, cwd, args, env, tty}. */
export function calls(log){
  if(!existsSync(log))return [];
  return readFileSync(log,'utf8').split('---\n').filter(Boolean).map(text=>{
    const item={tool:null,cwd:null,args:[],env:{},tty:null};
    for(const line of text.split('\n').filter(Boolean)){
      const at=line.indexOf('='),key=line.slice(0,at),value=line.slice(at+1);
      if(key==='arg')item.args.push(value);
      else if(key==='envline'){const name=value.slice(0,value.indexOf('='));if(RECORDED_ENV.includes(name))item.env[name]=value.slice(name.length+1);}
      else item[key]=value;
    }
    item.env=Object.fromEntries(RECORDED_ENV.map(name=>[name,item.env[name]??'<unset>']));
    return item;
  });
}

export const of=(log,tool)=>calls(log).filter(item=>item.tool===tool);

export function baseEnv(bin,home,extra={}){
  return {PATH:bin,HOME:home,LANG:'en_US.UTF-8',TERM:'xterm-256color',...extra};
}

/** Runs `./workflow` (or `<shell> workflow`) in `root` without a terminal on stdin. */
export function runLauncher(root,{args=[],env,shell=null,input=''}){
  const [file,list]=shell?[shell,['workflow',...args]]:[path.join(root,'workflow'),args];
  const result=spawnSync(file,list,{cwd:root,env,input,encoding:'utf8',timeout:20000});
  if(result.error)throw result.error;
  return result;
}

// script(1) gives the launcher a terminal. Its stdin must be a real pipe that stays open until the
// command exits (macOS script refuses sockets and sends EOF first when its input ends at once), so a
// small wrapper feeds the input file and waits for a done flag. "\x04" in the input is Ctrl+D (EOF).
const WRAPPER=String.raw`in=$1 done=$2 cat=$3 sleep=$4; shift 4
{ "$cat" "$in"; n=0; while [ ! -e "$done" ] && [ "$n" -lt 600 ]; do "$sleep" 0.05; n=$((n+1)); done; } | { "$@"; s=$?; : > "$done"; exit $s; }`;
const SCRIPT=hostTool('script'),CAT=hostTool('cat'),SLEEP=hostTool('sleep');
// util-linux script -c runs the command through $SHELL, so on Linux script itself always gets /bin/sh and
// the caller's SHELL (a test may point it at a stub) is exported inside the command instead. It also passes the input
// on while the command is already writing, so an echo of it would turn up anywhere in the output: no echo there.
// The macOS script keeps the echo, so an assertion has to hold with and without the typed input in the output.
function scriptArgs(command,shell){
  return process.platform==='darwin'?['-q','/dev/null',...command]:['-qe','-E','never','-c','SHELL='+sq(shell)+'; export SHELL; exec '+command.map(sq).join(' '),'/dev/null'];
}
let counter=0;
/** The launcher stops at the OS check with exactly this message, before any other step. */
export function assertWrongOs(s,run,cases){
  const before=tree(s.root);
  for(const [uname,message] of cases)for(const args of [[],['--dry-run']]){
    const stubs=makeStubs(path.join(s.dir,'stubs-'+uname+args.length),{uname});
    const result=run({args,env:baseEnv(stubs.bin,s.home)});
    assert.deepEqual([result.status,result.stdout,result.stderr],[1,'',message+'\n'],uname);
    assert.deepEqual(calls(stubs.log),[]);
  }
  assert.deepEqual(tree(s.root),before);
}

/** Runs `command` (an argv whose first item is relative to cwd or absolute) inside a terminal. */
export function runInTerminal(cwd,command,{env,input='',timeout=20000}){
  const dir=mkdtempSync(path.join(os.tmpdir(),'stage1-tty-'));
  try{
    const inputFile=path.join(dir,'input'),wrapper=path.join(dir,'wrap.sh');
    writeFileSync(inputFile,input);writeFileSync(wrapper,WRAPPER);
    const shell=env?.SHELL??'/bin/sh';
    const result=spawnSync('/bin/sh',[wrapper,inputFile,path.join(dir,'done'+(counter++)),CAT,SLEEP,SCRIPT,...scriptArgs(command,shell)],
      {cwd,env:{...env,SHELL:process.platform==='darwin'?shell:'/bin/sh'},stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout});
    if(result.error)throw result.error;
    return {status:result.status,output:(result.stdout+result.stderr).replaceAll('\r\n','\n').replaceAll('^D\b\b','')};
  }finally{rmSync(dir,{recursive:true,force:true});}
}

/** null when runInTerminal works here, otherwise the reason to skip the terminal tests. */
export function terminalSkipReason(){
  if(!POSIX)return 'not a POSIX system';
  if(!['darwin','linux'].includes(process.platform))return 'script(1) options are only known for macOS and Linux';
  if(!SCRIPT||!CAT||!SLEEP)return 'script(1), cat or sleep is not available';
  const dir=mkdtempSync(path.join(os.tmpdir(),'stage1-tty-probe-'));
  try{
    writeScript(path.join(dir,'probe'),"if [ -t 0 ]; then echo tty-yes; fi\nread a; echo \"got:$a\"\nif read b; then echo \"more:$b\"; else echo eof; fi\nread c; echo \"after:$c\"\nexit 3");
    const {status,output}=runInTerminal(dir,['./probe'],{env:{PATH:'/nonexistent'},input:'hello\n\x04world\n',timeout:15000});
    return status===3&&/tty-yes\ngot:hello\neof\nafter:world\n/.test(output)?null:'script(1) does not give a usable terminal here: '+JSON.stringify(output).slice(0,200);
  }catch(error){return 'script(1) probe failed: '+error.message;}
  finally{rmSync(dir,{recursive:true,force:true});}
}

