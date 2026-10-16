import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createDefaults,normalizeConfig,validateConfig,buildPackageFiles,createZip} from '../web/package.mjs';
import {createDisabledHandoff,createHandoffPreset} from '../web/handoff-model.mjs';
import {configurationForDownload} from '../web/export-config.mjs';

test('default static download strips an old reporting connection without changing user settings or documents',()=>{
  const config=createDefaults();config.project.context='사용자가 직접 선택한 문서';
  config.reporting={enabled:true,projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d',siteUrl:'https://records.example',transport:'https',apiUrl:'https://records.example/api'};
  const original=structuredClone(config),local=configurationForDownload(config);
  assert.equal(local.reporting,undefined);assert.equal(local.project.context,config.project.context);
  // Stage 1 also exports automatic handoff off (tests/mvp1-scope.test.mjs); the rest is unchanged.
  assert.deepEqual(local.workflows,config.workflows.map(workflow=>({...workflow,handoff:createDisabledHandoff()})));assert.deepEqual(config,original);
  const files=buildPackageFiles(local);assert.equal(JSON.parse(files.find(f=>f.path==='.workflow/project.json').content).reporting,undefined);
  assert.match(files.find(f=>f.path==='README-workflow.md').content,/웹 로그인·기록 서버·연결 키 없이/);
  // Stage 1 (web/features.mjs) never exports reporting, even when it is requested.
  assert.equal(configurationForDownload(config,{includeWebRecords:true}).reporting,undefined);
  // The stage-2 path is kept: with the feature available, an explicit choice still includes it.
  assert.deepEqual(configurationForDownload(config,{includeWebRecords:true,webRecordsAvailable:true}).reporting,config.reporting);
  assert.equal(configurationForDownload(config,{webRecordsAvailable:true}).reporting,undefined);
});

test('defaults are valid and independent role/CLI assignments survive normalization',()=>{
  const config=createDefaults();
  config.workflows[0].agents[0].role='문서 사실 확인';
  config.workflows[0].agents[0].cli='codex';
  config.workflows[0].agents[1].role='초안 작성';
  config.workflows[0].agents[1].cli='claude';
  config.workflows[0].primaryAgent='B';
  assert.deepEqual(validateConfig(config),[]);
  assert.deepEqual(normalizeConfig(config),config);
});

test('optional agent models trim and survive backup restoration and ZIP documents without changing unspecified settings',()=>{
  const config=createDefaults(),original=structuredClone(config);
  assert.equal(JSON.stringify(normalizeConfig(config)),JSON.stringify(original),'legacy no-model configuration retains canonical field order and content');
  for(const empty of ['', '  \n\t  ',undefined]){
    const blank=structuredClone(config);blank.workflows[0].agents[0].model=empty;
    assert.equal(JSON.stringify(normalizeConfig(blank)),JSON.stringify(original));
    assert.equal(Object.hasOwn(normalizeConfig(blank).workflows[0].agents[0],'model'),false);
  }
  config.workflows[0].agents[0].model='  provider/model-name.v2:variant[1m]  ';
  config.workflows[0].agents[1].model='gpt-example_1';
  const normalized=normalizeConfig(config),restored=normalizeConfig(JSON.parse(JSON.stringify(normalized)));
  assert.equal(restored.workflows[0].agents[0].model,'provider/model-name.v2:variant[1m]');
  assert.equal(restored.workflows[0].agents[1].model,'gpt-example_1');
  assert.deepEqual(restored,normalized);assert.deepEqual(validateConfig(restored),[]);
  assert.equal(Object.hasOwn(restored.workflows[1].agents[0],'model'),false);
  const files=buildPackageFiles(restored),saved=JSON.parse(files.find(file=>file.path==='.workflow/project.json').content);
  assert.deepEqual(saved,restored);
  assert.match(files.find(file=>file.path.endsWith('build-review/A.md')).content,/웹에 저장한 기본 모델: provider\/model-name.v2:variant\[1m\]/);
  assert.match(files.find(file=>file.path.endsWith('build-review/B.md')).content,/웹에 저장한 기본 모델: gpt-example_1/);
  assert.match(files.find(file=>file.path.endsWith('design-build/A.md')).content,/미지정 — CLI 기본 모델 유지/);
  assert.match(files.find(file=>file.path.endsWith('build-review/WORKFLOW.md')).content,/기본 모델: provider\/model-name/);
  assert.match(files.find(file=>file.path==='README-workflow.md').content,/시작할 때 선택한 모델 → 웹에 저장한 기본 모델 → 공식 CLI 기본 모델/);
  assert.match(files.find(file=>file.path==='README-workflow.md').content,/--model-a ID/);
  assert.match(files.find(file=>file.path==='README-workflow.md').content,/--no-model-prompt/);
});

test('model validation bounds identifiers and rejects nonstrings or executable-looking values',()=>{
  for(const value of ['m'.repeat(161),'-model','[model]','model name','model\nnext','m;echo','m$(x)','m`x`','m\\path','모델',null,1,false,{},[]]){
    const config=createDefaults();config.workflows[0].agents[0].model=value;
    assert.ok(validateConfig(config).some(error=>error.includes('모델')),JSON.stringify(value));
    assert.throws(()=>buildPackageFiles(config),/모델/);
  }
  for(const value of ['m'.repeat(160),'0model','provider/model.v2:alias_1[extended]']){
    const config=createDefaults();config.workflows[0].agents[0].model=value;assert.deepEqual(validateConfig(config),[]);
  }
});
test('B can be the only enabled agent and the primary agent',()=>{
  const config=createDefaults();const w=config.workflows[0];w.agents[0].enabled=false;w.primaryAgent='B';w.handoff=createHandoffPreset('solo');
  assert.deepEqual(validateConfig(config),[]);
  const files=buildPackageFiles(config);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-B.md')).content,/당신은 기본 대화 담당/);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-A.md')).content,/기본 대화 담당이 아닙니다/);
});

