import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';

let db: Database.Database;
let jobRepo: BackupJobRepository;
let locRepo: LocationRepository;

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
  jobRepo = new BackupJobRepository(db);
  locRepo = new LocationRepository(db);
});

afterEach(() => {
  db.close();
});

describe('BackupJobRepository', () => {
  function createLocation(name = 'Test', p = 'E:\\Backups'): string {
    return locRepo.create({ name, path: p }).id;
  }

  describe('create', () => {
    it('creates a backup job with locations', () => {
      const locId = createLocation();
      const job = jobRepo.create({
        name: 'Daily Docs',
        sourcePath: 'C:\\Users\\me\\Documents',
        sourceType: 'folder',
        frequencyType: 'daily',
        frequencyValue: { time: '02:00' },
        locationIds: [locId],
      });

      expect(job.id).toBeTruthy();
      expect(job.name).toBe('Daily Docs');
      expect(job.sourcePath).toBe('C:\\Users\\me\\Documents');
      expect(job.sourceType).toBe('folder');
      expect(job.frequencyType).toBe('daily');
      expect(job.frequencyValue).toEqual({ time: '02:00' });
      expect(job.isActive).toBe(true);
      expect(job.locationIds).toEqual([locId]);
    });

    it('creates a job with multiple locations', () => {
      const loc1 = createLocation('SSD', 'E:\\Backups');
      const loc2 = createLocation('HDD', 'F:\\Backups');
      const job = jobRepo.create({
        name: 'Multi-location',
        sourcePath: 'C:\\Data',
        sourceType: 'folder',
        frequencyType: 'manual',
        frequencyValue: null,
        locationIds: [loc1, loc2],
      });

      expect(job.locationIds.sort()).toEqual([loc1, loc2].sort());
    });

    it('creates a job with null frequency value for manual', () => {
      const locId = createLocation();
      const job = jobRepo.create({
        name: 'Manual Backup',
        sourcePath: 'C:\\file.txt',
        sourceType: 'file',
        frequencyType: 'manual',
        frequencyValue: null,
        locationIds: [locId],
      });

      expect(job.frequencyValue).toBeNull();
    });
  });

  describe('findAll', () => {
    it('returns all jobs sorted by name', () => {
      const locId = createLocation();
      jobRepo.create({ name: 'Zebra', sourcePath: 'C:\\z', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [locId] });
      jobRepo.create({ name: 'Alpha', sourcePath: 'C:\\a', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [locId] });

      const all = jobRepo.findAll();
      expect(all.length).toBe(2);
      expect(all[0].name).toBe('Alpha');
    });
  });

  describe('findById', () => {
    it('returns null for non-existent', () => {
      expect(jobRepo.findById('nope')).toBeNull();
    });
  });

  describe('update', () => {
    it('updates name and frequency', () => {
      const locId = createLocation();
      const job = jobRepo.create({ name: 'Old', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [locId] });

      const updated = jobRepo.update(job.id, {
        name: 'New Name',
        frequencyType: 'daily',
        frequencyValue: { time: '03:00' },
      });

      expect(updated!.name).toBe('New Name');
      expect(updated!.frequencyType).toBe('daily');
      expect(updated!.frequencyValue).toEqual({ time: '03:00' });
    });

    it('updates location associations', () => {
      const loc1 = createLocation('One', 'E:\\One');
      const loc2 = createLocation('Two', 'F:\\Two');
      const job = jobRepo.create({ name: 'Test', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [loc1] });

      const updated = jobRepo.update(job.id, { locationIds: [loc2] });
      expect(updated!.locationIds).toEqual([loc2]);
    });

    it('returns null for non-existent', () => {
      expect(jobRepo.update('nope', { name: 'Test' })).toBeNull();
    });
  });

  describe('updateRunTimestamps', () => {
    it('updates last and next run timestamps', () => {
      const locId = createLocation();
      const job = jobRepo.create({ name: 'Test', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'daily', frequencyValue: { time: '02:00' }, locationIds: [locId] });

      const now = new Date().toISOString();
      const next = new Date(Date.now() + 86400000).toISOString();
      jobRepo.updateRunTimestamps(job.id, now, next);

      const updated = jobRepo.findById(job.id)!;
      expect(updated.lastRunAt).toBe(now);
      expect(updated.nextRunAt).toBe(next);
    });
  });

  describe('delete', () => {
    it('deletes job and cascades to job_locations', () => {
      const locId = createLocation();
      const job = jobRepo.create({ name: 'Test', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [locId] });

      expect(jobRepo.delete(job.id)).toBe(true);
      expect(jobRepo.findById(job.id)).toBeNull();

      // Verify cascade
      const links = db.prepare('SELECT * FROM backup_job_locations WHERE job_id = ?').all(job.id);
      expect(links.length).toBe(0);
    });

    it('returns false for non-existent', () => {
      expect(jobRepo.delete('nope')).toBe(false);
    });
  });

  describe('findDue', () => {
    it('finds jobs due before given time', () => {
      const locId = createLocation();
      const job = jobRepo.create({ name: 'Due Job', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'daily', frequencyValue: { time: '02:00' }, locationIds: [locId] });

      const past = new Date(Date.now() - 3600000).toISOString();
      jobRepo.updateRunTimestamps(job.id, past, past);

      const due = jobRepo.findDue(new Date().toISOString());
      expect(due.length).toBe(1);
      expect(due[0].id).toBe(job.id);
    });

    it('does not find inactive jobs', () => {
      const locId = createLocation();
      const job = jobRepo.create({ name: 'Inactive', sourcePath: 'C:\\test', sourceType: 'folder', frequencyType: 'daily', frequencyValue: { time: '02:00' }, locationIds: [locId] });

      const past = new Date(Date.now() - 3600000).toISOString();
      jobRepo.updateRunTimestamps(job.id, past, past);
      jobRepo.update(job.id, { isActive: false });

      const due = jobRepo.findDue(new Date().toISOString());
      expect(due.length).toBe(0);
    });
  });
});
