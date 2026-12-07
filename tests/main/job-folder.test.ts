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
import { claimJobFolder } from '../../src/main/services/job-folder';
import { spawnRobocopy, buildRobocopyArgs } from '../../src/main/services/robocopy';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';
import { MARKER_FILE, FOLDER_NOT_CLAIMED } from '../../src/shared/destination';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));
// Pretend robocopy succeeded without copying anything
vi.mock('../../src/main/services/robocopy', async (importActual) => ({
  ...(await importActual<object>()),
  spawnRobocopy: vi.fn(),
}));

let tmp: string;
const dir = (...parts: string[]) => {
  const p = path.join(tmp, ...parts);
  fs.mkdirSync(p, { recursive: true });
  return p;
};
const markerOf = (folder: string) => JSON.parse(fs.readFileSync(path.join(folder, MARKER_FILE), 'utf8')).jobId;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'job-folder-test-'));
  handlers.clear();
  vi.mocked(spawnRobocopy).mockReset().mockImplementation(() => ({
    process: { kill: () => true } as any,
    result: Promise.resolve({ exitCode: 1, filesCopied: 0, bytesCopied: 0, success: true, errorMessage: null, outputLog: '' }),
  }));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('claimJobFolder', () => {
  const claim = (folder: string, adoptExisting = false, locationPaths: string[] = []) =>
    claimJobFolder({ jobId: 'job-1', folder, locationPaths, adoptExisting });

  it('creates and marks a new folder', () => {
    const folder = path.join(dir('loc'), 'Photos');
    expect(claim(folder)).toEqual({ ok: true });
    expect(markerOf(folder)).toBe('job-1');
    expect(claim(folder)).toEqual({ ok: true });
  });

  it('marks an existing empty folder', () => {
    const folder = dir('loc', 'Photos');
    expect(claim(folder)).toEqual({ ok: true });
    expect(markerOf(folder)).toBe('job-1');
  });

  it('refuses a folder with files that it did not create, unless told to adopt it', () => {
    const folder = dir('loc', 'Photos');
    fs.writeFileSync(path.join(folder, 'keep.txt'), 'mine');

    const refused = claim(folder);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.message).toContain(FOLDER_NOT_CLAIMED);
    expect(fs.existsSync(path.join(folder, MARKER_FILE))).toBe(false);

    expect(claim(folder, true)).toEqual({ ok: true });
    expect(markerOf(folder)).toBe('job-1');
  });

  it.each([
    ['another job', JSON.stringify({ jobId: 'job-2' })],
    ['an unreadable', 'not json'],
  ])('refuses a folder with %s marker, even when adopting', (_label, contents) => {
    const folder = dir('loc', 'Photos');
    fs.writeFileSync(path.join(folder, MARKER_FILE), contents);
    const result = claim(folder, true);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('another backup job');
  });

  it.each([
    ['is', (folder: string) => folder.toUpperCase()],
    ['contains', (folder: string) => path.join(folder, 'deeper')],
  ])('refuses a folder that %s another location, even when adopting', (_label, location) => {
    const folder = dir('loc', 'Photos');
    const result = claim(folder, true, [path.join(tmp, 'loc'), location(folder)]);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('another backup location');
    expect(fs.existsSync(path.join(folder, MARKER_FILE))).toBe(false);
  });

  it('allows the job\'s own location, which contains the folder', () => {
    const location = dir('loc');
    expect(claim(path.join(location, 'Photos'), false, [location + '\\'])).toEqual({ ok: true });
  });

  it('refuses when the location folder is missing, without creating it', () => {
    const folder = path.join(tmp, 'unplugged', 'Photos');
    const result = claim(folder, true);
    expect(!result.ok && result.message).toContain('Backup location not found');
    expect(fs.existsSync(path.join(tmp, 'unplugged'))).toBe(false);
  });

  it('refuses a file in place of the folder', () => {
    fs.writeFileSync(path.join(dir('loc'), 'Photos'), 'a file');
    expect(claim(path.join(tmp, 'loc', 'Photos'), true).ok).toBe(false);
  });
});

