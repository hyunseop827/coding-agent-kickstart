import {getLauncherSource} from './launcher-template.mjs';

export function createDefaults() {
  return {schemaVersion:1,project:{name:'나의 프로젝트',context:''},defaultWorkflowId:'build-review',workflows:[
    {id:'build-review',name:'구현과 독립 리뷰',description:'구현과 리뷰를 나누어 변경 사항을 확인합니다.',commonInstructions:'프로젝트 문서와 실제 파일·Git 상태를 먼저 확인하세요.\n요구사항이 모호하면 사용자에게 질문하세요.\n구현 완료와 검증 완료를 구분하고 확인 근거를 기록하세요.',steps:'A 구현·자체 검증 → B 독립 리뷰 → 문제가 있으면 A 수정 → B 재검토 → 완료 보고',primaryAgent:'A',agents:[
      {id:'A',enabled:true,cli:'claude',role:'구현 담당',instructions:'사용자 요청과 프로젝트 컨텍스트로 작업 범위·완료 조건을 정리하세요.\n기존 코드의 관례를 따라 구현하고 필요한 검증을 수행하세요.\n리뷰할 변경 내용과 검증 근거를 문서로 남기세요.'},
      {id:'B',enabled:true,cli:'codex',role:'독립 리뷰 담당',instructions:'리뷰 요청이 오면 최신 작업 기록과 실제 변경 내용을 확인하세요.\n요구사항 충족 여부와 재현 가능한 문제를 독립적으로 검토하세요.\n문제 위치·영향·재검증 근거를 구체적으로 기록하세요.'}
    ]},
    {id:'design-build',name:'설계에서 구현까지',description:'먼저 설계를 구체화하고, 다른 담당이 구현합니다.',commonInstructions:'프로젝트 컨텍스트와 공통 규칙을 확인하세요. 설계 결정의 근거와 미해결 질문을 기록하세요.',steps:'A 요구 분석·설계 → B 구현·자체 검증 → 완료 보고',primaryAgent:'A',agents:[
      {id:'A',enabled:true,cli:'codex',role:'설계 담당',instructions:'사용자와 목적·제약을 정리하고 설계 문서와 완료 조건을 작성하세요.'},
      {id:'B',enabled:true,cli:'claude',role:'구현 담당',instructions:'설계와 현재 코드를 확인한 뒤 구현하세요. 설계와 다른 판단이 필요하면 질문하고 검증 결과를 기록하세요.'}
    ]}
  ]};
}

export function normalizeConfig(input) {
  if (!input || typeof input !== 'object') throw new Error('구성 객체가 필요합니다.');
  if (input.schemaVersion !== 1) throw new Error('지원하지 않는 구성 버전입니다.');
  const text = value => typeof value === 'string' ? value : '';
  return {schemaVersion:1,project:{name:text(input.project?.name),context:text(input.project?.context)},defaultWorkflowId:text(input.defaultWorkflowId),workflows:Array.isArray(input.workflows)?input.workflows.map(w=>({
    id:text(w.id),name:text(w.name),description:text(w.description),commonInstructions:text(w.commonInstructions),steps:text(w.steps),primaryAgent:text(w.primaryAgent),agents:Array.isArray(w.agents)?w.agents.map(a=>({id:text(a.id),enabled:a.enabled === true,cli:text(a.cli),role:text(a.role),instructions:text(a.instructions)})):[]
  })):[]};
}

