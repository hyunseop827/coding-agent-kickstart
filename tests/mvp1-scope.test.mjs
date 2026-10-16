import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {createDefaults, normalizeConfig, validateConfig, buildPackageFiles} from '../web/package.mjs';
import {createDisabledHandoff} from '../web/handoff-model.mjs';
// Namespace imports: a missing stage switch or export fails its own assertions only.
import * as features from '../web/features.mjs';
import * as exportConfig from '../web/export-config.mjs';

const {WEB_RECORDS_AVAILABLE} = features;

// Stage 1 (MVP) scope of the generator page: the stage-2 "작업 현황" dashboard and
// the "웹 기록" option stay in the code but are not offered, and a ZIP never carries
// reporting settings even when an older saved configuration or backup selected them.
// Automatic handoff is stage 2 as well: its editor is hidden and the ZIP turns it off,
// while the browser copy and the JSON backup keep the user's stage graph.
// The page script runs against a minimal in-memory DOM; no server or browser is used.
// That generator is the archived stage-2 page now: web/stage2-builder.html, moved byte for byte from
// the old web/index.html and still loading app.mjs (docs/STAGE1_DESIGN.md 3.1). The new stage-1
// page in web/index.html is covered by tests/stage1-page.test.mjs.

const html = await readFile(new URL('../web/stage2-builder.html', import.meta.url), 'utf8');
const KEY = 'workflow-studio.config.v2', OPT_IN = 'workflow-studio.web-records-optin';
const reporting = {enabled:true, projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d', siteUrl:'https://records.example', transport:'https', apiUrl:'https://records.example/api'};

function openingTag(pattern) {
  const match = html.match(pattern);
  assert.ok(match, 'element not found: ' + pattern);
  return match[1];
}

test('the generator page ships with the dashboard menu, web-records option and sign-in hidden', () => {
  assert.equal(WEB_RECORDS_AVAILABLE, false, 'the stage-2 switch in web/features.mjs stays off in stage 1');
  const nav = openingTag(/(<nav\b[^>]*>)(?:(?!<\/nav>)[\s\S])*id="view-records"/);
  assert.match(nav, /\shidden[\s>]/, '작업 현황 menu (and its 점검 예정 label) must start hidden');
  const option = openingTag(/(<details\b[^>]*>)(?:(?!<\/details>)[\s\S])*id="include-web-records"/);
  assert.match(option, /\shidden[\s>]/, '웹 기록 함께 사용 option must start hidden');
  assert.match(openingTag(/(<section\b[^>]*id="records-panel"[^>]*>)/), /\shidden[\s>]/);
  assert.match(openingTag(/(<a\b[^>]*id="web-signin"[^>]*>)/), /\shidden[\s>]/);
  // The user guide describes only the stage-1 flow.
  const guide = openingTag(/(<dialog id="guide-dialog"[^>]*>[\s\S]*?<\/dialog>)/);
  assert.doesNotMatch(guide, /작업 현황|웹 기록|대시보드|CLI 연결/);
});

class FakeElement {
  constructor(tag = 'div') { Object.assign(this, {tagName:tag.toUpperCase(), children:[], dataset:{}, listeners:{}, attributes:{}, style:{}, options:[], hiddenWrites:[], isHidden:false}); this.classList = {add(){}, remove(){}, toggle(){}, contains:() => false}; }
  get hidden() { return this.isHidden; }
  set hidden(value) { this.hiddenWrites.push(Boolean(value)); this.isHidden = Boolean(value); }
  get firstChild() { return this.children[0]; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  removeEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  insertAdjacentElement() {} click() {} remove() {} focus() {} scrollIntoView() {} showModal() {} close() {}
}

let scenario = 0;
async function openPage(t, {stored = {}, hash = ''} = {}) {
  const elements = new Map(), downloads = [], requests = [], replaced = [];
  const storage = new Map(Object.entries(stored));
  const originals = Object.fromEntries(['document', 'window', 'location', 'history', 'localStorage', 'fetch', 'confirm', 'setTimeout'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const createObjectURL = URL.createObjectURL, revokeObjectURL = URL.revokeObjectURL, nativeTimeout = globalThis.setTimeout;
  const element = selector => { if (!elements.has(selector)) elements.set(selector, new FakeElement()); return elements.get(selector); };
  const location = new URL('https://generator.example/' + hash);
  const define = (name, value) => Object.defineProperty(globalThis, name, {value, configurable:true, writable:true});
  define('document', {
    body:new FakeElement('body'), hidden:false, listeners:{},
    querySelector:selector => selector.startsWith('#') ? element(selector) : null,
    querySelectorAll:() => [],
    createElement:tag => new FakeElement(tag), createTextNode:text => ({text}), createDocumentFragment:() => new FakeElement('fragment'),
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); },
  });
  define('window', {addEventListener() {}});
  define('location', location);
  define('history', {replaceState(state, title, url) { replaced.push(String(url)); const next = new URL(url, location.href); location.hash = next.hash; location.search = next.search; location.pathname = next.pathname; }});
  define('localStorage', {getItem:key => storage.has(key) ? storage.get(key) : null, setItem:(key, value) => storage.set(key, String(value)), removeItem:key => storage.delete(key)});
  define('fetch', async route => { requests.push(String(route)); throw new TypeError('Failed to fetch'); });
  define('confirm', () => true);
  // Toast and object-URL timers must not keep the test process alive.
  define('setTimeout', (callback, ms, ...args) => { const timer = nativeTimeout(callback, ms, ...args); timer.unref?.(); return timer; });
  URL.createObjectURL = blob => { downloads.push(blob); return 'blob:fixture-' + downloads.length; };
  URL.revokeObjectURL = () => {};
  t.after(() => {
    for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
    URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL;
  });
  await import(`../web/app.mjs?scenario=${++scenario}`);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  const fire = async (selector, type, event = {}) => { for (const listener of element(selector).listeners[type] ?? []) await listener(event); };
  return {element, downloads, requests, replaced, storage, location, fire};
}

function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), decoder = new TextDecoder(), files = new Map();
  for (let offset = 0; view.getUint32(offset, true) === 0x04034b50;) {
    const size = view.getUint32(offset + 18, true), nameLength = view.getUint16(offset + 26, true), extraLength = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength)), start = offset + 30 + nameLength + extraLength;
    files.set(name, decoder.decode(bytes.subarray(start, start + size)));
    offset = start + size;
  }
  return files;
}
async function downloadedZip(page) {
  const before = page.downloads.length;
  await page.fire('#download-zip', 'click');
  assert.equal(page.downloads.length, before + 1, 'ZIP download was not produced');
  return unzip(new Uint8Array(await page.downloads.at(-1).arrayBuffer()));
}
function expectLocalPackage(files, config) {
  const local = normalizeConfig(config); delete local.reporting;
  const expected = buildPackageFiles(local);
  assert.deepEqual([...files.keys()], expected.map(file => file.path));
  for (const file of expected) assert.equal(files.get(file.path), file.content, file.path);
  const saved = JSON.parse(files.get('.workflow/project.json'));
  assert.equal(Object.hasOwn(saved, 'reporting'), false);
  assert.deepEqual(saved, local);
  // Web records are named once as a stage-2 feature, not as an option left unselected (tests/mvp1-zip-text.test.mjs).
  assert.match(files.get('README-workflow.md'), /자동 인계와 작업 현황\(웹 기록\)은 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다/);
  assert.doesNotMatch(files.get('README-workflow.md'), /웹 기록은 선택하지 않았습니다/);
  return saved;
}
// createDefaults() turns automatic handoff on; the web-records cases use it switched off
// so that they compare only reporting. The handoff cases below keep the stage graph.
function customised({handoff = false} = {}) {
  const config = createDefaults();
  config.project = {name:'stage-one', context:'사용자가 작성한 배경'};
  config.workflows[0].agents[0].model = 'fixture-model-a';
  config.workflows[0].agents[1].cli = 'claude';
  config.workflows[0].agents[1].instructions = 'B가 직접 작성한 지침';
  config.workflows[0].commonInstructions = '사용자가 작성한 공통 지침';
  config.defaultWorkflowId = 'design-build';
  if (handoff) {
    config.workflows[0].handoff.maxTransitions = 7;
    config.workflows[0].handoff.stages[1].instructions = '사용자가 작성한 리뷰 단계 지침';
  } else for (const workflow of config.workflows) workflow.handoff = createDisabledHandoff();
  return config;
}
function withoutHandoff(config) {
  const copy = structuredClone(config);
  for (const workflow of copy.workflows) workflow.handoff = createDisabledHandoff();
  return copy;
}
// A stage-1 ZIP is byte for byte the package of the same settings with automatic handoff off,
// and its documents do not ask an agent to start the handoff runner.
function expectHandoffOffPackage(files, config) {
  const saved = expectLocalPackage(files, withoutHandoff(config));
  for (const workflow of saved.workflows) assert.deepEqual(workflow.handoff, createDisabledHandoff());
  for (const [path, content] of files) {
    if (/\/START-[AB]\.md$/.test(path)) { assert.match(content, /자동 인계가 꺼져 있습니다/, path); assert.doesNotMatch(content, /run --request-file|--detach/, path); }
    if (path.endsWith('/WORKFLOW.md')) { assert.match(content, /자동 인계는 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다/, path); assert.doesNotMatch(content, /실행 단계가 설정되지 않았습니다|최대 단계 실행 횟수/, path); }
  }
  return saved;
}
function elementsWithin(root) {
  const found = [];
  for (const child of root.children ?? []) if (child instanceof FakeElement) found.push(child, ...elementsWithin(child));
  return found;
}

