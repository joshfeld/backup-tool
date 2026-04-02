import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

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

  const migrationsDir = path.join(__dirname, '.');
  const migrationFiles = getMigrationFiles(migrationsDir);

  for (const { version, filePath } of migrationFiles) {
    if (appliedVersions.has(version)) continue;

    const sql = fs.readFileSync(filePath, 'utf-8');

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

interface MigrationFile {
  version: number;
  filePath: string;
}

function getMigrationFiles(dir: string): MigrationFile[] {
  if (!fs.existsSync(dir)) return [];

  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => {
      const match = f.match(/^(\d+)_/);
      if (!match) return null;
      return {
        version: parseInt(match[1], 10),
        filePath: path.join(dir, f),
      };
    })
    .filter((m): m is MigrationFile => m !== null)
    .sort((a, b) => a.version - b.version);
}