export function validateConfig(input) {
  const errors=[];
  let config;
  try {config=normalizeConfig(input);} catch(error) {return [error.message];}
  if (!config.project.name.trim()) errors.push('프로젝트 이름을 입력해주세요.');
  if (config.project.name.length > 100) errors.push('프로젝트 이름은 100자 이하로 입력해주세요.');
  if (config.project.context.length > 100000) errors.push('프로젝트 컨텍스트는 100,000자 이하로 입력해주세요.');
  if (!config.workflows.length || config.workflows.length > 20) errors.push('작업 방식은 1~20개가 필요합니다.');
  if (!config.workflows.some(w=>w.id===config.defaultWorkflowId)) errors.push('시작할 작업 방식을 선택해주세요.');
  const ids=new Set();
  for(const workflow of config.workflows) {
    const label=workflow.name || '이름 없는 작업 방식';
    if(!/^[a-z][a-z0-9-]{0,63}$/.test(workflow.id)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(workflow.id)||ids.has(workflow.id))errors.push(`${label}: 작업 방식 ID가 올바르지 않거나 중복되었습니다.`);
    ids.add(workflow.id);
    if(!workflow.name.trim() || workflow.name.length>100)errors.push('작업 방식 이름은 1~100자로 입력해주세요.');
    if(workflow.description.length>300)errors.push(`${label}: 설명은 300자 이하로 입력해주세요.`);
    if(workflow.commonInstructions.length>100000 || workflow.steps.length>100000)errors.push(`${label}: 지침은 항목당 100,000자 이하로 입력해주세요.`);
    if(!workflow.steps.trim())errors.push(`${label}: 작업 순서와 인계 조건을 입력해주세요.`);
    if(workflow.agents.length!==2 || workflow.agents[0]?.id!=='A' || workflow.agents[1]?.id!=='B')errors.push(`${label}: A와 B 설정이 각각 필요합니다.`);
    const enabled=workflow.agents.filter(a=>a.enabled);
    if(!enabled.length)errors.push(`${label}: 사용할 에이전트를 한 명 이상 선택해주세요.`);
    if(!enabled.some(a=>a.id===workflow.primaryAgent))errors.push(`${label}: 사용할 에이전트 중 기본 대화 담당을 선택해주세요.`);
    for(const agent of workflow.agents) {
      if(!['A','B'].includes(agent.id)||!['claude','codex'].includes(agent.cli))errors.push(`${label}: 지원하지 않는 에이전트 또는 CLI입니다.`);
      if(agent.role.length>120||agent.instructions.length>100000)errors.push(`${label}: 에이전트 지침 또는 역할이 너무 깁니다.`);
      if(agent.enabled && (!agent.role.trim() || !agent.instructions.trim()))errors.push(`${label}: ${agent.id}의 맡을 일과 지침을 입력해주세요.`);
    }
  }
  return errors;
}

