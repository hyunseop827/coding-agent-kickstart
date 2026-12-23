// Browser end-to-end tests of the stage-1 page as deployed: the built dist/ on a static server,
// opened in headless Chromium at desktop (1440px) and mobile (390px) widths. They cover the flow a
// user takes (OS, project, 1-4 agents or a template, CLI and model, download, reload), check the
// downloaded ZIPs entry by entry, unpack the macOS and the Linux one into a path with a space and Korean
// text and run its `./workflow --dry-run` with stub commands (no real CLI, no window).
// The server sends the site's security headers (dist/_headers), so a Content-Security-Policy
// violation fails a test, and axe-core checks accessibility in the main page states. A template list
// is injected by replacing the page's stage1-templates.mjs module in the browser (page.route).
// Run from the repository root: npm run test:e2e (builds dist/ first).
import {after, before, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
import {mkdtemp, mkdir, readFile, readdir, realpath, rm, stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {STAGE1_STORAGE_KEY, AGENT_IDS, createStage1Blank} from '../web/stage1-config.mjs';
import {STAGE1_TEMPLATES, validateTemplates} from '../web/stage1-templates.mjs';
import {buildStage1Files} from '../web/stage1-package.mjs';
import {makeStubs, baseEnv, calls} from '../tests/stage1-posix-fixture.mjs';
import {startStaticServer, headersFor, readZip, unixMode, extractTo, observe, runAxe, saveFailureEvidence, resultsRoot, distRoot} from './support.mjs';

const KEY = STAGE1_STORAGE_KEY, UNREADABLE = KEY + '.unreadable';
const V1 = 'workflow-studio.config.v1', V2 = 'workflow-studio.config.v2';
const viewports = {
  desktop:{viewport:{width:1440, height:900}},
  mobile:{viewport:{width:390, height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:2},
};
// axe-core checks it cannot decide by itself, accepted only for these reasons (axe's message keys):
// color contrast of a text box that another box overlaps, only in a dialog (elmPartiallyObscuring); of text of
// non-letter glyphs only, only in aria-hidden decorations (nonBmp); and of text over the blurred band
// behind the top bar, only inside the top bar (pseudoContent: the .topbar::before band on wide screens; the theme
// menu is a popover in that bar, drawn in the top layer on its own --surface, which axe does not know). The
// contrast of every text and background color pair of both themes is measured by
// tests/theme-tokens.test.mjs (numbers in docs/UI_THEME.md). Any other undecided check, reason or place fails.
const AXE_NEEDS_REVIEW = {
  'color-contrast':node => ({elmPartiallyObscuring:node.place === 'dialog', nonBmp:node.hidden, pseudoContent:node.place === 'topbar'})[node.reason] === true,
};
// A template list for the template flow (three agents, and one without common instructions); the shipped list is tested as it ships.
const FIXTURE_TEMPLATES = [
  {id:'review-flow', name:'설계·구현·리뷰', description:'세 담당이 차례로 일합니다.', commonInstructions:'템플릿 공통 지침: 작게 나눠 진행합니다.\n',
    agents:[
      {id:'A', roleName:'설계', roleDocument:'# 설계 담당\n\n요구를 정리하고 설계를 남깁니다.\n'},
      {id:'B', roleName:'구현', roleDocument:'구현 문서\n- 테스트를 먼저 씁니다.'},
      {id:'C', roleName:'리뷰', roleDocument:'리뷰 문서: `코드`와 $(x), 100% 같은 글자도 그대로 둡니다.'},
    ]},
  {id:'solo', name:'혼자 하기', agents:[{id:'A', roleName:'혼자', roleDocument:'혼자 하는 문서'}]},
];
const LIST_LINE = 'export const STAGE1_TEMPLATES=Object.freeze([DESIGN_BUILD_VERIFY,DESIGN_BUILD_SELF_REVIEW,QUICK_MVP,SECURITY_REVIEW,ORCHESTRATION]);';

let server, browser;
before(async () => {
  // Evidence from an earlier run must not be mistaken for this one.
  await rm(resultsRoot, {recursive:true, force:true});
  assert.deepEqual(validateTemplates(FIXTURE_TEMPLATES), [], 'the fixture templates are valid');
  server = await startStaticServer();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  // The server's own log: nothing asked for an API route, a favicon file or a stage-2 module.
  assert.deepEqual(server?.requests.filter(item => item.path.startsWith('/api')) ?? [], [], 'static server saw /api requests');
  assert.deepEqual(server?.requests.filter(item => item.path === '/favicon.ico') ?? [], [], 'static server saw /favicon.ico requests');
  assert.deepEqual(server?.requests.filter(item => ['/package.mjs', '/app.mjs', '/records.mjs'].includes(item.path)) ?? [], [], 'static server saw stage-2 module requests');
  assert.ok(server?.requests.some(item => item.path === '/stage1-app.mjs' && item.status === 200), 'static server served /stage1-app.mjs');
});

/** One fresh browser context per test (empty browser storage). On failure the screenshot and
 * page log go to e2e/test-results/ before the error is rethrown. */
async function withPage(t, options, body) {
  const context = await browser.newContext({...options, acceptDownloads:true});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const observer = await observe(page, server.origin);
  const temporary = [];
  const tempDir = async prefix => { const dir = await mkdtemp(path.join(os.tmpdir(), prefix)); temporary.push(dir); return dir; };
  try {
    await body({page, context, observer, tempDir});
  } catch (error) {
    const saved = await saveFailureEvidence(t.fullName ?? t.name, page, observer, error).catch(saveError => ['evidence not saved: ' + saveError.message]);
    t.diagnostic('failure evidence: ' + saved.join(', '));
    throw error;
  } finally {
    await context.close();
    for (const dir of temporary) await rm(dir, {recursive:true, force:true});
  }
}

/** Opens the page and waits until stage1-app.mjs has rendered the file tree. */
async function openGenerator(page) {
  await page.goto(server.origin + '/');
  await waitForRender(page);
}
async function waitForRender(page) {
  await page.waitForFunction(() => /개 파일$/.test(document.querySelector('#file-count')?.textContent ?? ''));
}

/** Serves stage1-templates.mjs with `templates` as its list (the rest of the module as built), with
 * the host's headers for that path. Call before page.goto. */
async function injectTemplates(page, templates) {
  const original = await readFile(path.join(distRoot, 'stage1-templates.mjs'), 'utf8');
  assert.ok(original.includes(LIST_LINE), 'the built module still declares its list on this line');
  const body = original.replace(LIST_LINE, `export const STAGE1_TEMPLATES=Object.freeze(${JSON.stringify(templates)});`);
  const headers = {...headersFor(server.rules, '/stage1-templates.mjs'), 'content-type':'text/javascript; charset=utf-8', 'cache-control':'no-store'};
  await page.route('**/stage1-templates.mjs', route => route.fulfill({status:200, headers, body}));
}

function requestPaths(observer) {
  return observer.log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).origin === server.origin).map(item => new URL(item.url).pathname);
}
function assertCleanRun(observer) {
  assert.deepEqual(observer.apiRequests(), [], '/api requests');
  assert.deepEqual(observer.foreignRequests(), [], 'requests to another origin');
  assert.deepEqual(observer.failures(), [], 'failed requests or error responses');
  assert.deepEqual(observer.log.errors, [], 'uncaught page errors');
  assert.deepEqual(observer.cspViolations(), [], 'Content-Security-Policy violations (dist/_headers)');
  assert.deepEqual(observer.headerWarnings(), [], 'console messages about the response headers');
  assert.deepEqual(observer.consoleErrors(), [], 'console errors');
  // The page loads its own controller and never a stage-2 module.
  const paths = requestPaths(observer);
  assert.ok(paths.includes('/stage1-app.mjs'), 'the page loaded /stage1-app.mjs');
  for (const forbidden of ['/package.mjs', '/app.mjs', '/records.mjs', '/features.mjs', '/connection.css']) assert.ok(!paths.includes(forbidden), 'the page asked for ' + forbidden);
  assert.deepEqual(paths.filter(item => item.startsWith('/api') || /-template\.mjs$|^\/handoff-/.test(item)), [], 'stage-2 or API requests');
}

/** No text of the page (dialogs included) or its description mentions the stage-2 start. */
async function assertNoStageTwoText(page) {
  const texts = await page.evaluate(() => [document.documentElement.textContent, document.body.innerText, document.querySelector('meta[name="description"]').content]);
  for (const text of texts) {
    assert.doesNotMatch(text, /node workflow\.mjs|workflow\.mjs|Node\.js/i);
    assert.doesNotMatch(text, /Windows Terminal|웹 기록|자동 인계|작업 현황/);
  }
}

async function focusedId(page) {
  return page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
}

/** axe-core on the page as it is now: no violation, and nothing undecided but AXE_NEEDS_REVIEW. */
async function assertAccessible(page, state, reviewed) {
  const result = await runAxe(page);
  assert.deepEqual(result.violations, [], `${state}: axe-core ${result.version} violations`);
  const undecided = result.incomplete.flatMap(rule => rule.why.filter(node => !AXE_NEEDS_REVIEW[rule.id]?.(node)).map(node => ({id:rule.id, ...node})));
  assert.deepEqual(undecided, [], `${state}: axe-core ${result.version} checks left undecided`);
  for (const rule of result.incomplete) {
    const reasons = Object.entries(Object.groupBy(rule.why, node => node.reason)).map(([reason, nodes]) => `${reason} ×${nodes.length}`);
    reviewed.push(`${state} ${rule.id} (${reasons.join(', ')})`);
  }
}

/** assertAccessible in the light and the dark theme. The page follows the system theme (a fresh
 * context has no stored choice), so the emulated color scheme switches it; light is restored. */
async function assertAccessibleInBothThemes(page, state, reviewed) {
  for (const scheme of ['light', 'dark']) {
    await useSystemTheme(page, scheme);
    await assertAccessible(page, `${state} (${scheme})`, reviewed);
  }
  await useSystemTheme(page, 'light');
}
async function useSystemTheme(page, scheme) {
  await page.emulateMedia({colorScheme:scheme});
  await page.waitForFunction(value => document.documentElement.dataset.theme === value, scheme);
}
/** Emulates the OS scheme and waits until the page has seen it: the media query matches and a frame
 * has passed, so a MediaQueryList change event (delivered with the next frame) has already run. */
async function emulateScheme(page, scheme) {
  await page.emulateMedia({colorScheme:scheme});
  await page.waitForFunction(value => matchMedia('(prefers-color-scheme: light)').matches === (value === 'light'), scheme);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve))));
}

/** Runs `check` with the viewport at `width` x `height`, then restores the viewport. */
async function atSize(page, width, height, check) {
  const size = page.viewportSize();
  await page.setViewportSize({width, height});
  try { await check(); } finally { await page.setViewportSize(size); }
}
/** The same at `width` only (same height). */
const atWidth = (page, width, check) => atSize(page, width, page.viewportSize().height, check);

// Measured against the configured width: with mobile emulation Chromium widens the layout
// viewport (innerWidth) to fit content that overflows, so innerWidth alone hides the problem.
async function assertNoHorizontalOverflow(page, label) {
  const width = page.viewportSize().width;
  const sizes = await page.evaluate(() => ({
    client:document.documentElement.clientWidth, inner:window.innerWidth, document:document.documentElement.scrollWidth, body:document.body.scrollWidth,
    wide:[...document.querySelectorAll('body *')].filter(item => { const box = item.getBoundingClientRect(); return box.width > 0 && box.right > document.documentElement.clientWidth + 1 && getComputedStyle(item).position !== 'fixed'; }).slice(0, 5).map(item => item.id || item.className || item.tagName),
  }));
  assert.ok(sizes.client <= width && sizes.inner <= width && sizes.document <= width && sizes.body <= width, `${label}: horizontal overflow beyond ${width}px ${JSON.stringify(sizes)}`);
}

/** Chromium's own accessibility node for `selector` (role, name, description), read through the DevTools
 * protocol: the names a screen reader gets, CSS generated content included. */
async function chromeAccessibility(page, selector) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const {root} = await cdp.send('DOM.getDocument', {depth:0});
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId, selector});
    assert.ok(nodeId, selector + ' exists');
    const {node} = await cdp.send('DOM.describeNode', {nodeId});
    const {nodes} = await cdp.send('Accessibility.getPartialAXTree', {backendNodeId:node.backendNodeId, fetchRelatives:false});
    const own = nodes.find(item => item.backendDOMNodeId === node.backendNodeId) ?? nodes[0];
    return {role:own.role?.value, name:own.name?.value ?? '', description:own.description?.value ?? ''};
  } finally { await cdp.detach(); }
}
/** The accessible names Chromium gives every <summary> (disclosure) on the page. */
async function chromeSummaryNames(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    return nodes.filter(item => item.role?.value === 'DisclosureTriangle' && !item.ignored).map(item => item.name?.value ?? '');
  } finally { await cdp.detach(); }
}

