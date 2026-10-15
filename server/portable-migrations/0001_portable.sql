CREATE TABLE IF NOT EXISTS workflow_projects (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS workflow_projects_owner_idx ON workflow_projects(owner_id);
CREATE TABLE IF NOT EXISTS workflow_runs (project_id TEXT NOT NULL REFERENCES workflow_projects(id), run_id TEXT NOT NULL, workflow_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_cursor INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(project_id,run_id));
CREATE TABLE IF NOT EXISTS workflow_events (sequence INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, project_id TEXT NOT NULL REFERENCES workflow_projects(id), run_id TEXT NOT NULL, event_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, received_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_events_project_event_idx ON workflow_events(project_id,event_id);
CREATE INDEX IF NOT EXISTS workflow_events_run_sequence_idx ON workflow_events(project_id,run_id,sequence);
CREATE TABLE IF NOT EXISTS portable_sessions (token_hash TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, expires_at INTEGER NOT NULL, secret_version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS portable_tokens (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL REFERENCES workflow_projects(id), token_hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS portable_tokens_project_idx ON portable_tokens(project_id);