export function buildPackageFiles(input) {
  const errors=validateConfig(input);if(errors.length)throw new Error(errors.join('\n'));
  const config=normalizeConfig(input);
  const files=[{path:'README-workflow.md',content:`# ${config.project.name} — 작업환경\n\n## 준비\n\nNode.js 20 이상과 선택한 공식 CLI가 설치되어 있고 로그인되어 있어야 합니다. Windows/macOS에서 사용합니다. 기존 프로젝트에 .workflow 폴더나 workflow.mjs가 있다면 먼저 백업하고 내용을 비교하세요. 기존 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md는 이 ZIP에 포함하지 않습니다.\n\n## 시작\n\n프로젝트 폴더에 압축을 풀고 터미널에서 명령 하나를 실행하세요.\n\n\`\`\`sh\nnode workflow.mjs start\n\`\`\`\n\n실행 계획만 확인: \`node workflow.mjs start --dry-run\`\n\n시작 방식: ${config.workflows.find(w=>w.id===config.defaultWorkflowId).name}\n\n각 CLI가 프로젝트 문서와 자신의 공통·개별 지침을 읽습니다. 기본 담당은 다음 할 일을 묻고 다른 담당은 대기합니다. CLI 자체의 신뢰·로그인 확인이 나타나면 각 창에서 진행하세요. 단순 시작으로 구현·테스트·리뷰·브랜치 생성·이전 작업 재개를 하지 않습니다.\n\n## 이번 MVP의 범위\n\n자동 인계, 웹 진행 상황 보고, 원격 MCP, 실행 중 작업 방식 전환은 아직 구현하지 않았습니다. 작업 방식의 인계 조건은 지침으로 보존합니다. 별도 로컬 연결 프로그램이나 상주 서비스는 없습니다. 기존 CLI만 실행합니다.\n\n## 파일\n\n- .workflow/project.json: 모든 작업 방식과 에이전트별 역할·지침·CLI 설정\n- .workflow/PROJECT_CONTEXT.md: 웹에서 작성한 컨텍스트\n- .workflow/workflows/: 방식별 공통·개별 지침과 시작 안내\n- .workflow/runtime/: 시작 시 생성되는 실행 기록. 공유·Git 커밋 대상이 아닙니다.\n\n이 ZIP은 프로젝트의 Git 저장소를 만들거나 변경하지 않습니다. 다른 작업 방식으로 새로 시작하려면 웹에서 해당 방식을 선택해 ZIP을 다시 만들거나 project.json의 defaultWorkflowId를 저장된 방식 ID로 바꾸세요. 기존 CLI가 열려 있다면 먼저 종료하여 중복 작업을 피하세요.\n`},
    {path:'workflow.mjs',content:getLauncherSource()},
    {path:'.workflow/.gitignore',content:'runtime/\n'},
    {path:'.workflow/project.json',content:JSON.stringify(config,null,2)+'\n'},
    {path:'.workflow/PROJECT_CONTEXT.md',content:`# 프로젝트 컨텍스트\n\n프로젝트: ${config.project.name}\n\n${config.project.context || '아직 작성되지 않았습니다. 기본 대화 담당이 사용자와 목적·범위부터 정리합니다.'}\n`}
  ];
  for(const w of config.workflows){
    const base=`.workflow/workflows/${w.id}/`;
    files.push({path:base+'WORKFLOW.md',content:`# ${w.name}\n\n${w.description}\n\n## 단계와 인계 조건\n\n${w.steps}\n\n## 배정\n\n${w.agents.map(a=>`- ${a.id}: ${a.enabled?'사용':'비활성'} / ${a.cli} / ${a.role}`).join('\n')}\n\n기본 대화 담당: ${w.primaryAgent}\n\nA/B는 식별자이며 역할은 위 배정과 개별 지침을 따릅니다. 자동 인계 실행은 이번 MVP에 포함되지 않습니다.\n`});
    files.push({path:base+'COMMON.md',content:`# ${w.name} — 공통 지침\n\n${w.commonInstructions}\n`});
    for(const a of w.agents){
      files.push({path:base+a.id+'.md',content:`# 에이전트 ${a.id}\n\n사용: ${a.enabled?'예':'아니오'}\n맡을 일: ${a.role}\n사용 CLI: ${a.cli}\n\n## 개별 지침\n\n${a.instructions}\n`});
      files.push({path:base+'START-'+a.id+'.md',content:`# 시작 안내 — ${a.id}\n\n당신은 프로젝트 ${config.project.name}의 에이전트 ${a.id}입니다. 현재 역할: ${a.role}. 사용할 CLI: ${a.cli}.\n\n## 지금은 준비 단계입니다\n\n1. 실제 프로젝트의 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md, CONVENTIONS.md가 있으면 읽고 적용되는 지침을 확인하세요. 관련된 하위 지침과 기존 작업 기록도 확인하세요.\n2. .workflow/PROJECT_CONTEXT.md, ${base}WORKFLOW.md, ${base}COMMON.md, ${base}${a.id}.md를 읽으세요. 다른 담당의 개별 지침을 자기 수행 규칙으로 적용하지 마세요.\n3. 파일과 Git 상태를 읽기만 하여 기록과 현재 상태를 비교하세요. 기록이 없으면 처음 시작한 프로젝트로 안내하고, 확인하지 못한 구현·검증·브랜치 상태를 추정하지 마세요.\n4. ${a.id===w.primaryAgent?'당신은 기본 대화 담당입니다. 실제로 읽은 문서, 컨텍스트 작성 상태, 에이전트 배정, 확인한 진행 상황을 간단히 안내하고 사용자에게 다음 할 일을 물으세요.':'당신은 이번 시작의 기본 대화 담당이 아닙니다. 문서 확인과 자신의 역할을 간단히 안내한 뒤 자신의 작업 요청을 기다리세요. 다음 할 일을 중복 질문하지 마세요.'}\n\n이 첫 요청은 초기 읽기와 안내만 허용합니다. 역할 지침에 구현·검토·검증 절차가 있어도 지금 실행하지 마세요. 구현, 파일 수정, 테스트, 독립 리뷰, 브랜치 생성, 새 작업 번호 발급, 이전 업무 자동 재개는 하지 마세요. 이후 사용자 요청을 받으면 정해진 업무를 수행합니다.\n\n이번 MVP에는 자동 인계와 웹 원격 통신이 연결되어 있지 않습니다. 이를 연결된 기능처럼 설명하거나 다른 CLI를 임의 실행하지 마세요.\n`});
    }
  }
  return files;
}

const encoder=new TextEncoder();
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function record(size){const bytes=new Uint8Array(size);return{bytes,view:new DataView(bytes.buffer)};}
function concat(chunks){const result=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;}
export function createZip(files){
  if(!Array.isArray(files)||files.length>65535)throw new Error('ZIP 파일 수가 올바르지 않습니다.');
  const locals=[],centrals=[],names=new Set();let offset=0;
  for(const file of files){
    if(typeof file.path!=='string'||file.path.startsWith('/')||file.path.includes('\\')||file.path.split('/').some(p=>!p||p==='.'||p==='..')||file.path.includes(':')||names.has(file.path))throw new Error('안전하지 않거나 중복된 ZIP 경로입니다.');
    names.add(file.path);const name=encoder.encode(file.path),data=encoder.encode(file.content);const crc=crc32(data);
    if(name.length>65535)throw new Error('ZIP 파일 이름이 너무 깁니다.');
    const local=record(30);const v=local.view;
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
    locals.push(local.bytes,name,data);
    const central=record(46);const c=central.view;
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);
    centrals.push(central.bytes,name);offset+=local.bytes.length+name.length+data.length;
  }
  const directory=concat(centrals),end=record(22);end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,files.length,true);end.view.setUint16(10,files.length,true);end.view.setUint32(12,directory.length,true);end.view.setUint32(16,offset,true);
  return concat([...locals,directory,end.bytes]);
}
