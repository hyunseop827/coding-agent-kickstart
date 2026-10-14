import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {buildPackageFiles, createDefaults} from '../public/package.mjs';
import {validateEventBatch} from '../lib/workflow-store.mjs';

// Generated-package integration regressions, using deterministic task adapters
// and an in-memory MCP acknowledgement receiver. These do not launch real AI
// providers, inspect native windows, authenticate, or send external requests.
const pairs = [['claude', 'claude'], ['claude', 'codex'], ['codex', 'claude'], ['codex', 'codex']];
const projectId = '11111111-1111-4111-8111-111111111111';
const markers = {A: 'PRIVATE_INSTRUCTIONS_FOR_A', B: 'PRIVATE_INSTRUCTIONS_FOR_B'};
const common = 'SHARED_WORKFLOW_INSTRUCTIONS';
const request = 'PAIR_MATRIX_ORIGINAL_REQUEST';
const question = '어떤 이름으로 결과를 저장할까요?';
const answer = 'PAIR_MATRIX_USER_ANSWER';
const revision = 'REVIEWER_REQUESTED_REVISION';
const other = agentId => agentId === 'A' ? 'B' : 'A';
const result = (status, summary, extra = {}) => ({
  status, summary, handoff: 'Public handoff: ' + summary,
  evidence: ['fixture-result.txt:1'], question: '', ...extra,
});
const reply = value => ({exitCode: 0, result: value, stdout: '', stderr: ''});

function configuration({pair, primaryAgent, firstAgent, solo = false}) {
  const config = createDefaults();
  const workflow = config.workflows[0];
  workflow.id = 'provider-pairs';
  workflow.name = '에이전트 조합 회귀 시험';
  workflow.primaryAgent = primaryAgent;
  workflow.commonInstructions = common;
  workflow.steps = solo ? firstAgent + ' 단독 작업' : firstAgent + ' 작성 → ' + other(firstAgent) + ' 검증';
  workflow.agents = workflow.agents.map((agent, index) => ({
    ...agent, cli: pair[index], enabled: !solo || agent.id === firstAgent,
    role: agent.id === firstAgent ? '작성과 수정' : '독립 검증', instructions: markers[agent.id],
  }));
  workflow.handoff = {
    enabled: true, entryStageId: 'build', maxTransitions: 8, stageTimeoutSeconds: 30,
    stages: [
      {id: 'build', name: '작성', agent: firstAgent, instructions: 'BUILD_STAGE_RULE', done: solo ? '$finish' : 'review', revise: '$pause'},
      ...solo ? [] : [{id: 'review', name: '검증', agent: other(firstAgent), instructions: 'REVIEW_STAGE_RULE', done: '$finish', revise: 'build'}],
    ],
  };
  config.workflows = [workflow];
  config.defaultWorkflowId = workflow.id;
  config.reporting = {enabled: true, projectId, siteUrl: 'https://workflow.example', server: 'workflow-mcp'};
  return config;
}

async function fixture(t, config) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-provider-pairs-'));
  t.after(async () => {
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-provider-pairs-'));
    await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 25});
  });
  for (const file of buildPackageFiles(config)) {
    const target = path.join(root, file.path);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, file.content, 'utf8');
  }
  await writeFile(path.join(root, 'request.txt'), request, 'utf8');
  await writeFile(path.join(root, 'answer.txt'), answer, 'utf8');
  const runtime = await import(pathToFileURL(path.join(root, '.workflow/lib/handoff.mjs')).href);
  const reporting = await import(pathToFileURL(path.join(root, '.workflow/lib/reporter.mjs')).href);
  return {root, runtime, reporting};
}

