import { app, ipcMain, dialog, shell, BrowserWindow } from 'electron';
import { IPC } from '../shared/ipc-channels';
import {
  CreateLocationSchema,
  UpdateLocationSchema,
  CreateBackupJobSchema,
  UpdateBackupJobSchema,
  UuidSchema,
  SourceBrowseSchema,
  AppSettingsSchema,
} from '../shared/validation';
import { LocationRepository } from './database/repositories/location.repo';
import { BackupJobRepository } from './database/repositories/backup-job.repo';
import { BackupRunRepository } from './database/repositories/backup-run.repo';
import { BackupService } from './services/backup.service';
import { SchedulerService, getScheduleError } from './services/scheduler.service';
import { validateAbsolutePath } from './utils/paths';
import { claimJobFolder, getDestinationPath } from './services/job-folder';
import { getJobNameError } from '../shared/job-name';
import { getExclusionsError } from '../shared/exclusions';
import { JOB_ALREADY_RUNNING } from '../shared/backup-run';
import { SettingsStore } from './settings';
import { setStartOnBoot } from './login-item';
import { AppUpdater, NOT_READY_ERROR } from './updater';
import { FailureAlerts } from './failure-alerts';
import type { UpdateStatus } from '../shared/types';
import type Database from 'better-sqlite3';
import fs from 'fs';

const DUPLICATE_NAME_ERROR = 'Another backup job already has this name';

export interface IpcServices {
  settings?: SettingsStore;
  /** Shared with the scheduler, so Cancel can stop scheduled runs too */
  backupService?: BackupService;
  /** Kept in step with saved jobs; tests can leave it out */
  scheduler?: SchedulerService;
  /** Left out in development and tests, where updates are unsupported */
  updater?: AppUpdater;
  /** Told when saved jobs or locations change what needs attention */
  alerts?: FailureAlerts;
}

