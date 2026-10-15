/**
 * Stage switch for the generator page.
 *
 * Stage 1 (MVP) is the web generator (settings → ZIP) and the ZIP's own
 * `node workflow.mjs start`. The stage-2 work-status dashboard and web records
 * stay in the code (records.mjs, dashboard-state.mjs, web-connection.mjs, the
 * reporter templates and server/) but are switched off here:
 * - the page keeps the "작업 현황" menu, the "웹 기록 연결" option and the
 *   sign-in entry hidden, ignores a stored opt-in and leaves #records on the
 *   generator (app.mjs);
 * - downloads never carry reporting settings, even from an older saved
 *   configuration or JSON backup that selected them (export-config.mjs).
 *
 * Setting this to true in stage 2 restores the previous opt-in behaviour.
 */
export const WEB_RECORDS_AVAILABLE = false;
