import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,stat,rm,chmod,symlink,link,realpath,access} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {buildPackageFiles,createDefaults} from '../web/package.mjs';
import {createDisabledHandoff} from '../web/handoff-model.mjs';

// Stage-1 start: a workflow with automatic handoff off opens each official CLI interactively
// in a new terminal window with one first prompt. Real windows and CLIs are not opened here:
// window commands are recorded, and the fake CLI below only records its argv, cwd and env.

const POSIX = process.platform !== 'win32';
// A space, Korean text, quotes (PowerShell also treats ‘ ’ ‚ ‛ as quotes) and shell metacharacters
// exercise every layer. Windows file names cannot hold ".
const PROJECT = (POSIX ? '작업 폴더 \'q\' "d"' : '작업 폴더 \'q\'') + ' ’s‘ ‚‛ $x `y` ;&';
// windowsScript is fixed text plus two base64 strings; nothing else may reach PowerShell source.
const FIXED_SCRIPT = '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); if ($env:TERM -eq "dumb") { Remove-Item Env:TERM }; '
  + "$d='<b64>'; $n=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('<b64>')); "
  + '$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($d))|ConvertFrom-Json; try { $Host.UI.RawUI.WindowTitle="Workflow Studio / "+$p.agent+" / "+$p.cli } catch {}; '
  + "Set-Location -LiteralPath $p.cwd; & $n '.workflow/lib/simple-start.mjs' window $d; exit $LASTEXITCODE";
const scriptShape = script => script.replace(/'[A-Za-z0-9+/]+={0,2}'/g, "'<b64>'");
const scriptNode = script => Buffer.from(script.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/)[1], 'base64').toString('utf8');
const HOSTILE_NODES = ['C:\\Users\\O’Brien\\nodejs\\node.exe', "C:\\it's\\node.exe", 'C:\\a‘b‚c‛d\\node.exe', 'C:\\$(calc)\\`n\\a;b&c|d\\node.exe', "/usr/bin/true’;Set-Content -LiteralPath injected.txt -Value pwned;& ’/opt/node/bin/node"];
const PROMPT = 'Run this fixture prompt: 한글 \'single\' "double" \\ back\nsecond line $(not executed) `x`';
const quoteSH = value => "'" + value.replaceAll("'", "'\\''") + "'";
const FAKE_CLI = String.raw`import {appendFileSync,existsSync} from 'node:fs';
const [name,...args]=process.argv.slice(2);
appendFileSync(process.env.FAKE_CLI_LOG,JSON.stringify({name,args,cwd:process.cwd(),inherited:['CLAUDECODE','CODEX_THREAD_ID','KEEP_ME'].filter(key=>key in process.env)})+'\n');
const finish=()=>process.exit(Number(process.env.FAKE_CLI_EXIT||0));
// Bounded wait: an orphaned fake CLI exits by itself.
if(process.env.FAKE_CLI_RELEASE){setTimeout(()=>process.exit(98),20000);setInterval(()=>{if(existsSync(process.env.FAKE_CLI_RELEASE))finish();},25);}else finish();
`;

function stageOne(mutate) {
  const config = createDefaults();
  mutate?.(config);
  for (const workflow of config.workflows) workflow.handoff = createDisabledHandoff();
  return config;
}