describe('backup runs', () => {
  let db: Database.Database;
  let jobs: BackupJobRepository;
  let runs: BackupRunRepository;
  let service: BackupService;
  let location: { id: string; path: string };

  const folderJob = (name: string) => jobs.create({
    name, sourcePath: tmp, sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [location.id],
  });
  // A run recorded by a version without markers: no destination saved
  const addOldRun = (jobId: string, status: 'completed' | 'failed', errorMessage?: string) => {
    const run = runs.create(jobId, location.id);
    runs.complete(run.id, status, errorMessage);
  };
  // Runs in one test can start in the same millisecond, so go by insertion order
  const lastRun = (jobId: string) => {
    const { id } = db.prepare('SELECT id FROM backup_runs WHERE job_id = ? ORDER BY rowid DESC LIMIT 1').get(jobId) as { id: string };
    return runs.findById(id)!;
  };

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db);
    registerIpcHandlers(db);
    jobs = new BackupJobRepository(db);
    runs = new BackupRunRepository(db);
    service = new BackupService(db);
    location = new LocationRepository(db).create({ name: 'Loc', path: dir('loc') });
  });

  afterEach(() => db.close());

  it('creates the folder on the first run and records where it copied to', async () => {
    const job = folderJob('Photos');
    await service.executeJob(job.id);

    const folder = path.join(location.path, 'Photos');
    expect(markerOf(folder)).toBe(job.id);
    expect(vi.mocked(spawnRobocopy).mock.calls[0][1]).toBe(folder);
    expect(lastRun(job.id)).toMatchObject({ status: 'completed', destPath: folder });
  });

  it('never mirrors over an unrelated existing folder', async () => {
    fs.writeFileSync(path.join(dir('loc', 'Documents'), 'unrelated.txt'), 'x');
    const job = folderJob('Documents');

    await service.executeJob(job.id);

    expect(spawnRobocopy).not.toHaveBeenCalled();
    expect(lastRun(job.id).errorMessage).toContain(FOLDER_NOT_CLAIMED);
    expect(lastRun(job.id).destPath).toBeNull();
  });

  it('never mirrors over another location nested inside its folder', async () => {
    const nested = new LocationRepository(db).create({ name: 'Nested', path: dir('loc', 'Photos') });
    const job = folderJob('Photos');
    addOldRun(job.id, 'completed');

    await service.executeJob(job.id);

    expect(spawnRobocopy).not.toHaveBeenCalled();
    expect(lastRun(job.id).errorMessage).toContain('another backup location');
    expect(fs.readdirSync(nested.path)).toEqual([]);
  });

  it('takes over its folder from before markers once, when it has run there', async () => {
    const folder = dir('loc', 'Photos');
    fs.writeFileSync(path.join(folder, 'old-backup.jpg'), 'x');
    const job = folderJob('Photos');
    addOldRun(job.id, 'failed', 'Not run: refused by the app'); // doesn't count
    addOldRun(job.id, 'completed');

    await service.executeJob(job.id);

    expect(spawnRobocopy).toHaveBeenCalledTimes(1);
    expect(markerOf(folder)).toBe(job.id);
  });

  it('does not count runs the app refused as having run there', async () => {
    fs.writeFileSync(path.join(dir('loc', 'Photos'), 'x.txt'), 'x');
    const job = folderJob('Photos');
    addOldRun(job.id, 'failed', 'Not run: unsafe job name');

    await service.executeJob(job.id);

    expect(spawnRobocopy).not.toHaveBeenCalled();
  });

  it('after a rename, does not take over an unrelated folder with the new name', async () => {
    const job = folderJob('Photos');
    await service.executeJob(job.id); // a run with markers
    fs.writeFileSync(path.join(dir('loc', 'Pictures'), 'unrelated.jpg'), 'x');
    jobs.update(job.id, { name: 'Pictures' });

    await service.executeJob(job.id);

    expect(spawnRobocopy).toHaveBeenCalledTimes(1);
    expect(lastRun(job.id).errorMessage).toContain(FOLDER_NOT_CLAIMED);
  });

  it('lets the user confirm the folder from a refused run, then backs up into it', async () => {
    const folder = dir('loc', 'Documents');
    fs.writeFileSync(path.join(folder, 'mine.txt'), 'x');
    const job = folderJob('Documents');
    await service.executeJob(job.id);
    const refused = lastRun(job.id);

    await expect(handlers.get(IPC.BACKUP_CLAIM_FOLDER)!(null, refused.id)).resolves.toEqual({ folder });
    expect(markerOf(folder)).toBe(job.id);

    await service.executeJob(job.id);
    expect(spawnRobocopy).toHaveBeenCalledTimes(1);
  });

  it('does not let the user confirm a folder that holds another location', async () => {
    new LocationRepository(db).create({ name: 'Nested', path: dir('loc', 'Photos', 'inner') });
    const job = folderJob('Photos');
    await service.executeJob(job.id);

    await expect(handlers.get(IPC.BACKUP_CLAIM_FOLDER)!(null, lastRun(job.id).id)).rejects.toThrow('another backup location');
    expect(fs.existsSync(path.join(location.path, 'Photos', MARKER_FILE))).toBe(false);
  });
});

describe('robocopy arguments', () => {
  it('keeps the marker in folder mirrors only', () => {
    const folderArgs = buildRobocopyArgs('C:\\Source', 'E:\\Dest', 'folder');
    expect(folderArgs[folderArgs.indexOf('/XF') + 1]).toBe(MARKER_FILE);
    expect(buildRobocopyArgs('C:\\Data\\a.txt', 'E:\\Dest', 'file')).not.toContain('/XF');
  });
});

describe.runIf(process.platform === 'win32')('real robocopy mirror', () => {
  it('deletes extra files but keeps the marker, and copies no marker from the source', async () => {
    const { spawnRobocopy: realSpawn } = await vi.importActual<typeof import('../../src/main/services/robocopy')>(
      '../../src/main/services/robocopy'
    );
    const source = dir('source');
    fs.writeFileSync(path.join(source, 'a.txt'), 'a');
    fs.writeFileSync(path.join(dir('source', 'sub'), MARKER_FILE), '{"jobId":"from-source"}');
    const dest = path.join(dir('dest'), 'Job');
    expect(claimJobFolder({ jobId: 'job-1', folder: dest, locationPaths: [], adoptExisting: false })).toEqual({ ok: true });
    fs.writeFileSync(path.join(dest, 'extra.txt'), 'extra');

    const { result } = realSpawn(source, dest, 'folder');
    expect((await result).success).toBe(true);

    expect(fs.readdirSync(dest).sort()).toEqual([MARKER_FILE, 'a.txt', 'sub'].sort());
    expect(markerOf(dest)).toBe('job-1');
    expect(fs.readdirSync(path.join(dest, 'sub'))).toEqual([]);
  });
});