function remoteReceiver() {
  const calls = [], carriers = [], saved = new Map();
  let sequence = 0;
  const call = async (input, carrier) => {
    const batch = validateEventBatch(input.arguments);
    calls.push(structuredClone(input));
    carriers.push(structuredClone(carrier));
    const acceptedEventIds = [], duplicateEventIds = [];
    for (const event of batch.events) {
      const previous = saved.get(event.id);
      if (previous) {
        assert.deepEqual(previous.event, event, 'A retry must preserve the original event body');
        duplicateEventIds.push(event.id);
      } else {
        saved.set(event.id, {runId: batch.runId, workflowId: batch.workflowId, event, sequence: ++sequence});
        acceptedEventIds.push(event.id);
      }
    }
    return {isError: false, structuredContent: {
      run: {projectId: batch.projectId, runId: batch.runId, workflowId: batch.workflowId},
      accepted: acceptedEventIds.length, duplicates: duplicateEventIds.length,
      acceptedEventIds, duplicateEventIds, lastCursor: sequence,
    }};
  };
  return {calls, carriers, saved, call, events: () => [...saved.values()].map(item => item.event)};
}

function checkPrompt(call, workflow, root) {
  const configured = workflow.agents.find(agent => agent.id === call.agent.id);
  assert.equal(call.cwd, root);
  assert.equal(call.cli, configured.cli);
  assert.equal(call.agent.role, configured.role);
  assert.ok(call.prompt.includes(call.stage.instructions));
  assert.ok(call.prompt.includes(request));
  assert.ok(call.prompt.includes(common));
  assert.ok(call.prompt.includes(markers[call.agent.id]));
  assert.ok(!call.prompt.includes(markers[other(call.agent.id)]), 'Other agent instructions must not become this agent rules');
  assert.ok(!call.prompt.includes('MUTATED_AFTER_QUESTION'));
}

function attachNotice(adapter, workflow, remote, notices) {
  adapter.notice = async input => {
    const primary = workflow.agents.find(agent => agent.id === workflow.primaryAgent);
    assert.equal(input.agentId, primary.id, 'Question and result must reach the configured primary');
    assert.equal(input.cli, primary.cli, 'The notice must use the primary agent provider');
    assert.equal(remote.events().at(-1).type, input.notice.status === 'paused' ? 'run_paused' : 'run_completed', 'Web terminal event must be acknowledged before primary delivery');
    assert.equal(input.notice.reportingError, null);
    notices.push(structuredClone({agentId: input.agentId, cli: input.cli, notice: input.notice}));
    return {status: 'delivered', modelTurn: true, toolCalls: 0};
  };
}

function expectedCarrier(workflow) {
  // Keep existing authenticated Codex reporting where available; Claude-only
  // workflows use their enabled primary Claude without installing Codex.
  const enabled = workflow.agents.filter(agent => agent.enabled);
  const codex = enabled.filter(agent => agent.cli === 'codex');
  const candidates = codex.length ? codex : enabled;
  return candidates.find(agent => agent.id === workflow.primaryAgent) || candidates[0];
}

async function assertDelivered(f, remote, state, workflow) {
  const stored = JSON.parse(await readFile(path.join(f.root, '.workflow/runs', state.id, 'state.json'), 'utf8'));
  assert.equal(stored.status, 'completed');
  assert.deepEqual(stored.attempts, state.attempts);
  assert.equal(stored.notices.length, 2);
  assert.ok(stored.notices.every(notice => notice.status === 'delivered'));
  assert.equal(stored.reportingError, null);
  const runDirectories = await readdir(path.join(f.root, '.workflow/runs'));
  assert.deepEqual(runDirectories, [state.id], 'Answer and revision must not create a second execution');
  const outbox = JSON.parse(await readFile(path.join(f.root, '.workflow/reporting/outbox.json'), 'utf8'));
  assert.equal(outbox.pending.length, 0);
  assert.equal(outbox.lastError, null);
  assert.deepEqual(Object.keys(outbox.runs), [state.id]);
  const carrier = expectedCarrier(workflow);
  assert.equal(outbox.runs[state.id].cli, carrier.cli);
  assert.ok(remote.calls.length > 0);
  assert.ok(remote.carriers.every(selected => selected.cli === carrier.cli));
  for (const call of remote.calls) {
    assert.equal(call.agentId, carrier.id);
    assert.equal(call.tool, 'workflow_record_events');
    assert.equal(call.expectedOrigin, 'https://workflow.example');
    assert.equal(call.arguments.projectId, projectId);
    assert.equal(call.arguments.runId, state.id);
    assert.equal(call.arguments.workflowId, workflow.id);
  }
  assert.equal(remote.events().filter(event => event.type === 'question').length, 1);
  assert.equal(remote.events().filter(event => event.type === 'answer').length, 1);
  assert.equal(remote.events().filter(event => event.type === 'run_completed').length, 1);
  assert.equal(remote.events().find(event => event.type === 'question').message, question);
  assert.equal(remote.events().find(event => event.type === 'answer').message, answer);
  const publicData = JSON.stringify(remote.calls);
  for (const privateText of [request, common, ...Object.values(markers), 'BUILD_STAGE_RULE', 'REVIEW_STAGE_RULE', 'MUTATED_AFTER_QUESTION']) {
    assert.ok(!publicData.includes(privateText), 'Only public results, not configuration or prompts, may leave the runner');
  }
  await assert.rejects(readFile(path.join(f.root, '.workflow/run.lock')), {code: 'ENOENT'});
}