test('opening #records directly stays on the generator, removes the hash and makes no record-server request', async t => {
  const page = await openPage(t, {hash:'#records'});
  assert.equal(page.location.hash, '');
  assert.deepEqual(page.replaced, ['/']);
  assert.equal(page.element('#records-panel').hiddenWrites.includes(false), false, 'dashboard panel must not open');
  assert.equal(page.element('#builder-workspace').hiddenWrites.includes(true), false, 'generator must stay visible');
  for (const selector of ['#view-tabs', '#view-records', '#records-option', '#web-signin']) assert.equal(page.element(selector).hiddenWrites.includes(false), false, selector + ' must stay hidden');
  assert.deepEqual(page.requests, [], 'the static generator never contacts a record server');
});

test('a saved configuration and opt-in with web records produce a local ZIP that keeps every other setting', async t => {
  const config = {...customised(), reporting};
  const stored = {[KEY]:JSON.stringify(config), [OPT_IN]:'true'};
  const page = await openPage(t, {stored});
  const saved = expectLocalPackage(await downloadedZip(page), config);
  assert.equal(saved.project.context, '사용자가 작성한 배경');
  assert.equal(saved.defaultWorkflowId, 'design-build');
  assert.equal(saved.workflows[0].agents[0].model, 'fixture-model-a');
  assert.equal(saved.workflows[0].agents[1].cli, 'claude');
  assert.equal(page.element('#include-web-records').hiddenWrites.length, 0);
  assert.deepEqual(page.requests, []);
  // Downloading does not rewrite the browser copy; its stage-2 reporting details stay available.
  // (Re-importing a backup made from this page replaces the copy and drops them.)
  assert.deepEqual(JSON.parse(page.storage.get(KEY)), config);
  assert.equal(page.storage.get(OPT_IN), 'true');
  // The JSON backup made from this page carries no reporting either.
  await page.fire('#export-config', 'click');
  const backup = JSON.parse(await page.downloads.at(-1).text());
  assert.equal(Object.hasOwn(backup, 'reporting'), false);
  assert.deepEqual(backup.workflows, normalizeConfig(config).workflows);
});

