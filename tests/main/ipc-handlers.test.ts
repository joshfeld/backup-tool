import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import {
  CreateLocationSchema,
  UpdateLocationSchema,
  CreateBackupJobSchema,
  UpdateBackupJobSchema,
  UuidSchema,
} from '../../src/shared/validation';
import { validateAbsolutePath } from '../../src/main/utils/paths';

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

describe('IPC Handler Logic', () => {
  describe('Location handlers', () => {
    it('validates and creates a location', () => {
      const dto = CreateLocationSchema.parse({
        name: 'Test Drive',
        path: 'E:\\Backups',
      });
      expect(validateAbsolutePath(dto.path)).toBe(true);
      const loc = locRepo.create(dto);
      expect(loc.name).toBe('Test Drive');
    });

    it('rejects location creation with traversal path', () => {
      expect(() =>
        CreateLocationSchema.parse({
          name: 'Evil',
          path: 'C:\\Users\\..\\Admin',
        })
      ).toThrow();
    });

    it('rejects location creation with relative path', () => {
      expect(() =>
        CreateLocationSchema.parse({
          name: 'Relative',
          path: 'relative/path',
        })
      ).toThrow();
    });

    it('validates update with partial data', () => {
      const dto = UpdateLocationSchema.parse({ name: 'Updated Name' });
      expect(dto.name).toBe('Updated Name');
      expect(dto.path).toBeUndefined();
    });

    it('rejects update with empty object', () => {
      expect(() => UpdateLocationSchema.parse({})).toThrow();
    });

    it('validates UUID for location operations', () => {
      expect(() => UuidSchema.parse('not-a-uuid')).toThrow();
      expect(UuidSchema.parse('550e8400-e29b-41d4-a716-446655440000')).toBe(
        '550e8400-e29b-41d4-a716-446655440000'
      );
    });
  });

  describe('Backup job handlers', () => {
    it('validates and creates a backup job', () => {
      const locId = locRepo.create({ name: 'Test', path: 'E:\\Backups' }).id;
      const dto = CreateBackupJobSchema.parse({
        name: 'Daily Backup',
        sourcePath: 'C:\\Users\\me\\Documents',
        sourceType: 'folder',
        frequencyType: 'daily',
        frequencyValue: { time: '02:00' },
        locationIds: [locId],
      });

      expect(validateAbsolutePath(dto.sourcePath)).toBe(true);
      const job = jobRepo.create(dto);
      expect(job.name).toBe('Daily Backup');
      expect(job.locationIds).toContain(locId);
    });

    it('rejects job with invalid source type', () => {
      expect(() =>
        CreateBackupJobSchema.parse({
          name: 'Bad',
          sourcePath: 'C:\\test',
          sourceType: 'symlink',
          frequencyType: 'manual',
          frequencyValue: null,
          locationIds: ['550e8400-e29b-41d4-a716-446655440000'],
        })
      ).toThrow();
    });

    it('rejects job with no location IDs', () => {
      expect(() =>
        CreateBackupJobSchema.parse({
          name: 'No Locs',
          sourcePath: 'C:\\test',
          sourceType: 'folder',
          frequencyType: 'manual',
          frequencyValue: null,
          locationIds: [],
        })
      ).toThrow();
    });

    it('rejects job with non-UUID location IDs', () => {
      expect(() =>
        CreateBackupJobSchema.parse({
          name: 'Bad UUID',
          sourcePath: 'C:\\test',
          sourceType: 'folder',
          frequencyType: 'manual',
          frequencyValue: null,
          locationIds: ['sql-injection-attempt'],
        })
      ).toThrow();
    });

    it('validates update with partial fields', () => {
      const dto = UpdateBackupJobSchema.parse({
        frequencyType: 'weekly',
        frequencyValue: { day: 'monday', time: '03:00' },
      });
      expect(dto.frequencyType).toBe('weekly');
    });

    it('rejects update with invalid frequency type', () => {
      expect(() =>
        UpdateBackupJobSchema.parse({ frequencyType: 'every-second' })
      ).toThrow();
    });
  });

  describe('Run history handler', () => {
    it('returns run history for a valid job', () => {
      const locId = locRepo.create({ name: 'Test', path: 'E:\\Backups' }).id;
      const job = jobRepo.create({
        name: 'Test Job',
        sourcePath: 'C:\\Data',
        sourceType: 'folder',
        frequencyType: 'manual',
        frequencyValue: null,
        locationIds: [locId],
      });

      runRepo.create(job.id, locId);
      runRepo.create(job.id, locId);

      const history = runRepo.findByJobId(job.id);
      expect(history.length).toBe(2);
    });
  });

  describe('Path validation security', () => {
    it('rejects paths with ..', () => {
      expect(validateAbsolutePath('C:\\Users\\..\\Admin')).toBe(false);
    });

    it('rejects relative paths', () => {
      expect(validateAbsolutePath('relative/path')).toBe(false);
    });

    it('accepts valid Windows absolute path', () => {
      expect(validateAbsolutePath('C:\\Users\\me\\Documents')).toBe(true);
    });

    it('accepts valid Unix absolute path', () => {
      expect(validateAbsolutePath('/home/user/backups')).toBe(true);
    });

    it('rejects empty path', () => {
      expect(validateAbsolutePath('')).toBe(false);
    });
  });
});
