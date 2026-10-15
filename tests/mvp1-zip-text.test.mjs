import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, readdir, stat, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {createDefaults, buildPackageFiles} from '../web/package.mjs';
import {createDisabledHandoff, createHandoffPreset} from '../web/handoff-model.mjs';
import {createBuilderDefaults} from '../web/builder-state.mjs';
import {configurationForDownload} from '../web/export-config.mjs';

// A stage-1 ZIP (automatic handoff off in every workflow and no web records; the page always
// downloads one) describes only the stage-1 flow: start opens each official CLI and the user asks
// each agent in its window. Its documents and workflow.mjs output neither present a stage-2
// feature as current nor point to a page area that stage 1 hides (stage editor, web-records
// option, work status). Stage-2 commands only say so. A stage-2 ZIP keeps every file unchanged.

const https = {enabled:true, projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d', siteUrl:'https://records.example', transport:'https', apiUrl:'https://records.example/api'};
const mcp = {enabled:true, projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d', siteUrl:'https://workflow-studio-mvp.gustjq2580.chatgpt.site', connectorId:'asdk_app_sites_64daa61f2ae88191bd8a23a475201928'};
const off = config => { for (const workflow of config.workflows) workflow.handoff = createDisabledHandoff(); return config; };

// Representative stage-1 downloads: A/B pair, one agent only (with an old saved edit mode), primary B.
const STAGE_ONE = {
  pair:() => configurationForDownload(createDefaults()),
  solo:() => {
    const config = createBuilderDefaults(), workflow = config.workflows[0];
    config.project.name = '한 명 프로젝트'; workflow.name = '혼자 구현'; workflow.steps = 'A 구현 → 완료 보고';
    Object.assign(workflow.agents[0], {role:'구현 담당', instructions:'구현하세요.', editMode:'project'});
    workflow.agents[1].enabled = false;
    return configurationForDownload(config);
  },
  primaryB:() => {
    const config = createDefaults(), workflow = config.workflows[0];
    config.project = {name:'primary-b', context:'검색 오류를 고칩니다.'};
    workflow.primaryAgent = 'B'; workflow.agents[0].cli = 'codex'; workflow.agents[1].cli = 'claude'; workflow.agents[1].model = 'sonnet';
    return configurationForDownload({...config, reporting:https});
  },
};

async function extract(t, config) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'workflow-mvp1-text-'));
  t.after(() => rm(base, {recursive:true, force:true}));
  const root = path.join(base, '작업 폴더 q');
  const files = buildPackageFiles(config);
  for (const file of files) { const target = path.join(root, file.path); await mkdir(path.dirname(target), {recursive:true}); await writeFile(target, file.content); }
  return {root, files};
}
async function tree(root) {
  const found = {};
  async function visit(directory) {
    for (const item of await readdir(directory, {withFileTypes:true})) {
      const file = path.join(directory, item.name);
      if (item.isDirectory()) await visit(file);
      else found[path.relative(root, file)] = createHash('sha256').update(await readFile(file)).digest('hex') + ' ' + (await stat(file)).mtimeMs;
    }
  }
  await visit(root);
  return found;
}
const run = (root, args) => spawnSync(process.execPath, [path.join(root, 'workflow.mjs'), ...args], {cwd:root, encoding:'utf8', timeout:25000});

// Stage-2 wording that a stage-1 document must not contain. Guards such as "run/resume 호출은 하지 마세요" stay.
const STAGE_TWO_DOCUMENT_TEXT = [
  /단계 편집기/, /웹에서 (?:실행 )?단계/, /웹 기록(?:을|이) (?:명시적으로 )?선택/, /웹 기록은 선택하지/, /작업 기록 → CLI 연결/,
  /--detach/, /run --request-file/, /RUN_?ID/, /새 run은/, /resume은 해당 실행/, /실행기가 (?:그 문서|각 담당|단계)/,
  /\.workflow\/runs\//, /이 실행기의 기록/, /자동 작업의 파일 수정 권한/, /명시적 자동 인계 설정/, /실행 단계가 설정되지/,
  /최대 단계 실행 횟수/, /단계 제한 시간/, /v1 구성/, /\$finish|\$pause|needs_input/, /native/i, /app-server/, /자동 종료/,
];

