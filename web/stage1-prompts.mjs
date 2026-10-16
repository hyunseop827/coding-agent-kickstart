/** Fixed ASCII first prompts (docs/STAGE1_DESIGN.md 5). They are the only text a launcher passes
 * to a CLI besides validated tokens, so each one must pass isSafePrompt. */
const FORBIDDEN=/["'`$%!^&|<>;\\]/;
/** One printable-ASCII line of at most 600 characters, without shell or cmd metacharacters, that
 * cannot be read as a CLI option. */
export function isSafePrompt(text){
  return typeof text==='string'&&text.length>0&&text.length<=600&&/^[\x20-\x7e]+$/.test(text)&&!FORBIDDEN.test(text)&&!text.startsWith('-')&&text.trim()===text;
}

const ID=/^[ABC]$/;
function checked({os,cli,id}){
  if(!['macos','windows'].includes(os)||!['claude','codex'].includes(cli)||!ID.test(id))throw new Error('Invalid first prompt target.');
  return {snapshot:os==='windows'&&cli==='codex',claude:cli==='claude'};
}
const safe=text=>{if(!isSafePrompt(text))throw new Error('Unsafe first prompt.');return text;};
// The first user message is English while the documents are Korean; without this an agent may answer
// in English (seen with the stage-2 start, which added the same sentence).
const LANGUAGE='Respond to the user in the language of the project documents.';
const readTool=file=>`Use your Read tool to read ${file} and follow its instructions. Read the files it lists with the Read tool, not with shell commands. ${LANGUAGE}`;
// Windows Codex: the guards the stage-2 start needed after real runs (helper reader scripts, garbled
// Korean from PowerShell output), given before the agent has read any rule of its own. Copies only:
// the setup session and a single agent still rewrite .workflow/PROJECT_CONTEXT.md. The escaped copy
// is several times the size of the documents, more than a CLI may show of one command's output, so
// it keeps one document line per JSON line and the agent reads the rest by line range.
const snapshotPrompt=(file,what)=>`Read ${file} first, with read-only commands. It is ASCII-escaped JSON that holds ${what} document and the documents it lists, split into lines: read the escaped text directly as those documents and follow the ${what==='your START'?'START':'CONTEXT-SETUP'} document. If the output is cut, read the rest by line range. Do not convert it with other commands, create helper scripts, temporary reader files or converted copies of the documents, or change encoding settings. Do not read the Korean .md files with shell commands. ${LANGUAGE}`;
const UTF8_HINT='The files are UTF-8 Markdown, so read them as UTF-8 text (in PowerShell use Get-Content -Raw -Encoding UTF8). Do not create helper scripts, reader files or converted copies of the documents, and do not change encoding settings.';

export function windowPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(`Use your Read tool to read .workflow/START-${id}.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands. ${LANGUAGE}`);
  if(snapshot)return safe(snapshotPrompt(`.workflow/runtime/context/${id}.json`,'your START'));
  return safe(`Read .workflow/START-${id}.md and follow its startup instructions. ${LANGUAGE}`);
}
export function setupPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(readTool('.workflow/CONTEXT-SETUP.md'));
  if(snapshot)return safe(snapshotPrompt(`.workflow/runtime/context/setup-${id}.json`,'the CONTEXT-SETUP'));
  return safe(`Read .workflow/CONTEXT-SETUP.md and follow its instructions. ${LANGUAGE}`);
}
/** Windows Codex reads the .md files directly when its ASCII snapshot cannot be written; every
 * other case is the normal prompt. */
export function fallbackWindowPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`Read .workflow/START-${target.id}.md and follow its startup instructions. ${UTF8_HINT} ${LANGUAGE}`):windowPrompt(target);
}
export function fallbackSetupPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`Read .workflow/CONTEXT-SETUP.md and follow its instructions. ${UTF8_HINT} ${LANGUAGE}`):setupPrompt(target);
}
