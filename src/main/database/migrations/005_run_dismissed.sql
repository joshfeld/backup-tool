-- When the user dismissed a failed run, so it no longer needs attention
ALTER TABLE backup_runs ADD COLUMN dismissed_at TEXT;
