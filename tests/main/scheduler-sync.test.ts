import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupService } from '../../src/main/services/backup.service';
import { SchedulerService } from '../../src/main/services/scheduler.service';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';
import type { BackupJob, CreateBackupJobDto } from '../../src/shared/types';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { isPackaged: false, setLoginItemSettings: () => {} },
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

let db: Database.Database;
let jobs: BackupJobRepository;
let locationId: string;
let executeJob: ReturnType<typeof vi.fn>;
let scheduler: SchedulerService;

const daily: Pick<CreateBackupJobDto, 'frequencyType' | 'frequencyValue'> = { frequencyType: 'daily', frequencyValue: { time: '02:00' } };
const createJob = (name: string, overrides: Partial<CreateBackupJobDto> = {}) =>
  jobs.create({ name, sourcePath: __dirname, sourceType: 'folder', ...daily, locationIds: [locationId], ...overrides });
const reload = (id: string) => jobs.findById(id)!;

beforeEach(() => {
  handlers.clear();
  db = new Database(':memory:');
  runMigrations(db);
  jobs = new BackupJobRepository(db);
  locationId = new LocationRepository(db).create({ name: 'L', path: 'E:\\Backups' }).id;
  executeJob = vi.fn().mockResolvedValue(undefined);
  scheduler = new SchedulerService(db, { executeJob } as unknown as BackupService);
});

afterEach(() => {
  scheduler.stopAll();
  db.close();
});

describe('SchedulerService.syncJob', () => {
  it('schedules an active job and stores its real next run', () => {
    const job = createJob('Daily');
    scheduler.syncJob(job);
    expect(scheduler.getScheduledJobIds()).toEqual([job.id]);
    const next = new Date(reload(job.id).nextRunAt!);
    expect(next.getHours()).toBe(2);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(next.getTime() - Date.now()).toBeLessThanOrEqual(86400000);
  });

  it.each([
    ['paused', (job: BackupJob) => ({ ...job, isActive: false })],
    ['switched to manual', (job: BackupJob) => ({ ...job, frequencyType: 'manual' as const, frequencyValue: null })],
  ])('unschedules a job that is %s and clears its next run', (_label, change) => {
    const job = createJob('Daily');
    scheduler.syncJob(job);
    scheduler.syncJob(change(reload(job.id)));
    expect(scheduler.getScheduledJobIds()).toEqual([]);
    expect(reload(job.id).nextRunAt).toBeNull();
  });

  it('replaces the old schedule when a job changes', () => {
    const job = createJob('Daily');
    scheduler.syncJob(job);
    scheduler.syncJob({ ...reload(job.id), frequencyValue: { time: '23:30' } });
    expect(scheduler.getScheduledJobIds()).toEqual([job.id]);
    expect(new Date(reload(job.id).nextRunAt!).getHours()).toBe(23);
  });
});

describe('every N hours', () => {
  const HOUR = 3_600_000;
  const start = new Date(2026, 11, 7, 22, 13).getTime(); // A time that isn't on the hour
  const every = (hours: number) => ({ frequencyType: 'interval' as const, frequencyValue: { hours } });
  const nextRun = (id: string) => Date.parse(reload(id).nextRunAt!);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
  });
  afterEach(() => vi.useRealTimers());

  it('runs that many hours after it was saved, then evenly, overnight too', async () => {
    const job = createJob('Every 5', every(5));
    scheduler.syncJob(job);
    expect(nextRun(job.id)).toBe(start + 5 * HOUR);

    await vi.advanceTimersByTimeAsync(5 * HOUR - 60_000);
    expect(executeJob).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(executeJob).toHaveBeenCalledTimes(1);
    expect(nextRun(job.id)).toBe(start + 10 * HOUR);

    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(executeJob).toHaveBeenCalledTimes(2);
    expect(nextRun(job.id)).toBe(start + 15 * HOUR);
  });

  it('keeps its timing when the job is edited in other ways', async () => {
    const job = createJob('Every 5', every(5));
    scheduler.syncJob(job);
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    scheduler.syncJob({ ...reload(job.id), name: 'Renamed' });
    expect(nextRun(job.id)).toBe(start + 5 * HOUR);
  });

  it('starts again from now when made shorter, or resumed', async () => {
    const job = createJob('Every 12', every(12));
    scheduler.syncJob(job);
    await vi.advanceTimersByTimeAsync(HOUR);
    scheduler.syncJob(jobs.update(job.id, { frequencyValue: { hours: 2 } })!);
    expect(nextRun(job.id)).toBe(start + 3 * HOUR);

    scheduler.syncJob(jobs.update(job.id, { isActive: false })!);
    expect(reload(job.id).nextRunAt).toBeNull();
    expect(scheduler.getScheduledJobIds()).toEqual([]);
    await vi.advanceTimersByTimeAsync(HOUR);
    scheduler.syncJob(jobs.update(job.id, { isActive: true })!);
    expect(nextRun(job.id)).toBe(start + 4 * HOUR);
  });

  it('runs once after the computer slept through runs, keeping the spacing', async () => {
    const job = createJob('Every 5', every(5));
    scheduler.syncJob(job);
    vi.setSystemTime(start + 17 * HOUR); // Woke up after three runs were due
    await vi.advanceTimersByTimeAsync(30_000);
    expect(executeJob).toHaveBeenCalledTimes(1);
    expect(nextRun(job.id)).toBe(start + 20 * HOUR);
  });

  it('runs one missed while the app was closed at startup, then that many hours later', async () => {
    const job = createJob('Every 5', every(5));
    jobs.setNextRunAt(job.id, new Date(start - HOUR).toISOString());
    await scheduler.initialize();
    expect(executeJob).toHaveBeenCalledWith(job.id);
    expect(nextRun(job.id)).toBe(start + 5 * HOUR);
  });
});

