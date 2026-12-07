import type { UpdateStatus } from '../shared/types';

/** The parts of Electron's autoUpdater this uses, so tests can stand in for it. */
export interface AutoUpdaterLike {
  setFeedURL(options: { url: string }): void;
  checkForUpdates(): void;
  quitAndInstall(): void;
  on(event: string, listener: (...args: any[]) => void): unknown;
}

export interface UpdaterOptions {
  autoUpdater: AutoUpdaterLike;
  /** Folder holding the RELEASES file and packages that Squirrel reads */
  feedUrl: string;
  /** Only an app installed by the Squirrel installer can update itself */
  supported: boolean;
  currentVersion: string;
  /** True while a backup is running, which a restart would stop */
  isBusy: () => boolean;
  onChange?: (status: UpdateStatus) => void;
  /** Called just before restarting, e.g. so closing the window quits instead of hiding it */
  beforeInstall?: () => void;
  /** Keeps the time of the last successful check across restarts */
  lastCheckStore?: { get(): string | null; set(value: string): void };
}

export interface CheckSchedule {
  /** Whether automatic checks are turned on, read before each one */
  enabled: () => boolean;
  /** Wait after starting before the first look */
  firstDelayMs: number;
  /** How often to look whether a check is due */
  tickMs: number;
  /** Time between successful checks */
  intervalMs: number;
  /** Wait after a failed automatic check before trying again */
  retryMs: number;
}

export const CHECK_ERROR = 'Could not check for updates. Check your internet connection, then try again.';
export const DOWNLOAD_ERROR = 'Could not download the update. It will be tried again later.';
export const BUSY_ERROR = 'A backup is running. Restart when it has finished.';
export const NOT_READY_ERROR = 'No update is ready to install.';

/**
 * Checks for, downloads and installs new versions with Squirrel, from the latest
 * GitHub release. Squirrel downloads an update as soon as it finds one; the new
 * version is used from the next start, or straight away with install().
 */
export class AppUpdater {
  private status: UpdateStatus;

  constructor(private options: UpdaterOptions) {
    this.status = {
      state: options.supported ? 'idle' : 'unsupported',
      currentVersion: options.currentVersion,
      readyVersion: null,
      lastChecked: options.lastCheckStore?.get() ?? null,
      error: null,
    };
    if (!options.supported) return;

    const { autoUpdater } = options;
    autoUpdater.setFeedURL({ url: options.feedUrl });
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking', error: null }));
    autoUpdater.on('update-available', () => this.set({ state: 'downloading', lastChecked: this.recordCheck() }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'up-to-date', lastChecked: this.recordCheck() }));
    // On Windows the release name is the new version
    autoUpdater.on('update-downloaded', (_event: unknown, _notes: unknown, releaseName?: string) =>
      this.set({ state: 'ready', readyVersion: releaseName || null })
    );
    autoUpdater.on('error', (err: Error) => {
      console.error('Update failed:', err);
      const error = this.status.state === 'downloading' ? DOWNLOAD_ERROR : CHECK_ERROR;
      this.set({ state: 'error', error });
    });
  }

  getStatus(): UpdateStatus {
    return { ...this.status };
  }

  /** Starts a check unless one is under way or an update is already waiting. */
  check(): UpdateStatus {
    if (['unsupported', 'checking', 'downloading', 'ready'].includes(this.status.state)) {
      return this.getStatus();
    }
    this.set({ state: 'checking', error: null });
    try {
      this.options.autoUpdater.checkForUpdates();
    } catch (err) {
      console.error('Update check failed:', err);
      this.set({ state: 'error', error: CHECK_ERROR });
    }
    return this.getStatus();
  }

  /** Restarts into the downloaded version. */
  install(): void {
    if (this.status.state !== 'ready') throw new Error(NOT_READY_ERROR);
    if (this.options.isBusy()) throw new Error(BUSY_ERROR);
    this.options.beforeInstall?.();
    this.options.autoUpdater.quitAndInstall();
  }

  /**
   * Checks whenever the last successful check, by hand or automatic, is `intervalMs`
   * old. Looks after `firstDelayMs`, then every `tickMs`, so a check still happens on
   * time when the app restarts often or the computer sleeps. Returns a function that
   * stops the checks.
   */
  startAutomaticChecks(schedule: CheckSchedule): () => void {
    if (!this.options.supported) return () => {};
    let lastAttempt: number | null = null;
    const isDue = () => {
      const time = Date.now();
      const last = this.status.lastChecked ? Date.parse(this.status.lastChecked) : NaN;
      // An unreadable time, or one in the future after the clock changed, counts as never
      const checkDue = Number.isNaN(last) || last > time || time - last >= schedule.intervalMs;
      const retryDue = lastAttempt === null || time - lastAttempt >= schedule.retryMs;
      return checkDue && retryDue;
    };
    const tick = () => {
      if (!schedule.enabled() || !isDue()) return;
      lastAttempt = Date.now();
      this.check();
    };
    let interval: ReturnType<typeof setInterval> | null = null;
    const first = setTimeout(() => {
      tick();
      interval = setInterval(tick, schedule.tickMs);
    }, schedule.firstDelayMs);
    return () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    };
  }

  private recordCheck(): string {
    const time = now();
    this.options.lastCheckStore?.set(time);
    return time;
  }

  private set(changes: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...changes };
    this.options.onChange?.(this.getStatus());
  }
}

const now = () => new Date().toISOString();
