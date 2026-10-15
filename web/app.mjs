import {validateConfig, buildPackageFiles, listPackagePaths, createZip} from './package.mjs';
import {createBuilderDefaults, createBlankWorkflow, restoreBuilderConfig} from './builder-state.mjs';
import {initializeRecords, ensureReportingProject} from './records.mjs';
import {configurationForDownload, configurationForBackup} from './export-config.mjs';
import {WEB_RECORDS_AVAILABLE, AUTO_HANDOFF_AVAILABLE} from './features.mjs';

const KEY = 'workflow-studio.config.v2';
const LEGACY_KEY = 'workflow-studio.config.v1';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const copy = value => JSON.parse(JSON.stringify(value));
const cliName = value => value === 'claude' ? 'Claude Code' : 'Codex';
let config = createBuilderDefaults();
let storageError = false;
let loadError = false;
let migrated = false;
try {
  const stored = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
  if (stored) {
    const raw = JSON.parse(stored);
    const candidate = restoreBuilderConfig(raw);
    if (!candidate.workflows.length || candidate.workflows.some(w => w.agents.length !== 2)) throw new Error('Invalid saved structure');
    config = candidate;
    migrated = raw.schemaVersion === 1;
  }
} catch { config = createBuilderDefaults(); loadError = true; }
let activeId = config.defaultWorkflowId;
let sourceMode = 'custom';
let showValidation = false;
let toastTimer;
let importTarget;
let packageFiles = [];
let shownErrors = '';
let webRecordsSelected=false,records;
// Stage 1 ignores an opt-in stored by an earlier version of this page (features.mjs).
if(WEB_RECORDS_AVAILABLE)try{webRecordsSelected=localStorage.getItem('workflow-studio.web-records-optin')==='true';}catch{}
// The ZIP and preview follow the stage switches; the backup keeps the user's own
// automatic handoff settings even while that editor is hidden (features.mjs).
const downloadConfig=()=>configurationForDownload(config,{includeWebRecords:webRecordsSelected});
const backupConfig=()=>configurationForBackup(config,{includeWebRecords:webRecordsSelected});

function active() { return config.workflows.find(item => item.id === activeId) || config.workflows[0]; }
function toast(message, duration = 3800) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, duration);
}
// #save-state is a live region: rewriting the same text on every keystroke would make screen
// readers announce it again each time.
function setStatus(element, text) { if (element.textContent !== text) element.textContent = text; }
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(config));
    storageError = false;
    setStatus($('#save-state'), '이 브라우저에 저장됨');
  } catch {
    storageError = true;
    setStatus($('#save-state'), '저장 공간 부족 · 구성 백업 필요');
  }
}
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function renderLibrary() {
  const list = $('#workflow-list'); list.replaceChildren();
  $('#workflow-count').textContent = config.workflows.length;
  for (const workflow of config.workflows) {
    const option = node('option', '', workflow.name || '이름 없는 작업 방식'); option.value = workflow.id; list.append(option);
  }
  list.value = activeId; $('#delete-workflow').disabled = config.workflows.length <= 1;
}
function setSourceMode(mode) {
  sourceMode = mode; const custom = mode === 'custom';
  $('#custom-workflow-fields').hidden = !custom; $('#preset-empty').hidden = custom;
  $('#workflow-pane').hidden = !custom; $('#preset-instructions-note').hidden = custom; renderExport();
}

