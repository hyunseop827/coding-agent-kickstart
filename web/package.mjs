import {getLauncherSource} from './launcher-template.mjs';
import {getDoctorSource} from './doctor-template.mjs';
import {getSimpleStartSource} from './simple-start-template.mjs';
import {getHandoffRuntimeSource} from './handoff-runtime.mjs';
import {getNativeCodexSource} from './native-codex-template.mjs';
import {getNativeClaudeSource} from './native-claude-template.mjs';
import {getClaudeStateSource} from './claude-state-template.mjs';
import {getTerminalLifecycleSource} from './terminal-lifecycle-template.mjs';
import {getMcpOAuthSource} from './mcp-oauth-template.mjs';
import {createHttpsReporterSource} from './https-reporter-template.mjs';
import {getReporterSource} from './reporter-template.mjs';
import {normalizeHandoff, validateHandoff, createDisabledHandoff, createHandoffPreset, getHandoffModelSource} from './handoff-model.mjs';

export function createDefaults() {
  return {schemaVersion:2,project:{name:'나의 프로젝트',context:''},defaultWorkflowId:'build-review',workflows:[
    {id:'build-review',name:'구현과 독립 리뷰',description:'구현과 리뷰를 나누어 변경 사항을 확인합니다.',commonInstructions:'프로젝트 문서와 실제 파일·Git 상태를 먼저 확인하세요.\n요구사항이 모호하면 사용자에게 질문하세요.\n구현 완료와 검증 완료를 구분하고 확인 근거를 기록하세요.',steps:'A 구현·자체 검증 → B 독립 리뷰 → 문제가 있으면 A 수정 → B 재검토 → 완료 보고',primaryAgent:'A',handoff:createHandoffPreset('review'),agents:[
      {id:'A',enabled:true,cli:'claude',editMode:'configured',role:'구현 담당',instructions:'사용자 요청과 프로젝트 컨텍스트로 작업 범위·완료 조건을 정리하세요.\n기존 코드의 관례를 따라 구현하고 필요한 검증을 수행하세요.\n리뷰할 변경 내용과 검증 근거를 문서로 남기세요.'},
      {id:'B',enabled:true,cli:'codex',editMode:'configured',role:'독립 리뷰 담당',instructions:'리뷰 요청이 오면 최신 작업 기록과 실제 변경 내용을 확인하세요.\n요구사항 충족 여부와 재현 가능한 문제를 독립적으로 검토하세요.\n문제 위치·영향·재검증 근거를 구체적으로 기록하세요.'}
    ]},
    {id:'design-build',name:'설계에서 구현까지',description:'먼저 설계를 구체화하고, 다른 담당이 구현합니다.',commonInstructions:'프로젝트 컨텍스트와 공통 규칙을 확인하세요. 설계 결정의 근거와 미해결 질문을 기록하세요.',steps:'A 요구 분석·설계 → B 구현·자체 검증 → 완료 보고',primaryAgent:'A',handoff:createHandoffPreset('design'),agents:[
      {id:'A',enabled:true,cli:'codex',editMode:'configured',role:'설계 담당',instructions:'사용자와 목적·제약을 정리하고 설계 문서와 완료 조건을 작성하세요.'},
      {id:'B',enabled:true,cli:'claude',editMode:'configured',role:'구현 담당',instructions:'설계와 현재 코드를 확인한 뒤 구현하세요. 설계와 다른 판단이 필요하면 질문하고 검증 결과를 기록하세요.'}
    ]}
  ]};
}

export function normalizeConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('구성 객체가 필요합니다.');
  if (![1,2].includes(input.schemaVersion)) throw new Error('지원하지 않는 구성 버전입니다.');
  const text = value => typeof value === 'string' ? value : '';
  const model = value => {
    if(value===undefined)return {};
    if(typeof value!=='string')throw new Error('기본 모델은 텍스트로 입력해주세요. 비워두면 CLI 기본 모델을 유지합니다.');
    const trimmed=value.trim();return trimmed?{model:trimmed}:{};
  };
  return {schemaVersion:2,...(input.reporting?{reporting:{enabled:input.reporting.enabled===true,projectId:text(input.reporting.projectId),siteUrl:text(input.reporting.siteUrl),...Object.fromEntries(['transport','apiUrl','mcpUrl','server','connectorId'].filter(key=>input.reporting[key]!==undefined).map(key=>[key,text(input.reporting[key])]))}}:{}),project:{name:text(input.project?.name),context:text(input.project?.context)},defaultWorkflowId:text(input.defaultWorkflowId),workflows:Array.isArray(input.workflows)?input.workflows.map(w=>({
    id:text(w?.id),name:text(w?.name),description:text(w?.description),commonInstructions:text(w?.commonInstructions),steps:text(w?.steps),primaryAgent:text(w?.primaryAgent),handoff:input.schemaVersion===1?createDisabledHandoff():normalizeHandoff(w?.handoff),agents:Array.isArray(w?.agents)?w.agents.map(a=>({id:text(a?.id),enabled:a?.enabled === true,cli:text(a?.cli),...model(a?.model),editMode:a?.editMode===undefined?'configured':text(a.editMode),role:text(a?.role),instructions:text(a?.instructions)})):[]
  })):[]};
}

export function validateConfig(input) {
  const errors=[];
  let config;
  try {config=normalizeConfig(input);} catch(error) {return [error.message];}
  if (!config.project.name.trim()) errors.push('프로젝트 이름을 입력해주세요.');
  if (config.project.name.length > 100) errors.push('프로젝트 이름은 100자 이하로 입력해주세요.');
  if (config.project.context.length > 100000) errors.push('프로젝트 컨텍스트는 100,000자 이하로 입력해주세요.');
  if (config.reporting) {
    if(config.reporting.transport!==undefined&&!['managed-mcp','oauth-mcp','https'].includes(config.reporting.transport))errors.push('웹 기록 연결 방식이 올바르지 않습니다.');
    if(config.reporting.connectorId!==undefined&&!/^asdk_app_sites_[a-f0-9]{32}$/.test(config.reporting.connectorId))errors.push('웹 기록 앱의 연결 ID가 올바르지 않습니다.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(config.reporting.projectId))errors.push('웹 기록 프로젝트 ID가 올바르지 않습니다.');
    try { const url=new URL(config.reporting.siteUrl);if(url.origin!==config.reporting.siteUrl||url.username||url.password||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw new Error(); } catch {errors.push('웹 기록 주소는 HTTPS 사이트의 기본 주소여야 합니다.');}
    for(const key of ['apiUrl','mcpUrl'])if(config.reporting[key]!==undefined){try{const url=new URL(config.reporting[key]);if(url.origin!==config.reporting.siteUrl||url.username||url.password||url.search||url.hash||url.pathname==='/'||/%(?:2f|5c|2e)/i.test(url.pathname))throw new Error();}catch{errors.push('웹 기록 API와 MCP 주소는 기록 사이트 내의 경로여야 합니다.');}}
    if(config.reporting.transport==='https'&&(config.reporting.connectorId!==undefined||config.reporting.mcpUrl!==undefined||config.reporting.server!==undefined))errors.push('일반 웹 기록 연결에는 MCP 설정을 함께 사용할 수 없습니다.');
  }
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
      if(agent.model!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/.test(agent.model))errors.push(`${label}: ${agent.id}의 기본 모델은 영문·숫자로 시작하는 160자 이하 텍스트이며 영문·숫자와 . _ : / [ ] - 만 사용할 수 있습니다.`);
      if(!['configured','project'].includes(agent.editMode))errors.push(`${label}: ${agent.id}의 파일 수정 권한 설정이 올바르지 않습니다.`);
      if(agent.role.length>120||agent.instructions.length>100000)errors.push(`${label}: 에이전트 지침 또는 역할이 너무 깁니다.`);
      if(agent.enabled && (!agent.role.trim() || !agent.instructions.trim()))errors.push(`${label}: ${agent.id}의 맡을 일과 지침을 입력해주세요.`);
    }
    errors.push(...validateHandoff(workflow.handoff, workflow.agents).map(error=>`${label}: ${error}`));
  }
  return errors;
}

