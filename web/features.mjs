/**
 * Stage switches for the generator page.
 *
 * Stage 1 (MVP) is the web generator (settings → ZIP) and the ZIP's own
 * `node workflow.mjs start`, which opens each enabled agent's official CLI in a
 * new terminal window with a first prompt to read its project documents
 * (simple start, .workflow/lib/simple-start.mjs).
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
 * Setting this to true in stage 2 restores the previous opt-in behaviour. A ZIP with
 * web records and every handoff off still gets the stage-1 wording then (package.mjs
 * isStageOnePackage, tests/mvp1-zip-text.test.mjs); revise it with the switch.
 */
export const WEB_RECORDS_AVAILABLE = false;

/**
 * Automatic handoff between A and B (stage graph, `run`/`resume` runner).
 * Its flow, repetition, question points and per-agent permissions depend on
 * the workflow templates (presets), so it moves to stage 2 together with them.
 * The editor (web/app.mjs renderHandoff) and the ZIP runner
 * (handoff-model.mjs, handoff-runtime.mjs) stay in the code:
 * - the page hides the "자동 인계" area of "세부 실행 설정" (checkbox, stage
 *   editor, summary) and its field help, and each agent's file edit mode,
 *   which only automatic stages use (its saved value is kept); the other
 *   settings stay visible;
 * - the ZIP's start binds native sessions only for a workflow with automatic
 *   handoff on; with it off (always, in a stage-1 ZIP) it uses simple start;
 * - the ZIP and its preview give every workflow the default disabled handoff,
 *   even when a saved configuration or restored JSON backup turned it on
 *   (export-config.mjs);
 * - unlike web records, the browser copy and the JSON configuration backup keep
 *   the user's own handoff settings, stage graph included: it is authored work
 *   content, not connection data or a secret, and stage 2 restores it as is.
 *
 * Setting this to true in stage 2 restores the editor and the edit-mode field
 * and exports the saved handoff settings unchanged. The stage-1 ZIP wording
 * (package.mjs isStageOnePackage) is revised together with it.
 */
export const AUTO_HANDOFF_AVAILABLE = false;
