// Browser end-to-end tests of the stage-1 generator page as deployed: the built dist/ on a
// static server, opened in headless Chromium at desktop (1440px) and mobile (390px) widths.
// They cover the flow a user takes on the site (fill in, change the CLIs, download the ZIP,
// reload) and the stage-1 scope (stage-2 areas hidden, no API calls, stage-1 ZIP), then run
// the downloaded ZIP's `start --dry-run`. The server sends the site's security headers
// (dist/_headers), so a Content-Security-Policy violation fails a test, and axe-core checks
// accessibility in the main page states. No AI model or real CLI window is involved.
// Run from the repository root: npm run test:e2e (builds dist/ first).
import {after, before, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createDefaults, buildPackageFiles} from '../web/package.mjs';
import {createDisabledHandoff} from '../web/handoff-model.mjs';
import {configurationForDownload} from '../web/export-config.mjs';
import {startStaticServer, headersFor, readZip, extractTo, observe, runAxe, saveFailureEvidence, resultsRoot} from './support.mjs';

const KEY = 'workflow-studio.config.v2', OPT_IN = 'workflow-studio.web-records-optin';
const reporting = {enabled:true, projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d', siteUrl:'https://records.example', transport:'https', apiUrl:'https://records.example/api'};
const viewports = {
  desktop:{viewport:{width:1440, height:900}},
  mobile:{viewport:{width:390, height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:2},
};
// Stage-2 areas that the stage-1 page keeps in its markup but never shows (web/features.mjs).
const STAGE_TWO_HIDDEN = ['#view-tabs', '#view-records', '#web-signin', '#records-option', '#include-web-records', '#records-panel', '#handoff-pane', '#handoff-enabled', '#add-stage', '#handoff-summary', '#workflow-steps-handoff-help'];
// axe-core checks it cannot decide by itself. Color contrast is undecidable where a text box
// overlaps another (dialogs, the scrolled file tree); every text and background color of the
// design measures at least 5.2:1 (docs/MVP_STATUS.md ⑦). Any other undecided check fails.
const AXE_NEEDS_REVIEW = new Set(['color-contrast']);

let server, browser;
before(async () => {
  // Evidence from an earlier run must not be mistaken for this one.
  await rm(resultsRoot, {recursive:true, force:true});
  server = await startStaticServer();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  // The server's own log: nothing on the static site asked for an API route or a favicon file.
  assert.deepEqual(server?.requests.filter(item => item.path.startsWith('/api')) ?? [], [], 'static server saw /api requests');
  assert.deepEqual(server?.requests.filter(item => item.path === '/favicon.ico') ?? [], [], 'static server saw /favicon.ico requests');
});

/** One fresh browser context per test (empty localStorage). On failure the screenshot and
 * page log go to e2e/test-results/ before the error is rethrown. */
async function withPage(t, options, body) {
  const context = await browser.newContext({...options, acceptDownloads:true});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const observer = await observe(page, server.origin);
  const temporary = [];
  const tempDir = async prefix => { const dir = await mkdtemp(path.join(os.tmpdir(), prefix)); temporary.push(dir); return dir; };
  try {
    await body({page, observer, tempDir});
  } catch (error) {
    const saved = await saveFailureEvidence(t.fullName ?? t.name, page, observer, error).catch(saveError => ['evidence not saved: ' + saveError.message]);
    t.diagnostic('failure evidence: ' + saved.join(', '));
    throw error;
  } finally {
    await context.close();
    for (const dir of temporary) await rm(dir, {recursive:true, force:true});
  }
}

/** Opens the generator and waits until app.mjs has rendered the file tree. */
async function openGenerator(page, hash = '') {
  await page.goto(server.origin + '/' + hash);
  await waitForRender(page);
}
async function waitForRender(page) {
  await page.waitForFunction(() => /개 파일$/.test(document.querySelector('#file-count')?.textContent ?? ''));
}

function assertCleanRun(observer) {
  assert.deepEqual(observer.apiRequests(), [], '/api requests');
  assert.deepEqual(observer.foreignRequests(), [], 'requests to another origin');
  assert.deepEqual(observer.failures(), [], 'failed requests or error responses');
  assert.deepEqual(observer.log.errors, [], 'uncaught page errors');
  assert.deepEqual(observer.cspViolations(), [], 'Content-Security-Policy violations (dist/_headers)');
  assert.deepEqual(observer.headerWarnings(), [], 'console messages about the response headers');
  assert.deepEqual(observer.consoleErrors(), [], 'console errors');
}

async function assertStageTwoHidden(page) {
  for (const selector of STAGE_TWO_HIDDEN) assert.equal(await page.locator(selector).isVisible(), false, selector + ' must stay hidden');
  // Each agent's automatic-work file edit mode is stage 2 as well.
  assert.equal(await page.locator('[data-agent-field="editMode"]').count(), 0, 'file edit mode selects');
}

async function openAllDetails(page) {
  await page.evaluate(() => { for (const item of document.querySelectorAll('details')) if (!item.closest('[hidden]')) item.open = true; });
}

/** Fills every required field of the default workflow (its sections must be open). */
async function fillRequired(page, label) {
  await page.locator('#workflow-name').fill(`필수 입력 ${label}`);
  await page.locator('#project-name').fill(`required-${label}`);
  await page.locator('#workflow-steps').fill('A 구현 → B 리뷰');
  for (const id of ['A', 'B']) {
    await page.locator(`[data-agent-id="${id}"][data-agent-field="role"]`).fill(id + ' 역할');
    await page.locator(`[data-agent-id="${id}"][data-agent-field="instructions"]`).fill(id + ' 지침');
  }
}

/** The focused element as `id`, or `agent:field` for the agent inputs that have no id. */
async function focusedField(page) {
  return page.evaluate(() => { const item = document.activeElement; return item?.id || (item?.dataset?.agentId ? item.dataset.agentId + ':' + item.dataset.agentField : item?.tagName); });
}

/** axe-core on the page as it is now: no violation, and nothing undecided but AXE_NEEDS_REVIEW. */
async function assertAccessible(page, state, reviewed) {
  const result = await runAxe(page);
  assert.deepEqual(result.violations, [], `${state}: axe-core ${result.version} violations`);
  assert.deepEqual(result.incomplete.filter(rule => !AXE_NEEDS_REVIEW.has(rule.id)), [], `${state}: axe-core ${result.version} checks left undecided`);
  for (const rule of result.incomplete) reviewed.push(`${state} ${rule.id} ×${rule.nodes.length}`);
}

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

/** Clicks ZIP 다운로드 and returns the suggested name and the entries of the downloaded file. */
async function downloadZip(page, tempDir) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download-zip').click()]);
  assert.equal(await download.failure(), null);
  const file = path.join(await tempDir('workflow-e2e-download-'), download.suggestedFilename());
  await download.saveAs(file);
  return {name:download.suggestedFilename(), files:readZip(await readFile(file))};
}

/** The ZIP must be exactly what the packaging code builds from the stored configuration under
 * the stage-1 download rules (no web records, automatic handoff off), and stage-1 in content. */
function assertStageOneZip(files, stored) {
  const expected = buildPackageFiles(configurationForDownload(stored));
  assert.deepEqual([...files.keys()].sort(), expected.map(file => file.path).sort(), 'ZIP file list');
  for (const file of expected) assert.equal(files.get(file.path).toString('utf8'), file.content, file.path);
  const project = JSON.parse(files.get('.workflow/project.json').toString('utf8'));
  assert.equal(Object.hasOwn(project, 'reporting'), false, 'project.json carries no web-records settings');
  for (const workflow of project.workflows) assert.deepEqual(workflow.handoff, createDisabledHandoff(), workflow.id + ': automatic handoff off');
  const readme = files.get('README-workflow.md').toString('utf8');
  assert.match(readme, /자동 인계와 작업 현황\(웹 기록\)은 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다/);
  assert.doesNotMatch(readme, /웹 기록은 선택하지 않았습니다/);
  return project;
}

/** Unpacks the ZIP into a path with a space and Korean text and runs its start dry run. */
async function dryRunStart(files, tempDir, workflowId) {
  const root = path.join(await tempDir('workflow-e2e-zip-'), '작업 폴더', 'proj');
  await extractTo(root, files);
  const result = spawnSync(process.execPath, ['workflow.mjs', 'start', '--dry-run', ...(workflowId ? ['--workflow', workflowId] : [])], {cwd:root, encoding:'utf8', timeout:30000, stdio:['ignore', 'pipe', 'pipe']});
  assert.equal(result.status, 0, `start --dry-run exit code\n${result.stderr}${result.stdout}`);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.startMode, 'simple');
  assert.equal(Object.hasOwn(plan, 'bindingChecks'), false);
  for (const item of plan.plans) for (const token of ['--session-id', '--settings', '--remote', 'resume']) assert.ok(!item.args.includes(token), item.agent + ' ' + token);
  return plan;
}