function reportingGuideFor(config) {
  return !config.reporting?.enabled?'웹 기록은 선택하지 않았습니다. 이 ZIP은 웹 로그인·기록 서버·연결 키 없이 로컬 CLI에서 사용할 수 있습니다. 웹사이트는 설정과 문서의 다운로드만 제공하며 A/B 실행과 인계는 프로젝트 안의 실행기가 처리합니다.':config.reporting.transport==='https'
    ? `이 ZIP은 ${config.reporting.siteUrl}의 일반 웹 API에 연결됩니다. 웹의 작업 기록 → CLI 연결에서 이 프로젝트의 연결 키를 발급하고 파일로 저장하세요. ZIP을 푼 폴더에서 \`node workflow.mjs connect --token-file /actual/path/workflow-connection.key\`를 한 번 실행합니다. Windows는 실제 Windows 경로를 사용하세요. 연결 성공 뒤 원본 키 파일은 삭제하세요. 키는 이 프로젝트의 기록 전송에만 쓰며 웹에서 폐기할 수 있습니다. 인증 정보는 Git에서 제외되는 .workflow/runtime/https-reporting.json에만 보존됩니다. Claude와 Codex 조합에 관계없이 같은 연결을 사용합니다.`
    : `이 ZIP은 ${config.reporting.siteUrl}의 MCP 기록 공간에 연결됩니다. Codex가 포함되어 있으면 공식 Workflow Studio MCP 연결을 사용합니다. 테스트용 Sites에서는 Codex의 Plugins → Personal → Created by you에서 Install/Connect 하세요. Claude만 사용하거나 transport가 oauth-mcp이면 독립 OAuth 연결이 필요합니다. 운영자가 등록한 공개 네이티브 앱 ID와 허용된 loopback 콜백을 받아 \`node workflow.mjs connect --client-id REGISTERED_ID --redirect-uri http://127.0.0.1:PORT/workflow-mcp-callback\`을 실행하세요. 서버가 동적 앱 등록을 명시적으로 지원하는 경우에만 --register-client를 사용할 수 있습니다. 현재 테스트용 private Sites에는 등록된 외부 앱이 없어 Claude 단독 MCP 인증은 미완료입니다. 일반 웹의 프로젝트 키 연결은 이 제약에 의존하지 않습니다.`;
}