test('restoring a JSON backup that selected web records still produces a local ZIP', async t => {
  // An earlier visit had also ticked "웹 기록 함께 사용" in this browser.
  const page = await openPage(t, {stored:{[OPT_IN]:'true'}});
  const backup = {...customised(), reporting};
  backup.project.name = 'restored-project';
  backup.workflows[1].agents[0].model = 'fixture-model-restored';
  const text = JSON.stringify(backup);
  await page.fire('#config-file', 'change', {target:{files:[{size:text.length, text:async () => text}], value:''}});
  const saved = expectLocalPackage(await downloadedZip(page), backup);
  assert.equal(saved.project.name, 'restored-project');
  assert.equal(saved.workflows[1].agents[0].model, 'fixture-model-restored');
  assert.deepEqual(page.requests, []);
});

test('an ordinary configuration downloads the same local ZIP as before', async t => {
  const config = customised();
  const page = await openPage(t, {stored:{[KEY]:JSON.stringify(config)}});
  expectLocalPackage(await downloadedZip(page), config);
});

test('the automatic handoff area and its field help ship hidden while the other execution settings stay', () => {
  assert.equal(features.AUTO_HANDOFF_AVAILABLE, false, 'the stage-2 switch in web/features.mjs stays off in stage 1');
  for (const id of ['handoff-pane', 'handoff-summary', 'workflow-steps-handoff-help']) assert.match(openingTag(new RegExp(`(<[a-z]+\\b[^>]*\\sid="${id}"[^>]*>)`)), /\shidden[\s>]/, id + ' must start hidden');
  // "처음 대화할 담당" stays in the visible "세부 실행 설정"; the checkbox and stage editor sit in the hidden pane.
  assert.doesNotMatch(openingTag(/(<details\b[^>]*id="execution-settings"[^>]*>)/), /\shidden[\s>]/);
  const at = id => html.indexOf(`id="${id}"`), paneEnd = html.indexOf('</details>', at('handoff-pane'));
  assert.ok(at('execution-settings') < at('primary-agent') && at('primary-agent') < at('handoff-pane'));
  for (const id of ['handoff-enabled', 'handoff-off-note', 'handoff-editor', 'handoff-entry', 'handoff-max', 'handoff-timeout', 'stage-editors', 'add-stage']) assert.ok(at(id) > at('handoff-pane') && at(id) < paneEnd, id + ' must be inside the hidden pane');
  // The user guide describes only the stage-1 flow.
  const guide = openingTag(/(<dialog id="guide-dialog"[^>]*>[\s\S]*?<\/dialog>)/);
  assert.doesNotMatch(guide, /자동 인계|단계를 추가/);
});

