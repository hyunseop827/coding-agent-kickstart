import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createDefaults,normalizeConfig,validateConfig,buildPackageFiles,createZip} from '../public/package.mjs';
import {createDisabledHandoff,createHandoffPreset} from '../public/handoff-model.mjs';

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
test('B can be the only enabled agent and the primary agent',()=>{
  const config=createDefaults();const w=config.workflows[0];w.agents[0].enabled=false;w.primaryAgent='B';w.handoff=createHandoffPreset('solo');
  assert.deepEqual(validateConfig(config),[]);
  const files=buildPackageFiles(config);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-B.md')).content,/당신은 기본 대화 담당/);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-A.md')).content,/기본 대화 담당이 아닙니다/);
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
  assert.match(files.find(file=>file.path==='README-workflow.md').content,/요청별 별도 작업 세션/);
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
    assert.deepEqual(plan.plans.map(p=>p.cli),['codex','codex']);assert.ok(plan.plans.every(p=>p.cwd===temp));
    assert.ok(plan.plans[0].args[0].includes('START-A.md'));assert.ok(plan.plans[1].args[0].includes('START-B.md'));
    w.agents[0].enabled=false;w.handoff=createHandoffPreset('solo');await writeFile(path.join(temp,'.workflow/project.json'),JSON.stringify(config));
    const solo=spawnSync(process.execPath,[path.join(temp,'workflow.mjs'),'start','--dry-run'],{encoding:'utf8'});assert.equal(solo.status,0,solo.stderr);assert.deepEqual(JSON.parse(solo.stdout).plans.map(p=>p.agent),['B']);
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
