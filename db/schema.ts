import { integer, primaryKey, sqliteTable, text, uniqueIndex, index } from "drizzle-orm/sqlite-core";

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
}, table => [primaryKey({columns: [table.projectId, table.runId]})]);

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