test('the page never reveals the handoff area and still renders the model settings', async t => {
  const config = customised({handoff:true});
  config.defaultWorkflowId = 'build-review'; // open the workflow whose A has a saved model
  const page = await openPage(t, {stored:{[KEY]:JSON.stringify(config)}});
  for (const selector of ['#handoff-pane', '#handoff-summary', '#workflow-steps-handoff-help']) assert.equal(page.element(selector).hiddenWrites.includes(false), false, selector + ' must stay hidden');
  assert.equal(page.element('#execution-settings').hiddenWrites.includes(true), false);
  const fields = elementsWithin(page.element('#agent-editors')).filter(item => item.dataset.agentField);
  for (const agent of ['A', 'B']) for (const field of ['enabled', 'role', 'cli', 'instructions', 'model']) {
    const control = fields.find(item => item.dataset.agentId === agent && item.dataset.agentField === field);
    assert.ok(control && !control.isHidden && !control.disabled, `${agent} ${field} must stay editable`);
  }
  assert.equal(fields.find(item => item.dataset.agentId === 'A' && item.dataset.agentField === 'model').value, 'fixture-model-a');
  assert.deepEqual(page.element('#primary-agent').children.map(option => option.value), ['A', 'B']);
  assert.deepEqual(page.requests, []);
});

