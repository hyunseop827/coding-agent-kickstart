CREATE TABLE `workflow_events` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`event_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`received_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `workflow_projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_events_project_event_idx` ON `workflow_events` (`project_id`,`event_id`);--> statement-breakpoint
CREATE INDEX `workflow_events_run_sequence_idx` ON `workflow_events` (`project_id`,`run_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `workflow_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workflow_projects_owner_idx` ON `workflow_projects` (`owner_id`);--> statement-breakpoint
CREATE TABLE `workflow_runs` (
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`workflow_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`last_cursor` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`project_id`, `run_id`),
	FOREIGN KEY (`project_id`) REFERENCES `workflow_projects`(`id`) ON UPDATE no action ON DELETE no action
);
