/** Shared, transport-independent handoff configuration. User prose is never executable code. */
function freezeTree(value) {
  Object.freeze(value);
  for (const child of Object.values(value)) if (child && typeof child === 'object' && !Object.isFrozen(child)) freezeTree(child);
  return value;
}

export const RESULT_SCHEMA = freezeTree({
  type: 'object',
  additionalProperties: false,
  required: ['status', 'summary', 'handoff', 'evidence', 'question'],
  properties: {
    status: {type: 'string', enum: ['done', 'revise', 'needs_input']},
    summary: {type: 'string', minLength: 1},
    handoff: {type: 'string'},
    evidence: {type: 'array', items: {type: 'string'}},
    question: {type: 'string'}
  }
});

export function createDisabledHandoff() {
  return {enabled: false, entryStageId: '', maxTransitions: 12, stageTimeoutSeconds: 900, stages: []};
}

export function normalizeHandoff(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('자동 인계 설정 객체가 필요합니다.');
  const text = value => {
    if (typeof value !== 'string') throw new Error('자동 인계의 단계 ID·이름·담당·지침·대상은 문자열이어야 합니다.');
    return value;
  };
  return {
    enabled: raw.enabled,
    entryStageId: text(raw.entryStageId),
    maxTransitions: raw.maxTransitions,
    stageTimeoutSeconds: raw.stageTimeoutSeconds,
    stages: Array.isArray(raw.stages) ? raw.stages.map(stage => ({
      id: text(stage?.id), name: text(stage?.name), agent: text(stage?.agent),
      instructions: text(stage?.instructions), done: text(stage?.done), revise: text(stage?.revise)
    })) : null
  };
}

export function validateHandoff(input, agents) {
  let handoff;
  try { handoff = normalizeHandoff(input); } catch (error) { return [error.message]; }
  const errors = [];
  if (Array.isArray(agents)) for (const agent of agents) if (agent?.editMode !== undefined && !['configured', 'project'].includes(agent.editMode)) errors.push(`${agent?.id || '에이전트'}: 파일 수정 권한 설정이 올바르지 않습니다.`);
  if (typeof handoff.enabled !== 'boolean') errors.push('자동 인계 사용 여부는 true 또는 false여야 합니다.');
  if (!Number.isInteger(handoff.maxTransitions) || handoff.maxTransitions < 1 || handoff.maxTransitions > 50) errors.push('최대 단계 실행 횟수는 1~50 사이의 정수여야 합니다.');
  if (!Number.isInteger(handoff.stageTimeoutSeconds) || handoff.stageTimeoutSeconds < 30 || handoff.stageTimeoutSeconds > 3600) errors.push('단계 제한 시간은 30~3,600초 사이의 정수여야 합니다.');
  if (!Array.isArray(handoff.stages) || handoff.stages.length > 20 || (handoff.enabled && !handoff.stages.length)) {
    errors.push('자동 인계 단계는 최대 20개이며, 사용할 때는 한 개 이상 필요합니다.');
    if (!Array.isArray(handoff.stages)) return errors;
  }
  const ids = new Set();
  for (const stage of handoff.stages) {
    const label = stage.name || stage.id || '이름 없는 단계';
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(stage.id) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stage.id) || ids.has(stage.id)) errors.push(`${label}: 단계 ID가 올바르지 않거나 중복되었습니다.`);
    ids.add(stage.id);
    if ((handoff.enabled && !stage.name.trim()) || stage.name.length > 100) errors.push(`${label}: 사용할 단계 이름은 1~100자로 입력해주세요.`);
    if ((handoff.enabled && !stage.instructions.trim()) || stage.instructions.length > 100000) errors.push(`${label}: 사용할 단계 지침은 1~100,000자로 입력해주세요.`);
    if (!['A', 'B'].includes(stage.agent) || !Array.isArray(agents) || !agents.some(agent => agent?.id === stage.agent)) errors.push(`${label}: A 또는 B 담당을 선택해주세요.`);
    else if (handoff.enabled && !agents.some(agent => agent?.id === stage.agent && agent.enabled === true)) errors.push(`${label}: ${stage.agent} 담당이 비활성 상태입니다.`);
  }
  if (handoff.entryStageId && !/^[a-z][a-z0-9-]{0,63}$/.test(handoff.entryStageId)) errors.push('자동 인계 시작 단계 ID 형식이 올바르지 않습니다.');
  if (handoff.enabled && !ids.has(handoff.entryStageId)) errors.push('자동 인계를 시작할 단계를 선택해주세요.');
  for (const stage of handoff.stages) {
    for (const target of [stage.done, stage.revise]) if (target && !['$finish', '$pause'].includes(target) && !/^[a-z][a-z0-9-]{0,63}$/.test(target)) errors.push(`${stage.name || stage.id}: 대상 단계 ID 형식이 올바르지 않습니다.`);
    if (handoff.enabled && stage.done !== '$finish' && !ids.has(stage.done)) errors.push(`${stage.name || stage.id}: 완료 후 대상 단계가 없습니다.`);
    if (handoff.enabled && stage.revise !== '$pause' && !ids.has(stage.revise)) errors.push(`${stage.name || stage.id}: 수정 필요 시 대상 단계가 없습니다.`);
  }
  return errors;
}

