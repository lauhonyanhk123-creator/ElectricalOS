CREATE TABLE `cis_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`tax_month` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`submitted` integer DEFAULT true NOT NULL,
	`submitted_at` integer NOT NULL,
	`submitted_by` text,
	`hmrc_receipt_ref` text,
	`nil_return` integer DEFAULT false NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cis_submissions_tax_month_unique` ON `cis_submissions` (`tax_month`);--> statement-breakpoint
ALTER TABLE `clients` ADD `client_type` text DEFAULT 'commercial' NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `billing_address` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `payment_terms` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `cis_end_user` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `certificates` ADD `designer_name` text;--> statement-breakpoint
ALTER TABLE `certificates` ADD `constructor_name` text;--> statement-breakpoint
ALTER TABLE `certificates` ADD `distribution_boards` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `certificates` ADD `circuits` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `certificates` ADD `schedules` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `certificates` ADD `extent_and_limitations` text;--> statement-breakpoint
CREATE INDEX `certificates_job_id_idx` ON `certificates` (`job_id`);--> statement-breakpoint
CREATE INDEX `certificates_client_id_idx` ON `certificates` (`client_id`);--> statement-breakpoint
CREATE INDEX `certificates_test_equipment_id_idx` ON `certificates` (`test_equipment_id`);--> statement-breakpoint
CREATE INDEX `certificates_status_idx` ON `certificates` (`status`);--> statement-breakpoint
ALTER TABLE `quotes` ADD `vat_rate` real DEFAULT 0.2 NOT NULL;--> statement-breakpoint
ALTER TABLE `quotes` ADD `reverse_charge` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `quotes` ADD `decline_reason` text;--> statement-breakpoint
CREATE INDEX `quotes_client_id_idx` ON `quotes` (`client_id`);--> statement-breakpoint
CREATE INDEX `quotes_job_id_idx` ON `quotes` (`job_id`);--> statement-breakpoint
CREATE INDEX `quotes_status_idx` ON `quotes` (`status`);--> statement-breakpoint
ALTER TABLE `invoices` ADD `labour_amount` real;--> statement-breakpoint
ALTER TABLE `invoices` ADD `materials_amount` real;--> statement-breakpoint
ALTER TABLE `invoices` ADD `vat_rate` real DEFAULT 0.2 NOT NULL;--> statement-breakpoint
ALTER TABLE `invoices` ADD `reverse_charge` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `invoices` ADD `line_items` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE INDEX `invoices_client_id_idx` ON `invoices` (`client_id`);--> statement-breakpoint
CREATE INDEX `invoices_job_id_idx` ON `invoices` (`job_id`);--> statement-breakpoint
CREATE INDEX `invoices_subcontractor_id_idx` ON `invoices` (`subcontractor_id`);--> statement-breakpoint
CREATE INDEX `invoices_status_idx` ON `invoices` (`status`);--> statement-breakpoint
ALTER TABLE `subcontractors` ADD `cis_verification_number` text;--> statement-breakpoint
ALTER TABLE `subcontractors` ADD `cis_verified_at` text;--> statement-breakpoint
ALTER TABLE `rams_records` ADD `method_sequence` text;--> statement-breakpoint
ALTER TABLE `rams_records` ADD `emergency_procedure` text;--> statement-breakpoint
ALTER TABLE `rams_records` ADD `live_work_permit_required` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `rams_job_id_idx` ON `rams_records` (`job_id`);--> statement-breakpoint
ALTER TABLE `timesheets` ADD `user_id` text;--> statement-breakpoint
ALTER TABLE `timesheets` ADD `overtime_hours` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `timesheets` ADD `status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `timesheets` ADD `approved_by` text;--> statement-breakpoint
ALTER TABLE `timesheets` ADD `approved_at` integer;--> statement-breakpoint
ALTER TABLE `timesheets` ADD `query_reason` text;--> statement-breakpoint
CREATE INDEX `timesheets_job_id_idx` ON `timesheets` (`job_id`);--> statement-breakpoint
CREATE INDEX `timesheets_work_date_idx` ON `timesheets` (`work_date`);--> statement-breakpoint
CREATE INDEX `timesheets_status_idx` ON `timesheets` (`status`);--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `subcontractor_id` text;--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `vat_rate` real DEFAULT 0.2 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `reverse_charge` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `line_items` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE INDEX `purchase_orders_job_id_idx` ON `purchase_orders` (`job_id`);--> statement-breakpoint
CREATE INDEX `purchase_orders_status_idx` ON `purchase_orders` (`status`);--> statement-breakpoint
CREATE INDEX `jobs_client_id_idx` ON `jobs` (`client_id`);--> statement-breakpoint
CREATE INDEX `jobs_status_idx` ON `jobs` (`status`);--> statement-breakpoint
CREATE INDEX `line_items_quote_id_idx` ON `line_items` (`quote_id`);--> statement-breakpoint
CREATE INDEX `documents_related_idx` ON `documents` (`related_to`,`related_id`);--> statement-breakpoint
CREATE INDEX `documents_expiry_idx` ON `documents` (`expiry_date`);--> statement-breakpoint
CREATE INDEX `audit_logs_created_at_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`);