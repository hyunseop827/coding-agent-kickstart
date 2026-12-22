import {AGENT_IDS,AGENT_SESSION_ENV_VARS,CLAUDE_TRUST_HINT as TRUST_HINT,CLI_CHOICES,CONTEXT_MARKER,MODEL_PATTERN,OS_LABELS} from './stage1-config.mjs';
import {isSafePrompt,IDENTITY_FLAGS,CODEX_IDENTITY_KEY} from './stage1-prompts.mjs';

/** Stage-1 POSIX sh scripts (docs/STAGE1_DESIGN.md 6). The launcher embeds spec tokens only (agent
 * IDs, CLI names, model IDs, fixed ASCII prompts and identity text, and file paths); menu labels are
 * read from .workflow/start/menu.txt at run time and printed as they are. */
export const POSIX_ENV_VARS=AGENT_SESSION_ENV_VARS;
const sq=value=>"'"+value.replaceAll("'","'\\''")+"'";
// String.raw cannot hold a bare `${`, so the sh source writes ${D}{x} for the sh expansion ${x}.
const D='$';
const DOC=/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const docs=list=>Array.isArray(list)&&list.length>0&&list.every(item=>typeof item==='string'&&DOC.test(item));
// The CLI's own instructions flag and its value (stage1-prompts.mjs identityArgs).
const identity=(cli,args)=>Array.isArray(args)&&args.length===2&&args[0]===IDENTITY_FLAGS[cli]&&isSafePrompt(args[1])&&(cli!=='codex'||args[1].startsWith(CODEX_IDENTITY_KEY));

/** What only the macOS launcher does: windows open with open(1) in the app ./workflow runs in (Ghostty, otherwise Terminal). */
const MACOS={
  uname:'Darwin',ext:'command',forget:'',rmMore:'',shellLine:'',windowSign:'',find:'',
  get other(){return {uname:LINUX.uname,label:OS_LABELS.linux};},
  top:String.raw`# The agent windows open in the app ./workflow runs in, read once before anything changes the environment:
# Ghostty sets TERM_PROGRAM=ghostty; anything else (Terminal, tmux, an editor, iTerm2, none) gets Terminal.
case ${D}{TERM_PROGRAM-} in ghostty) WINDOW_APP=Ghostty ;; *) WINDOW_APP=Terminal ;; esac
`,
  functions:String.raw`# An app that is not running yet (Terminal, when ./workflow runs elsewhere) starts with the environment of
# the open command, and every window it opens later inherits that. Only the basics go along, so the markers
# of an agent session the user may have started ./workflow from never reach the agent windows.
open_terminal(){
  o=$(command -v open) || return 1
  env -i ${D}{PATH+"PATH=$PATH"} "$o" -a "$WINDOW_APP" "$1"
}
`,
  fileNote:'# .workflow/runtime/start/<X>.command, written fresh (no quarantine attribute) for Terminal or Ghostty.\n',
  pathNote:String.raw`  # Terminal and Ghostty start the window from their own environment, not this one: the PATH the CLI was
  # found with goes along, so an npm-installed CLI (a script that looks up its interpreter with env) finds it.
`,
  runNote:String.raw`  # Terminal and Ghostty type the file and "; exit" into a login shell. The CLI runs as a child (Ctrl+C reaches
  # it, the empty handler keeps this script). Status 0 (/exit, /quit) ends the script, so the window closes the
  # way the app closes it (Terminal by its profile, Ghostty after a key); any other status prints a fixed notice
  # and an interactive shell takes over in the project folder. The notice names this file, which starts the
  # agent again with its ID, model and first instruction (a bare claude or codex there has none of them).
`,
  rootCheck:String.raw`# Ghostty 1.3.1 types the file it opens into the shell with every non-ASCII byte garbled, so the window finds
# no file under a folder path with Korean or other non-ASCII text (real check, 2026-10-25): such a folder
# opens in Terminal instead.
GHOSTTY_PATH=ok
if [ "$WINDOW_APP" = Ghostty ] && printf '%s' "$ROOT" | LC_ALL=C grep -q '[^ -~]'; then WINDOW_APP=Terminal GHOSTTY_PATH=non-ascii; fi
`,
  help:String.raw`    '               창은 실행한 앱에서 열립니다: Ghostty면 Ghostty, 그 밖의 앱과 tmux 안에서는 Terminal.' \
    '               폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal로 엽니다.' \
`,
  gitNote:'# /usr/bin/git without the Command Line Tools would open their install dialog.\n',
  gitCheck:String.raw`elif [ "$GIT_PATH" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; then GIT=missing
`,
  gitInstall:'xcode-select --install 로 설치할 수 있습니다',
  open:String.raw`if [ "$GHOSTTY_PATH" = non-ascii ]; then
  say '- 창: 폴더 경로에 한글 등 ASCII 밖 글자가 있어 Ghostty 대신 Terminal 창으로 엽니다(Ghostty가 이런 경로의 파일을 실행하지 못합니다).'
elif [ "$WINDOW_APP" = Ghostty ]; then
  say '- 창: Ghostty가 담당 창마다 "Allow Ghostty to execute …?"를 물으면 Allow를 누르세요.'
fi
opened= failed=
for id in $AGENTS; do
  f=$ROOT/.workflow/runtime/start/$id.command
  if open_terminal "$f"; then opened="$opened $id"
  else
    failed="$failed $id"; quote "$f"
    warn "$id 담당 창을 열지 못했습니다. 새 터미널 창에서 다음 명령을 실행하세요:" "  $Q"
  fi
done
`,
};
/** What only the Linux launcher does: there is no open(1) and no one terminal app, so it looks for the app ./workflow
 * runs in, asks that app for a window in its own way and waits until the window script says it runs. */
