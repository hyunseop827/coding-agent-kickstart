/** Product authorization and event storage shared by web routes and MCP tools. */
export const MAX_BODY_BYTES = 256 * 1024;
export const EVENT_TYPES = Object.freeze(['run_started', 'stage_started', 'progress', 'handoff', 'question', 'answer', 'stage_completed', 'run_completed', 'run_failed', 'run_paused']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RUN_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;
const STAGE_ID = /^[a-z][a-z0-9-]{0,63}$/;
const encoder = new TextEncoder();

export class WorkflowError extends Error {
  constructor(status, message, code = 'INVALID_REQUEST') { super(message); this.name = 'WorkflowError'; this.status = status; this.code = code; }
}
function invalid(message, status = 400, code = 'INVALID_REQUEST') { throw new WorkflowError(status, message, code); }
export function requireOwner(owner) {
  if (typeof owner !== 'string' || !owner.trim() || owner.length > 512 || /[\u0000-\u001f]/.test(owner)) invalid('Sign in to this Site before accessing workflow records.', 403, 'IDENTITY_REQUIRED');
  return owner;
}
function object(value, label) { if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(label + ' must be an object.'); }
function keys(value, allowed, label) { if (Object.keys(value).some(key => !allowed.includes(key))) invalid(label + ' contains unsupported fields.'); }
function text(value, label, maximum, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > maximum || (!allowEmpty && !value.trim())) invalid(label + ' must be text of at most ' + maximum + ' characters.');
  return value;
}
function projectId(value) { if (typeof value !== 'string' || !UUID.test(value)) invalid('Invalid project ID.'); return value.toLowerCase(); }
function runId(value) { if (typeof value !== 'string' || !RUN_ID.test(value)) invalid('Invalid run ID.'); return value; }
function cursor(value = 0) { if (!Number.isSafeInteger(value) || value < 0) invalid('after must be a nonnegative integer.'); return value; }
function projectView(row) { return {id: row.id, name: row.name, createdAt: row.created_at, updatedAt: row.updated_at}; }
function runView(row) { return {id: row.run_id, runId: row.run_id, projectId: row.project_id, workflowId: row.workflow_id, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at, lastCursor: row.last_cursor,
  progress: {stageId: row.stage_id ?? null, agentId: row.agent_id ?? null, stageStatus: row.stage_status ?? null, attemptCount: row.attempt_count ?? 0, completedAttemptCount: row.completed_attempt_count ?? 0, question: row.question ?? null, summary: row.summary ?? null, noticeStatus: row.notice_status ?? null, updatedAt: row.progress_updated_at ?? row.updated_at}}; }
const RUN_SELECT = 'SELECT r.*, p.stage_id, p.agent_id, p.stage_status, p.attempt_count, p.completed_attempt_count, p.question, p.summary, p.notice_status, p.updated_at AS progress_updated_at FROM workflow_runs r LEFT JOIN workflow_run_progress p ON p.project_id = r.project_id AND p.run_id = r.run_id';
function notificationView(row) { return {id: row.id, projectId: row.project_id, runId: row.run_id, workflowId: row.workflow_id, message: row.message, createdAt: row.created_at, readAt: row.read_at}; }
function eventView(row) { return {...JSON.parse(row.payload), sequence: row.sequence, receivedAt: row.received_at}; }