// Stage 1: every workflow has automatic handoff off, so start only opens each official CLI.
function simpleStartReadme(config) {
  const id=config.defaultWorkflowId;
  // Without web records this is a stage-1 ZIP (isStageOnePackage): automatic handoff and web records are named once as stage 2.
  const stageOne=!config.reporting?.enabled;
  const recording=config.reporting?.enabled?`

웹 기록을 명시적으로 선택한 구성은 자동 인계 실행(run)의 진행과 결과를 기록합니다. 자동 인계가 꺼진 이 구성의 start와 각 창의 대화는 웹으로 보내지 않습니다. ZIP에는 웹 계정 토큰이나 서비스 비밀키를 넣지 않습니다.`:'';
  return `# ${config.project.name} — 작업환경

## 준비

Node.js 20 이상과 선택한 공식 CLI(Claude Code 또는 Codex CLI)가 설치되어 있고 로그인되어 있어야 합니다. Windows에서는 Windows Terminal(wt.exe)이 필요합니다. 특정 CLI 버전을 요구하지 않으며, 각 CLI를 사용자가 직접 실행할 때와 같은 공식 대화형 모드로 엽니다. 준비 진단은 계정의 모델 사용이나 실제 작업 성공을 보장하지 않으며 전역 설치나 권한을 자동 변경하지 않습니다. 시작 창은 Windows와 macOS용이며 macOS는 실제 실행 미검증입니다. 신뢰할 수 있는 프로젝트에서 사용하고, 기존 .workflow 폴더나 workflow.mjs가 있다면 먼저 백업하고 내용을 비교하세요. 기존 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md는 이 ZIP에 포함하지 않습니다.

## 시작

프로젝트 폴더에 압축을 풀고 먼저 읽기 전용 준비 진단을 실행할 수 있습니다.

\`\`\`sh
node workflow.mjs doctor
node workflow.mjs doctor --workflow ${id} --json
\`\`\`

doctor는 설정·문서·OS·Node·터미널과 선택한 CLI의 명령·버전·공식 로그인 상태를 확인합니다. CLI 버전은 참고 정보로만 표시합니다. 세션 시작·로그인·설치·프로젝트 파일 변경을 요청하지 않고 계정 정보·토큰·CLI 출력 원문을 표시하지 않습니다. 외부 상태 명령은 각각 10초와 64 KiB 출력 제한을 적용합니다. 종료 코드 0은 실패 항목 없음, 1은 실패 항목 있음, 2는 옵션 오류입니다. 로그인 상태처럼 확인하지 못한 항목은 실패가 아니라 WARNING으로 남으며, 이때 요약에 “경고”가 표시되니 해당 항목을 직접 확인하세요. 진단 통과는 실제 AI 작업, 권한 승인, 창 열기 성공을 뜻하지 않습니다.

준비 후 공통 시작 명령을 실행하세요. node는 설치된 Node.js 런타임, workflow.mjs는 이 ZIP에 포함된 진입 파일, start는 준비 동작입니다. 사용자가 별도의 스크립트를 만들 필요는 없습니다. doctor와 context는 점검·문서 읽기용 보조 명령이며 별도로 시작해야 하는 프로그램이 아닙니다.

\`\`\`sh
node workflow.mjs start
\`\`\`

start는 사용하는 담당마다 새 터미널 창(Windows는 Windows Terminal의 새 창, macOS는 Terminal.app)을 열고, 그 창에서 공식 CLI(claude 또는 codex)를 대화형으로 실행합니다. 첫 프롬프트로 자기 문서를 읽으라는 지시만 전달하고, 이후 대화는 각 창에서 이어 갑니다. 세션 연결 기록·시작 잠금·상주 프로그램을 만들지 않고 프로젝트 파일을 바꾸지 않습니다(macOS는 창 실행용 .command 파일만 .workflow/runtime/start/에 만듭니다). start를 다시 실행하면 새 창이 열리고 기존 창은 확인하거나 닫지 않으므로, 다 쓴 창은 CLI를 종료(예: /exit)한 뒤 직접 닫으세요.

실행 계획만 확인: \`node workflow.mjs start --dry-run\` — 창을 열지 않고 각 CLI에 전달할 인자와 첫 프롬프트를 보여줍니다.

저장된 다른 방식 선택: \`node workflow.mjs start --workflow <ID> --dry-run\`으로 계획을 확인하고 \`node workflow.mjs start --workflow <ID>\`로 창을 엽니다. 이 옵션은 project.json의 defaultWorkflowId를 바꾸지 않습니다.

시작 방식: ${config.workflows.find(w=>w.id===id).name}

모델은 A/B별 선택 사항입니다. 적용 순서는 시작할 때 선택한 모델 → 웹에 저장한 기본 모델 → 공식 CLI 기본 모델입니다. 비워두면 기존 CLI 설정을 유지합니다. 웹에는 모델 이름만 저장하며 해당 계정에서 사용할 수 있는지는 공식 CLI가 확인합니다. 시작 선택은 이 ZIP의 기본값보다 우선하므로 아래 문서의 기본 모델 이름을 실제 실행 모델이라고 단정하지 마세요. 열린 창의 실제 모델은 해당 CLI에서 확인합니다.

일반 터미널에서 start를 실행하면 A/B별 모델을 묻습니다. Enter는 현재 선택을 유지하고, 0은 CLI 기본 모델을 사용하며, 목록 번호나 모델 ID를 직접 입력할 수 있습니다. \`--model-a ID\`와 \`--model-b ID\`로 미리 지정한 담당에게는 다시 묻지 않습니다. ID 대신 \`default\`를 주면 웹 저장값도 해제하고 CLI 기본 모델을 사용합니다. \`--no-model-prompt\`는 질문을 생략하고 웹 저장값을 사용합니다. \`--dry-run\`은 모델 조회나 창 열기 없이 계획만 보여줍니다. 선택한 모델은 해당 CLI의 \`--model\` 옵션으로만 전달합니다. \`workflow start\`처럼 더 짧은 전역 명령을 등록하는 설치·PATH 변경은 하지 않습니다.

각 CLI가 프로젝트 문서와 자신의 공통·개별 지침을 읽습니다. 기본 담당은 다음 할 일을 묻고 다른 담당은 대기합니다. CLI 자체의 신뢰·로그인·명령 실행 확인이 나타나면 해당 창에서 진행하세요. 시작만으로 구현·테스트·리뷰·브랜치 생성·이전 작업 재개를 하지 않습니다.

start는 각 담당의 첫 프롬프트로 \`node workflow.mjs context --agent A --workflow ${id}\`처럼 자신의 문서를 읽는 명령을 전달합니다. context는 실제 프로젝트 문서와 선택한 방식의 공통·자기 지침을 JSON으로 읽어 주며, 한글도 셸 인코딩 변경이나 임시 읽기 스크립트 없이 전달합니다. 파일을 수정하거나 CLI를 실행하지 않습니다. 사용자는 이 명령을 따로 입력할 필요 없이 start만 실행하면 됩니다.

프로젝트 설명이 비어 있거나 제목·미작성 안내만 있으면 기본 대화 담당이 기존 문서와 대화를 먼저 확인하고, 목적·이번 범위·현재 상태 중 작업에 꼭 필요한 빈 부분만 질문합니다. 이미 확인한 내용을 반복 질문하거나 새 프로젝트 양식을 강요하지 않습니다. 처음 준비하는 턴에는 질문만 하고 기다립니다. 이후 사용자가 직접 알려주거나 요약에 동의해 확정한 문맥은 기본 담당이 .workflow/PROJECT_CONTEXT.md에 기존 내용을 보존하며 UTF-8로 저장합니다. project.json과 CLI 배정은 바꾸지 않습니다. 다른 담당은 새 작업을 받을 때 이 문서를 다시 읽습니다.

## 작업 요청

start 뒤에는 각 담당의 창에 직접 요청합니다. 한 담당이 다른 담당의 작업이 필요하다고 판단하면 다른 CLI를 직접 실행하지 않고 사용자에게 알리며, 사용자가 그 담당의 창에 요청을 전달합니다. 담당 사이의 자동 인계는 2단계 기능이라 이 ZIP에서는 꺼져 있습니다. 파일 수정·명령 실행 권한은 각 CLI의 기존 설정과 승인 절차를 따르며 실행기가 바꾸거나 우회하지 않습니다.

${stageOne?'작업 방식 설명(작업 순서)은 각 담당이 참고하는 지침이며, 설명을 해석하여 단계를 자동 실행하지 않습니다.':'작업 방식 설명(작업 순서)은 각 담당이 참고하는 지침으로 보존되며, 설명을 해석하여 단계를 자동 실행하지 않습니다. 기존 v1 구성은 원문을 보존하고 자동 인계가 꺼진 상태로 변환됩니다.'}

## 이번 구현의 범위

start는 창을 열고 첫 지시를 넘기는 동안만 실행됩니다. 각 창에는 공식 CLI와 그것을 실행하고 종료 코드를 돌려주는 작은 실행 도우미만 남습니다. 별도 설치하는 로컬 연결 앱이나 상주 서비스는 없으며 각 CLI의 로그인·권한 정책을 유지합니다.

${stageOne?`## 2단계 예정 기능

자동 인계와 작업 현황(웹 기록)은 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다. 이 ZIP은 웹 로그인·기록 서버·연결 키 없이 로컬에서 사용하며 웹으로 아무것도 보내지 않습니다. 웹사이트는 설정과 ZIP 다운로드만 제공합니다. workflow.mjs의 2단계용 명령(run·resume·status·sync·connect)은 이 ZIP에서 실행해도 작업하지 않고 안내만 출력합니다.`:`## 웹 작업 기록

${reportingGuideFor(config)}${recording}`}

## 파일과 기록

- .workflow/project.json: 작업 방식, 공통·개별 지침, CLI 배정
- .workflow/PROJECT_CONTEXT.md: 웹에서 작성하거나 CLI에서 사용자와 확인해 보충한 프로젝트 컨텍스트
- .workflow/workflows/: 방식별 지침과 시작 안내
- .workflow/lib/: 시작(simple-start.mjs)·문서 읽기와 진단(doctor.mjs) 코드, 공유 설정 검증 코드. 자동 인계·웹 기록용 2단계 모듈도 함께 들어 있지만 이 구성의 start는 사용하지 않습니다.
- .workflow/runtime/ 등 로컬 실행 기록 위치는 생성된 .gitignore에서 제외합니다.

다른 방식으로 새로 시작하려면 저장된 방식 ID로 \`node workflow.mjs doctor --workflow <ID>\`와 \`node workflow.mjs start --workflow <ID>\`를 사용하세요. 열린 창에서 작업하는 동안 ZIP을 다시 풀어 설정이나 실행 파일을 덮어쓰지 마세요. 두 창에서 같은 파일을 동시에 수정하지 않도록 요청을 나누세요. ZIP 생성·압축 해제 자체가 Git 저장소를 만들거나 병합·push·배포를 수행하지는 않습니다.
`;
}

