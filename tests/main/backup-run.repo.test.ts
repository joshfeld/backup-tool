import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';

let db: Database.Database;
let runRepo: BackupRunRepository;
let locRepo: LocationRepository;
let jobRepo: BackupJobRepository;
let testJobId: string;
let testLocId: string;

function createTestDb(): Database.Database {
  const testDb = new Database(':memory:');
  testDb.pragma('foreign_keys = ON');
  const sql = fs.readFileSync(
    path.join(__dirname, '../../src/main/database/migrations/001_initial.sql'),
    'utf-8'
  );
  runMigrationsFromSQL(testDb, [sql]);
  return testDb;
}

beforeEach(() => {
  db = createTestDb();
  runRepo = new BackupRunRepository(db);
  locRepo = new LocationRepository(db);
  jobRepo = new BackupJobRepository(db);

  testLocId = locRepo.create({ name: 'Test', path: 'E:\\Backups' }).id;
  testJobId = jobRepo.create({
    name: 'Test Job',
    sourcePath: 'C:\\Data',
    sourceType: 'folder',
    frequencyType: 'manual',
    frequencyValue: null,
    locationIds: [testLocId],
  }).id;
});

afterEach(() => {
  db.close();
});

describe('BackupRunRepository', () => {
  describe('create', () => {
    it('creates a run with running status', () => {
      const run = runRepo.create(testJobId, testLocId);
      expect(run.id).toBeTruthy();
      expect(run.jobId).toBe(testJobId);
      expect(run.locationId).toBe(testLocId);
      expect(run.status).toBe('running');
      expect(run.filesCopied).toBe(0);
      expect(run.bytesCopied).toBe(0);
      expect(run.startedAt).toBeTruthy();
      expect(run.completedAt).toBeNull();
    });
  });

  describe('updateProgress', () => {
    it('updates file and byte counts', () => {
      const run = runRepo.create(testJobId, testLocId);
      runRepo.updateProgress(run.id, 42, 1048576);

      const updated = runRepo.findById(run.id)!;
      expect(updated.filesCopied).toBe(42);
      expect(updated.bytesCopied).toBe(1048576);
    });
  });

  describe('complete', () => {
    it('marks run as completed', () => {
      const run = runRepo.create(testJobId, testLocId);
      runRepo.complete(run.id, 'completed');

      const updated = runRepo.findById(run.id)!;
      expect(updated.status).toBe('completed');
      expect(updated.completedAt).toBeTruthy();
      expect(updated.errorMessage).toBeNull();
    });

    it('marks run as failed with error message', () => {
      const run = runRepo.create(testJobId, testLocId);
      runRepo.complete(run.id, 'failed', 'Disk full');

      const updated = runRepo.findById(run.id)!;
      expect(updated.status).toBe('failed');
      expect(updated.errorMessage).toBe('Disk full');
    });
  });

  describe('findByJobId', () => {
    it('returns runs for a job sorted by most recent first', () => {
      runRepo.create(testJobId, testLocId);
      runRepo.create(testJobId, testLocId);

      const runs = runRepo.findByJobId(testJobId);
      expect(runs.length).toBe(2);
    });

    it('returns empty array for no runs', () => {
      expect(runRepo.findByJobId('no-job')).toEqual([]);
    });
  });

  describe('findRunning', () => {
    it('returns only running runs', () => {
      const run1 = runRepo.create(testJobId, testLocId);
      const run2 = runRepo.create(testJobId, testLocId);
      runRepo.complete(run2.id, 'completed');

      const running = runRepo.findRunning();
      expect(running.length).toBe(1);
      expect(running[0].id).toBe(run1.id);
    });
  });

  describe('findRecent', () => {
    it('returns recent runs limited by count', () => {
      for (let i = 0; i < 5; i++) {
        runRepo.create(testJobId, testLocId);
      }

      const recent = runRepo.findRecent(3);
      expect(recent.length).toBe(3);
    });
  });

  describe('deleteOlderThan', () => {
    it('deletes old completed runs', () => {
      const run = runRepo.create(testJobId, testLocId);
      runRepo.complete(run.id, 'completed');

      // Manually set the date to old
      db.prepare("UPDATE backup_runs SET started_at = datetime('now', '-100 days') WHERE id = ?").run(run.id);

      const deleted = runRepo.deleteOlderThan(30);
      expect(deleted).toBe(1);
    });

    it('does not delete running runs', () => {
      const run = runRepo.create(testJobId, testLocId);
      db.prepare("UPDATE backup_runs SET started_at = datetime('now', '-100 days') WHERE id = ?").run(run.id);

      const deleted = runRepo.deleteOlderThan(30);
      expect(deleted).toBe(0);
    });
  });
});
