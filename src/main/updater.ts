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
      lastChecked: null,
      error: null,
    };
    if (!options.supported) return;

    const { autoUpdater } = options;
    autoUpdater.setFeedURL({ url: options.feedUrl });
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking', error: null }));
    autoUpdater.on('update-available', () => this.set({ state: 'downloading', lastChecked: now() }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'up-to-date', lastChecked: now() }));
    // On Windows the release name is the new version
    autoUpdater.on('update-downloaded', (_event: unknown, _notes: unknown, releaseName?: string) =>
      this.set({ state: 'ready', readyVersion: releaseName || null })
    );
    autoUpdater.on('error', (err: Error) => {
      console.error('Update failed:', err);
      const error = this.status.state === 'downloading' ? DOWNLOAD_ERROR : CHECK_ERROR;
      this.set({ state: 'error', error, lastChecked: this.status.lastChecked ?? now() });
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
      this.set({ state: 'error', error: CHECK_ERROR, lastChecked: now() });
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
   * Checks after `firstDelayMs`, then every `intervalMs`, while `enabled()` says so.
   * Returns a function that stops the checks.
   */
  startAutomaticChecks(enabled: () => boolean, firstDelayMs: number, intervalMs: number): () => void {
    if (!this.options.supported) return () => {};
    const tick = () => {
      if (enabled()) this.check();
    };
    let interval: ReturnType<typeof setInterval> | null = null;
    const first = setTimeout(() => {
      tick();
      interval = setInterval(tick, intervalMs);
    }, firstDelayMs);
    return () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    };
  }

  private set(changes: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...changes };
    this.options.onChange?.(this.getStatus());
  }
}

const now = () => new Date().toISOString();