export function createHandoffPreset(kind = 'review') {
  const handoff = {...createDisabledHandoff(), enabled: true};
  if (kind === 'review') {
    handoff.entryStageId = 'build';
    handoff.stages = [
      {id: 'build', name: '구현과 자체 검증', agent: 'A', instructions: '사용자 요청과 기존 작업 기록을 확인하고 구현·자체 검증하세요. 수정 요청이 전달됐다면 같은 작업에서 해결하고 변경 내용과 검증 근거를 다음 담당에게 전달하세요.', done: 'review', revise: '$pause'},
      {id: 'review', name: '독립 리뷰', agent: 'B', instructions: '실제 변경 사항과 요구사항을 독립적으로 확인하세요. 통과하면 done, 수정이 필요하면 revise를 반환하고 재현 가능한 근거와 수정 요청을 handoff에 남기세요.', done: '$finish', revise: 'build'}
    ];
  } else if (kind === 'design') {
    handoff.entryStageId = 'design';
    handoff.stages = [
      {id: 'design', name: '요구 분석과 설계', agent: 'A', instructions: '요구사항·제약과 프로젝트 문서를 확인하여 구현에 필요한 설계와 완료 조건을 작성하세요. 전달된 설계 수정 요청이 있으면 반영하세요.', done: 'implement', revise: '$pause'},
      {id: 'implement', name: '구현과 검증', agent: 'B', instructions: '설계와 실제 코드를 확인한 뒤 구현하고 검증하세요. 설계 수정이 필요하면 revise와 구체적인 수정 요청을 반환하세요.', done: '$finish', revise: 'design'}
    ];
  } else if (kind === 'solo') {
    handoff.entryStageId = 'work';
    handoff.stages = [{id: 'work', name: '단독 작업과 검증', agent: 'B', instructions: '사용자 요청과 완료 조건에 따라 작업하고 검증 결과를 기록하세요. 사용자 결정이 필요하면 needs_input과 질문을 반환하세요.', done: '$finish', revise: '$pause'}];
  } else throw new Error('지원하지 않는 자동 인계 예시입니다.');
  return handoff;
}

/** Bundle only fixed source and constants; user settings remain in project.json. */
export function getHandoffModelSource() {
  return '// Generated shared handoff model.\n' + freezeTree.toString() + '\n' +
    'export const RESULT_SCHEMA = freezeTree(' + JSON.stringify(RESULT_SCHEMA, null, 2) + ');\n\n' +
    [createDisabledHandoff, normalizeHandoff, validateHandoff, createHandoffPreset].map(fn => 'export ' + fn.toString()).join('\n\n') + '\n';
}