export function registerIpcHandlers(db: Database.Database, services: IpcServices = {}): void {
  const locationRepo = new LocationRepository(db);
  const jobRepo = new BackupJobRepository(db);
  const runRepo = new BackupRunRepository(db);
  const settings = services.settings ?? new SettingsStore(db);
  const backupService = services.backupService ?? new BackupService(db);
  const { scheduler, updater, alerts } = services;

  // --- Locations ---

  ipcMain.handle(IPC.LOCATION_LIST, async () => {
    return locationRepo.findAll();
  });

  ipcMain.handle(IPC.LOCATION_CREATE, async (_event, dto: unknown) => {
    const parsed = CreateLocationSchema.parse(dto);

    if (!validateAbsolutePath(parsed.path)) {
      throw new Error('Invalid path: must be absolute without parent traversal');
    }

    if (!fs.existsSync(parsed.path)) {
      throw new Error(`Path does not exist: ${parsed.path}`);
    }

    if (locationRepo.existsByPath(parsed.path)) {
      throw new Error('A location with this path already exists');
    }

    return locationRepo.create(parsed);
  });

  ipcMain.handle(IPC.LOCATION_UPDATE, async (_event, id: unknown, dto: unknown) => {
    const validId = UuidSchema.parse(id);
    const parsed = UpdateLocationSchema.parse(dto);

    if (parsed.path) {
      if (!validateAbsolutePath(parsed.path)) {
        throw new Error('Invalid path: must be absolute without parent traversal');
      }
      if (!fs.existsSync(parsed.path)) {
        throw new Error(`Path does not exist: ${parsed.path}`);
      }
    }

    const result = locationRepo.update(validId, parsed);
    if (!result) throw new Error('Location not found');
    alerts?.refresh(); // Failures at a turned-off location no longer need attention
    return result;
  });

  ipcMain.handle(IPC.LOCATION_DELETE, async (_event, id: unknown) => {
    const validId = UuidSchema.parse(id);
    if (!locationRepo.delete(validId)) {
      throw new Error('Location not found');
    }
    alerts?.refresh();
  });

  ipcMain.handle(IPC.LOCATION_BROWSE, async () => {
    const win = BrowserWindow.getFocusedWindow();
    if (!win) return null;

    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      title: 'Select Backup Location',
    });

    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  // --- Backup Jobs ---

  ipcMain.handle(IPC.BACKUP_LIST, async () => {
    return jobRepo.findAll();
  });

  ipcMain.handle(IPC.BACKUP_GET, async (_event, id: unknown) => {
    const validId = UuidSchema.parse(id);
    return jobRepo.findById(validId);
  });

  ipcMain.handle(IPC.BACKUP_CREATE, async (_event, dto: unknown) => {
    const parsed = CreateBackupJobSchema.parse(dto);

    // Folder jobs back up to <location>\<job name>, so a shared name means a shared folder
    if (jobRepo.findOthersWithName(parsed.name).length > 0) {
      throw new Error(DUPLICATE_NAME_ERROR);
    }

    if (!validateAbsolutePath(parsed.sourcePath)) {
      throw new Error('Invalid source path: must be absolute without parent traversal');
    }

    if (!fs.existsSync(parsed.sourcePath)) {
      throw new Error(`Source path does not exist: ${parsed.sourcePath}`);
    }

    // Verify all location IDs exist
    for (const locId of parsed.locationIds) {
      if (!locationRepo.findById(locId)) {
        throw new Error(`Location not found: ${locId}`);
      }
    }

    const scheduleError = getScheduleError(parsed.frequencyType, parsed.frequencyValue);
    if (scheduleError) throw new Error(scheduleError);

    // Full paths to skip must be inside the source
    const exclusionsError = getExclusionsError({ folders: parsed.excludeFolders, files: parsed.excludeFiles }, parsed.sourcePath);
    if (exclusionsError) throw new Error(exclusionsError);

    const job = jobRepo.create(parsed);
    scheduler?.syncJob(job);
    return jobRepo.findById(job.id);
  });

  ipcMain.handle(IPC.BACKUP_UPDATE, async (_event, id: unknown, dto: unknown) => {
    const validId = UuidSchema.parse(id);
    const parsed = UpdateBackupJobSchema.parse(dto);

    if (parsed.name && jobRepo.findOthersWithName(parsed.name, validId).length > 0) {
      throw new Error(DUPLICATE_NAME_ERROR);
    }

    if (parsed.locationIds) {
      for (const locId of parsed.locationIds) {
        if (!locationRepo.findById(locId)) {
          throw new Error(`Location not found: ${locId}`);
        }
      }
    }

    const existing = jobRepo.findById(validId);
    if (!existing) throw new Error('Backup job not found');
    const scheduleError = getScheduleError(
      parsed.frequencyType ?? existing.frequencyType,
      parsed.frequencyValue !== undefined ? parsed.frequencyValue : existing.frequencyValue
    );
    if (scheduleError) throw new Error(scheduleError);

    const exclusionsError = getExclusionsError({ folders: parsed.excludeFolders, files: parsed.excludeFiles }, existing.sourcePath);
    if (exclusionsError) throw new Error(exclusionsError);

    const result = jobRepo.update(validId, parsed);
    if (!result) throw new Error('Backup job not found');
    scheduler?.syncJob(result);
    alerts?.refresh(); // Pausing a job or removing a location changes what needs attention
    return jobRepo.findById(validId);
  });

  ipcMain.handle(IPC.BACKUP_DELETE, async (_event, id: unknown) => {
    const validId = UuidSchema.parse(id);
    if (!jobRepo.delete(validId)) {
      throw new Error('Backup job not found');
    }
    scheduler?.unscheduleJob(validId);
    alerts?.refresh();
  });

  ipcMain.handle(IPC.BACKUP_RUN_NOW, async (_event, id: unknown) => {
    const validId = UuidSchema.parse(id);
    const job = jobRepo.findById(validId);
    if (!job) throw new Error('Backup job not found');
    if (backupService.isJobRunning(validId)) throw new Error(JOB_ALREADY_RUNNING);
    // Execute asynchronously - don't await so the IPC returns immediately
    backupService.executeJob(validId).catch((err) => {
      console.error(`Backup job ${validId} failed:`, err);
    });
    return { message: 'Backup run initiated' };
  });

  ipcMain.handle(IPC.BACKUP_IS_RUNNING, async (_event, id: unknown) => {
    return backupService.isJobRunning(UuidSchema.parse(id));
  });

  ipcMain.handle(IPC.BACKUP_CANCEL, async (_event, runId: unknown) => {
    const validId = UuidSchema.parse(runId);
    const cancelled = backupService.cancelRun(validId);
    if (!cancelled) throw new Error('No active run found to cancel');
    return { message: 'Backup run cancelled' };
  });

  // The user confirmed that an existing folder a run refused is this job's to mirror into
  ipcMain.handle(IPC.BACKUP_CLAIM_FOLDER, async (_event, runId: unknown) => {
    const run = runRepo.findById(UuidSchema.parse(runId));
    const job = run ? jobRepo.findById(run.jobId) : null;
    const location = run ? locationRepo.findById(run.locationId) : null;
    if (!run || !job || !location) throw new Error('Backup run not found');
    if (job.sourceType !== 'folder') throw new Error('Only folder backups use their own folder');

    const nameError = getJobNameError(job.name);
    if (nameError) throw new Error(`${nameError}. Rename the job first.`);

    const folder = getDestinationPath(job, location);
    const claim = claimJobFolder({
      jobId: job.id,
      folder,
      locationPaths: locationRepo.findAll().map((l) => l.path),
      adoptExisting: true,
    });
    if (!claim.ok) throw new Error(claim.message);
    return { folder };
  });

  // --- Runs ---

  ipcMain.handle(IPC.RUN_HISTORY, async (_event, jobId: unknown) => {
    const validId = UuidSchema.parse(jobId);
    return runRepo.findByJobId(validId);
  });

  ipcMain.handle(IPC.RUN_GET, async (_event, runId: unknown) => {
    const validId = UuidSchema.parse(runId);
    return runRepo.findById(validId);
  });

  // --- Source Browse ---

  ipcMain.handle(IPC.SOURCE_BROWSE, async (_event, type: unknown) => {
    const sourceType = SourceBrowseSchema.parse(type);
    const win = BrowserWindow.getFocusedWindow();
    if (!win) return null;

    const properties: Electron.OpenDialogOptions['properties'] =
      sourceType === 'folder' ? ['openDirectory'] : ['openFile'];

    const result = await dialog.showOpenDialog(win, {
      properties,
      title: sourceType === 'folder' ? 'Select Folder to Back Up' : 'Select File to Back Up',
    });

    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  // --- Settings ---

  ipcMain.handle(IPC.SETTINGS_GET, async () => {
    return settings.get();
  });

  // Run history is trimmed on a timer (see run-history.ts), not here, so a value
  // typed by mistake doesn't delete history at once
  ipcMain.handle(IPC.SETTINGS_UPDATE, async (_event, changes: unknown) => {
    const parsed = AppSettingsSchema.parse(changes);
    const updated = settings.update(parsed);
    if (parsed.startOnBoot !== undefined) setStartOnBoot(updated.startOnBoot);
    return updated;
  });

  // --- Backups that need attention ---

  ipcMain.handle(IPC.RUN_PROBLEMS, async () => alerts?.getProblems() ?? runRepo.findProblems());

  ipcMain.handle(IPC.RUN_DISMISS, async (_event, runId: unknown) => {
    const validId = UuidSchema.parse(runId);
    const dismissed = alerts ? alerts.dismiss(validId) : runRepo.dismiss(validId);
    if (!dismissed) throw new Error('Failed backup run not found');
  });

  /** Opens a folder in File Explorer. openPath runs files, so only ever give it a folder. */
  const openFolder = async (folder: string, missing: string) => {
    if (!fs.existsSync(folder)) throw new Error(missing);
    if (!fs.statSync(folder).isDirectory()) throw new Error('There is no folder to open');
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
  };

  // Only folders the app recorded as a run's destination, never a path from the window
  ipcMain.handle(IPC.RUN_OPEN_FOLDER, async (_event, runId: unknown) => {
    const run = runRepo.findById(UuidSchema.parse(runId));
    if (!run?.destPath) throw new Error('This run has no folder to open');
    await openFolder(run.destPath, 'This folder no longer exists, or its drive is not connected');
  });

  // A job's backup at one of its locations, worked out from saved settings, never a path from the window
  ipcMain.handle(IPC.BACKUP_OPEN_FOLDER, async (_event, jobId: unknown, locationId: unknown) => {
    const job = jobRepo.findById(UuidSchema.parse(jobId));
    const location = locationRepo.findById(UuidSchema.parse(locationId));
    if (!job || !location || !job.locationIds.includes(location.id)) throw new Error('Backup not found');
    if (!fs.existsSync(location.path)) {
      throw new Error(`${location.name} isn't available. Is its drive connected?`);
    }
    await openFolder(getDestinationPath(job, location), "This job hasn't backed up here yet");
  });

  // --- App updates ---

  const unsupported = (): UpdateStatus => ({
    state: 'unsupported', currentVersion: app.getVersion(), readyVersion: null, lastChecked: null, error: null,
  });

  ipcMain.handle(IPC.UPDATE_STATUS, async () => updater?.getStatus() ?? unsupported());

  ipcMain.handle(IPC.UPDATE_CHECK, async () => updater?.check() ?? unsupported());

  ipcMain.handle(IPC.UPDATE_INSTALL, async () => {
    if (!updater) throw new Error(NOT_READY_ERROR);
    updater.install();
  });
}