for (const pair of pairs) {
  test(`${pair.join('/')}: confirmed startup context reaches both agents in the selected workflow and survives resume`, async t => {
    const config = configuration({pair, primaryAgent: 'B', firstAgent: 'B'});
    delete config.reporting;
    config.project.context = '';
    const selected = config.workflows[0];
    const fallback = structuredClone(selected);
    fallback.id = 'other-default';fallback.name = '선택하지 않은 기본 방식';
    fallback.commonInstructions = 'UNSELECTED_DEFAULT_WORKFLOW';
    config.workflows.unshift(fallback);config.defaultWorkflowId = fallback.id;
    const f = await fixture(t, config);
    const contextFile = path.join(f.root, '.workflow/PROJECT_CONTEXT.md');
    const confirmedContext = '# 프로젝트 컨텍스트\n\n사용자와 시작 질문으로 확정한 목적: STARTUP_CONFIRMED_SHARED_CONTEXT\n범위: 기존 파일 보존과 두 담당 검증.\n';
    // Simulate the primary persisting the user's startup answer before run.
    // A deterministic adapter checks propagation, not actual conversational AI.
    await writeFile(contextFile, confirmedContext, 'utf8');
    const calls = [];
    const adapter = async call => {
      checkPrompt(call, selected, f.root);
      assert.ok(call.prompt.includes('STARTUP_CONFIRMED_SHARED_CONTEXT'));
      assert.ok(!call.prompt.includes('UNSELECTED_DEFAULT_WORKFLOW'));
      assert.ok(!call.prompt.includes('CONTEXT_EDITED_AFTER_RUN_STARTED'));
      calls.push({agentId: call.agent.id, cli: call.cli, stageId: call.stage.id});
      if(calls.length === 1) return reply(result('needs_input', '추가 세부사항 확인', {question: '확정 범위에서 사용할 파일 이름을 알려주세요.'}));
      assert.ok(call.prompt.includes(answer), 'Each resumed/following agent receives the same user clarification');
      return reply(result('done', call.agent.id + ' context-aware stage complete'));
    };
    adapter.preflight = async (_clis, {snapshot}) => {
      assert.equal(snapshot.workflow.id, selected.id);
      assert.equal(snapshot.documents['.workflow/PROJECT_CONTEXT.md'], confirmedContext);
    };
    const runner = f.runtime.createRuntime({root: f.root, adapter, log: () => {}});
    const paused = await runner.run(['run', '--request-file', 'request.txt', '--workflow', selected.id]);
    assert.equal(paused.status, 'paused');assert.equal(paused.pauseReason, 'needs_input');
    assert.deepEqual(calls.map(call => call.agentId), ['B'], 'The other agent cannot start while clarification is pending');
    assert.equal(paused.snapshot.config.project.context, '', 'ZIP configuration can remain empty after the shared document is completed');
    assert.equal(paused.snapshot.documents['.workflow/PROJECT_CONTEXT.md'], confirmedContext);
    await writeFile(contextFile, 'CONTEXT_EDITED_AFTER_RUN_STARTED', 'utf8');
    const completed = await runner.run(['resume', paused.id, '--answer-file', 'answer.txt']);
    assert.equal(completed.id, paused.id);assert.equal(completed.status, 'completed');
    assert.equal(completed.workflowId, selected.id);assert.equal(completed.configHash, paused.configHash);
    assert.deepEqual(calls.map(call => call.agentId), ['B', 'B', 'A']);
    assert.deepEqual(calls.map(call => call.cli), [pair[1], pair[1], pair[0]]);
    assert.equal(completed.snapshot.documents['.workflow/PROJECT_CONTEXT.md'], confirmedContext);
    assert.deepEqual(completed.answers.map(item => item.text), [answer]);
  });
  for (const primaryAgent of ['A', 'B']) {
    for (const firstAgent of ['A', 'B']) {
      test(`provider pair ${pair.join('/')} primary ${primaryAgent}, ${firstAgent} builds: question, same-run answer, revision, result and web record`, async t => {
        const config = configuration({pair, primaryAgent, firstAgent});
        const workflow = config.workflows[0];
        const f = await fixture(t, config), remote = remoteReceiver();
        const calls = [], notices = [], preflights = [];
        let builds = 0, reviews = 0;
        const adapter = async call => {
          checkPrompt(call, workflow, f.root);
          calls.push(call);
          if (call.stage.id === 'build') {
            builds++;
            if (builds === 2) {
              assert.ok(call.prompt.includes(answer));
              assert.ok(call.prompt.includes(revision), 'Revision guidance must return to the configured builder');
            }
            return reply(result('done', 'Public build ' + builds));
          }
          reviews++;
          assert.ok(call.prompt.includes('Public build ' + builds), 'Reviewer receives the preceding implementation result');
          if (reviews === 1) return reply(result('needs_input', 'Public question pending', {question}));
          assert.ok(call.prompt.includes(answer));
          if (reviews === 2) return reply(result('revise', revision));
          return reply(result('done', 'Public final review complete'));
        };
        adapter.preflight = async (clis, context) => {
          assert.deepEqual(clis, [pair[firstAgent === 'A' ? 0 : 1], pair[firstAgent === 'A' ? 1 : 0]]);
          assert.deepEqual(context.snapshot.workflow.agents, workflow.agents);
          assert.equal(context.snapshot.workflow.primaryAgent, primaryAgent);
          preflights.push(context.runId);
        };
        attachNotice(adapter, workflow, remote, notices);
        let reporter = f.reporting.createRunReporter({root: f.root, config, callTool: remote.call});
        await reporter.preflight();
        const start = f.runtime.createRuntime({root: f.root, adapter, log: () => {}, onEvent: event => reporter.report(event)});
        const paused = await start.run(['run', '--request-file', 'request.txt']);
        assert.equal(paused.status, 'paused');
        assert.equal(paused.pauseReason, 'needs_input');
        assert.equal(paused.question, question);
        assert.deepEqual(calls.map(call => call.agent.id), [firstAgent, other(firstAgent)]);
        assert.equal(notices.length, 1);
        assert.equal(notices[0].notice.question, question);
        assert.equal(notices[0].notice.responsibleAgent, other(firstAgent));

        // A changed current configuration must not reassign a paused run.
        const changed = structuredClone(config);
        changed.workflows[0].primaryAgent = other(primaryAgent);
        for (const agent of changed.workflows[0].agents) {
          agent.cli = agent.cli === 'codex' ? 'claude' : 'codex';
          agent.instructions = 'MUTATED_AFTER_QUESTION';
          await writeFile(path.join(f.root, '.workflow/workflows/provider-pairs', agent.id + '.md'), agent.instructions, 'utf8');
        }
        await writeFile(path.join(f.root, '.workflow/project.json'), JSON.stringify(changed), 'utf8');
        reporter = f.reporting.createRunReporter({root: f.root, config: paused.snapshot.config, callTool: remote.call});
        const resumedRunner = f.runtime.createRuntime({root: f.root, adapter, log: () => {}, onEvent: event => reporter.report(event)});
        const finished = await resumedRunner.run(['resume', paused.id, '--answer-file', 'answer.txt']);
        assert.equal(finished.id, paused.id);
        assert.equal(finished.configHash, paused.configHash);
        assert.equal(finished.status, 'completed');
        assert.deepEqual(preflights, [paused.id, paused.id]);
        assert.deepEqual(calls.map(call => call.agent.id), [firstAgent, other(firstAgent), other(firstAgent), firstAgent, other(firstAgent)]);
        assert.deepEqual(finished.attempts.map(attempt => attempt.result.status), ['done', 'needs_input', 'revise', 'done', 'done']);
        assert.deepEqual(finished.attempts.map(attempt => attempt.cli), calls.map(call => call.cli));
        assert.equal(finished.answers.length, 1);
        assert.equal(finished.answers[0].text, answer);
        assert.equal(notices.length, 2);
        assert.equal(notices[1].notice.status, 'completed');
        assert.equal(notices[1].notice.summary, 'Public final review complete');
        assert.equal(notices[1].notice.runId, paused.id);
        assert.deepEqual(remote.events().filter(event => event.type === 'stage_started').map(event => event.agentId), calls.map(call => call.agent.id));
        assert.deepEqual(remote.events().filter(event => event.type === 'handoff').map(event => event.status), ['done', 'revise', 'done']);
        await assertDelivered(f, remote, finished, workflow);
      });
    }
  }
}