export function validateEventBatch(input) {
  object(input, 'Event batch');
  keys(input, ['projectId', 'runId', 'workflowId', 'events'], 'Event batch');
  if (encoder.encode(JSON.stringify(input)).byteLength > MAX_BODY_BYTES) invalid('Event batch exceeds 256 KiB.', 413, 'PAYLOAD_TOO_LARGE');
  const result = {projectId: projectId(input.projectId), runId: runId(input.runId), workflowId: input.workflowId, events: []};
  if (typeof input.workflowId !== 'string' || !STAGE_ID.test(input.workflowId)) invalid('Invalid workflow ID.');
  if (!Array.isArray(input.events) || input.events.length < 1 || input.events.length > 100) invalid('Provide 1 to 100 events per batch.');
  for (const item of input.events) {
    object(item, 'Event');
    keys(item, ['id', 'type', 'at', 'agentId', 'stageId', 'status', 'message', 'evidence'], 'Event');
    if (typeof item.id !== 'string' || !UUID.test(item.id)) invalid('Event ID must be a UUID.');
    if (!EVENT_TYPES.includes(item.type)) invalid('Unsupported event type.');
    if (typeof item.at !== 'string' || item.at.length > 80 || !item.at.includes('T') || !Number.isFinite(Date.parse(item.at))) invalid('Event at must be an ISO timestamp.');
    const event = {id: item.id.toLowerCase(), type: item.type, at: item.at, message: text(item.message, 'Event message', 4000, true)};
    if (item.agentId !== undefined) { if (!['A', 'B'].includes(item.agentId)) invalid('Event agentId must be A or B.'); event.agentId = item.agentId; }
    if (item.stageId !== undefined) { if (typeof item.stageId !== 'string' || !STAGE_ID.test(item.stageId)) invalid('Invalid event stageId.'); event.stageId = item.stageId; }
    if (item.status !== undefined) event.status = text(item.status, 'Event status', 40);
    if (item.evidence !== undefined && (!Array.isArray(item.evidence) || item.evidence.length > 20)) invalid('Event evidence must contain at most 20 entries.');
    event.evidence = (item.evidence || []).map(value => text(value, 'Evidence entry', 1000, true));
    result.events.push(event);
  }
  return result;
}

