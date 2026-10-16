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
const readTool=file=>`Use your Read tool to read ${file} and follow its instructions. Read the files it lists with the Read tool, not with shell commands.`;
const UTF8_HINT='The files are UTF-8 Markdown, so read them as UTF-8 text (in PowerShell use Get-Content -Raw -Encoding UTF8).';

export function windowPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(`Use your Read tool to read .workflow/START-${id}.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands.`);
  if(snapshot)return safe(`Read .workflow/runtime/context/${id}.json first. It is ASCII-escaped JSON that holds your START document and the documents it lists. Decode it and follow the START document. Do not read the Korean .md files with shell commands.`);
  return safe(`Read .workflow/START-${id}.md and follow its startup instructions.`);
}
export function setupPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(readTool('.workflow/CONTEXT-SETUP.md'));
  if(snapshot)return safe(`Read .workflow/runtime/context/setup-${id}.json first. It is ASCII-escaped JSON that holds the CONTEXT-SETUP document and the documents it lists. Decode it and follow the CONTEXT-SETUP document. Do not read the Korean .md files with shell commands.`);
  return safe('Read .workflow/CONTEXT-SETUP.md and follow its instructions.');
}
/** Windows Codex reads the .md files directly when its ASCII snapshot cannot be written; every
 * other case is the normal prompt. */
export function fallbackWindowPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`Read .workflow/START-${target.id}.md and follow its startup instructions. ${UTF8_HINT}`):windowPrompt(target);
}
export function fallbackSetupPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`Read .workflow/CONTEXT-SETUP.md and follow its instructions. ${UTF8_HINT}`):setupPrompt(target);
}
