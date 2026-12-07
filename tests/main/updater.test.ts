import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import Database from 'better-sqlite3';
import {
  AppUpdater, BUSY_ERROR, CHECK_ERROR, DOWNLOAD_ERROR, NOT_READY_ERROR, type UpdaterOptions,
} from '../../src/main/updater';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.0', setLoginItemSettings: () => {} },
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

class FakeAutoUpdater extends EventEmitter {
  setFeedURL = vi.fn();
  checkForUpdates = vi.fn(() => {
    this.emit('checking-for-update');
  });
  quitAndInstall = vi.fn();
}

let autoUpdater: FakeAutoUpdater;
let busy: boolean;
let changes: string[];

const createUpdater = (overrides: Partial<UpdaterOptions> = {}) =>
  new AppUpdater({
    autoUpdater,
    feedUrl: 'https://example.test/feed',
    supported: true,
    currentVersion: '1.0.0',
    isBusy: () => busy,
    onChange: (status) => changes.push(status.state),
    ...overrides,
  });

beforeEach(() => {
  autoUpdater = new FakeAutoUpdater();
  busy = false;
  changes = [];
});

describe('AppUpdater', () => {
  it('reads updates from the feed it is given', () => {
    createUpdater();
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({ url: 'https://example.test/feed' });
  });

  it('does nothing where updates are unsupported', () => {
    const updater = createUpdater({ supported: false });
    expect(updater.check().state).toBe('unsupported');
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(() => updater.install()).toThrow(NOT_READY_ERROR);
  });

  it('reports when the app is up to date', () => {
    const updater = createUpdater();
    updater.check();
    autoUpdater.emit('update-not-available');
    const status = updater.getStatus();
    expect(status.state).toBe('up-to-date');
    expect(status.lastChecked).not.toBeNull();
    expect(changes).toEqual(['checking', 'checking', 'up-to-date']);
  });

  it('downloads a new version, then offers it with its version number', () => {
    const updater = createUpdater();
    updater.check();
    autoUpdater.emit('update-available');
    expect(updater.getStatus().state).toBe('downloading');
    autoUpdater.emit('update-downloaded', {}, '', '1.1.0', new Date(), 'https://example.test/feed');
    expect(updater.getStatus()).toMatchObject({ state: 'ready', readyVersion: '1.1.0', currentVersion: '1.0.0' });
  });

  it('starts no second check while one is under way or an update is waiting', () => {
    const updater = createUpdater();
    updater.check();
    updater.check();
    autoUpdater.emit('update-available');
    updater.check();
    autoUpdater.emit('update-downloaded', {}, '', '1.1.0');
    updater.check();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('can check again after an error', () => {
    const updater = createUpdater();
    updater.check();
    autoUpdater.emit('error', new Error('getaddrinfo ENOTFOUND'));
    expect(updater.getStatus()).toMatchObject({ state: 'error', error: CHECK_ERROR });
    updater.check();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(updater.getStatus().error).toBeNull();
  });

  it('says when the download failed', () => {
    const updater = createUpdater();
    updater.check();
    autoUpdater.emit('update-available');
    autoUpdater.emit('error', new Error('connection reset'));
    expect(updater.getStatus()).toMatchObject({ state: 'error', error: DOWNLOAD_ERROR });
  });

  it('reports a check that fails to start', () => {
    autoUpdater.checkForUpdates.mockImplementation(() => {
      throw new Error('Update.exe not found');
    });
    const updater = createUpdater();
    expect(updater.check()).toMatchObject({ state: 'error', error: CHECK_ERROR });
  });

  describe('install', () => {
    const readyUpdater = (overrides: Partial<UpdaterOptions> = {}) => {
      const updater = createUpdater(overrides);
      updater.check();
      autoUpdater.emit('update-downloaded', {}, '', '1.1.0');
      return updater;
    };

    it('refuses until an update has downloaded', () => {
      const updater = createUpdater();
      updater.check();
      autoUpdater.emit('update-available');
      expect(() => updater.install()).toThrow(NOT_READY_ERROR);
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    });

    it('refuses while a backup is running', () => {
      const updater = readyUpdater();
      busy = true;
      expect(() => updater.install()).toThrow(BUSY_ERROR);
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    });

    it('prepares to quit, then restarts into the new version', () => {
      const order: string[] = [];
      autoUpdater.quitAndInstall.mockImplementation(() => order.push('restart'));
      const updater = readyUpdater({ beforeInstall: () => order.push('prepare') });
      updater.install();
      expect(order).toEqual(['prepare', 'restart']);
    });
  });

  describe('automatic checks', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const MINUTE = 60_000;
    const HOUR = 60 * MINUTE;
    const DAY = 24 * HOUR;
    const weekly = (enabled: () => boolean = () => true) => ({
      enabled, firstDelayMs: MINUTE, tickMs: HOUR, intervalMs: 7 * DAY, retryMs: DAY,
    });
    const memoryStore = (value: string | null = null) => ({
      get: () => value,
      set: vi.fn((next: string) => {
        value = next;
      }),
    });
    const checks = () => autoUpdater.checkForUpdates.mock.calls.length;

    it('checks soon after starting when it never has, then once a week', () => {
      const store = memoryStore();
      createUpdater({ lastCheckStore: store }).startAutomaticChecks(weekly());

      vi.advanceTimersByTime(MINUTE - 1);
      expect(checks()).toBe(0);
      vi.advanceTimersByTime(1);
      expect(checks()).toBe(1);
      autoUpdater.emit('update-not-available');
      expect(store.set).toHaveBeenCalledWith(new Date().toISOString());

      vi.advanceTimersByTime(7 * DAY - HOUR);
      expect(checks()).toBe(1);
      vi.advanceTimersByTime(HOUR);
      expect(checks()).toBe(2);
    });

    it('waits out the week since the last check after a restart', () => {
      const lastCheck = new Date(Date.now() - 3 * DAY).toISOString();
      const updater = createUpdater({ lastCheckStore: memoryStore(lastCheck) });
      expect(updater.getStatus().lastChecked).toBe(lastCheck);
      updater.startAutomaticChecks(weekly());

      // Looks happen a minute after starting, then hourly from there
      vi.advanceTimersByTime(4 * DAY - HOUR + MINUTE);
      expect(checks()).toBe(0);
      vi.advanceTimersByTime(HOUR);
      expect(checks()).toBe(1);
    });

    it('counts a check made by hand', () => {
      const updater = createUpdater({ lastCheckStore: memoryStore() });
      updater.check();
      autoUpdater.emit('update-not-available');
      updater.startAutomaticChecks(weekly());
      vi.advanceTimersByTime(6 * DAY);
      expect(checks()).toBe(1);
    });

    it('tries a failed check again a day later', () => {
      createUpdater({ lastCheckStore: memoryStore() }).startAutomaticChecks(weekly());
      vi.advanceTimersByTime(MINUTE);
      autoUpdater.emit('error', new Error('offline'));
      vi.advanceTimersByTime(DAY - HOUR);
      expect(checks()).toBe(1);
      vi.advanceTimersByTime(HOUR);
      expect(checks()).toBe(2);
    });

    it('checks when the last check is dated in the future, after the clock changed', () => {
      const future = new Date(Date.now() + 30 * DAY).toISOString();
      createUpdater({ lastCheckStore: memoryStore(future) }).startAutomaticChecks(weekly());
      vi.advanceTimersByTime(MINUTE);
      expect(checks()).toBe(1);
    });

    it('checks only while turned on, and stops when told to', () => {
      let enabled = false;
      const stop = createUpdater().startAutomaticChecks(weekly(() => enabled));
      vi.advanceTimersByTime(DAY);
      expect(checks()).toBe(0);

      enabled = true;
      vi.advanceTimersByTime(HOUR);
      expect(checks()).toBe(1);

      autoUpdater.emit('update-not-available');
      stop();
      vi.advanceTimersByTime(30 * DAY);
      expect(checks()).toBe(1);
    });

    it('never checks where updates are unsupported', () => {
      createUpdater({ supported: false }).startAutomaticChecks(weekly());
      vi.advanceTimersByTime(30 * DAY);
      expect(checks()).toBe(0);
    });
  });
});

describe('update requests from the window', () => {
  let db: Database.Database;
  const call = (channel: string) => handlers.get(channel)!(null);

  beforeEach(() => {
    handlers.clear();
    db = new Database(':memory:');
    runMigrations(db);
  });
  afterEach(() => db.close());

  it('report updates as unsupported without an updater, as in development', async () => {
    registerIpcHandlers(db);
    expect(await call(IPC.UPDATE_STATUS)).toMatchObject({ state: 'unsupported', currentVersion: '1.0.0' });
    expect(await call(IPC.UPDATE_CHECK)).toMatchObject({ state: 'unsupported' });
    await expect(call(IPC.UPDATE_INSTALL)).rejects.toThrow(NOT_READY_ERROR);
  });

  it('check, report and install through the updater', async () => {
    const updater = createUpdater();
    registerIpcHandlers(db, { updater });
    expect(await call(IPC.UPDATE_CHECK)).toMatchObject({ state: 'checking' });
    autoUpdater.emit('update-downloaded', {}, '', '1.1.0');
    expect(await call(IPC.UPDATE_STATUS)).toMatchObject({ state: 'ready', readyVersion: '1.1.0' });
    await call(IPC.UPDATE_INSTALL);
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });
});