/** What the form shows now: checked radios, CLI selects and the agent cards on the screen. */
async function shownForm(page) {
  return page.evaluate(() => ({
    os:[...document.querySelectorAll('input[name="target-os"]:checked')].map(item => item.value),
    count:[...document.querySelectorAll('input[name="agent-count"]:checked')].map(item => Number(item.value)),
    clis:Object.fromEntries(['A', 'B', 'C'].map(id => [id, document.querySelector('#cli-' + id).value])),
    cards:['A', 'B', 'C'].filter(id => !document.querySelector('#agent-card-' + id).hidden),
  }));
}

/** Ids of the controls that are visible right now, among `ids`. */
async function visibleIds(page, ids) {
  const shown = [];
  for (const id of ids) if (await page.locator('#' + id).isVisible()) shown.push(id);
  return shown;
}

/** Fills a complete custom configuration: every step is chosen by hand, as the page starts blank (CLIs
 * default to A Claude Code, B Codex, C Claude Code, D Codex here). */
const TEST_CLIS = ['claude', 'codex', 'claude', 'codex'];
async function fillCustom(page, {os, name, context = '', count = 2, clis = [], models = []}) {
  await page.locator(`#os-${os}`).check();
  await page.locator('#project-name').fill(name);
  if (context) await page.locator('#project-context').fill(context);
  await page.locator('#mode-custom').check();
  await page.locator(`#count-${count}`).check();
  for (const [index, id] of AGENT_IDS.slice(0, count).entries()) {
    await page.locator(`#role-name-${id}`).fill(`${id} 역할`);
    await page.locator(`#role-doc-${id}`).fill(`# ${id} 역할 문서\n\n${id} 담당이 할 일입니다.\n`);
    await page.locator(`#cli-${id}`).selectOption(clis[index] ?? TEST_CLIS[index]);
    if (models[index] !== undefined) await chooseModel(page, id, models[index]);
  }
}
/** Sets an agent's model as a person would: CLI 기본값 for none, the alias itself when the select offers it, and
 * otherwise 직접 입력… and the model ID typed into the field it shows. */
async function chooseModel(page, id, model) {
  const choice = page.locator(`#model-choice-${id}`);
  const offered = await choice.locator('option').evaluateAll(items => items.map(item => item.value));
  if (offered.includes(model)) { await choice.selectOption(model); return; }
  await choice.selectOption('_custom');
  await page.locator(`#model-${id}`).fill(model);
}

/** 설정 진행 as shown: the count, the title and each step's [done, value, mark]; plus the top bar's workspaces. */
async function shownProgress(page) {
  return page.evaluate(() => ({
    count:document.querySelector('#progress-count').textContent, title:document.querySelector('#progress-title').textContent,
    steps:['os', 'project', 'workflow', 'agents'].map(step => [document.getElementById('progress-' + step).dataset.done, document.getElementById(`progress-${step}-value`).textContent, document.getElementById(`progress-${step}-mark`).textContent]),
    workspaces:['os', 'project', 'workflow', 'agents'].map(step => document.getElementById('ws-' + step).dataset.done),
    zipDisabled:document.querySelector('#download-zip').getAttribute('aria-disabled'),
  }));
}

/** Clicks a button that is aria-disabled while the steps are incomplete. Playwright counts aria-disabled as
 * disabled and would wait, so the click is forced, after checking that the button is visible and is what a
 * pointer at its center would hit, as a person clicking it would. */
async function clickUnavailable(page, selector) {
  const button = page.locator(selector);
  assert.ok(await button.isVisible(), selector + ' visible');
  await button.scrollIntoViewIfNeeded();
  const hit = await button.evaluate(item => { const box = item.getBoundingClientRect(); const found = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return found === item || item.contains(found) ? null : (found?.outerHTML.slice(0, 160) ?? 'nothing') + ' ' + JSON.stringify(box); });
  assert.equal(hit, null, selector + ' is covered');
  await button.click({force:true});
}

/** Clicks ZIP 다운로드 (or presses Enter on it) and returns the suggested name and the entries. */
async function downloadZip(page, tempDir, {keyboard = false} = {}) {
  const button = page.locator('#download-zip');
  if (keyboard) await button.focus();
  const [download] = await Promise.all([page.waitForEvent('download'), keyboard ? page.keyboard.press('Enter') : button.click()]);
  assert.equal(await download.failure(), null);
  const file = path.join(await tempDir('workflow-e2e-download-'), download.suggestedFilename());
  await download.saveAs(file);
  return {name:download.suggestedFilename(), files:readZip(await readFile(file))};
}

/** The ZIP is exactly what the stage-1 packaging builds from the stored state: one root folder, the
 * same file set and bytes, no Node.js runner, and every entry made by Unix: `workflow` 0755, the rest 0644. */
async function assertStageOneZip(page, files, {templates} = {}) {
  const stored = JSON.parse(await page.evaluate(key => sessionStorage.getItem(key), KEY));
  const expected = buildStage1Files(stored, templates ? {templates} : {});
  const folder = expected[0].path.split('/')[0];
  assert.equal(folder, stored.project.name);
  assert.deepEqual([...files.keys()], expected.map(file => file.path), 'ZIP file list and order');
  for (const file of expected) assert.equal(files.get(file.path).toString('utf8'), file.content, file.path);
  for (const name of files.keys()) {
    assert.ok(name.startsWith(folder + '/'), name + ' is under the root folder');
    assert.doesNotMatch(name, /\.mjs$|node_modules/, name);
    const attributes = files.attributes.get(name), executable = name === folder + '/workflow';
    assert.equal(unixMode(attributes), executable ? 0o755 : 0o644, name + ' mode');
    assert.deepEqual(attributes, {versionMadeBy:0x0314, externalAttributes:((executable ? 0o100755 : 0o100644) << 16) >>> 0}, name);
  }
  return {stored, folder};
}