function packageReadme(config) {
  if(!config.workflows.some(workflow=>workflow.handoff.enabled))return simpleStartReadme(config);
  const reportingGuide=reportingGuideFor(config);
  return `# ${config.project.name} — 작업환경

## 준비

Node.js 20 이상과 선택한 공식 CLI가 설치되어 있고 로그인되어 있어야 합니다. Windows에서는 Windows Terminal(wt.exe)이 필요합니다. Claude native 연결의 허용 버전은 공식 2.1.296·2.1.299입니다. Windows에서 Claude 2.1.299와 Codex 앱의 공식 CLI 0.162.0-alpha.17.2로 네 조합의 실제 파일 작업·질문·답변·같은 실행 재개·완료를 확인했습니다. 준비 진단은 계정의 모델 사용이나 실제 작업 성공을 보장하지 않으며 전역 설치나 권한을 자동 변경하지 않습니다. 시작 창은 Windows/macOS용이지만 macOS는 실제 실행 미검증입니다. 신뢰할 수 있는 프로젝트에서 사용하고, 기존 .workflow 폴더나 workflow.mjs가 있다면 먼저 백업하고 내용을 비교하세요. 기존 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md는 이 ZIP에 포함하지 않습니다.

## 시작

프로젝트 폴더에 압축을 풀고 먼저 읽기 전용 준비 진단을 실행할 수 있습니다.

\`\`\`sh
node workflow.mjs doctor
node workflow.mjs doctor --workflow ${config.defaultWorkflowId} --json
\`\`\`

doctor는 설정·문서·OS·Node·터미널과 선택한 CLI의 명령·지원 버전·공식 로그인 상태를 확인합니다. 세션 시작·로그인·설치·프로젝트 파일 변경을 요청하지 않고 계정 정보·토큰·CLI 출력 원문을 표시하지 않습니다. 외부 상태 명령은 각각 10초와 64 KiB 출력 제한을 적용합니다. 종료 코드 0은 실패 항목 없음(경고가 남을 수 있음), 1은 실패 항목 있음, 2는 옵션 오류입니다. 자동 인계를 켠 방식은 확인하지 못한 필수 항목도 실패로 보고, 자동 인계를 끈 방식은 WARNING으로 남깁니다. 진단 통과는 실제 AI 작업, 권한 승인, 창의 응답·인계·질문·재개 시험 성공을 뜻하지 않습니다. 선택한 웹 기록 연결도 여기서는 검사하지 않습니다.

준비 후 공통 시작 명령을 실행하세요. node는 설치된 Node.js 런타임, workflow.mjs는 이 ZIP에 포함된 진입 파일, start는 준비 동작입니다. 사용자가 별도의 스크립트를 만들 필요는 없습니다. doctor와 context는 점검·문서 읽기용 보조 명령이며 별도로 시작해야 하는 프로그램이 아닙니다.

\`\`\`sh
node workflow.mjs start
\`\`\`

실행 계획만 확인: \`node workflow.mjs start --dry-run\`

자동 인계를 끈 작업 방식은 아래의 native 연결 없이 담당별 새 창에서 공식 CLI를 대화형으로 열고 첫 지시만 전달합니다. 이때는 특정 CLI 버전을 요구하지 않고 세션 연결 기록·시작 잠금을 만들지 않습니다.

저장된 다른 방식 선택: \`node workflow.mjs start --workflow <ID> --dry-run\`으로 계획을 확인하고 \`node workflow.mjs start --workflow <ID>\`로 창을 준비합니다. 이후 run에도 같은 \`--workflow <ID>\`를 사용하세요. 이 옵션은 project.json의 defaultWorkflowId를 바꾸지 않습니다. 이미 실행 중인 작업을 먼저 끝내고 창을 정리한 뒤 다른 방식으로 시작하세요.

시작 방식: ${config.workflows.find(w=>w.id===config.defaultWorkflowId).name}

모델은 A/B별 선택 사항입니다. 적용 순서는 시작할 때 선택한 모델 → 웹에 저장한 기본 모델 → 공식 CLI 기본 모델입니다. 비워두면 기존 CLI 설정을 유지합니다. 웹에는 모델 이름만 저장하며 해당 계정에서 사용할 수 있는지는 공식 CLI가 확인합니다. 시작 선택은 이 ZIP의 기본값보다 우선하므로 아래 문서의 기본 모델 이름을 실제 실행 모델이라고 단정하지 마세요. 실행 중이거나 재개하는 작업의 모델을 문서만 바꾸어 전환하지 않습니다.

일반 터미널에서 start를 실행하면 A/B별 모델을 묻습니다. Enter는 현재 선택을 유지하고, 0은 CLI 기본 모델을 사용하며, 목록 번호나 모델 ID를 직접 입력할 수 있습니다. \`--model-a ID\`와 \`--model-b ID\`로 미리 지정한 담당에게는 다시 묻지 않습니다. ID 대신 \`default\`를 주면 웹 저장값도 해제하고 CLI 기본 모델을 사용합니다. \`--no-model-prompt\`는 질문을 생략하고 웹 저장값을 사용합니다. \`--dry-run\`은 모델 조회나 세션 시작 없이 계획만 보여줍니다. \`workflow start\`처럼 더 짧은 전역 명령을 등록하는 설치·PATH 변경은 하지 않습니다.

각 CLI가 프로젝트 문서와 자신의 공통·개별 지침을 읽습니다. 기본 담당은 다음 할 일을 묻고 다른 담당은 대기합니다. CLI 자체의 신뢰·로그인·도구 사용 확인이 나타나면 해당 CLI에서 진행하세요. 시작만으로 구현·테스트·리뷰·브랜치 생성·이전 작업 재개를 하지 않습니다.

실행기는 각 담당에게 \`node workflow.mjs context --agent A --workflow ${config.defaultWorkflowId}\`처럼 자신의 문서를 읽는 명령을 전달합니다. context는 실제 프로젝트 문서와 선택한 방식의 공통·자기 지침을 JSON으로 읽어 주며, 한글도 셸 인코딩 변경이나 임시 읽기 스크립트 없이 전달합니다. 파일을 수정하거나 CLI를 실행하지 않습니다. 사용자는 이 명령을 따로 입력할 필요 없이 start만 실행하면 됩니다.

프로젝트 설명이 비어 있거나 제목·미작성 안내만 있으면 기본 대화 담당이 기존 문서와 대화를 먼저 확인하고, 목적·이번 범위·현재 상태 중 작업에 꼭 필요한 빈 부분만 질문합니다. 이미 확인한 내용을 반복 질문하거나 새 프로젝트 양식을 강요하지 않습니다. 처음 준비하는 턴에는 질문만 하고 기다립니다. 이후 사용자가 직접 알려주거나 요약에 동의해 확정한 문맥은 기본 담당이 .workflow/PROJECT_CONTEXT.md에 기존 내용을 보존하며 UTF-8로 저장합니다. project.json과 CLI 배정은 바꾸지 않습니다. 사용자 요청이 구체화되면 선택한 작업 방식에 따라 진행합니다.

새 run은 그 시점의 .workflow/PROJECT_CONTEXT.md를 단계별 문서 스냅샷에 담습니다. 이미 시작한 run의 resume은 당시 문서를 유지하므로 실행 중 문서를 고쳐 기존 작업의 범위를 몰래 바꾸지 않습니다. 해당 실행에 필요한 추가 답변은 정해진 답변·재개 절차로 전달합니다.

Windows에서 자동 인계를 시작할 때 ZIP 실행기 명령의 공식 CLI 승인 요청이 나타날 수 있습니다. 승인한 경우에만 기존 A/B 공식 CLI에 작업을 전달합니다. 기존 권한이나 보안 설정을 자동 변경하지 않으며, 승인이 거부되거나 현재 정책상 불가능하면 멈춥니다. 실제 파일 작업은 각 담당의 기존 권한으로 수행합니다.

## 요청과 자동 인계

사용자가 CLI에 작업을 요청하면, 자동 인계가 활성화된 방식에서는 그 CLI가 요청 파일을 작성하고 ZIP에 포함된 실행 스크립트를 도구로 호출합니다. 실행 스크립트는 설정된 담당에게 단계를 전달합니다. Claude와 Codex 모두 시작할 때 연 담당별 공식 CLI 대화로 단계를 보냅니다. Codex는 공식 app-server를, Claude는 공식 세션 inbox와 hook을 사용합니다. Windows의 실제 네 조합 시험에서 같은 담당별 native 세션과 선택 모델을 유지해 파일 작업·독립 확인·질문·답변 후 재개·완료 알림을 확인했습니다. 각 실행의 질문·완료 알림은 도구 호출 없이 기본 담당에게 전달됐습니다. 모든 권한 거부·창 종료·통신 장애 상황까지 검증한 것으로 해석하지 마세요.

실행 중에는 구성된 완료·수정 경로에 따라 다음 담당에게 결과를 전달합니다. 사용자 질문이 생기면 멈추고, 시작한 CLI가 질문을 보여줍니다. 답변 후 같은 실행을 재개합니다. 기본 담당과 단계 담당은 별개이며 A/B의 역할·CLI는 고정되지 않습니다. 단계 제한 시간과 최대 단계 실행 횟수에 도달하거나 CLI 오류가 나면 성공으로 처리하지 않고 중지합니다. 실행 횟수에는 첫 호출과 질문·실패 뒤의 재시도도 포함됩니다. 실제 CLI 호출은 해당 계정의 사용량을 소비합니다.

자동 인계가 완료되고 기본 담당의 완료 보고와 선택 웹 기록의 저장 확인까지 끝나면, 결과를 .workflow/runs/에 보존한 뒤 5초의 유예 기간을 두고 이 실행기가 연 A/B 공식 CLI를 자동 종료합니다. 질문·실패·승인 대기·새로운 사용자 작업·확인되지 않은 상태에서는 창을 유지합니다. 이전 ZIP으로 열어 종료용 정보가 없는 창이나 다른 터미널은 닫지 않습니다. Windows Terminal의 사용자 설정에 따라 종료된 탭이 남을 수 있으며 전역 설정은 바꾸지 않습니다. macOS는 생성한 Terminal 탭만 식별해 닫는 경로를 제공하지만 실제 Mac 검증은 별도입니다. 최종 종료 결과는 \`node workflow.mjs status RUN_ID\`의 windowClosure에 표시됩니다.

자동 작업의 파일 수정 권한은 에이전트별로 설정합니다. 기본값 configured는 CLI 기존 설정을 유지합니다. 원래 대화에 연결하는 Claude와 Codex 모두 한 단계의 권한을 변경한 뒤 안전하게 복원하는 경로가 없어 project를 명시적으로 거부합니다. configured를 선택하고 필요한 권한은 공식 CLI에서 설정하세요. 실행기는 승인·네트워크 정책을 우회하지 않습니다.

자동 인계를 끈 방식의 설명은 지침으로 보존되며, 설명을 해석하여 임의의 실행 단계를 만들지 않습니다. 기존 v1 구성은 원문을 보존하고 자동 인계가 꺼진 상태로 변환됩니다. 자동 실행하려면 웹에서 단계를 명시적으로 설정하세요.

## 이번 구현의 범위

ZIP 안의 작업 실행 스크립트는 요청을 처리하는 동안만 실행됩니다. 별도 설치하는 로컬 연결 앱이나 상주 서비스는 없습니다. Codex의 공식 app-server, Claude의 공식 inbox와 각 CLI 창을 사용하며, 각 CLI의 로그인·권한 정책을 유지합니다. 자동 인계의 실제 CLI·계정·OS별 연결 검증 상태는 제품의 검증 기록을 확인하세요.

## 웹 작업 기록

${reportingGuide}

웹 기록을 명시적으로 선택한 구성은 첫 run_started의 서버 저장 확인을 받은 뒤에만 실제 단계를 실행합니다. 전송 실패 시 이벤트는 .workflow/reporting/outbox.json에 보존하며 웹 저장 완료로 표시하지 않습니다. 연결을 복구한 후 \`node workflow.mjs sync RUN_ID\`로 같은 이벤트를 재전송하세요. 기록 주소·프로젝트·인증 방식이 바뀌면 기존 outbox를 다른 대상으로 자동 전송하지 않습니다.

웹으로 보내는 대상은 공개 진행 메시지와 결과·검증 근거이며 비공개 내부 추론은 포함하지 않습니다. ZIP에는 웹 계정 토큰이나 서비스 비밀키를 넣지 않습니다.

## 파일과 기록

- .workflow/project.json: 작업 방식, 공통·개별 지침, CLI 배정과 실행 단계
- .workflow/PROJECT_CONTEXT.md: 웹에서 작성하거나 CLI에서 사용자와 확인해 보충한 프로젝트 컨텍스트
- .workflow/workflows/: 방식별 지침과 시작 안내
- .workflow/lib/: 요청별 실행 코드와 공유 설정 검증 코드
- .workflow/runtime/, .workflow/runs/, .workflow/requests/, .workflow/run.lock, .workflow/run.lock.recovery: 로컬 실행·요청 기록과 잠금 파일. 생성된 .gitignore에서 제외합니다.

다른 방식으로 새로 시작하려면 저장된 방식 ID로 \`node workflow.mjs doctor --workflow <ID>\`와 \`node workflow.mjs start --workflow <ID>\`를 사용하세요. 실행 중인 작업이 있을 때 설정이나 실행 파일을 덮어쓰지 말고 먼저 상태를 확인하세요. 인계 중에는 다른 CLI에서 같은 파일을 동시에 수정하지 마세요. ZIP 생성·압축 해제 자체가 Git 저장소를 만들거나 병합·push·배포를 수행하지는 않습니다.
`;
}