function makeField(title, control) {
  const label = node('label', 'field', title);
  label.append(control);
  return label;
}
function renderAgents() {
  const workflow = active(), holder = $('#agent-editors');
  const open = new Set($$('details[open]', holder).map(item=>item.id)); holder.replaceChildren();
  for (const agent of workflow.agents) {
    const card = node('details', 'document-editor'); card.id = 'agent-document-' + agent.id; card.open = open.has(card.id);
    const summary = node('summary'); summary.append(node('code', '', agent.id + '.md'), node('span', '', '담당 ' + agent.id + '의 역할과 지침'));
    const status = node('span', 'document-status'); status.dataset.agentStatus = agent.id; summary.append(status); card.append(summary);
    const body = node('div', 'document-body'), header = node('div', 'agent-card-header'); header.append(node('h3', '', '담당 ' + agent.id));
    const enabled = node('input'); enabled.type = 'checkbox'; enabled.checked = agent.enabled; enabled.dataset.agentId = agent.id; enabled.dataset.agentField = 'enabled'; enabled.setAttribute('aria-label', '에이전트 ' + agent.id + ' 사용');
    const toggle = node('label', 'toggle-label'); toggle.append(enabled, document.createTextNode('사용')); header.append(toggle); body.append(header);
    const row = node('div', 'agent-form-row');
    const role = node('input'); role.value = agent.role; role.maxLength = 120; role.placeholder = '예: 설계 담당'; role.dataset.agentId = agent.id; role.dataset.agentField = 'role'; role.disabled = !agent.enabled; role.setAttribute('aria-label', agent.id + ' 맡을 일');
    const cli = node('select'); cli.dataset.agentId = agent.id; cli.dataset.agentField = 'cli'; cli.disabled = !agent.enabled; cli.setAttribute('aria-label', agent.id + ' 사용할 CLI');
    for (const value of ['claude', 'codex']) { const option = node('option', '', cliName(value)); option.value = value; cli.append(option); } cli.value = agent.cli;
    row.append(makeField('맡을 일', role), makeField('사용할 CLI', cli)); body.append(row);
    const label = node('label', 'field'), title = node('span', 'field-title', agent.id + '에게 줄 지침');
    const upload = node('button', 'inline-button', '파일 불러오기'); upload.type = 'button'; upload.dataset.importTarget = agent.id; upload.disabled = !agent.enabled; upload.setAttribute('aria-label', agent.id + ' 지침 파일에서 가져오기'); title.append(upload);
    const instructions = node('textarea'); instructions.rows = 5; instructions.value = agent.instructions; instructions.placeholder = '이 담당의 절차와 완료 조건을 적어주세요.'; instructions.dataset.agentId = agent.id; instructions.dataset.agentField = 'instructions'; instructions.disabled = !agent.enabled; instructions.setAttribute('aria-label', agent.id + '에게 줄 지침');
    label.append(title, instructions); body.append(label);
    const options = node('details', 'agent-options'); options.id = 'agent-options-' + agent.id; options.open = open.has(options.id); options.append(node('summary', '', AUTO_HANDOFF_AVAILABLE ? '모델 · 권한 설정' : '모델 설정'));
    const model = node('input'); model.value = agent.model || ''; model.maxLength = 160; model.placeholder = 'CLI 기본 모델'; model.autocomplete = 'off'; model.spellcheck = false; model.dataset.agentId = agent.id; model.dataset.agentField = 'model'; model.disabled = !agent.enabled; model.setAttribute('aria-label', agent.id + ' 기본 모델 (선택)');
    const modelField = makeField('기본 모델 (선택)', model); modelField.append(node('span', 'field-help', '시작할 때 다시 선택할 수 있습니다. CLI를 바꾸면 초기화됩니다.')); options.append(modelField);
    // The file edit mode applies only to automatic handoff (stage 2, features.mjs). Stage-1 start keeps
    // each CLI's own permission settings, so the field is not shown; the saved value is kept as is.
    if (AUTO_HANDOFF_AVAILABLE) {
      const editMode = node('select'); editMode.dataset.agentId = agent.id; editMode.dataset.agentField = 'editMode'; editMode.disabled = !agent.enabled; editMode.setAttribute('aria-label', agent.id + ' 자동 작업 파일 수정 권한');
      for (const [value, text] of [['configured','CLI 기존 설정 따르기'],['project','파일 수정 허용 (현재 미지원)']]) { const option = node('option','',text); option.value = value; option.disabled = value === 'project'; editMode.append(option); }
      editMode.value = agent.editMode || 'configured'; options.append(makeField('파일 수정 권한', editMode));
    }
    body.append(options); card.append(body); holder.append(card);
  }
  const primary = $('#primary-agent'); primary.replaceChildren();
  for (const agent of workflow.agents.filter(a => a.enabled)) { const option = node('option', '', agent.id + ' · ' + (agent.role || '역할 미작성')); option.value = agent.id; primary.append(option); }
  primary.value = workflow.primaryAgent;
}
function renderEditor() {
  const workflow = active(); $('#project-name').value = config.project.name; $('#project-context').value = config.project.context; $('#editor-title').textContent = workflow.name;
  for (const input of $$('[data-workflow]')) input.value = workflow[input.dataset.workflow] || '';
  renderAgents(); renderHandoff();
}

