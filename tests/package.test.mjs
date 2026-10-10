import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createDefaults,normalizeConfig,validateConfig,buildPackageFiles,createZip} from '../dist/package.mjs';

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
  const config=createDefaults();const w=config.workflows[0];w.agents[0].enabled=false;w.primaryAgent='B';
  assert.deepEqual(validateConfig(config),[]);
  const files=buildPackageFiles(config);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-B.md')).content,/당신은 기본 대화 담당/);
  assert.match(files.find(f=>f.path.endsWith('build-review/START-A.md')).content,/기본 대화 담당이 아닙니다/);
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
    w.agents[0].enabled=false;await writeFile(path.join(temp,'.workflow/project.json'),JSON.stringify(config));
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
