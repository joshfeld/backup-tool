export interface BackupLocation {
  id: string;
  name: string;
  path: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SourceType = 'folder' | 'file';
export type FrequencyType = 'manual' | 'interval' | 'daily' | 'weekly' | 'monthly' | 'cron';
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface FrequencyValue {
  hours?: number;
  time?: string;
  day?: string;
  dayOfMonth?: number;
  expression?: string;
}

export interface BackupJob {
  id: string;
  name: string;
  sourcePath: string;
  sourceType: SourceType;
  frequencyType: FrequencyType;
  frequencyValue: FrequencyValue | null;
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  locationIds: string[];
  /** Days a folder job keeps files its mirror would delete or replace; 0 keeps none */
  keepRemovedDays: number;
  /** Folder names, wildcards or full paths a folder job skips */
  excludeFolders: string[];
  /** File names or wildcards a folder job skips */
  excludeFiles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BackupRun {
  id: string;
  jobId: string;
  locationId: string;
  status: RunStatus;
  startedAt: string;
  completedAt: string | null;
  filesCopied: number;
  bytesCopied: number;
  errorMessage: string | null;
  outputLog: string | null;
  /** Where the run copied to. Not recorded before job folders were marked. */
  destPath: string | null;
}

/** A job whose latest finished run to a location failed, and that hasn't been dismissed */
export interface BackupProblem {
  runId: string;
  jobId: string;
  jobName: string;
  locationId: string;
  locationName: string;
  failedAt: string;
  message: string;
}

export interface CreateLocationDto {
  name: string;
  path: string;
}

export interface UpdateLocationDto {
  name?: string;
  path?: string;
  isActive?: boolean;
}

export interface CreateBackupJobDto {
  name: string;
  sourcePath: string;
  sourceType: SourceType;
  frequencyType: FrequencyType;
  frequencyValue: FrequencyValue | null;
  locationIds: string[];
  /** Defaults to DEFAULT_KEEP_REMOVED_DAYS */
  keepRemovedDays?: number;
  excludeFolders?: string[];
  excludeFiles?: string[];
}

export interface UpdateBackupJobDto {
  name?: string;
  frequencyType?: FrequencyType;
  frequencyValue?: FrequencyValue | null;
  locationIds?: string[];
  isActive?: boolean;
  keepRemovedDays?: number;
  excludeFolders?: string[];
  excludeFiles?: string[];
}

export interface BackupProgress {
  runId: string;
  jobId: string;
  locationId: string;
  filesCopied: number;
  bytesCopied: number;
  currentFile: string;
  status: RunStatus;
}

export type AppView = 'dashboard' | 'locations' | 'backups' | 'settings';

export interface AppSettings {
  closeToTray: boolean;
  startOnBoot: boolean;
  logRetentionDays: number;
  autoUpdate: boolean;
  notifyOnFailure: boolean;
}

export type UpdateState =
  | 'unsupported' // Development runs and anything not installed by the installer
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'up-to-date'
  | 'ready' // Downloaded, used from the next start
  | 'error';

export interface UpdateStatus {
  state: UpdateState;
  currentVersion: string;
  /** The version downloaded and waiting for a restart */
  readyVersion: string | null;
  lastChecked: string | null;
  error: string | null;
}
