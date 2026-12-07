-- How many days a folder job keeps files its mirror would delete or replace; 0 keeps none
ALTER TABLE backup_jobs ADD COLUMN keep_removed_days INTEGER NOT NULL DEFAULT 30;