async function fixture(t, config = stageOne(), {fakeNative = false} = {}) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'workflow-simple-start-'));
  t.after(() => rm(base, {recursive: true, force: true}));
  const root = path.join(base, PROJECT), tools = path.join(base, 'tools'), log = path.join(base, 'fake-cli.log');
  for (const file of buildPackageFiles(config)) { const target = path.join(root, file.path); await mkdir(path.dirname(target), {recursive: true}); await writeFile(target, file.content); }
  await mkdir(tools);
  const fakeCli = path.join(tools, 'fake-cli.mjs');
  await writeFile(fakeCli, FAKE_CLI);
  if (POSIX) for (const cli of ['claude', 'codex']) {
    const file = path.join(tools, cli);
    await writeFile(file, '#!/bin/sh\nexec ' + quoteSH(process.execPath) + ' ' + quoteSH(fakeCli) + ' ' + cli + ' "$@"\n');
    await chmod(file, 0o755);
  }
  if (fakeNative) {
    // Same exports as the doctor fixtures. Any native-session function throws and leaves a mark.
    const forbidden = name => `()=>{appendFileSync(${JSON.stringify(path.join(base, 'forbidden.log'))},${JSON.stringify(name)}+'\\n');throw new Error('FORBIDDEN_${name}');}`;
    const command = cli => JSON.stringify({file: process.execPath, prefix: [fakeCli, cli]});
    await writeFile(path.join(root, '.workflow/lib/native-codex.mjs'), `import {appendFileSync} from 'node:fs';
export const childEnvironment=()=>{const env={...process.env};delete env.CLAUDECODE;delete env.CODEX_THREAD_ID;return env;};
export async function resolveCodexCommand(){return ${command('codex')};}
export const prepareNativeSessions=${forbidden('prepareNativeSessions')};
export const saveNativeSessions=${forbidden('saveNativeSessions')};
export const acquireStartupLock=${forbidden('acquireStartupLock')};
export const startProjectAppServer=${forbidden('startProjectAppServer')};
`);
    await writeFile(path.join(root, '.workflow/lib/native-claude.mjs'), `import {appendFileSync} from 'node:fs';
export const SUPPORTED_CLAUDE_INBOX_VERSIONS=['2.1.296','2.1.299'];
export async function resolveClaudeCommand(){return ${command('claude')};}
export const verifyClaudeVersion=${forbidden('verifyClaudeVersion')};
export const prepareClaudeLaunch=${forbidden('prepareClaudeLaunch')};
export const recordClaudeTerminal=${forbidden('recordClaudeTerminal')};
`);
  }
  const module = await import(pathToFileURL(path.join(root, '.workflow/lib/simple-start.mjs')).href);
  const cli = (args, environment = {}) => spawnSync(process.execPath, [path.join(root, 'workflow.mjs'), ...args], {cwd: os.tmpdir(), encoding: 'utf8', timeout: 25000, env: {...process.env, ...environment}});
  return {base, root, tools, log, fakeCli, module, cli, helper: path.join(root, '.workflow/lib/simple-start.mjs')};
}

