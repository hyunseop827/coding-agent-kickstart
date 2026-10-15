/**
 * Stage switches for the generator page.
 *
 * Stage 1 (MVP) is the web generator (settings → ZIP) and the ZIP's own
 * `node workflow.mjs start`, which hands each CLI its project documents.
 * Stage-2 features stay in the code but are switched off here, one switch each.
 */

/**
 * Work-status dashboard and web records. The code stays (records.mjs,
 * dashboard-state.mjs, web-connection.mjs, the reporter templates and server/):
 * - the page keeps the "작업 현황" menu, the "웹 기록 연결" option and the
 *   sign-in entry hidden, ignores a stored opt-in and leaves #records on the
 *   generator (app.mjs);
 * - downloads and configuration backups never carry reporting settings, even
 *   from an older saved configuration or JSON backup that selected them
 *   (export-config.mjs).
 *
 * Setting this to true in stage 2 restores the previous opt-in behaviour.
 */
export const WEB_RECORDS_AVAILABLE = false;

/**
 * Automatic handoff between A and B (stage graph, `run`/`resume` runner).
 * Its flow, repetition, question points and per-agent permissions depend on
 * the workflow templates (presets), so it moves to stage 2 together with them.
 * The editor (web/app.mjs renderHandoff) and the ZIP runner
 * (handoff-model.mjs, handoff-runtime.mjs) stay in the code:
 * - the page hides the "자동 인계" area of "세부 실행 설정" (checkbox, stage
 *   editor, summary) and its field help; the other settings stay visible.
 *
 * Setting this to true in stage 2 restores the editor.
 */
export const AUTO_HANDOFF_AVAILABLE = false;
