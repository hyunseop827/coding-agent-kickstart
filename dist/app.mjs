import {createDefaults, normalizeConfig, validateConfig, buildPackageFiles, createZip} from './package.mjs';

const KEY = 'workflow-studio.config.v1';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const copy = value => JSON.parse(JSON.stringify(value));
const cliName = value => value === 'claude' ? 'Claude Code' : 'Codex';
let config = createDefaults();
let storageError = false;
let loadError = false;
try {
  const stored = localStorage.getItem(KEY);
  if (stored) {
    const candidate = normalizeConfig(JSON.parse(stored));
    if (!candidate.workflows.length || candidate.workflows.some(w => w.agents.length !== 2)) throw new Error('Invalid saved structure');
    config = candidate;
  }
} catch { config = createDefaults(); loadError = true; }
let activeId = config.defaultWorkflowId;
let currentTab = 'workflow';
let toastTimer;
let importTarget;
let packageFiles = [];

function active() { return config.workflows.find(item => item.id === activeId) || config.workflows[0]; }
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3800);
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(config));
    storageError = false;
    $('#save-state').textContent = '✓ 이 브라우저에 저장됨';
  } catch {
    storageError = true;
    $('#save-state').textContent = '저장 공간 부족 · 구성 백업 필요';
  }
}
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function setTab(tab) {
  currentTab = tab;
  for (const item of ['workflow', 'agents']) {
    $(`#tab-${item}`).setAttribute('aria-selected', String(item === tab));
    $(`#tab-${item}`).tabIndex = item === tab ? 0 : -1;
    $(`#${item}-pane`).hidden = item !== tab;
  }
}
function renderLibrary() {
  const list = $('#workflow-list');
  list.replaceChildren();
  $('#workflow-count').textContent = config.workflows.length;
  for (const workflow of config.workflows) {
    const button = node('button', `workflow-item${workflow.id === activeId ? ' active' : ''}`);
    button.dataset.workflowId = workflow.id;
    button.setAttribute('aria-current', workflow.id === activeId ? 'true' : 'false');
    button.title = workflow.name || '이름 없는 작업 방식';
    button.append(node('span', 'workflow-glyph', workflow.agents.filter(a => a.enabled).length > 1 ? '↔' : '◉'));
    const text = node('span', 'workflow-item-text');
    text.append(node('strong', '', workflow.name || '이름 없는 작업 방식'));
    text.append(node('small', '', `${workflow.agents.filter(a => a.enabled).map(a => a.id).join(' + ')}${workflow.id === config.defaultWorkflowId ? ' · 시작 구성' : ' · 저장된 방식'}`));
    button.append(text);
    if (workflow.id === activeId) button.append(node('span', 'selected-dot'));
    list.append(button);
  }
  $('#delete-workflow').disabled = config.workflows.length <= 1;
}
function makeField(title, control) {
  const label = node('label', 'field', title);
  label.append(control);
  return label;
}
function renderAgents() {
  const workflow = active();
  const holder = $('#agent-editors');
  holder.replaceChildren();
  for (const agent of workflow.agents) {
    const card = node('section', `agent-card${agent.enabled ? '' : ' disabled'}`);
    const header = node('div', 'agent-card-header');
    const identity = node('div', 'agent-identity');
    identity.append(node('span', `agent-avatar ${agent.id === 'B' ? 'b' : ''}`, agent.id), node('span', '', `에이전트 ${agent.id}`), node('small', '', '역할 자유 설정'));
    const enabled = node('input');
    enabled.type = 'checkbox'; enabled.checked = agent.enabled; enabled.dataset.agentId = agent.id; enabled.dataset.agentField = 'enabled';
    enabled.setAttribute('aria-label', `에이전트 ${agent.id} 사용`);
    const toggle = node('label', 'toggle-label'); toggle.append(enabled, document.createTextNode('사용'));
    header.append(identity, toggle);
    card.append(header);
    const body = node('div', 'agent-card-body');
    const row = node('div', 'agent-form-row');
    const role = node('input'); role.value = agent.role; role.maxLength = 120; role.placeholder = '예: 설계 담당';
    role.dataset.agentId = agent.id; role.dataset.agentField = 'role'; role.disabled = !agent.enabled;
    role.setAttribute('aria-label', `${agent.id} 맡을 일`);
    const cli = node('select'); cli.dataset.agentId = agent.id; cli.dataset.agentField = 'cli'; cli.disabled = !agent.enabled;
    cli.setAttribute('aria-label', `${agent.id} 사용할 CLI`);
    for (const value of ['claude', 'codex']) { const option = node('option', '', cliName(value)); option.value = value; cli.append(option); }
    cli.value = agent.cli;
    row.append(makeField('맡을 일', role), makeField('사용할 CLI', cli)); body.append(row);
    const label = node('label', 'field');
    const title = node('span', 'field-title', `${agent.id}에게 줄 지침`);
    const upload = node('button', 'inline-button', '파일에서 가져오기 ↑'); upload.type = 'button'; upload.dataset.importTarget = agent.id; upload.disabled = !agent.enabled;
    upload.setAttribute('aria-label', `${agent.id} 지침 파일에서 가져오기`);
    title.append(upload);
    const instructions = node('textarea'); instructions.rows = 7; instructions.value = agent.instructions; instructions.placeholder = '이 에이전트가 따라야 할 절차, 읽을 문서, 완료 조건을 적어주세요.';
    instructions.dataset.agentId = agent.id; instructions.dataset.agentField = 'instructions'; instructions.disabled = !agent.enabled;
    instructions.setAttribute('aria-label', `${agent.id}에게 줄 지침`);
    label.append(title, instructions); body.append(label); card.append(body); holder.append(card);
  }
  const primary = $('#primary-agent'); primary.replaceChildren();
  for (const agent of workflow.agents.filter(a => a.enabled)) { const option = node('option', '', `${agent.id} · ${agent.role || '역할 미작성'}`); option.value = agent.id; primary.append(option); }
  primary.value = workflow.primaryAgent;
  $('#agent-count').textContent = workflow.agents.filter(a => a.enabled).length;
}
function renderEditor() {
  const workflow = active();
  $('#project-name').value = config.project.name;
  $('#project-context').value = config.project.context;
  $('#editor-title').textContent = workflow.name || '새 작업 방식';
  for (const input of $$('[data-workflow]', $('#workflow-pane'))) input.value = workflow[input.dataset.workflow] || '';
  renderAgents(); setTab(currentTab);
}
function renderExport() {
  const workflow = active();
  const holder = $('#agent-summary'); holder.replaceChildren();
  for (const agent of workflow.agents.filter(a => a.enabled)) {
    const row = node('div', 'summary-row');
    row.append(node('span', `agent-avatar ${agent.id === 'B' ? 'b' : ''}`, agent.id));
    const role = node('span', 'summary-role', agent.role || '맡을 일을 입력하세요'); role.title = agent.role;
    row.append(role, node('span', 'cli-tag', cliName(agent.cli))); holder.append(row);
  }
  const tree = $('#file-tree'); tree.replaceChildren();
  for (const [name, cls] of [['📁 프로젝트 폴더', ''], ['├─ workflow.mjs', 'root-file'], ['├─ README-workflow.md', ''], ['└─ .workflow/', ''], ['├─ PROJECT_CONTEXT.md', 'indent'], ['├─ project.json', 'indent'], [`└─ workflows/ · ${config.workflows.length}개 방식`, 'indent']]) tree.append(node('div', cls, name));
  let errors;
  try { errors = validateConfig(config); } catch (error) { errors = [error.message]; }
  const box = $('#validation-errors'); box.replaceChildren(); box.hidden = !errors.length;
  if (errors.length) {
    const list = node('ul'); for (const error of errors.slice(0, 4)) list.append(node('li', '', String(error))); box.append(list);
    $('#file-count').textContent = '필수 항목을 확인하세요';
  } else {
    try { packageFiles = buildPackageFiles(config); $('#file-count').textContent = `${packageFiles.length}개 파일`; }
    catch(error) { errors.push(error.message); box.hidden = false; box.textContent = error.message; }
  }
  $('#download-zip').disabled = errors.length > 0;
  $('#preview-package').disabled = errors.length > 0;
}
function render() { renderLibrary(); renderEditor(); renderExport(); }
function update() { save(); renderLibrary(); renderExport(); }
function safeFilename(name) { return (name || 'workflow-project').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/g, '').slice(0, 80) || 'workflow-project'; }
function download(content, name, type) {
  const blob = new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function newId() { return `flow-${crypto.randomUUID().slice(0, 8)}`; }
function addWorkflow(preset) {
  if (config.workflows.length >= 20) { toast('한 구성에는 작업 방식을 최대 20개 담을 수 있어요.'); return; }
  const workflow = {id: newId(), name: '새 작업 방식', description: '', commonInstructions: '기존 프로젝트 문서와 실제 상태를 먼저 확인하세요. 모호한 요구는 사용자에게 질문하세요.', steps: '사용자 요청을 받은 뒤, 지정된 담당과 완료 조건에 따라 작업합니다.', primaryAgent: 'A', agents: [
    {id:'A', enabled:true, cli:'claude', role:'첫 단계 담당', instructions:'사용자 요청을 구체화하고, 이 작업 방식에서 맡은 일을 수행하세요.'},
    {id:'B', enabled:true, cli:'codex', role:'다음 단계 담당', instructions:'자신의 단계가 요청되면 최신 작업 자료를 확인하고 맡은 일을 수행하세요.'}
  ]};
  if (preset === 'review') {
    workflow.name = '구현과 독립 리뷰'; workflow.description = '구현과 리뷰를 나누어 변경 사항을 확인합니다.';
    workflow.agents[0].role = '구현 담당'; workflow.agents[0].instructions = '요구사항과 완료 조건을 정리한 뒤 구현하고 자체 검증하세요. 변경 내용과 검증 근거를 기록해 리뷰 담당에게 전달하세요.';
    workflow.agents[1].role = '독립 리뷰 담당'; workflow.agents[1].instructions = '구현 담당의 결과와 실제 변경 내용을 독립적으로 확인하세요. 재현 가능한 문제와 확인 근거를 남기고, 수정 후 다시 확인하세요.';
    workflow.steps = 'A 구현·자체 검증 → B 독립 리뷰 → 문제가 있으면 A 수정 → B 재검토 → 완료 보고';
  } else if (preset === 'design') {
    workflow.name = '설계에서 구현까지'; workflow.description = '먼저 설계를 구체화하고, 다른 담당이 구현합니다.';
    workflow.agents[0].role = '설계 담당'; workflow.agents[0].instructions = '목표와 제약을 확인하고 구현에 필요한 설계 및 완료 조건을 문서로 정리하세요.';
    workflow.agents[1].role = '구현 담당'; workflow.agents[1].instructions = '설계 자료와 실제 코드를 확인한 뒤 구현하세요. 설계와 다른 판단이 필요하면 사용자에게 질문하고, 결과를 검증해 기록하세요.';
    workflow.steps = 'A 요구사항 확인·설계 → B 구현·자체 검증 → 완료 보고';
  } else if (preset === 'solo') {
    workflow.name = '혼자 집중하는 작업'; workflow.description = 'B 한 명이 필요한 작업을 끝까지 담당합니다.';
    workflow.primaryAgent = 'B'; workflow.agents[0].enabled = false;
    workflow.agents[1].role = '단독 작업 담당'; workflow.agents[1].instructions = '사용자와 범위를 정리한 뒤 작업을 수행하고 검증 결과를 보고하세요. 이 방식에는 별도 리뷰 담당이 없습니다.';
    workflow.steps = 'B 요청 확인 → B 작업·자체 검증 → 완료 보고';
  }
  config.workflows.push(workflow); activeId = workflow.id; config.defaultWorkflowId = activeId; currentTab = 'workflow'; save(); render();
  $('#workflow-name').focus(); $('#workflow-name').select();
}

document.addEventListener('input', event => {
  const input = event.target;
  if (input.dataset.project) { config.project[input.dataset.project] = input.value; update(); }
  else if (input.dataset.workflow && input.tagName !== 'SELECT') {
    active()[input.dataset.workflow] = input.value;
    $('#editor-title').textContent = active().name || '새 작업 방식'; update();
  } else if (input.dataset.agentField && input.type !== 'checkbox' && input.tagName !== 'SELECT') {
    const agent = active().agents.find(a => a.id === input.dataset.agentId); agent[input.dataset.agentField] = input.value; update();
    if (input.dataset.agentField === 'role') { const option = [...$('#primary-agent').options].find(o => o.value === agent.id); if (option) option.textContent = `${agent.id} · ${agent.role || '역할 미작성'}`; }
  }
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.dataset.agentField && (input.type === 'checkbox' || input.tagName === 'SELECT')) {
    const agent = active().agents.find(a => a.id === input.dataset.agentId);
    if (input.type === 'checkbox') {
      if (!input.checked && active().agents.filter(a => a.enabled).length === 1) { input.checked = true; toast('적어도 한 명의 에이전트가 필요해요.'); return; }
      agent.enabled = input.checked;
      if (!active().agents.find(a => a.id === active().primaryAgent && a.enabled)) active().primaryAgent = active().agents.find(a => a.enabled).id;
      renderAgents();
    } else agent[input.dataset.agentField] = input.value;
    update();
  } else if (input.id === 'primary-agent') { active().primaryAgent = input.value; update(); }
});
document.addEventListener('click', event => {
  const target = event.target.closest('button'); if (!target) return;
  if (target.dataset.workflowId) { activeId = target.dataset.workflowId; config.defaultWorkflowId = activeId; save(); render(); }
  if (target.dataset.tab) setTab(target.dataset.tab);
  if (target.dataset.preset) addWorkflow(target.dataset.preset);
  if (target.dataset.closeDialog) $(`#${target.dataset.closeDialog}`).close();
  if (target.dataset.importTarget) { importTarget = {workflowId:activeId, target:target.dataset.importTarget}; $('#instruction-file').click(); }
});
$('.tabs').addEventListener('keydown', event => {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault(); setTab(currentTab === 'workflow' ? 'agents' : 'workflow'); $(`#tab-${currentTab}`).focus();
});
$('#next-agents').addEventListener('click', () => { setTab('agents'); $('#tab-agents').focus(); });
$('#add-workflow').addEventListener('click', () => addWorkflow());
$('#duplicate-workflow').addEventListener('click', () => {
  if (config.workflows.length >= 20) { toast('작업 방식은 최대 20개까지 저장할 수 있어요.'); return; }
  const duplicate = copy(active()); duplicate.id = newId(); duplicate.name = `${duplicate.name.slice(0, 95)} 복사`;
  config.workflows.push(duplicate); activeId = duplicate.id; config.defaultWorkflowId = activeId; save(); render(); toast('작업 방식을 복제했어요.');
});
$('#delete-workflow').addEventListener('click', () => {
  if (config.workflows.length < 2) return;
  if (!confirm(`‘${active().name}’ 작업 방식을 삭제할까요?`)) return;
  config.workflows = config.workflows.filter(w => w.id !== activeId); activeId = config.workflows[0].id; config.defaultWorkflowId = activeId; save(); render();
});
$('#download-zip').addEventListener('click', () => {
  try {
    const errors = validateConfig(config); if (errors.length) { renderExport(); return; }
    const zip = createZip(buildPackageFiles(config));
    download(zip, `${safeFilename(config.project.name)}-workflow.zip`, 'application/zip');
    toast('ZIP을 다운로드했어요. 압축을 풀고 시작 명령을 실행하세요.');
  } catch(error) { toast(`ZIP 생성 실패: ${error.message}`); }
});
$('#export-config').addEventListener('click', () => download(JSON.stringify(config, null, 2), `${safeFilename(config.project.name)}-config.json`, 'application/json'));
$('#import-config').addEventListener('click', () => $('#config-file').click());
$('#config-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('구성 파일은 2MB 이하로 선택해주세요.');
    const raw = JSON.parse(await file.text());
    const errors = validateConfig(raw); if (errors.length) throw new Error(errors[0]);
    config = normalizeConfig(raw); activeId = config.defaultWorkflowId; save(); render(); toast('구성을 불러왔어요.');
  } catch(error) { toast(`불러올 수 없어요: ${error.message}`); }
  event.target.value = '';
});
$('#instruction-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file || !importTarget) return;
  try {
    if (file.size > 100 * 1024) throw new Error('지침 파일은 100KB 이하로 선택해주세요.');
    const text = await file.text();
    const workflow = config.workflows.find(w => w.id === importTarget.workflowId); if (!workflow) return;
    if (importTarget.target === 'common') workflow.commonInstructions = text;
    else workflow.agents.find(a => a.id === importTarget.target).instructions = text;
    save(); render(); toast(`${file.name} 내용을 지침에 불러왔어요.`);
  } catch(error) { toast(error.message); }
  event.target.value = '';
});
$('#copy-command').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText('node workflow.mjs start'); toast('시작 명령을 복사했어요.'); }
  catch { toast('시작 명령: node workflow.mjs start'); }
});
$('#guide-button').addEventListener('click', () => $('#guide-dialog').showModal());
$('#preview-package').addEventListener('click', () => {
  try { packageFiles = buildPackageFiles(config); }
  catch(error) { toast(error.message); return; }
  const list = $('#preview-files'); list.replaceChildren();
  function show(index) {
    const file = packageFiles[index]; $('#preview-filename').textContent = file.path; $('#preview-text').textContent = file.content;
    $$('.preview-file', list).forEach((button, i) => button.classList.toggle('active', i === index));
  }
  packageFiles.forEach((file, index) => { const button = node('button', 'preview-file', file.path); button.addEventListener('click', () => show(index)); list.append(button); });
  show(0); $('#preview-dialog').showModal();
});
render();
if (loadError) toast('저장된 구성을 읽지 못했어요. 예시 구성으로 열었어요.');
if (storageError) toast('브라우저 저장이 불가능해요. 구성 백업을 사용하세요.');