const LINUX={
  uname:'Linux',ext:'sh',rmMore:' ".workflow/runtime/start/$1.opened"',
  forget:`# Every variable of this script, before the first one is set. The windows inherit this environment: one that the user
# exported under the same name (MODEL, say) would reach the CLIs with the value it gets here.
unset AGENTS CLAUDE_PATH CLI CLIS CODEX_PATH CONTEXT CR ENV_VARS FILES GIT GIT_PATH ID_FLAG ID_TEXT L1 L2 L3 L4 MARKER MODE
unset MODEL OS_NAME P PICK Q ROOT SETUP SETUP_PROMPT T WINDOW_APP WINDOW_PROMPT absent answer arg c candidate d dir f failed
unset id label lost n name opened path_line pid rest run stat title title_env tries workflow_file
`,
  get other(){return {uname:MACOS.uname,label:OS_LABELS.macos};},
  top:'',
  functions:String.raw`# Sets T to the command of the terminal app with this process or command name if it is installed, or to nothing.
known_terminal(){
  case $1 in
    gnome-terminal*) T=gnome-terminal ;;
    ptyxis*) T=ptyxis ;;
    xfce4-terminal*) T=xfce4-terminal ;;
    mate-terminal*) T=mate-terminal ;;
    tilix*) T=tilix ;;
    wezterm*|open-wezterm-here) T=wezterm ;;
    xdg-terminal-exec|kgx|konsole|lxterminal|terminator|qterminal|cosmic-term|velocitty|ghostty|kitty|alacritty|foot|xterm) T=$1 ;;
    # On Debian and Ubuntu a link to one app or its wrapper. A known app is asked in its own way: some break the
    # command when they are started through the link.
    x-terminal-emul*)
      T=$(readlink -f "$(command -v x-terminal-emulator)" 2>/dev/null); T=${D}{T##*/}
      case $T in x-terminal-emul*) T= ;; *) known_terminal "$T" ;; esac
      if [ -z "$T" ]; then T=x-terminal-emulator; fi ;;
    *) T= ;;
  esac
  if [ -n "$T" ] && ! command -v "$T" >/dev/null 2>&1; then T=; fi
}
# Sets WINDOW_APP. The windows open in the app ./workflow runs in: the first known terminal above this process
# (variables would not tell, they stay set in every app started from a terminal). Inside tmux, an editor or an
# app not listed here it is the system's default terminal, then any known one. Without a screen (SSH) it is none.
find_terminal(){
  WINDOW_APP=none
  if [ -z "${D}{DISPLAY-}${D}{WAYLAND_DISPLAY-}" ]; then return; fi
  pid=$$ n=0
  while [ "$n" -lt 50 ]; do
    n=$((n+1))
    case $pid in ''|0|1|*[!0-9]*) break ;; esac
    { IFS= read -r stat < "/proc/$pid/stat"; } 2>/dev/null || break
    # "<pid> (<name>) <state> <parent> ...": the name has 15 characters at most and may hold spaces and brackets.
    name=${D}{stat#*\(}; known_terminal "${D}{name%\)*}"
    if [ -n "$T" ]; then WINDOW_APP=$T; return; fi
    stat=${D}{stat##*\) }; stat=${D}{stat#* }; pid=${D}{stat%% *}
  done
  for name in xdg-terminal-exec x-terminal-emulator ptyxis gnome-terminal kgx konsole xfce4-terminal mate-terminal lxterminal qterminal cosmic-term velocitty tilix terminator ghostty kitty alacritty foot wezterm xterm; do
    known_terminal "$name"
    if [ -n "$T" ]; then WINDOW_APP=$T; return; fi
  done
}
# Asks WINDOW_APP for the window of agent $1. Detached with setsid -f: some apps run until the window closes, and
# "&" would make the window ignore Ctrl+C. The status says nothing about the window; window_opened does.
# An app that can run as a process of its own does: handed to one that is already running, the window gets the
# environment of that one, and some apps then drop or split the command (read in their sources).
open_terminal(){
  title="Workflow $1" workflow_file="$ROOT/.workflow/runtime/start/$1.sh"
  quote "$workflow_file"; set -- /bin/sh "$workflow_file"
  case $WINDOW_APP in
    gnome-terminal) set -- --window -- "$@" ;;
    velocitty) set -- --new-window -- "$@" ;;
    # These replace $NAME (konsole: capitals only, qterminal: any) or ${D}{NAME} and $$ (ptyxis, through systemd) in the
    # arguments, so the file goes along in a variable. qterminal puts it in itself; before 1.0 it splits at spaces. It
    # replaces $NAME in its folder too, and runs nothing in one that does not exist: it starts in /.
    konsole) export workflow_file; set -- --separate -e /bin/sh -c 'exec /bin/sh "$workflow_file"' ;;
    ptyxis) export workflow_file; set -- -- /bin/sh -c 'exec /bin/sh "$workflow_file"' ;;
    qterminal) export workflow_file; set -- -w / -e /bin/sh '$workflow_file' ;;
    # One string that the app splits as a shell does: the only form Console 42 knows, and tilix joins several
    # arguments without quoting them.
    kgx) set -- -e "/bin/sh $Q" ;;
    tilix) set -- --new-process -e "/bin/sh $Q" ;;
    xfce4-terminal) set -- --disable-server -x "$@" ;;
    mate-terminal) set -- --disable-factory -x "$@" ;;
    lxterminal) set -- --no-remote -e "$@" ;;
    terminator) set -- -u -x "$@" ;;
    # Before 0.33 a startup_session in kitty.conf replaces the program.
    kitty) set -- -o startup_session=none "$@" ;;
    wezterm) set -- start --always-new-process -- "$@" ;;
    # The window script sets the title too, but some window managers miss a change this early (real check).
    xterm) set -- -T "$title" -e "$@" ;;
    xdg-terminal-exec|foot) ;;
    *) set -- -e "$@" ;;
  esac
  # What tmux, screen, an editor or a gnome-terminal tab set for their own terminal does not go along.
  (clean_env; unset TMUX TMUX_PANE STY TERM_PROGRAM TERM_PROGRAM_VERSION GNOME_TERMINAL_SCREEN GNOME_TERMINAL_SERVICE
    exec setsid -f "$WINDOW_APP" "$@") </dev/null >/dev/null 2>&1
}
# Waits up to 15 seconds for the mark that the window script of agent $1 leaves as soon as it runs.
window_opened(){
  n=0
  while [ ! -e ".workflow/runtime/start/$1.opened" ]; do
    n=$((n+1))
    if [ "$n" -gt 75 ]; then return 1; fi
    sleep 0.2 || return 1
  done
}
`,
  fileNote:'# .workflow/runtime/start/<X>.sh, the script of one agent window.\n',
  pathNote:String.raw`  # A terminal app that is already running starts the window from its own environment, not this one: the PATH the
  # CLI was found with goes along, so an npm-installed CLI (a script that looks up its interpreter with env) finds it.
`,
  shellLine:String.raw`  # The user's own shell too: foot sets SHELL to /bin/sh, and xterm may drop it. workflow_file is from open_terminal.
  if [ -n "${D}{SHELL-}" ]; then quote "$SHELL"; path_line="$path_line; SHELL=$Q; export SHELL"; fi
  path_line="$path_line; unset workflow_file"
`,
  windowSign:String.raw`    "{ printf '' > .workflow/runtime/start/$1.opened; } 2>/dev/null" \
`,
  runNote:String.raw`  # The CLI runs as a child (Ctrl+C reaches it, the empty handler keeps this script). Status 0 (/exit, /quit) ends
  # the script, so the window closes the way its app closes it; any other status prints a fixed notice and an
  # interactive shell takes over in the project folder. The notice names this file, which starts the agent again
  # with its ID, model and first instruction (a bare claude or codex there has none of them).
`,
  rootCheck:'',
  help:String.raw`    '               창은 ./workflow를 실행한 터미널 앱에서 열립니다. 모르는 앱이나 tmux 안이면 시스템의 기본 터미널에서 엽니다.' \
    '               창을 열 수 없으면(SSH 등) 담당마다 실행할 명령을 보여 줍니다.' \
`,
  gitNote:'',gitCheck:'',gitInstall:'배포판의 패키지 관리자로 설치할 수 있습니다',
  find:'find_terminal\n',
  open:String.raw`if [ "$WINDOW_APP" != none ]; then say "- 창: 터미널 앱 ${D}{WINDOW_APP}에서 엽니다."
elif [ -z "${D}{DISPLAY-}${D}{WAYLAND_DISPLAY-}" ]; then warn '- 창: 화면이 없는 세션(SSH 등)이라 담당 창을 열 수 없습니다.'
else warn '- 창: 담당 창을 열 터미널 앱을 찾지 못했습니다.'
fi
# One after another. When one does not open, the others would not either: their commands are shown instead.
opened= failed=
for id in $AGENTS; do
  if [ "$WINDOW_APP" != none ] && [ -z "$failed" ] && open_terminal "$id" && window_opened "$id"; then opened="$opened $id"
  else failed="$failed $id"; fi
done
if [ -n "$failed" ]; then
  if [ "$WINDOW_APP" != none ]; then warn "- 창: 열린 것을 확인하지 못한 담당:$failed (이미 창이 보이는 담당은 아래에서 빼세요)"; fi
  warn '담당마다 새 터미널 창이나 탭을 열고 그 담당의 명령을 실행하세요:'
  for id in $failed; do quote "$ROOT/.workflow/runtime/start/$id.sh"; warn "  sh $Q"; done
fi
`,
};
function checked(spec){
  const agents=spec?.agents;
  const ok=['macos','linux'].includes(spec?.os)&&spec.contextMarker===CONTEXT_MARKER&&Array.isArray(agents)&&agents.length>=1&&agents.length<=4&&spec.hasMenu===(agents.length>1)
    &&agents.every((agent,index)=>agent?.id===AGENT_IDS[index]&&CLI_CHOICES.includes(agent.cli)&&(agent.model===null||typeof agent.model==='string'&&MODEL_PATTERN.test(agent.model))
      &&identity(agent.cli,agent.identityArgs)&&isSafePrompt(agent.windowPrompt)&&docs(agent.documents?.window)
      &&(agents.length>1?isSafePrompt(agent.setupPrompt)&&docs(agent.documents.setup):agent.setupPrompt===null&&agent.documents.setup===null));
  if(!ok)throw new Error('Invalid stage-1 launcher spec.');
  const files=['AGENTS.md',...new Set(agents.flatMap(agent=>[...agent.documents.window,...(agent.documents.setup??[])]).map(item=>'.workflow/'+item))];
  if(spec.hasMenu)files.push('.workflow/start/menu.txt');
  return {agents,multi:spec.hasMenu,files,clis:[...new Set(agents.map(agent=>agent.cli))]};
}

