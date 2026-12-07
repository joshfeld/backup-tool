import cron from 'node-cron';
import { BackupJobRepository } from '../database/repositories/backup-job.repo';
import { BackupService } from './backup.service';
import { nextCronRun } from './cron-next';
import type { BackupJob, FrequencyType, FrequencyValue } from '../../shared/types';
import type Database from 'better-sqlite3';

type ScheduledTask = ReturnType<typeof cron.schedule>;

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

    const expression = job.isActive ? frequencyToCron(job.frequencyType, job.frequencyValue) : null;
    if (!expression || !cron.validate(expression)) {
      if (expression) console.error(`Invalid cron expression for job ${job.id}: ${expression}`);
      this.jobRepo.setNextRunAt(job.id, null);
      return;
    }

    const task = cron.schedule(expression, async () => {
      this.recordNextRun(job.id, expression);
      try {
        await this.backupService.executeJob(job.id);
      } catch (err) {
        console.error(`Scheduled backup failed for job ${job.id}:`, err);
      }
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

  private recordNextRun(jobId: string, expression: string): void {
    const next = nextCronRun(expression);
    this.jobRepo.setNextRunAt(jobId, next ? next.toISOString() : null);
  }
}

export function frequencyToCron(
  frequencyType: FrequencyType,
  frequencyValue: FrequencyValue | null
): string | null {
  if (!frequencyValue && frequencyType !== 'manual') return null;

  switch (frequencyType) {
    case 'manual':
      return null;

    case 'interval': {
      const hours = frequencyValue?.hours ?? 4;
      return `0 */${hours} * * *`;
    }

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
      return frequencyValue?.expression ?? null;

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
  const expression = frequencyToCron(frequencyType, frequencyValue);
  if (!expression || !cron.validate(expression)) return null;
  return nextCronRun(expression, after)?.toISOString() ?? null;
}

/** Why a schedule can't be saved, or null if it's fine. */
export function getScheduleError(frequencyType: FrequencyType, frequencyValue: FrequencyValue | null): string | null {
  if (frequencyType === 'manual') return null;
  const expression = frequencyToCron(frequencyType, frequencyValue);
  if (!expression || !cron.validate(expression)) {
    return frequencyType === 'cron' ? 'This is not a valid cron expression' : 'This schedule is not valid';
  }
  if (!nextCronRun(expression)) return 'This schedule never runs';
  return null;
}
