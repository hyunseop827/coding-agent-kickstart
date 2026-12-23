import test from 'node:test';
import assert from 'node:assert/strict';
import {STAGE1_TEMPLATES,COMMON_MAX,documentSummary,hasBrokenCharacter,roleDocumentError,roleNameError} from '../web/stage1-templates.mjs';

test('the shipped template list is frozen and valid: template 1 (A 설계·구현, B 검증), template 2 (A 설계·구현·자체 리뷰), template 3 (A 계획·통합), template 4 (A 점검·수정) and template 5 (A 명세·조율)',()=>{
  assert.ok(Array.isArray(STAGE1_TEMPLATES));
  assert.ok(Object.isFrozen(STAGE1_TEMPLATES));
  // Only templates the user wrote ship; their text is not checked here beyond the shape.
  assert.deepEqual(STAGE1_TEMPLATES.map(template=>[template.id,template.name,template.agents.map(agent=>agent.id+' '+agent.roleName)]),
    [['design-build-verify','설계·구현·검증',['A 설계·구현','B 검증']],['design-build-self-review','설계·구현·자체 리뷰',['A 설계·구현·자체 리뷰']],
      ['quick-mvp','빠른 MVP',['A 계획·통합']],['security-review','보안 점검',['A 점검·수정']],
      ['orchestration','오케스트레이션',['A 명세·조율']]]);
  // Templates 1 and 2 share common instructions from section 2 on, letter for letter (docs/STAGE1_DESIGN.md 2.1);
  // templates 3, 4 and 5 have their own.
  const from=text=>text.slice(text.indexOf('### 2.'));
  const [first,second]=STAGE1_TEMPLATES;
  assert.ok(first.commonInstructions.includes('### 2.')&&second.commonInstructions.includes('### 2.'));
  assert.equal(from(first.commonInstructions),from(second.commonInstructions));
});

test('every shipped template keeps the rules of docs/STAGE1_DESIGN.md 3.4',()=>{
  assert.equal(new Set(STAGE1_TEMPLATES.map(item=>item.id)).size,STAGE1_TEMPLATES.length,'ids are unique');
  for(const {id,name,description='',commonInstructions='',agents} of STAGE1_TEMPLATES){
    assert.match(id,/^[a-z][a-z0-9-]{0,63}$/);
    assert.match(name,/^[^\p{Cc}\p{Cs}\uFFFD\u2028\u2029\u202a-\u202e\u2066-\u2069]{1,100}$/u,id);
    assert.ok(description.length<=300&&commonInstructions.length<=COMMON_MAX&&!hasBrokenCharacter(description+commonInstructions),id);
    assert.deepEqual(agents.map(agent=>agent.id),['A','B','C','D'].slice(0,agents.length||1),id);
    for(const agent of agents)assert.deepEqual([roleNameError(agent.roleName),roleDocumentError(agent.roleDocument)],[null,null],id);
  }
});

test('the shipped templates fold to their first role sentences and their common sections',()=>{
  const sections='1. 차례와 담당 · 2. 작업 만들기 · 3. 트랙 · 4. 문서 형식 · 5. 병합과 Git · 6. 넘길 말';
  assert.deepEqual(STAGE1_TEMPLATES.map(template=>[...template.agents.map(agent=>documentSummary(agent.roleDocument)),documentSummary(template.commonInstructions,{headings:true})]),[
    ['A는 설계·구현·자체 리뷰를 하고, B의 지적을 고치거나 반박한다.','B는 정식 트랙 작업을 직접 검증한다.',sections],
    ['A는 설계·구현·리뷰를 모두 하고, 기록 문서와 최종 확인도 A가 쓴다.',sections.replace('1. 차례와 담당','1. 상태와 담당')],
    ['A는 MVP 계획을 사용자와 정하고, 단계 `00`을 직접 한 뒤 나머지 단계를 서브 에이전트에게 맡겨 병합과 통합 확인까지 끝낸다.',
      '1. 담당과 서브 에이전트 · 2. 차수와 이름 · 3. 계획 문서 · 4. Git과 병합'],
    ['A는 범위를 묻고 보안 후보를 찾은 뒤, 서브 에이전트에게 반박·고치기·검증을 맡겨 끝까지 진행하고 결과와 남은 질문을 한 번에 보고한다.',
      '1. 하는 일 · 2. 점검과 이름 · 3. 안전 규칙 · 4. 기록 문서 · 5. Git과 병합'],
    ['A는 사용자와 묻고 답해 명세를 쓰고, 서브 에이전트에게 검토와 구현을 맡긴 뒤 작업마다 확인해 병합하고 통합 확인과 보고까지 끝낸다.',
      '1. 담당과 서브 에이전트 · 2. 번호, 브랜치, 기록 폴더 · 3. 기록 문서 · 4. 명령과 Git'],
  ]);
});
