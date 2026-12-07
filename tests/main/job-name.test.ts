import { describe, it, expect, vi, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { getJobNameError, suggestJobName } from '../../src/shared/job-name';
import { CreateBackupJobSchema, UpdateBackupJobSchema } from '../../src/shared/validation';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { BackupService } from '../../src/main/services/backup.service';
import { spawnRobocopy } from '../../src/main/services/robocopy';

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }));
// Nothing is ever copied or deleted by these tests
vi.mock('../../src/main/services/robocopy', () => ({ spawnRobocopy: vi.fn() }));

const unsafe = [
  '', '   ', '.', '..', '...', '..\\..', 'a\\..\\..', '../x', 'a/b', 'C:',
  'Photos.', 'NUL', 'com1.txt', 'a*b',
];
const safe = ['Photos', 'Daily Documents', '.config', 'v1.2 backup', 'Work (old)','console'];

const job = {
  sourcePath: 'C:\\Data',
  sourceType: 'folder' as const,
  frequencyType: 'manual' as const,
  frequencyValue: null,
  locationIds: ['550e8400-e29b-41d4-a716-446655440000'],
};

describe('job names', () => {
  it.each(unsafe)('rejects %j on create and rename', (name) => {
    expect(CreateBackupJobSchema.safeParse({ ...job, name }).success).toBe(false);
    expect(UpdateBackupJobSchema.safeParse({ name }).success).toBe(false);
  });

  it.each(safe)('accepts %j', (name) => {
    expect(CreateBackupJobSchema.safeParse({ ...job, name }).success).toBe(true);
  });

  it.each([
    ['C:\\Users\\me\\Documents', 'Documents'],
    ['D:\\', 'D'],
    ['\\\\wsl$\\Ubuntu\\home\\', 'home'],
    ['C:\\nul', 'Backup'],
  ])('suggests a valid name for %j', (source, expected) => {
    expect(suggestJobName(source)).toBe(expected);
    expect(getJobNameError(expected)).toBeNull();
  });
});

describe('running jobs saved with an unsafe name', () => {
  beforeEach(() => {
    vi.mocked(spawnRobocopy).mockReset();
  });

  it.each(['.', '..', '..\\..', ''])('never starts robocopy for %j', async (name) => {
    const db = new Database(':memory:');
    runMigrations(db);
    const location = new LocationRepository(db).create({ name: 'L', path: 'E:\\Backups\\Laptop' });
    // The repository skips validation, like a row saved by an older version
    const saved = new BackupJobRepository(db).create({ ...job, name, locationIds: [location.id] });

    await new BackupService(db).executeJob(saved.id);

    expect(spawnRobocopy).not.toHaveBeenCalled();
    const [run] = new BackupRunRepository(db).findByJobId(saved.id);
    expect(run.status).toBe('failed');
    expect(run.errorMessage).toContain('unsafe job name');
    db.close();
  });
});
