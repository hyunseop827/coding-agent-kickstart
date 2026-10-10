import test from 'node:test';
import assert from 'node:assert/strict';
import {RESULT_SCHEMA,createDisabledHandoff,normalizeHandoff,validateHandoff,createHandoffPreset,getHandoffModelSource} from '../public/handoff-model.mjs';

const agents=()=>[{id:'A',enabled:true,cli:'claude',role:'임의 역할 A'},{id:'B',enabled:true,cli:'codex',role:'임의 역할 B'}];

test('explicit review/design/solo presets validate without guessing roles or CLI assignments',()=>{
  for(const kind of ['review','design','solo'])assert.deepEqual(validateHandoff(createHandoffPreset(kind),agents()),[]);
  const reversed=agents();reversed[0].cli='codex';reversed[0].role='검토';reversed[1].cli='claude';reversed[1].role='구현';
  const config=createHandoffPreset('review');for(const stage of config.stages)stage.agent=stage.agent==='A'?'B':'A';
  assert.deepEqual(validateHandoff(config,reversed),[]);
  assert.deepEqual(normalizeHandoff(config),config);
});

test('B can own every stage while A is disabled, and inactive assignments are rejected when enabled',()=>{
  const selected=agents();selected[0].enabled=false;
  assert.deepEqual(validateHandoff(createHandoffPreset('solo'),selected),[]);
  assert.ok(validateHandoff(createHandoffPreset('review'),selected).some(error=>error.includes('비활성')));
  const draft=createHandoffPreset('review');draft.enabled=false;
  assert.deepEqual(validateHandoff(draft,selected),[]);
});

test('disabled handoff is an empty explicit configuration, not a rule inferred from prose',()=>{
  const empty=createDisabledHandoff();assert.deepEqual(validateHandoff(empty,agents()),[]);
  assert.equal(empty.enabled,false);assert.equal(empty.entryStageId,'');assert.deepEqual(empty.stages,[]);
  assert.throws(()=>normalizeHandoff(undefined));assert.throws(()=>normalizeHandoff([]));
  const second=createDisabledHandoff();second.stages.push({});assert.equal(empty.stages.length,0);
});

test('turning handoff off preserves incomplete stages while only execution validation is suspended',()=>{
  const draft=createHandoffPreset('review');
  draft.stages[0].name='';draft.stages[0].instructions='';draft.stages[0].done='deleted-stage';
  draft.stages[1].revise='';draft.entryStageId='deleted-entry';
  assert.ok(validateHandoff(draft,agents()).length);
  draft.enabled=false;
  assert.deepEqual(validateHandoff(draft,agents()),[]);
  assert.deepEqual(normalizeHandoff(draft),draft);
  const empty={...draft,stages:[]};
  assert.deepEqual(validateHandoff(empty,agents()),[],'an inactive graph can retain a former entry stage');
  for(const change of [
    c=>c.stages[0].id='../escape',c=>c.stages[1].id=c.stages[0].id,
    c=>c.stages[0].instructions='x'.repeat(100001),c=>c.stages[0].name='x'.repeat(101),
    c=>c.stages[0].done='x'.repeat(65),c=>c.entryStageId='x'.repeat(65),
    c=>c.stages[0].done='../escape',c=>c.entryStageId='../escape',
    c=>c.stages[0].instructions=123,c=>c.stages[0].done=null,c=>c.entryStageId=123,
    c=>c.maxTransitions='12',c=>c.stages=Array.from({length:21},(_,i)=>({...c.stages[0],id:'stage-'+i}))
  ]){
    const invalid=structuredClone(draft);change(invalid);
    assert.ok(validateHandoff(invalid,agents()).length,change.toString());
  }
  draft.enabled=true;
  assert.ok(validateHandoff(draft,agents()).length,'reenabling must require complete runnable stages');
});

test('unsafe IDs, invalid targets, missing stages, excessive sizes, and noninteger limits are rejected',()=>{
  const changes=[
    c=>c.stages[0].id='../escape',c=>c.stages[0].id='$finish',c=>c.stages[0].id='con',
    c=>c.stages[1].id=c.stages[0].id,c=>c.entryStageId='missing',c=>c.stages[0].agent='C',
    c=>c.stages[0].done='missing',c=>c.stages[0].done='$pause',c=>c.stages[0].revise='$finish',
    c=>c.maxTransitions=0,c=>c.maxTransitions=51,c=>c.maxTransitions=1.5,c=>c.maxTransitions='3',
    c=>c.stageTimeoutSeconds=29,c=>c.stageTimeoutSeconds=3601,c=>c.stageTimeoutSeconds=30.1,
    c=>c.stages=[],c=>c.stages=null,c=>c.stages=[null],c=>c.enabled='true',
    c=>c.stages[0].name='',c=>c.stages[0].instructions=' ',
    c=>c.stages=Array.from({length:21},(_,i)=>({...c.stages[0],id:'stage-'+i}))
  ];
  for(const change of changes){const config=createHandoffPreset('review');change(config);assert.ok(validateHandoff(config,agents()).length,change.toString());}
});

test('bounded revision cycles are legal and defaults satisfy both exact limit boundaries',()=>{
  const config=createHandoffPreset('review');
  assert.equal(config.stages[1].revise,config.stages[0].id);
  for(const [maxTransitions,stageTimeoutSeconds] of [[1,30],[50,3600]]){
    config.maxTransitions=maxTransitions;config.stageTimeoutSeconds=stageTimeoutSeconds;
    assert.deepEqual(validateHandoff(config,agents()),[]);
  }
});

test('result schema requires exact fields and is recursively immutable',()=>{
  assert.equal(RESULT_SCHEMA.additionalProperties,false);
  assert.deepEqual(RESULT_SCHEMA.required,['status','summary','handoff','evidence','question']);
  assert.deepEqual(RESULT_SCHEMA.properties.status.enum,['done','revise','needs_input']);
  assert.throws(()=>RESULT_SCHEMA.required.push('extra'),TypeError);
  assert.throws(()=>RESULT_SCHEMA.properties.status.enum[0]='success',TypeError);
});

test('generated model is a standalone import with equivalent validation and independent constants',async()=>{
  const source=getHandoffModelSource();
  assert.doesNotMatch(source,/^import /m);
  const bundled=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  assert.deepEqual(bundled.RESULT_SCHEMA,RESULT_SCHEMA);
  assert.notEqual(bundled.RESULT_SCHEMA,RESULT_SCHEMA);
  assert.deepEqual(bundled.validateHandoff(bundled.createHandoffPreset('solo'),agents()),[]);
  const invalid=createHandoffPreset('design');invalid.stages[1].agent='unknown';
  assert.deepEqual(bundled.validateHandoff(invalid,agents()),validateHandoff(invalid,agents()));
});