function stageSelect(stage, field, choices) {
  const select = node('select');
  select.dataset.stageId = stage.id; select.dataset.stageField = field;
  const label = {agent:'담당',done:'완료 후',revise:'수정 필요 시'}[field];
  select.setAttribute('aria-label', `${stage.name || stage.id} · ${label}`);
  for (const [value, text] of choices) { const option = node('option', '', text); option.value = value; select.append(option); }
  if (!choices.some(([value]) => value === stage[field])) { const missing = node('option', '', `없는 대상: ${stage[field]}`); missing.value = stage[field]; select.append(missing); }
  select.value = stage[field];
  return select;
}
function refreshStageLabels() {
  const workflow = active(), stages = workflow.handoff.stages;
  for (const select of $$('select', $('#handoff-editor'))) {
    const stage = stages.find(s=>s.id===select.dataset.stageId);
    if (stage) select.setAttribute('aria-label', `${stage.name || stage.id} · ${{agent:'담당',done:'완료 후',revise:'수정 필요 시'}[select.dataset.stageField]}`);
    for (const option of select.options) {
      const target = stages.find(s=>s.id===option.value);
      if (select.dataset.stageField !== 'agent' && target) option.textContent = `${target.name || target.id} · ${target.agent}`;
      if (select.dataset.stageField === 'agent') {
        const agent = workflow.agents.find(a=>a.id===option.value);
        if (agent) option.textContent = `${agent.id} · ${agent.enabled ? agent.role : '사용 안 함'}`;
      }
    }
  }
  for (const button of $$('[data-remove-stage]')) {
    const stage = stages.find(s=>s.id===button.dataset.removeStage);
    if (stage) button.setAttribute('aria-label', `${stage.name || stage.id} 삭제`);
  }
}
function renderHandoff() {
  const workflow = active(), h = workflow.handoff;
  $('#handoff-enabled').checked = h.enabled;
  $('#handoff-editor').hidden = !h.enabled;
  $('#handoff-off-note').hidden = h.enabled;
  $('#handoff-max').value = h.maxTransitions;
  $('#handoff-timeout').value = h.stageTimeoutSeconds;
  const entry = $('#handoff-entry'); entry.replaceChildren(node('option', '', '첫 단계를 선택하세요'));
  entry.firstChild.value = '';
  for (const stage of h.stages) { const option = node('option', '', `${stage.name || stage.id} · ${stage.agent}`); option.value = stage.id; entry.append(option); }
  entry.value = h.entryStageId;
  const holder = $('#stage-editors'); holder.replaceChildren();
  const destinations = h.stages.map(s => [s.id, `${s.name || s.id} · ${s.agent}`]);
  for (const [index, stage] of h.stages.entries()) {
    const card = node('section', 'stage-card');
    const header = node('div', 'stage-heading');
    header.append(node('strong', '', `${String(index + 1).padStart(2,'0')} · ${stage.id}`));
    const remove = node('button', 'text-button', '단계 삭제'); remove.dataset.removeStage = stage.id; remove.setAttribute('aria-label', `${stage.name || stage.id} 삭제`); header.append(remove); card.append(header);
    const row = node('div', 'agent-form-row');
    const name = node('input'); name.value = stage.name; name.maxLength = 100; name.dataset.stageId = stage.id; name.dataset.stageField = 'name'; name.setAttribute('aria-label', `${index + 1}단계 이름`);
    row.append(makeField('단계 이름', name), makeField('담당', stageSelect(stage, 'agent', workflow.agents.map(a=>[a.id, `${a.id} · ${a.enabled ? a.role : '사용 안 함'}`])))); card.append(row);
    const instruction = node('textarea'); instruction.rows = 4; instruction.value = stage.instructions; instruction.dataset.stageId = stage.id; instruction.dataset.stageField = 'instructions'; instruction.setAttribute('aria-label', `${index + 1}단계 지침`); instruction.placeholder = '이 단계의 작업, 완료 조건, 다음 담당에게 남길 내용을 적으세요.';
    card.append(makeField('이 단계의 지침과 완료 조건', instruction));
    const routes = node('div', 'handoff-routes');
    routes.append(makeField('완료 후',stageSelect(stage,'done',[['$finish','전체 작업 완료'],...destinations])),makeField('수정 필요 시',stageSelect(stage,'revise',[['$pause','사용자에게 물어보기'],...destinations]))); card.append(routes); holder.append(card);
  }
  if (!h.stages.length) holder.append(node('p', 'empty-stages', '실행할 단계를 추가하세요. 기존에 쓴 설명은 그대로 보존되며 자동으로 실행 순서를 추측하지 않아요.'));
  $('#add-stage').disabled = h.stages.length >= 20;
}
function renderFileTree(paths) {
  const tree = $('#file-tree'), expanded = new Map($$('[data-tree-path]', tree).map(item=>[item.dataset.treePath,item.open])), root = {children:new Map()};
  for (const path of paths) { let cursor = root; for (const part of path.split('/')) { if (!cursor.children.has(part)) cursor.children.set(part,{name:part,children:new Map()}); cursor = cursor.children.get(part); } }
  function branch(parent, prefix='') {
    const list = node('ul', 'tree-list');
    for (const child of parent.children.values()) {
      const item = node('li');
      if (child.children.size) {
        const path = prefix + child.name + '/', folder = node('details', 'tree-folder'); folder.dataset.treePath = path; folder.open = expanded.get(path) ?? child.name !== 'lib';
        const summary = node('summary', '', child.name + '/'); if (child.name === 'lib') summary.append(node('span', 'tree-count', child.children.size + ' files'));
        folder.append(summary,branch(child,path)); item.append(folder);
      } else item.append(node('span', 'tree-file', child.name));
      list.append(item);
    } return list;
  }
  tree.replaceChildren(node('div', 'tree-root', (config.project.name.trim() || 'project') + '/'),branch(root));
}
function renderExport() {
  const workflow = active(), h = workflow.handoff;
  $('#handoff-summary').textContent = h.enabled ? h.stages.length + '개 단계' : '자동 인계 꺼짐';
  for (const status of $$('[data-agent-status]')) { const agent = workflow.agents.find(a=>a.id===status.dataset.agentStatus); status.textContent = !agent.enabled ? '사용 안 함' : agent.role.trim() && agent.instructions.trim() ? '작성됨' : '작성 필요'; }
  let errors = [];
  try { const current = downloadConfig(); errors = validateConfig(current); const paths = listPackagePaths(current); renderFileTree(paths); $('#file-count').textContent = paths.length + '개 파일'; }
  catch (error) { errors = [error.message]; }
  const custom = sourceMode === 'custom'; $('#draft-state').textContent = !custom ? '프리셋 미선택' : errors.length ? '작성 중' : '다운로드 준비 완료';
  // The visible list follows every keystroke (its messages carry the workflow name). It is not a live
  // region: #validation-alert announces the list only when a button asks for it (showMissing).
  const box = $('#validation-errors'), shown = showValidation && custom ? errors.slice(0,6).map(String) : [];
  box.hidden = !shown.length;
  if (shown.join('\n') !== shownErrors) { shownErrors = shown.join('\n'); box.replaceChildren(); if (shown.length) { const list = node('ul'); for (const error of shown) list.append(node('li', '', error)); box.append(list); } }
  if (!shown.length && $('#validation-alert').firstChild) $('#validation-alert').replaceChildren();
  // Both stay enabled while the form is incomplete: a click lists what is missing (showMissing).
  $('#download-zip').disabled = !custom; $('#preview-package').disabled = !custom;
}
function focusIncomplete() {
  let field;
  // Screen order: 01 작업 방식 이름, 02 프로젝트 이름, 03 작업 순서, then each agent.
  if (!active().name.trim()) field = $('#workflow-name');
  else if (!config.project.name.trim()) field = $('#project-name');
  else if (!active().steps.trim()) field = $('#workflow-steps');
  else for (const agent of active().agents.filter(item=>item.enabled)) { const missing = !agent.role.trim() ? 'role' : !agent.instructions.trim() ? 'instructions' : null; if (missing) { field = document.querySelector('[data-agent-id="' + agent.id + '"][data-agent-field="' + missing + '"]'); break; } }
  if (field) { for (let parent = field.parentElement; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true; field.focus(); field.scrollIntoView({block:'center',behavior:'smooth'}); }
  else { $('#execution-settings').open = true; $('#validation-errors').scrollIntoView({block:'center'}); }
}

/** Shows the missing-input list and moves to the first incomplete field. Returns true when something is missing. */
function showMissing() {
  let errors;
  try { errors = validateConfig(downloadConfig()); } catch (error) { errors = [error.message]; }
  if (!errors.length) return false;
  showValidation = true; renderExport();
  // A new node each time, so a second press in the same state is announced again.
  $('#validation-alert').replaceChildren(node('span', '', `입력이 필요한 항목 ${errors.length}개: ${errors.slice(0,6).join(' ')}`));
  focusIncomplete(); return true;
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
function addWorkflow() {
  if (config.workflows.length >= 20) { toast('한 구성에는 작업 방식을 최대 20개 담을 수 있습니다.'); return; }
  const workflow = createBlankWorkflow(newId()); config.workflows.push(workflow); activeId = workflow.id; config.defaultWorkflowId = activeId; showValidation = false; save(); render(); $('#workflow-name').focus();
}

document.addEventListener('input', event => {
  const input = event.target;
  if (input.dataset.project) { config.project[input.dataset.project] = input.value; update(); }
  else if (input.dataset.workflow && input.tagName !== 'SELECT') {
    active()[input.dataset.workflow] = input.value;
    $('#editor-title').textContent = active().name; update();
  } else if (input.dataset.agentField && input.type !== 'checkbox' && input.tagName !== 'SELECT') {
    const agent = active().agents.find(a => a.id === input.dataset.agentId);
    if(input.dataset.agentField==='model'){const value=input.value.trim();if(value)agent.model=value;else delete agent.model;}
    else agent[input.dataset.agentField] = input.value;
    update();
    if (input.dataset.agentField === 'role') { const option = [...$('#primary-agent').options].find(o => o.value === agent.id); if (option) option.textContent = `${agent.id} · ${agent.role || '역할 미작성'}`; refreshStageLabels(); }
  } else if (input.dataset.stageField && input.tagName !== 'SELECT') {
    const stage = active().handoff.stages.find(s=>s.id===input.dataset.stageId); stage[input.dataset.stageField] = input.value; refreshStageLabels(); update();
  } else if (input.dataset.handoffField && input.type === 'number') {
    active().handoff[input.dataset.handoffField] = Number(input.value); update();
  }
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.name === 'workflow-source') { setSourceMode(input.value); return; }
  if (input.id === 'workflow-list') { activeId = input.value; config.defaultWorkflowId = activeId; showValidation = false; save(); render(); return; }
  if (input.dataset.agentField && (input.type === 'checkbox' || input.tagName === 'SELECT')) {
    const agent = active().agents.find(a => a.id === input.dataset.agentId);
    if (input.type === 'checkbox') {
      if (!input.checked && active().agents.filter(a => a.enabled).length === 1) { input.checked = true; toast('적어도 한 명의 에이전트가 필요해요.'); return; }
      agent.enabled = input.checked;
      if (!active().agents.find(a => a.id === active().primaryAgent && a.enabled)) active().primaryAgent = active().agents.find(a => a.enabled).id;
      renderAgents(); renderHandoff();
    } else {if(input.dataset.agentField==='cli'&&agent.cli!==input.value)delete agent.model;agent[input.dataset.agentField] = input.value;if(input.dataset.agentField==='cli')renderAgents();}
    update();
  } else if (input.id === 'primary-agent') { active().primaryAgent = input.value; update(); }
  else if (input.id === 'handoff-enabled') { active().handoff.enabled = input.checked; renderHandoff(); update(); }
  else if (input.id === 'handoff-entry') { active().handoff.entryStageId = input.value; update(); }
  else if (input.dataset.stageField && input.tagName === 'SELECT') {
    const stage = active().handoff.stages.find(s=>s.id===input.dataset.stageId); stage[input.dataset.stageField] = input.value; renderHandoff(); update();
  }
});
document.addEventListener('click', event => {
  const target = event.target.closest('button'); if (!target) return;
  if (target.dataset.closeDialog) $(`#${target.dataset.closeDialog}`).close();
  if (target.dataset.importTarget) { importTarget = {workflowId:activeId, target:target.dataset.importTarget}; $('#instruction-file').click(); }
  if (target.dataset.removeStage) { active().handoff.stages = active().handoff.stages.filter(s=>s.id!==target.dataset.removeStage); renderHandoff(); update(); }
});

$('#add-stage').addEventListener('click', () => {
  const h = active().handoff; if (h.stages.length >= 20) return;
  const id = `stage-${crypto.randomUUID().slice(0,8)}`;
  h.stages.push({id,name:`새 단계 ${h.stages.length+1}`,agent:active().primaryAgent,instructions:'',done:'$finish',revise:'$pause'});
  if (h.stages.length === 1 && !h.entryStageId) h.entryStageId = id;
  renderHandoff(); update();
});
$('#add-workflow').addEventListener('click', () => addWorkflow());
$('#duplicate-workflow').addEventListener('click', () => {
  if (config.workflows.length >= 20) { toast('작업 방식은 최대 20개까지 저장할 수 있어요.'); return; }
  const duplicate = copy(active()); duplicate.id = newId(); duplicate.name = `${duplicate.name.slice(0, 95)} 복사`;
  config.workflows.push(duplicate); activeId = duplicate.id; config.defaultWorkflowId = activeId; save(); render(); toast('작업 방식을 복제했어요.');
});
$('#delete-workflow').addEventListener('click', () => {
  if (config.workflows.length < 2) return;
  if (!confirm(`‘${active().name || '이름 없는 작업 방식'}’ 작업 방식을 삭제할까요?`)) return;
  config.workflows = config.workflows.filter(w => w.id !== activeId); activeId = config.workflows[0].id; config.defaultWorkflowId = activeId; save(); render();
});
$('#download-zip').addEventListener('click', async () => {
  const button = $('#download-zip');
  if (sourceMode !== 'custom' || showMissing()) return;
  // Disabling the focused button drops keyboard focus to the page; give it back afterwards.
  const hadFocus = document.activeElement === button;
  try {
    button.disabled = true;
    if(webRecordsSelected){toast('선택한 웹 기록 공간을 준비하고 있어요.');config.reporting=await ensureReportingProject(config);save();}
    const zip = createZip(buildPackageFiles(downloadConfig()));
    download(zip, `${safeFilename(config.project.name)}-workflow.zip`, 'application/zip');
    toast(webRecordsSelected&&config.reporting?.transport==='https'?'ZIP을 다운로드했어요. 선택한 웹 기록은 작업 기록의 CLI 연결에서 준비하세요.':'ZIP을 내려받았어요. 프로젝트 폴더에 풀고, 그 폴더의 터미널에서 node workflow.mjs start를 실행하세요.', 8000);
  } catch(error) { toast(`ZIP 생성 실패: ${error.message}`); }
  finally { renderExport(); if (hadFocus && !button.disabled) button.focus(); }
});
const MAX_CONFIG_BYTES = 16 * 1024 * 1024;
$('#export-config').addEventListener('click', () => {
  const backup = JSON.stringify(backupConfig(), null, 2);
  if (new Blob([backup]).size > MAX_CONFIG_BYTES) { toast('구성 백업은 16MB까지 지원해요. 지침이나 작업 방식 수를 줄여주세요.'); return; }
  download(backup, `${safeFilename(config.project.name)}-config.json`, 'application/json');
});
$('#import-config').addEventListener('click', () => $('#config-file').click());
$('#config-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > MAX_CONFIG_BYTES) throw new Error('구성 파일은 16MB 이하로 선택해주세요.');
    let raw;
    try { raw = JSON.parse(await file.text()); }
    catch { throw new Error('JSON 형식이 아닙니다. 구성 백업으로 저장한 .json 파일을 선택해주세요.'); }
    config = restoreBuilderConfig(raw); activeId = config.defaultWorkflowId; showValidation = false; save(); render(); toast('구성을 불러왔어요.');
  } catch(error) { toast(`불러올 수 없어요: ${error.message}`); }
  event.target.value = '';
});
$('#instruction-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file || !importTarget) return;
  try {
    if (file.size > 100 * 1024) throw new Error('지침 파일은 100KB 이하로 선택해주세요.');
    const text = await file.text();
    const workflow = config.workflows.find(w => w.id === importTarget.workflowId); if (!workflow) return;
    if (importTarget.target === 'project') config.project.context = text;
    else if (importTarget.target === 'common') workflow.commonInstructions = text;
    else workflow.agents.find(a => a.id === importTarget.target).instructions = text;
    save(); render(); toast(`${file.name} 내용을 ${importTarget.target==='project'?'프로젝트 문서':'지침'}에 불러왔어요.`);
  } catch(error) { toast(error.message); }
  event.target.value = '';
});
$('#copy-command').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText('node workflow.mjs start'); toast('시작 명령을 복사했어요.'); }
  catch { toast('시작 명령: node workflow.mjs start'); }
});
$('#guide-button').addEventListener('click', () => $('#guide-dialog').showModal());
$('#preview-package').addEventListener('click', () => {
  if (sourceMode !== 'custom' || showMissing()) return;
  try { packageFiles = buildPackageFiles(downloadConfig()); }
  catch(error) { toast(error.message); return; }
  const list = $('#preview-files'); list.replaceChildren();
  function show(index) {
    const file = packageFiles[index]; $('#preview-filename').textContent = file.path; $('#preview-text').textContent = file.content;
    $$('.preview-file', list).forEach((button, i) => { button.classList.toggle('active', i === index); if (i === index) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current'); });
  }
  packageFiles.forEach((file, index) => { const button = node('button', 'preview-file', file.path); button.addEventListener('click', () => show(index)); list.append(button); });
  show(0); $('#preview-dialog').showModal();
});
render();
// Stage 1 keeps the automatic handoff area and its field help hidden (features.mjs).
if(AUTO_HANDOFF_AVAILABLE){$('#handoff-pane').hidden=false;$('#handoff-summary').hidden=false;$('#workflow-steps-handoff-help').hidden=false;}
if(WEB_RECORDS_AVAILABLE){
  $('#view-tabs').hidden=false;$('#records-option').hidden=false;
  records=initializeRecords({getConfig:()=>config});
  $('#include-web-records').checked=webRecordsSelected;
  records.setEnabled(webRecordsSelected);
  $('#include-web-records').addEventListener('change',event=>{
    webRecordsSelected=event.target.checked;records.setEnabled(webRecordsSelected);
    try{localStorage.setItem('workflow-studio.web-records-optin',String(webRecordsSelected));}catch{}
    renderExport();
  });
}else if(location.hash==='#records'){
  // An old dashboard link opens the generator; drop the hash so reloads stay here too.
  history.replaceState(null,'',location.pathname+location.search);
}
if (migrated) { save(); toast(AUTO_HANDOFF_AVAILABLE ? '기존 지침을 보존했어요. 세부 실행 설정에서 단계를 지정하세요.' : '기존 지침을 보존했어요.'); }
if (loadError) toast('저장된 구성을 읽지 못했어요. 빈 작성 화면으로 열었어요.');
if (storageError) toast('브라우저 저장이 불가능해요. 구성 백업을 사용하세요.');