async function treeSnapshot(root) {
  const files = {};
  async function visit(directory) {
    for (const item of await readdir(directory, {withFileTypes: true})) {
      const file = path.join(directory, item.name);
      if (item.isDirectory()) await visit(file);
      else { const info = await stat(file); files[path.relative(root, file)] = {hash: createHash('sha256').update(await readFile(file)).digest('hex'), mtimeMs: info.mtimeMs}; }
    }
  }
  await visit(root); return files;
}
async function entries(log) {
  try { return (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line)); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function exists(file) { try { await stat(file); return true; } catch { return false; } }
const recorder = (status = () => 0) => {
  const calls = [];
  return {calls, runProcess(file, args, options) { calls.push({file, args, options}); return {status: status(calls.length, file), stdout: '', stderr: ''}; }};
};
const plansFor = (fakeCli, prompt = PROMPT) => [
  {agent: 'A', cli: 'claude', executable: process.execPath, prefix: [fakeCli, 'claude'], model: 'sonnet', prompt},
  {agent: 'B', cli: 'codex', executable: process.execPath, prefix: [fakeCli, 'codex'], model: null, prompt: prompt + ' B'},
];
const WT = 'C:\\Users\\fixture\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe';
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

test('the CLI receives the official interactive form: optional --model, then one first prompt', async t => {
  const {module} = await fixture(t);
  assert.deepEqual(module.cliArguments({prompt: 'Run this'}), ['Run this']);
  assert.deepEqual(module.cliArguments({model: null, prompt: 'Run this'}), ['Run this']);
  assert.deepEqual(module.cliArguments({model: 'sonnet', prompt: 'Run this'}), ['--model', 'sonnet', 'Run this']);
  assert.deepEqual(module.cliArguments({prefix: ['/opt/cli.js'], model: 'provider/m:1', prompt: 'P'}), ['/opt/cli.js', '--model', 'provider/m:1', 'P']);
  // A prompt starting with "-" would be parsed as an option; an empty one would skip the documents.
  for (const prompt of ['', '  \n', '-p', '--settings x', undefined, 'a\0b']) assert.throws(() => module.cliArguments({prompt}), {code: 'SIMPLE_START_PROMPT_INVALID'}, JSON.stringify(prompt));
  for (const model of ['', 'bad;model', '-m', ' x', 'm'.repeat(161)]) assert.throws(() => module.cliArguments({model, prompt: 'P'}), {code: 'SIMPLE_START_MODEL_INVALID'}, model);
  assert.throws(() => module.cliArguments({prefix: 'x', prompt: 'P'}), {code: 'SIMPLE_START_COMMAND_INVALID'});
});

test('launch data round trips Korean, quotes, backslashes and newlines and rejects anything else', async t => {
  const {module, root} = await fixture(t);
  const launch = {agent: 'A', cli: 'claude', cwd: root, executable: process.execPath, args: ['--model', 'm', PROMPT]};
  const encoded = module.encodeLaunch(launch);
  assert.match(encoded, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.deepEqual(module.decodeLaunch(encoded), launch);
  const raw = value => Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
  for (const bad of [
    {...launch, executable: path.join(root, 'claude.cmd')}, {...launch, executable: path.join(root, 'CLAUDE.BAT')},
    {...launch, cwd: 'relative/project'}, {...launch, executable: 'claude'}, {...launch, args: 'P'}, {...launch, args: []},
    {...launch, args: [1]}, {...launch, args: ['a\0b']}, {...launch, args: Array(65).fill('x')}, {...launch, agent: 'C'},
    {...launch, cli: 'bash'}, {...launch, extra: true}, (({args, ...rest}) => rest)(launch), [launch], null,
  ]) {
    assert.throws(() => module.encodeLaunch(bad), {code: 'SIMPLE_START_LAUNCH_INVALID'}, JSON.stringify(bad));
    assert.throws(() => module.decodeLaunch(raw(bad)), {code: 'SIMPLE_START_LAUNCH_INVALID'}, JSON.stringify(bad));
  }
  for (const bad of ['', 'not base64!', encoded.slice(0, -1), encoded + 'AAAA'.slice(0, 1), encoded.replace(/=+$/, '') + '==x', 'A'.repeat(module.MAX_LAUNCH_LENGTH + 4), Buffer.from('not json').toString('base64'), Buffer.from([0xc3, 0x28]).toString('base64'), 42])
    assert.throws(() => module.decodeLaunch(bad), {code: 'SIMPLE_START_LAUNCH_INVALID'}, String(bad).slice(0, 40));
  assert.throws(() => module.encodeLaunch({...launch, args: ['x'.repeat(module.MAX_LAUNCH_LENGTH)]}), {code: 'SIMPLE_START_LAUNCH_TOO_LARGE'});
});

test('Windows opens one new Windows Terminal window per agent with only base64 data, without touching project files', async t => {
  const {module, root, fakeCli} = await fixture(t);
  const before = await treeSnapshot(root), messages = [], found = [];
  const {calls, runProcess} = recorder();
  const result = await module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'win32', powershell: POWERSHELL, nodeExecutable: 'C:\\Program Files\\nodejs\\node.exe', findTerminal: options => { found.push(options.powershell); return WT; }, runProcess, log: message => messages.push(message)});
  assert.deepEqual(result, {windows: 2});
  assert.deepEqual(found, [POWERSHELL]);
  assert.equal(calls.length, 2, 'one wt.exe call per agent');
  const expected = plansFor(fakeCli);
  for (const [index, call] of calls.entries()) {
    const plan = expected[index];
    assert.equal(call.file, WT);
    assert.deepEqual(call.args.slice(0, 8), ['-w', 'new', 'new-tab', '--title', 'Workflow ' + plan.agent, POWERSHELL, '-NoProfile', '-EncodedCommand']);
    assert.equal(call.args.length, 9);
    assert.ok(call.args.every(arg => !arg.includes(';')), 'wt.exe treats ; as a command separator');
    assert.equal(call.options.windowsHide, false);
    const script = Buffer.from(call.args[8], 'base64').toString('utf16le');
    // No path or prompt is PowerShell source: the Node path is base64 data as well.
    assert.equal(scriptShape(script), FIXED_SCRIPT);
    assert.equal(scriptNode(script), 'C:\\Program Files\\nodejs\\node.exe');
    assert.ok(!script.includes(root) && !script.includes('작업') && !script.includes('fixture prompt') && !script.includes('Program Files'), script);
    const data = script.match(/\$d='([A-Za-z0-9+/=]+)'; /)[1];
    assert.deepEqual(module.decodeLaunch(data), {agent: plan.agent, cli: plan.cli, cwd: root, executable: process.execPath, args: [fakeCli, plan.cli, ...(plan.model ? ['--model', plan.model] : []), plan.prompt]});
  }
  assert.deepEqual(messages, ['Opened A / claude in a new Windows Terminal window.', 'Opened B / codex in a new Windows Terminal window.']);
  assert.deepEqual(await treeSnapshot(root), before);
});

test('Windows reports missing Windows Terminal, oversized data and a failed later window without retrying', async t => {
  const {module, root, fakeCli} = await fixture(t);
  const before = await treeSnapshot(root);
  const missing = recorder(() => 1);
  await assert.rejects(module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'win32', powershell: POWERSHELL, runProcess: missing.runProcess}), error => error.code === 'SIMPLE_START_TERMINAL_MISSING' && /No CLI windows were opened/.test(error.message));
  assert.deepEqual(missing.calls.map(call => [call.file, call.args.at(-1)]), [[POWERSHELL, '(Get-Command wt.exe -CommandType Application -ErrorAction Stop).Source']]);
  const large = recorder();
  await assert.rejects(module.openSimpleWindows({root, plans: plansFor(fakeCli, 'x'.repeat(9000)), platform: 'win32', powershell: POWERSHELL, findTerminal: () => WT, runProcess: large.runProcess}), {code: 'SIMPLE_START_LAUNCH_TOO_LARGE'});
  assert.equal(large.calls.length, 0, 'nothing opens when any window data is too large');
  const later = recorder(count => count === 2 ? 1 : 0);
  await assert.rejects(module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'win32', powershell: POWERSHELL, findTerminal: () => WT, runProcess: later.runProcess}), error => error.code === 'SIMPLE_START_WINDOW_FAILED' && /agent B\. Earlier agents may already be open/.test(error.message));
  assert.equal(later.calls.length, 2);
  const linux = recorder();
  await assert.rejects(module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'linux', runProcess: linux.runProcess}), /supports Windows and macOS/);
  assert.equal(linux.calls.length, 0);
  assert.deepEqual(await treeSnapshot(root), before);
});