describe('SchedulerService.initialize', () => {
  it('runs active jobs that were due while the app was closed, then stores their next runs', async () => {
    const missed = createJob('Missed');
    const notYet = createJob('Not yet');
    const paused = createJob('Paused');
    jobs.setNextRunAt(missed.id, '2026-01-01T02:00:00.000Z');
    jobs.setNextRunAt(notYet.id, '2999-01-01T02:00:00.000Z');
    jobs.setNextRunAt(paused.id, '2026-01-01T02:00:00.000Z');
    jobs.update(paused.id, { isActive: false });

    await scheduler.initialize();

    expect(executeJob.mock.calls.map(([id]) => id)).toEqual([missed.id]);
    expect(new Date(reload(missed.id).nextRunAt!).getTime()).toBeGreaterThan(Date.now());
    expect(reload(paused.id).nextRunAt).toBeNull();
    expect(scheduler.getScheduledJobIds().sort()).toEqual([missed.id, notYet.id].sort());
  });
});

describe('a manual run', () => {
  it('records the last run without clearing the next scheduled one', async () => {
    new LocationRepository(db).update(locationId, { isActive: false }); // Nothing is copied
    const job = createJob('Daily');
    scheduler.syncJob(job);
    const next = reload(job.id).nextRunAt;

    await new BackupService(db).executeJob(job.id);

    expect(reload(job.id).nextRunAt).toBe(next);
    expect(reload(job.id).lastRunAt).not.toBeNull();
  });
});

describe('saving jobs keeps the scheduler in step', () => {
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args);
  const dto = (name: string, overrides: object = {}) => ({
    name, sourcePath: __dirname, sourceType: 'folder', ...daily, locationIds: [locationId], ...overrides,
  });

  beforeEach(() => registerIpcHandlers(db, { scheduler }));

  it('schedules a new job and returns its next run', async () => {
    const job = (await call(IPC.BACKUP_CREATE, dto('Daily'))) as BackupJob;
    expect(scheduler.getScheduledJobIds()).toEqual([job.id]);
    const next = new Date(job.nextRunAt!);
    expect(next.getHours()).toBe(2);
    expect(next.getTime()).toBeGreaterThan(Date.now());
  });

  it('applies pausing, resuming and schedule changes at once', async () => {
    const job = (await call(IPC.BACKUP_CREATE, dto('Daily'))) as BackupJob;

    const paused = (await call(IPC.BACKUP_UPDATE, job.id, { isActive: false })) as BackupJob;
    expect(scheduler.getScheduledJobIds()).toEqual([]);
    expect(paused.nextRunAt).toBeNull();

    const resumed = (await call(IPC.BACKUP_UPDATE, job.id, { isActive: true, frequencyValue: { time: '23:30' } })) as BackupJob;
    expect(scheduler.getScheduledJobIds()).toEqual([job.id]);
    expect(new Date(resumed.nextRunAt!).getHours()).toBe(23);
  });

  it('stops a deleted job', async () => {
    const job = (await call(IPC.BACKUP_CREATE, dto('Daily'))) as BackupJob;
    await call(IPC.BACKUP_DELETE, job.id);
    expect(scheduler.getScheduledJobIds()).toEqual([]);
  });

  it.each([
    [{ frequencyType: 'cron', frequencyValue: { expression: 'every day' } }, 'not a valid cron expression'],
    [{ frequencyType: 'cron', frequencyValue: { expression: '0 0 30 2 *' } }, 'never runs'],
  ])('refuses a schedule that would never run: %j', async (schedule, message) => {
    await expect(call(IPC.BACKUP_CREATE, dto('Bad', schedule))).rejects.toThrow(message);
    const job = (await call(IPC.BACKUP_CREATE, dto('Good'))) as BackupJob;
    await expect(call(IPC.BACKUP_UPDATE, job.id, schedule)).rejects.toThrow(message);
    expect(reload(job.id).frequencyType).toBe('daily');
  });
});