test('the automatic-work file edit mode is not shown in stage 1 and its saved value is kept', async t => {
  const config = customised();
  config.defaultWorkflowId = 'build-review';
  config.workflows[0].agents[1].editMode = 'project';
  const page = await openPage(t, {stored:{[KEY]:JSON.stringify(config)}});
  const elements = elementsWithin(page.element('#agent-editors'));
  assert.equal(elements.some(item => item.dataset.agentField === 'editMode'), false, 'the edit-mode select is stage 2 (AUTO_HANDOFF_AVAILABLE)');
  const summaries = elements.filter(item => item.tagName === 'SUMMARY').map(item => item.children.map(child => child.text ?? child.textContent ?? '').join('') || item.textContent);
  assert.ok(summaries.includes('모델 설정') && !summaries.some(text => /권한/.test(text ?? '')), JSON.stringify(summaries));
  // Hidden is not erased: the browser copy, the ZIP and the backup keep the saved value.
  assert.equal(JSON.parse(page.storage.get(KEY)).workflows[0].agents[1].editMode, 'project');
  const saved = expectLocalPackage(await downloadedZip(page), config);
  assert.equal(saved.workflows[0].agents[1].editMode, 'project');
  await page.fire('#export-config', 'click');
  assert.equal(JSON.parse(await page.downloads.at(-1).text()).workflows[0].agents[1].editMode, 'project');
  assert.deepEqual(page.requests, []);
});

test('a saved configuration with automatic handoff on downloads a handoff-off ZIP and keeps the stage graph in the browser copy and backup', async t => {
  const config = {...customised({handoff:true}), reporting};
  const page = await openPage(t, {stored:{[KEY]:JSON.stringify(config)}});
  assert.equal(page.element('#preview-package').disabled, false);
  const saved = expectHandoffOffPackage(await downloadedZip(page), config);
  // Every other setting reaches the ZIP unchanged.
  assert.equal(saved.project.context, '사용자가 작성한 배경');
  assert.equal(saved.defaultWorkflowId, 'design-build');
  assert.equal(saved.workflows[0].agents[0].model, 'fixture-model-a');
  assert.equal(saved.workflows[0].agents[1].cli, 'claude');
  assert.equal(saved.workflows[0].agents[1].instructions, 'B가 직접 작성한 지침');
  assert.equal(saved.workflows[0].commonInstructions, '사용자가 작성한 공통 지침');
  assert.equal(saved.workflows[0].agents[0].editMode, 'configured');
  // The browser copy is not rewritten: the stage graph stays for stage 2.
  assert.deepEqual(JSON.parse(page.storage.get(KEY)), config);
  // The backup keeps the user's handoff settings (not a secret), unlike web records.
  await page.fire('#export-config', 'click');
  const backup = JSON.parse(await page.downloads.at(-1).text());
  assert.equal(Object.hasOwn(backup, 'reporting'), false);
  assert.deepEqual(backup.workflows, normalizeConfig(config).workflows);
  assert.equal(backup.workflows[0].handoff.enabled, true);
  assert.equal(backup.workflows[0].handoff.maxTransitions, 7);
  assert.equal(backup.workflows[0].handoff.stages[1].instructions, '사용자가 작성한 리뷰 단계 지침');
  assert.deepEqual(page.requests, []);
});

test('a stage-1 ZIP from a saved configuration with automatic handoff on starts each CLI by the simple path', async t => {
  const page = await openPage(t, {stored:{[KEY]:JSON.stringify(customised({handoff:true}))}});
  const files = await downloadedZip(page);
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-mvp1-start-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  for (const [name, content] of files) { const target = path.join(root, name); await mkdir(path.dirname(target), {recursive:true}); await writeFile(target, content); }
  for (const workflowId of ['design-build', 'build-review']) {
    const result = spawnSync(process.execPath, [path.join(root, 'workflow.mjs'), 'start', '--dry-run', '--workflow', workflowId], {cwd:os.tmpdir(), encoding:'utf8', timeout:25000});
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.startMode, 'simple', workflowId);
    assert.equal(Object.hasOwn(plan, 'bindingChecks'), false);
    assert.equal(plan.plans.length, 2);
    for (const item of plan.plans) {
      assert.deepEqual(item.args, [...(item.model ? ['--model', item.model] : []), item.prompt]);
      for (const token of ['--session-id', '--settings', '--remote', 'resume']) assert.ok(!item.args.includes(token), token);
      assert.doesNotMatch(item.prompt, /run --request-file|--detach/);
    }
  }
  // Its guide describes only the simple start: no version pin, native connection or automatic closing.
  const readme = files.get('README-workflow.md');
  for (const pattern of [/2\.1\.29/, /app-server/, /hook/i, /자동 종료/, /native/i]) assert.doesNotMatch(readme, pattern);
  assert.match(readme, /특정 CLI 버전을 요구하지 않/);
  assert.deepEqual(page.requests, []);
});

