import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { SettingsStore, StoredValue, DEFAULT_SETTINGS } from '../../src/main/settings';
import { getLoginItemTarget, setStartOnBoot } from '../../src/main/login-item';
import { startRunHistoryPruning } from '../../src/main/services/run-history';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  app: { isPackaged: false, setLoginItemSettings: vi.fn() },
}));
vi.mock('electron', () => ({
  app: electron.app,
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => electron.handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  runMigrations(db);
  electron.handlers.clear();
  electron.app.isPackaged = false;
  electron.app.setLoginItemSettings.mockReset();
});

afterEach(() => db.close());

describe('SettingsStore', () => {
  it('starts with the defaults', () => {
    expect(new SettingsStore(db).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps changes across restarts', () => {
    new SettingsStore(db).update({ closeToTray: false, logRetentionDays: 90, autoUpdate: false });
    expect(new SettingsStore(db).get()).toEqual({
      closeToTray: false, startOnBoot: false, logRetentionDays: 90, autoUpdate: false, notifyOnFailure: true,
    });
  });

  it('rejects invalid changes without saving anything', () => {
    const store = new SettingsStore(db);
    expect(() => store.update({ closeToTray: false, logRetentionDays: 0 })).toThrow();
    expect(new SettingsStore(db).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back to the default for unknown, invalid or unreadable saved values', () => {
    const save = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    save.run('logRetentionDays', '9999');
    save.run('closeToTray', 'not json');
    save.run('startOnBoot', 'true');
    save.run('somethingElse', '1');
    expect(new SettingsStore(db).get()).toEqual({ ...DEFAULT_SETTINGS, startOnBoot: true });
  });
});

describe('StoredValue', () => {
  it('keeps a value across restarts, apart from the settings', () => {
    expect(new StoredValue(db, 'lastUpdateCheck').get()).toBeNull();
    new StoredValue(db, 'lastUpdateCheck').set('2026-12-07T05:00:00.000Z');
    expect(new StoredValue(db, 'lastUpdateCheck').get()).toBe('2026-12-07T05:00:00.000Z');
    expect(new SettingsStore(db).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('cannot be changed through the settings', () => {
    new SettingsStore(db).update({ lastUpdateCheck: '2999-01-01T00:00:00.000Z' });
    expect(new StoredValue(db, 'lastUpdateCheck').get()).toBeNull();
  });

  it('refuses a key that is a setting', () => {
    expect(() => new StoredValue(db, 'autoUpdate')).toThrow();
  });

  it('reads an unreadable value as missing', () => {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('lastUpdateCheck', 'not json');
    expect(new StoredValue(db, 'lastUpdateCheck').get()).toBeNull();
  });
});

describe('start on boot', () => {
  it('starts an installed copy through Update.exe, in the tray', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'login-item-test-'));
    fs.mkdirSync(path.join(root, 'app-1.0.0'));
    fs.writeFileSync(path.join(root, 'Update.exe'), '');
    try {
      expect(getLoginItemTarget(path.join(root, 'app-1.0.0', 'Backup Tool.exe'))).toEqual({
        path: path.join(root, 'Update.exe'),
        args: ['--processStart', 'Backup Tool.exe', '--process-start-args', '--hidden'],
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('starts a copy without Squirrel directly', () => {
    const exe = path.join(os.tmpdir(), 'no-such-folder', 'Backup Tool.exe');
    expect(getLoginItemTarget(exe)).toEqual({ path: exe, args: ['--hidden'] });
  });

  it('only registers the packaged app, never a development run', () => {
    setStartOnBoot(true);
    expect(electron.app.setLoginItemSettings).not.toHaveBeenCalled();

    electron.app.isPackaged = true;
    setStartOnBoot(true);
    setStartOnBoot(false);
    expect(electron.app.setLoginItemSettings.mock.calls.map(([o]) => o.openAtLogin)).toEqual([true, false]);
  });
});

describe('settings handlers', () => {
  const update = (changes: unknown) => electron.handlers.get(IPC.SETTINGS_UPDATE)!(null, changes);

  beforeEach(() => {
    electron.app.isPackaged = true;
    registerIpcHandlers(db, { settings: new SettingsStore(db) });
  });

  it('saves changes and returns the full settings', async () => {
    await expect(update({ logRetentionDays: 7 })).resolves.toEqual({ ...DEFAULT_SETTINGS, logRetentionDays: 7 });
    expect(new SettingsStore(db).get().logRetentionDays).toBe(7);
    await expect(electron.handlers.get(IPC.SETTINGS_GET)!(null)).resolves.toMatchObject({ logRetentionDays: 7 });
  });

  it('updates the Windows startup entry only when start on boot changes', async () => {
    await update({ closeToTray: false });
    expect(electron.app.setLoginItemSettings).not.toHaveBeenCalled();
    await update({ startOnBoot: true });
    expect(electron.app.setLoginItemSettings).toHaveBeenCalledWith(expect.objectContaining({ openAtLogin: true }));
  });

  it('rejects invalid values', async () => {
    await expect(update({ logRetentionDays: 400 })).rejects.toThrow();
    await expect(update({ startOnBoot: 'yes' })).rejects.toThrow();
  });
});

describe('run history pruning', () => {
  afterEach(() => vi.useRealTimers());

  it('removes finished runs older than the setting, now and then hourly, never running ones', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T12:00:00Z'), toFake: ['setInterval', 'clearInterval', 'Date'] });
    const location = new LocationRepository(db).create({ name: 'L', path: 'E:\\Backups' });
    const job = new BackupJobRepository(db).create({
      name: 'Job', sourcePath: 'C:\\Data', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null, locationIds: [location.id],
    });
    const runs = new BackupRunRepository(db);
    const addRun = (daysAgo: number, status: 'completed' | 'running') => {
      const run = runs.create(job.id, location.id);
      if (status !== 'running') runs.complete(run.id, status);
      db.prepare('UPDATE backup_runs SET started_at = ? WHERE id = ?')
        .run(new Date(Date.now() - daysAgo * 86400000).toISOString(), run.id);
    };
    addRun(100, 'completed');
    addRun(20, 'completed');
    addRun(5, 'completed');
    addRun(100, 'running');
    const count = () => runs.findByJobId(job.id).length;

    let days = 30;
    const stop = startRunHistoryPruning(runs, () => days);
    expect(count()).toBe(3); // the 100-day-old finished run is gone

    days = 10;
    expect(count()).toBe(3); // not until the next pass
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(count()).toBe(2); // the 20-day-old run is gone too; the running one stays

    stop();
    days = 1;
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    expect(count()).toBe(2);
  });
});
