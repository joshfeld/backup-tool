import { app, autoUpdater, BrowserWindow, Tray, Menu, nativeImage, Notification, session } from 'electron';
import type { NativeImage } from 'electron';
import fs from 'fs';
import path from 'path';
import { getDatabase, closeDatabase } from './database/connection';
import { registerIpcHandlers } from './ipc-handlers';
import { BackupService } from './services/backup.service';
import { SchedulerService } from './services/scheduler.service';
import { startRunHistoryPruning } from './services/run-history';
import { BackupRunRepository } from './database/repositories/backup-run.repo';
import { SettingsStore, StoredValue, DEFAULT_SETTINGS } from './settings';
import { setStartOnBoot, START_HIDDEN_ARG } from './login-item';
import { applyContentSecurityPolicy, denyAllPermissions, lockDownWebContents } from './web-security';
import { AppUpdater } from './updater';
import { FailureAlerts, type FailureNotice } from './failure-alerts';
import { dotBitmap, withCornerDot } from './alert-icons';
import type { BackupProgress } from '../shared/types';
import { IPC } from '../shared/ipc-channels';
import { pathToFileURL } from 'url';

// Updates are checked once a week. The app looks whether a check is due shortly
// after starting, then hourly. Right after installing, Squirrel is still busy, so
// the first look waits longer. A failed check is tried again a day later.
const HOUR_MS = 60 * 60_000;
const UPDATE_SCHEDULE = {
  firstDelayMs: process.argv.includes('--squirrel-firstrun') ? 10 * 60_000 : 60_000,
  tickMs: HOUR_MS,
  intervalMs: 7 * 24 * HOUR_MS,
  retryMs: 24 * HOUR_MS,
};

// Don't leave a startup entry pointing at an uninstalled app
if (process.argv[1] === '--squirrel-uninstall') {
  setStartOnBoot(false);
}

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
const isSquirrelEvent: boolean = require('electron-squirrel-startup');
if (isSquirrelEvent) {
  app.quit();
}

// Only one copy runs, or scheduled backups would run twice. Launching it again,
// e.g. from a shortcut while it sits in the tray, shows the existing window.
const isPrimaryInstance = isSquirrelEvent || app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  app.quit();
}
app.on('second-instance', () => showWindow());

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let scheduler: SchedulerService | null = null;
let backups: BackupService | null = null;
let settings: SettingsStore | null = null;
let stopPruning: (() => void) | null = null;
let updater: AppUpdater | null = null;
let stopUpdateChecks: (() => void) | null = null;
let alerts: FailureAlerts | null = null;
let trayIcon: NativeImage | null = null;
let problemCount = 0;
let isQuitting = false;

const getSettings = () => settings?.get() ?? DEFAULT_SETTINGS;

// Started by Windows at sign-in: stay in the tray
const startHidden = process.argv.includes(START_HIDDEN_ARG);

const iconPath = app.isPackaged
  ? path.join(process.resourcesPath, 'assets/icon.png')
  : path.join(app.getAppPath(), 'assets/icon.png');

/** The window, unless it was closed and destroyed rather than hidden in the tray. */
function liveWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

/** Shows the window, opening a new one if it was closed. */
function showWindow(): void {
  let win = liveWindow();
  if (!win) {
    if (!app.isReady() || isQuitting) return;
    createWindow();
    win = liveWindow();
  }
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
}

const createWindow = (): void => {
  mainWindow = new BrowserWindow({
    icon: iconPath,
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: !startHidden,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Not in development, where Vite's live reload needs inline scripts
  if (!MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    applyContentSecurityPolicy(mainWindow.webContents.session);
  }

  // X button behavior: minimize to tray instead of quitting (if setting enabled)
  mainWindow.on('close', (event) => {
    if (!isQuitting && getSettings().closeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  const win = mainWindow;
  // E.g. closed while not set to minimize to the tray, or by the page itself
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // Load the renderer
  win.loadURL(appUrl);
  // A hidden window has no taskbar button, so the marker is set again each time it's shown
  win.on('show', () => showAttention(problemCount));
};

// The app's own page, the only one its window may show
const appUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL
  ?? pathToFileURL(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)).href;

// Applies to every window and web view the app creates
app.on('web-contents-created', (_event, contents) => {
  lockDownWebContents(contents, () => appUrl);
});

function createTray(): void {
  trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(trayIcon);
  showAttention(problemCount);

  // Double-click tray icon to show window
  tray.on('double-click', showWindow);
}

/** Marks the tray and taskbar icons, and says so in the tray, while backups need attention. */
function showAttention(count: number): void {
  problemCount = count;
  const description = count === 1 ? '1 backup needs attention' : `${count} backups need attention`;
  if (tray && trayIcon) {
    const { width, height } = trayIcon.getSize();
    tray.setImage(count > 0
      ? nativeImage.createFromBitmap(withCornerDot(trayIcon.toBitmap(), width, height), { width, height })
      : trayIcon);
    tray.setToolTip(count > 0 ? `Backup Tool: ${description}` : 'Backup Tool');
  }
  liveWindow()?.setOverlayIcon(
    count > 0 ? nativeImage.createFromBitmap(dotBitmap(16), { width: 16, height: 16 }) : null,
    count > 0 ? description : ''
  );
  updateTrayMenu();
}

/** Opens a job's page, or the dashboard when jobId is null. */
function openJob(jobId: string | null): void {
  showWindow();
  const win = liveWindow();
  if (!win) return;
  // A window opened just now must finish loading before it can be told
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => win.webContents.send(IPC.OPEN_JOB, jobId));
  else win.webContents.send(IPC.OPEN_JOB, jobId);
}

// Notifications only work while referenced, so their click handlers aren't lost
const shownNotifications = new Set<Notification>();

function showFailureNotice(notice: FailureNotice): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: notice.title, body: notice.body, icon: iconPath });
  shownNotifications.add(notification);
  notification.on('click', () => openJob(notice.jobId));
  notification.on('close', () => shownNotifications.delete(notification));
  notification.show();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const updateReady = updater?.getStatus().state === 'ready';
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: showWindow,
    },
    ...(problemCount > 0
      ? [{
          label: problemCount === 1 ? '1 Backup Needs Attention' : `${problemCount} Backups Need Attention`,
          click: () => openJob(null),
        }]
      : []),
    ...(updateReady
      ? [{
          label: 'Restart to Update',
          click: () => {
            try {
              updater?.install();
            } catch (err: any) {
              tray?.displayBalloon({ title: 'Backup Tool', content: err.message });
            }
          },
        }]
      : []),
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]));
}

