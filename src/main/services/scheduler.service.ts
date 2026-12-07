import cron from 'node-cron';
import { BackupJobRepository } from '../database/repositories/backup-job.repo';
import { BackupService } from './backup.service';
import { JOB_ALREADY_RUNNING } from '../../shared/backup-run';
import { nextCronRun, normalizeCronWeekdays } from './cron-next';
import type { BackupJob, FrequencyType, FrequencyValue } from '../../shared/types';
import type Database from 'better-sqlite3';

/** A cron task, or the timer of an interval job */
interface ScheduledTask {
  destroy(): void;
}

const HOUR_MS = 60 * 60 * 1000;
/** How often interval jobs look whether they're due */
const INTERVAL_CHECK_MS = 30 * 1000;

/**
 * The first run of an interval after `previous` that's later than `now`: one
 * interval on, or more if runs were missed while the computer slept.
 */
export function nextIntervalRun(previous: number, intervalMs: number, now: number): number {
  const missed = Math.max(0, Math.floor((now - previous) / intervalMs));
  return previous + (missed + 1) * intervalMs;
}

export class SchedulerService {
  private tasks = new Map<string, ScheduledTask>();
  private jobRepo: BackupJobRepository;
  private backupService: BackupService;

  constructor(db: Database.Database, backupService: BackupService) {
    this.jobRepo = new BackupJobRepository(db);
    this.backupService = backupService;
  }

  /** Schedules every job, then runs the ones that were due while the app was closed. */
  async initialize(): Promise<void> {
    // Read which runs were missed first: scheduling stores each job's next run
    const missed = this.jobRepo.findDue(new Date().toISOString());
    for (const job of this.jobRepo.findAll()) {
      this.syncJob(job);
    }
    for (const job of missed) {
      console.log(`Running missed backup for job: ${job.name}`);
      try {
        await this.backupService.executeJob(job.id);
      } catch (err) {
        console.error(`Missed backup failed for job ${job.name}:`, err);
      }
    }
  }

  /**
   * Brings a job's schedule and stored next run in line with its settings.
   * Call it whenever a job is created or changed.
   */
  syncJob(job: BackupJob): void {
    this.unscheduleJob(job.id);

    if (job.isActive && job.frequencyType === 'interval') {
      this.scheduleInterval(job);
      return;
    }

    const expression = job.isActive ? frequencyToCron(job.frequencyType, job.frequencyValue) : null;
    if (!expression || !cron.validate(expression)) {
      if (expression) console.error(`Invalid cron expression for job ${job.id}: ${expression}`);
      this.jobRepo.setNextRunAt(job.id, null);
      return;
    }

    const task = cron.schedule(expression, async () => {
      this.recordNextRun(job.id, expression);
      await this.runScheduled(job.id);
    });
    this.tasks.set(job.id, task);
    this.recordNextRun(job.id, expression);
  }

  unscheduleJob(jobId: string): void {
    const existing = this.tasks.get(jobId);
    if (existing) {
      existing.destroy();
      this.tasks.delete(jobId);
    }
  }

  stopAll(): void {
    for (const [, task] of this.tasks) {
      task.destroy();
    }
    this.tasks.clear();
  }

  getScheduledJobIds(): string[] {
    return Array.from(this.tasks.keys());
  }

  /**
   * Runs a job every so many hours, evenly spaced: the first run comes that long
   * after the schedule is saved, and each one that long after the one before.
   */
  private scheduleInterval(job: BackupJob): void {
    const intervalMs = getIntervalHours(job.frequencyValue) * HOUR_MS;
    if (!intervalMs) {
      this.jobRepo.setNextRunAt(job.id, null);
      return;
    }

    // Keep the stored next run when it still fits, so edits like a rename don't move it;
    // a new, shorter or resumed schedule starts again from now
    const now = Date.now();
    const saved = job.nextRunAt ? Date.parse(job.nextRunAt) : NaN;
    let next = saved > now && saved - now <= intervalMs ? saved : now + intervalMs;
    this.jobRepo.setNextRunAt(job.id, new Date(next).toISOString());

    const timer = setInterval(async () => {
      if (Date.now() < next) return;
      next = nextIntervalRun(next, intervalMs, Date.now());
      this.jobRepo.setNextRunAt(job.id, new Date(next).toISOString());
      await this.runScheduled(job.id);
    }, INTERVAL_CHECK_MS);
    this.tasks.set(job.id, { destroy: () => clearInterval(timer) });
  }