function contextOnboardingInstructions(workflow,agent,stageOne) {
  if(agent.id!==workflow.primaryAgent)return `프로젝트 설명의 빈 부분을 확인하고 기록하는 담당은 기본 대화 담당 ${workflow.primaryAgent}입니다. 준비 턴에는 같은 질문을 중복하거나 .workflow/PROJECT_CONTEXT.md를 수정하지 말고 기다리세요. ${workflow.handoff.enabled?'자동 인계로 자신의 단계를 받으면 해당 실행에 전달된 문서 스냅샷과 사용자 요청을 읽고 자기 단계만 수행하세요. resume에서는 이후 수정된 문서를 기존 실행의 문맥으로 바꾸지 마세요.':'자동 인계가 꺼져 있어 문맥 변경을 즉시 전달하는 실행 스냅샷이 없습니다. 사용자에게 새 작업을 받을 때마다 실제 .workflow/PROJECT_CONTEXT.md를 다시 읽어 기본 담당이 확인·저장한 최신 문맥과 사용자 요청을 적용하세요.'}\n`;
  return `프로젝트 설명 확인은 기본 대화 담당인 당신이 맡습니다. A/B 또는 Claude/Codex 이름에서 역할을 추론하지 않습니다.

1. .workflow/PROJECT_CONTEXT.md, 실제 프로젝트 문서, 확인한 파일·Git 상태와 사용자가 이미 말한 내용을 함께 읽으세요. 제목·프로젝트 이름·공백·미작성 안내만 있는 문서는 프로젝트 설명이 준비된 것으로 보지 마세요. project.json.project.context가 비어 있어도 이 문서가 이미 보충됐다면 빈 프로젝트로 다시 취급하지 마세요.
2. 목적(무엇을 왜 만드는지), 이번 작업 범위와 필요한 완료 조건, 현재 상태(신규인지 기존 프로젝트인지와 확인한 진행 상황)를 파악하세요. 문서·대화로 알 수 있는 내용은 재질문하지 말고, 작업을 시작하는 데 꼭 필요한 누락이나 충돌만 짧게 묻고 답변을 기다리세요. 충분한 설명이 있으면 프로젝트 소개 질문을 반복하지 말고 다음 요청을 받으세요. 정해진 양식을 채우도록 강요하거나 확인하지 않은 상태를 만들어내지 마세요.
3. 처음 준비하는 턴에는 질문과 안내만 합니다. 아직 답하지 않은 내용을 추정하여 문서를 저장하거나 제품 구현·테스트·run/resume을 시작하지 마세요.
4. 이후 사용자가 직접 명시하거나 요약에 동의해 확정한 내용은 .workflow/PROJECT_CONTEXT.md 한 파일에 기존 내용을 보존하며 UTF-8로 저장하세요. 사용자가 이미 명확히 답했다면 같은 확인을 다시 요구하지 마세요. 미확정 사항은 미확정으로 남기고 기존 내용과 충돌하면 먼저 확인하세요. 일반 프로젝트의 문서 형식을 따르며 새 프로젝트 템플릿이나 별도 파일들을 만들지 마세요. CLI의 파일 수정 권한을 따르고 저장이 거부되면 완료했다고 하지 말고 필요한 문맥 저장이 막혔다고 알리세요.
5. 이 문맥 보충을 위해 .workflow/project.json의 project.context, defaultWorkflowId, 에이전트 배정이나 실행 설정을 수정하지 마세요. 구성 해시는 그대로 유지합니다. 저장 후 파일을 다시 읽어 확정 내용이 기록됐는지 확인하세요. 자동 인계가 꺼진 방식에서도 같은 문맥 확인·저장 규칙을 적용합니다.
6. 문맥을 저장한 것만으로 개발 요청을 만든 것으로 보지 마세요. 구체적인 작업 요청이 이미 있으면 그 요청과 확인된 문맥으로 선택된 작업 방식을 따르고, 아직 요청이 없으면 다음 할 일을 물으세요. ${stageOne?'다른 담당은 새 작업을 받을 때 .workflow/PROJECT_CONTEXT.md를 다시 읽습니다.':'새 run 전에 문맥 저장을 마치면 실행기가 그 문서를 모든 담당의 단계에 전달합니다. 진행 중인 실행의 문맥은 덮어쓰지 말고 질문·답변 재개 절차를 따르세요.'}
`;
}

