import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type {
  CreateLocationDto,
  UpdateLocationDto,
  CreateBackupJobDto,
  UpdateBackupJobDto,
  BackupLocation,
  BackupJob,
  BackupRun,
  BackupProgress,
  BackupProblem,
  AppSettings,
  SourceType,
  UpdateStatus,
} from '../shared/types';

const electronAPI = {
  locations: {
    list: (): Promise<BackupLocation[]> =>
      ipcRenderer.invoke(IPC.LOCATION_LIST),
    create: (dto: CreateLocationDto): Promise<BackupLocation> =>
      ipcRenderer.invoke(IPC.LOCATION_CREATE, dto),
    update: (id: string, dto: UpdateLocationDto): Promise<BackupLocation> =>
      ipcRenderer.invoke(IPC.LOCATION_UPDATE, id, dto),
    delete: (id: string): Promise<void> =>
      ipcRenderer.invoke(IPC.LOCATION_DELETE, id),
    browse: (): Promise<string | null> =>
      ipcRenderer.invoke(IPC.LOCATION_BROWSE),
  },
  backups: {
    list: (): Promise<BackupJob[]> =>
      ipcRenderer.invoke(IPC.BACKUP_LIST),
    get: (id: string): Promise<BackupJob | null> =>
      ipcRenderer.invoke(IPC.BACKUP_GET, id),
    create: (dto: CreateBackupJobDto): Promise<BackupJob> =>
      ipcRenderer.invoke(IPC.BACKUP_CREATE, dto),
    update: (id: string, dto: UpdateBackupJobDto): Promise<BackupJob> =>
      ipcRenderer.invoke(IPC.BACKUP_UPDATE, id, dto),
    delete: (id: string): Promise<void> =>
      ipcRenderer.invoke(IPC.BACKUP_DELETE, id),
    runNow: (id: string): Promise<void> =>
      ipcRenderer.invoke(IPC.BACKUP_RUN_NOW, id),
    /** Whether the job is running now, started by hand or by its schedule */
    isRunning: (id: string): Promise<boolean> =>
      ipcRenderer.invoke(IPC.BACKUP_IS_RUNNING, id),
    /** Stops the job if it's running, skipping any locations it hadn't reached */
    stop: (id: string): Promise<void> =>
      ipcRenderer.invoke(IPC.BACKUP_STOP, id),
    claimFolder: (runId: string): Promise<{ folder: string }> =>
      ipcRenderer.invoke(IPC.BACKUP_CLAIM_FOLDER, runId),
    /** Opens the job's backup at a location in File Explorer */
    openFolder: (jobId: string, locationId: string): Promise<void> =>
      ipcRenderer.invoke(IPC.BACKUP_OPEN_FOLDER, jobId, locationId),
  },
  runs: {
    history: (jobId: string): Promise<BackupRun[]> =>
      ipcRenderer.invoke(IPC.RUN_HISTORY, jobId),
    get: (runId: string): Promise<BackupRun | null> =>
      ipcRenderer.invoke(IPC.RUN_GET, runId),
    onProgress: (callback: (data: BackupProgress) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: BackupProgress) => callback(data);
      ipcRenderer.on(IPC.RUN_PROGRESS, handler);
      return () => {
        ipcRenderer.removeListener(IPC.RUN_PROGRESS, handler);
      };
    },
    problems: (): Promise<BackupProblem[]> =>
      ipcRenderer.invoke(IPC.RUN_PROBLEMS),
    dismiss: (runId: string): Promise<void> =>
      ipcRenderer.invoke(IPC.RUN_DISMISS, runId),
    /** Opens the folder a run backed up into, in File Explorer */
    openFolder: (runId: string): Promise<void> =>
      ipcRenderer.invoke(IPC.RUN_OPEN_FOLDER, runId),
    onProblemsChanged: (callback: (problems: BackupProblem[]) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, problems: BackupProblem[]) => callback(problems);
      ipcRenderer.on(IPC.PROBLEMS_CHANGED, handler);
      return () => {
        ipcRenderer.removeListener(IPC.PROBLEMS_CHANGED, handler);
      };
    },
  },
  ui: {
    /** Called with a job's ID to open its page, or null to open the dashboard */
    onOpenJob: (callback: (jobId: string | null) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, jobId: string | null) => callback(jobId);
      ipcRenderer.on(IPC.OPEN_JOB, handler);
      return () => {
        ipcRenderer.removeListener(IPC.OPEN_JOB, handler);
      };
    },
  },
  source: {
    browse: (type: SourceType): Promise<string | null> =>
      ipcRenderer.invoke(IPC.SOURCE_BROWSE, type),
  },
  settings: {
    get: (): Promise<AppSettings> =>
      ipcRenderer.invoke(IPC.SETTINGS_GET),
    update: (settings: Partial<AppSettings>): Promise<AppSettings> =>
      ipcRenderer.invoke(IPC.SETTINGS_UPDATE, settings),
  },
  updates: {
    status: (): Promise<UpdateStatus> =>
      ipcRenderer.invoke(IPC.UPDATE_STATUS),
    check: (): Promise<UpdateStatus> =>
      ipcRenderer.invoke(IPC.UPDATE_CHECK),
    install: (): Promise<void> =>
      ipcRenderer.invoke(IPC.UPDATE_INSTALL),
    onChange: (callback: (status: UpdateStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status);
      ipcRenderer.on(IPC.UPDATE_CHANGED, handler);
      return () => {
        ipcRenderer.removeListener(IPC.UPDATE_CHANGED, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

export type ElectronAPI = typeof electronAPI;