test('context onboarding belongs to the configured primary across A/B and every CLI pairing',()=>{
  for(const primary of ['A','B'])for(const pair of [['codex','codex'],['codex','claude'],['claude','codex'],['claude','claude']]){
    const config=createDefaults(),workflow=config.workflows[0];workflow.primaryAgent=primary;
    workflow.agents.forEach((agent,index)=>agent.cli=pair[index]);const original=structuredClone(config);
    const files=buildPackageFiles(config),start=agent=>files.find(file=>file.path.endsWith('build-review/START-'+agent+'.md')).content;
    const primaryDocument=start(primary),otherDocument=start(primary==='A'?'B':'A');
    assert.match(primaryDocument,/프로젝트 설명 확인은 기본 대화 담당인 당신이 맡습니다/);
    assert.match(primaryDocument,/목적\(무엇을 왜 만드는지\).*이번 작업 범위.*현재 상태/);
    assert.match(primaryDocument,/알 수 있는 내용은 재질문하지 말고/);
    assert.match(primaryDocument,/처음 준비하는 턴에는 질문과 안내만 합니다/);
    assert.match(primaryDocument,/아직 답하지 않은 내용을 추정하여 문서를 저장하거나 제품 구현·테스트·run\/resume을 시작하지/);
    assert.match(primaryDocument,/사용자가 직접 명시하거나 요약에 동의해 확정한 내용은 .workflow\/PROJECT_CONTEXT.md 한 파일/);
    assert.match(primaryDocument,/project.json의 project.context, defaultWorkflowId, 에이전트 배정이나 실행 설정을 수정하지/);
    assert.match(primaryDocument,/저장 후 파일을 다시 읽어 확정 내용이 기록됐는지 확인/);
    assert.match(primaryDocument,/구체적인 작업 요청이 이미 있으면.*선택된 작업 방식을/);
    assert.match(otherDocument,new RegExp('기본 대화 담당 '+primary+'입니다'));
    assert.match(otherDocument,/같은 질문을 중복하거나 .workflow\/PROJECT_CONTEXT.md를 수정하지 말고 기다리세요/);
    assert.match(otherDocument,/해당 실행에 전달된 문서 스냅샷/);
    assert.match(otherDocument,/resume에서는 이후 수정된 문서를 기존 실행의 문맥으로 바꾸지/);
    assert.doesNotMatch(otherDocument,/프로젝트 설명 확인은 기본 대화 담당인 당신이 맡습니다/);
    for(const document of [primaryDocument,otherDocument])assert.match(document,/기록이 없다는 이유만으로 신규 프로젝트로 단정하지/);
    assert.deepEqual(config,original);assert.deepEqual(JSON.parse(files.find(file=>file.path==='.workflow/project.json').content),original);
  }
});