for (const [label, options] of Object.entries(viewports)) {
  describe(`${label} ${options.viewport.width}px`, () => {
    test('loads with only the generator: stage-2 areas hidden, no console errors, failed requests or /api calls, no horizontal overflow', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        assert.match(await page.title(), /Workflow Studio/);
        // Page metadata, and the empty icon that keeps the browser from asking for /favicon.ico.
        assert.equal(await page.locator('html').getAttribute('lang'), 'ko');
        assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /ZIP[\s\S]*node workflow\.mjs start[\s\S]*가제/);
        assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), 'dark');
        assert.equal(await page.locator('link[rel="icon"]').getAttribute('href'), 'data:,');
        for (const selector of ['#builder-intro h1', '#builder-workspace', '#workflow-name', '#project-name', '#download-zip', '#guide-button', '#file-tree']) assert.ok(await page.locator(selector).isVisible(), selector + ' visible');
        await assertStageTwoHidden(page);
        await assertNoHorizontalOverflow(page, 'first load');
        await openAllDetails(page);
        // With every visible section open: the model settings stay, permissions and handoff do not appear.
        assert.deepEqual(await page.locator('details.agent-options > summary').allTextContents(), ['모델 설정', '모델 설정']);
        assert.ok(await page.locator('#primary-agent').isVisible(), '처음 대화할 담당 visible');
        for (const agent of ['A', 'B']) assert.ok(await page.locator(`[data-agent-id="${agent}"][data-agent-field="model"]`).isVisible(), agent + ' model visible');
        await assertStageTwoHidden(page);
        await assertNoHorizontalOverflow(page, 'all sections open');
        // The observers saw the page's own module loads, so an empty error list means something.
        for (const asset of ['/app.mjs', '/features.mjs', '/package.mjs']) {
          assert.ok(observer.log.requests.some(item => item.url === server.origin + asset), 'browser request log has ' + asset);
          assert.ok(server.requests.some(item => item.path === asset && item.status === 200), 'server log has ' + asset);
        }
        assertCleanRun(observer);
      });
    });

    test('opening #records directly keeps the generator and removes the hash', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page, '#records');
        assert.equal(await page.evaluate(() => location.hash), '', 'the #records hash is removed');
        assert.equal(page.url(), server.origin + '/');
        assert.ok(await page.locator('#builder-workspace').isVisible(), 'the generator stays');
        await assertStageTwoHidden(page);
        await page.reload();
        await waitForRender(page);
        assert.equal(page.url(), server.origin + '/');
        assert.ok(await page.locator('#builder-workspace').isVisible());
        assertCleanRun(observer);
      });
    });

    test('the usage dialog opens with the stage-1 steps and closes, by pointer and by keyboard', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        // Found by its role and heading: the dialog is named 시작하기.
        const dialog = page.getByRole('dialog', {name:'시작하기'});
        await page.locator('#guide-button').click();
        await dialog.waitFor({state:'visible'});
        assert.equal(await dialog.evaluate(item => item.open), true);
        const text = await dialog.innerText();
        assert.match(text, /node workflow\.mjs start/);
        assert.doesNotMatch(text, /작업 현황|웹 기록|자동 인계|대시보드/);
        await dialog.locator('[data-close-dialog="guide-dialog"]').click();
        await dialog.waitFor({state:'hidden'});
        // By keyboard: focus moves into the dialog, Escape closes it and focus returns to 사용법.
        await page.locator('#guide-button').focus();
        await page.keyboard.press('Enter');
        await dialog.waitFor({state:'visible'});
        assert.equal(await page.evaluate(() => document.activeElement?.dataset.closeDialog), 'guide-dialog', 'focus is on the dialog close button');
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        assert.equal(await focusedField(page), 'guide-button', 'focus returns to the button that opened the dialog');
        assertCleanRun(observer);
      });
    });

    test('axe-core finds no accessibility violation on first view, with every section open, in both dialogs and with the missing-input list; the skip link works', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        const reviewed = [];
        await assertAccessible(page, 'first view', reviewed);
        // The first Tab reaches the skip link, which moves focus to the settings.
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.className), 'skip-link');
        await page.keyboard.press('Enter');
        assert.equal(await focusedField(page), 'builder-workspace');
        await openAllDetails(page);
        await assertAccessible(page, 'every section open', reviewed);
        await page.locator('#guide-button').click();
        await page.locator('#guide-dialog').waitFor({state:'visible'});
        await assertAccessible(page, 'usage dialog', reviewed);
        await page.keyboard.press('Escape');
        await page.locator('#guide-dialog').waitFor({state:'hidden'});
        await page.locator('#download-zip').click();
        await page.locator('#validation-errors').waitFor({state:'visible'});
        await assertAccessible(page, 'missing-input list', reviewed);
        await fillRequired(page, label);
        await page.locator('#preview-package').click();
        const preview = page.getByRole('dialog', {name:'다운로드할 파일'});
        await preview.waitFor({state:'visible'});
        await assertAccessible(page, 'file preview dialog', reviewed);
        // The scrolling file text is reachable by keyboard and named after the file shown.
        assert.equal(await page.getByRole('region', {name:'README-workflow.md'}).count(), 1, 'file text region named after the file');
        assert.equal(await page.locator('.preview-content').getAttribute('tabindex'), '0');
        assert.equal(await page.locator('.preview-file[aria-current="true"]').textContent(), 'README-workflow.md');
        t.diagnostic('axe-core left for review (contrast of partly covered text): ' + (reviewed.join(', ') || 'none'));
        assertCleanRun(observer);
      });
    });

    test('an incomplete form lists what is missing and moves through the fields in screen order; the ZIP button keeps focus and names the next step', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        const errors = () => page.locator('#validation-errors li').allTextContents();
        // 내용 보기 is not a dead button: like ZIP 다운로드 it lists what is missing.
        assert.equal(await page.locator('#preview-package').isDisabled(), false);
        await page.locator('#preview-package').click();
        assert.equal(await page.locator('#preview-dialog').isVisible(), false);
        assert.equal((await errors()).length, 5);
        assert.equal(await focusedField(page), 'workflow-name', '01 작업 방식 이름 comes first');
        // Typing that changes nothing in the list leaves the list alone; so does the save status
        // (a live region) once it says 저장됨.
        await page.locator('#project-context').fill('배경');
        await page.evaluate(() => { window.e2eFirstError = document.querySelector('#validation-errors li'); window.e2eSaveText = document.querySelector('#save-state').firstChild; });
        await page.locator('#project-context').fill('배경 설명');
        assert.equal(await page.evaluate(() => window.e2eFirstError.isConnected), true, 'missing-input list was rebuilt without a change');
        assert.equal(await page.evaluate(() => document.querySelector('#save-state').firstChild === window.e2eSaveText), true, 'save status text was rewritten');
        // The screen-reader alert changes only when ZIP 다운로드 or 내용 보기 is pressed, never while
        // typing, although the messages carry the workflow name and the visible list follows each letter.
        await page.evaluate(() => {
          window.e2eAlertChanges = 0;
          const inAlert = item => (item.nodeType === 1 ? item : item.parentElement)?.closest('[role="alert"]');
          new MutationObserver(records => { window.e2eAlertChanges += records.filter(record => inAlert(record.target)).length; }).observe(document.body, {childList:true, subtree:true, characterData:true});
        });
        const alertChanges = () => page.evaluate(() => window.e2eAlertChanges);
        const alertText = () => page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map(item => item.textContent).join('\n'));
        await page.locator('#workflow-name').pressSequentially('abcdef');
        const whileTyping = await alertChanges();
        assert.ok(whileTyping <= 1, `the alert region changed ${whileTyping} times while six letters were typed`);
        assert.deepEqual(await errors(), ['프로젝트 이름을 입력해주세요.', 'abcdef: 작업 순서와 인계 조건을 입력해주세요.', 'abcdef: A의 맡을 일과 지침을 입력해주세요.', 'abcdef: B의 맡을 일과 지침을 입력해주세요.'], 'the visible list follows the typing');
        // Each press announces the list again, also when nothing changed since the last press.
        for (const press of [1, 2]) {
          const before = await alertChanges();
          await page.locator('#download-zip').click();
          assert.ok(await alertChanges() > before, `press ${press} of ZIP 다운로드 announces the missing inputs`);
          assert.match(await alertText(), /abcdef: 작업 순서와 인계 조건을 입력해주세요\./);
        }
        const steps = [
          ['#workflow-name', 'project-name', '작업 방식'], ['#project-name', 'workflow-steps', `ux-${label}`], ['#workflow-steps', 'A:role', 'A 구현 → B 리뷰'],
          ['[data-agent-id="A"][data-agent-field="role"]', 'A:instructions', 'A 역할'], ['[data-agent-id="A"][data-agent-field="instructions"]', 'B:role', 'A 지침'],
          ['[data-agent-id="B"][data-agent-field="role"]', 'B:instructions', 'B 역할'],
        ];
        for (const [selector, next, value] of steps) {
          await page.locator(selector).fill(value);
          await page.locator('#download-zip').click();
          assert.equal(await focusedField(page), next, `after ${selector} the next missing field is focused (its section opens)`);
        }
        assert.deepEqual(await errors(), ['작업 방식: B의 맡을 일과 지침을 입력해주세요.']);
        await page.locator('[data-agent-id="B"][data-agent-field="instructions"]').fill('B 지침');
        assert.equal(await page.locator('#validation-errors').isVisible(), false);
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        // By keyboard: Enter on ZIP 다운로드 downloads, focus stays on the button, the toast names the next step.
        await page.locator('#download-zip').focus();
        const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
        assert.equal(await download.failure(), null);
        assert.equal(download.suggestedFilename(), `ux-${label}-workflow.zip`);
        assert.equal(await focusedField(page), 'download-zip', 'focus stays on ZIP 다운로드');
        assert.match(await page.locator('#toast').textContent(), /프로젝트 폴더에 풀고.*node workflow\.mjs start/);
        assert.match(await page.locator('.launch-panel h3').textContent(), /ZIP을 프로젝트 폴더에 풀고/);
        assertCleanRun(observer);
      });
    });

    test('the empty preset list and an unreadable backup file explain themselves in Korean', async t => {
      await withPage(t, options, async ({page, observer}) => {
        await openGenerator(page);
        await page.locator('input[name="workflow-source"][value="preset"]').check();
        assert.match(await page.locator('#preset-empty').textContent(), /프리셋이 아직 없습니다\. 직접 작성을 선택/);
        assert.equal(await page.locator('#download-zip').isDisabled(), true);
        await page.locator('input[name="workflow-source"][value="custom"]').check();
        const before = await page.evaluate(key => localStorage.getItem(key), KEY);
        await page.locator('#config-file').setInputFiles({name:'broken.json', mimeType:'application/json', buffer:Buffer.from('not json')});
        await page.locator('#toast').waitFor({state:'visible'});
        assert.equal(await page.locator('#toast').textContent(), '불러올 수 없어요: JSON 형식이 아닙니다. 구성 백업으로 저장한 .json 파일을 선택해주세요.');
        assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), before, 'the saved configuration is unchanged');
        assertCleanRun(observer);
      });
    });

    test('authored settings and CLI choices download a stage-1 ZIP that starts by the simple path and survive a reload', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        await openGenerator(page);
        const input = {workflow:`E2E 작업 방식 ${label}`, project:`e2e-${label}`, context:'브라우저 시험이 입력한 배경', steps:'B 설계 → A 구현 → 완료 보고'};
        await page.locator('#workflow-name').fill(input.workflow);
        await page.locator('#project-name').fill(input.project);
        await page.locator('#project-context').fill(input.context);
        await page.locator('#workflow-document > summary').click();
        await page.locator('#workflow-steps').fill(input.steps);
        const agents = {A:{role:'구현 담당', instructions:'A 지침: 구현하고 검증하세요.', cli:'codex'}, B:{role:'설계 담당', instructions:'B 지침: 설계를 정리하세요.', cli:'claude'}};
        for (const [id, agent] of Object.entries(agents)) {
          await page.locator(`#agent-document-${id} > summary`).click();
          await page.locator(`[data-agent-id="${id}"][data-agent-field="role"]`).fill(agent.role);
          await page.locator(`[data-agent-id="${id}"][data-agent-field="instructions"]`).fill(agent.instructions);
          await page.locator(`select[data-agent-id="${id}"][data-agent-field="cli"]`).selectOption(agent.cli);
        }
        await page.locator('#execution-settings > summary').click();
        await page.locator('#primary-agent').selectOption('B');
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        assert.equal(await page.locator('#file-tree .tree-root').textContent(), input.project + '/');
        await assertNoHorizontalOverflow(page, 'filled form');

        const stored = JSON.parse(await page.evaluate(key => localStorage.getItem(key), KEY));
        assert.ok(stored, 'the page saved the configuration in this browser');
        const {name, files} = await downloadZip(page, tempDir);
        assert.equal(name, `${input.project}-workflow.zip`);
        const project = assertStageOneZip(files, stored);
        const workflow = project.workflows.find(item => item.id === project.defaultWorkflowId);
        assert.equal(project.project.name, input.project);
        assert.equal(project.project.context, input.context);
        assert.equal(workflow.name, input.workflow);
        assert.equal(workflow.steps, input.steps);
        assert.equal(workflow.primaryAgent, 'B');
        assert.deepEqual(workflow.agents.map(agent => [agent.id, agent.cli, agent.role, agent.instructions]), Object.entries(agents).map(([id, agent]) => [id, agent.cli, agent.role, agent.instructions]));

        const plan = await dryRunStart(files, tempDir);
        assert.equal(plan.primaryAgent, 'B');
        assert.deepEqual(plan.plans.map(item => [item.agent, item.cli]), [['A', 'codex'], ['B', 'claude']]);
        for (const item of plan.plans) assert.match(item.prompt, new RegExp(`node workflow\\.mjs context --agent ${item.agent}`));

        // The browser copy brings every field back after a reload.
        await page.reload();
        await waitForRender(page);
        assert.equal(await page.locator('#workflow-name').inputValue(), input.workflow);
        assert.equal(await page.locator('#project-name').inputValue(), input.project);
        assert.equal(await page.locator('#project-context').inputValue(), input.context);
        assert.equal(await page.locator('#workflow-steps').inputValue(), input.steps);
        for (const [id, agent] of Object.entries(agents)) {
          assert.equal(await page.locator(`select[data-agent-id="${id}"][data-agent-field="cli"]`).inputValue(), agent.cli);
          assert.equal(await page.locator(`[data-agent-id="${id}"][data-agent-field="role"]`).inputValue(), agent.role);
          assert.equal(await page.locator(`[data-agent-id="${id}"][data-agent-field="instructions"]`).inputValue(), agent.instructions);
        }
        assert.equal(await page.locator('#primary-agent').inputValue(), 'B');
        assert.equal(await page.locator('#draft-state').textContent(), '다운로드 준비 완료');
        assertCleanRun(observer);
      });
    });

    test('a saved configuration with automatic handoff and web records on still gives the stage-1 page and ZIP', async t => {
      await withPage(t, options, async ({page, observer, tempDir}) => {
        const saved = {...createDefaults(), reporting};
        assert.ok(saved.workflows.every(workflow => workflow.handoff.enabled), 'fixture turns automatic handoff on');
        await openGenerator(page);
        await page.evaluate(([key, value, optIn]) => { localStorage.setItem(key, value); localStorage.setItem(optIn, 'true'); }, [KEY, JSON.stringify(saved), OPT_IN]);
        await page.reload();
        await waitForRender(page);
        assert.equal(await page.locator('#workflow-name').inputValue(), saved.workflows[0].name);
        await assertStageTwoHidden(page);
        await openAllDetails(page);
        await assertStageTwoHidden(page);

        const {files} = await downloadZip(page, tempDir);
        const project = assertStageOneZip(files, saved);
        assert.deepEqual(project.workflows.map(workflow => workflow.id), saved.workflows.map(workflow => workflow.id));
        for (const workflow of saved.workflows) {
          const plan = await dryRunStart(files, tempDir, workflow.id);
          assert.deepEqual(plan.plans.map(item => [item.agent, item.cli]), workflow.agents.map(agent => [agent.id, agent.cli]));
        }
        // Downloading does not rewrite the browser copy: the stage-2 settings stay for later.
        const after = JSON.parse(await page.evaluate(key => localStorage.getItem(key), KEY));
        assert.deepEqual(after.reporting, reporting);
        assert.ok(after.workflows.every(workflow => workflow.handoff.enabled));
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
      for (const pathname of ['/', '/app.mjs', '/style.css', '/fonts/JetBrainsMonoNLNerdFontMono-Regular.ttf']) {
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
