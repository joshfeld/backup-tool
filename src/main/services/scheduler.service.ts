import cron from 'node-cron';
import { BackupJobRepository } from '../database/repositories/backup-job.repo';
import { BackupService } from './backup.service';
import type { FrequencyType, FrequencyValue } from '../../shared/types';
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

  initialize(): void {
    // Load all active scheduled jobs and register them
    const jobs = this.jobRepo.findActive();
    for (const job of jobs) {
      if (job.frequencyType !== 'manual') {
        this.scheduleJob(job.id, job.frequencyType, job.frequencyValue);
      }
    }

    // Check for missed runs
    this.runMissedBackups();
  }

  scheduleJob(jobId: string, frequencyType: FrequencyType, frequencyValue: FrequencyValue | null): void {
    // Remove existing schedule if any
    this.unscheduleJob(jobId);

    if (frequencyType === 'manual') return;

    const cronExpression = frequencyToCron(frequencyType, frequencyValue);
    if (!cronExpression || !cron.validate(cronExpression)) {
      console.error(`Invalid cron expression for job ${jobId}: ${cronExpression}`);
      return;
    }

    const task = cron.schedule(cronExpression, async () => {
      try {
        await this.backupService.executeJob(jobId);

        // Compute and store next run time
        const nextRun = computeNextRun(frequencyType, frequencyValue);
        if (nextRun) {
          const job = this.jobRepo.findById(jobId);
          if (job) {
            this.jobRepo.updateRunTimestamps(jobId, new Date().toISOString(), nextRun);
          }
        }
      } catch (err) {
        console.error(`Scheduled backup failed for job ${jobId}:`, err);
      }
    });

    this.tasks.set(jobId, task);

    // Set the next run time in the database
    const nextRun = computeNextRun(frequencyType, frequencyValue);
    if (nextRun) {
      const job = this.jobRepo.findById(jobId);
      if (job) {
        this.jobRepo.updateRunTimestamps(jobId, job.lastRunAt ?? '', nextRun);
      }
    }
  }

  unscheduleJob(jobId: string): void {
    const existing = this.tasks.get(jobId);
    if (existing) {
      existing.stop();
      this.tasks.delete(jobId);
    }
  }

  private async runMissedBackups(): Promise<void> {
    const now = new Date().toISOString();
    const dueJobs = this.jobRepo.findDue(now);

    for (const job of dueJobs) {
      console.log(`Running missed backup for job: ${job.name}`);
      try {
        await this.backupService.executeJob(job.id);

        // Reschedule with next run time
        const nextRun = computeNextRun(job.frequencyType, job.frequencyValue);
        this.jobRepo.updateRunTimestamps(job.id, now, nextRun);
      } catch (err) {
        console.error(`Missed backup failed for job ${job.name}:`, err);
      }
    }
  }

  stopAll(): void {
    for (const [, task] of this.tasks) {
      task.stop();
    }
    this.tasks.clear();
  }

  getScheduledJobIds(): string[] {
    return Array.from(this.tasks.keys());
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

export function computeNextRun(
  frequencyType: FrequencyType,
  frequencyValue: FrequencyValue | null
): string | null {
  if (frequencyType === 'manual') return null;

  const now = new Date();

  switch (frequencyType) {
    case 'interval': {
      const hours = frequencyValue?.hours ?? 4;
      const next = new Date(now.getTime() + hours * 3600 * 1000);
      return next.toISOString();
    }

    case 'daily': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      const next = new Date(now);
      next.setHours(hour, minute, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      return next.toISOString();
    }

    case 'weekly': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      const dayMap: Record<string, number> = {
        sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
        thursday: 4, friday: 5, saturday: 6,
      };
      const targetDay = dayMap[frequencyValue?.day ?? 'monday'] ?? 1;
      const next = new Date(now);
      next.setHours(hour, minute, 0, 0);
      const currentDay = next.getDay();
      let daysUntil = targetDay - currentDay;
      if (daysUntil < 0 || (daysUntil === 0 && next <= now)) {
        daysUntil += 7;
      }
      next.setDate(next.getDate() + daysUntil);
      return next.toISOString();
    }

    case 'monthly': {
      const time = frequencyValue?.time ?? '02:00';
      const [hour, minute] = time.split(':').map(Number);
      const dayOfMonth = frequencyValue?.dayOfMonth ?? 1;
      const next = new Date(now);
      next.setDate(dayOfMonth);
      next.setHours(hour, minute, 0, 0);
      if (next <= now) next.setMonth(next.getMonth() + 1);
      return next.toISOString();
    }

    case 'cron':
      // For custom cron, approximate: assume next run in 24 hours
      return new Date(now.getTime() + 86400 * 1000).toISOString();

    default:
      return null;
  }
}
