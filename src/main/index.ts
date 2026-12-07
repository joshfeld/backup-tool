import { app, BrowserWindow, Tray, Menu, nativeImage, Notification, session } from 'electron';
import path from 'path';
import { getDatabase, closeDatabase } from './database/connection';
import { registerIpcHandlers } from './ipc-handlers';
import { BackupService } from './services/backup.service';
import { SchedulerService } from './services/scheduler.service';
import { startRunHistoryPruning } from './services/run-history';
import { BackupRunRepository } from './database/repositories/backup-run.repo';
import { SettingsStore, DEFAULT_SETTINGS } from './settings';
import { setStartOnBoot, START_HIDDEN_ARG } from './login-item';
import { applyContentSecurityPolicy, denyAllPermissions, lockDownWebContents } from './web-security';
import { pathToFileURL } from 'url';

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
app.on('second-instance', () => {
  mainWindow?.show();
  mainWindow?.focus();
});

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let scheduler: SchedulerService | null = null;
let settings: SettingsStore | null = null;
let stopPruning: (() => void) | null = null;
let isQuitting = false;

const getSettings = () => settings?.get() ?? DEFAULT_SETTINGS;

// Started by Windows at sign-in: stay in the tray
const startHidden = process.argv.includes(START_HIDDEN_ARG);

const createWindow = (): void => {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets/icon.png')
    : path.join(app.getAppPath(), 'assets/icon.png');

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

  // Load the renderer
  mainWindow.loadURL(appUrl);
};

// The app's own page, the only one its window may show
const appUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL
  ?? pathToFileURL(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)).href;

// Applies to every window and web view the app creates
app.on('web-contents-created', (_event, contents) => {
  lockDownWebContents(contents, () => appUrl);
});

function createTray(): void {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets/icon.png')
    : path.join(app.getAppPath(), 'assets/icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });

  tray = new Tray(icon);
  tray.setToolTip('Backup Tool');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: () => {
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  // Double-click tray icon to show window
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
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
  scheduler = new SchedulerService(db, backupService);
  registerIpcHandlers(db, { settings, backupService, scheduler });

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

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  } else {
    mainWindow?.show();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (scheduler) scheduler.stopAll();
  stopPruning?.();
  closeDatabase();
});

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

// Vite dev server URL and window name declarations
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;