  /** Runs a job that's due, skipping it if its previous run hasn't finished. */
  private async runScheduled(jobId: string): Promise<void> {
    try {
      await this.backupService.executeJob(jobId);
    } catch (err) {
      if (err instanceof Error && err.message === JOB_ALREADY_RUNNING) {
        console.log(`Skipped scheduled backup for job ${jobId}: it's still running`);
      } else {
        console.error(`Scheduled backup failed for job ${jobId}:`, err);
      }
    }
  }

  private recordNextRun(jobId: string, expression: string): void {
    const next = nextCronRun(expression);
    this.jobRepo.setNextRunAt(jobId, next ? next.toISOString() : null);
  }
}

/** An interval schedule's hours, or 0 if it has none that can be used. */
export function getIntervalHours(frequencyValue: FrequencyValue | null): number {
  const hours = frequencyValue?.hours;
  return typeof hours === 'number' && Number.isInteger(hours) && hours >= 1 ? hours : 0;
}

/** The cron expression for a schedule; null for manual and interval schedules, which don't use one. */
export function frequencyToCron(
  frequencyType: FrequencyType,
  frequencyValue: FrequencyValue | null
): string | null {
  if (!frequencyValue && frequencyType !== 'manual') return null;

  switch (frequencyType) {
    case 'manual':
    case 'interval':
      return null;

    case 'daily': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      return `${minute} ${hour} * * *`;
    }

    case 'weekly': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      const dayMap: Record<string, number> = {
        sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
        thursday: 4, friday: 5, saturday: 6,
      };
      const day = dayMap[frequencyValue?.day ?? 'monday'] ?? 1;
      return `${minute} ${hour} * * ${day}`;
    }

    case 'monthly': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      const dayOfMonth = frequencyValue?.dayOfMonth ?? 1;
      return `${minute} ${hour} ${dayOfMonth} * *`;
    }

    case 'cron':
      // Scheduling and the shown next run both use the corrected weekdays
      return frequencyValue?.expression ? normalizeCronWeekdays(frequencyValue.expression) : null;

    default:
      return null;
  }
}

/** When a schedule next runs after `after`, as an ISO string; null for manual or invalid schedules. */
export function computeNextRun(
  frequencyType: FrequencyType,
  frequencyValue: FrequencyValue | null,
  after: Date = new Date()
): string | null {
  // An interval counts from when it's saved
  if (frequencyType === 'interval') {
    const hours = getIntervalHours(frequencyValue);
    return hours ? new Date(after.getTime() + hours * HOUR_MS).toISOString() : null;
  }
  const expression = frequencyToCron(frequencyType, frequencyValue);
  if (!expression || !cron.validate(expression)) return null;
  return nextCronRun(expression, after)?.toISOString() ?? null;
}

/** Why a schedule can't be saved, or null if it's fine. */
export function getScheduleError(frequencyType: FrequencyType, frequencyValue: FrequencyValue | null): string | null {
  if (frequencyType === 'manual') return null;
  if (frequencyType === 'interval') return getIntervalHours(frequencyValue) ? null : 'This schedule is not valid';
  const expression = frequencyToCron(frequencyType, frequencyValue);
  if (!expression || !cron.validate(expression)) {
    return frequencyType === 'cron' ? 'This is not a valid cron expression' : 'This schedule is not valid';
  }
  if (!nextCronRun(expression)) return 'This schedule never runs';
  return null;
}