/** Accept a D1-compatible binding. No schema mutation is performed during requests. */
export function createWorkflowStore(db, {now = () => new Date().toISOString(), uuid = () => crypto.randomUUID()} = {}) {
  if (!db?.prepare || !db?.batch) throw new Error('Workflow database binding is unavailable.');
  const statement = (sql, ...values) => db.prepare(sql).bind(...values);
  async function ownedProject(owner, id) {
    requireOwner(owner); id = projectId(id);
    const row = await statement('SELECT * FROM workflow_projects WHERE id = ? AND owner_id = ?', id, owner).first();
    if (!row) invalid('Project was not found.', 404, 'NOT_FOUND');
    return row;
  }
  async function ownedRun(owner, id, run) {
    await ownedProject(owner, id); runId(run);
    const row = await statement(RUN_SELECT + ' WHERE r.project_id = ? AND r.run_id = ?', id, run).first();
    if (!row) invalid('Run was not found.', 404, 'NOT_FOUND');
    return row;
  }
  async function upsertProject(owner, input) {
    requireOwner(owner); object(input, 'Project'); keys(input, ['id', 'name'], 'Project');
    const id = input.id === undefined ? projectId(uuid()) : projectId(input.id);
    const name = text(input.name, 'Project name', 100).trim(), time = now();
    const exists = await statement('SELECT * FROM workflow_projects WHERE id = ?', id).first();
    if (exists && exists.owner_id !== owner) invalid('Project was not found.', 404, 'NOT_FOUND');
    await statement('INSERT INTO workflow_projects (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at WHERE workflow_projects.owner_id = excluded.owner_id', id, owner, name, time, time).run();
    return {project: projectView(await ownedProject(owner, id))};
  }
  async function listProjects(owner) {
    requireOwner(owner);
    const {results} = await statement('SELECT * FROM workflow_projects WHERE owner_id = ? ORDER BY updated_at DESC, id LIMIT 200', owner).all();
    return {projects: results.map(projectView)};
  }
  async function listRuns(owner, id) {
    const project = await ownedProject(owner, id);
    const {results} = await statement(RUN_SELECT + ' WHERE r.project_id = ? ORDER BY r.updated_at DESC, r.run_id LIMIT 200', project.id).all();
    return {runs: results.map(runView)};
  }
  async function unreadCount(id) {
    return (await statement('SELECT COUNT(*) AS count FROM workflow_notifications WHERE project_id = ? AND read_at IS NULL', id).first()).count;
  }
  async function listNotifications(owner, id, limit = 50) {
    const project = await ownedProject(owner, id);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) invalid('limit must be an integer from 1 to 50.');
    const {results} = await statement('SELECT * FROM workflow_notifications WHERE project_id = ? ORDER BY (read_at IS NOT NULL), created_at DESC, id LIMIT ?', project.id, limit).all();
    return {notifications: results.map(notificationView), unreadCount: await unreadCount(project.id)};
  }
  async function markNotificationRead(owner, id, notificationId) {
    const project = await ownedProject(owner, id);
    if (typeof notificationId !== 'string' || !UUID.test(notificationId)) invalid('Invalid notification ID.');
    notificationId = notificationId.toLowerCase();
    const existing = await statement('SELECT * FROM workflow_notifications WHERE project_id = ? AND id = ?', project.id, notificationId).first();
    if (!existing) invalid('Notification was not found.', 404, 'NOT_FOUND');
    await statement('UPDATE workflow_notifications SET read_at = COALESCE(read_at, ?) WHERE project_id = ? AND id = ?', now(), project.id, notificationId).run();
    const row = await statement('SELECT * FROM workflow_notifications WHERE project_id = ? AND id = ?', project.id, notificationId).first();
    return {notification: notificationView(row), unreadCount: await unreadCount(project.id)};
  }
  async function getRun(owner, input) {
    requireOwner(owner); object(input, 'Run query'); keys(input, ['projectId', 'runId', 'after'], 'Run query');
    const id = projectId(input.projectId), run = runId(input.runId), after = cursor(input.after);
    const row = await ownedRun(owner, id, run);
    const {results} = await statement('SELECT * FROM workflow_events WHERE project_id = ? AND run_id = ? AND sequence > ? ORDER BY sequence ASC LIMIT 201', id, run, after).all();
    const rows = results.slice(0, 200);
    return {run: runView(row), events: rows.map(eventView), lastCursor: rows.at(-1)?.sequence ?? after, hasMore: results.length > 200};
  }
  async function recordEvents(owner, input) {
    requireOwner(owner);
    const batch = validateEventBatch(input), id = batch.projectId, run = batch.runId;
    await ownedProject(owner, id);
    const previousRun = await statement('SELECT * FROM workflow_runs WHERE project_id = ? AND run_id = ?', id, run).first();
    if (previousRun && previousRun.workflow_id !== batch.workflowId) invalid('Run belongs to a different workflow.', 409, 'RUN_CONFLICT');
    if (!previousRun && batch.events[0].type !== 'run_started') invalid('The first event of a new run must be run_started.');
    const unique = new Map(), repeated = [];
    for (const event of batch.events) {
      const payload = JSON.stringify(event);
      if (unique.has(event.id)) {
        if (unique.get(event.id).payload !== payload) invalid('Event ID was reused with different content.', 409, 'EVENT_CONFLICT');
        repeated.push(event.id);
      } else unique.set(event.id, {event, payload});
    }
    const entries = [...unique.values()], existing = new Map();
    // D1 limits bound parameters per statement, so read UUIDs in bounded chunks.
    for (let offset = 0; offset < entries.length; offset += 50) {
      const ids = entries.slice(offset, offset + 50).map(item => item.event.id);
      const {results} = await statement('SELECT * FROM workflow_events WHERE project_id = ? AND event_id IN (' + ids.map(() => '?').join(',') + ')', id, ...ids).all();
      for (const row of results) existing.set(row.event_id, row);
    }
    for (const {event, payload} of entries) {
      const row = existing.get(event.id);
      if (row && (row.run_id !== run || row.payload !== payload)) invalid('Event ID was reused with different content or a different run.', 409, 'EVENT_CONFLICT');
    }
    const time = now();
    // Conditional NOT NULL guards make conflicting concurrent replays fail the
    // entire D1 batch. Identical replays perform no update and report zero changes.
    const writes = [statement('INSERT INTO workflow_runs (project_id, run_id, workflow_id, status, created_at, updated_at, last_cursor) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT(project_id, run_id) DO UPDATE SET workflow_id = NULL WHERE workflow_runs.workflow_id <> excluded.workflow_id', id, run, batch.workflowId, 'running', time, time)];
    for (const {event, payload} of entries) writes.push(statement('INSERT INTO workflow_events (project_id, run_id, event_id, type, payload, received_at) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workflow_runs WHERE project_id = ? AND run_id = ? AND workflow_id = ?) ON CONFLICT(project_id, event_id) DO UPDATE SET payload = NULL WHERE workflow_events.run_id <> excluded.run_id OR workflow_events.payload <> excluded.payload', id, run, event.id, event.type, payload, time, id, run, batch.workflowId));
    // The migration's AFTER INSERT trigger projects each accepted event and its
    // completion notification in this same transaction, without rereading history.
    let result;
    try { result = await db.batch(writes); }
    catch (error) {
      const message = String(error?.message || error);
      if (/NOT NULL constraint failed: workflow_events\.payload/i.test(message)) invalid('Event ID was reused concurrently with different content or a different run.', 409, 'EVENT_CONFLICT');
      if (/NOT NULL constraint failed: workflow_runs\.workflow_id/i.test(message)) invalid('Run was created concurrently for a different workflow.', 409, 'RUN_CONFLICT');
      throw error;
    }
    const stored = await ownedRun(owner, id, run);
    if (stored.workflow_id !== batch.workflowId) invalid('Run belongs to a different workflow.', 409, 'RUN_CONFLICT');
    const acceptedEventIds = [], duplicateEventIds = [...repeated];
    for (const [index, entry] of entries.entries()) {
      if (Number(result[index + 1]?.meta?.changes) > 0) acceptedEventIds.push(entry.event.id);
      else duplicateEventIds.push(entry.event.id);
    }
    return {run: runView(stored), accepted: acceptedEventIds.length, duplicates: duplicateEventIds.length, acceptedEventIds, duplicateEventIds, lastCursor: stored.last_cursor};
  }
  return {upsertProject, listProjects, listRuns, getRun, recordEvents, listNotifications, markNotificationRead};
}