test('macOS writes a private .command file per agent and asks Terminal only to exec that quoted file', async t => {
  const {module, root, fakeCli} = await fixture(t);
  const {calls, runProcess} = recorder();
  await module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'darwin', nodeExecutable: '/usr/local/bin/node', runId: 'fixture-run', runProcess});
  const directory = path.join(root, '.workflow/runtime/start/fixture-run');
  assert.deepEqual((await readdir(directory)).sort(), ['A.command', 'B.command']);
  assert.deepEqual((await readdir(path.join(root, '.workflow/runtime'))), ['start'], 'no session records, receipts or hosts');
  assert.equal(await exists(path.join(root, '.workflow/start.lock')), false);
  const expected = plansFor(fakeCli);
  for (const [index, call] of calls.entries()) {
    const plan = expected[index], commandPath = path.join(directory, plan.agent + '.command');
    const content = await readFile(commandPath, 'utf8');
    const data = content.match(/'window' '([A-Za-z0-9+/=]+)'\n$/)[1];
    assert.equal(content, '#!/bin/zsh\ncd -- ' + quoteSH(root) + ' || exit 1\nexec \'/usr/local/bin/node\' \'.workflow/lib/simple-start.mjs\' \'window\' \'' + data + '\'\n');
    assert.deepEqual(module.decodeLaunch(data).args.at(-1), plan.prompt);
    if (POSIX) assert.equal((await stat(commandPath)).mode & 0o777, 0o700);
    assert.equal(call.file, '/usr/bin/osascript');
    assert.equal(call.args[0], '-e');
    const source = call.args[1];
    const inner = 'exec ' + quoteSH(commandPath);
    assert.equal(source, 'tell application "Terminal"\nactivate\ndo script "' + inner.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"\nend tell');
    assert.doesNotMatch(source, /tty|window id/);
    assert.ok(!source.includes(data) && !source.includes('fixture prompt'));
    if (POSIX) {
      // The shell sees exactly the file path, whatever quotes and Korean text the project path holds.
      const printed = spawnSync('/bin/sh', ['-c', inner.replace(/^exec /, 'printf %s ')], {encoding: 'utf8'});
      assert.equal(printed.stdout, commandPath);
    }
  }
  assert.equal(calls.length, 2);
});

test('the .command chain starts the exact CLI arguments in the project folder without inherited CLI session variables', {skip: !POSIX && 'POSIX shell only'}, async t => {
  const {module, root, fakeCli, log} = await fixture(t);
  const {runProcess} = recorder();
  await module.openSimpleWindows({root, plans: plansFor(fakeCli), platform: 'darwin', runId: 'chain', runProcess});
  for (const plan of plansFor(fakeCli)) {
    // zsh is not required: the generated file is plain POSIX shell.
    const result = spawnSync('/bin/sh', [path.join(root, '.workflow/runtime/start/chain', plan.agent + '.command')], {cwd: os.tmpdir(), encoding: 'utf8', timeout: 15000, env: {...process.env, FAKE_CLI_LOG: log, FAKE_CLI_EXIT: '0', CLAUDECODE: '1', CODEX_THREAD_ID: 'fixture-thread', KEEP_ME: '1'}});
    assert.equal(result.status, 0, result.stderr);
  }
  const logged = await entries(log);
  assert.deepEqual(logged.map(entry => [entry.name, entry.args]), plansFor(fakeCli).map(plan => [plan.cli, [...(plan.model ? ['--model', plan.model] : []), plan.prompt]]));
  for (const entry of logged) { assert.equal(await realpath(entry.cwd), await realpath(root)); assert.deepEqual(entry.inherited, ['KEEP_ME']); }
});