for (const [label, options] of Object.entries(viewports)) {
  describe(`${label} ${options.viewport.width}px`, () => {
    test('first view: metadata, axe-clean, no horizontal overflow, OS choices by keyboard, the usage dialog, stage-1 modules only', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        assert.match(await page.title(), /Workflow Studio/);
        assert.equal(await page.locator('html').getAttribute('lang'), 'ko');
        assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /ZIP[\s\S]*\.\/workflow[\s\S]*가제/);
        assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), 'dark light');
        assert.match(await page.locator('link[rel="icon"]').getAttribute('href'), /^data:image\/svg\+xml,%3Csvg /);
        for (const selector of ['#builder-intro h1', '#builder-workspace', '#os-macos', '#project-name', '#mode-template', '#mode-custom', '#download-zip', '#guide-button', '#file-tree', '#next-steps', '#copy-command', '#progress-heading', '#progress-count']) assert.ok(await page.locator(selector).isVisible(), selector + ' visible');
        // Blank: no OS, work mode, count or CLI is chosen, so no agent is on the screen and 설정 진행 says 0/4.
        assert.deepEqual(await visibleIds(page, ['template-pane', 'custom-pane', 'count-2', 'agent-card-A', 'fetch-body']), []);
        assert.equal(await page.locator('#builder-workspace input[type="radio"]:checked').count(), 0);
        assert.ok(await page.locator('#agents-empty').isVisible());
        assert.deepEqual(await shownProgress(page), {count:'0/4', title:'4단계 남음', steps:[['false', '아직', '남음'], ['false', '아직', '남음'], ['false', '아직', '남음'], ['false', '아직', '남음']], workspaces:['false', 'false', 'false', 'false'], zipDisabled:'true'});
        assert.equal(await page.locator('#file-count').textContent(), '6개 파일');
        assert.equal(await page.locator('#file-tree .tree-root').textContent(), '프로젝트 이름/');
        // The drawn +/− markers are not read: folder disclosures are named by the folder only.
        assert.deepEqual((await chromeSummaryNames(page)).sort(), ['.workflow/']);
        // Every window title chip sits on its own window's top border.
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.panel-title')].filter(item => item.checkVisibility()).filter(item => {
          const chip = item.getBoundingClientRect(), panel = item.closest('.panel').getBoundingClientRect();
          return Math.abs(chip.top + chip.height / 2 - panel.top) > 3 || chip.left < panel.left || chip.right > panel.right;
        }).map(item => item.id)), []);
        // 설정 진행 is read as a heading and a list; it is not a live region.
        assert.deepEqual(await chromeAccessibility(page, '#progress-heading').then(node => [node.role, node.name]), ['heading', '설정 진행']);
        assert.equal(await page.locator('#progress-panel [aria-live], #progress-panel [role="status"]').count(), 0);
        // Nothing on the page moves: no running animation or transition.
        assert.deepEqual(await page.evaluate(() => document.getAnimations().length), 0);
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'first view', reviewed);
        await assertNoHorizontalOverflow(page, 'first view');
        if (label === 'mobile') await atWidth(page, 320, () => assertNoHorizontalOverflow(page, 'first view at 320px'));
        await assertNoStageTwoText(page);

        // OS: nothing chosen; arrow keys move through the three choices and around.
        assert.deepEqual(await page.locator('input[name="target-os"]').evaluateAll(items => items.map(item => [item.value, item.checked, item.disabled])), [['macos', false, false], ['windows', false, false], ['linux', false, false]]);
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.className), 'skip-link');
        await page.keyboard.press('Enter');
        assert.equal(await focusedId(page), 'builder-workspace');
        await page.keyboard.press('Tab');
        assert.equal(await focusedId(page), 'os-macos', 'the OS group is the first stop');
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedId(page), 'os-windows');
        assert.equal(await page.locator('#os-windows').isChecked(), true);
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedId(page), 'os-linux');
        assert.equal(await page.locator('#os-linux').isChecked(), true);
        assert.match(await page.locator('#next-steps-os').textContent(), /^Linux에서/);
        assert.match(await page.locator('#fetch-window').textContent(), /^\.\/workflow를 실행한 터미널 앱$/);
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedId(page), 'os-macos', 'and back to the first');
        assert.equal(await page.locator('#os-macos').isChecked(), true);
        await page.keyboard.press('Tab');
        assert.equal(await focusedId(page), 'project-name', 'Tab leaves the group for 02 프로젝트');
        assert.equal(JSON.parse(await page.evaluate(key => sessionStorage.getItem(key), KEY)).os, 'macos');
        assert.match(await page.locator('#next-steps-os').textContent(), /^macOS에서/);
        assert.deepEqual((await shownProgress(page)).steps[0], ['true', 'macOS', '완료']);
        assert.equal(await page.locator('#fetch-body').isVisible(), true, 'the OS summary appears');
        // Choosing the rest shows the agents; the optional tag stays outside the label: "A 담당 모델", not "A 담당 모델 선택".
        await page.locator('#mode-custom').check();
        await page.locator('#count-2').check();
        await page.locator('#cli-A').selectOption('claude');
        await page.locator('#cli-B').selectOption('codex');
        await page.locator('#model-choice-B').selectOption('_custom');
        await page.reload();
        await waitForRender(page);
        assert.deepEqual((await chromeSummaryNames(page)).sort(), ['.workflow/', 'agents/', 'start/']);
        assert.deepEqual(await chromeAccessibility(page, '#model-choice-A').then(node => [node.role, node.name]), ['combobox', 'A 담당 모델']);
        // 직접 입력… with nothing typed yet is this page's choice only (the state has no model), so after a reload B shows CLI 기본값.
        assert.deepEqual(await page.evaluate(() => [document.querySelector('#model-choice-B').value, document.querySelector('#model-custom-B').hidden]), ['', true]);
        await page.locator('#model-choice-B').selectOption('_custom');
        assert.deepEqual(await chromeAccessibility(page, '#model-B').then(node => [node.role, node.name]), ['textbox', 'B 담당 모델 ID']);
        await assertNoHorizontalOverflow(page, 'agents shown');

        // The usage dialog: native, named, focus inside, Escape closes it and focus returns to 사용법.
        const dialog = page.getByRole('dialog', {name:'시작하기'});
        await page.locator('#guide-button').click();
        await dialog.waitFor({state:'visible'});
        assert.equal(await page.evaluate(() => document.activeElement?.dataset.closeDialog), 'guide-dialog', 'focus is on the dialog close button');
        const text = await dialog.innerText();
        assert.match(text, /\.\/workflow/);
        assert.match(text, /cmd\(명령 프롬프트\)에서는 workflow/);
        await assertAccessibleInBothThemes(page, 'usage dialog', reviewed);
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        assert.equal(await focusedId(page), 'guide-button', 'focus returns to the button that opened the dialog');
        await page.locator('#guide-button').focus();
        await page.keyboard.press('Enter');
        await dialog.waitFor({state:'visible'});
        await dialog.locator('[data-close-dialog="guide-dialog"]').click();
        await dialog.waitFor({state:'hidden'});
        t.diagnostic('axe-core left for review: ' + (reviewed.join(', ') || 'none'));
        assertCleanRun(observer);
      });
    });

    if (label === 'desktop') test('the columns: 설정 진행 is pinned in a column of its own and nothing passes under it, so ZIP 다운로드 is never covered; the rest flows with the page and is never cut, focus stops clear of the top bar, and a click on blank space draws no frame', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        await fillCustom(page, {os:'macos', name:'column-app', count:4});
        // Scrolls the whole page in 40px steps. At every step: 설정 진행's top against where it should be (`pinned`: at rest,
        // then stuck 84px down, its title chip clear of the top bar and the whole window on screen; otherwise moving with
        // the page), every window that touches it, and every point of ZIP 다운로드 on screen below the top bar that a
        // pointer would not hit (the last pixel row is left out: elementFromPoint finds nothing on its lower half).
        const scan = pinned => page.evaluate(sticks => {
          const box = item => item.getBoundingClientRect(), panel = document.querySelector('#progress-panel'), zip = document.querySelector('#download-zip');
          const others = [...document.querySelectorAll('.panel')].filter(item => item !== panel), found = {steps:0, zipSeen:0, moved:[], touching:[], covered:[], cut:[]}, chip = document.querySelector('#progress-heading');
          scrollTo(0, 0);
          const rest = box(panel).top, zipRest = box(zip).top;
          for (let y = 0; y <= document.documentElement.scrollHeight - innerHeight; y += 40, found.steps++) {
            scrollTo(0, y);
            const at = box(panel), button = box(zip), bar = Math.max(0, box(document.querySelector('.topbar')).bottom);
            if (Math.abs(at.top - (sticks ? Math.max(84, rest - y) : rest - y)) > 1 || Math.abs(button.top - (zipRest - y)) > 1) found.moved.push([y, Math.round(at.top), Math.round(button.top)]);
            if (sticks && (at.bottom > innerHeight || box(chip).top < bar - 1)) found.cut.push([y, Math.round(box(chip).top), Math.round(at.bottom)]);
            for (const item of others) { const other = box(item); if (other.left < at.right && at.left < other.right && other.top < at.bottom && at.top < other.bottom) found.touching.push([y, item.id || item.className]); }
            for (const px of [button.left + 24, button.left + button.width / 2, button.right - 24]) for (const py of [button.top + 2, button.top + button.height / 2, button.bottom - 2]) {
              if (py <= bar || py >= innerHeight - 1) continue;
              found.zipSeen++;
              const hit = document.elementFromPoint(px, py);
              if (hit !== zip) found.covered.push([y, Math.round(px), Math.round(py), hit?.id || hit?.className || hit?.tagName]);
            }
          }
          scrollTo(0, 0);
          return {...found, steps:found.steps > 5, zipSeen:found.zipSeen > 9};
        }, pinned);
        const clean = {steps:true, zipSeen:true, moved:[], touching:[], covered:[], cut:[]};
        /** At the top of the page, where the windows start: [left, top] of 설정 진행, 01 개발 OS and ZIP 미리보기; and list lines of 설정 진행 whose mark left its name's line. */
        const places = () => page.evaluate(() => (scrollTo(0, 0), {
          ...Object.fromEntries([['progress', '#progress-panel'], ['steps', '#os-section'], ['files', '.export-panel']].map(([name, selector]) => { const box = document.querySelector(selector).getBoundingClientRect(); return [name, [Math.round(box.left), Math.round(box.top)]]; })),
          position:getComputedStyle(document.querySelector('#progress-panel')).position,
          broken:[...document.querySelectorAll('.progress-list li')].filter(item => Math.abs(item.querySelector('.progress-name').getBoundingClientRect().bottom - item.querySelector('.progress-mark').getBoundingClientRect().bottom) > 4).map(item => item.id),
        }));
        // Three columns, from the narrowest width that has them: 설정 진행, the steps and the files start on one line, left to right.
        for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 720], [1181, 700]]) await atSize(page, width, height, async () => {
          assert.deepEqual(await scan(true), clean, `three columns at ${width}x${height}`);
          const {progress, steps, files, position, broken} = await places();
          assert.deepEqual([position, broken, progress[1] === steps[1], files[1] === steps[1], progress[0] < steps[0], steps[0] < files[0]], ['sticky', [], true, true, true, true], `three columns at ${width}px`);
          await assertNoHorizontalOverflow(page, `three columns at ${width}px`);
        });
        // The page is wider than its content at 1920px: the top bar, the windows and the bottom bar share its two edges.
        await atSize(page, 1920, 1080, async () => assert.deepEqual(await page.evaluate(() => {
          const edge = (selector, side) => Math.round(document.querySelector(selector).getBoundingClientRect()[side]);
          return {left:['.bar-left', '#progress-panel', '.bottom-bar'].map(item => edge(item, 'left') - edge('.intro', 'left')), right:['.top-actions', '.export-panel', '.bottom-bar'].map(item => edge(item, 'right') - edge('.intro', 'right')), margin:edge('.intro', 'left') > 100};
        }), {left:[0, 0, 0], right:[0, 0, 0], margin:true}));
        // One column: the steps, 설정 진행, then the files.
        await atSize(page, 760, 900, async () => {
          assert.deepEqual(await scan(false), clean, 'one column at 760px');
          assert.deepEqual(await page.evaluate(() => {
            const [steps, progress, files] = ['.editor-column', '#progress-panel', '.export-column'].map(selector => document.querySelector(selector).getBoundingClientRect());
            return {order:steps.bottom < progress.top && progress.bottom < files.top, left:steps.left === progress.left && progress.left === files.left};
          }), {order:true, left:true}, 'one column at 760px');
        });
        // Two columns: 설정 진행 is the first window of the right column and moves with the page.
        for (const width of [1180, 1000, 761]) await atSize(page, width, 900, async () => {
          assert.deepEqual(await scan(false), clean, `two columns at ${width}px`);
          const {progress, steps, files, position, broken} = await places();
          assert.deepEqual([position, broken, progress[1] === steps[1], progress[0] === files[0], progress[0] > steps[0], files[1] > progress[1]], ['relative', [], true, true, true, true], `two columns at ${width}px`);
          await assertNoHorizontalOverflow(page, `two columns at ${width}px`);
        });
        // No scroll box and no faded edge in the right column: the whole file tree shows.
        assert.deepEqual(await page.evaluate(() => {
          const column = document.querySelector('.export-column'), all = [column, ...column.querySelectorAll('*')];
          const name = item => item.id || item.className || item.tagName;
          const tree = document.querySelector('#file-tree');
          return {
            scrollers:all.filter(item => /auto|scroll/.test(getComputedStyle(item).overflowY)).map(name),
            masked:all.filter(item => getComputedStyle(item).maskImage !== 'none' && !item.closest('[aria-hidden="true"]')).map(name),
            tree:[getComputedStyle(tree).maxHeight, tree.scrollHeight <= tree.clientHeight + 1, tree.querySelectorAll('li').length],
          };
        }), {scrollers:[], masked:[], tree:['none', true, 15]});
        // A control reached by focus stops below the top bar, not behind it: from far down the page, and when it was on
        // screen already but under the bar (10px from the top; the browser centers only what is off screen).
        for (const selector of ['#preview-package', '#file-tree summary', '#download-zip', '#copy-command']) for (const start of ['far down', 'under the bar']) {
          await page.evaluate(([target, far]) => { document.activeElement.blur(); scrollTo(0, 2400); if (!far) scrollBy(0, document.querySelector(target).getBoundingClientRect().top - 10); }, [selector, start === 'far down']);
          await page.locator(selector).first().focus();
          assert.deepEqual(await page.evaluate(() => {
            const item = document.activeElement, box = item.getBoundingClientRect(), bar = document.querySelector('.topbar').getBoundingClientRect();
            const found = document.elementFromPoint(box.left + Math.min(20, box.width / 2), box.top + box.height / 2);
            return {clear:box.top - 6 >= bar.bottom, hit:found === item || item.contains(found), inside:box.bottom + 6 <= innerHeight};
          }), {clear:true, hit:true, inside:true}, `${selector} ${start}`);
        }
        // Blank space: a click focuses the skip-link target (#builder-workspace) and the next key makes that focus
        // "visible", which drew the browser's own light-blue ring around the whole workspace. It draws nothing now.
        await page.evaluate(() => scrollTo(0, 300));
        const column = await page.locator('.export-column').boundingBox();
        await page.mouse.click(column.x - 10, 450);
        await page.keyboard.press('ArrowDown');
        assert.deepEqual(await page.evaluate(() => { const item = document.activeElement, style = getComputedStyle(item); return [item.id, item.matches(':focus-visible'), style.outlineStyle, style.borderStyle, style.boxShadow]; }), ['builder-workspace', true, 'none', 'none', 'none']);
        // A low screen (a phone in landscape, or desktop zoom): nothing sticks, with two columns or three. The focused
        // ZIP 다운로드 is wholly on screen with its focus ring and is what a pointer there would hit.
        const sticky = () => page.evaluate(() => ['#progress-panel', '.topbar'].map(selector => getComputedStyle(document.querySelector(selector)).position));
        await atSize(page, 1280, 600, async () => assert.deepEqual(await sticky(), ['relative', 'static'], 'nothing sticks at 1280x600'));
        await page.setViewportSize({width:844, height:390});
        await page.locator('#preview-package').focus();
        await page.keyboard.press('Tab');
        for (let step = 0; step < 40 && await focusedId(page) !== 'download-zip'; step++) await page.keyboard.press('Tab');
        assert.equal(await focusedId(page), 'download-zip');
        assert.deepEqual(await sticky(), ['relative', 'static'], 'nothing sticks at 844x390');
        assert.equal(await page.evaluate(() => {
          const zip = document.querySelector('#download-zip'), box = zip.getBoundingClientRect();
          return box.top - 6 >= 0 && box.bottom + 6 <= innerHeight && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === zip;
        }), true, 'the focused ZIP 다운로드 is wholly on screen at 844x390');
        assertCleanRun(observer);
      });
    });

    test('the theme menu: the button opens three choices (mouse and keyboard), keeps an explicit choice across reloads and tabs, and says the result', async t => {
      await withPage(t, {...options, colorScheme:'dark'}, async ({page, context, observer}) => {
        await openGenerator(page);
        const THEME_KEY = 'workflow-studio.theme', DARK = 'rgb(17, 17, 27)', LIGHT = 'rgb(220, 224, 232)';
        const button = page.locator('#theme-button'), menu = page.locator('#theme-menu');
        const shown = () => page.evaluate(key => ({
          label:document.getElementById('theme-button').textContent, theme:document.documentElement.dataset.theme, stored:localStorage.getItem(key),
          bar:document.querySelector('meta[name="theme-color"]').content, background:getComputedStyle(document.body).backgroundColor, announced:document.getElementById('announcer').textContent,
        }), THEME_KEY);
        const menuState = () => page.evaluate(() => ({open:document.querySelector('#theme-menu').matches(':popover-open'), expanded:document.querySelector('#theme-button').getAttribute('aria-expanded'),
          checked:document.querySelector('input[name="theme-mode"]:checked')?.value ?? null, focus:document.activeElement.id || document.activeElement.value || document.activeElement.tagName}));
        const waitMenu = open => page.waitForFunction(value => document.querySelector('#theme-menu').matches(':popover-open') === value && document.querySelector('#theme-button').getAttribute('aria-expanded') === String(value), open);
        const waitTheme = value => page.waitForFunction(theme => document.documentElement.dataset.theme === theme, value);
        assert.ok(await button.isVisible(), 'the theme button is shown');
        // System: follows the emulated OS scheme and stores nothing; the menu is closed.
        assert.deepEqual(await shown(), {label:'테마: 시스템(다크)', theme:'dark', stored:null, bar:'#11111b', background:DARK, announced:''});
        assert.deepEqual(await menuState(), {open:false, expanded:'false', checked:'system', focus:'BODY'});
        assert.equal(await button.getAttribute('title'), null, 'no cycling hint: the button opens a menu');
        // Mouse: the button opens a small window under it with the three choices, the current one marked.
        await button.click();
        await waitMenu(true);
        assert.ok(await menu.isVisible());
        assert.deepEqual((await menu.locator('.theme-option').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()), ['시스템 OS 설정', '라이트 Latte', '다크 Mocha']);
        assert.deepEqual(await page.evaluate(() => { const menu = document.querySelector('#theme-menu').getBoundingClientRect(), button = document.querySelector('#theme-button').getBoundingClientRect(); return [menu.top >= button.bottom, menu.left >= 0, menu.right <= document.documentElement.clientWidth]; }), [true, true, true], 'the menu hangs under the button, on screen');
        assert.deepEqual(await chromeAccessibility(page, 'input[name="theme-mode"][value="light"]').then(node => [node.role, node.name]), ['radio', '라이트 Latte']);
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'theme menu open', reviewed);
        await useSystemTheme(page, 'dark');
        // A click on 라이트 chooses it, closes the menu and puts focus back on the button. Said once, stored.
        await page.locator('#theme-option-light').click();
        await waitMenu(false);
        assert.deepEqual(await shown(), {label:'테마: 라이트', theme:'light', stored:'light', bar:'#dce0e8', background:LIGHT, announced:'테마: 라이트'});
        assert.deepEqual(await menuState(), {open:false, expanded:'false', checked:'light', focus:'theme-button'});
        await emulateScheme(page, 'light');
        await emulateScheme(page, 'dark');
        assert.equal((await shown()).theme, 'light', 'an explicit choice ignores the system scheme');
        // The choice survives a reload (data-theme is set before the page is painted) and reaches another tab.
        await page.reload();
        await waitForRender(page);
        assert.deepEqual(await shown(), {label:'테마: 라이트', theme:'light', stored:'light', bar:'#dce0e8', background:LIGHT, announced:''});
        assert.equal((await menuState()).checked, 'light');
        const other = await context.newPage();
        await other.goto(server.origin + '/');
        assert.equal(await other.evaluate(() => document.documentElement.dataset.theme), 'light');
        // Keyboard: Enter opens it with focus on the current choice; an arrow key chooses the next one and keeps it open;
        // Escape closes it and focus returns to the button.
        await button.focus();
        await page.keyboard.press('Enter');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'light');
        await page.keyboard.press('ArrowDown');
        assert.deepEqual(await shown(), {label:'테마: 다크', theme:'dark', stored:'dark', bar:'#11111b', background:DARK, announced:'테마: 다크'});
        assert.deepEqual(await menuState(), {open:true, expanded:'true', checked:'dark', focus:'dark'});
        await emulateScheme(page, 'light');
        assert.equal((await shown()).theme, 'dark', 'an explicit choice ignores the system scheme');
        await page.keyboard.press('Escape');
        await waitMenu(false);
        assert.equal(await focusedId(page), 'theme-button', 'Escape returns focus to the button');
        await other.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        assert.equal(await other.locator('#theme-button').textContent(), '테마: 다크', 'the other tab follows the choice');
        await other.close();
        // A press on the menu off a choice (the legend, the padding) keeps focus on the checked radio: the arrow keys
        // still choose and Escape still closes it and returns focus to the button.
        await button.click();
        await waitMenu(true);
        await page.locator('.theme-legend').click();
        assert.equal(await page.evaluate(() => document.activeElement?.value), 'dark', 'a click on the legend keeps focus on the choice');
        await page.keyboard.press('ArrowUp');
        assert.deepEqual(await menuState(), {open:true, expanded:'true', checked:'light', focus:'light'});
        const menuBox = await menu.boundingBox();
        await page.mouse.click(menuBox.x + 4, menuBox.y + menuBox.height - 4);
        await page.keyboard.press('ArrowDown');
        assert.deepEqual(await menuState(), {open:true, expanded:'true', checked:'dark', focus:'dark'});
        await page.keyboard.press('Escape');
        await waitMenu(false);
        assert.equal(await focusedId(page), 'theme-button', 'Escape returns focus to the button after a click on the padding');
        // Space opens it too; up twice is back to system (nothing stays stored, the OS scheme counts again); Enter closes.
        await page.keyboard.press('Space');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'dark');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowUp');
        assert.deepEqual(await shown(), {label:'테마: 시스템(라이트)', theme:'light', stored:null, bar:'#dce0e8', background:LIGHT, announced:'테마: 시스템(라이트)'});
        assert.equal((await menuState()).open, true);
        await page.keyboard.press('Enter');
        await waitMenu(false);
        assert.equal(await focusedId(page), 'theme-button');
        // Space on a choice closes it too, on the current one (where the browser sends no click) and after an arrow;
        // the key that closed it does not press the button again.
        await page.keyboard.press('Enter');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'system');
        await page.keyboard.press('Space');
        await waitMenu(false);
        assert.deepEqual(await menuState(), {open:false, expanded:'false', checked:'system', focus:'theme-button'}, 'Space on the current choice');
        await page.keyboard.press('Enter');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'system');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Space');
        await waitMenu(false);
        assert.deepEqual(await menuState(), {open:false, expanded:'false', checked:'light', focus:'theme-button'}, 'Space after an arrow');
        await page.waitForTimeout(150);
        assert.equal((await menuState()).open, false, 'the closing Space does not open it again');
        // Tab out of the open menu closes it, and focus stays where Tab moved it (사용법, next in order).
        await page.keyboard.press('Enter');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'light');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Tab');
        await waitMenu(false);
        await page.waitForTimeout(150);
        assert.deepEqual(await menuState(), {open:false, expanded:'false', checked:'system', focus:'guide-button'}, 'Tab out of the menu');
        // Shift+Tab out of it lands on the theme button first (the menu stays open) and moving on from there closes it.
        await page.locator('#theme-button').focus();
        await page.keyboard.press('Enter');
        await waitMenu(true);
        await page.waitForFunction(() => document.activeElement?.value === 'system');
        await page.keyboard.press('Shift+Tab');
        assert.deepEqual(await menuState(), {open:true, expanded:'true', checked:'system', focus:'theme-button'}, 'Shift+Tab onto the button');
        await page.keyboard.press('Shift+Tab');
        await waitMenu(false);
        await page.waitForTimeout(150);
        const back = await menuState();
        assert.deepEqual([back.open, back.expanded, back.checked, await page.evaluate(() => document.activeElement.classList.contains('brand'))], [false, 'false', 'system', true], 'Shift+Tab out past the button');
        await page.emulateMedia({colorScheme:'dark'});
        await waitTheme('dark');
        assert.equal((await shown()).label, '테마: 시스템(다크)');
        // A click outside closes it without a change; a click on the current choice closes it too.
        await button.click();
        await waitMenu(true);
        await page.mouse.click(700, 600);
        await waitMenu(false);
        assert.deepEqual([(await shown()).label, (await menuState()).checked], ['테마: 시스템(다크)', 'system']);
        await button.click();
        await waitMenu(true);
        await page.locator('#theme-option-system').click();
        await waitMenu(false);
        assert.equal((await shown()).label, '테마: 시스템(다크)');
        assert.deepEqual(await page.evaluate(() => document.getAnimations().length), 0, 'the menu does not animate');
        t.diagnostic('axe-core left for review: ' + (reviewed.join(', ') || 'none'));
        assertCleanRun(observer);
      });
    });

    if (label === 'desktop') test('without popover support the theme button cycles 시스템 → 라이트 → 다크 and is a plain button', async t => {
      await withPage(t, {...options, colorScheme:'dark'}, async ({page, observer}) => {
        await page.addInitScript(() => { delete HTMLElement.prototype.popover; });
        await openGenerator(page);
        const button = page.locator('#theme-button');
        const shown = () => page.evaluate(() => {
          const item = document.getElementById('theme-button');
          return {label:item.textContent, theme:document.documentElement.dataset.theme, stored:localStorage.getItem('workflow-studio.theme'), announced:document.getElementById('announcer').textContent,
            title:item.getAttribute('title'), attributes:['aria-expanded', 'aria-controls', 'popovertarget'].map(name => item.getAttribute(name))};
        });
        const plain = {title:'누를 때마다 시스템 → 라이트 → 다크 순으로 바뀝니다.', attributes:[null, null, null]};
        assert.deepEqual(await shown(), {label:'테마: 시스템(다크)', theme:'dark', stored:null, announced:'', ...plain});
        for (const [label, theme, stored] of [['테마: 라이트', 'light', 'light'], ['테마: 다크', 'dark', 'dark'], ['테마: 시스템(다크)', 'dark', null]]) {
          await button.click();
          assert.deepEqual(await shown(), {label, theme, stored, announced:label, ...plain}, label);
          assert.equal(await page.locator('#theme-menu').isVisible(), false, 'the menu stays hidden');
        }
        assertCleanRun(observer);
      });
    });

    test('the theme menu still switches the page when browser storage is blocked', async t => {
      await withPage(t, {...options, colorScheme:'light'}, async ({page, observer}) => {
        await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {configurable:true, get() { throw new DOMException('blocked', 'SecurityError'); }}));
        await openGenerator(page);
        const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
        const choose = async mode => {
          await page.locator('#theme-button').click();
          await page.waitForFunction(() => document.querySelector('#theme-menu').matches(':popover-open'));
          await page.locator('#theme-option-' + mode).click();
          await page.waitForFunction(() => !document.querySelector('#theme-menu').matches(':popover-open'));
        };
        assert.equal(await theme(), 'light');
        await choose('light');
        assert.equal(await theme(), 'light', 'system → light');
        await choose('dark');
        assert.equal(await theme(), 'dark');
        assert.equal(await page.locator('#theme-button').textContent(), '테마: 다크');
        assertCleanRun(observer);
      });
    });

    test('an empty form lists what is missing in screen order, focuses the first control, announces the count on each press and follows the typing', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        const errors = () => page.locator('#validation-errors li').allTextContents();
        assert.equal(await page.locator('#validation-errors').isVisible(), false, 'no list before a download attempt');
        assert.equal(await page.locator('#download-zip').getAttribute('aria-disabled'), 'true', 'looks unavailable, but a press still says what is missing');
        await clickUnavailable(page, '#download-zip');
        assert.deepEqual(await errors(), ['개발 OS를 선택해주세요.', '프로젝트 이름을 입력해주세요.', '작업 방식을 선택해주세요.']);
        assert.equal(await focusedId(page), 'os-macos', '01 개발 OS comes first');
        assert.equal(await page.locator('#validation-alert').textContent(), '확인이 필요한 항목이 3개 있습니다.');
        assert.equal(await page.locator('#mode-error').textContent(), '작업 방식을 선택해주세요.');
        // Each choice that comes into view asks for the next: the count, then the roles and a CLI per agent.
        await page.locator('#mode-custom').check();
        assert.equal(await page.locator('#count-error').textContent(), '담당 에이전트 수를 선택해주세요.');
        await page.locator('#count-2').check();
        await clickUnavailable(page, '#download-zip');
        assert.deepEqual(await errors(), ['개발 OS를 선택해주세요.', '프로젝트 이름을 입력해주세요.', 'A 담당 역할 이름을 입력해주세요.', 'A 담당 역할 문서를 입력해주세요.', 'B 담당 역할 이름을 입력해주세요.', 'B 담당 역할 문서를 입력해주세요.', 'A 담당 CLI를 선택해주세요.', 'B 담당 CLI를 선택해주세요.']);
        // The list follows the order of the controls on the screen.
        const order = ['os-macos', 'project-name', 'role-name-A', 'role-doc-A', 'role-name-B', 'role-doc-B', 'cli-A', 'cli-B'];
        assert.ok(await page.evaluate(ids => ids.every((id, index) => !index || document.getElementById(ids[index - 1]).compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING), order));
        assert.equal(await focusedId(page), 'os-macos', '01 개발 OS comes first');
        assert.equal(await page.locator('#validation-alert').textContent(), '확인이 필요한 항목이 8개 있습니다.');
        assert.equal(await page.locator('#project-name-error').textContent(), '프로젝트 이름을 입력해주세요.');
        assert.equal(await page.locator('#project-name').getAttribute('aria-invalid'), 'true');
        assert.equal(await page.locator('#cli-A-error').textContent(), 'A 담당 CLI를 선택해주세요.');
        assert.equal(await page.locator('#cli-A').getAttribute('aria-invalid'), 'true');
        assert.match((await chromeAccessibility(page, '#cli-A')).description, /A 담당 CLI를 선택해주세요/);
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'missing-input list', reviewed);
        assert.equal(await page.locator('#preview-dialog').isVisible(), false);

        // The alert region says something only when a button asks for the list, never while typing; once its
        // count is wrong (8 → 7) it is only emptied, which role="alert" does not announce.
        await page.evaluate(() => {
          window.e2eAlertTexts = [];
          new MutationObserver(() => window.e2eAlertTexts.push(document.querySelector('#validation-alert').textContent)).observe(document.querySelector('#validation-alert'), {childList:true, subtree:true, characterData:true});
        });
        await page.locator('#os-windows').check();
        await page.locator('#project-name').pressSequentially('ab/c');
        assert.deepEqual(await page.evaluate(() => window.e2eAlertTexts), [''], 'typing says nothing; the stale "8개" is emptied once');
        assert.deepEqual((await errors()).slice(0, 1), ['프로젝트 이름에는 \\ / : * ? " < > | % [ ] ` 를 쓸 수 없습니다.'], 'the visible list follows the typing');
        for (const press of [1, 2]) {
          const before = (await page.evaluate(() => window.e2eAlertTexts)).length;
          await page.locator('#preview-package').click();
          assert.ok((await page.evaluate(() => window.e2eAlertTexts)).slice(before).includes('확인이 필요한 항목이 7개 있습니다.'), `press ${press} announces the count`);
          assert.equal(await page.locator('#validation-alert').textContent(), '확인이 필요한 항목이 7개 있습니다.');
          assert.equal(await focusedId(page), 'project-name');
        }
        await page.locator('#project-name').fill('앱 1');
        assert.equal(await page.locator('#project-name-error').isVisible(), false);
        assert.equal(await page.locator('#folder-preview-name').textContent(), '앱 1/');
        for (const [field, next] of [['role-name-A', 'role-doc-A'], ['role-doc-A', 'role-name-B'], ['role-name-B', 'role-doc-B'], ['role-doc-B', 'cli-A']]) {
          await page.locator('#' + field).fill('작성함');
          await clickUnavailable(page, '#download-zip');
          assert.equal(await focusedId(page), next, `after ${field} the next missing control is focused`);
        }
        await page.locator('#cli-A').selectOption('codex');
        await clickUnavailable(page, '#download-zip');
        assert.equal(await focusedId(page), 'cli-B');
        assert.equal((await shownProgress(page)).count, '3/4');
        await page.locator('#cli-B').selectOption('claude');
        assert.equal(await page.locator('#validation-errors').isVisible(), false);
        assert.equal(await page.locator('#validation-alert').textContent(), '');
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        assert.deepEqual(await shownProgress(page), {count:'4/4', title:'다운로드 준비 완료', steps:[['true', 'Windows', '완료'], ['true', '앱 1', '완료'], ['true', '직접 작성', '완료'], ['true', '2명', '완료']], workspaces:['true', 'true', 'true', 'true'], zipDisabled:null});
        assertCleanRun(observer);
      });
    });

    test('custom mode with 1 to 4 agents shows exactly that many role and settings cards; CLI, model and count changes keep text and focus', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        const roleCards = ['role-card-A', 'role-card-B', 'role-card-C', 'role-card-D'], agentCards = ['agent-card-A', 'agent-card-B', 'agent-card-C', 'agent-card-D'];
        assert.equal(await page.locator('#count-2').isVisible(), false, 'no count before the work mode');
        await page.locator('#mode-custom').check();
        assert.deepEqual(await visibleIds(page, [...roleCards, ...agentCards]), [], 'no agents before the count');
        for (const count of [1, 4, 3, 2]) {
          await page.locator(`#count-${count}`).check();
          assert.deepEqual(await visibleIds(page, roleCards), roleCards.slice(0, count), `${count}: role cards`);
          assert.deepEqual(await visibleIds(page, agentCards), agentCards.slice(0, count), `${count}: settings cards`);
          for (const id of AGENT_IDS.slice(0, count)) {
            assert.deepEqual(await page.locator(`#cli-${id} option`).allTextContents(), ['CLI 고르기', 'Claude Code', 'Codex']);
            if (!await page.locator(`#cli-${id}`).inputValue()) {
              // Until the CLI is chosen the model select is disabled and says why under it.
              assert.equal(await page.locator(`#model-choice-${id}`).isDisabled(), true);
              assert.match(await page.locator(`#model-help-${id}`).textContent(), /^CLI를 먼저 고르면/);
              await page.locator(`#cli-${id}`).selectOption(TEST_CLIS[AGENT_IDS.indexOf(id)]);
            }
            assert.equal(await page.locator(`#model-choice-${id}`).isDisabled(), false);
            assert.equal(await page.locator(`#model-choice-${id}`).inputValue(), '', 'CLI 기본값 until a model is chosen');
            assert.equal(await page.locator(`#model-${id}`).isVisible(), false, 'the model ID field waits for 직접 입력…');
            assert.equal(await page.locator(`#role-name-${id}`).getAttribute('maxlength'), null, 'no UTF-16 cut: the 40-character rule is checked in code points');
          }
          assert.equal(await page.locator('#file-count').textContent(), {1:'8개 파일', 2:'10개 파일', 3:'11개 파일', 4:'12개 파일'}[count]);
        }
        // A role name of 40 characters with emoji is kept whole; one more is said under the field at once.
        await page.locator('#role-name-A').fill('설계 담당 ' + '😀'.repeat(34));
        assert.equal([...await page.locator('#role-name-A').inputValue()].length, 40);
        assert.equal(await page.locator('#role-name-A-error').isVisible(), false);
        await page.locator('#role-name-A').focus();
        await page.keyboard.insertText('😀');
        assert.equal([...await page.locator('#role-name-A').inputValue()].length, 41, 'pasted or typed text is never cut silently');
        assert.equal(await page.locator('#role-name-A-error').textContent(), 'A 담당 역할 이름은 40자 이하로 입력해주세요.');
        assert.equal(await page.locator('#role-name-A').getAttribute('aria-invalid'), 'true');
        await page.locator('#role-name-A').fill('');
        assert.equal(await page.locator('#role-name-A-error').isVisible(), false, 'empty is missing, which waits for the first press');
        // Headings follow the role name.
        assert.equal((await page.locator('#agent-title-A').textContent()).trim(), 'A · 역할 미작성');
        await page.locator('#role-name-A').fill('설계');
        assert.equal((await page.locator('#agent-title-A').textContent()).trim(), 'A · 설계');
        // The model select offers the Claude Code aliases only for Claude Code.
        const options = id => page.locator(`#model-choice-${id} option`).allTextContents();
        assert.deepEqual(await options('A'), ['CLI 기본값', 'sonnet', 'opus', 'haiku', '직접 입력…']);
        assert.deepEqual(await options('B'), ['CLI 기본값', '직접 입력…'], 'B uses Codex');
        // The keyboard steps a closed select one option at a time, each step a change (a typed letter everywhere, the
        // arrows on Windows and Linux): an alias passed on the way keeps the typed model ID, and 직접 입력… brings it back.
        const model = id => page.evaluate(([key, agent]) => ({choice:document.getElementById('model-choice-' + agent).value, field:document.getElementById('model-' + agent).value,
          shown:!document.getElementById('model-custom-' + agent).hidden, stored:JSON.parse(sessionStorage.getItem(key)).agents[agent].model}), [KEY, id]);
        await page.locator('#model-choice-A').selectOption('_custom');
        await page.locator('#model-A').fill('claude-sonnet-4-5-20250929');
        await page.locator('#model-choice-A').focus();
        await page.keyboard.press('h');
        assert.deepEqual(await model('A'), {choice:'haiku', field:'claude-sonnet-4-5-20250929', shown:false, stored:'haiku'}, 'a typed letter picks haiku');
        await page.locator('#model-choice-A').selectOption('_custom');
        assert.deepEqual(await model('A'), {choice:'_custom', field:'claude-sonnet-4-5-20250929', shown:true, stored:'claude-sonnet-4-5-20250929'}, 'the typed ID comes back');
        await page.locator('#model-choice-A').selectOption('');
        // 직접 입력… shows the model ID field right under the select, next in the focus order.
        await page.locator('#model-choice-B').selectOption('_custom');
        assert.equal(await page.locator('#model-B').isVisible(), true);
        await page.locator('#model-choice-B').focus();
        await page.keyboard.press('Tab');
        assert.equal(await focusedId(page), 'model-B');
        await page.locator('#model-choice-B').selectOption('');
        assert.equal(await page.locator('#model-B').isVisible(), false);
        await page.locator('#cli-B').focus();
        await page.locator('#cli-B').selectOption('claude');
        assert.equal(await focusedId(page), 'cli-B', 'changing the CLI keeps focus');
        assert.deepEqual(await options('B'), ['CLI 기본값', 'sonnet', 'opus', 'haiku', '직접 입력…']);
        // Stepped from CLI 기본값 through every alias to 직접 입력… with nothing typed, the model stays empty, not haiku.
        for (const value of ['sonnet', 'opus', 'haiku', '_custom']) await page.locator('#model-choice-B').selectOption(value);
        assert.deepEqual(await model('B'), {choice:'_custom', field:'', shown:true, stored:''}, 'stepped to 직접 입력…');
        await page.locator('#model-choice-B').selectOption('opus');
        assert.equal(await page.locator('#model-B-error').isVisible(), false, 'an alias is fine for Claude Code');
        await page.locator('#cli-B').selectOption('codex');
        // Codex has no aliases: the kept model shows as 직접 입력… with its text in view.
        assert.equal(await page.locator('#model-choice-B').inputValue(), '_custom');
        assert.equal(await page.locator('#model-B').isVisible(), true);
        assert.equal(await page.locator('#model-B').inputValue(), 'opus', 'the model text stays');
        // ...but Codex would refuse a Claude Code alias on its first turn, so the field says so at once.
        assert.equal(await page.locator('#model-B-error').textContent(), 'B 담당은 Codex인데 모델이 Claude Code 별칭(opus)입니다. Codex 모델 ID를 적거나 비워 두세요.');
        assert.equal(await page.locator('#model-B').getAttribute('aria-invalid'), 'true');
        // Hidden slots keep their text; arrow keys change the count without losing focus.
        await page.locator('#count-3').check();
        await page.locator('#role-name-C').fill('리뷰');
        await page.locator('#role-doc-C').fill('리뷰 문서');
        await page.locator('#count-3').focus();
        await page.keyboard.press('ArrowLeft');
        assert.equal(await focusedId(page), 'count-2');
        assert.equal(await page.locator('#count-2').isChecked(), true);
        assert.equal(await page.locator('#role-card-C').isVisible(), false);
        await page.keyboard.press('ArrowLeft');
        assert.equal(await focusedId(page), 'count-1');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedId(page), 'count-3');
        assert.equal(await page.locator('#role-name-C').inputValue(), '리뷰');
        assert.equal(await page.locator('#role-doc-C').inputValue(), '리뷰 문서');
        assert.equal((await page.locator('#agent-title-C').textContent()).trim(), 'C · 리뷰');
        // 파일 불러오기 fills the field it belongs to and keeps the other slots.
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-import-target="role-doc-B"]').click()]);
        await chooser.setFiles({name:'b-role.md', mimeType:'text/markdown', buffer:Buffer.from('# B 역할\n\n파일에서 불러온 문서\n')});
        await page.waitForFunction(() => document.querySelector('#role-doc-B').value.includes('파일에서 불러온 문서'));
        assert.equal(await focusedId(page), 'role-doc-B');
        assert.equal(await page.locator('#toast').textContent(), 'b-role.md 내용을 불러왔습니다.');
        assert.equal(JSON.parse(await page.evaluate(key => sessionStorage.getItem(key), KEY)).agents.B.roleDocument, '# B 역할\n\n파일에서 불러온 문서\n');
        assert.equal(await page.locator('#role-doc-C').inputValue(), '리뷰 문서');
        await page.locator('#count-3').focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedId(page), 'count-4');
        assert.deepEqual(await visibleIds(page, roleCards), roleCards, 'four agents: every role card');
        await assertNoHorizontalOverflow(page, 'four agents');
        if (label === 'mobile') await atWidth(page, 320, () => assertNoHorizontalOverflow(page, 'four agents at 320px'));
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'four agents', reviewed);
        assertCleanRun(observer);
      });
    });

    test('template mode with an empty list says so, shows no agents and points back to 직접 작성', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await injectTemplates(page, []);
        await openGenerator(page);
        await page.locator('#mode-custom').check();
        await page.locator('#count-1').check();
        await page.locator('#role-name-A').fill('남겨 둘 역할');
        await page.locator('#mode-template').check();
        assert.equal(await page.locator('#template-empty').textContent(), '등록된 템플릿이 아직 없습니다. 직접 작성을 선택하세요.');
        assert.ok(await page.locator('#template-empty').isVisible());
        assert.equal(await page.locator('#template-list').isVisible(), false);
        assert.equal(await page.locator('#custom-pane').isVisible(), false);
        assert.deepEqual(await visibleIds(page, ['agent-card-A', 'agent-card-B', 'agent-card-C']), []);
        assert.ok(await page.locator('#agents-empty').isVisible());
        await page.locator('#os-macos').check();
        await page.locator('#project-name').fill('빈 템플릿');
        await clickUnavailable(page, '#download-zip');
        assert.deepEqual(await page.locator('#validation-errors li').allTextContents(), ['등록된 템플릿이 아직 없습니다. 직접 작성을 선택해주세요.']);
        assert.equal(await focusedId(page), 'mode-custom');
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'empty template list', reviewed);
        await page.keyboard.press('Space');
        assert.equal(await page.locator('#mode-custom').isChecked(), true);
        assert.equal(await page.locator('#role-name-A').inputValue(), '남겨 둘 역할');
        assertCleanRun(observer);
      });
    });

    test('a template fixes the agent count and shows its roles read-only; its ZIP carries the template documents', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        await injectTemplates(page, FIXTURE_TEMPLATES);
        await openGenerator(page);
        await page.locator('#mode-template').check();
        assert.equal(await page.locator('#template-empty').isVisible(), false);
        assert.equal(await page.locator('input[name="template-id"]').count(), 2);
        assert.deepEqual(await page.locator('input[name="template-id"]').evaluateAll(items => items.map(item => item.getAttribute('autocomplete'))), ['off', 'off'], 'not restored by the browser either');
        assert.equal(await page.locator('#template-detail').isVisible(), false, 'nothing chosen yet');
        assert.deepEqual(await visibleIds(page, ['agent-card-A', 'agent-card-B', 'agent-card-C']), []);
        await page.locator('input[name="template-id"][value="review-flow"]').check();
        const detail = page.locator('#template-detail');
        assert.match(await detail.innerText(), /설계·구현·리뷰 · 담당 3명/);
        assert.deepEqual((await detail.locator('h3').allTextContents()).map(text => text.trim()), ['A · 설계', 'B · 구현', 'C · 리뷰', '공통 지침']);
        // One line per document (a role document's first sentence that is not a heading; the common instructions' first
        // sentence when they have no section headings); the full text is in the DOM but folded.
        assert.deepEqual(await detail.locator('.readonly-summary').allTextContents(), ['요구를 정리하고 설계를 남깁니다.', '구현 문서', '리뷰 문서: `코드`와 $(x), 100% 같은 글자도 그대로 둡니다.', '템플릿 공통 지침: 작게 나눠 진행합니다.']);
        assert.equal(await detail.locator('details[open]').count(), 0, 'every document starts folded');
        assert.equal(await detail.locator('pre').first().isVisible(), false);
        assert.equal((await detail.innerText()).includes('세 담당이 차례로 일합니다.'), false, 'the description stays on the option only');
        assert.deepEqual(await detail.locator('pre').allTextContents(), [...FIXTURE_TEMPLATES[0].agents.map(agent => agent.roleDocument), FIXTURE_TEMPLATES[0].commonInstructions]);
        assert.equal(await detail.locator('input, textarea, select, [contenteditable]').count(), 0, 'read-only: no editable control');
        assert.deepEqual((await chromeSummaryNames(page)).filter(name => !name.endsWith('/')).sort(), ['A 역할 문서 전체 보기', 'B 역할 문서 전체 보기', 'C 역할 문서 전체 보기', '공통 지침 전체 보기'].sort(), 'the read-only blocks are named without the marker');
        await detail.locator('summary', {hasText:'A 역할 문서 전체 보기'}).click();
        assert.equal(await detail.locator('pre').first().isVisible(), true, 'opened on demand');
        // The count comes from the template: the custom count and role fields are not on the screen.
        assert.equal(await page.locator('#custom-pane').isVisible(), false);
        assert.deepEqual(await visibleIds(page, ['agent-card-A', 'agent-card-B', 'agent-card-C', 'agent-card-D']), ['agent-card-A', 'agent-card-B', 'agent-card-C']);
        assert.deepEqual((await page.locator('#agent-cards > section:not([hidden]) h3').allTextContents()).map(text => text.trim()), ['A · 설계', 'B · 구현', 'C · 리뷰']);
        assert.equal(await page.locator('#file-count').textContent(), '10개 파일', 'no CLI chosen yet: no CLAUDE.md');
        await page.locator('#cli-A').selectOption('claude');
        await page.locator('#cli-B').selectOption('codex');
        assert.equal(await page.locator('#file-count').textContent(), '11개 파일');
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'template chosen', reviewed);
        await assertNoHorizontalOverflow(page, 'template chosen');

        await page.locator('#os-windows').check();
        await page.locator('#project-name').fill(`템플릿 ${label}`);
        await page.locator('#cli-C').selectOption('codex');
        await page.locator('#model-choice-A').selectOption('opus');
        const {name, files} = await downloadZip(page, tempDir);
        assert.equal(name, `템플릿 ${label}.zip`);
        const {folder} = await assertStageOneZip(page, files, {templates:FIXTURE_TEMPLATES});
        const text = relative => files.get(`${folder}/${relative}`).toString('utf8');
        for (const agent of FIXTURE_TEMPLATES[0].agents) assert.equal(text(`.workflow/agents/${agent.id}.md`), `# ${agent.id} 담당 — ${agent.roleName}\n\n${agent.roleDocument}${agent.roleDocument.endsWith('\n') ? '' : '\n'}`, agent.id);
        // The template's common instructions go to AGENTS.md, which every CLI loads; README names the template and the models.
        assert.ok(text('AGENTS.md').includes('## 공통 지침\n\n' + FIXTURE_TEMPLATES[0].commonInstructions));
        assert.match(text('AGENTS.md'), /\| A \| 설계 \| Claude Code \|\n\| B \| 구현 \| Codex \|\n\| C \| 리뷰 \| Codex \|\n/);
        assert.match(text('README-workflow.md'), /\| A \| 설계 \| Claude Code \| opus \|\n\| B \| 구현 \| Codex \| CLI 기본값 \|\n\| C \| 리뷰 \| Codex \| CLI 기본값 \|\n\n작업 방식: 템플릿 — 설계·구현·리뷰\n/);
        assert.equal(text('.workflow/start/menu.txt'), 'A · 설계 (Claude Code)\nB · 구현 (Codex)\nC · 리뷰 (Codex)\n');

        // Another template changes the count in place.
        await page.locator('input[name="template-id"][value="solo"]').check();
        assert.deepEqual(await visibleIds(page, ['agent-card-A', 'agent-card-B', 'agent-card-C']), ['agent-card-A']);
        assert.equal((await page.locator('#agent-title-A').textContent()).trim(), 'A · 혼자');
        assert.match(await page.locator('#template-detail').innerText(), /공통 지침 없음/);
        assertCleanRun(observer);
      });
    });

    test('the shipped template 1 (설계·구현·검증): two agents with read-only roles; its ZIP carries the text as written', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        const [shipped] = STAGE1_TEMPLATES;
        await openGenerator(page);
        await page.locator('#mode-template').check();
        assert.equal(await page.locator('#template-empty').isVisible(), false);
        assert.equal(await page.locator('input[name="template-id"]').count(), STAGE1_TEMPLATES.length);
        await page.locator(`input[name="template-id"][value="${shipped.id}"]`).check();
        await page.locator('#cli-A').selectOption('claude');
        await page.locator('#cli-B').selectOption('codex');
        assert.match(await page.locator('#template-detail').innerText(), /설계·구현·검증 · 담당 2명/);
        assert.deepEqual(await page.locator('#template-detail pre').allTextContents(), [...shipped.agents.map(agent => agent.roleDocument), shipped.commonInstructions]);
        // Folded: the first sentence of each role and the section headings of the common instructions.
        assert.deepEqual(await page.locator('#template-detail .readonly-summary').allTextContents(), ['A는 설계·구현·자체 리뷰를 하고, B의 지적을 고치거나 반박한다.', 'B는 정식 트랙 작업을 직접 검증한다.', '1. 차례와 담당 · 2. 작업 만들기 · 3. 트랙 · 4. 문서 형식 · 5. 병합과 Git · 6. 넘길 말']);
        assert.equal(await page.locator('#template-detail details[open]').count(), 0);
        assert.deepEqual((await page.locator('#agent-cards > section:not([hidden]) h3').allTextContents()).map(text => text.trim()), ['A · 설계·구현', 'B · 검증']);
        await page.locator('#os-macos').check();
        await page.locator('#project-name').fill(`템플릿 1 ${label}`);
        assert.equal(await page.locator('#file-count').textContent(), '10개 파일');
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'template 1 chosen', reviewed);
        await assertNoHorizontalOverflow(page, 'template 1 chosen');
        // Every document opened: the long text still fits and stays accessible.
        for (const summary of await page.locator('#template-detail summary').all()) await summary.click();
        assert.equal(await page.locator('#template-detail details[open]').count(), 3);
        await assertAccessibleInBothThemes(page, 'template 1 documents open', reviewed);
        await assertNoHorizontalOverflow(page, 'template 1 documents open');
        const {files} = await downloadZip(page, tempDir);
        const {folder} = await assertStageOneZip(page, files);
        const text = relative => files.get(`${folder}/${relative}`).toString('utf8');
        const line = value => value.endsWith('\n') ? value : value + '\n';
        assert.ok(text('AGENTS.md').includes('## 공통 지침\n\n' + line(shipped.commonInstructions)), 'AGENTS.md carries the common instructions');
        for (const agent of shipped.agents) assert.equal(text(`.workflow/agents/${agent.id}.md`), `# ${agent.id} 담당 — ${agent.roleName}\n\n${line(agent.roleDocument)}`, agent.id);
        assert.match(text('README-workflow.md'), /\n작업 방식: 템플릿 — 설계·구현·검증\n/);
        assertCleanRun(observer);
      });
    });

    test('a macOS ZIP: root folder, file set, only workflow executable; its ./workflow --dry-run plans the windows; the start guide, copy and reload', async t => {
      await withPage(t, options, async ({page, context, observer, tempDir}) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin:server.origin});
        await openGenerator(page);
        const input = {os:'macos', name:`내 앱 ${label}`, context:'브라우저 시험이 적은 설명', count:3, clis:['claude', 'codex', 'codex'], models:['sonnet', '', 'gpt-5.1-codex']};
        await fillCustom(page, input);
        await page.locator('#common-instructions').fill('공통 지침입니다.');
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        assert.equal(await page.locator('#file-tree .tree-root').textContent(), input.name + '/');
        assert.equal(await page.locator('#next-steps-done').isVisible(), false);
        await assertNoHorizontalOverflow(page, 'filled form');
        // With every step done the workspaces carry a check glyph; just above the width that drops it they still fit their island,
        // and so do they at 360px, the narrowest width that shows them (beside the brand with its logo tile).
        if (label === 'mobile') for (const width of [360, 421, 441]) await atWidth(page, width, async () => assert.equal(await page.evaluate(() => {
          const island = document.querySelector('.bar-left').getBoundingClientRect();
          return [...document.querySelectorAll('.ws')].every(item => { const box = item.getBoundingClientRect(); return box.left >= island.left && box.right <= island.right; });
        }), true, `the workspaces fit their island at ${width}px`));
        // Desktop: 설정 진행 is pinned in its own column, so while the last field has focus it (4/4) is in view and is
        // what a pointer there would hit.
        if (label === 'desktop') {
          await page.locator('#model-C').focus();
          assert.deepEqual(await page.evaluate(() => ['#progress-count'].map(selector => {
            const item = document.querySelector(selector), box = item.getBoundingClientRect(), found = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            return [selector, box.top >= 0 && box.bottom <= innerHeight && (found === item || item.contains(found))];
          })), [['#progress-count', true]]);
        }
        await page.evaluate(() => {
          window.e2eAnnouncements = [];
          new MutationObserver(() => window.e2eAnnouncements.push(document.querySelector('#announcer').textContent)).observe(document.querySelector('#announcer'), {childList:true, subtree:true, characterData:true});
        });

        const {name, files} = await downloadZip(page, tempDir, {keyboard:true});
        assert.equal(name, `${input.name}.zip`);
        assert.equal(await focusedId(page), 'download-zip', 'focus stays on ZIP 다운로드');
        // The start guide names the folder and is announced once.
        assert.equal(await page.locator('#next-steps-done').textContent(), `${input.name}.zip을 내려받았습니다. 아래 순서로 시작하세요.`);
        assert.match(await page.locator('#step-open').textContent(), new RegExp(`${input.name} 폴더로 이동합니다`));
        assert.equal(await page.locator('#step-run-cmd').isVisible(), false, 'no cmd line on macOS');
        // A folder name with Korean opens Terminal even from Ghostty (the dry run below checks it from Ghostty).
        assert.match(await page.locator('#step-windows').textContent(), /새 Terminal 창이 3개 열리고\(폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal 창\), 각 담당이/);
        assert.deepEqual(await page.evaluate(() => window.e2eAnnouncements), [`${input.name}.zip을 내려받았습니다. 압축을 풀고 ${input.name} 폴더의 터미널에서 ./workflow를 실행하세요.`]);
        assert.equal(await page.locator('#toast').textContent(), 'ZIP을 내려받았습니다.');
        // Downloaded: 설정 진행 and the line above the button say so, and 시작 안내 is marked as the next thing to do
        // (accent border, 다음 할 일). The focus did not move; a change that alters the ZIP ends it.
        const downloaded = () => page.evaluate(() => ({title:document.querySelector('#progress-title').textContent, draft:document.querySelector('#draft-state').textContent,
          badge:document.querySelector('#next-steps-badge').checkVisibility(), border:getComputedStyle(document.querySelector('#next-steps')).borderTopColor, accent:getComputedStyle(document.querySelector('#download-zip')).backgroundColor}));
        const after = await downloaded();
        assert.deepEqual([after.title, after.draft, after.badge, after.border === after.accent], ['다운로드됨', '다운로드됨', true, true]);
        assert.equal(await page.locator('#next-steps-badge').textContent(), '다음 할 일');
        if (label === 'desktop') assert.equal(await page.evaluate(() => { const title = document.querySelector('#progress-title').getBoundingClientRect(); return title.top >= 0 && title.bottom <= innerHeight; }), true, '설정 진행 says 다운로드됨 in view');
        await assertAccessibleInBothThemes(page, 'downloaded', []);
        assert.equal(await page.locator('#toast').getAttribute('aria-hidden'), 'true', 'the toast is not a second announcement');

        const {folder} = await assertStageOneZip(page, files);
        assert.equal(files.get(`${folder}/workflow`).subarray(0, 10).toString('utf8'), '#!/bin/sh\n');
        // The README of a Korean folder says Terminal too and promises no Ghostty window or Allow question.
        const readme = files.get(`${folder}/README-workflow.md`).toString('utf8');
        assert.match(readme, /담당 창은 Terminal에서 열립니다\. 이 폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal에서 엽니다/);
        assert.doesNotMatch(readme, /Ghostty 창|Allow/);
        if (process.platform !== 'win32') {
          // Unpacked like unzip (modes applied) under a path with a space and Korean text.
          const parent = path.join(await tempDir('workflow-e2e-zip-'), '작업 폴더');
          await mkdir(parent);
          await extractTo(parent, files);
          const root = path.join(parent, folder);
          assert.equal((await stat(path.join(root, 'workflow'))).mode & 0o777, 0o755);
          const before = await readdir(root, {recursive:true});
          const stubDir = await tempDir('workflow-e2e-stubs-'), home = path.join(stubDir, 'home');
          await mkdir(home);
          const stubs = makeStubs(stubDir, {uname:'Darwin'});
          // Run as from Ghostty: the Korean folder still gets Terminal, as the start guide and README say.
          const result = spawnSync(path.join(root, 'workflow'), ['--dry-run'], {cwd:root, env:{...baseEnv(stubs.bin, home), TERM_PROGRAM:'ghostty'}, encoding:'utf8', timeout:20000});
          assert.equal(result.status, 0, result.stderr + result.stdout);
          assert.equal(result.stderr, '');
          assert.deepEqual(result.stdout.trimEnd().split('\n'), [
            'mode=dry-run', 'os=macos', 'root=' + await realpath(root), 'agents=A B C',
            'cli.A=claude', 'model.A=sonnet', 'cli.B=codex', 'model.B=', 'cli.C=codex', 'model.C=gpt-5.1-codex',
            'path.claude=' + path.join(stubs.bin, 'claude'), 'path.codex=' + path.join(stubs.bin, 'codex'),
            'git=not-repo', 'context=filled', 'setup=none', 'terminal=Terminal',
            ...AGENT_IDS.slice(0, input.count).map(id => `window.${id}=.workflow/runtime/start/${id}.command`),
          ]);
          assert.deepEqual(calls(stubs.log), [], 'no git, CLI or open call');
          assert.deepEqual(await readdir(root, {recursive:true}), before, 'the dry run wrote nothing');
        } else t.diagnostic('the macOS dry run needs a POSIX shell; skipped on Windows');

        // Copy gives exactly the command.
        await page.locator('#copy-command').click();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), './workflow');
        assert.equal(await page.locator('#toast').textContent(), '명령을 복사했습니다.');

        // The line naming the ZIP goes once the settings differ from it (the steps follow the settings), and
        // comes back with the same settings.
        await page.locator('#os-windows').check();
        assert.equal(await page.locator('#next-steps-done').isVisible(), false, 'the macOS ZIP is not what the Windows steps describe');
        assert.deepEqual([(await downloaded()).title, (await downloaded()).draft, (await downloaded()).badge], ['다운로드 준비 완료', '다운로드 준비 완료', false], 'a change ends the downloaded state');
        assert.match(await page.locator('#step-unzip').textContent(), /탐색기/);
        await page.locator('#os-macos').check();
        assert.equal(await page.locator('#next-steps-done').textContent(), `${input.name}.zip을 내려받았습니다. 아래 순서로 시작하세요.`);
        await page.locator('#count-2').check();
        assert.equal(await page.locator('#next-steps-done').isVisible(), false);
        await page.locator('#count-3').check();
        assert.equal(await page.locator('#next-steps-done').isVisible(), true);
        // An ASCII folder name: Ghostty windows or tabs and its Allow question, unless the folders above it have Korean.
        await page.locator('#project-name').fill(`my-app-${label}`);
        assert.match(await page.locator('#step-windows').textContent(), /새 Terminal 창이 3개 열리고\(Ghostty에서 실행하면 Ghostty 창이나 탭\. 창마다 실행해도 되는지 물으면 Allow\. 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal 창\), 각 담당이/);
        await page.locator('#project-name').fill(input.name);
        assert.equal(await page.locator('#next-steps-done').isVisible(), true);

        // The browser copy brings every field back after a reload.
        await page.reload();
        await waitForRender(page);
        assert.equal(await page.locator('#os-macos').isChecked(), true);
        assert.equal(await page.locator('#count-3').isChecked(), true);
        assert.equal(await page.locator('#mode-custom').isChecked(), true);
        assert.equal(await page.locator('#project-name').inputValue(), input.name);
        assert.equal(await page.locator('#project-context').inputValue(), input.context);
        assert.equal(await page.locator('#common-instructions').inputValue(), '공통 지침입니다.');
        for (const [index, id] of AGENT_IDS.slice(0, input.count).entries()) {
          assert.equal(await page.locator(`#role-name-${id}`).inputValue(), `${id} 역할`);
          assert.equal(await page.locator(`#cli-${id}`).inputValue(), input.clis[index]);
          assert.equal(await page.locator(`#model-${id}`).inputValue(), input.models[index]);
        }
        // The model selects show the models again: an alias as itself, nothing as CLI 기본값, any other ID as 직접 입력….
        assert.deepEqual(await page.evaluate(() => ['A', 'B', 'C'].map(id => [document.querySelector('#model-choice-' + id).value, document.querySelector('#model-custom-' + id).hidden])), [['sonnet', true], ['', true], ['_custom', false]]);
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        await assertNoStageTwoText(page);
        assertCleanRun(observer);
      });
    });

    test('a Windows ZIP: workflow.cmd in ASCII with CRLF, launch.ps1 with a BOM, and the start guide for PowerShell and cmd', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        await openGenerator(page);
        await fillCustom(page, {os:'windows', name:`win-app-${label}`, count:2, clis:['codex', 'claude']});
        const {name, files} = await downloadZip(page, tempDir);
        assert.equal(name, `win-app-${label}.zip`);
        const {folder} = await assertStageOneZip(page, files);
        const cmd = files.get(`${folder}/workflow.cmd`), ps1 = files.get(`${folder}/.workflow/start/launch.ps1`);
        assert.ok([...cmd].every(byte => byte < 0x80), 'workflow.cmd is ASCII');
        assert.notDeepEqual([...cmd.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'no BOM in workflow.cmd');
        const lineEnds = buffer => { const text = buffer.toString('utf8'); return {lf:(text.match(/\n/g) ?? []).length, crlf:(text.match(/\r\n/g) ?? []).length}; };
        assert.ok(lineEnds(cmd).lf > 0 && lineEnds(cmd).lf === lineEnds(cmd).crlf, 'workflow.cmd uses CRLF only');
        assert.deepEqual([...ps1.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'launch.ps1 starts with a UTF-8 BOM');
        assert.ok(lineEnds(ps1).lf > 0 && lineEnds(ps1).lf === lineEnds(ps1).crlf, 'launch.ps1 uses CRLF only');
        assert.equal(await page.locator('#step-run-cmd').isVisible(), true);
        assert.match(await page.locator('#step-run-cmd').textContent(), /cmd\(명령 프롬프트\)에서는 workflow를 입력합니다/);
        assert.match(await page.locator('#step-open').textContent(), new RegExp(`${folder} 폴더\\(workflow\\.cmd가 들어 있는 안쪽 폴더\\)`));
        assert.match(await page.locator('#step-unzip').textContent(), /탐색기에서 "압축 풀기"/);
        // 내용 보기: a native dialog named 다운로드할 파일 with the ZIP's files; Escape returns focus to the button.
        await page.locator('#preview-package').click();
        const preview = page.getByRole('dialog', {name:'다운로드할 파일'});
        await preview.waitFor({state:'visible'});
        assert.deepEqual(await page.locator('.preview-file').allTextContents(), [...files.keys()].map(item => item.slice(folder.length + 1)));
        assert.equal(await page.locator('.preview-file[aria-current="true"]').textContent(), 'AGENTS.md', 'the preview opens on the shared work table');
        await page.locator('.preview-file', {hasText:/^\.workflow\/start\/launch\.ps1$/}).click();
        assert.equal(await page.getByRole('region', {name:`${folder}/.workflow/start/launch.ps1`}).count(), 1, 'the file text region is named after the file');
        assert.equal(await page.locator('#preview-text').textContent(), ps1.toString('utf8'));
        assert.equal(await page.locator('.preview-content').getAttribute('tabindex'), '0');
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'file preview dialog', reviewed);
        await page.keyboard.press('Escape');
        await preview.waitFor({state:'hidden'});
        assert.equal(await focusedId(page), 'preview-package');
        if (process.platform !== 'win32') {
          // On a Mac the Windows ZIP's sh stub only says which ZIP to get.
          const parent = await tempDir('workflow-e2e-zip-');
          await extractTo(parent, files);
          const stubDir = await tempDir('workflow-e2e-stubs-'), home = path.join(stubDir, 'home');
          await mkdir(home);
          const stubs = makeStubs(stubDir, {uname:'Darwin'});
          const result = spawnSync(path.join(parent, folder, 'workflow'), [], {cwd:path.join(parent, folder), env:baseEnv(stubs.bin, home), encoding:'utf8', timeout:20000});
          assert.equal(result.status, 1);
          assert.match(result.stdout + result.stderr, /이 ZIP은 Windows용입니다\. 웹에서 macOS를 골라 다시 받으세요\./);
          assert.deepEqual(calls(stubs.log), []);
        }
        assertCleanRun(observer);
      });
    });

    test('a Linux ZIP: only workflow executable, its ./workflow --dry-run plans the windows, and the start guide for Linux', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        await openGenerator(page);
        await fillCustom(page, {os:'linux', name:`리눅스 ${label}`, context:'설명', count:2, clis:['claude', 'codex']});
        await assertAccessibleInBothThemes(page, 'Linux chosen', []);
        await assertNoHorizontalOverflow(page, 'Linux chosen');
        const {name, files} = await downloadZip(page, tempDir);
        assert.equal(name, `리눅스 ${label}.zip`);
        const {folder} = await assertStageOneZip(page, files);
        assert.match(await page.locator('#step-unzip').textContent(), /파일 관리자에서 오른쪽 클릭해 압축을 풉니다/);
        assert.match(await page.locator('#step-open').textContent(), new RegExp(`${folder} 폴더를 파일 관리자에서 오른쪽 클릭해 "터미널에서 열기"를 고릅니다`));
        assert.equal(await page.locator('#step-run-cmd').isVisible(), false, 'no cmd line on Linux');
        assert.match(await page.locator('#step-windows').textContent(), /새 터미널 창이 2개 열리고\(\.\/workflow를 실행한 터미널 앱의 창\./);
        assert.match(files.get(`${folder}/README-workflow.md`).toString('utf8'), /^# .* — 작업 폴더 안내 \(Linux\)\n/);
        if (process.platform !== 'win32') {
          const parent = await tempDir('workflow-e2e-zip-');
          await extractTo(parent, files);
          const root = path.join(parent, folder), stubDir = await tempDir('workflow-e2e-stubs-'), home = path.join(stubDir, 'home');
          assert.equal((await stat(path.join(root, 'workflow'))).mode & 0o777, 0o755);
          await mkdir(home);
          // Only xterm is installed, so it is the terminal whatever this test itself runs in.
          const stubs = makeStubs(stubDir, {uname:'Linux', terminals:{xterm:'dead'}});
          const result = spawnSync(path.join(root, 'workflow'), ['--dry-run'], {cwd:root, env:{...baseEnv(stubs.bin, home), DISPLAY:':0'}, encoding:'utf8', timeout:20000});
          assert.deepEqual([result.status, result.stderr], [0, ''], result.stdout);
          assert.deepEqual(result.stdout.trimEnd().split('\n'), [
            'mode=dry-run', 'os=linux', 'root=' + await realpath(root), 'agents=A B', 'cli.A=claude', 'model.A=', 'cli.B=codex', 'model.B=',
            'path.claude=' + path.join(stubs.bin, 'claude'), 'path.codex=' + path.join(stubs.bin, 'codex'),
            'git=not-repo', 'context=filled', 'setup=none', 'terminal=xterm', 'window.A=.workflow/runtime/start/A.sh', 'window.B=.workflow/runtime/start/B.sh',
          ]);
          assert.deepEqual(calls(stubs.log), [], 'no git, CLI or terminal call');
        }
        assertCleanRun(observer);
      });
    });

    test('a wrong value is marked on its own field and said right under it, where the focus lands', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        await fillCustom(page, {os:'macos', name:`잘못된 값 ${label}`, count:2, models:['', 'gpt 5']});
        const model = page.locator('#model-B'), error = page.locator('#model-B-error');
        const normalBorder = await page.locator('#model-A').evaluate(item => getComputedStyle(item).borderTopColor);
        await clickUnavailable(page, '#download-zip');
        assert.equal(await focusedId(page), 'model-B');
        assert.equal(await page.locator('#validation-alert').textContent(), '확인이 필요한 항목이 1개 있습니다.', 'a wrong value is something to check, not something missing');
        assert.match(await error.textContent(), /^B 담당 모델 ID가 올바르지 않습니다\./);
        // At 390px the list is far below; the field the focus lands on says what is wrong, in view.
        const box = await error.evaluate(item => { const rect = item.getBoundingClientRect(); return {top:rect.top, bottom:rect.bottom, height:innerHeight}; });
        assert.ok(box.top >= 0 && box.bottom <= box.height, 'the inline error is in view with the focused field ' + JSON.stringify(box));
        // Drawn as an error (the danger color), not like a focused or a normal field.
        const colors = await model.evaluate(item => ({border:getComputedStyle(item).borderTopColor, danger:(() => { const probe = document.createElement('span'); probe.style.color = 'var(--danger)'; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; })()}));
        assert.equal(colors.border, colors.danger);
        assert.notEqual(colors.border, normalBorder);
        // Read with the field: the description has the help text and the error.
        const node = await chromeAccessibility(page, '#model-B');
        assert.equal(node.name, 'B 담당 모델 ID');
        assert.match(node.description, /B 담당 모델 ID가 올바르지 않습니다/);
        assert.equal(await model.getAttribute('aria-invalid'), 'true');
        const reviewed = [];
        await assertAccessibleInBothThemes(page, 'wrong model value', reviewed);
        await assertNoHorizontalOverflow(page, 'wrong model value');
        await model.fill('gpt-5');
        assert.equal(await error.isVisible(), false);
        assert.equal(await model.getAttribute('aria-invalid'), null);
        assert.equal(await page.locator('#validation-alert').textContent(), '');
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        assertCleanRun(observer);
      });
    });

    test('back/forward after work in a new tab: the new tab opens blank, and the radios and CLI selects show the settings the ZIP uses', async t => {
      await withPage(t, options, async ({page, context, observer, tempDir}) => {
        await openGenerator(page);
        await fillCustom(page, {os:'windows', name:`앞뒤 ${label}`, count:3, clis:['codex', 'claude', 'codex']});
        const before = await page.evaluate(key => sessionStorage.getItem(key), KEY);
        // A new tab starts blank and keeps its settings to itself.
        const other = await context.newPage();
        await openGenerator(other);
        assert.equal(await other.locator('#builder-workspace input[type="radio"]:checked').count(), 0, 'a new tab opens blank');
        assert.equal(await other.locator('#project-name').inputValue(), '');
        await other.locator('#os-macos').check();
        await other.locator('#mode-custom').check();
        await other.locator('#count-1').check();
        await other.locator('#cli-A').selectOption('claude');
        await other.close();
        assert.equal(await page.evaluate(key => sessionStorage.getItem(key), KEY), before, 'the other tab does not touch this tab');
        await page.locator('#role-name-A').fill('이 탭에서 바꾼 이름');
        assert.equal(await page.locator('#save-state').textContent(), '이 탭에 저장됨');
        assert.equal(JSON.parse(await page.evaluate(key => sessionStorage.getItem(key), KEY)).agents.A.roleName, '이 탭에서 바꾼 이름');
        // Other settings in this tab's storage than the form shows: a page loaded again must show them, not the
        // old form the browser may restore.
        await page.evaluate(key => {
          const stored = JSON.parse(sessionStorage.getItem(key));
          sessionStorage.setItem(key, JSON.stringify({...stored, os:'macos', agentCount:1, agents:{...stored.agents, A:{...stored.agents.A, cli:'claude'}}}));
        }, KEY);
        await page.evaluate(() => { window.e2eSamePage = true; });
        // Away and back through the history (about:blank: Chromium's own viewer for a text file would use an
        // inline style that the site CSP reports).
        await page.goto('about:blank');
        await page.goBack();
        await waitForRender(page);
        await page.waitForLoadState('load');
        const kept = await page.evaluate(() => window.e2eSamePage === true);
        t.diagnostic(kept ? 'restored from the back/forward cache' : 'loaded again on back');
        const shown = await shownForm(page);
        // Loaded again (a back/forward visit reads the tab's storage), the page shows the saved settings and
        // nothing the browser kept from the old form; from the back/forward cache it is the same page with its own
        // (consistent) settings.
        assert.deepEqual(shown, kept ? {os:['windows'], count:[3], clis:{A:'codex', B:'claude', C:'codex'}, cards:['A', 'B', 'C']} : {os:['macos'], count:[1], clis:{A:'claude', B:'claude', C:'codex'}, cards:['A']});
        assert.match(await page.locator('#next-steps-os').textContent(), new RegExp('^' + (kept ? 'Windows' : 'macOS') + '에서'));
        // The ZIP is what the screen shows.
        const {files} = await downloadZip(page, tempDir);
        const folder = `앞뒤 ${label}`, file = name => files.get(`${folder}/${name}`).toString('utf8');
        assert.match(file('README-workflow.md'), new RegExp(`\\(${shown.os[0] === 'windows' ? 'Windows' : 'macOS'}\\)\n`));
        const table = [...file('AGENTS.md').matchAll(/^\| ([A-C]) \| .* \| (Claude Code|Codex) \|$/gm)].map(match => [match[1], match[2] === 'Codex' ? 'codex' : 'claude']);
        assert.deepEqual(table, shown.cards.map(id => [id, shown.clis[id]]));
        assert.equal(files.has(`${folder}/.workflow/start/launch.ps1`), shown.os[0] === 'windows');
        assertCleanRun(observer);
      });
    });

    test('back/forward with browser storage blocked: the page opens fresh, says it cannot save, and keeps no old choice', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await page.addInitScript(() => { for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, {configurable:true, get() { throw new DOMException('blocked', 'SecurityError'); }}); });
        await openGenerator(page);
        assert.equal(await page.locator('#save-state').textContent(), '이 브라우저에서는 저장할 수 없습니다', 'said from the start, not after the first change');
        await page.locator('#os-windows').check();
        await page.locator('#mode-custom').check();
        await page.locator('#count-3').check();
        await page.locator('#cli-A').selectOption('codex');
        await page.evaluate(() => { window.e2eSamePage = true; });
        // Away and back through the history (about:blank: Chromium's own viewer for a text file would use an
        // inline style that the site CSP reports).
        await page.goto('about:blank');
        await page.goBack();
        await waitForRender(page);
        await page.waitForLoadState('load');
        const kept = await page.evaluate(() => window.e2eSamePage === true);
        t.diagnostic(kept ? 'restored from the back/forward cache' : 'loaded again on back');
        assert.deepEqual(await shownForm(page), kept ? {os:['windows'], count:[3], clis:{A:'codex', B:'', C:''}, cards:['A', 'B', 'C']} : {os:[], count:[], clis:{A:'', B:'', C:''}, cards:[]});
        assert.equal(await page.locator('#save-state').textContent(), '이 브라우저에서는 저장할 수 없습니다');
        await clickUnavailable(page, '#download-zip');
        const first = (await page.locator('#validation-errors li').allTextContents())[0];
        if (kept) assert.notEqual(first, '개발 OS를 선택해주세요.');
        else {
          assert.equal(first, '개발 OS를 선택해주세요.');
          assert.deepEqual((await shownForm(page)).os, [], 'no OS looks chosen while the list asks for one');
        }
        assertCleanRun(observer);
      });
    });

    test('stored stage-2 configurations and old stage-1 settings in localStorage do not reach the page; unreadable tab storage is moved aside', async t => {
      await withPage(t, options, async ({page, context, observer}) => {
        await openGenerator(page);
        const stageTwo = {[V1]:'{"schemaVersion":1,"project":{"name":"v1-name"}}', [V2]:'{\n  "schemaVersion": 2,\n  "project": {"name": "stage2-name", "context": "v2"}\n}'};
        const old = JSON.stringify({...createStage1Blank(), os:'windows', project:{name:'예전 설정', context:''}});
        const unreadable = '{"format":"workflow-studio.stage1","version":1,';
        await page.evaluate(([values, key, oldRaw, raw]) => {
          for (const [name, value] of Object.entries(values)) localStorage.setItem(name, value);
          localStorage.setItem(key, oldRaw);
          sessionStorage.setItem(key, raw);
        }, [stageTwo, KEY, old, unreadable]);
        await page.reload();
        await waitForRender(page);
        const area = name => page.evaluate(name => Object.fromEntries(Object.keys(window[name]).sort().map(key => [key, window[name].getItem(key)])), name);
        assert.deepEqual(await area('localStorage'), stageTwo, 'the old stage-1 settings are removed; stage-2 keys untouched');
        assert.deepEqual(await area('sessionStorage'), {[UNREADABLE]:unreadable}, 'the unreadable tab value moved to its own key');
        assert.match(await page.locator('#toast').textContent(), /읽지 못해 새로 시작합니다/);
        assert.match(await page.locator('#announcer').textContent(), /이전 내용은 따로 보관했습니다/);
        assert.equal(await page.locator('#project-name').inputValue(), '', 'neither stage-2 nor old values reach the page');
        assert.equal(await page.locator('#builder-workspace input[type="radio"]:checked').count(), 0, 'it starts blank');
        await page.locator('#project-name').fill('새 시작');
        assert.equal(await page.locator('#save-state').textContent(), '이 탭에 저장됨');
        const saved = await area('sessionStorage');
        assert.equal(JSON.parse(saved[KEY]).project.name, '새 시작');
        assert.equal(saved[UNREADABLE], unreadable);
        assert.deepEqual(await area('localStorage'), stageTwo, 'nothing goes back to localStorage');
        await page.reload();
        await waitForRender(page);
        assert.equal(await page.locator('#project-name').inputValue(), '새 시작', 'a reload keeps this tab\'s settings');
        assert.equal(await page.locator('#toast').isVisible(), false, 'a readable state opens quietly');
        // The address again in the same tab (a link or a bookmark would do the same) opens blank, and the tab's
        // settings go.
        await openGenerator(page);
        assert.equal(await page.locator('#project-name').inputValue(), '');
        assert.equal(await page.locator('#builder-workspace input[type="radio"]:checked').count(), 0);
        assert.deepEqual(await area('sessionStorage'), {[UNREADABLE]:unreadable});
        // A new visit (another tab) opens blank.
        const visit = await context.newPage();
        await openGenerator(visit);
        assert.equal(await visit.locator('#project-name').inputValue(), '');
        assert.equal(await visit.locator('#builder-workspace input[type="radio"]:checked').count(), 0);
        await visit.close();
        assertCleanRun(observer);
      });
    });
  });
}