/** The macOS or Linux `workflow`: cd to its folder, arguments, OS, required files, CLIs, Git, project
 * context (setup session in this terminal), then one window per agent. MACOS and LINUX hold what differs:
 * finding the terminal app, opening a window in it and the texts around that. */
export function posixLauncher(spec){
  const {agents,multi,files,clis}=checked(spec),ids=agents.map(agent=>agent.id),claude=clis.includes('claude');
  const label=OS_LABELS[spec.os],os=spec.os==='macos'?MACOS:LINUX;
  const loads=agents.map(agent=>`    ${agent.id}) CLI=${agent.cli} MODEL=${sq(agent.model??'')} ID_FLAG=${sq(agent.identityArgs[0])} ID_TEXT=${sq(agent.identityArgs[1])} WINDOW_PROMPT=${sq(agent.windowPrompt)}${multi?' SETUP_PROMPT='+sq(agent.setupPrompt):''} ;;`).join('\n');
  const picks=agents.map((agent,index)=>`      ${index?'':"''|"}${index+1}|${agent.id}|${agent.id.toLowerCase()}) PICK=${agent.id} ;;`).join('\n');
  const setup=multi?String.raw`
# Two to four agents: the chosen agent writes PROJECT_CONTEXT.md in this terminal first.
setup_context(){
  say '' '프로젝트 설명(.workflow/PROJECT_CONTEXT.md)이 비어 있습니다.' '누구와 정리할까요? 고른 담당이 이 터미널에서 질문하고 설명을 씁니다.'
  L1= L2= L3= L4=
  { IFS= read -r L1; IFS= read -r L2; IFS= read -r L3; IFS= read -r L4; } < .workflow/start/menu.txt
  n=0
  for id in $AGENTS; do
    n=$((n+1))
    case $n in 1) label=$L1 ;; 2) label=$L2 ;; 3) label=$L3 ;; *) label=$L4 ;; esac
    label=${D}{label%"$CR"}
    if [ -z "$label" ]; then load_agent "$id"; label="$id ($CLI)"; fi
    say "  $n) $label"
  done
  tries=0 PICK=
  while [ -z "$PICK" ]; do
    if [ "$tries" -ge 3 ]; then warn '정리할 담당을 고르지 않아 멈춥니다. 창은 열지 않았습니다.'; exit 1; fi
    printf '%s' '번호를 고르세요 [Enter=1]: '
    if ! read -r answer; then say ''; warn '정리할 담당을 고르지 않아 멈춥니다. 창은 열지 않았습니다.'; exit 1; fi
    case $answer in
${picks}
      *) tries=$((tries+1)); say '1~${agents.length} 중에서 번호를 고르세요.' ;;
    esac
  done
  load_agent "$PICK"; cli_path "$CLI"
  say '' "$PICK 담당과 프로젝트 설명을 정리합니다. 끝나면 CLI를 종료하세요(Claude Code는 /exit, Codex는 /quit). 그다음 담당 창들이 열립니다." \
    "${TRUST_HINT}" ''
  set -- "$SETUP_PROMPT"
  if [ -n "$MODEL" ]; then set -- --model "$MODEL" "$@"; fi
  set -- "$ID_FLAG" "$ID_TEXT" "$@"
  # An empty handler (not an ignore) keeps this script alive on Ctrl+C; the CLI still gets SIGINT.
  trap ':' INT
  (clean_env; exec "$P" "$@")
  trap - INT
  say ''
  if context_empty; then
    ask_yes_no '프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N] ' n || {
      warn '창을 열지 않았습니다. ./workflow 를 다시 실행하면 정리할 담당을 다시 고를 수 있습니다.'; exit 1; }
  else
    say '- 프로젝트 설명: 정리되었습니다.'
  fi
}
`:'';
  const contextPlan=multi?String.raw`if [ "$CONTEXT" = empty ]; then
  if [ -t 0 ]; then SETUP=ask; else SETUP=skip; fi
fi`:'# One agent: it sets up the project context itself when its window starts.';
  const contextStep=multi?String.raw`case $CONTEXT/$SETUP in
  empty/ask) setup_context ;;
  empty/*) say '- 프로젝트 설명: 비어 있습니다. 대화형 터미널이 아니라 정리 단계를 건너뜁니다(담당 창에서 안내합니다).' ;;
  *) say '- 프로젝트 설명: 작성되어 있습니다.' ;;
esac`:String.raw`if [ "$CONTEXT" = empty ]; then say '- 프로젝트 설명: 비어 있습니다. A 담당이 창에서 시작하자마자 함께 정리합니다.'
else say '- 프로젝트 설명: 작성되어 있습니다.'; fi`;
  return String.raw`#!/bin/sh
# Workflow Studio launcher for ${label}, generated by the web page (docs/STAGE1_DESIGN.md 6).
# It holds validated tokens only; role names are read from .workflow/start/menu.txt.
# Started as "zsh workflow", zsh splits $FILES and the other word lists only when it emulates sh.
if [ -n "${D}{ZSH_VERSION-}" ]; then emulate sh; fi
${os.forget}IFS=$(printf ' \t\nx'); IFS=${D}{IFS%x}
CR=$(printf '\r')
unset CDPATH
MARKER=${sq(CONTEXT_MARKER)}
AGENTS='${ids.join(' ')}'
CLIS='${clis.join(' ')}'
FILES='${files.join(' ')}'
ENV_VARS='${POSIX_ENV_VARS.join(' ')}'
${os.top}
load_agent(){
  case $1 in
${loads}
  esac
}
say(){ printf '%s\n' "$@"; }
warn(){ printf '%s\n' "$@" >&2; }
# Sets Q to $1 in POSIX single quotes, without external commands.
quote(){
  Q= rest=$1
  while :; do
    case $rest in
      *\'*) Q=$Q${D}{rest%%\'*}\'\\\'\'; rest=${D}{rest#*\'} ;;
      *) break ;;
    esac
  done
  Q=\'$Q$rest\'
}
cli_path(){ if [ "$1" = claude ]; then P=$CLAUDE_PATH; else P=$CODEX_PATH; fi; }
find_cli(){
  P=$(command -v "$1" 2>/dev/null) || P=
  case $P in /*) ;; */*) P=$ROOT/$P ;; *) P= ;; esac
  if [ -n "$P" ] && { [ ! -f "$P" ] || [ ! -x "$P" ]; }; then P=; fi
  # Claude Code installs outside PATH: the native installer, then the older local install (often only a shell alias).
  if [ -z "$P" ] && [ "$1" = claude ]; then
    for candidate in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude"; do
      if [ -f "$candidate" ] && [ -x "$candidate" ]; then P=$candidate; break; fi
    done
  fi
}
# A repository is a .git in the project folder or above it (no git call, same as --dry-run).
in_repo(){
  d=$ROOT
  while :; do
    if [ -e "$d/.git" ]; then return 0; fi
    case $d in /|'') return 1 ;; esac
    d=${D}{d%/*}; d=${D}{d:-/}
  done
}
# The marker anywhere in the file means empty, the same rule as launch.ps1 and the page.
context_empty(){ grep -Fq -e "$MARKER" .workflow/PROJECT_CONTEXT.md 2>/dev/null; }
${os.functions}clean_env(){
  unset $ENV_VARS
  if [ "$TERM" = dumb ]; then unset TERM; fi
  if [ "${D}{GIT_EDITOR-}" = true ]; then unset GIT_EDITOR; fi
}
# $1 question, $2 answer for Enter (y|n). Returns 0 yes, 1 no, 2 no answer (EOF or three bad answers).
ask_yes_no(){
  tries=0
  while [ "$tries" -lt 3 ]; do
    printf '%s' "$1"
    if ! read -r answer; then say ''; return 2; fi
    case $answer in
      '') if [ "$2" = y ]; then return 0; fi; return 1 ;;
      [Yy]|[Yy][Ee][Ss]|예|네) return 0 ;;
      [Nn]|[Nn][Oo]|아니요|아니오) return 1 ;;
    esac
    tries=$((tries+1))
    say 'y 또는 n으로 답하세요.'
  done
  return 2
}
${os.fileNote}write_command(){
  load_agent "$1"; cli_path "$CLI"
  quote "$P"; run=$Q
  # The agent ID as the CLI's own instructions too, so /clear, /new and compaction keep it.
  quote "$ID_FLAG"; run="$run $Q"; quote "$ID_TEXT"; run="$run $Q"
  if [ -n "$MODEL" ]; then quote "$MODEL"; run="$run --model $Q"; fi
  quote "$WINDOW_PROMPT"; run="$run $Q"
${os.pathNote}  quote "$PATH"; path_line="PATH=$Q; export PATH"
${os.shellLine}  # Claude Code rewrites the window title unless this is set; with it the window keeps 'Workflow <X>'.
  if [ "$CLI" = claude ]; then title_env='CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1; export CLAUDE_CODE_DISABLE_TERMINAL_TITLE'
  else title_env='# Codex: the window title is set above.'; fi
  f=.workflow/runtime/start/$1.${os.ext}
  rm -f "$f"${os.rmMore} || return 1
${os.runNote}  (umask 077 && printf '%s\n' '#!/bin/sh' \
    "# Workflow Studio: agent $1 window. ./workflow rewrites this file on every run." \
    'case $0 in */*) d=${D}{0%/*} ;; *) d=. ;; esac' \
    'unset CDPATH' \
    'cd -- "$d/../../.." || exit 1' \
    "[ -f .workflow/agents/$1.md ] || { printf '%s\\n' '프로젝트 폴더를 찾지 못했습니다. 프로젝트 폴더에서 ./workflow 를 다시 실행하세요.' >&2; exit 1; }" \
${os.windowSign}    "unset $ENV_VARS" \
    'if [ "$TERM" = dumb ]; then unset TERM; fi' \
    'if [ "${D}{GIT_EDITOR-}" = true ]; then unset GIT_EDITOR; fi' \
    "$path_line" \
    "printf '\\033]0;%s\\007' 'Workflow $1'" \
    "$title_env" \
    "trap ':' INT" \
    "$run" \
    's=$?' \
    'if [ "$s" -eq 0 ]; then exit 0; fi' \
    "printf '%s\\n' '' \"CLI가 끝났습니다(종료 코드 \$s). 이 담당을 다시 시작하려면 $f 를, 창을 끝내려면 exit 를 입력하세요.\"" \
    'exec "${D}{SHELL:-/bin/sh}" -i' > "$f") || return 1
  chmod 700 "$f"
}
${setup}
case $0 in */*) dir=${D}{0%/*} ;; *) dir=. ;; esac
cd -P -- "${D}{dir:-/}" || exit 1
ROOT=$(pwd -P && printf x) || exit 1
ROOT=${D}{ROOT%?x}
${os.rootCheck}
MODE=run
for arg in "$@"; do
  case $arg in
    --dry-run) if [ "$MODE" != help ]; then MODE=dry; fi ;;
    --help) MODE=help ;;
    *) warn "알 수 없는 옵션입니다: $arg" '사용법: ./workflow [--dry-run] [--help]'; exit 2 ;;
  esac
done
if [ "$MODE" = help ]; then
  say '사용법: ./workflow [--dry-run] [--help]' '' \
    '  (옵션 없음)  OS·CLI·Git·프로젝트 설명을 확인한 뒤 담당마다 새 창을 엽니다.' \
${os.help}    '  --dry-run    파일을 쓰거나 Git·CLI·창을 실행하지 않고 판단 결과만 key=value 줄로 보여 줍니다.' \
    '  --help       이 도움말을 보여 줍니다.' '' \
    '자세한 안내는 README-workflow.md에 있습니다.'
  exit 0
fi

OS_NAME=$(uname -s 2>/dev/null) || OS_NAME=
case $OS_NAME in
  ${os.uname}) ;;
  MINGW*|MSYS*|CYGWIN*) warn '이 ZIP은 ${label}용입니다. 웹에서 Windows를 골라 다시 받으세요.'; exit 1 ;;
  ${os.other.uname}) warn '이 ZIP은 ${label}용입니다. 웹에서 ${os.other.label}를 골라 다시 받으세요.'; exit 1 ;;
  *) warn "이 ZIP은 ${label}용입니다. 이 OS(${D}{OS_NAME:-알 수 없음})에서는 실행할 수 없습니다."; exit 1 ;;
esac

lost=
for f in $FILES; do
  if [ ! -f "$f" ]; then lost="$lost $f"; fi
done
if [ -n "$lost" ]; then
  for f in $lost; do warn "필요한 파일이 없습니다: $f"; done
  warn 'ZIP을 다시 풀고 그 폴더에서 실행하세요. 창은 열지 않았습니다.'
  exit 1
fi

CLAUDE_PATH= CODEX_PATH= absent=
for c in $CLIS; do
  find_cli "$c"
  if [ "$c" = claude ]; then CLAUDE_PATH=$P; else CODEX_PATH=$P; fi
  if [ -z "$P" ]; then absent="$absent $c"; fi
done
if [ "$MODE" = dry ]; then
  say mode=dry-run os=${spec.os} "root=$ROOT" "agents=$AGENTS"
  for id in $AGENTS; do load_agent "$id"; say "cli.$id=$CLI" "model.$id=$MODEL"; done
  for c in $CLIS; do cli_path "$c"; say "path.$c=$P"; done
else
  say 'Workflow Studio (${label}) — 담당 ${agents.length}명: ${ids.join(', ')}'
  for c in $CLIS; do cli_path "$c"; if [ -n "$P" ]; then say "- CLI $c: $P"; fi; done
fi
if [ -n "$absent" ]; then
  for c in $absent; do
    if [ "$c" = claude ]; then warn 'Claude Code(claude)를 찾지 못했습니다.'; else warn 'Codex(codex)를 찾지 못했습니다.'; fi
  done
  warn '설치하고 로그인한 뒤 새 터미널 창에서 다시 ./workflow 를 실행하세요. 창은 열지 않았습니다.'
  exit 1
fi

${os.gitNote}GIT_PATH=$(command -v git 2>/dev/null) || GIT_PATH=
if [ -z "$GIT_PATH" ]; then GIT=missing
${os.gitCheck}elif in_repo; then GIT=repo
elif [ -e .workflow/runtime/state/git-init-declined ]; then GIT=declined
else GIT=not-repo
fi
if context_empty; then CONTEXT=empty; else CONTEXT=filled; fi
SETUP=none
${contextPlan}
${os.find}if [ "$MODE" = dry ]; then
  say "git=$GIT" "context=$CONTEXT" "setup=$SETUP" "terminal=$WINDOW_APP"
  for id in $AGENTS; do say "window.$id=.workflow/runtime/start/$id.${os.ext}"; done
  exit 0
fi

# The windows step writes here; a folder that cannot take it stops now, before Git and the setup session.
if ! mkdir -p .workflow/runtime/start || [ ! -w .workflow/runtime/start ]; then
  warn '.workflow/runtime/start 폴더를 만들거나 쓸 수 없습니다. 프로젝트 폴더에 쓸 수 있는지 확인하세요. 창은 열지 않았습니다.'; exit 1
fi

case $GIT in
  missing) say '- Git: 찾지 못해 저장소 확인을 건너뜁니다(${os.gitInstall}).' ;;
  repo) say '- Git: 이미 Git 저장소입니다.' ;;
  declined) say '- Git: 저장소로 만들지 않기로 했습니다(다시 묻지 않습니다).' ;;
  *)
    if [ -t 0 ]; then
      ask_yes_no 'Git 저장소로 만들까요? (git init) [Y/n] ' y
      case $? in
        0) if git init -q; then say '- Git: 저장소를 만들었습니다.'; else warn '- Git: git init에 실패했습니다. 저장소 없이 계속합니다.'; fi ;;
        # printf, not ':': a failed redirection on a special built-in would end the whole script in dash.
        1) if mkdir -p .workflow/runtime/state && { printf '' > .workflow/runtime/state/git-init-declined; } 2>/dev/null; then
             say '- Git: 저장소로 만들지 않습니다. 다음부터 묻지 않습니다(나중에 git init 으로 만들 수 있습니다).'
           else warn '- Git: 거절을 기록하지 못했습니다. 다음에 다시 묻습니다.'; fi ;;
        *) say '- Git: 답이 없어 이번에는 건너뜁니다.' ;;
      esac
    else
      say '- Git: 대화형 터미널이 아니라 저장소 만들기를 묻지 않고 건너뜁니다.'
    fi ;;
esac

${contextStep}

for id in $AGENTS; do
  if ! write_command "$id"; then warn "창 실행 파일을 쓰지 못했습니다: .workflow/runtime/start/$id.${os.ext}" '창은 열지 않았습니다.'; exit 1; fi
done
${os.open}if [ -n "$opened" ]; then
  say '' "담당 창을 열었습니다:$opened" '각 창에서 담당이 자기 문서를 읽고 이해한 역할을 짧게 요약한 뒤 요청을 기다립니다.'${multi?String.raw` \
    '담당끼리 넘길 내용은 받을 담당의 창에 직접 옮겨 주세요.'`:''} \
    '모델은 각 CLI 안에서 /model 로 바꿀 수 있습니다. ./workflow 를 다시 실행하면 창이 새로 열립니다.'${claude?String.raw` \
    "${TRUST_HINT}"`:''}
fi
if [ -n "$failed" ]; then exit 1; fi
exit 0
`;
}

/** `workflow` in the Windows ZIP: Git Bash hands over to workflow.cmd; macOS and Linux are told which ZIP to choose. */
export function posixWindowsStub(){
  return String.raw`#!/bin/sh
# Workflow Studio, Windows ZIP: in Git Bash this runs workflow.cmd; elsewhere it explains the ZIP is for Windows.
case $(uname -s 2>/dev/null) in
  MINGW*|MSYS*|CYGWIN*)
    case $0 in */*) dir=${D}{0%/*} ;; *) dir=. ;; esac
    unset CDPATH
    cd -- "${D}{dir:-/}" || exit 1
    exec cmd.exe //c workflow.cmd "$@" ;;
  Linux) printf '%s\n' '이 ZIP은 Windows용입니다. 웹에서 Linux를 골라 다시 받으세요.' >&2 ;;
  *) printf '%s\n' '이 ZIP은 Windows용입니다. 웹에서 macOS를 골라 다시 받으세요.' >&2 ;;
esac
exit 1
`;
}