function createUpdater(backupService: BackupService, lastCheckStore: StoredValue): AppUpdater {
  // Only the copy the installer put in place can update itself
  const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  return new AppUpdater({
    autoUpdater,
    feedUrl: UPDATE_FEED_URL,
    supported: process.platform === 'win32' && app.isPackaged && fs.existsSync(updateExe),
    currentVersion: app.getVersion(),
    isBusy: () => backupService.hasActiveRuns(),
    lastCheckStore,
    beforeInstall: () => {
      isQuitting = true; // So closing the window quits instead of hiding it in the tray
    },
    onChange: (status) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.UPDATE_CHANGED, status);
      updateTrayMenu();
    },
  });
}

app.on('ready', () => {
  // Installer events and second copies only quit
  if (isSquirrelEvent || !isPrimaryInstance) return;

  denyAllPermissions(session.defaultSession);

  // Initialize database, IPC handlers, and scheduler
  const db = getDatabase();
  settings = new SettingsStore(db);
  const backupService = new BackupService(db);
  backups = backupService;
  // Runs still "running" were cut off when the app last crashed or was ended
  const interrupted = backupService.failInterruptedRuns();
  if (interrupted) console.log(`Marked ${interrupted} interrupted backup run(s) as failed`);
  scheduler = new SchedulerService(db, backupService);
  updater = createUpdater(backupService, new StoredValue(db, 'lastUpdateCheck'));
  alerts = new FailureAlerts({
    runRepo: new BackupRunRepository(db),
    enabled: () => getSettings().notifyOnFailure,
    isAppInFront: () => {
      const win = liveWindow();
      return !!win && win.isVisible() && !win.isMinimized() && win.isFocused();
    },
    notify: showFailureNotice,
    onChange: (problems) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.PROBLEMS_CHANGED, problems);
      showAttention(problems.length);
    },
  });
  backupService.on('run-finished', (progress: BackupProgress) => {
    if (isQuitting) return; // The database closes as the app quits
    try {
      alerts?.runFinished(progress);
    } catch (err) {
      console.error('Could not report a finished backup:', err);
    }
  });
  registerIpcHandlers(db, { settings, backupService, scheduler, updater, alerts });
  problemCount = alerts.getProblems().length;
  stopUpdateChecks = updater.startAutomaticChecks({ ...UPDATE_SCHEDULE, enabled: () => getSettings().autoUpdate });

  // Keeps the startup entry in line with the setting, e.g. after a development run saved it
  setStartOnBoot(settings.get().startOnBoot);
  stopPruning = startRunHistoryPruning(new BackupRunRepository(db), () => getSettings().logRetentionDays);

  scheduler.initialize().catch((err) => console.error('Could not start the scheduler:', err));

  createWindow();
  createTray();
});

app.on('window-all-closed', () => {
  // Don't quit when all windows are closed (tray keeps running)
  // Only quit on macOS if not using close-to-tray
  if (process.platform !== 'darwin' && !getSettings().closeToTray) {
    app.quit();
  }
});

app.on('activate', () => showWindow());

app.on('before-quit', () => {
  isQuitting = true;
  if (scheduler) scheduler.stopAll();
  backups?.stopAll(); // Before the database closes: it records the stopped runs
  stopPruning?.();
  stopUpdateChecks?.();
  alerts?.stop();
  closeDatabase();
});

export function getMainWindow(): BrowserWindow | null {
  return liveWindow();
}

// Vite dev server URL and window name declarations
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;
// Where updates come from, set at build time in vite.main.config.ts
declare const UPDATE_FEED_URL: string;
