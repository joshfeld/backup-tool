-- Backup locations (destinations)
CREATE TABLE IF NOT EXISTS locations (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    path        TEXT NOT NULL UNIQUE,
    is_active   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Backup job definitions
CREATE TABLE IF NOT EXISTS backup_jobs (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    source_path     TEXT NOT NULL,
    source_type     TEXT NOT NULL CHECK(source_type IN ('folder', 'file')),
    frequency_type  TEXT NOT NULL CHECK(frequency_type IN ('manual', 'interval', 'daily', 'weekly', 'monthly', 'cron')),
    frequency_value TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1,
    last_run_at     TEXT,
    next_run_at     TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Many-to-many: which locations each job targets
CREATE TABLE IF NOT EXISTS backup_job_locations (
    job_id      TEXT NOT NULL REFERENCES backup_jobs(id) ON DELETE CASCADE,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    PRIMARY KEY (job_id, location_id)
);

-- History of actual backup executions
CREATE TABLE IF NOT EXISTS backup_runs (
    id              TEXT PRIMARY KEY,
    job_id          TEXT NOT NULL REFERENCES backup_jobs(id) ON DELETE CASCADE,
    location_id     TEXT NOT NULL REFERENCES locations(id),
    status          TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
    started_at      TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at    TEXT,
    files_copied    INTEGER DEFAULT 0,
    bytes_copied    INTEGER DEFAULT 0,
    error_message   TEXT
);

CREATE INDEX IF NOT EXISTS idx_runs_job ON backup_runs(job_id);
CREATE INDEX IF NOT EXISTS idx_runs_status ON backup_runs(status);
