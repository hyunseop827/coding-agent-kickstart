import test from 'node:test';
import assert from 'node:assert/strict';
import {STAGE1_TEMPLATES,validateTemplates,documentSummary,SUMMARY_MAX} from '../web/stage1-templates.mjs';

const agent=(id,roleName='역할 '+id,roleDocument='문서 '+id)=>({id,roleName,roleDocument});
const valid=[
  {id:'solo',name:'혼자 하기',agents:[agent('A')]},
  {id:'build-review',name:'구현과 리뷰',description:'두 담당',commonInstructions:'공통 지침',agents:[agent('A'),agent('B')]},
  {id:'four',name:'네 명',agents:[agent('A'),agent('B'),agent('C'),agent('D')]},
  {id:'a-0',name:'n'.repeat(100),description:'d'.repeat(300),commonInstructions:'c'.repeat(5000),agents:[agent('A','가'.repeat(40),'x'.repeat(100000)),agent('B'),agent('C',"’$(x)`;&|%P%!x!^")]},
];
const one=(patch,agents)=>[{id:'t',name:'템플릿',...patch,...(agents?{agents}:{})}];
const base=[agent('A')];

test('the shipped template list is frozen and valid: template 1 (A 설계·구현, B 검증), template 2 (A 설계·구현·자체 리뷰), template 3 (A 계획·통합), template 4 (A 점검·수정) and template 5 (A 명세·조율)',()=>{
  assert.ok(Array.isArray(STAGE1_TEMPLATES));
  assert.ok(Object.isFrozen(STAGE1_TEMPLATES));
  assert.deepEqual(validateTemplates(STAGE1_TEMPLATES),[]);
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

test('a folded document shows one line: the first sentence, or the top-level section headings of the common instructions',()=>{
  const one=text=>documentSummary(text),headings=text=>documentSummary(text,{headings:true});
  const cases=[
    ['',''],['   \n\n',''],['# 제목만',''],
    ['# 설계 담당\n\n요구를 정리하고 설계를 남깁니다.\n','요구를 정리하고 설계를 남깁니다.'],
    ['A는 설계를 한다. 둘째 문장이다.','A는 설계를 한다.'],
    ['마침표 없는 줄\n다음 줄.','마침표 없는 줄'],['물음표인가? 다음','물음표인가?'],
    ['```\necho hi.\n```\n펜스 뒤 문장.','펜스 뒤 문장.'],['~~~\nx.\n~~~\n물결 펜스 뒤.','물결 펜스 뒤.'],
    ['- 목록 문장. 다음','목록 문장.'],['* 별 목록. 다음','별 목록.'],['+ 플러스 목록. 다음','플러스 목록.'],['1. 번호 목록. 다음','번호 목록.'],['1) 괄호 번호. 다음','괄호 번호.'],
    ['> 인용.\n본문.','본문.'],['| a | b |\n본문.','본문.'],['<!-- 주석 -->\n본문.','본문.'],['---\n본문.','본문.'],['***\n본문.','본문.'],
    ['단계는 1. 준비 2. 실행 순서다. 끝','단계는 1. 준비 2. 실행 순서다.'],['v1.2.3 버전과 3.5배다. 다음','v1.2.3 버전과 3.5배다.'],
    ['예: e.g. 이렇게. 다음','예: e.g. 이렇게.'],['It works. Next one.','It works.'],
    ['CRLF 문장.\r\n다음.','CRLF 문장.'],['CR 문장\r다음.','CR 문장'],
  ];
  for(const [input,expected] of cases)assert.equal(one(input),expected,JSON.stringify(input));
  const long='가'.repeat(200),cut=one(long);
  assert.equal([...cut].length,SUMMARY_MAX);assert.ok(cut.endsWith('…'));
  assert.equal(one('가'.repeat(SUMMARY_MAX)),'가'.repeat(SUMMARY_MAX),'exactly the limit is not cut');
  // A joined emoji is one character: it is never cut in the middle.
  const family='\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',emoji=one(family.repeat(200));
  assert.ok(emoji.endsWith(family+'…'),'whole grapheme before the ellipsis');
  assert.equal(Array.from(new Intl.Segmenter('ko',{granularity:'grapheme'}).segment(emoji)).length,SUMMARY_MAX);
  // Headings: the shallowest level of ## to ######, outside code fences; none gives the first sentence.
  assert.equal(headings('### 1. 가\n본문\n### 2. 나\n#### 하위'),'1. 가 · 2. 나');
  assert.equal(headings('## a\n### b\n## c'),'a · c');
  assert.equal(headings('# 제목\n## 하나\n```\n## 펜스 안\n```\n## 둘'),'하나 · 둘');
  assert.equal(headings('제목 없는 지침이다. 다음.'),'제목 없는 지침이다.');
  assert.equal(headings('### 하나\n\n    ## 들여 쓴 코드 예\n\n### 둘'),'하나 · 둘','an indented code example is not a heading');
  assert.equal(one('    들여 쓴 코드.\n본문.'),'본문.');
  assert.equal([...headings(Array.from({length:40},(_,i)=>'### 아주 긴 절 제목 '+i).join('\n'))].length,SUMMARY_MAX);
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