test('the window helper runs the CLI without a shell, forwards its exit code and fails briefly when it cannot start', async t => {
  const {module, root, fakeCli, log, helper, base} = await fixture(t);
  const env = {...process.env, FAKE_CLI_LOG: log, FAKE_CLI_EXIT: '7', CLAUDECODE: '1', CODEX_THREAD_ID: 'fixture-thread', KEEP_ME: '1'};
  const encoded = module.encodeLaunch({agent: 'B', cli: 'codex', cwd: root, executable: process.execPath, args: [fakeCli, 'codex', '--model', 'gpt-fixture', PROMPT]});
  const run = (args, options = {}) => spawnSync(process.execPath, [helper, ...args], {cwd: os.tmpdir(), encoding: 'utf8', timeout: 15000, env, ...options});
  const result = run(['window', encoded]);
  assert.equal(result.status, 7, result.stderr);
  const [entry] = await entries(log);
  assert.deepEqual(entry.args, ['--model', 'gpt-fixture', PROMPT]);
  assert.equal(await realpath(entry.cwd), await realpath(root));
  assert.deepEqual(entry.inherited, ['KEEP_ME'], 'CLAUDECODE and CODEX_THREAD_ID are removed');
  const missing = run(['window', module.encodeLaunch({agent: 'B', cli: 'codex', cwd: root, executable: path.join(base, 'missing-cli'), args: [PROMPT]})]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Could not start the official Codex CLI .*node workflow\.mjs doctor/);
  assert.ok(missing.stderr.length < 400);
  const invalid = run(['window', 'bm90IGpzb24=']);
  assert.equal(invalid.status, 1); assert.match(invalid.stderr, /Invalid start window data/);
  assert.equal(run(['window']).status, 2);
  assert.equal((await entries(log)).length, 1, 'only the valid launch started the CLI');
  if (POSIX) {
    // Entry detection compares real paths (macOS reports /var as /private/var).
    const linked = path.join(base, 'linked project');
    await symlink(root, linked, 'dir');
    const throughLink = spawnSync(process.execPath, [path.join(linked, '.workflow/lib/simple-start.mjs'), 'window', encoded], {cwd: os.tmpdir(), encoding: 'utf8', timeout: 15000, env});
    assert.equal(throughLink.status, 7, throughLink.stderr);
    assert.equal((await entries(log)).length, 2);
  }
});

test('the window helper ignores Ctrl+C itself so only the interactive CLI handles it', {skip: !POSIX && 'POSIX signals only'}, async t => {
  const {module, root, fakeCli, log, helper, base} = await fixture(t);
  const release = path.join(base, 'release');
  // No pipes: a fake CLI orphaned by a regression must not keep this test process alive.
  const child = spawn(process.execPath, [helper, 'window', module.encodeLaunch({agent: 'A', cli: 'claude', cwd: root, executable: process.execPath, args: [fakeCli, 'claude', PROMPT]})], {cwd: os.tmpdir(), stdio: 'ignore', env: {...process.env, FAKE_CLI_LOG: log, FAKE_CLI_EXIT: '7', FAKE_CLI_RELEASE: release}});
  t.after(async () => { await writeFile(release, '').catch(() => {}); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const exited = once(child, 'exit');
  const deadline = Date.now() + 10000;
  while (!(await entries(log)).length) { assert.ok(Date.now() < deadline, 'fake CLI did not start'); await new Promise(resolve => setTimeout(resolve, 25)); }
  child.kill('SIGINT');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(child.exitCode, null); assert.equal(child.signalCode, null);
  await writeFile(release, '');
  const [code, signal] = await exited;
  assert.equal(signal, null); assert.equal(code, 7);
});

test('simple start never calls native session code, a startup lock or the CLI itself', async t => {
  const {module, root, log, base} = await fixture(t, stageOne(), {fakeNative: true});
  const before = await treeSnapshot(root);
  const plans = [], fakeClaude = async () => ({file: process.execPath, prefix: [path.join(base, 'tools', 'fake-cli.mjs'), 'claude']});
  for (const [agent, cli] of [['A', 'claude'], ['B', 'codex']]) {
    // Codex goes through the (fake) native resolver; nothing else of the native modules may run.
    const command = await module.resolveCliCommand(cli, {resolvers: {claude: fakeClaude, codex: () => module.resolveCodexExecutable()}});
    plans.push({agent, cli, executable: command.file, prefix: command.prefix, model: null, prompt: PROMPT});
  }
  const {calls, runProcess} = recorder();
  await module.openSimpleWindows({root, plans, platform: 'win32', powershell: POWERSHELL, findTerminal: () => WT, runProcess});
  assert.deepEqual(calls.map(call => call.file), [WT, WT]);
  assert.equal(await exists(path.join(base, 'forbidden.log')), false);
  assert.deepEqual(await entries(log), [], 'the launcher process does not run the CLI; the window helper does');
  assert.equal(await exists(path.join(root, '.workflow/runtime')), false);
  assert.equal(await exists(path.join(root, '.workflow/start.lock')), false);
  assert.deepEqual(await treeSnapshot(root), before);
});

test('a missing CLI fails before any window without naming native-session versions', async t => {
  const {helper, base} = await fixture(t);
  const home = path.join(base, 'empty-home'); await mkdir(home);
  const script = 'const m=await import(process.argv[1]);const out=[];for(const cli of ["claude","codex"]){try{await m.resolveCliCommand(cli);out.push("resolved");}catch(e){out.push({code:e.code,message:e.message});}}console.log(JSON.stringify(out));';
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, pathToFileURL(helper).href], {encoding: 'utf8', timeout: 15000, env: {PATH: '', HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot || ''}});
  assert.equal(result.status, 0, result.stderr);
  for (const error of JSON.parse(result.stdout)) {
    assert.equal(error.code, 'SIMPLE_START_CLI_NOT_FOUND');
    assert.doesNotMatch(error.message, /\d+\.\d+\.\d+|2\.1\.29|0\.162/);
    assert.match(error.message, /node workflow\.mjs doctor\. No CLI windows were opened\./);
  }
});