export async function readJsonBody(request) {
  const declared = request.headers.get('content-length');
  if (declared && Number(declared) > MAX_BODY_BYTES) invalid('Request exceeds 256 KiB.', 413, 'PAYLOAD_TOO_LARGE');
  const reader = request.body?.getReader();
  if (!reader) invalid('JSON body is required.');
  let length = 0; const chunks = [];
  while (true) {
    const {done, value} = await reader.read(); if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY_BYTES) { await reader.cancel(); invalid('Request exceeds 256 KiB.', 413, 'PAYLOAD_TOO_LARGE'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
  catch { invalid('Request body must be valid UTF-8 JSON.'); }
}

export function errorResponse(error) {
  const known = error instanceof WorkflowError;
  return Response.json({error: {code: known ? error.code : 'INTERNAL_ERROR', message: known ? error.message : 'The workflow service could not process this request.'}}, {status: known ? error.status : 500, headers: {'Cache-Control': 'no-store'}});
}

export async function handleWorkflowApi(request, db, segments) {
  try {
    const owner = requireOwner(request.headers.get('oai-authenticated-user-id'));
    const store = createWorkflowStore(db);
    let result;
    if (segments.length === 1 && segments[0] === 'projects' && request.method === 'GET') result = await store.listProjects(owner);
    else if (segments.length === 1 && segments[0] === 'projects' && request.method === 'POST') {
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) invalid('Cross-origin project updates are not allowed.', 403, 'ORIGIN_DENIED');
      result = await store.upsertProject(owner, await readJsonBody(request));
    } else if (segments.length === 3 && segments[0] === 'projects' && segments[2] === 'runs' && request.method === 'GET') result = await store.listRuns(owner, segments[1]);
    else if (segments.length === 5 && segments[0] === 'projects' && segments[2] === 'runs' && segments[4] === 'events' && request.method === 'GET') {
      const raw = new URL(request.url).searchParams.get('after');
      if (raw !== null && !/^\d+$/.test(raw)) invalid('after must be a nonnegative integer.');
      result = await store.getRun(owner, {projectId: segments[1], runId: segments[3], after: raw === null ? 0 : Number(raw)});
    } else if (segments.length === 3 && segments[0] === 'projects' && segments[2] === 'notifications' && request.method === 'GET') {
      const raw = new URL(request.url).searchParams.get('limit');
      if (raw !== null && !/^\d+$/.test(raw)) invalid('limit must be an integer from 1 to 50.');
      result = await store.listNotifications(owner, segments[1], raw === null ? 50 : Number(raw));
    } else if (segments.length === 5 && segments[0] === 'projects' && segments[2] === 'notifications' && segments[4] === 'read' && request.method === 'POST') {
      const origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site');
      if (origin !== new URL(request.url).origin || site && !['same-origin','none'].includes(site)) invalid('Use this website to mark notifications as read.', 403, 'ORIGIN_DENIED');
      const input = await readJsonBody(request); object(input, 'Read receipt'); keys(input, [], 'Read receipt');
      result = await store.markNotificationRead(owner, segments[1], segments[3]);
    } else invalid('Endpoint was not found.', 404, 'NOT_FOUND');
    return Response.json(result, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) { return errorResponse(error); }
}

const eventSchema = {type: 'object', additionalProperties: false, required: ['id', 'type', 'at', 'message'], properties: {
  id: {type: 'string', format: 'uuid'}, type: {type: 'string', enum: EVENT_TYPES}, at: {type: 'string', format: 'date-time'},
  agentId: {type: 'string', enum: ['A', 'B']}, stageId: {type: 'string', maxLength: 64}, status: {type: 'string', maxLength: 40}, message: {type: 'string', maxLength: 4000}, evidence: {type: 'array', maxItems: 20, items: {type: 'string', maxLength: 1000}}
}};
export const WORKFLOW_TOOLS = [
  {name: 'workflow_record_events', description: 'Record an authenticated user’s workflow progress. Events are idempotent by UUID. A new run starts with run_started. Never include access tokens, passwords, full prompts, or unrelated private files.', inputSchema: {type: 'object', additionalProperties: false, required: ['projectId', 'runId', 'workflowId', 'events'], properties: {projectId: {type: 'string', format: 'uuid'}, runId: {type: 'string', maxLength: 96}, workflowId: {type: 'string', maxLength: 64}, events: {type: 'array', minItems: 1, maxItems: 100, items: eventSchema}}}, annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false}},
  {name: 'workflow_get_run', description: 'Read an authenticated user’s workflow run and ordered events after a server cursor.', inputSchema: {type: 'object', additionalProperties: false, required: ['projectId', 'runId'], properties: {projectId: {type: 'string', format: 'uuid'}, runId: {type: 'string', maxLength: 96}, after: {type: 'integer', minimum: 0}}}, annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false}}
];

