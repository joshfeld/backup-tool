import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const sql = fs.readFileSync(
    path.join(__dirname, '../../src/main/database/migrations/001_initial.sql'),
    'utf-8'
  );
  runMigrationsFromSQL(db, [sql]);
  return db;
}

describe('Database Migrations', () => {
  it('applies initial migration without error', () => {
    const db = createTestDb();
    expect(db).toBeTruthy();
    db.close();
  });

  it('creates all expected tables', () => {
    const db = createTestDb();
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    ).all() as any[];
    const tableNames = tables.map((t: any) => t.name).sort();
    expect(tableNames).toEqual([
      'backup_job_locations',
      'backup_jobs',
      'backup_runs',
      'locations',
      'schema_migrations',
    ]);
    db.close();
  });

  it('creates indexes on backup_runs', () => {
    const db = createTestDb();
    const indexes = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='backup_runs'"
    ).all() as any[];
    const indexNames = indexes.map((i: any) => i.name).sort();
    expect(indexNames).toContain('idx_runs_job');
    expect(indexNames).toContain('idx_runs_status');
    db.close();
  });

  it('enforces source_type check constraint', () => {
    const db = createTestDb();
    expect(() => {
      db.prepare(
        "INSERT INTO backup_jobs (id, name, source_path, source_type, frequency_type) VALUES ('1', 'test', '/test', 'invalid', 'manual')"
      ).run();
    }).toThrow();
    db.close();
  });

  it('enforces frequency_type check constraint', () => {
    const db = createTestDb();
    expect(() => {
      db.prepare(
        "INSERT INTO backup_jobs (id, name, source_path, source_type, frequency_type) VALUES ('1', 'test', '/test', 'folder', 'invalid')"
      ).run();
    }).toThrow();
    db.close();
  });

  it('enforces run status check constraint', () => {
    const db = createTestDb();
    // First insert a job and location for the foreign key
    db.prepare("INSERT INTO locations (id, name, path) VALUES ('loc1', 'Test', '/test')").run();
    db.prepare("INSERT INTO backup_jobs (id, name, source_path, source_type, frequency_type) VALUES ('job1', 'test', '/test', 'folder', 'manual')").run();
    expect(() => {
      db.prepare(
        "INSERT INTO backup_runs (id, job_id, location_id, status) VALUES ('run1', 'job1', 'loc1', 'invalid')"
      ).run();
    }).toThrow();
    db.close();
  });

  it('enforces unique path on locations', () => {
    const db = createTestDb();
    db.prepare("INSERT INTO locations (id, name, path) VALUES ('1', 'First', '/test')").run();
    expect(() => {
      db.prepare("INSERT INTO locations (id, name, path) VALUES ('2', 'Second', '/test')").run();
    }).toThrow();
    db.close();
  });

  it('tracks migration version', () => {
    const db = createTestDb();
    const versions = db.prepare('SELECT version FROM schema_migrations').all() as any[];
    expect(versions.length).toBe(1);
    expect(versions[0].version).toBe(1);
    db.close();
  });
});
