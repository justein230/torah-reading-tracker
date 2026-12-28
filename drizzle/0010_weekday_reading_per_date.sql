DROP INDEX `weekday_readings_weekday_aliyah_id_unique`;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_weekday_readings_aliyah_date` ON `weekday_readings` (`weekday_aliyah_id`,`date_read`);