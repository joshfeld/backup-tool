import { BrowserWindow } from 'electron';
import { BackupJobRepository } from '../database/repositories/backup-job.repo';
import { BackupRunRepository } from '../database/repositories/backup-run.repo';
import { LocationRepository } from '../database/repositories/location.repo';
import { previewRobocopyMirror, spawnRobocopy } from './robocopy';
import { describeKeeping, keepFiles, pruneKeptFiles } from './kept-files';
import { claimJobFolder, getDestinationPath } from './job-folder';
import { IPC } from '../../shared/ipc-channels';
import { getJobNameError } from '../../shared/job-name';
import type { BackupJob, BackupProgress } from '../../shared/types';
import type Database from 'better-sqlite3';
import type { ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { INTERRUPTED_RUN, JOB_ALREADY_RUNNING, STOPPED_BY_QUIT } from '../../shared/backup-run';

/**
 * Runs backup jobs. Emits 'run-finished' with the final BackupProgress of each run
 * that completes, fails or is cancelled.
 */
export class BackupService extends EventEmitter {
  private jobRepo: BackupJobRepository;
  private runRepo: BackupRunRepository;
  private locRepo: LocationRepository;
  private activeProcesses = new Map<string, ChildProcess>();
  /** Runs stopped with cancelRun, whose robocopy result must not overwrite "cancelled" */
  private cancelledRuns = new Set<string>();
  /** Jobs with a run in progress, from the start of their first location to the end of their last */
  private runningJobs = new Set<string>();
  /** Set by stopAll as the app quits: no run continues or starts, and the database may be closed */
  private stopped = false;

  constructor(db: Database.Database) {
    super();
    this.jobRepo = new BackupJobRepository(db);
    this.runRepo = new BackupRunRepository(db);
    this.locRepo = new LocationRepository(db);
  }

  /** True from when a job starts running until its last location is done */
  isJobRunning(jobId: string): boolean {
    return this.runningJobs.has(jobId);
  }

  /**
   * Backs a job up to each of its locations in turn. A job runs only once at a
   * time: two mirrors into one folder would trip over each other, so a second
   * request while it's running throws JOB_ALREADY_RUNNING.
   */
  async executeJob(jobId: string): Promise<void> {
    if (this.stopped) return;
    const job = this.jobRepo.findById(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    if (this.runningJobs.has(jobId)) throw new Error(JOB_ALREADY_RUNNING);

    this.runningJobs.add(jobId);
    try {
      await this.runAtLocations(job);
    } finally {
      this.runningJobs.delete(jobId);
    }
  }

  private async runAtLocations(job: BackupJob): Promise<void> {
    const jobId = job.id;
    for (const locationId of job.locationIds) {
      if (this.stopped) return;
      const location = this.locRepo.findById(locationId);
      if (!location || !location.isActive) continue;

      const destPath = getDestinationPath(job, location);

      const run = this.runRepo.create(job.id, locationId);

      try {
        // Jobs saved before names were validated could mirror outside their own folder
        const nameError = job.sourceType === 'folder' ? getJobNameError(job.name) : null;
        if (nameError) {
          throw new Error(`Not run: unsafe job name. ${nameError}. Rename the job.`);
        }

        // Two folder jobs with one name would mirror into the same folder and delete each other's files
        const sharesFolder = job.sourceType === 'folder' && this.jobRepo
          .findOthersWithName(job.name, job.id)
          .some((other) => other.sourceType === 'folder' && other.locationIds.includes(locationId));
        if (sharesFolder) {
          throw new Error('Not run: another job with the same name backs up to this location. Rename one of them.');
        }

        // Mirror only into a folder this job created and marked
        if (job.sourceType === 'folder') {
          const claim = claimJobFolder({
            jobId: job.id,
            folder: destPath,
            locationPaths: this.locRepo.findAll().map((l) => l.path),
            adoptExisting: this.runRepo.ranHereOnlyBeforeMarkers(job.id, locationId),
          });
          if (!claim.ok) throw new Error(`Not run: ${claim.message}`);
        }
        this.runRepo.setDestPath(run.id, destPath);

        // What the job skips; file jobs copy their one file
        const exclusions = job.sourceType === 'folder'
          ? { folders: job.excludeFolders, files: job.excludeFiles }
          : undefined;

        // Move aside what the mirror would delete or overwrite, so it can be got back
        let keepingLog = '';
        if (job.sourceType === 'folder' && job.keepRemovedDays > 0) {
          const preview = previewRobocopyMirror(job.sourcePath, destPath, exclusions);
          this.activeProcesses.set(run.id, preview.process);
          const plan = await preview.result;
          this.activeProcesses.delete(run.id);
          if (this.stopped) return; // stopAll has recorded the outcome
          if (this.cancelledRuns.delete(run.id)) continue;
          if (!plan.ok) throw new Error(plan.errorMessage ?? 'Could not check what the backup would change');

          const kept = keepFiles(destPath, plan.changes, new Date());
          if (kept.failures.length > 0) {
            const [first] = kept.failures;
            const count = kept.failures.length === 1 ? '1 file' : `${kept.failures.length} files`;
            throw new Error(
              `Nothing was copied, because ${count} the backup would have deleted or replaced couldn't be kept. ` +
              `${first.path}: ${first.error}`
            );
          }
          const pruned = pruneKeptFiles(destPath, job.keepRemovedDays, new Date());
          keepingLog = describeKeeping(kept, pruned, job.keepRemovedDays);
        }

        const { process: proc, result } = spawnRobocopy(
          job.sourcePath,
          destPath,
          job.sourceType,
          (progress) => {
            // Update run progress in database
            this.runRepo.updateProgress(run.id, progress.filesCopied, progress.bytesCopied);

            // Send progress to renderer
            this.sendProgress({
              runId: run.id,
              jobId: job.id,
              locationId,
              filesCopied: progress.filesCopied,
              bytesCopied: progress.bytesCopied,
              currentFile: progress.currentFile,
              status: 'running',
            });
          },
          exclusions
        );

        this.activeProcesses.set(run.id, proc);

        const robocopyResult = await result;
        this.activeProcesses.delete(run.id);
        if (this.stopped) return; // stopAll has recorded the outcome

        // A stopped robocopy can still look successful; cancelRun has recorded the outcome
        if (this.cancelledRuns.delete(run.id)) continue;

        if (keepingLog) robocopyResult.outputLog = `${keepingLog}\n\n${robocopyResult.outputLog}`.trim();

        if (robocopyResult.success) {
          this.runRepo.updateProgress(run.id, robocopyResult.filesCopied, robocopyResult.bytesCopied);
          this.runRepo.complete(run.id, 'completed', undefined, robocopyResult.outputLog);
          this.sendProgress({
            runId: run.id,
            jobId: job.id,
            locationId,
            filesCopied: robocopyResult.filesCopied,
            bytesCopied: robocopyResult.bytesCopied,
            currentFile: '',
            status: 'completed',
          });
        } else {
          this.runRepo.complete(run.id, 'failed', robocopyResult.errorMessage ?? undefined, robocopyResult.outputLog);
          this.sendProgress({
            runId: run.id,
            jobId: job.id,
            locationId,
            filesCopied: robocopyResult.filesCopied,
            bytesCopied: robocopyResult.bytesCopied,
            currentFile: '',
            status: 'failed',
          });
        }
      } catch (err: any) {
        this.activeProcesses.delete(run.id);
        if (this.stopped) return;
        this.runRepo.complete(run.id, 'failed', err.message, err.message);
        this.sendProgress({
          runId: run.id,
          jobId: job.id,
          locationId,
          filesCopied: 0,
          bytesCopied: 0,
          currentFile: '',
          status: 'failed',
        });
      }
    }

    // The next run is the scheduler's to set; a manual run doesn't change it
    this.jobRepo.setLastRunAt(jobId, new Date().toISOString());
  }

  /** True while robocopy is copying for any run */
  hasActiveRuns(): boolean {
    return this.activeProcesses.size > 0;
  }

  /**
   * Marks runs left "running" by a crash as failed. Call once at startup, before
   * any job runs. Returns how many there were.
   */
  failInterruptedRuns(): number {
    return this.runRepo.failRunning(INTERRUPTED_RUN);
  }

  /**
   * Stops every run as the app quits, so robocopy doesn't carry on after the app
   * has gone, and records them as stopped. Nothing runs afterwards. Call it
   * before the database closes.
   */
  stopAll(): void {
    this.stopped = true;
    for (const [runId, proc] of this.activeProcesses) {
      proc.kill();
      this.runRepo.complete(runId, 'cancelled', STOPPED_BY_QUIT, STOPPED_BY_QUIT);
    }
    this.activeProcesses.clear();
  }

  cancelRun(runId: string): boolean {
    const proc = this.activeProcesses.get(runId);
    if (proc) {
      this.cancelledRuns.add(runId);
      proc.kill();
      this.activeProcesses.delete(runId);
      this.runRepo.complete(runId, 'cancelled');
      const run = this.runRepo.findById(runId);
      if (run) {
        this.sendProgress({
          runId,
          jobId: run.jobId,
          locationId: run.locationId,
          filesCopied: run.filesCopied,
          bytesCopied: run.bytesCopied,
          currentFile: '',
          status: 'cancelled',
        });
      }
      return true;
    }
    return false;
  }

  private sendProgress(progress: BackupProgress): void {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      win.webContents.send(IPC.RUN_PROGRESS, progress);
    }
    if (progress.status !== 'running') this.emit('run-finished', progress);
  }
}