for (const [name, configure] of Object.entries(STAGE_ONE)) {
  test(`stage-1 ZIP documents (${name}) describe only the stage-1 flow`, async t => {
    const config = configure();
    assert.equal(config.reporting, undefined);
    const {files} = await extract(t, config);
    const documents = files.filter(file => file.path.endsWith('.md'));
    assert.ok(documents.length >= 7);
    for (const file of documents) for (const pattern of STAGE_TWO_DOCUMENT_TEXT) assert.doesNotMatch(file.content, pattern, file.path);
    const readme = files.find(file => file.path === 'README-workflow.md').content;
    assert.match(readme, /## 2단계 예정 기능\n\n자동 인계와 작업 현황\(웹 기록\)은 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다\./);
    assert.match(readme, /웹 로그인·기록 서버·연결 키 없이/);
    assert.match(readme, /2단계용 명령\(run·resume·status·sync·connect\)은 이 ZIP에서 실행해도 작업하지 않고 안내만 출력합니다/);
    assert.match(readme, /start 뒤에는 각 담당의 창에 직접 요청합니다/);
    for (const workflow of config.workflows) {
      const base = `.workflow/workflows/${workflow.id}/`, text = file => files.find(item => item.path === base + file).content;
      assert.match(text('WORKFLOW.md'), /## 자동 인계\n\n자동 인계는 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다\. start는 담당별 새 터미널 창에서/);
      assert.match(text('WORKFLOW.md'), /각 담당은 새 작업을 받을 때 \.workflow\/PROJECT_CONTEXT\.md를 다시 읽습니다/);
      for (const agent of workflow.agents) {
        assert.match(text(agent.id + '.md'), /파일 수정·명령 실행 권한: 각 CLI의 기존 설정과 승인 절차를 따릅니다/);
        const start = text('START-' + agent.id + '.md');
        assert.match(start, /자동 인계가 꺼져 있습니다/);
        assert.match(start, /기록이 없다는 이유만으로 신규 프로젝트로 단정하지/);
        if (agent.id === workflow.primaryAgent) assert.match(start, /아직 요청이 없으면 다음 할 일을 물으세요\. 다른 담당은 새 작업을 받을 때 \.workflow\/PROJECT_CONTEXT\.md를 다시 읽습니다\./);
      }
    }
    // The saved settings themselves are unchanged (for example an old edit mode), only described for stage 1.
    assert.deepEqual(JSON.parse(files.find(file => file.path === '.workflow/project.json').content), config);
  });
}

const HELP_STAGE_TWO = /--detach|--request-file|RUN_ID|--token-file|--client-id|Web reporting|start and run|native/;
test('stage-1 workflow.mjs help lists the stage-1 commands and marks the stage-2 ones as unused', async t => {
  const {root} = await extract(t, STAGE_ONE.pair());
  let first;
  for (const args of [[], ['--help'], ['start', '--help'], ['run', '--help'], ['sync', '--help']]) {
    const result = run(root, args);
    assert.equal(result.status, 0, args.join(' '));
    assert.equal(result.stderr, '');
    first ??= result.stdout;
    assert.equal(result.stdout, first, 'every help form prints the same text');
  }
  for (const command of ['doctor [--workflow ID] [--json]', 'context --agent A|B [--workflow ID]', 'start [--workflow ID] [--dry-run]']) assert.ok(first.includes('node workflow.mjs ' + command), command);
  assert.doesNotMatch(first, HELP_STAGE_TWO);
  assert.match(first, /This is a stage-1 ZIP: automatic handoff and web records are stage-2 features, so run, resume, status, sync and connect are not used here\./);
  assert.match(first, /이 ZIP은 1단계 구성이라 자동 인계·웹 기록\(2단계\)을 쓰지 않습니다\. start 뒤에는 각 담당의 창에 직접 요청하세요\./);
  assert.match(first, /Running it again opens new windows\. After start, ask each agent directly in its window\./);
  assert.match(first, /--model-a ID --model-b ID --no-model-prompt/);
});

test('stage-2 commands in a stage-1 ZIP only explain that, keep their exit meaning and change no file', async t => {
  for (const name of ['pair', 'solo']) {
    const {root} = await extract(t, STAGE_ONE[name]());
    const before = await tree(root);
    // As before: status and sync alone succeed with nothing to show or send (stdout, 0);
    // a named run, an invalid option, run, resume and connect do not do what was asked (stderr, 1).
    for (const [args, status, english] of [
      [['status'], 0, 'there are no automatic handoff runs to show'],
      [['sync'], 0, 'nothing was sent to the web'],
      [['status', 'abc-1'], 1, 'there are no automatic handoff runs to show'],
      [['sync', 'abc-1'], 1, 'nothing was sent to the web'],
      [['sync', '--x'], 1, 'nothing was sent to the web'],
      [['run', '--request-file', 'req.md'], 1, 'no workflow run was started'],
      [['run', '--request-file', 'req.md', '--dry-run'], 1, 'no workflow run was started'],
      [['run', '--request-file', 'req.md', '--detach'], 1, 'no workflow run was started'],
      [['resume', 'abc-1', '--answer-file', 'a.md'], 1, 'no run was resumed'],
      [['resume', 'abc-1', '--retry', '--detach'], 1, 'no run was resumed'],
      [['connect'], 1, 'there is no web connection to set up'],
      [['connect', '--token-file', 'x.key'], 1, 'there is no web connection to set up'],
    ]) {
      const label = name + ': ' + args.join(' ');
      const result = run(root, args);
      assert.equal(result.status, status, label);
      const [message, other] = status === 0 ? [result.stdout, result.stderr] : [result.stderr, result.stdout];
      assert.equal(other, '', label);
      assert.equal(message, `${args[0]} is a stage-2 command (automatic handoff and web records). This stage-1 ZIP does not use them, so ${english}.\n이 ZIP은 1단계 구성이라 자동 인계·웹 기록을 쓰지 않으므로 ${{run:'작업을 시작하지 않았습니다', resume:'재개할 실행이 없습니다', status:'표시할 자동 인계 실행이 없습니다', sync:'웹으로 보낸 것이 없습니다', connect:'연결할 웹 기록이 없습니다'}[args[0]]}. 할 일은 각 담당의 창에 직접 요청하세요.\n`, label);
      assert.doesNotMatch(message, /web records selected|web dashboard|Automatic handoff is disabled|ENOENT|Detached runner|Workflow task failed|Workflow connection failed|<ROOT>|작업 폴더/, label);
    }
    // No detached runner, log, outbox or connection file was created.
    assert.deepEqual(await tree(root), before, name);
    // Unknown commands keep their usage error.
    const unknown = run(root, ['foo']);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Invalid command or options/);
  }
});

test('stage-1 doctor names automatic handoff and web records as stage 2 and start alone for --workflow', async t => {
  const config = STAGE_ONE.pair();
  const {root} = await extract(t, config);
  const doctor = await import(pathToFileURL(path.join(root, '.workflow/lib/doctor.mjs')).href);
  const missing = async () => { throw Object.assign(new Error('fixture: no CLI'), {code:'SIMPLE_START_CLI_NOT_FOUND'}); };
  const report = await doctor.runDoctor({root, workflowId:'design-build', platform:'win32', checkTerminal:async () => true, resolveCommands:{claude:missing, codex:missing}});
  const message = id => report.checks.find(check => check.id === id).message;
  assert.equal(report.startMode, 'simple');
  assert.equal(message('configuration'), 'Saved configuration and assignments are valid.');
  assert.equal(message('workflow.selection'), 'Only the selected workflow is checked. defaultWorkflowId is unchanged; use the same --workflow ID for start.');
  assert.match(message('workflow.handoff'), /^Automatic handoff is a stage-2 feature and is not used by this ZIP\. start opens each enabled agent's official CLI/);
  assert.equal(message('reporting'), 'Web records are a stage-2 feature and are not used by this ZIP. The website only generates the ZIP; web login, a reporting server, and a connection key are not required.');
  // Machine-readable codes stay the same.
  assert.deepEqual(['configuration', 'workflow.selection', 'workflow.handoff', 'reporting'].map(id => report.checks.find(check => check.id === id).code), ['CONFIG_VALID', 'NONDEFAULT_WORKFLOW', 'HANDOFF_DISABLED', 'OPTIONAL_REPORTING_OFF']);
  const text = doctor.formatDoctorReport(report);
  assert.doesNotMatch(text, /stage graph|start and run|Web records are off|off for this workflow|--detach/);
  const cli = run(root, ['doctor', '--bogus']);
  assert.equal(cli.status, 2);
});

// Stage 2 (automatic handoff or web records on) keeps the earlier ZIP byte for byte: these
// digests were taken from main 128388a. Update them only with an intended stage-2 change.
const STAGE_TWO = {
  'automatic handoff on':() => createDefaults(),
  'automatic handoff on, HTTPS web records':() => ({...createDefaults(), reporting:https}),
  'automatic handoff off, HTTPS web records':() => ({...off(createDefaults()), reporting:https}),
  'automatic handoff off, MCP web records':() => ({...off(createDefaults()), reporting:mcp}),
  'one workflow on and one off':() => { const config = createDefaults(); config.workflows[0].handoff = createDisabledHandoff(); return config; },
  'B alone with automatic handoff on':() => { const config = createDefaults(), workflow = config.workflows[0]; workflow.agents[0].enabled = false; workflow.primaryAgent = 'B'; workflow.handoff = createHandoffPreset('solo'); return config; },
};
const STAGE_TWO_DIGESTS = {
  'automatic handoff on':'1cdb8a457596f51f44f19ef6cf52e52723c2424f8dc19f396d6feba8dcf2c31e',
  'automatic handoff on, HTTPS web records':'03e2feeef0612596cde60bf435d26e9653d0c841148e6003ce7fcb2d451e5af1',
  'automatic handoff off, HTTPS web records':'bb08c7f48cd4e8022cfbf4e7ac5014ddf936614a0c42f5b8d8d7cbe6bda12e2b',
  'automatic handoff off, MCP web records':'ac9d3bd90de6b68b6586ba1fc1952c0083f6246935eec0c2343f019b848e4287',
  'one workflow on and one off':'4504f10ab76b0b1e176a94b3240b229881295dc5a5beaf71f92fdf90db6b02a1',
  'B alone with automatic handoff on':'83562cf93f99cab4471074b0c4c98f642770b18c369cf65aa5d05b60c7798678',
};
// Line endings are normalised so that a CRLF checkout (Function#toString in doctor.mjs) gives the same digest.
const digest = files => { const hash = createHash('sha256'); for (const file of files) hash.update(file.path + '\0' + file.content.replace(/\r\n?/g, '\n') + '\0'); return hash.digest('hex'); };

test('stage-2 ZIPs (automatic handoff or web records on) are unchanged byte for byte', () => {
  const actual = Object.fromEntries(Object.entries(STAGE_TWO).map(([name, configure]) => [name, digest(buildPackageFiles(configure()))]));
  assert.deepEqual(actual, STAGE_TWO_DIGESTS);
});