for (const cli of ['claude', 'codex']) {
  for (const activeAgent of ['A', 'B']) {
    test(`${cli} ${activeAgent}-only: question, answer, notice and web record never execute the disabled agent`, async t => {
      const pair = activeAgent === 'A' ? [cli, cli === 'codex' ? 'claude' : 'codex'] : [cli === 'codex' ? 'claude' : 'codex', cli];
      const config = configuration({pair, primaryAgent: activeAgent, firstAgent: activeAgent, solo: true});
      const workflow = config.workflows[0], f = await fixture(t, config), remote = remoteReceiver();
      const calls = [], notices = [];
      const adapter = async call => {
        checkPrompt(call, workflow, f.root);
        assert.equal(call.agent.id, activeAgent);
        calls.push(call);
        if (calls.length === 1) return reply(result('needs_input', 'Public solo question', {question}));
        assert.ok(call.prompt.includes(answer));
        return reply(result('done', 'Public solo complete'));
      };
      adapter.preflight = async clis => assert.deepEqual(clis, [cli]);
      attachNotice(adapter, workflow, remote, notices);
      const reporter = f.reporting.createRunReporter({root: f.root, config, callTool: remote.call});
      await reporter.preflight();
      const runner = f.runtime.createRuntime({root: f.root, adapter, log: () => {}, onEvent: event => reporter.report(event)});
      const paused = await runner.run(['run', '--request-file', 'request.txt']);
      assert.equal(paused.status, 'paused');
      assert.equal(calls.length, 1);
      const finished = await runner.run(['resume', paused.id, '--answer-file', 'answer.txt']);
      assert.equal(finished.id, paused.id);
      assert.deepEqual(calls.map(call => call.agent.id), [activeAgent, activeAgent]);
      assert.equal(notices.length, 2);
      assert.ok(notices.every(notice => notice.agentId === activeAgent && notice.cli === cli));
      assert.equal(remote.events().filter(event => event.type === 'handoff').length, 0);
      assert.ok(remote.events().filter(event => event.agentId).every(event => event.agentId === activeAgent));
      await assertDelivered(f, remote, finished, workflow);
    });
  }
}

