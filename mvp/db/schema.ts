import { integer, primaryKey, sqliteTable, text, uniqueIndex, index, foreignKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const workflowProjects = sqliteTable("workflow_projects", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [index("workflow_projects_owner_idx").on(table.ownerId)]);

export const workflowRuns = sqliteTable("workflow_runs", {
  projectId: text("project_id").notNull().references(() => workflowProjects.id),
  runId: text("run_id").notNull(),
  workflowId: text("workflow_id").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  lastCursor: integer("last_cursor").notNull().default(0),
}, table => [primaryKey({columns: [table.projectId, table.runId]}), index("workflow_runs_project_updated_idx").on(table.projectId, sql`${table.updatedAt} DESC`, table.runId)]);

export const workflowEvents = sqliteTable("workflow_events", {
  sequence: integer("sequence").primaryKey({autoIncrement: true}),
  projectId: text("project_id").notNull().references(() => workflowProjects.id),
  runId: text("run_id").notNull(),
  eventId: text("event_id").notNull(),
  type: text("type").notNull(),
  payload: text("payload").notNull(),
  receivedAt: text("received_at").notNull(),
}, table => [
  uniqueIndex("workflow_events_project_event_idx").on(table.projectId, table.eventId),
  index("workflow_events_run_sequence_idx").on(table.projectId, table.runId, table.sequence),
]);

export const workflowRunProgress = sqliteTable("workflow_run_progress", {
  projectId: text("project_id").notNull(), runId: text("run_id").notNull(),
  stageId: text("stage_id"), agentId: text("agent_id"), stageStatus: text("stage_status"),
  attemptCount: integer("attempt_count").notNull().default(0), completedAttemptCount: integer("completed_attempt_count").notNull().default(0),
  question: text("question"), summary: text("summary"), noticeStatus: text("notice_status"), updatedAt: text("updated_at").notNull(),
}, table => [primaryKey({columns: [table.projectId, table.runId]}), foreignKey({columns: [table.projectId, table.runId], foreignColumns: [workflowRuns.projectId, workflowRuns.runId]})]);

export const workflowNotifications = sqliteTable("workflow_notifications", {
  id: text("id").notNull(), projectId: text("project_id").notNull(), runId: text("run_id").notNull(),
  workflowId: text("workflow_id").notNull(), message: text("message").notNull(), createdAt: text("created_at").notNull(), readAt: text("read_at"),
}, table => [
  primaryKey({columns: [table.projectId, table.id]}),
  uniqueIndex("workflow_notifications_project_run_idx").on(table.projectId, table.runId),
  foreignKey({columns: [table.projectId, table.runId], foreignColumns: [workflowRuns.projectId, workflowRuns.runId]}),
  index("workflow_notifications_project_created_idx").on(table.projectId, sql`(${table.readAt} IS NOT NULL)`, sql`${table.createdAt} DESC`, table.id),
  index("workflow_notifications_unread_idx").on(table.projectId, sql`${table.createdAt} DESC`, table.id).where(sql`${table.readAt} IS NULL`),
]);
