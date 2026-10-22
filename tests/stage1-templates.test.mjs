import test from 'node:test';
import assert from 'node:assert/strict';
import {STAGE1_TEMPLATES,validateTemplates} from '../web/stage1-templates.mjs';

const agent=(id,roleName='역할 '+id,roleDocument='문서 '+id)=>({id,roleName,roleDocument});
const valid=[
  {id:'solo',name:'혼자 하기',agents:[agent('A')]},
  {id:'build-review',name:'구현과 리뷰',description:'두 담당',commonInstructions:'공통 지침',agents:[agent('A'),agent('B')]},
  {id:'four',name:'네 명',agents:[agent('A'),agent('B'),agent('C'),agent('D')]},
  {id:'a-0',name:'n'.repeat(100),description:'d'.repeat(300),commonInstructions:'c'.repeat(5000),agents:[agent('A','가'.repeat(40),'x'.repeat(100000)),agent('B'),agent('C',"’$(x)`;&|%P%!x!^")]},
];
const one=(patch,agents)=>[{id:'t',name:'템플릿',...patch,...(agents?{agents}:{})}];
const base=[agent('A')];

test('the shipped template list is frozen and valid: template 1 (A 개발, B 검증) and template 2 (A 개발)',()=>{
  assert.ok(Array.isArray(STAGE1_TEMPLATES));
  assert.ok(Object.isFrozen(STAGE1_TEMPLATES));
  assert.deepEqual(validateTemplates(STAGE1_TEMPLATES),[]);
  // Only templates the user wrote ship; their text is not checked here beyond the shape.
  assert.deepEqual(STAGE1_TEMPLATES.map(template=>[template.id,template.name,template.agents.map(agent=>agent.id+' '+agent.roleName)]),
    [['design-build-verify','설계·구현·검증',['A 개발','B 검증']],['design-build-self-review','설계·구현·자체 리뷰',['A 개발']]]);
  // The two templates share common instructions from section 2 on, letter for letter (docs/STAGE1_DESIGN.md 3.4).
  const from=text=>text.slice(text.indexOf('### 2.'));
  const [first,second]=STAGE1_TEMPLATES;
  assert.ok(first.commonInstructions.includes('### 2.')&&second.commonInstructions.includes('### 2.'));
  assert.equal(from(first.commonInstructions),from(second.commonInstructions));
});

test('well-formed fixture templates with one to four agents are valid',()=>{
  assert.deepEqual(validateTemplates(valid),[]);
});

test('each template rule is reported in Korean with the template it belongs to',()=>{
  const cases=[
    [one({id:'Bad'},base),/^템플릿 1\(Bad\): id는 영문 소문자로 시작/],
    [one({id:'1abc'},base),/id는/],[one({id:'a'.repeat(65)},base),/id는/],[one({id:''},base),/^템플릿 1: id는/],[one({id:undefined},base),/id는/],
    [[...one({},base),...one({},base)],/^템플릿 2\(t\): id가 다른 템플릿과 겹칩니다\.$/],
    [one({name:''},base),/이름은 제어 문자 없는 한 줄 1~100자/],[one({name:'n'.repeat(101)},base),/이름은/],[one({name:'두\n줄'},base),/이름은/],
    [one({description:'d'.repeat(301)},base),/설명은 300자 이하/],[one({description:3},base),/설명은/],
    [one({commonInstructions:'c'.repeat(5001)},base),/공통 지침은 5,000자 이하/],
    [one({},[]),/담당은 1~4명/],[one({},[agent('A'),agent('B'),agent('C'),agent('D'),agent('E')]),/담당은 1~4명/],[one({agents:'A'}),/담당은 1~4명/],[one({}),/담당은 1~4명/],
    [one({},[agent('B')]),/1번째 담당의 id는 A여야/],[one({},[agent('A'),agent('C')]),/2번째 담당의 id는 B여야/],
    [one({},[agent('A','')]),/A 담당 역할 이름을 입력해주세요/],[one({},[agent('A','가'.repeat(41))]),/A 담당 역할 이름은 40자 이하/],
    [one({},[agent('A','두\n줄')]),/A 담당 역할 이름은 한 줄로/],[one({},[agent('A','a\x1bb')]),/A 담당 역할 이름에는 제어 문자/],
    [one({},[agent('A','이름','')]),/A 담당 역할 문서를 입력해주세요/],[one({},[agent('A','이름','x'.repeat(100001))]),/A 담당 역할 문서는 100,000자 이하/],
    // U+FFFD (and lone surrogates, written as U+FFFD) would make launch.ps1 refuse the file as invalid UTF-8.
    [one({name:'템플릿\uFFFD'},base),/^템플릿 1\(t\): 이름에 깨진 문자\(\uFFFD\)가 있습니다\.$/],[one({name:'템플릿\ud800'},base),/이름은 제어 문자 없는/],
    [one({description:'설명\uFFFD'},base),/설명에 깨진 문자/],[one({description:'설명\udc00'},base),/설명에 깨진 문자/],
    [one({commonInstructions:'지침\uFFFD'},base),/공통 지침에 깨진 문자/],[one({commonInstructions:'\ud800지침'},base),/공통 지침에 깨진 문자/],
    [one({},[agent('A','이름\uFFFD')]),/A 담당 역할 이름에 깨진 문자/],[one({},[agent('A','이름','문서\uFFFD')]),/A 담당 역할 문서에 깨진 문자/],[one({},[agent('A','이름','문서\ud800')]),/A 담당 역할 문서에 깨진 문자/],
    [[null],/^템플릿 1: 템플릿은 객체여야 합니다\.$/],
  ];
  for(const [list,pattern] of cases){
    const errors=validateTemplates(list);
    assert.ok(errors.length>=1,JSON.stringify(list).slice(0,120));
    assert.ok(errors.some(error=>pattern.test(error)),errors.join(' / '));
    for(const error of errors)assert.match(error,/[가-힣]/);
  }
  assert.deepEqual(validateTemplates('not a list'),['템플릿 목록은 배열이어야 합니다.']);
  assert.deepEqual(validateTemplates([...valid,...one({id:'Bad'},base)]).length,1,'only the broken entry is reported');
});