function handoffInstructions(workflow) {
  if (!workflow.handoff.enabled) return '이 작업 방식은 자동 인계가 꺼져 있습니다. 사용자가 이 창에서 요청하면 개별 지침에 따라 자기 담당의 작업만 하되, 자유 설명에서 실행 그래프를 추론하거나 run 명령을 호출하지 마세요. 다른 담당의 작업이 필요하면 다른 CLI를 직접 실행하지 말고, 사용자에게 그 담당의 창에 요청하도록 알리세요. 넘길 내용은 사용자가 그대로 전달할 수 있게 짧게 정리하세요.\n';
  return `이 안내는 처음 열린 대화형 CLI를 위한 것입니다. 요청별 작업 세션은 자신의 단계만 처리하며 run/resume을 재귀 호출하지 않습니다.

1. 사용자가 구체적인 작업을 요청한 뒤에만 진행합니다. 범위가 불명확하면 먼저 질문하세요. 프로젝트 설명을 보충했다면 사용자와 확인한 내용이 .workflow/PROJECT_CONTEXT.md에 저장된 뒤 새 run을 시작하세요. 요청 접수만으로 사용자 대신 병합·push·배포 권한을 추가하지 마세요.
2. 수락한 요청과 필요한 문맥을 .workflow/requests/<unique>.md에 UTF-8로 기록하세요. 기존 파일을 덮어쓰지 않도록 고유한 이름을 만들고, 요청 내용을 셸 명령 인자로 직접 넣지 마세요.
3. 실행 전에 기존 실행 상태와 기록을 확인하세요. 진행 중인 동일 요청이 없다면 다음 명령을 자신의 터미널 도구로 호출하세요. 사용자에게 이 명령을 복사해 실행하도록 맡기지 마세요. CLI 고유의 도구 승인·권한 확인은 따릅니다.

\`\`\`sh
node workflow.mjs run --request-file .workflow/requests/<unique>.md --workflow ${workflow.id} --detach
\`\`\`

Codex에서 run/resume/sync 실행기는 기존 공식 CLI의 로컬 제어 소켓에 연결해야 합니다. Windows 격리 실행에서는 이 소켓 접근이 거부될 수 있으므로, 이 실행기 명령 하나에 대해 CLI가 제공하는 공식 승인 요청을 사용하세요. exec_command가 sandbox_permissions를 지원하고 현재 정책이 승인 요청을 허용한다면 require_escalated와 구체적인 사유를 지정하세요. 사유는 “설정한 A/B 공식 CLI에 작업을 인계하기 위해 ZIP 실행기가 프로젝트의 공식 Codex 소켓에 연결합니다”입니다. 사용자의 승인 또는 기존 허용 규칙이 확인된 경우에만 실행하세요. 정책이 승인을 허용하지 않거나 사용자가 거부하면 멈춰 설명하세요. sandbox·승인 정책, 소켓 ACL, 보안 설정을 변경하거나 다른 도구로 권한 거부를 우회하지 마세요. 파일 작성·테스트 등 실제 단계 작업은 각 CLI의 기존 configured 권한을 그대로 사용합니다.

4. 실행 ID와 시작 확인을 받으면 사용자에게 접수 사실을 짧게 알리고 현재 대화 턴을 즉시 끝내세요. 같은 대화에서 실행 완료를 기다리거나 status를 반복 조회하면 다음 단계가 들어올 수 없습니다. 이후 실행기가 담당 대화에 실제 단계 요청을 전달합니다. 도구가 시간 초과되거나 출력이 불명확해도 같은 요청으로 새 run을 만들지 말고 \`node workflow.mjs status <RUNID>\`로 한 번 확인하세요.
5. needs_input으로 멈추면 해당 질문을 사용자에게 전달하고 답변을 기다리세요. 답변을 고유한 파일에 기록한 뒤 \`node workflow.mjs resume <RUNID> --answer-file .workflow/requests/<answer-unique>.md --detach\`를 실행하고 현재 턴을 끝내세요. 답변 없이 임의 재개하지 마세요.
6. 실패한 실행의 재시도는 사용자가 재시도를 명시적으로 요청한 뒤 \`node workflow.mjs resume <RUNID> --retry --detach\`로 수행하고 현재 턴을 끝내세요. 실패·제한 도달을 완료로 보고하거나 별도 run으로 반복 제한을 우회하지 마세요.

접수하는 대화 턴에서 직접 같은 구현을 병행하지 마세요. 실행기가 전달한 단계에서는 자기 단계만 수행하고 run/resume을 재귀 호출하지 않습니다. Claude·Codex의 실제 작업은 시작한 공식 CLI 대화에 연결됩니다. 웹 기록 연결이 설정되어 있으면 실행기가 공개 진행과 결과를 전송합니다. 기록 전송 실패와 실제 작업 실패를 구분해 사용자에게 알려주세요.
`;
}

