-- Folder names and file patterns a folder job skips, as JSON arrays
ALTER TABLE backup_jobs ADD COLUMN exclude_folders TEXT NOT NULL DEFAULT '[]';
ALTER TABLE backup_jobs ADD COLUMN exclude_files TEXT NOT NULL DEFAULT '[]';