test('task adapter routes preflight, stages and notices to the configured provider independently for A and B', async t => {
  const config = configuration({pair: ['claude', 'codex'], primaryAgent: 'A', firstAgent: 'B'});
  const f = await fixture(t, config);
  for (const [cli, createName, noticeName] of [
    ['codex', 'createNativeStageAdapter', 'deliverNativeNotice'],
    ['claude', 'createClaudeStageAdapter', 'deliverClaudeNotice'],
  ]) {
    // Replace only generated temporary provider modules, never production files.
    const source = `export function ${createName}({root,onEvent}) {
      const adapter = async input => ({provider:'${cli}',root,input});
      adapter.preflight = async (clis,context) => onEvent({provider:'${cli}',clis,context,root});
      return adapter;
    }
    export async function ${noticeName}(input) { return {provider:'${cli}',input}; }
    `;
    await writeFile(path.join(f.root, '.workflow/lib/native-' + cli + '.mjs'), source, 'utf8');
  }
  const preflights = [];
  const adapter = f.runtime.createTaskAdapter({root: f.root, onEvent: event => preflights.push(event),
    readSessions: async ({cli}) => ({schemaVersion:1,root:f.root,workflowId:config.workflows[0].id,agents:config.workflows[0].agents.filter(agent=>agent.cli===cli).map(agent=>({agent:agent.id,cli,terminalPid:process.pid,terminalStartedTicks:'1'}))}),
    windowMonitorFactory: async () => ({check:async()=>{},close:async()=>{}}),
  });
  const context = {snapshot: {workflow: config.workflows[0]}, runId: 'pair-dispatch'};
  await adapter.preflight(['claude', 'codex', 'claude'], context);
  assert.deepEqual(preflights.map(event => event.provider), ['claude', 'codex']);
  assert.ok(preflights.every(event => event.context === context && event.root === f.root));
  for (const cli of ['claude', 'codex']) {
    for (const agentId of ['A', 'B']) {
      const stage = await adapter({cli, agent: {id: agentId}, prompt: markers[agentId]});
      assert.equal(stage.provider, cli);
      assert.equal(stage.input.agent.id, agentId);
      assert.equal(stage.input.prompt, markers[agentId]);
      assert.deepEqual(stage.input.outputSchema.required, ['status', 'summary', 'handoff', 'evidence', 'question']);
      const notice = await adapter.notice({cli, agentId, notice: {runId: 'pair-dispatch', status: 'completed'}});
      assert.equal(notice.provider, cli);
      assert.equal(notice.input.agentId, agentId);
      assert.equal(notice.input.root, f.root);
    }
  }
  await assert.rejects(adapter({cli: 'unknown'}), /Unsupported CLI/);
  await assert.rejects(adapter.notice({cli: 'unknown', agentId: 'A'}), /Unsupported notice CLI/);
});