function workflowDocument(workflow,stageOne) {
  const handoff = workflow.handoff;
  const stageLines = handoff.stages.map(stage=>`- ${stage.id} (${stage.name}): ${stage.agent} 담당 / 완료 → ${stage.done} / 수정 필요 → ${stage.revise}\n  단계 지침: ${stage.instructions}`).join('\n');
  return `# ${workflow.name}\n\n${workflow.description}\n\n## 작업 방식 설명\n\n${workflow.steps}\n\n## 배정\n\n${workflow.agents.map(agent=>`- ${agent.id}: ${agent.enabled?'사용':'비활성'} / ${agent.cli} / ${agent.role} / 기본 모델: ${agent.model || 'CLI 기본값'}`).join('\n')}\n\n기본 대화 담당: ${workflow.primaryAgent}\n\nA/B는 식별자이며 역할은 배정과 개별 지침을 따릅니다. 역할·CLI에서 실행 순서를 추정하지 않습니다.\n\n## 프로젝트 문맥\n\nproject.json.project.context는 ZIP 생성 당시의 초기 설명입니다. 기본 담당이 사용자와 확인해 .workflow/PROJECT_CONTEXT.md를 보충했다면 그 문서를 현재 문맥으로 사용하세요. 초기 설명이 비어 있다는 이유로 이미 확인한 프로젝트 소개를 반복하지 마세요. 실제 프로젝트 지침·사용자 요청과 충돌하는 내용은 임의로 확정하지 않습니다. ${stageOne?'각 담당은 새 작업을 받을 때 .workflow/PROJECT_CONTEXT.md를 다시 읽습니다.\n\n## 자동 인계\n\n자동 인계는 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다. start는 담당별 새 터미널 창에서 공식 CLI를 열고 첫 지시로 문서를 읽게 할 뿐입니다. 각 담당에게는 사용자가 그 담당의 창에서 직접 요청하며, 위 작업 방식 설명은 담당들이 참고하는 지침입니다.\n':`새 run은 시작 시 이 문서를 스냅샷으로 읽어 각 담당에게 전달하고, resume은 해당 실행에 저장된 문맥을 유지합니다. 단계 수행 중 문서만 바꿔 기존 실행의 범위를 변경하지 마세요.\n\n## 명시적 자동 인계 설정\n\n사용: ${handoff.enabled?'예':'아니오'}\n시작 단계: ${handoff.entryStageId || '미설정'}\n최대 단계 실행 횟수(첫 호출·재시도 포함): ${handoff.maxTransitions}\n단계 제한 시간: ${handoff.stageTimeoutSeconds}초\n\n${stageLines || '실행 단계가 설정되지 않았습니다.'}\n\n${handoff.enabled?'$finish는 실행 완료, $pause는 대기를 뜻합니다. 사용자 질문(needs_input)은 항상 멈추고 답변을 기다립니다. 자유 설명과 실행 그래프가 다르면 실행은 project.json의 명시적 설정을 따르므로 웹에서 둘을 함께 확인하세요.\n\nClaude·Codex 단계는 시작한 공식 CLI 대화에 연결합니다. 각 담당은 자기 단계와 전달받은 인계만 수행합니다. 실제 CLI·OS별 검증 상태는 검증 기록을 확인하세요.':'자동 인계가 꺼져 있어 start는 담당별 새 터미널 창에서 공식 CLI를 열고 첫 지시로 문서를 읽게 할 뿐입니다. 각 담당에게는 사용자가 그 담당의 창에서 직접 요청하며, 위 작업 방식 설명은 담당들이 참고하는 지침입니다.'}\n`}`;
}