test('hostile Node and project paths stay base64 data in the Windows PowerShell script', async t => {
  const {module, root} = await fixture(t);
  const cwd = POSIX ? '/tmp/x’;Set-Content -LiteralPath injected.txt -Value pwned;& ’ $(id) `id` \'q\' "d"' : 'C:\\x’;Set-Content -LiteralPath injected.txt;& ’ $(id) `id` \'q\'';
  for (const projectRoot of [root, cwd]) for (const nodeExecutable of HOSTILE_NODES) {
    const encoded = module.encodeLaunch({agent: 'A', cli: 'claude', cwd: projectRoot, executable: process.execPath, args: [PROMPT]});
    const script = module.windowsScript({encoded, nodeExecutable});
    assert.equal(scriptShape(script), FIXED_SCRIPT, nodeExecutable);
    assert.equal(scriptNode(script), nodeExecutable);
    assert.equal(module.decodeLaunch(script.match(/\$d='([A-Za-z0-9+/=]+)'; /)[1]).cwd, projectRoot);
    for (const fragment of ['O’Brien', 'Set-Content', '‘', '’', '$(calc)', 'it\'s']) assert.ok(!script.includes(fragment), fragment);
  }
  for (const bad of ['', 'C:\\a\0b\\node.exe', 'x'.repeat(4097), null]) assert.throws(() => module.windowsScript({encoded: module.encodeLaunch({agent: 'A', cli: 'claude', cwd: root, executable: process.execPath, args: [PROMPT]}), nodeExecutable: bad}), {code: 'SIMPLE_START_NODE_INVALID'});
});

// Windows PowerShell on Windows, or PowerShell 7 (pwsh) on PATH elsewhere; otherwise skipped.
async function findPowerShell() {
  if (!POSIX) return path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  for (const directory of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) { const file = path.join(directory, 'pwsh'); try { await access(file); return file; } catch {} }
  return null;
}
const POWERSHELL_FOUND = await findPowerShell();
test('PowerShell runs the window chain from hostile Node and project paths without breaking or injecting', {skip: !POWERSHELL_FOUND && 'no PowerShell (pwsh) on PATH'}, async t => {
  const {module, root, fakeCli, log, base} = await fixture(t);
  const nodes = [process.execPath];
  for (const name of ['O’Brien', 'a‘b‚c‛d', "it's $x `y` ;&"]) {
    const directory = path.join(base, 'nodes', name), file = path.join(directory, POSIX ? 'node' : 'node.exe');
    await mkdir(directory, {recursive: true});
    try { if (POSIX) await symlink(process.execPath, file); else await link(process.execPath, file); nodes.push(file); }
    catch (error) { t.diagnostic('cannot link Node into ' + name + ': ' + error.code); }
  }
  const env = {...process.env, FAKE_CLI_LOG: log, FAKE_CLI_EXIT: '5', CLAUDECODE: '1', KEEP_ME: '1'};
  const run = nodeExecutable => {
    const encoded = module.encodeLaunch({agent: 'A', cli: 'claude', cwd: root, executable: process.execPath, args: [fakeCli, 'claude', '--model', 'm', PROMPT]});
    const script = module.windowsScript({encoded, nodeExecutable});
    return spawnSync(POWERSHELL_FOUND, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {cwd: base, encoding: 'utf8', timeout: 60000, env});
  };
  for (const [index, nodeExecutable] of nodes.entries()) {
    const result = run(nodeExecutable);
    assert.equal(result.status, 5, nodeExecutable + ' ' + result.stderr.slice(0, 400));
    const entry = (await entries(log))[index];
    assert.deepEqual(entry.args, ['--model', 'm', PROMPT]);
    assert.equal(await realpath(entry.cwd), await realpath(root));
    assert.deepEqual(entry.inherited, ['KEEP_ME']);
  }
  if (POSIX) {
    // The reported injection shape: an existing program, then PowerShell commands after a typographic quote.
    const result = run('/usr/bin/true’;Set-Content -LiteralPath injected.txt -Value pwned;& ’' + process.execPath);
    assert.notEqual(result.status, 0, 'the whole text is one (missing) executable name');
    assert.equal(await exists(path.join(root, 'injected.txt')), false);
    assert.equal(await exists(path.join(base, 'injected.txt')), false);
    assert.equal((await entries(log)).length, nodes.length);
  }
});