test('blank and whitespace context show onboarding guidance while existing context stays intact',()=>{
  for(const context of ['', '   ', '\n\t\r\n']){
    const config=createDefaults();config.project.context=context;const files=buildPackageFiles(config);
    assert.match(files.find(file=>file.path==='.workflow/PROJECT_CONTEXT.md').content,/아직 작성되지 않았습니다.*목적·범위·현재 상태 중 빠진 필수 내용만/);
    assert.equal(JSON.parse(files.find(file=>file.path==='.workflow/project.json').content).project.context,context);
  }
  const config=createDefaults(),context='현재 서비스의 검색 오류를 수정합니다.\n범위: 정렬 보존. 새 화면은 만들지 않습니다.\n기존 테스트는 12개입니다.';config.project.context=context;
  const files=buildPackageFiles(config);
  assert.equal(files.find(file=>file.path==='.workflow/PROJECT_CONTEXT.md').content,'# 프로젝트 컨텍스트\n\n프로젝트: '+config.project.name+'\n\n'+context+'\n');
  const start=files.find(file=>file.path.endsWith('build-review/START-A.md')).content;
  assert.match(start,/충분한 설명이 있으면 프로젝트 소개 질문을 반복하지/);
  assert.match(start,/project.json.project.context가 비어 있어도 이 문서가 이미 보충됐다면 빈 프로젝트로 다시 취급하지/);
  assert.match(start,/정해진 양식을 채우도록 강요하거나 확인하지 않은 상태를 만들어내지/);
  const workflow=files.find(file=>file.path.endsWith('build-review/WORKFLOW.md')).content;
  assert.match(workflow,/project.json.project.context는 ZIP 생성 당시의 초기 설명/);
  assert.match(workflow,/그 문서를 현재 문맥으로 사용/);
  assert.match(workflow,/resume은 해당 실행에 저장된 문맥을 유지/);
});

test('solo primary context onboarding remains available when automatic handoff is disabled',()=>{
  const config=createDefaults(),workflow=config.workflows[0];workflow.primaryAgent='B';workflow.agents[0].enabled=false;workflow.handoff=createDisabledHandoff();
  const files=buildPackageFiles(config),start=files.find(file=>file.path.endsWith('build-review/START-B.md')).content;
  assert.match(start,/프로젝트 설명 확인은 기본 대화 담당인 당신이 맡습니다/);
  assert.match(start,/자동 인계가 꺼진 방식에서도 같은 문맥 확인·저장 규칙/);
  assert.match(start,/자동 인계가 꺼져 있습니다/);assert.doesNotMatch(start,/run --request-file/);
  assert.match(start,/이 첫 요청은 초기 읽기와 안내만 허용/);
  assert.match(start,/저장이 거부되면 완료했다고 하지 말고/);
  const other=files.find(file=>file.path.endsWith('build-review/START-A.md')).content;
  assert.match(other,/사용자에게 새 작업을 받을 때마다 실제 .workflow\/PROJECT_CONTEXT.md를 다시 읽어/);
  assert.match(other,/문맥 변경을 즉시 전달하는 실행 스냅샷이 없습니다/);
  assert.doesNotMatch(other,/해당 실행에 전달된 문서 스냅샷/);
  const readme=files.find(file=>file.path==='README-workflow.md').content;
  assert.match(readme,/처음 준비하는 턴에는 질문만 하고 기다립니다/);
  assert.match(readme,/새 run은 그 시점의 .workflow\/PROJECT_CONTEXT.md를 단계별 문서 스냅샷에/);
  assert.match(readme,/이미 시작한 run의 resume은 당시 문서를 유지/);
});

