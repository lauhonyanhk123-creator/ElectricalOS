CREATE TABLE `clients` (
	`id` text PRIMARY KEY NOT NULL,
	`company_name` text NOT NULL,
	`contact_name` text,
	`email` text,
	`phone` text,
	`address` text,
	`vat_number` text,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_number` text NOT NULL,
	`title` text NOT NULL,
	`client_id` text,
	`type` text,
	`site_address` text,
	`value` real,
	`start_date` text,
	`end_date` text,
	`status` text DEFAULT 'enquiry' NOT NULL,
	`progress_percent` integer DEFAULT 0 NOT NULL,
	`description` text,
	`lead_electrician` text,
	`engineer_count` integer,
	`part_p_notifiable` integer DEFAULT false NOT NULL,
	`dno_notification_ref` text,
	`supply_type` text,
	`certificate_required` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_job_number_unique` ON `jobs` (`job_number`);--> statement-breakpoint
CREATE TABLE `certificates` (
	`id` text PRIMARY KEY NOT NULL,
	`cert_number` text NOT NULL,
	`type` text NOT NULL,
	`job_id` text,
	`client_id` text,
	`site_address` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`outcome` text DEFAULT 'satisfactory' NOT NULL,
	`inspector_name` text,
	`qs_name` text,
	`test_equipment_id` text,
	`test_equipment_serial` text,
	`inspection_date` text,
	`next_inspection_date` text,
	`part_p_notifiable` integer DEFAULT false NOT NULL,
	`part_p_notified` integer DEFAULT false NOT NULL,
	`part_p_notified_date` text,
	`part_p_ref` text,
	`supply_type` text,
	`earthing_arrangement` text,
	`ze_value` real,
	`pfc_value` real,
	`circuit_count` integer,
	`c1_count` integer DEFAULT 0 NOT NULL,
	`c2_count` integer DEFAULT 0 NOT NULL,
	`c3_count` integer DEFAULT 0 NOT NULL,
	`fi_count` integer DEFAULT 0 NOT NULL,
	`observations` text DEFAULT '[]' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `certificates_cert_number_unique` ON `certificates` (`cert_number`);--> statement-breakpoint
CREATE TABLE `line_items` (
	`id` text PRIMARY KEY NOT NULL,
	`quote_id` text NOT NULL,
	`description` text NOT NULL,
	`quantity` real DEFAULT 0 NOT NULL,
	`unit` text DEFAULT 'No' NOT NULL,
	`unit_price` real DEFAULT 0 NOT NULL,
	`total` real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`quote_number` text NOT NULL,
	`client_id` text,
	`job_id` text,
	`title` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`subtotal` real DEFAULT 0 NOT NULL,
	`vat_amount` real DEFAULT 0 NOT NULL,
	`total_amount` real DEFAULT 0 NOT NULL,
	`valid_until` text,
	`notes` text,
	`sent_at` integer,
	`share_token` text,
	`approved_by_name` text,
	`approved_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_quote_number_unique` ON `quotes` (`quote_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_share_token_unique` ON `quotes` (`share_token`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_number` text NOT NULL,
	`client_id` text,
	`job_id` text,
	`quote_id` text,
	`subcontractor_id` text,
	`subtotal` real DEFAULT 0 NOT NULL,
	`vat_amount` real DEFAULT 0 NOT NULL,
	`total_amount` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`issued_date` text NOT NULL,
	`due_date` text,
	`paid_at` integer,
	`notes` text,
	`cis_deduction` real,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_invoice_number_unique` ON `invoices` (`invoice_number`);--> statement-breakpoint
CREATE TABLE `subcontractors` (
	`id` text PRIMARY KEY NOT NULL,
	`company_name` text NOT NULL,
	`contact_name` text,
	`email` text,
	`phone` text,
	`utr_number` text,
	`cis_status` text DEFAULT 'unverified' NOT NULL,
	`cis_deduction_rate` real DEFAULT 30 NOT NULL,
	`trade` text,
	`ecs_card_number` text,
	`ecs_card_expiry` text,
	`eighteenth_edition` integer DEFAULT false NOT NULL,
	`testing_qual` text,
	`scheme_membership` text,
	`scheme_number` text,
	`public_liability_expiry` text,
	`address` text,
	`notes` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`status` text DEFAULT 'valid' NOT NULL,
	`expiry_date` text,
	`issued_date` text,
	`related_to` text DEFAULT 'company' NOT NULL,
	`related_id` text,
	`related_name` text,
	`notes` text,
	`file_path` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `schedule_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text,
	`title` text NOT NULL,
	`start_datetime` integer NOT NULL,
	`end_datetime` integer NOT NULL,
	`engineer_count` integer DEFAULT 1 NOT NULL,
	`equipment_assigned` text,
	`lead_electrician` text,
	`notes` text,
	`type` text DEFAULT 'site_work' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`serial_number` text,
	`registration` text,
	`category` text NOT NULL,
	`make` text,
	`model` text,
	`year` integer,
	`status` text DEFAULT 'available' NOT NULL,
	`current_job_id` text,
	`assigned_to` text,
	`calibration_due` text,
	`calibration_cert_no` text,
	`pat_due` text,
	`service_due` text,
	`mot_due` text,
	`thorough_exam_due` text,
	`notes` text,
	`daily_rate` real,
	`owned` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rams_records` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text,
	`title` text NOT NULL,
	`activity` text NOT NULL,
	`risk_level` text DEFAULT 'medium' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`hazards` text DEFAULT '[]' NOT NULL,
	`ppe` text DEFAULT '[]' NOT NULL,
	`briefed_at` integer,
	`briefed_by` text,
	`attendees` text DEFAULT '[]' NOT NULL,
	`review_date` text,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rate_book` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`unit` text NOT NULL,
	`labour_rate` real DEFAULT 0 NOT NULL,
	`material_rate` real DEFAULT 0 NOT NULL,
	`equipment_rate` real DEFAULT 0 NOT NULL,
	`total_rate` real DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_bill_map` (
	`purchase_order_id` text PRIMARY KEY NOT NULL,
	`xero_bill_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_client_map` (
	`client_id` text PRIMARY KEY NOT NULL,
	`xero_contact_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`tenant_name` text,
	`access_token` text NOT NULL,
	`refresh_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`sales_account_code` text,
	`purchases_account_code` text,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_credit_note_map` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`xero_credit_note_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_invoice_map` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`xero_invoice_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_quote_map` (
	`quote_id` text PRIMARY KEY NOT NULL,
	`xero_quote_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_supplier_map` (
	`subcontractor_id` text PRIMARY KEY NOT NULL,
	`xero_contact_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `xero_sync_log` (
	`id` text PRIMARY KEY NOT NULL,
	`direction` text NOT NULL,
	`resource` text NOT NULL,
	`succeeded` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`detail` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quickbooks_client_map` (
	`client_id` text PRIMARY KEY NOT NULL,
	`quickbooks_customer_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quickbooks_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`realm_id` text NOT NULL,
	`company_name` text,
	`access_token` text NOT NULL,
	`refresh_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quickbooks_invoice_map` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`quickbooks_invoice_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quickbooks_quote_map` (
	`quote_id` text PRIMARY KEY NOT NULL,
	`quickbooks_estimate_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sage_client_map` (
	`client_id` text PRIMARY KEY NOT NULL,
	`sage_contact_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sage_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`business_name` text,
	`access_token` text NOT NULL,
	`refresh_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sage_invoice_map` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`sage_invoice_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sage_quote_map` (
	`quote_id` text PRIMARY KEY NOT NULL,
	`sage_quote_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `freeagent_client_map` (
	`client_id` text PRIMARY KEY NOT NULL,
	`freeagent_contact_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `freeagent_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`company_name` text,
	`access_token` text NOT NULL,
	`refresh_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `freeagent_invoice_map` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`freeagent_invoice_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `freeagent_quote_map` (
	`quote_id` text PRIMARY KEY NOT NULL,
	`freeagent_estimate_id` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `company_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `timesheets` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text,
	`worker_name` text NOT NULL,
	`work_date` text NOT NULL,
	`hours_worked` real DEFAULT 8 NOT NULL,
	`day_rate` real,
	`cost` real,
	`description` text,
	`created_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `purchase_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`po_number` text NOT NULL,
	`job_id` text,
	`supplier` text NOT NULL,
	`description` text NOT NULL,
	`amount` real DEFAULT 0 NOT NULL,
	`vat_amount` real DEFAULT 0 NOT NULL,
	`total_amount` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`order_date` text NOT NULL,
	`expected_delivery` text,
	`delivery_date` text,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_orders_po_number_unique` ON `purchase_orders` (`po_number`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`changes` text,
	`user_id` text,
	`user_name` text,
	`user_email` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `id_counters` (
	`key` text PRIMARY KEY NOT NULL,
	`value` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`issuer` text DEFAULT '' NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_issuer_account_id_unique` ON `account` (`issuer`,`account_id`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`token` text NOT NULL,
	`invited_by` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_unique` ON `invitations` (`token`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text DEFAULT 'electrician' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
