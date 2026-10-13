import {getLauncherSource} from './launcher-template.mjs';
import {getHandoffRuntimeSource} from './handoff-runtime.mjs';
import {getNativeCodexSource} from './native-codex-template.mjs';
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
  return {schemaVersion:2,...(input.reporting?{reporting:{enabled:input.reporting.enabled===true,projectId:text(input.reporting.projectId),siteUrl:text(input.reporting.siteUrl),...(input.reporting.server?{server:text(input.reporting.server)}:{}),...(input.reporting.connectorId===undefined?{}:{connectorId:text(input.reporting.connectorId)})}}:{}),project:{name:text(input.project?.name),context:text(input.project?.context)},defaultWorkflowId:text(input.defaultWorkflowId),workflows:Array.isArray(input.workflows)?input.workflows.map(w=>({
    id:text(w?.id),name:text(w?.name),description:text(w?.description),commonInstructions:text(w?.commonInstructions),steps:text(w?.steps),primaryAgent:text(w?.primaryAgent),handoff:input.schemaVersion===1?createDisabledHandoff():normalizeHandoff(w?.handoff),agents:Array.isArray(w?.agents)?w.agents.map(a=>({id:text(a?.id),enabled:a?.enabled === true,cli:text(a?.cli),editMode:a?.editMode===undefined?'configured':text(a.editMode),role:text(a?.role),instructions:text(a?.instructions)})):[]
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
    if(config.reporting.connectorId!==undefined&&!/^asdk_app_sites_[a-f0-9]{32}$/.test(config.reporting.connectorId))errors.push('웹 기록 앱의 연결 ID가 올바르지 않습니다.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(config.reporting.projectId))errors.push('웹 기록 프로젝트 ID가 올바르지 않습니다.');
    try { const url=new URL(config.reporting.siteUrl);if(url.origin!==config.reporting.siteUrl||url.username||url.password||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw new Error(); } catch {errors.push('웹 기록 주소는 HTTPS 사이트의 기본 주소여야 합니다.');}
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
      if(!['configured','project'].includes(agent.editMode))errors.push(`${label}: ${agent.id}의 파일 수정 권한 설정이 올바르지 않습니다.`);
      if(agent.role.length>120||agent.instructions.length>100000)errors.push(`${label}: 에이전트 지침 또는 역할이 너무 깁니다.`);
      if(agent.enabled && (!agent.role.trim() || !agent.instructions.trim()))errors.push(`${label}: ${agent.id}의 맡을 일과 지침을 입력해주세요.`);
    }
    errors.push(...validateHandoff(workflow.handoff, workflow.agents).map(error=>`${label}: ${error}`));
  }
  return errors;
}

function packageReadme(config) {
  return `# ${config.project.name} — 작업환경

## 준비

Node.js 20 이상과 선택한 공식 CLI가 설치되어 있고 로그인되어 있어야 합니다. Windows에서는 Windows Terminal(wt.exe)이 필요합니다. Windows 실제 파일 작업·독립 검증 시험에는 공식 Codex 0.163.0-alpha.5를 사용했습니다. 0.162.1은 이 PC의 sandbox 오류로 실패했으며, 전역 설치나 권한을 자동 변경하지 않습니다. 시작 창은 Windows/macOS용이지만 macOS는 실제 실행 미검증입니다. 신뢰할 수 있는 프로젝트에서 사용하고, 기존 .workflow 폴더나 workflow.mjs가 있다면 먼저 백업하고 내용을 비교하세요. 기존 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md는 이 ZIP에 포함하지 않습니다.

## 시작

프로젝트 폴더에 압축을 풀고 명령 하나를 실행하세요.

\`\`\`sh
node workflow.mjs start
\`\`\`

실행 계획만 확인: \`node workflow.mjs start --dry-run\`

시작 방식: ${config.workflows.find(w=>w.id===config.defaultWorkflowId).name}

각 CLI가 프로젝트 문서와 자신의 공통·개별 지침을 읽습니다. 기본 담당은 다음 할 일을 묻고 다른 담당은 대기합니다. CLI 자체의 신뢰·로그인·도구 사용 확인이 나타나면 해당 CLI에서 진행하세요. 시작만으로 구현·테스트·리뷰·브랜치 생성·이전 작업 재개를 하지 않습니다.

Windows에서 자동 인계를 시작할 때 ZIP 실행기 명령의 공식 CLI 승인 요청이 나타날 수 있습니다. 승인한 경우에만 기존 A/B 공식 CLI에 작업을 전달합니다. 기존 권한이나 보안 설정을 자동 변경하지 않으며, 승인이 거부되거나 현재 정책상 불가능하면 멈춥니다. 실제 파일 작업은 각 담당의 기존 권한으로 수행합니다.

## 요청과 자동 인계

사용자가 CLI에 작업을 요청하면, 자동 인계가 활성화된 방식에서는 그 CLI가 요청 파일을 작성하고 ZIP에 포함된 실행 스크립트를 도구로 호출합니다. 실행 스크립트는 설정된 담당에게 단계를 전달합니다. Codex는 시작할 때 연 공식 CLI 대화에 연결되어 실제 작업 진행과 결과를 해당 창에 표시합니다. Claude의 요청별 별도 작업 세션 실행은 지원하지만, 처음 열린 Claude 창에 실제 진행을 연결하는 기능은 아직 검증되지 않았습니다.

실행 중에는 구성된 완료·수정 경로에 따라 다음 담당에게 결과를 전달합니다. 사용자 질문이 생기면 멈추고, 시작한 CLI가 질문을 보여줍니다. 답변 후 같은 실행을 재개합니다. 기본 담당과 단계 담당은 별개이며 A/B의 역할·CLI는 고정되지 않습니다. 단계 제한 시간과 최대 단계 실행 횟수에 도달하거나 CLI 오류가 나면 성공으로 처리하지 않고 중지합니다. 실행 횟수에는 첫 호출과 질문·실패 뒤의 재시도도 포함됩니다. 실제 CLI 호출은 해당 계정의 사용량을 소비합니다.

자동 작업의 파일 수정 권한은 에이전트별로 설정합니다. 기본값 configured는 CLI 기존 설정을 유지합니다. Claude의 project는 acceptEdits를 사용합니다. 현재 native Codex는 한 단계만 권한을 변경한 뒤 원래 대화 정책으로 복원할 공식 경로가 없어 project를 명시적으로 거부합니다. Codex는 configured를 선택하고 필요한 권한을 공식 CLI에서 설정하세요. 실행기는 승인·네트워크 정책을 우회하지 않습니다.

자동 인계를 끈 방식의 설명은 지침으로 보존되며, 설명을 해석하여 임의의 실행 단계를 만들지 않습니다. 기존 v1 구성은 원문을 보존하고 자동 인계가 꺼진 상태로 변환됩니다. 자동 실행하려면 웹에서 단계를 명시적으로 설정하세요.

## 이번 구현의 범위

ZIP 안의 작업 실행 스크립트는 요청을 처리하는 동안만 실행됩니다. 별도 설치하는 로컬 연결 앱이나 상주 서비스는 없습니다. Codex 자체의 공식 app-server와 CLI 창을 사용하며, 각 CLI의 로그인·권한 정책을 유지합니다. 자동 인계의 실제 CLI·계정·OS별 연결 검증 상태는 제품의 검증 기록을 확인하세요.

## 웹 작업 기록

${config.reporting?.enabled ? `이 ZIP은 ${config.reporting.siteUrl}의 프로젝트 기록 공간에 연결됩니다. 웹에서 작업 기록을 열면 같은 실행의 A/B 진행·인계·질문·결과를 확인할 수 있습니다. 최초 사용 시 Codex의 Plugins → Personal → Created by you에서 Workflow Studio를 Install/Connect 하세요. 이 연결은 사이트의 공식 관리형 MCP를 사용합니다. 연결되지 않았거나 기록 전송이 실패하면 실행기가 원인을 알리며, 로컬 기록을 웹에 저장한 것으로 보고하지 않습니다.` : '이 구성에는 웹 기록 연결 정보가 없습니다. 배포된 웹에서 ZIP을 다시 내려받으면 해당 프로젝트의 웹 기록 공간이 설정됩니다.'}

웹으로 보내는 대상은 공개 진행 메시지와 결과·검증 근거이며 비공개 내부 추론은 포함하지 않습니다. ZIP에는 웹 계정 토큰이나 서비스 비밀키를 넣지 않습니다.

## 파일과 기록

- .workflow/project.json: 작업 방식, 공통·개별 지침, CLI 배정과 실행 단계
- .workflow/PROJECT_CONTEXT.md: 웹에서 작성한 프로젝트 컨텍스트
- .workflow/workflows/: 방식별 지침과 시작 안내
- .workflow/lib/: 요청별 실행 코드와 공유 설정 검증 코드
- .workflow/runtime/, .workflow/runs/, .workflow/requests/, .workflow/run.lock, .workflow/run.lock.recovery: 로컬 실행·요청 기록과 잠금 파일. 생성된 .gitignore에서 제외합니다.

다른 방식으로 새로 시작하려면 웹에서 해당 방식을 선택해 ZIP을 만들거나 project.json의 defaultWorkflowId를 저장된 방식 ID로 바꾸세요. 실행 중인 작업이 있을 때 설정이나 실행 파일을 덮어쓰지 말고 먼저 상태를 확인하세요. 인계 중에는 다른 CLI에서 같은 파일을 동시에 수정하지 마세요. ZIP 생성·압축 해제 자체가 Git 저장소를 만들거나 병합·push·배포를 수행하지는 않습니다.
`;
}

function handoffInstructions(workflow) {
  if (!workflow.handoff.enabled) return '이 작업 방식은 자동 인계가 꺼져 있습니다. 사용자가 요청하면 개별 지침에 따라 작업하되, 자유 설명에서 실행 그래프를 추론하거나 run 명령을 호출하지 마세요. 웹에서 실행 단계를 설정한 뒤 새 구성으로 시작할 수 있습니다.\n';
  return `이 안내는 처음 열린 대화형 CLI를 위한 것입니다. 요청별 작업 세션은 자신의 단계만 처리하며 run/resume을 재귀 호출하지 않습니다.

1. 사용자가 구체적인 작업을 요청한 뒤에만 진행합니다. 범위가 불명확하면 먼저 질문하세요. 요청 접수만으로 사용자 대신 병합·push·배포 권한을 추가하지 마세요.
2. 수락한 요청과 필요한 문맥을 .workflow/requests/<unique>.md에 UTF-8로 기록하세요. 기존 파일을 덮어쓰지 않도록 고유한 이름을 만들고, 요청 내용을 셸 명령 인자로 직접 넣지 마세요.
3. 실행 전에 기존 실행 상태와 기록을 확인하세요. 진행 중인 동일 요청이 없다면 다음 명령을 자신의 터미널 도구로 호출하세요. 사용자에게 이 명령을 복사해 실행하도록 맡기지 마세요. CLI 고유의 도구 승인·권한 확인은 따릅니다.

\`\`\`sh
node workflow.mjs run --request-file .workflow/requests/<unique>.md --workflow ${workflow.id} --detach
\`\`\`

Codex에서 run/resume/sync 실행기는 기존 공식 CLI의 로컬 제어 소켓에 연결해야 합니다. Windows 격리 실행에서는 이 소켓 접근이 거부될 수 있으므로, 이 실행기 명령 하나에 대해 CLI가 제공하는 공식 승인 요청을 사용하세요. exec_command가 sandbox_permissions를 지원하고 현재 정책이 승인 요청을 허용한다면 require_escalated와 구체적인 사유를 지정하세요. 사유는 “설정한 A/B 공식 CLI에 작업을 인계하기 위해 ZIP 실행기가 프로젝트의 공식 Codex 소켓에 연결합니다”입니다. 사용자의 승인 또는 기존 허용 규칙이 확인된 경우에만 실행하세요. 정책이 승인을 허용하지 않거나 사용자가 거부하면 멈춰 설명하세요. sandbox·승인 정책, 소켓 ACL, 보안 설정을 변경하거나 다른 도구로 권한 거부를 우회하지 마세요. 파일 작성·테스트 등 실제 단계 작업은 각 CLI의 기존 configured 권한을 그대로 사용합니다.

4. 실행 ID와 시작 확인을 받으면 사용자에게 접수 사실을 짧게 알리고 현재 대화 턴을 즉시 끝내세요. 같은 대화에서 실행 완료를 기다리거나 status를 반복 조회하면 다음 단계가 들어올 수 없습니다. 이후 실행기가 담당 대화에 실제 단계 요청을 전달합니다. 도구가 시간 초과되거나 출력이 불명확해도 같은 요청으로 새 run을 만들지 말고 \`node workflow.mjs status <RUNID>\`로 한 번 확인하세요.
5. needs_input으로 멈추면 해당 질문을 사용자에게 전달하고 답변을 기다리세요. 답변을 고유한 파일에 기록한 뒤 \`node workflow.mjs resume <RUNID> --answer-file .workflow/requests/<answer-unique>.md --detach\`를 실행하고 현재 턴을 끝내세요. 답변 없이 임의 재개하지 마세요.
6. 실패한 실행의 재시도는 사용자가 재시도를 명시적으로 요청한 뒤 \`node workflow.mjs resume <RUNID> --retry --detach\`로 수행하고 현재 턴을 끝내세요. 실패·제한 도달을 완료로 보고하거나 별도 run으로 반복 제한을 우회하지 마세요.

접수하는 대화 턴에서 직접 같은 구현을 병행하지 마세요. 실행기가 전달한 단계에서는 자기 단계만 수행하고 run/resume을 재귀 호출하지 않습니다. Codex의 실제 작업은 시작한 공식 CLI 대화에 연결됩니다. 웹 기록 연결이 설정되어 있으면 실행기가 공개 진행과 결과를 전송합니다. 기록 전송 실패와 실제 작업 실패를 구분해 사용자에게 알려주세요.
`;
}

function workflowDocument(workflow) {
  const handoff = workflow.handoff;
  const stageLines = handoff.stages.map(stage=>`- ${stage.id} (${stage.name}): ${stage.agent} 담당 / 완료 → ${stage.done} / 수정 필요 → ${stage.revise}\n  단계 지침: ${stage.instructions}`).join('\n');
  return `# ${workflow.name}\n\n${workflow.description}\n\n## 작업 방식 설명\n\n${workflow.steps}\n\n## 배정\n\n${workflow.agents.map(agent=>`- ${agent.id}: ${agent.enabled?'사용':'비활성'} / ${agent.cli} / ${agent.role}`).join('\n')}\n\n기본 대화 담당: ${workflow.primaryAgent}\n\nA/B는 식별자이며 역할은 배정과 개별 지침을 따릅니다. 역할·CLI에서 실행 순서를 추정하지 않습니다.\n\n## 명시적 자동 인계 설정\n\n사용: ${handoff.enabled?'예':'아니오'}\n시작 단계: ${handoff.entryStageId || '미설정'}\n최대 단계 실행 횟수(첫 호출·재시도 포함): ${handoff.maxTransitions}\n단계 제한 시간: ${handoff.stageTimeoutSeconds}초\n\n${stageLines || '실행 단계가 설정되지 않았습니다.'}\n\n$finish는 실행 완료, $pause는 대기를 뜻합니다. 사용자 질문(needs_input)은 항상 멈추고 답변을 기다립니다. 자유 설명과 실행 그래프가 다르면 실행은 project.json의 명시적 설정을 따르므로 웹에서 둘을 함께 확인하세요.\n\nCodex 단계는 시작한 공식 CLI 대화에 연결합니다. 각 담당은 자기 단계와 전달받은 인계만 수행합니다. Claude의 별도 작업 세션과 초기 창 연결 상태는 검증 기록을 확인하세요.\n`;
}

export function buildPackageFiles(input) {
  const errors=validateConfig(input);if(errors.length)throw new Error(errors.join('\n'));
  const config=normalizeConfig(input);
  const files=[
    {path:'README-workflow.md',content:packageReadme(config)},
    {path:'workflow.mjs',content:getLauncherSource()},
    {path:'.workflow/lib/model.mjs',content:getHandoffModelSource()},
    {path:'.workflow/lib/handoff.mjs',content:getHandoffRuntimeSource()},
    {path:'.workflow/lib/native-codex.mjs',content:getNativeCodexSource()},
    {path:'.workflow/lib/reporter.mjs',content:getReporterSource()},
    {path:'.workflow/.gitignore',content:'runtime/\nruns/\nrequests/\nreporting/\nrun.lock\nrun.lock.recovery\n'},
    {path:'.workflow/project.json',content:JSON.stringify(config,null,2)+'\n'},
    {path:'.workflow/PROJECT_CONTEXT.md',content:`# 프로젝트 컨텍스트\n\n프로젝트: ${config.project.name}\n\n${config.project.context || '아직 작성되지 않았습니다. 기본 대화 담당이 사용자와 목적·범위부터 정리합니다.'}\n`}
  ];
  for(const w of config.workflows){
    const base=`.workflow/workflows/${w.id}/`;
    files.push({path:base+'WORKFLOW.md',content:workflowDocument(w)});
    files.push({path:base+'COMMON.md',content:`# ${w.name} — 공통 지침\n\n${w.commonInstructions}\n`});
    for(const a of w.agents){
      files.push({path:base+a.id+'.md',content:`# 에이전트 ${a.id}\n\n사용: ${a.enabled?'예':'아니오'}\n맡을 일: ${a.role}\n사용 CLI: ${a.cli}\n자동 작업의 파일 수정 권한: ${a.editMode==='project'?'파일 수정 허용 (project)':'CLI 기존 설정 (configured)'}\n\n## 개별 지침\n\n${a.instructions}\n`});
      files.push({path:base+'START-'+a.id+'.md',content:`# 시작 안내 — ${a.id}\n\n당신은 프로젝트 ${config.project.name}의 에이전트 ${a.id}입니다. 현재 역할: ${a.role}. 사용할 CLI: ${a.cli}.\n\n## 지금은 준비 단계입니다\n\n1. 실제 프로젝트의 AGENTS.md, CLAUDE.md, PROJECT_CONTEXT.md, CONVENTIONS.md가 있으면 읽고 적용되는 지침을 확인하세요. 관련된 하위 지침과 기존 작업 기록도 확인하세요.\n2. .workflow/PROJECT_CONTEXT.md, ${base}WORKFLOW.md, ${base}COMMON.md, ${base}${a.id}.md를 읽으세요. 다른 담당의 개별 지침을 자기 수행 규칙으로 적용하지 마세요.\n3. 파일과 Git 상태를 읽기만 하여 기록과 현재 상태를 비교하세요. .workflow/runs/에 기록이 있으면 확인하되 실행 중인 작업을 자동 재개하지 마세요. 기록이 없으면 처음 시작한 프로젝트로 안내하고, 확인하지 못한 구현·검증·브랜치 상태를 추정하지 마세요.\n4. ${a.id===w.primaryAgent?'당신은 기본 대화 담당입니다. 실제로 읽은 문서, 컨텍스트 작성 상태, 에이전트 배정, 확인한 진행 상황을 간단히 안내하고 사용자에게 다음 할 일을 물으세요.':'당신은 이번 시작의 기본 대화 담당이 아닙니다. 문서 확인과 자신의 역할을 간단히 안내한 뒤 자신의 작업 요청을 기다리세요. 다음 할 일을 중복 질문하지 마세요.'}\n\n이 첫 요청은 초기 읽기와 안내만 허용합니다. 역할 지침에 구현·검토·검증 절차가 있어도 지금 실행하지 마세요. 구현, 파일 수정, 테스트, 독립 리뷰, 브랜치 생성, 새 작업 번호 발급, 이전 업무 자동 재개, run/resume 호출은 하지 마세요.\n\n## 이후 사용자가 작업을 요청하면\n\n${handoffInstructions(w)}`});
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
