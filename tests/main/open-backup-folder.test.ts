import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';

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
let locations: LocationRepository;
let jobs: BackupJobRepository;
const call = (...args: unknown[]) => handlers.get(IPC.BACKUP_OPEN_FOLDER)!(null, ...args);

beforeEach(() => {
  handlers.clear();
  openPath.mockClear();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'open-backup-'));
  db = new Database(':memory:');
  runMigrations(db);
  locations = new LocationRepository(db);
  jobs = new BackupJobRepository(db);
  registerIpcHandlers(db);
});
afterEach(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const createJob = (sourceType: 'folder' | 'file', locationIds: string[]) =>
  jobs.create({
    name: 'Docs', sourcePath: sourceType === 'folder' ? 'C:\\Docs' : 'C:\\Docs\\a.txt', sourceType,
    frequencyType: 'manual', frequencyValue: null, locationIds,
  });

describe('Open backup folder', () => {
  it("opens a folder job's own folder at the location", async () => {
    const loc = locations.create({ name: 'Drive', path: tmp });
    fs.mkdirSync(path.join(tmp, 'Docs'));
    await call(createJob('folder', [loc.id]).id, loc.id);
    expect(openPath).toHaveBeenCalledWith(path.join(tmp, 'Docs'));
  });

  it("opens the location itself for a file job, which copies into it", async () => {
    const loc = locations.create({ name: 'Drive', path: tmp });
    await call(createJob('file', [loc.id]).id, loc.id);
    expect(openPath).toHaveBeenCalledWith(tmp);
  });

  it('explains a backup not made yet, and a drive that is not connected', async () => {
    const loc = locations.create({ name: 'Drive', path: tmp });
    const job = createJob('folder', [loc.id]);
    await expect(call(job.id, loc.id)).rejects.toThrow("hasn't backed up here yet");
    fs.rmSync(tmp, { recursive: true });
    await expect(call(job.id, loc.id)).rejects.toThrow("Drive isn't available. Is its drive connected?");
    expect(openPath).not.toHaveBeenCalled();
  });

  it("refuses a location the job doesn't back up to", async () => {
    const used = locations.create({ name: 'Used', path: tmp });
    const other = locations.create({ name: 'Other', path: os.tmpdir() });
    await expect(call(createJob('folder', [used.id]).id, other.id)).rejects.toThrow('Backup not found');
    expect(openPath).not.toHaveBeenCalled();
  });
});
