import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderDefaults, createBlankWorkflow, restoreBuilderConfig} from '../public/builder-state.mjs';
import {createDefaults, validateConfig, listPackagePaths, buildPackageFiles} from '../public/package.mjs';

test('a new builder is blank, can preview actual file paths, and cannot export unfinished instructions', () => {
  const config = createBuilderDefaults(), original = structuredClone(config);
  assert.equal(config.project.name, '');
  assert.equal(config.workflows.length, 1);
  const workflow = config.workflows[0];
  for (const field of ['name','description','commonInstructions','steps']) assert.equal(workflow[field], '');
  for (const agent of workflow.agents) {
    assert.equal(agent.role, ''); assert.equal(agent.instructions, '');
  }
  assert.equal(workflow.handoff.enabled, false);
  assert.ok(listPackagePaths(config).includes('.workflow/workflows/my-workflow/A.md'));
  assert.throws(() => buildPackageFiles(config), /프로젝트 이름/);
  assert.deepEqual(config, original);
});

test('unfinished drafts, whitespace, and an incomplete handoff survive backup restoration unchanged', () => {
  const config = createBuilderDefaults();
  config.project.name = '  ';
  config.workflows[0].agents[0].instructions = '아직 작성 중인 지침';
  config.workflows[0].handoff.enabled = true;
  const restored = restoreBuilderConfig(JSON.parse(JSON.stringify(config)));
  assert.deepEqual(restored, config);
  assert.throws(() => buildPackageFiles(restored));
});

test('existing saved workflows, CLI assignments, models and instructions are preserved', () => {
  const config = createDefaults();
  config.project.context = '기존 프로젝트 설명';
  config.workflows[0].agents[0].model = 'custom-model';
  config.workflows[0].primaryAgent = 'B';
  assert.deepEqual(restoreBuilderConfig(config), config);
  assert.deepEqual(listPackagePaths(config), buildPackageFiles(config).map(file=>file.path));
});

test('user-written documents and a second custom workflow match the ZIP preview without any preset text', () => {
  const config = createBuilderDefaults();
  config.project = {name:'my-project', context:'사용자가 작성한 배경'};
  config.workflows.push(createBlankWorkflow('second-workflow'));
  for (const workflow of config.workflows) {
    workflow.name = workflow.id;
    workflow.steps = '사용자 요청 확인 후 문서 작성';
    workflow.commonInstructions = '실제 파일을 확인하세요.';
    for (const agent of workflow.agents) { agent.role = agent.id + ' 문서 담당'; agent.instructions = agent.id + ' 개별 작성 지침'; }
  }
  assert.deepEqual(validateConfig(config), []);
  const files = buildPackageFiles(config);
  assert.deepEqual(listPackagePaths(config), files.map(file=>file.path));
  const saved = JSON.parse(files.find(file=>file.path==='.workflow/project.json').content);
  assert.deepEqual(saved, config);
  assert.ok(files.find(file=>file.path==='.workflow/PROJECT_CONTEXT.md').content.includes(config.project.context));
  for (const workflow of config.workflows) {
    assert.ok(files.find(file=>file.path===`.workflow/workflows/${workflow.id}/WORKFLOW.md`).content.includes(workflow.steps));
    assert.ok(files.find(file=>file.path===`.workflow/workflows/${workflow.id}/A.md`).content.includes('A 개별 작성 지침'));
  }
});

test('restoring a draft still rejects unsafe paths, duplicate IDs and unsupported CLI configuration', () => {
  for (const mutate of [
    c=>{c.workflows[0].id='../escape';c.defaultWorkflowId='../escape';},
    c=>c.workflows.push(structuredClone(c.workflows[0])),
    c=>{c.workflows[0].agents[0].cli='unknown';},
    c=>{c.workflows[0].agents=[];},
  ]) {
    const config = createBuilderDefaults(); mutate(config);
    assert.throws(()=>restoreBuilderConfig(config));
  }
});
