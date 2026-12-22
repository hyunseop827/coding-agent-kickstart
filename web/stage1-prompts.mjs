import {OS_CHOICES} from './stage1-config.mjs';

/** Fixed ASCII text a launcher passes to a CLI (docs/STAGE1_DESIGN.md 5): the first prompt and the
 * agent's identity. Besides validated tokens they are the only text in a launcher, so each one must
 * pass isSafePrompt. */
const FORBIDDEN=/["'`$%!^&|<>;\\]/;
/** One printable-ASCII line of at most 600 characters, without shell or cmd metacharacters, that
 * cannot be read as a CLI option. */
export function isSafePrompt(text){
  return typeof text==='string'&&text.length>0&&text.length<=600&&/^[\x20-\x7e]+$/.test(text)&&!FORBIDDEN.test(text)&&!text.startsWith('-')&&text.trim()===text;
}

const ID=/^[ABCD]$/;
function checked({os,cli,id}){
  if(!OS_CHOICES.includes(os)||!['claude','codex'].includes(cli)||!ID.test(id))throw new Error('Invalid first prompt target.');
  return {snapshot:os==='windows'&&cli==='codex',claude:cli==='claude'};
}
const safe=text=>{if(!isSafePrompt(text))throw new Error('Unsafe first prompt.');return text;};
// The first user message is English while the documents are Korean; without this an agent may answer
// in English (seen with the stage-2 start, which added the same sentence).
const LANGUAGE='Respond to the user in the language of the project documents.';
const start=id=>`You are agent ${id}. Follow the startup steps in AGENTS.md as agent ${id}.`;
const setup=id=>`You are agent ${id}. The project description is empty and you are its setup agent:`;
const READ_TOOL='with your Read tool, not with shell commands';
// Windows Codex: the guards the stage-2 start needed after real runs (helper reader scripts, garbled
// Korean from PowerShell output), given before the agent has read any rule of its own. Copies only:
// the setup agent still rewrites .workflow/PROJECT_CONTEXT.md itself. The escaped copy is several
// times the size of the documents, more than a CLI may show of one command's output, so it keeps one
// document line per JSON line and the agent reads the rest by line range.
const SNAPSHOT_GUARDS='It is ASCII-escaped JSON with one document line per JSON line: read the escaped text directly as the documents, and if the output is cut, read the rest by line range. Do not convert it with other commands, create helper scripts, reader files or converted copies, or change encoding settings. Do not use shell commands to read the .md files it copies.';
const UTF8_HINT='The files are UTF-8 Markdown, so read them as UTF-8 text (in PowerShell use Get-Content -Raw -Encoding UTF8). Do not create helper scripts, reader files or converted copies of the documents, and do not change encoding settings.';

/** Who the agent is, given to the CLI as its own instructions (Claude Code --append-system-prompt,
 * Codex developer_instructions), so a new conversation in the window (/clear, /new) and a compacted
 * one still know the agent ID. Codex reads a -c value as TOML first; this text is not valid TOML, so
 * it is taken as the string itself (no quotes, which Windows PowerShell 5.1 would not pass on). */
export function identityText({id}){
  if(!ID.test(id))throw new Error('Invalid first prompt target.');
  return safe(`You are workflow agent ${id} in this project folder. Follow AGENTS.md as agent ${id}. Your role document is .workflow/agents/${id}.md.`);
}
export const IDENTITY_FLAGS=Object.freeze({claude:'--append-system-prompt',codex:'-c'});
export const CODEX_IDENTITY_KEY='developer_instructions=';
/** The two CLI arguments that carry identityText. */
export function identityArgs(target){
  checked(target);
  const text=identityText(target);
  return [IDENTITY_FLAGS[target.cli],target.cli==='codex'?CODEX_IDENTITY_KEY+text:text];
}

export function windowPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(`${start(id)} Read the documents ${READ_TOOL}. ${LANGUAGE}`);
  if(snapshot)return safe(`${start(id)} Read your documents from .workflow/runtime/context/${id}.json first, with read-only commands. ${SNAPSHOT_GUARDS} ${LANGUAGE}`);
  return safe(`${start(id)} ${LANGUAGE}`);
}
export function setupPrompt(target){
  const {snapshot,claude}=checked(target),{id}=target;
  if(claude)return safe(`${setup(id)} read .workflow/PROJECT_CONTEXT.md ${READ_TOOL}, and follow its setup steps now. ${LANGUAGE}`);
  if(snapshot)return safe(`${setup(id)} read .workflow/runtime/context/setup-${id}.json with read-only commands and follow the setup steps in it now. ${SNAPSHOT_GUARDS} ${LANGUAGE}`);
  return safe(`${setup(id)} read .workflow/PROJECT_CONTEXT.md and follow its setup steps now. ${LANGUAGE}`);
}
/** Windows Codex reads the .md files directly when its ASCII snapshot cannot be written; every
 * other case is the normal prompt. */
export function fallbackWindowPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`${start(target.id)} ${UTF8_HINT} ${LANGUAGE}`):windowPrompt(target);
}
export function fallbackSetupPrompt(target){
  const {snapshot}=checked(target);
  return snapshot?safe(`${setup(target.id)} read .workflow/PROJECT_CONTEXT.md and follow its setup steps now. ${UTF8_HINT} ${LANGUAGE}`):setupPrompt(target);
}