describe('response headers (dist/_headers)', () => {
  test('the page and the files it loads carry the dist/_headers values and run under them without a violation', async t => {
    await withPage(t, viewports.desktop, async ({page, observer}) => {
      const responses = new Map();
      page.on('response', response => responses.set(new URL(response.url()).pathname, response));
      await openGenerator(page);
      await page.evaluate(() => document.fonts.ready);
      const expected = headersFor(server.rules, '/');
      for (const name of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'cross-origin-resource-policy']) assert.ok(expected[name], name + ' comes from dist/_headers');
      for (const pathname of ['/', '/theme.js', '/stage1-app.mjs', '/stage1-config.mjs', '/stage1-templates.mjs', '/style.css', '/fonts/JetBrainsMonoNLNerdFontMono-Regular.woff2']) {
        assert.ok(responses.has(pathname), pathname + ' was loaded');
        const headers = await responses.get(pathname).allHeaders();
        for (const [name, value] of Object.entries(headersFor(server.rules, pathname))) assert.equal(headers[name], value, `${pathname} ${name}`);
      }
      assertCleanRun(observer);
    });
  });

  test('another origin cannot show the page in a frame (frame-ancestors, X-Frame-Options)', async t => {
    // A second loopback server on another port is another origin.
    const framer = http.createServer((request, response) => { response.writeHead(200, {'content-type':'text/html; charset=utf-8'}); response.end(`<!doctype html><title>framer</title><iframe src="${server.origin}/"></iframe>`); });
    await new Promise((resolve, reject) => { framer.once('error', reject); framer.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise(resolve => { framer.closeAllConnections?.(); framer.close(() => resolve()); }));
    await withPage(t, viewports.desktop, async ({page, observer}) => {
      const requested = server.requests.length;
      await page.goto(`http://127.0.0.1:${framer.address().port}/`);
      await page.waitForLoadState('load');
      const frame = page.frames().find(item => item !== page.mainFrame());
      assert.ok(frame, 'the framing page has its iframe');
      assert.ok(server.requests.slice(requested).some(item => item.path === '/' && item.status === 200), 'the frame asked the site for the page');
      assert.equal(frame.url(), 'chrome-error://chromewebdata/', 'Chromium refused to render the page in the frame');
      assert.equal(await frame.locator('#builder-workspace').count(), 0);
      assert.ok(observer.consoleErrors().some(item => item.text.includes("frame-ancestors 'none'")), 'Chromium names frame-ancestors as the reason');
    });
  });
});
