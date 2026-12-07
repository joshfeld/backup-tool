import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { BackupService } from '../../src/main/services/backup.service';
import { spawnRobocopy } from '../../src/main/services/robocopy';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));
// Nothing is ever copied or deleted by these tests
vi.mock('../../src/main/services/robocopy', () => ({
  spawnRobocopy: vi.fn(),
  // Nothing in the backup to delete or replace
  previewRobocopyMirror: () => ({
    process: { kill: () => {} },
    result: Promise.resolve({ ok: true, changes: [], errorMessage: null }),
  }),
}));

let db: Database.Database;
let jobRepo: BackupJobRepository;
let locA: string;
let locB: string;
let tmp: string;

// An existing folder, so the handlers' existence check passes
const job = (name: string, locationIds = [locA], sourceType: 'folder' | 'file' = 'folder') => ({
  name,
  sourcePath: __dirname,
  sourceType,
  frequencyType: 'manual' as const,
  frequencyValue: null,
  locationIds,
});
const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args);

beforeEach(() => {
  handlers.clear();
  vi.mocked(spawnRobocopy).mockReset();
  db = new Database(':memory:');
  runMigrations(db);
  registerIpcHandlers(db);
  jobRepo = new BackupJobRepository(db);
  const locations = new LocationRepository(db);
  // Real folders, because runs check their destination on disk
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duplicate-names-test-'));
  fs.mkdirSync(path.join(tmp, 'A'));
  fs.mkdirSync(path.join(tmp, 'B'));
  locA = locations.create({ name: 'A', path: path.join(tmp, 'A') }).id;
  locB = locations.create({ name: 'B', path: path.join(tmp, 'B') }).id;
});

afterEach(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('saving jobs with duplicate names', () => {
  it('rejects a new job whose name differs only in case or spacing', async () => {
    await call(IPC.BACKUP_CREATE, job('Photos'));
    for (const name of ['Photos', 'PHOTOS', '  photos ']) {
      await expect(call(IPC.BACKUP_CREATE, job(name, [locB]))).rejects.toThrow('already has this name');
    }
    expect(jobRepo.findAll()).toHaveLength(1);
  });

  it('rejects renaming a job to another job\'s name', async () => {
    await call(IPC.BACKUP_CREATE, job('Photos'));
    const other = (await call(IPC.BACKUP_CREATE, job('Music'))) as { id: string };
    await expect(call(IPC.BACKUP_UPDATE, other.id, { name: 'photos' })).rejects.toThrow('already has this name');
    expect(jobRepo.findById(other.id)!.name).toBe('Music');
  });

  it('lets a job keep or recase its own name', async () => {
    const photos = (await call(IPC.BACKUP_CREATE, job('Photos'))) as { id: string };
    await call(IPC.BACKUP_UPDATE, photos.id, { name: 'Photos', isActive: false });
    await call(IPC.BACKUP_UPDATE, photos.id, { name: 'PHOTOS' });
    expect(jobRepo.findById(photos.id)!.name).toBe('PHOTOS');
  });
});

describe('running jobs saved with duplicate names', () => {
  // The repository skips the check, like rows saved by an older version
  it('refuses both folder jobs at the location they share, and only there', async () => {
    const first = jobRepo.create(job('Photos', [locA]));
    const second = jobRepo.create(job('photos', [locA, locB]));
    const service = new BackupService(db);
    const runs = new BackupRunRepository(db);

    await service.executeJob(first.id);
    await service.executeJob(second.id);

    expect(runs.findByJobId(first.id).map((r) => r.status)).toEqual(['failed']);
    expect(runs.findByJobId(first.id)[0].errorMessage).toContain('same name');
    // Only the second job's run at location B was allowed to start
    expect(spawnRobocopy).toHaveBeenCalledTimes(1);
    expect(vi.mocked(spawnRobocopy).mock.calls[0][1]).toBe(path.join(tmp, 'B', 'photos'));
  });

  it('does not count a file job with the same name as a clash', async () => {
    const folder = jobRepo.create(job('Photos'));
    jobRepo.create(job('Photos', [locA], 'file'));

    await new BackupService(db).executeJob(folder.id);

    expect(spawnRobocopy).toHaveBeenCalledTimes(1);
  });
});
