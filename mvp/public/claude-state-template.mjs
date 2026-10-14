/** Read-only official Claude session state, bundled into each generated ZIP. */
export function getClaudeStateSource() {
  return String.raw`import {execFile} from 'node:child_process';
import path from 'node:path';
import {promisify} from 'node:util';
import {performance} from 'node:perf_hooks';
import {childEnvironment} from './native-codex.mjs';

// Public command: https://code.claude.com/docs/en/cli-reference (agents --json).
// Inspected official Claude 2.1.296 binary SHA256:
// 76de74f7694a5bdc03378a5f837c9e132827bf004c98c276bc4e9094ff06769a.
// printAgentsJson (chunk-1881bram, byte ~251905000) includes interactive records.
// _n (byte 214794994) serializes registry writes through pidFileWriteChain.
// UI i$e({status:Uo}) (byte 244136972) publishes the same state as idle observers.
// JSON has no turn ID or status timestamp: callers must observe initial idle,
// accepted request -> busy -> latest Stop candidate -> idle, retaining ownership.
const executeFile=promisify(execFile);
const MAX_OUTPUT=1024*1024;
const TIMEOUT_MS=5000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const messages={
  CLAUDE_STATE_UNAVAILABLE:'Cannot verify the assigned Claude session state. No stage completion was confirmed.',
  CLAUDE_STATE_ABORTED:'Claude session state verification was cancelled. No stage completion was confirmed.',
  CLAUDE_STATE_TIMEOUT:'Claude session state verification timed out. No stage completion was confirmed.'
};
function failure(code='CLAUDE_STATE_UNAVAILABLE'){const error=new Error(messages[code]);error.code=code;if(code==='CLAUDE_STATE_ABORTED')error.name='AbortError';return error;}
function checkAbort(signal){if(signal?.aborted)throw failure('CLAUDE_STATE_ABORTED');}
function validText(value){return typeof value==='string'&&value.length>0&&!/[\0\r\n]/.test(value);}
function canonical(file){const value=path.normalize(path.resolve(file));return process.platform==='win32'?value.toLowerCase():value;}
function validateBinding({root,sessionId,cliPid}){
  if(!validText(root)||!path.isAbsolute(root)||!UUID.test(sessionId||'')||!Number.isSafeInteger(cliPid)||cliPid<1)throw failure();
}
function validateCommand(command){
  if(!command||!validText(command.file)||!path.isAbsolute(command.file)||!Array.isArray(command.prefix)||command.prefix.length>1||/\.(cmd|bat)$/i.test(command.file))throw failure();
  const name=path.basename(command.file).toLowerCase();
  if(command.prefix.length===0){if(name!=='claude'&&name!=='claude.exe')throw failure();}
  else if(!['node','node.exe'].includes(name)||!validText(command.prefix[0])||!path.isAbsolute(command.prefix[0])||!/\.(?:mjs|cjs|js)$/i.test(command.prefix[0]))throw failure();
  return {file:command.file,prefix:[...command.prefix]};
}
function outputText(value){
  if(typeof value==='string'){if(Buffer.byteLength(value,'utf8')>MAX_OUTPUT)throw failure();return value;}
  if(!Buffer.isBuffer(value)||value.length>MAX_OUTPUT)throw failure();
  try{return new TextDecoder('utf-8',{fatal:true}).decode(value);}catch{throw failure();}
}
/** Parse only the assigned record; never return other sessions or raw output. */
export function parseClaudeStateOutput(output,binding){
  validateBinding(binding);
  let rows;try{rows=JSON.parse(outputText(output));}catch{throw failure();}
  if(!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||Object.getPrototypeOf(row)!==Object.prototype||Object.hasOwn(row,'__proto__')||Object.hasOwn(row,'constructor')||Object.hasOwn(row,'prototype')))throw failure();
  const matches=rows.filter(row=>Object.hasOwn(row,'sessionId')&&row.sessionId===binding.sessionId);
  if(matches.length!==1)throw failure();
  const row=matches[0];
  if(!['pid','cwd','kind','startedAt','status'].every(key=>Object.hasOwn(row,key))||row.pid!==binding.cliPid||row.kind!=='interactive'||!validText(row.cwd)||!path.isAbsolute(row.cwd)||canonical(row.cwd)!==canonical(binding.root)||!Number.isSafeInteger(row.startedAt)||row.startedAt<=0||!['idle','busy','waiting'].includes(row.status)||binding.startedAt!==undefined&&row.startedAt!==binding.startedAt)throw failure();
  return Object.freeze({status:row.status,startedAt:row.startedAt});
}
function abortable(promise,signal){
  if(!signal)return promise;
  checkAbort(signal);
  return new Promise((resolve,reject)=>{
    const onAbort=()=>reject(failure('CLAUDE_STATE_ABORTED'));
    signal.addEventListener('abort',onAbort,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',onAbort));
    if(signal.aborted)onAbort();
  });
}
async function waitInterval(ms,signal){
  checkAbort(signal);if(ms<=0)return;
  let timer;try{await abortable(new Promise(resolve=>{timer=setTimeout(resolve,ms);}),signal);}finally{clearTimeout(timer);}
}
async function execute(command,root,runProcess,signal){
  checkAbort(signal);
  const controller=new AbortController();let timer;
  const onAbort=()=>controller.abort();signal?.addEventListener('abort',onAbort,{once:true});
  try{
    const result=await Promise.race([
      Promise.resolve().then(()=>runProcess(command.file,[...command.prefix,'agents','--json'],{cwd:root,encoding:'buffer',timeout:TIMEOUT_MS,maxBuffer:MAX_OUTPUT,windowsHide:true,shell:false,env:childEnvironment(),signal:controller.signal})),
      new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(failure('CLAUDE_STATE_TIMEOUT'));},TIMEOUT_MS);}),
      new Promise((_,reject)=>{controller.signal.addEventListener('abort',()=>reject(failure(signal?.aborted?'CLAUDE_STATE_ABORTED':'CLAUDE_STATE_TIMEOUT')),{once:true});})
    ]);
    checkAbort(signal);
    if(!result||typeof result!=='object'||result.status!==undefined&&result.status!==0||result.code!==undefined&&result.code!==0||result.signal)throw failure();
    if(result.stderr!==undefined)outputText(result.stderr);
    return outputText(result.stdout);
  }catch(error){
    if(signal?.aborted)throw failure('CLAUDE_STATE_ABORTED');
    if(error?.code==='CLAUDE_STATE_TIMEOUT'||error?.killed&&error?.signal==='SIGTERM')throw failure('CLAUDE_STATE_TIMEOUT');
    throw failure();
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
/** One process at a time; force bypasses cache, never the minimum query interval. */
export function createClaudeStateProbe({command,root,sessionId,cliPid,runProcess=executeFile,minIntervalMs=500}){
  const binding={root,sessionId,cliPid};validateBinding(binding);command=validateCommand(command);
  if(typeof runProcess!=='function'||!Number.isFinite(minIntervalMs)||minIntervalMs<500||minIntervalMs>60000)throw failure();
  let queue=Promise.resolve(),lastStarted=-Infinity,cached=null;
  return async function probe({signal,force=false}={}){
    checkAbort(signal);
    const pending=queue.then(async()=>{
      checkAbort(signal);
      if(!force&&cached&&performance.now()-lastStarted<minIntervalMs)return cached;
      await waitInterval(Math.max(0,minIntervalMs-(performance.now()-lastStarted)),signal);
      lastStarted=performance.now();cached=null;
      const value=parseClaudeStateOutput(await execute(command,root,runProcess,signal),binding);
      checkAbort(signal);binding.startedAt=value.startedAt;cached=value;return value;
    });
    queue=pending.then(()=>{},()=>{});
    return abortable(pending,signal);
  };
}
`;
}
