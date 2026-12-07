import Database from 'better-sqlite3';
import initialMigration from './001_initial.sql?raw';
import runOutputLogMigration from './002_run_output_log.sql?raw';
import runDestPathMigration from './003_run_dest_path.sql?raw';
import settingsMigration from './004_settings.sql?raw';
import runDismissedMigration from './005_run_dismissed.sql?raw';
import jobKeepRemovedMigration from './006_job_keep_removed.sql?raw';
import jobExclusionsMigration from './007_job_exclusions.sql?raw';

const migrations: { version: number; sql: string }[] = [
  { version: 1, sql: initialMigration },
  { version: 2, sql: runOutputLogMigration },
  { version: 3, sql: runDestPathMigration },
  { version: 4, sql: settingsMigration },
  { version: 5, sql: runDismissedMigration },
  { version: 6, sql: jobKeepRemovedMigration },
  { version: 7, sql: jobExclusionsMigration },
];

export function runMigrations(db: Database.Database): void {
  // Create migrations tracking table
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const appliedVersions = new Set(
    db.prepare('SELECT version FROM schema_migrations').all()
      .map((row: any) => row.version as number)
  );

  for (const { version, sql } of migrations) {
    if (appliedVersions.has(version)) continue;

    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
    })();
  }
}

export function runMigrationsFromSQL(db: Database.Database, sqlStatements: string[]): void {
  // Create migrations tracking table
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  for (let i = 0; i < sqlStatements.length; i++) {
    const version = i + 1;
    db.transaction(() => {
      db.exec(sqlStatements[i]);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
    })();
  }
}