/** Stateless Streamable HTTP MCP. Sites owns OAuth and trusted identity injection. */
export async function handleWorkflowMcp(request, db) {
  let id = null;
  const headers = {'Cache-Control': 'no-store'};
  try {
    if (request.method !== 'POST') return new Response(null, {status: 405, headers: {...headers, Allow: 'POST'}});
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) invalid('Cross-origin MCP requests are not allowed.', 403, 'ORIGIN_DENIED');
    const body = await readJsonBody(request);
    if (!body || Array.isArray(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') invalid('Expected a JSON-RPC 2.0 request.');
    id = body.id ?? null;
    if (id !== null && typeof id !== 'string' && typeof id !== 'number') invalid('Invalid JSON-RPC request ID.');
    if (body.method === 'notifications/initialized' || body.method === 'notifications/cancelled') return new Response(null, {status: 202, headers});
    if (id === null) invalid('A request ID is required.');
    let result;
    if (body.method === 'initialize') result = {protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18'].includes(body.params?.protocolVersion) ? body.params.protocolVersion : '2025-03-26', capabilities: {tools: {listChanged: false}}, serverInfo: {name: 'workflow-studio', version: '0.3.0'}};
    else if (body.method === 'ping') result = {};
    else if (body.method === 'tools/list') result = {tools: WORKFLOW_TOOLS};
    else if (body.method === 'tools/call') {
      const owner = requireOwner(request.headers.get('oai-authenticated-user-id'));
      const name = body.params?.name;
      if (!['workflow_record_events', 'workflow_get_run'].includes(name)) return Response.json({jsonrpc: '2.0', id, error: {code: -32602, message: 'Unknown workflow tool.'}}, {status: 200, headers});
      try {
        const store = createWorkflowStore(db);
        const data = name === 'workflow_record_events' ? await store.recordEvents(owner, body.params.arguments) : await store.getRun(owner, body.params.arguments);
        result = {content: [{type: 'text', text: JSON.stringify(data)}], structuredContent: data, isError: false};
      } catch (error) {
        if (!(error instanceof WorkflowError)) throw error;
        // HTTP 404 means a terminated MCP session to some clients, not a missing product record.
        const data = {error: {code: error.code, message: error.message, status: error.status}};
        result = {content: [{type: 'text', text: JSON.stringify(data)}], structuredContent: data, isError: true};
      }
    } else return Response.json({jsonrpc: '2.0', id, error: {code: -32601, message: 'Method not found.'}}, {status: 200, headers});
    return Response.json({jsonrpc: '2.0', id, result}, {headers});
  } catch (error) {
    const known = error instanceof WorkflowError;
    return Response.json({jsonrpc: '2.0', id, error: {code: known && error.status === 403 ? -32001 : known ? -32602 : -32603, message: known ? error.message : 'The workflow service could not process this request.'}}, {status: known ? error.status : 500, headers});
  }
}