test('Windows npm and installer layouts resolve to the real Claude Code executable, and a lone .cmd is reported as such', async t => {
  const {module, base} = await fixture(t);
  const home = path.join(base, 'home'), place = async (...parts) => { const file = path.join(base, ...parts); await mkdir(path.dirname(file), {recursive: true}); await writeFile(file, ''); return file; };
  const npmBinary = await place('npm-current', 'claude.cmd') && await place('npm-current', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  await place('npm-both', 'claude.cmd'); const bothBinary = await place('npm-both', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'); await place('npm-both', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  await place('npm-old', 'claude.cmd'); const oldEntry = await place('npm-old', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  const native = await place('native', 'claude.exe');
  await place('cmd-only', 'claude.cmd'); await mkdir(path.join(base, 'system32'));
  const resolve = (dirs, options = {}) => module.resolveClaudeExecutable({searchPath: dirs.map(dir => path.join(base, dir)).join(';'), homeDirectory: home, platform: 'win32', execPath: '/fixture/node.exe', ...options});
  assert.deepEqual(await resolve(['system32', 'npm-current']), {file: npmBinary, prefix: []});
  assert.deepEqual(await resolve(['npm-both']), {file: bothBinary, prefix: []});
  assert.deepEqual(await resolve(['npm-old']), {file: '/fixture/node.exe', prefix: [oldEntry]});
  assert.deepEqual(await resolve(['native', 'npm-current']), {file: native, prefix: []});
  await assert.rejects(resolve(['system32']), error => error.code === 'SIMPLE_START_CLI_NOT_FOUND' && /not found on PATH or in ~\/\.local\/bin/.test(error.message));
  const installer = await place('home', '.local', 'bin', 'claude.exe');
  assert.deepEqual(await resolve(['system32']), {file: installer, prefix: []}, 'official installer fallback');
  assert.deepEqual(await resolve(['npm-current']), {file: npmBinary, prefix: []}, 'PATH comes before the installer');
  await rm(installer);
  // Only the npm launcher: say exactly that, without native-session versions.
  for (const attempt of [() => resolve(['cmd-only']), () => module.resolveCliCommand('claude', {resolvers: {claude: () => resolve(['cmd-only'])}})]) {
    await assert.rejects(attempt(), error => error.code === 'SIMPLE_START_CLI_NOT_FOUND' && error.message.startsWith('Found only claude.cmd on PATH (' + path.join(base, 'cmd-only') + ')')
      && /bin\/claude\.exe or cli\.js/.test(error.message) && /node workflow\.mjs doctor\. No CLI windows were opened\./.test(error.message) && !/\d+\.\d+\.\d+/.test(error.message)
      && JSON.stringify(error.wrappers) === JSON.stringify([path.join(base, 'cmd-only')]));
  }
  // Codex keeps its resolver (codex.cmd -> package executable or bin/codex.js); a lone codex.cmd is named too.
  await place('codex-cmd', 'codex.cmd');
  const codexCommand = {file: '/fixture/codex.exe', prefix: []};
  assert.deepEqual(await module.resolveCodexExecutable({resolveNative: async () => codexCommand}), codexCommand);
  await assert.rejects(module.resolveCodexExecutable({searchPath: path.join(base, 'codex-cmd'), platform: 'win32', resolveNative: async () => { throw new Error('Official Codex CLI 0.162.1 or newer'); }}),
    error => error.code === 'SIMPLE_START_CLI_NOT_FOUND' && error.message.startsWith('Found only codex.cmd on PATH') && !/0\.162/.test(error.message));
  await assert.rejects(module.resolveCodexExecutable({searchPath: '', platform: 'win32', resolveNative: async () => { throw new Error('0.162.1'); }}), error => /Codex CLI \(codex\) executable was not found on PATH\./.test(error.message));
});

test('generated stage-1 start --dry-run shows the simple plan with model choices and no native-session arguments', async t => {
  const soloB = stageOne(config => { const workflow = config.workflows[0]; workflow.agents[0].enabled = false; workflow.primaryAgent = 'B'; workflow.agents[1].cli = 'claude'; });
  for (const [config, args, expected] of [
    [stageOne(), ['--model-a', 'x', '--model-b', 'default', '--no-model-prompt'], [['A', 'claude', 'x', 'startup'], ['B', 'codex', null, 'startup']]],
    [stageOne(config => { config.workflows[0].agents[0].model = 'saved-a'; }), [], [['A', 'claude', 'saved-a', 'web'], ['B', 'codex', null, 'cli-default']]],
    [soloB, ['--model-b', 'y'], [['B', 'claude', 'y', 'startup']]],
  ]) {
    const {root, cli, base} = await fixture(t, config, {fakeNative: true});
    const before = await treeSnapshot(root);
    const result = cli(['start', '--dry-run', ...args]);
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.startMode, 'simple'); assert.equal(plan.mode, 'dry-run');
    assert.equal(plan.window, {win32: 'windows-terminal-new-window', darwin: 'macos-terminal-window'}[process.platform] || 'unsupported');
    assert.equal(Object.hasOwn(plan, 'bindingChecks'), false);
    assert.deepEqual(plan.plans.map(item => [item.agent, item.cli, item.model, item.modelSource]), expected);
    for (const item of plan.plans) {
      // The launcher root comes from import.meta.url, which Node resolves with fs.realpathSync
      // (macOS: /var -> /private/var); compare against that same spelling of the fixture root.
      assert.equal(item.cwd, realpathSync(root));
      assert.ok(item.prompt.startsWith('Run this exact read-only document command from the project root:\nnode workflow.mjs context --agent ' + item.agent + ' --workflow build-review\n'));
      assert.ok(item.prompt.includes('Launch model selection for this session: ' + (item.model || 'inherit the official CLI default') + '. Source: ' + item.modelSource + '.'));
      assert.deepEqual(item.args, [...(item.model ? ['--model', item.model] : []), item.prompt]);
      for (const forbidden of ['--session-id', '--settings', '--remote', 'resume', 'app-server', '--detach']) assert.ok(!item.args.includes(forbidden), forbidden);
      assert.doesNotMatch(item.prompt, /run --request-file|--detach/);
    }
    assert.doesNotMatch(result.stdout + result.stderr, /FORBIDDEN/);
    assert.equal(await exists(path.join(base, 'forbidden.log')), false);
    assert.deepEqual(await treeSnapshot(root), before);
  }
});

test('stage-1 start outside Windows and macOS stops before resolving or running any CLI', {skip: process.platform !== 'linux' && 'Linux only'}, async t => {
  const {root, cli, log, tools, base} = await fixture(t, stageOne(), {fakeNative: true});
  const before = await treeSnapshot(root);
  const result = cli(['start', '--no-model-prompt'], {PATH: tools + path.delimiter + process.env.PATH, FAKE_CLI_LOG: log});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Workflow start failed: This MVP launcher supports Windows and macOS/);
  assert.deepEqual(await entries(log), []);
  assert.equal(await exists(path.join(base, 'forbidden.log')), false);
  assert.deepEqual(await treeSnapshot(root), before);
});