test('managed reporting identity survives ZIP generation and rejects malformed connector IDs',()=>{
  const config=createDefaults();
  config.reporting={enabled:true,projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d',siteUrl:'https://workflow-studio-mvp.gustjq2580.chatgpt.site',connectorId:'asdk_app_sites_64daa61f2ae88191bd8a23a475201928'};
  assert.deepEqual(validateConfig(config),[]);
  const files=buildPackageFiles(config);
  assert.deepEqual(JSON.parse(files.find(f=>f.path==='.workflow/project.json').content).reporting,config.reporting);
  config.reporting.connectorId='workflow_record_events';
  assert.ok(validateConfig(config).some(error=>error.includes('연결 ID')));
  assert.throws(()=>buildPackageFiles(config));
});

test('v1 migration preserves all instructions and never infers executable handoff stages',()=>{
  const legacy=createDefaults();legacy.schemaVersion=1;
  for(const workflow of legacy.workflows) delete workflow.handoff;
  legacy.workflows[0].steps='B 먼저 → 때로 A 또는 B가 알아서 → 완료 조건은 사용자에게 질문';
  legacy.workflows[0].agents[0].role='자동 순서처럼 보이는 자유 역할 이름';
  const snapshot=structuredClone(legacy);
  const migrated=normalizeConfig(legacy);
  assert.equal(migrated.schemaVersion,2);
  assert.deepEqual(legacy,snapshot,'migration must not mutate imported data');
  assert.deepEqual(validateConfig(migrated),[]);
  for(let index=0;index<legacy.workflows.length;index++){
    const {handoff,...workflow}=migrated.workflows[index];
    assert.deepEqual(workflow,legacy.workflows[index]);
    assert.deepEqual(handoff,createDisabledHandoff());
  }
  const files=buildPackageFiles(legacy);
  assert.equal(JSON.parse(files.find(file=>file.path==='.workflow/project.json').content).schemaVersion,2);
  const startup=files.find(file=>file.path.endsWith('build-review/START-A.md')).content;
  assert.match(startup,/자동 인계가 꺼져 있습니다/);
  assert.doesNotMatch(startup,/run --request-file/);
});

test('v2 requires explicit handoff settings, and errors are surfaced before ZIP generation',()=>{
  const config=createDefaults();delete config.workflows[0].handoff;
  assert.throws(()=>normalizeConfig(config),/자동 인계 설정/);
  assert.ok(validateConfig(config).some(error=>error.includes('자동 인계 설정')));
  assert.throws(()=>buildPackageFiles(config));
});

test('an unfinished handoff draft can be turned off, saved in the ZIP, and completed later',()=>{
  const config=createDefaults();const h=config.workflows[0].handoff;
  h.stages.push({id:'draft',name:'',agent:'B',instructions:'',done:'deleted-stage',revise:''});
  h.entryStageId='deleted-entry';
  assert.ok(validateConfig(config).length);
  h.enabled=false;
  assert.deepEqual(validateConfig(config),[]);
  const files=buildPackageFiles(config);
  const saved=JSON.parse(files.find(file=>file.path==='.workflow/project.json').content);
  assert.deepEqual(saved.workflows[0].handoff,h);
  assert.doesNotMatch(files.find(file=>file.path.endsWith('build-review/START-A.md')).content,/run --request-file/);
  saved.workflows[0].handoff.enabled=true;
  assert.throws(()=>buildPackageFiles(saved));
});

test('edit permissions default to configured, preserve explicit project selection, and reject arbitrary modes',()=>{
  const config=createDefaults();
  for(const workflow of config.workflows)for(const agent of workflow.agents)assert.equal(agent.editMode,'configured');
  delete config.workflows[0].agents[0].editMode;
  config.workflows[0].agents[1].editMode='project';
  const normalized=normalizeConfig(config);
  assert.equal(normalized.workflows[0].agents[0].editMode,'configured');
  assert.equal(normalized.workflows[0].agents[1].editMode,'project');
  assert.deepEqual(validateConfig(normalized),[]);
  const files=buildPackageFiles(config);
  assert.match(files.find(file=>file.path.endsWith('build-review/B.md')).content,/파일 수정 허용 \(project\)/);
  config.workflows[0].agents[1].editMode='bypassPermissions';
  assert.ok(validateConfig(config).length);
  assert.throws(()=>buildPackageFiles(config));
});

test('ZIP includes runtime, immutable shared model, local record exclusions, and startup handoff contract',()=>{
  const config=createDefaults();const files=buildPackageFiles(config);
  for(const expected of ['.workflow/lib/model.mjs','.workflow/lib/handoff.mjs','.workflow/lib/native-codex.mjs','.workflow/lib/reporter.mjs'])assert.ok(files.some(file=>file.path===expected));
  assert.equal(files.find(file=>file.path==='.workflow/.gitignore').content,'runtime/\nruns/\nrequests/\nreporting/\nrun.lock\nrun.lock.recovery\n');
  const startup=files.find(file=>file.path.endsWith('build-review/START-A.md')).content;
  assert.match(startup,/이 첫 요청은 초기 읽기와 안내만 허용/);
  assert.match(startup,/node workflow\.mjs run --request-file .workflow\/requests\/<unique>\.md --workflow build-review/);
  assert.match(startup,/--workflow build-review --detach/);
  assert.match(startup,/--answer-file .workflow\/requests\/<answer-unique>\.md --detach/);
  assert.match(startup,/현재 대화 턴을 즉시 끝내/);
  assert.match(startup,/node workflow\.mjs resume <RUNID> --answer-file/);
  assert.match(startup,/node workflow\.mjs status <RUNID>/);
  assert.match(startup,/run\/resume을 재귀 호출하지 않습니다/);
  assert.match(startup,/실패한 실행의 재시도는 사용자가 재시도를 명시적으로 요청한 뒤/);
  assert.match(files.find(file=>file.path==='README-workflow.md').content,/Claude와 Codex 모두 시작할 때 연 담당별 공식 CLI 대화/);
});
test('user instructions including shell-like text stay inert, intact, and separately assigned',()=>{
  const config=createDefaults();const w=config.workflows[0];
  const literal='한글 지침 💡\n$(Remove-Item x) & `echo test` <script>alert(1)</script>\n"quoted"';
  w.agents[0].instructions=literal;w.agents[1].instructions='B만의 작업 지침';w.commonInstructions='공통 규칙';
  const files=buildPackageFiles(config);
  assert.ok(files.find(f=>f.path.endsWith('build-review/A.md')).content.includes(literal));
  assert.ok(!files.find(f=>f.path.endsWith('build-review/B.md')).content.includes(literal));
  assert.ok(!files.find(f=>f.path==='workflow.mjs').content.includes(literal));
  assert.deepEqual(JSON.parse(files.find(f=>f.path==='.workflow/project.json').content),config);
});
test('existing conventional project documents are not overwritten by the ZIP',()=>{
  const paths=buildPackageFiles(createDefaults()).map(f=>f.path);
  for(const name of ['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md','.gitignore'])assert.ok(!paths.includes(name));
  assert.ok(paths.includes('.workflow/PROJECT_CONTEXT.md'));
});
test('unsafe and duplicate workflow IDs, missing primary, and invalid CLI are rejected',()=>{
  for(const mutate of [c=>c.workflows[0].id='../escape',c=>c.workflows[1].id=c.workflows[0].id,c=>c.workflows[0].primaryAgent='C',c=>c.workflows[0].agents[0].cli='node;evil',c=>c.schemaVersion=99,c=>c.workflows[0].agents.forEach(a=>a.enabled=false)]){
    const config=createDefaults();mutate(config);assert.ok(validateConfig(config).length);assert.throws(()=>buildPackageFiles(config));
  }
});
test('ZIP rejects traversal, absolute, drive, and duplicate member paths',()=>{
  for(const bad of ['../out','/out','a/../out','C:/out','a\\out'])assert.throws(()=>createZip([{path:bad,content:'x'}]));
  assert.throws(()=>createZip([{path:'a',content:'1'},{path:'a',content:'2'}]));
});
test('generated launcher parses and dry-run matches arbitrary roles, same CLI, B primary',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'workflow-launch-plan-'));
  try{
    const config=createDefaults();const w=config.workflows[0];w.primaryAgent='B';w.agents.forEach(a=>a.cli='codex');
    for(const file of buildPackageFiles(config)){const filePath=path.join(temp,file.path);await mkdir(path.dirname(filePath),{recursive:true});await writeFile(filePath,file.content);}
    const syntax=spawnSync(process.execPath,['--check',path.join(temp,'workflow.mjs')],{encoding:'utf8'});assert.equal(syntax.status,0,syntax.stderr);
    const result=spawnSync(process.execPath,[path.join(temp,'workflow.mjs'),'start','--dry-run'],{cwd:os.tmpdir(),encoding:'utf8'});assert.equal(result.status,0,result.stderr);
    const plan=JSON.parse(result.stdout);assert.equal(plan.primaryAgent,'B');assert.equal(plan.plans.length,2);
    // The launcher root comes from import.meta.url (fs.realpathSync spelling; macOS: /var -> /private/var).
    assert.deepEqual(plan.plans.map(p=>p.cli),['codex','codex']);assert.ok(plan.plans.every(p=>p.cwd===realpathSync(temp)));
    assert.ok(plan.plans[0].args[0].includes('START-A.md'));assert.ok(plan.plans[1].args[0].includes('START-B.md'));
    w.agents[0].enabled=false;w.handoff=createHandoffPreset('solo');await writeFile(path.join(temp,'.workflow/project.json'),JSON.stringify(config));
    const solo=spawnSync(process.execPath,[path.join(temp,'workflow.mjs'),'start','--dry-run'],{encoding:'utf8'});assert.equal(solo.status,0,solo.stderr);assert.deepEqual(JSON.parse(solo.stdout).plans.map(p=>p.agent),['B']);
  }finally{await rm(temp,{recursive:true,force:true});}
});
test('stage-1 ZIP documents describe simple start without version pins or the handoff runner',()=>{
  const config=configurationForDownload(createDefaults()),files=buildPackageFiles(config),file=name=>files.find(item=>item.path===name).content;
  const readme=file('README-workflow.md');
  for(const pattern of [/node workflow\.mjs doctor --workflow build-review --json/,/defaultWorkflowId를 바꾸지 않습니다/,/실제 AI 작업/,/시작할 때 선택한 모델 → 웹에 저장한 기본 모델 → 공식 CLI 기본 모델/,/--model-a ID/,/--no-model-prompt/,/웹 로그인·기록 서버·연결 키 없이/,/특정 CLI 버전을 요구하지 않/,/CLI 버전은 참고 정보로만/,/새 터미널 창/,/start를 다시 실행하면 새 창이 열리고 기존 창은 확인하거나 닫지 않으므로/,/각 담당의 창에 직접 요청/,/node workflow\.mjs context --agent A --workflow build-review/,/처음 준비하는 턴에는 질문만 하고 기다립니다/])assert.match(readme,pattern);
  for(const pattern of [/2\.1\.29/,/app-server/,/hook/i,/자동 종료/,/native/i,/inbox/,/run --request-file|--detach|RUN_ID/,/단계를 명시적으로 설정/])assert.doesNotMatch(readme,pattern);
  for(const workflow of config.workflows)for(const agent of ['A','B']){
    const start=file(`.workflow/workflows/${workflow.id}/START-${agent}.md`);
    assert.match(start,/자동 인계가 꺼져 있습니다/);
    assert.match(start,/다른 담당의 작업이 필요하면 다른 CLI를 직접 실행하지 말고, 사용자에게 그 담당의 창에 요청하도록 알리세요/);
    assert.doesNotMatch(start,/웹에서 실행 단계를 설정|run --request-file|--detach/);
  }
  const workflow=file('.workflow/workflows/build-review/WORKFLOW.md');
  assert.match(workflow,/사용자가 그 담당의 창에서 직접 요청/);assert.doesNotMatch(workflow,/시작한 공식 CLI 대화에 연결/);
  // Stage-graph terms and the hidden editor belong to automatic handoff only.
  for(const name of config.workflows.map(item=>`.workflow/workflows/${item.id}/WORKFLOW.md`)){const text=file(name);assert.doesNotMatch(text,/\$finish|\$pause|needs_input|웹에서 둘을 함께 확인|명시적 자동 인계 설정/,name);assert.match(text,/자동 인계는 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다/);}
  assert.match(readme,/종료 코드 0은 실패 항목 없음, 1은 실패 항목 있음, 2는 옵션 오류입니다/);assert.doesNotMatch(readme,/실패 또는 미확인/);
  // A ZIP with automatic handoff on (stage 2) keeps the native guide and notes the simple start of its off workflows.
  const stage2=buildPackageFiles(createDefaults()),stage2Readme=stage2.find(item=>item.path==='README-workflow.md').content;
  assert.match(stage2Readme,/Claude native 연결의 허용 버전은 공식 2\.1\.296·2\.1\.299/);
  assert.match(stage2Readme,/자동 인계를 끈 작업 방식은 아래의 native 연결 없이 담당별 새 창에서 공식 CLI를 대화형으로 열고/);
  assert.match(stage2.find(item=>item.path.endsWith('build-review/WORKFLOW.md')).content,/시작한 공식 CLI 대화에 연결/);
  assert.match(stage2.find(item=>item.path.endsWith('build-review/WORKFLOW.md')).content,/\$finish는 실행 완료, \$pause는 대기를 뜻합니다/);
});
test('generated launcher help describes simple start and keeps --detach to automatic handoff',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'workflow-launch-help-'));
  try{
    for(const file of buildPackageFiles(createDefaults())){const filePath=path.join(temp,file.path);await mkdir(path.dirname(filePath),{recursive:true});await writeFile(filePath,file.content);}
    const result=spawnSync(process.execPath,[path.join(temp,'workflow.mjs'),'--help'],{cwd:os.tmpdir(),encoding:'utf8'});assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/start opens one new terminal window per enabled agent and runs its official CLI interactively with a first prompt/);
    assert.match(result.stdout,/needs no specific CLI version and keeps no session records or lock\. Running it again opens new windows\./);
    assert.match(result.stdout,/Only a workflow with automatic handoff on binds native sessions at start; there, inside an agent CLI use run or resume with --detach/);
    assert.doesNotMatch(result.stdout,/^Inside an agent CLI use --detach/m);
  }finally{await rm(temp,{recursive:true,force:true});}
});
test('ZIP round trips through Windows .NET ZipFile with UTF-8 contents', {skip:process.platform!=='win32'},async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'workflow-zip-check-'));
  try{
    const files=buildPackageFiles(createDefaults());files.push({path:'.workflow/한글 지침.md',content:'정확한 한글과 이모지 🧭\n두 번째 줄'});
    const zip=path.join(temp,'package.zip'),dest=path.join(temp,'extracted');await writeFile(zip,createZip(files));
    const quote=s=>"'"+s.replaceAll("'","''")+"'";
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory(${quote(zip)}, ${quote(dest)})`],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    for(const file of files)assert.equal(await readFile(path.join(dest,file.path),'utf8'),file.content,file.path);
  }finally{await rm(temp,{recursive:true,force:true});}
});
