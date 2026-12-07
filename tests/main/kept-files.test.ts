import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { BackupService } from '../../src/main/services/backup.service';
import { parseRobocopyPreview } from '../../src/main/services/robocopy';
import { keepFiles, keptFolderName, pruneKeptFiles } from '../../src/main/services/kept-files';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';
import { KEPT_FILES_DIR, MARKER_FILE } from '../../src/shared/destination';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
const openPath = vi.hoisted(() => vi.fn(async () => ''));
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.0', setLoginItemSettings: () => {} },
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  shell: { openPath },
  BrowserWindow: { getAllWindows: () => [] },
}));

let tmp: string;
let db: Database.Database;
let jobs: BackupJobRepository;
let runs: BackupRunRepository;

const file = (p: string, content = 'x') => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};
const read = (p: string) => fs.readFileSync(p, 'utf8');
const listFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
    .sort();

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-files-'));
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  jobs = new BackupJobRepository(db);
  runs = new BackupRunRepository(db);
});

afterEach(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('parseRobocopyPreview', () => {
  // Real preview output, from robocopy /MIR /L /FP /NJH /NJS /NDL /NP /BYTES
  const stdout = [
    '',
    '\t                   4\tC:\\Src\\',
    '\t  *EXTRA File \t\t      19\tE:\\Backups\\Docs\\gone\\deep\\file.txt',
    '\t  *EXTRA File \t\t      25\tE:\\Backups\\Docs\\deleted.txt',
    '\t    Changed   \t\t      20\tC:\\Src\\changed.txt',
    '\t    Older     \t\t       3\tC:\\Src\\name with spaces.txt',
    '\t    New File  \t\t      11\tC:\\Src\\new.txt',
    '\t    Newer     \t\t       5\tC:\\Src\\sub\\newer.txt',
  ].join('\r\n');

  it('finds files the mirror would delete, and replaced files at their place in the backup', () => {
    expect(parseRobocopyPreview(stdout, 'C:\\Src', 'E:\\Backups\\Docs')).toEqual([
      { kind: 'deleted', path: 'E:\\Backups\\Docs\\gone\\deep\\file.txt', bytes: 19 },
      { kind: 'deleted', path: 'E:\\Backups\\Docs\\deleted.txt', bytes: 25 },
      { kind: 'replaced', path: 'E:\\Backups\\Docs\\changed.txt', bytes: 20 },
      { kind: 'replaced', path: 'E:\\Backups\\Docs\\name with spaces.txt', bytes: 3 },
      { kind: 'replaced', path: 'E:\\Backups\\Docs\\sub\\newer.txt', bytes: 5 },
    ]);
  });

  it('ignores a replaced file outside the source', () => {
    expect(parseRobocopyPreview('\t    Newer     \t\t       5\tD:\\Other\\a.txt', 'C:\\Src', 'E:\\B')).toEqual([]);
  });
});

describe('keepFiles', () => {
  const date = new Date(2026, 11, 7, 10, 26, 14);

  it('moves files into a dated folder, keeping their place', () => {
    const job = path.join(tmp, 'Docs');
    file(path.join(job, 'a.txt'), 'A');
    file(path.join(job, 'sub', 'b.txt'), 'B');
    const result = keepFiles(job, [
      { kind: 'deleted', path: path.join(job, 'a.txt'), bytes: 1 },
      { kind: 'replaced', path: path.join(job, 'sub', 'b.txt'), bytes: 1 },
      { kind: 'deleted', path: path.join(job, 'already-gone.txt'), bytes: 1 },
    ], date);

    const folder = path.join(job, KEPT_FILES_DIR, '2026-12-07 10.26.14');
    expect(result).toEqual({ kept: 2, bytes: 2, folder, failures: [] });
    expect(read(path.join(folder, 'a.txt'))).toBe('A');
    expect(read(path.join(folder, 'sub', 'b.txt'))).toBe('B');
    expect(fs.existsSync(path.join(job, 'a.txt'))).toBe(false);
  });

  it('never moves the marker, kept files, or anything outside the job folder', () => {
    const job = path.join(tmp, 'Docs');
    file(path.join(job, MARKER_FILE));
    file(path.join(job, KEPT_FILES_DIR, 'old', 'x.txt'));
    file(path.join(tmp, 'outside.txt'));
    const result = keepFiles(job, [
      { kind: 'deleted', path: path.join(job, MARKER_FILE), bytes: 1 },
      { kind: 'deleted', path: path.join(job, KEPT_FILES_DIR, 'old', 'x.txt'), bytes: 1 },
      { kind: 'deleted', path: path.join(tmp, 'outside.txt'), bytes: 1 },
    ], date);
    expect(result.kept).toBe(0);
    expect(result.folder).toBeNull();
    expect(fs.existsSync(path.join(tmp, 'outside.txt'))).toBe(true);
  });

  it('uses a new folder when a run in the same second already kept files', () => {
    const job = path.join(tmp, 'Docs');
    fs.mkdirSync(path.join(job, KEPT_FILES_DIR, keptFolderName(date)), { recursive: true });
    file(path.join(job, 'a.txt'));
    const result = keepFiles(job, [{ kind: 'deleted', path: path.join(job, 'a.txt'), bytes: 1 }], date);
    expect(path.basename(result.folder!)).toBe('2026-12-07 10.26.14 (2)');
  });

  it('reports files it could not move', () => {
    const job = path.join(tmp, 'Docs');
    file(path.join(job, 'a.txt'));
    file(path.join(job, KEPT_FILES_DIR), 'a file where the folder should be');
    const result = keepFiles(job, [{ kind: 'deleted', path: path.join(job, 'a.txt'), bytes: 1 }], date);
    expect(result.kept).toBe(0);
    expect(result.failures).toEqual([{ path: path.join(job, 'a.txt'), error: expect.any(String) }]);
    expect(fs.existsSync(path.join(job, 'a.txt'))).toBe(true);
  });
});

describe('pruneKeptFiles', () => {
  it('deletes runs kept more than the given days ago, by folder name', () => {
    const job = path.join(tmp, 'Docs');
    const kept = (name: string) => file(path.join(job, KEPT_FILES_DIR, name, 'f.txt'));
    kept('2026-11-01 09.00.00');
    kept('2026-11-30 12.00.00');
    kept('2026-12-06 08.00.00');
    kept('my notes'); // Not a run's folder: left alone

    expect(pruneKeptFiles(job, 7, new Date(2026, 11, 7, 12, 0, 1))).toBe(2);
    expect(fs.readdirSync(path.join(job, KEPT_FILES_DIR)).sort()).toEqual(['2026-12-06 08.00.00', 'my notes']);
  });

  it('removes the kept files folder once empty, and does nothing at 0 days', () => {
    const job = path.join(tmp, 'Docs');
    file(path.join(job, KEPT_FILES_DIR, '2020-01-01 00.00.00', 'f.txt'));
    expect(pruneKeptFiles(job, 0, new Date())).toBe(0);
    expect(pruneKeptFiles(job, 30, new Date())).toBe(1);
    expect(fs.existsSync(path.join(job, KEPT_FILES_DIR))).toBe(false);
  });
});

describe('backing up with real robocopy', () => {
  let source: string;
  let backups: string;
  let service: BackupService;

  const setUp = (keepRemovedDays?: number) => {
    source = path.join(tmp, 'Source');
    backups = path.join(tmp, 'Backups');
    fs.mkdirSync(backups);
    file(path.join(source, 'keep.txt'), 'same');
    file(path.join(source, 'change.txt'), 'version 1');
    file(path.join(source, 'delete.txt'), 'deleted later');
    file(path.join(source, 'folder', 'deep.txt'), 'deep, deleted later');
    const locationId = new LocationRepository(db).create({ name: 'Backups', path: backups }).id;
    service = new BackupService(db);
    return jobs.create({
      name: 'Docs', sourcePath: source, sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
      locationIds: [locationId], keepRemovedDays,
    });
  };
  const changeSource = () => {
    fs.writeFileSync(path.join(source, 'change.txt'), 'version 2, longer');
    fs.rmSync(path.join(source, 'delete.txt'));
    fs.rmSync(path.join(source, 'folder'), { recursive: true });
    file(path.join(source, 'new.txt'), 'new');
  };
  const lastRun = (jobId: string) => runs.findByJobId(jobId)[0];

  it('keeps the old copies of deleted and changed files, and still mirrors the source', async () => {
    const job = setUp();
    expect(job.keepRemovedDays).toBe(30);
    await service.executeJob(job.id);
    changeSource();
    await service.executeJob(job.id);

    const backup = path.join(backups, 'Docs');
    const run = lastRun(job.id);
    expect(run.status).toBe('completed');
    expect(listFiles(backup).filter((f) => !f.startsWith(KEPT_FILES_DIR))).toEqual(
      [MARKER_FILE, 'change.txt', 'keep.txt', 'new.txt']
    );
    expect(read(path.join(backup, 'change.txt'))).toBe('version 2, longer');

    const [runFolder] = fs.readdirSync(path.join(backup, KEPT_FILES_DIR));
    const kept = path.join(backup, KEPT_FILES_DIR, runFolder);
    expect(listFiles(kept)).toEqual(['change.txt', 'delete.txt', path.join('folder', 'deep.txt')]);
    expect(read(path.join(kept, 'change.txt'))).toBe('version 1');
    expect(run.outputLog).toMatch(/^Kept 3 files \(.+\) this run would have deleted or replaced, in /);
  });

  it('keeps nothing when nothing changed', async () => {
    const job = setUp();
    await service.executeJob(job.id);
    await service.executeJob(job.id);
    expect(fs.existsSync(path.join(backups, 'Docs', KEPT_FILES_DIR))).toBe(false);
  });

  it('deletes and overwrites as before when turned off', async () => {
    const job = setUp(0);
    await service.executeJob(job.id);
    changeSource();
    await service.executeJob(job.id);
    expect(listFiles(path.join(backups, 'Docs'))).toEqual([MARKER_FILE, 'change.txt', 'keep.txt', 'new.txt']);
  });

  it('copies nothing when it cannot keep what would be lost', async () => {
    const job = setUp();
    await service.executeJob(job.id);
    changeSource();
    file(path.join(backups, 'Docs', KEPT_FILES_DIR), 'a file where the folder should be');
    await service.executeJob(job.id);

    const run = lastRun(job.id);
    expect(run.status).toBe('failed');
    expect(run.errorMessage).toMatch(/^Nothing was copied, because 3 files the backup would have deleted or replaced couldn't be kept/);
    expect(read(path.join(backups, 'Docs', 'delete.txt'))).toBe('deleted later');
    expect(read(path.join(backups, 'Docs', 'change.txt'))).toBe('version 1');
  });
});

describe('the job setting', () => {
  it('is saved with the job, and can be changed or turned off', () => {
    const locationId = new LocationRepository(db).create({ name: 'L', path: 'E:\\B' }).id;
    const job = jobs.create({
      name: 'Docs', sourcePath: 'C:\\D', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
      locationIds: [locationId], keepRemovedDays: 90,
    });
    expect(job.keepRemovedDays).toBe(90);
    expect(jobs.update(job.id, { keepRemovedDays: 0 })!.keepRemovedDays).toBe(0);
    expect(jobs.update(job.id, { name: 'Renamed' })!.keepRemovedDays).toBe(0);
  });
});

describe('opening a run folder', () => {
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args);

  beforeEach(() => {
    handlers.clear();
    openPath.mockClear();
    registerIpcHandlers(db);
  });

  const runWithDest = (destPath: string | null) => {
    const locationId = new LocationRepository(db).create({ name: 'L', path: tmp }).id;
    const job = jobs.create({
      name: 'Docs', sourcePath: 'C:\\D', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
      locationIds: [locationId],
    });
    const run = runs.create(job.id, locationId);
    if (destPath) runs.setDestPath(run.id, destPath);
    return run.id;
  };

  it("opens the folder a run backed up into", async () => {
    const folder = path.join(tmp, 'Docs');
    fs.mkdirSync(folder);
    await call(IPC.RUN_OPEN_FOLDER, runWithDest(folder));
    expect(openPath).toHaveBeenCalledWith(folder);
  });

  it.each([
    ['no folder recorded', () => runWithDest(null), 'no folder to open'],
    ['a folder that is gone', () => runWithDest(path.join(tmp, 'gone')), 'no longer exists'],
    ['a file, which would be run', () => { file(path.join(tmp, 'x.exe')); return runWithDest(path.join(tmp, 'x.exe')); }, 'no folder to open'],
  ])('refuses %s', async (_label, makeRun, message) => {
    await expect(call(IPC.RUN_OPEN_FOLDER, makeRun())).rejects.toThrow(message);
    expect(openPath).not.toHaveBeenCalled();
  });
});