test('restoring a JSON backup with automatic handoff on previews and downloads it off, and a backup from this page keeps the graph', async t => {
  const page = await openPage(t);
  const backup = customised({handoff:true});
  backup.project.name = 'restored-handoff';
  backup.workflows[1].agents[0].model = 'fixture-model-restored';
  // A hidden graph this page cannot edit: no valid entry stage and a dangling route.
  backup.workflows[1].handoff.entryStageId = 'missing-stage';
  backup.workflows[1].handoff.stages[0].done = 'gone';
  assert.notDeepEqual(validateConfig(backup), [], 'the fixture has stage-graph errors');
  const text = JSON.stringify(backup);
  await page.fire('#config-file', 'change', {target:{files:[{size:text.length, text:async () => text}], value:''}});
  assert.deepEqual(JSON.parse(page.storage.get(KEY)).workflows, normalizeConfig(backup).workflows, 'the browser copy keeps the restored graph');
  // The preview shows the handoff-off configuration; hidden stage errors do not block it.
  assert.equal(page.element('#preview-package').disabled, false);
  await page.fire('#preview-package', 'click');
  const projectFile = page.element('#preview-files').children.find(button => button.textContent === '.workflow/project.json');
  for (const listener of projectFile.listeners.click) listener();
  for (const workflow of JSON.parse(page.element('#preview-text').textContent).workflows) assert.deepEqual(workflow.handoff, createDisabledHandoff());
  const saved = expectHandoffOffPackage(await downloadedZip(page), backup);
  assert.equal(saved.project.name, 'restored-handoff');
  assert.equal(saved.workflows[1].agents[0].model, 'fixture-model-restored');
  // Re-importing a backup made by this page keeps the stage graph (web records would be dropped).
  await page.fire('#export-config', 'click');
  const exported = await page.downloads.at(-1).text();
  assert.deepEqual(JSON.parse(exported).workflows, normalizeConfig(backup).workflows);
  await page.fire('#config-file', 'change', {target:{files:[{size:exported.length, text:async () => exported}], value:''}});
  assert.deepEqual(JSON.parse(page.storage.get(KEY)).workflows, normalizeConfig(backup).workflows);
  expectHandoffOffPackage(await downloadedZip(page), backup);
  assert.deepEqual(page.requests, []);
});

test('the download configuration turns handoff off without touching the input; the backup and the stage-2 path keep it', () => {
  const config = customised({handoff:true}), original = structuredClone(config);
  const local = exportConfig.configurationForDownload(config);
  assert.deepEqual(local, normalizeConfig(withoutHandoff(config)));
  assert.deepEqual(config, original, 'the saved configuration is not modified');
  assert.deepEqual(validateConfig(local), []);
  assert.deepEqual(exportConfig.configurationForBackup(config), normalizeConfig(config));
  assert.deepEqual(exportConfig.configurationForDownload(config, {autoHandoffAvailable:true}), normalizeConfig(config));
  // Web records keep their own rule in both: only an explicit choice with the stage-2 feature.
  const withRecords = {...config, reporting};
  assert.equal(Object.hasOwn(exportConfig.configurationForBackup(withRecords, {includeWebRecords:true}), 'reporting'), false);
  assert.deepEqual(exportConfig.configurationForBackup(withRecords, {includeWebRecords:true, webRecordsAvailable:true}).reporting, reporting);
  assert.equal(Object.hasOwn(exportConfig.configurationForDownload(withRecords, {includeWebRecords:true}), 'reporting'), false);
});
