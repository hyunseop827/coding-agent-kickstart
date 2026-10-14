CREATE INDEX IF NOT EXISTS workflow_runs_project_updated_idx ON workflow_runs(project_id, updated_at DESC, run_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS workflow_run_progress (
  project_id TEXT NOT NULL, run_id TEXT NOT NULL,
  stage_id TEXT, agent_id TEXT, stage_status TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  completed_attempt_count INTEGER NOT NULL DEFAULT 0,
  question TEXT, summary TEXT, notice_status TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY(project_id, run_id),
  FOREIGN KEY(project_id, run_id) REFERENCES workflow_runs(project_id, run_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS workflow_notifications (
  id TEXT NOT NULL, project_id TEXT NOT NULL, run_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
  PRIMARY KEY(project_id, id),
  FOREIGN KEY(project_id, run_id) REFERENCES workflow_runs(project_id, run_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS workflow_notifications_project_run_idx ON workflow_notifications(project_id, run_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS workflow_notifications_project_created_idx ON workflow_notifications(project_id, (read_at IS NOT NULL), created_at DESC, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS workflow_notifications_unread_idx ON workflow_notifications(project_id, created_at DESC, id) WHERE read_at IS NULL;
--> statement-breakpoint
-- Exactly one execution per accepted event INSERT. Identical ON CONFLICT replays
-- do not fire this trigger; conflicting batches roll back these projections too.
CREATE TRIGGER IF NOT EXISTS workflow_event_dashboard_insert
AFTER INSERT ON workflow_events
BEGIN
  INSERT INTO workflow_run_progress(project_id, run_id, updated_at)
    VALUES(NEW.project_id, NEW.run_id, NEW.received_at)
    ON CONFLICT(project_id, run_id) DO NOTHING;
  UPDATE workflow_run_progress SET
    stage_id = CASE WHEN (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)='completed' THEN stage_id WHEN NEW.type IN ('stage_started','stage_completed','question','run_paused','run_failed') THEN COALESCE(json_extract(NEW.payload,'$.stageId'),stage_id) ELSE stage_id END,
    agent_id = CASE WHEN (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)='completed' THEN agent_id WHEN NEW.type IN ('stage_started','stage_completed','question','run_paused','run_failed') THEN COALESCE(json_extract(NEW.payload,'$.agentId'),agent_id) ELSE agent_id END,
    stage_status = CASE
      WHEN (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)='completed' THEN 'completed'
      WHEN NEW.type='run_completed' THEN 'completed'
      WHEN NEW.type='run_failed' THEN 'failed'
      WHEN NEW.type='stage_started' THEN 'running'
      WHEN NEW.type='stage_completed' THEN COALESCE(json_extract(NEW.payload,'$.status'),'completed')
      WHEN NEW.type='question' THEN COALESCE(json_extract(NEW.payload,'$.status'),'needs_input')
      WHEN NEW.type IN ('answer','run_started') THEN 'queued'
      WHEN NEW.type='run_paused' THEN CASE WHEN stage_status IN ('needs_input','revise') THEN stage_status ELSE 'paused' END
      ELSE stage_status END,
    attempt_count = attempt_count + CASE WHEN NEW.type='stage_started' AND (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)<>'completed' THEN 1 ELSE 0 END,
    completed_attempt_count = completed_attempt_count + CASE WHEN NEW.type='stage_completed' AND (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)<>'completed' THEN 1 ELSE 0 END,
    question = CASE
      WHEN (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)='completed' THEN NULL
      WHEN NEW.type='question' THEN json_extract(NEW.payload,'$.message')
      WHEN NEW.type IN ('answer','stage_started','run_completed') THEN NULL ELSE question END,
    summary = CASE WHEN (SELECT status FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id)='completed' THEN summary WHEN NEW.type IN ('stage_completed','run_completed','run_failed') THEN json_extract(NEW.payload,'$.message') ELSE summary END,
    notice_status = CASE WHEN NEW.type='progress' AND json_extract(NEW.payload,'$.status')='notice_delivered' THEN 'delivered'
      WHEN NEW.type='progress' AND json_extract(NEW.payload,'$.status')='notice_failed' THEN 'failed' ELSE notice_status END,
    updated_at=NEW.received_at
  WHERE project_id=NEW.project_id AND run_id=NEW.run_id;
  UPDATE workflow_runs SET
    status=CASE WHEN status='completed' OR NEW.type='run_completed' THEN 'completed'
      WHEN NEW.type='run_failed' THEN 'failed'
      WHEN NEW.type IN ('question','run_paused') THEN 'paused'
      WHEN NEW.type IN ('run_started','stage_started','answer','stage_completed') THEN 'running'
      ELSE status END,
    last_cursor=NEW.sequence, updated_at=NEW.received_at
  WHERE project_id=NEW.project_id AND run_id=NEW.run_id;
  INSERT INTO workflow_notifications(id,project_id,run_id,workflow_id,message,created_at)
    SELECT NEW.event_id, NEW.project_id, NEW.run_id, workflow_id, json_extract(NEW.payload,'$.message'), NEW.received_at
    FROM workflow_runs WHERE project_id=NEW.project_id AND run_id=NEW.run_id AND NEW.type='run_completed'
    ON CONFLICT(project_id,run_id) DO NOTHING;
END;
--> statement-breakpoint
-- One-time migration backfill. Normal requests never scan old event histories.
WITH bounded_runs AS (
  SELECT r.*, COALESCE((SELECT MIN(e.sequence) FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.type='run_completed'),9223372036854775807) AS completed_sequence FROM workflow_runs r
)
INSERT INTO workflow_run_progress(project_id,run_id,stage_id,agent_id,stage_status,attempt_count,completed_attempt_count,question,summary,notice_status,updated_at)
SELECT r.project_id,r.run_id,
  (SELECT json_extract(e.payload,'$.stageId') FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('stage_started','stage_completed','question','run_paused','run_failed') AND json_extract(e.payload,'$.stageId') IS NOT NULL ORDER BY e.sequence DESC LIMIT 1),
  (SELECT json_extract(e.payload,'$.agentId') FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('stage_started','stage_completed','question','run_paused','run_failed') AND json_extract(e.payload,'$.agentId') IS NOT NULL ORDER BY e.sequence DESC LIMIT 1),
  CASE WHEN r.status='completed' THEN 'completed' WHEN r.status='failed' THEN 'failed'
    WHEN r.status='paused' THEN COALESCE((SELECT CASE WHEN e.type IN ('stage_completed','question') AND COALESCE(json_extract(e.payload,'$.status'),CASE WHEN e.type='question' THEN 'needs_input' END) IN ('needs_input','revise') THEN COALESCE(json_extract(e.payload,'$.status'),'needs_input') ELSE 'paused' END FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('stage_started','stage_completed','question','answer','run_started','run_failed') ORDER BY e.sequence DESC LIMIT 1),'paused')
    ELSE (SELECT CASE e.type WHEN 'stage_started' THEN 'running' WHEN 'stage_completed' THEN COALESCE(json_extract(e.payload,'$.status'),'completed') ELSE 'queued' END FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('stage_started','stage_completed','answer','run_started') ORDER BY e.sequence DESC LIMIT 1) END,
  (SELECT COUNT(*) FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type='stage_started'),
  (SELECT COUNT(*) FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type='stage_completed'),
  CASE WHEN r.status='completed' THEN NULL ELSE (SELECT CASE WHEN e.type='question' THEN json_extract(e.payload,'$.message') ELSE NULL END FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('question','answer','stage_started','run_completed') ORDER BY e.sequence DESC LIMIT 1) END,
  (SELECT json_extract(e.payload,'$.message') FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.sequence<=r.completed_sequence AND e.type IN ('stage_completed','run_completed','run_failed') ORDER BY e.sequence DESC LIMIT 1),
  (SELECT CASE json_extract(e.payload,'$.status') WHEN 'notice_delivered' THEN 'delivered' ELSE 'failed' END FROM workflow_events e WHERE e.project_id=r.project_id AND e.run_id=r.run_id AND e.type='progress' AND json_extract(e.payload,'$.status') IN ('notice_delivered','notice_failed') ORDER BY e.sequence DESC LIMIT 1),
  r.updated_at
FROM bounded_runs r WHERE NOT EXISTS (SELECT 1 FROM workflow_run_progress p WHERE p.project_id=r.project_id AND p.run_id=r.run_id);
--> statement-breakpoint
INSERT INTO workflow_notifications(id,project_id,run_id,workflow_id,message,created_at)
SELECT e.event_id,e.project_id,e.run_id,r.workflow_id,json_extract(e.payload,'$.message'),e.received_at
FROM workflow_events e JOIN workflow_runs r ON r.project_id=e.project_id AND r.run_id=e.run_id
WHERE e.type='run_completed' AND e.sequence=(SELECT MIN(c.sequence) FROM workflow_events c WHERE c.project_id=e.project_id AND c.run_id=e.run_id AND c.type='run_completed')
ON CONFLICT(project_id,run_id) DO NOTHING;
