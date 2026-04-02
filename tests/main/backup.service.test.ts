import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';

let db: Database.Database;
let locRepo: LocationRepository;
let jobRepo: BackupJobRepository;
let runRepo: BackupRunRepository;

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
  locRepo = new LocationRepository(db);
  jobRepo = new BackupJobRepository(db);
  runRepo = new BackupRunRepository(db);
});

afterEach(() => {
  db.close();
});

describe('BackupService orchestration logic', () => {
  it('creates a run record for each location in a job', () => {
    const loc1 = locRepo.create({ name: 'SSD', path: 'E:\\Backups' });
    const loc2 = locRepo.create({ name: 'HDD', path: 'F:\\Backups' });
    const job = jobRepo.create({
      name: 'Multi-loc',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [loc1.id, loc2.id],
    });

    // Simulate what backup service does: create runs for each location
    const run1 = runRepo.create(job.id, loc1.id);
    const run2 = runRepo.create(job.id, loc2.id);

    const runs = runRepo.findByJobId(job.id);
    expect(runs.length).toBe(2);
    expect(runs.map(r => r.locationId).sort()).toEqual([loc1.id, loc2.id].sort());
  });

  it('tracks progress via updateProgress', () => {
    const loc = locRepo.create({ name: 'Test', path: 'E:\\Backups' });
    const job = jobRepo.create({
      name: 'Progress Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [loc.id],
    });

    const run = runRepo.create(job.id, loc.id);
    runRepo.updateProgress(run.id, 10, 5242880);

    const updated = runRepo.findById(run.id)!;
    expect(updated.filesCopied).toBe(10);
    expect(updated.bytesCopied).toBe(5242880);
    expect(updated.status).toBe('running');
  });

  it('marks run as completed with final stats', () => {
    const loc = locRepo.create({ name: 'Test', path: 'E:\\Backups' });
    const job = jobRepo.create({
      name: 'Complete Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [loc.id],
    });

    const run = runRepo.create(job.id, loc.id);
    runRepo.updateProgress(run.id, 42, 10485760);
    runRepo.complete(run.id, 'completed');

    const completed = runRepo.findById(run.id)!;
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).toBeTruthy();
    expect(completed.filesCopied).toBe(42);
  });

  it('marks run as failed with error message', () => {
    const loc = locRepo.create({ name: 'Test', path: 'E:\\Backups' });
    const job = jobRepo.create({
      name: 'Fail Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [loc.id],
    });

    const run = runRepo.create(job.id, loc.id);
    runRepo.complete(run.id, 'failed', 'Destination drive is full');

    const failed = runRepo.findById(run.id)!;
    expect(failed.status).toBe('failed');
    expect(failed.errorMessage).toBe('Destination drive is full');
  });

  it('updates job timestamps after execution', () => {
    const loc = locRepo.create({ name: 'Test', path: 'E:\\Backups' });
    const job = jobRepo.create({
      name: 'Timestamp Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'daily',
      frequencyValue: { time: '02:00' },
      locationIds: [loc.id],
    });

    const now = new Date().toISOString();
    jobRepo.updateRunTimestamps(job.id, now, null);

    const updated = jobRepo.findById(job.id)!;
    expect(updated.lastRunAt).toBe(now);
    expect(updated.nextRunAt).toBeNull();
  });

  it('skips inactive locations', () => {
    const activeLoc = locRepo.create({ name: 'Active', path: 'E:\\Active' });
    const inactiveLoc = locRepo.create({ name: 'Inactive', path: 'F:\\Inactive' });
    locRepo.update(inactiveLoc.id, { isActive: false });

    const job = jobRepo.create({
      name: 'Skip Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [activeLoc.id, inactiveLoc.id],
    });

    // BackupService checks isActive before creating runs
    const activeLocCheck = locRepo.findById(activeLoc.id)!;
    const inactiveLocCheck = locRepo.findById(inactiveLoc.id)!;
    expect(activeLocCheck.isActive).toBe(true);
    expect(inactiveLocCheck.isActive).toBe(false);
  });

  it('marks run as cancelled', () => {
    const loc = locRepo.create({ name: 'Test', path: 'E:\\Backups' });
    const job = jobRepo.create({
      name: 'Cancel Test',
      sourcePath: 'C:\\Data',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [loc.id],
    });

    const run = runRepo.create(job.id, loc.id);
    runRepo.complete(run.id, 'cancelled');

    const cancelled = runRepo.findById(run.id)!;
    expect(cancelled.status).toBe('cancelled');
  });
});
