CREATE TABLE `job_assignments` (
	`job_id` text NOT NULL,
	`user_id` text NOT NULL,
	`assigned_at` integer NOT NULL,
	PRIMARY KEY(`job_id`, `user_id`),
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `job_assignments_user_id_idx` ON `job_assignments` (`user_id`);--> statement-breakpoint
ALTER TABLE `quotes` ADD `share_token_expires_at` integer;--> statement-breakpoint
ALTER TABLE `documents` ADD `visibility` text DEFAULT 'manager' NOT NULL;--> statement-breakpoint
CREATE INDEX `timesheets_user_id_idx` ON `timesheets` (`user_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_id_idx` ON `audit_logs` (`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_user_id_idx` ON `audit_logs` (`user_id`);--> statement-breakpoint
CREATE INDEX `invitations_email_idx` ON `invitations` (`email`);