export function buildPackageFiles(input) {
  const errors=validateConfig(input);if(errors.length)throw new Error(errors.join('\n'));
  return packageFileDefinitions(normalizeConfig(input));
}

// Draft previews share the export's file definitions; incomplete documents are
// never silently filled in or made downloadable to render the tree.
export function listPackagePaths(input) {
  return packageFileDefinitions(normalizeConfig(input)).map(file=>file.path);
}

/** A stage-1 ZIP: automatic handoff is off in every workflow and web records are not selected,
 * which is what the stage-1 page always downloads (export-config.mjs). Its workflow.mjs and doctor
 * describe only the stage-1 flow; any other configuration (stage 2) keeps them unchanged. */
export function isStageOnePackage(config) {
  return config.reporting?.enabled!==true&&config.workflows.every(workflow=>workflow.handoff?.enabled!==true);
}

function packageFileDefinitions(config) {
  const stageOne=isStageOnePackage(config);
  const files=[
    {path:'README-workflow.md',content:packageReadme(config)},
    {path:'workflow.mjs',content:getLauncherSource({stageOne})},
    {path:'.workflow/lib/doctor.mjs',content:getDoctorSource({normalizeConfig,validateConfig,stageOne})},
    // Always included: any workflow with automatic handoff off starts through it.
    {path:'.workflow/lib/simple-start.mjs',content:getSimpleStartSource()},
    {path:'.workflow/lib/model.mjs',content:getHandoffModelSource()},
    {path:'.workflow/lib/handoff.mjs',content:getHandoffRuntimeSource()},
    {path:'.workflow/lib/native-codex.mjs',content:getNativeCodexSource()},
    {path:'.workflow/lib/native-claude.mjs',content:getNativeClaudeSource()},
    {path:'.workflow/lib/claude-state.mjs',content:getClaudeStateSource()},
    {path:'.workflow/lib/terminal-lifecycle.mjs',content:getTerminalLifecycleSource()},
    {path:'.workflow/lib/mcp-oauth.mjs',content:getMcpOAuthSource()},
    {path:'.workflow/lib/https-reporter.mjs',content:createHttpsReporterSource()},
    {path:'.workflow/lib/reporter.mjs',content:getReporterSource()},
    {path:'.workflow/.gitignore',content:'runtime/\nruns/\nrequests/\nreporting/\nrun.lock\nrun.lock.recovery\n'},
    {path:'.workflow/project.json',content:JSON.stringify(config,null,2)+'\n'},
    {path:'.workflow/PROJECT_CONTEXT.md',content:`# 프로젝트 컨텍스트\n\n프로젝트: ${config.project.name}\n\n${config.project.context.trim()?config.project.context:'아직 작성되지 않았습니다. 기본 대화 담당이 기존 문서와 대화를 먼저 읽고 목적·범위·현재 상태 중 빠진 필수 내용만 사용자에게 묻습니다.'}\n`}
  ];
  for(const w of config.workflows){
    const base=`.workflow/workflows/${w.id}/`;
    files.push({path:base+'WORKFLOW.md',content:workflowDocument(w,stageOne)});
    files.push({path:base+'COMMON.md',content:`# ${w.name} — 공통 지침\n\n${w.commonInstructions}\n`});
    for(const a of w.agents){
      files.push({path:base+a.id+'.md',content:`# 에이전트 ${a.id}\n\n사용: ${a.enabled?'예':'아니오'}\n맡을 일: ${a.role}\n사용 CLI: ${a.cli}\n웹에 저장한 기본 모델: ${a.model||'미지정 — CLI 기본 모델 유지'}\n모델 적용 순서: 시작할 때 선택한 모델 → 웹 저장값 → 공식 CLI 기본값. 저장된 이름은 계정 지원이나 실제 실행 모델의 확인을 뜻하지 않습니다.\n${stageOne?'파일 수정·명령 실행 권한: 각 CLI의 기존 설정과 승인 절차를 따릅니다.':`자동 작업의 파일 수정 권한: ${a.editMode==='project'?'파일 수정 허용 (project)':'CLI 기존 설정 (configured)'}`}\n\n## 개별 지침\n\n${a.instructions}\n`});
      files.push({path:base+'START-'+a.id+'.md',content:`# 시작 안내 — ${a.id}\n\n당신은 프로젝트 ${config.project.name}의 에이전트 ${a.id}입니다. 현재 역할: ${a.role}. 사용할 CLI: ${a.cli}.\n\n## 지금은 준비 단계입니다\n\n1. 실제 프로젝트의 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md, CONVENTIONS.md가 있으면 읽고 적용되는 지침을 확인하세요. 관련된 하위 지침과 기존 작업 기록도 확인하세요.\n2. .workflow/PROJECT_CONTEXT.md, ${base}WORKFLOW.md, ${base}COMMON.md, ${base}${a.id}.md를 읽으세요. 다른 담당의 개별 지침을 자기 수행 규칙으로 적용하지 마세요.\n3. ${stageOne?'파일과 Git 상태를 읽기만 하여 기존 작업 기록과 현재 상태를 비교하세요. 이전 작업을 자동 재개하지 마세요. 이 ZIP의 문서 외에 작업 기록이 없다는 이유만으로 신규 프로젝트로 단정하지 말고':'파일과 Git 상태를 읽기만 하여 기록과 현재 상태를 비교하세요. .workflow/runs/에 기록이 있으면 확인하되 실행 중인 작업을 자동 재개하지 마세요. 이 실행기의 기록이 없다는 이유만으로 신규 프로젝트로 단정하지 말고'} 실제 파일·Git·기존 문서로 확인하세요. 확인하지 못한 구현·검증·브랜치 상태를 추정하지 마세요.\n4. ${a.id===w.primaryAgent?'당신은 기본 대화 담당입니다. 실제로 읽은 문서, 컨텍스트 작성 상태, 에이전트 배정, 확인한 진행 상황을 간단히 안내하세요. 아래 프로젝트 설명 확인 절차에 따라 빠진 필수 내용이 있으면 먼저 묻고, 설명이 충분하면 사용자에게 다음 할 일을 물으세요.':'당신은 이번 시작의 기본 대화 담당이 아닙니다. 문서 확인과 자신의 역할을 간단히 안내한 뒤 자신의 작업 요청을 기다리세요. 다음 할 일을 중복 질문하지 마세요.'}\n\n이 첫 요청은 초기 읽기와 안내만 허용합니다. 역할 지침에 구현·검토·검증 절차가 있어도 지금 실행하지 마세요. 구현, 파일 수정, 테스트, 독립 리뷰, 브랜치 생성, 새 작업 번호 발급, 이전 업무 자동 재개, run/resume 호출은 하지 마세요.\n\n## 프로젝트 설명 확인과 이후 답변\n\n${contextOnboardingInstructions(w,a,stageOne)}\n## 이후 사용자가 작업을 요청하면\n\n${handoffInstructions(w)}`});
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