for (const pair of pairs) {
  test(`startup model binding for ${pair.join('/')} survives question/resume and blocks a different native selection`, async t => {
    const config=configuration({pair,primaryAgent:'B',firstAgent:'B'}),workflow=config.workflows[0];
    workflow.agents[0].model=pair[0]==='codex'?'gpt-web-a':'sonnet';
    workflow.agents[1].model=pair[1]==='codex'?'gpt-web-b':'opus';
    const f=await fixture(t,config),selected={A:pair[0]==='codex'?'gpt-selected-a':'opus[1m]',B:null};
    const exportedConfig=JSON.parse(await readFile(path.join(f.root,'.workflow/project.json'),'utf8'));
    const observations={A:pair[0]==='codex'?'gpt-resolved-a':null,B:pair[1]==='codex'?'gpt-default-b':null};
    // Fake only native execution and window checks; the generated coordinator,
    // startup metadata binding, saved snapshots, guards and resume path are real.
    for(const cli of new Set(pair)){
      const creator=cli==='codex'?'createNativeStageAdapter':'createClaudeStageAdapter',notice=cli==='codex'?'deliverNativeNotice':'deliverClaudeNotice';
      await writeFile(path.join(f.root,'.workflow/lib/native-'+cli+'.mjs'),`export function ${creator}(){let calls=0;const adapter=async input=>{calls++;const ask=input.agent.id==='B'&&!input.prompt.includes(${JSON.stringify(answer)});return {exitCode:0,result:{status:ask?'needs_input':'done',summary:input.agent.id+' selected '+input.agent.model,handoff:'next',evidence:[],question:ask?'Choose a name':''}};};adapter.preflight=async()=>{};return adapter;} export async function ${notice}(){return {status:'delivered',message:'fixture notice'};}`);
    }
    const adapter=f.runtime.createTaskAdapter({root:f.root,
      readSessions:async({cli})=>({schemaVersion:1,root:f.root,workflowId:workflow.id,configHash:createHash('sha256').update(JSON.stringify(exportedConfig)).digest('hex'),agents:workflow.agents.filter(agent=>agent.cli===cli).map(agent=>({agent:agent.id,cli,model:selected[agent.id],modelAtStart:observations[agent.id]}))}),
      windowMonitorFactory:async()=>({check:async()=>{},close:async()=>{}}),
    });
    const logs=[],runner=f.runtime.createRuntime({root:f.root,adapter,log:value=>logs.push(value)});
    const paused=await runner.run(['run','--request-file','request.txt']);
    assert.equal(paused.status,'paused');assert.deepEqual(paused.snapshot.modelAssignments,selected);assert.deepEqual(paused.snapshot.modelObservations,observations);
    assert.deepEqual(paused.snapshot.config,exportedConfig);assert.equal(paused.attempts[0].model,null);assert.equal(paused.notices[0].model,null);
    const hash=paused.configHash, originalSelected=structuredClone(selected);
    const changed=structuredClone(config);changed.workflows[0].agents.forEach(agent=>{agent.model='new-web-model';});
    await writeFile(path.join(f.root,'.workflow/project.json'),JSON.stringify(changed));
    selected.B='different-launch-selection';
    await assert.rejects(runner.run(['resume',paused.id,'--answer-file','answer.txt']),/model assignment differs/);
    selected.B=null;
    const completed=await runner.run(['resume',paused.id,'--answer-file','answer.txt']);
    assert.equal(completed.status,'completed');assert.equal(completed.configHash,hash);assert.deepEqual(completed.snapshot.modelAssignments,originalSelected);
    assert.deepEqual(completed.attempts.map(attempt=>[attempt.agent,attempt.model,attempt.modelAtStart]),[['B',null,observations.B],['B',null,observations.B],['A',selected.A,observations.A]]);
    assert.equal(completed.answers.length,1,'Rejected resume must not persist a duplicate answer');
    const prompt=await readFile(path.join(f.root,'.workflow/runs',completed.id,'attempt-003/prompt.txt'),'utf8');
    assert.ok(prompt.includes('"model":'+JSON.stringify(selected.A)));assert.ok(prompt.includes('not a live model guarantee'));
    await runner.run(['status',completed.id]);
    const status=JSON.parse(logs.at(-1));assert.deepEqual(status.modelAssignments,originalSelected);assert.deepEqual(status.modelObservations,observations);
  });

  test(`default web transport for ${pair.join('/')} uses the saved carrier without requiring an injected callTool`, async t => {
    const config = configuration({pair, primaryAgent: 'B', firstAgent: 'A'});
    const f = await fixture(t, config);
    for (const [file, exportName, transport] of [
      ['native-codex.mjs', 'callConfiguredMcpTool', 'codex-native'],
      ['mcp-oauth.mjs', 'callWorkflowMcpTool', 'direct-oauth'],
    ]) {
      // Dispatch contract only: the OAuth protocol and CLI transport have their
      // own tests. These temporary modules cannot contact any external service.
      const source = `import {writeFile} from 'node:fs/promises';
        import path from 'node:path';
        export async function ${exportName}(input) {
          await writeFile(path.join(input.root, 'selected-transport.json'), JSON.stringify({transport:'${transport}',agentId:input.agentId}));
          const batch = input.arguments;
          return {isError:false,structuredContent:{
            run:{projectId:batch.projectId,runId:batch.runId,workflowId:batch.workflowId},
            accepted:batch.events.length,duplicates:0,
            acceptedEventIds:batch.events.map(event=>event.id),duplicateEventIds:[],lastCursor:batch.events.length
          }};
        }`;
      await writeFile(path.join(f.root, '.workflow/lib', file), source, 'utf8');
    }
    const reporter = f.reporting.createRunReporter({root: f.root, config});
    await reporter.report({type: 'run_started', runId: 'default-transport', workflowId: config.defaultWorkflowId, message: 'Public dispatch fixture'});
    const selected = JSON.parse(await readFile(path.join(f.root, 'selected-transport.json'), 'utf8'));
    const carrier = expectedCarrier(config.workflows[0]);
    assert.deepEqual(selected, {transport: carrier.cli === 'codex' ? 'codex-native' : 'direct-oauth', agentId: carrier.id});
    const outbox = JSON.parse(await readFile(path.join(f.root, '.workflow/reporting/outbox.json'), 'utf8'));
    assert.equal(outbox.runs['default-transport'].cli, carrier.cli);
    assert.equal(outbox.pending.length, 0);
  });
}