test('a workflow with automatic handoff on keeps the native start plan', async t => {
  const {root, cli} = await fixture(t, createDefaults());
  const before = await treeSnapshot(root);
  const result = cli(['start', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(plan), ['mode', 'startMode', 'platform', 'workflowId', 'defaultWorkflowId', 'primaryAgent', 'plans', 'bindingChecks', 'notice']);
  assert.equal(plan.startMode, 'native'); assert.deepEqual(plan.bindingChecks, []);
  for (const item of plan.plans) { assert.equal(item.args.length, 1); assert.ok(item.args[0].startsWith('Run this exact read-only document command')); }
  assert.deepEqual(await treeSnapshot(root), before);
});

test('PowerShell decodes the window data and the helper starts the CLI with the exact arguments', {skip: process.platform !== 'win32' && 'Windows PowerShell only'}, async t => {
  const {module, root, fakeCli, log} = await fixture(t);
  const encoded = module.encodeLaunch({agent: 'A', cli: 'claude', cwd: root, executable: process.execPath, args: [fakeCli, 'claude', '--model', 'm', PROMPT]});
  const script = module.windowsScript({encoded, nodeExecutable: process.execPath});
  const powershell = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {cwd: os.tmpdir(), encoding: 'utf8', timeout: 30000, env: {...process.env, FAKE_CLI_LOG: log, FAKE_CLI_EXIT: '5'}});
  assert.equal(result.status, 5, result.stderr);
  const [entry] = await entries(log);
  assert.deepEqual(entry.args, ['--model', 'm', PROMPT]);
  assert.equal(await realpath(entry.cwd), await realpath(root));
});
