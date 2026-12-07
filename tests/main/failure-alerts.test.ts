import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository, summarizeError } from '../../src/main/database/repositories/backup-run.repo';
import { FailureAlerts, describeFailures, type FailureNotice } from '../../src/main/failure-alerts';
import { dotBitmap, withCornerDot } from '../../src/main/alert-icons';
import { BackupService } from '../../src/main/services/backup.service';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';
import {
  INTERRUPTED_RUN, JOB_ALREADY_RUNNING, JOB_NOT_RUNNING, STOPPED_BY_QUIT, STOPPED_BY_USER,
} from '../../src/shared/backup-run';
import type { BackupProblem, BackupProgress, RunStatus } from '../../src/shared/types';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.0', setLoginItemSettings: () => {} },
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

// robocopy stand-in: each run waits until finished by the test, or killed
const robocopy = vi.hoisted(() => ({
  runs: [] as { finish: (success: boolean) => void; kill: () => void; killed: boolean }[],
}));
vi.mock('../../src/main/services/robocopy', () => ({
  spawnRobocopy: () => {
    let resolve!: (result: object) => void;
    const result = new Promise((r) => (resolve = r));
    const finish = (success: boolean) =>
      resolve({ exitCode: success ? 1 : 16, filesCopied: 1, bytesCopied: 10, success,
        errorMessage: success ? null : 'Robocopy exited with code 16', outputLog: '' });
    // Like a real robocopy killed on Windows: its exit code reads as success
    const run = { finish, kill: () => { run.killed = true; finish(true); }, killed: false };
    robocopy.runs.push(run);
    return { process: { kill: run.kill }, result };
  },
}));

let db: Database.Database;
let runs: BackupRunRepository;
let jobs: BackupJobRepository;
let locations: LocationRepository;
let locA: string;
let locB: string;

beforeEach(() => {
  handlers.clear();
  robocopy.runs = [];
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  runs = new BackupRunRepository(db);
  jobs = new BackupJobRepository(db);
  locations = new LocationRepository(db);
  locA = locations.create({ name: 'Drive A', path: 'E:\\Backups' }).id;
  locB = locations.create({ name: 'Drive B', path: 'F:\\Backups' }).id;
});

afterEach(() => db.close());

const createJob = (name = 'Documents', locationIds = [locA]) =>
  jobs.create({ name, sourcePath: 'C:\\Data', sourceType: 'file', frequencyType: 'manual', frequencyValue: null, locationIds });

/** Records a finished run, a millisecond after the previous one so their order is certain. */
let clock = Date.parse('2026-12-07T10:00:00Z');
function finishRun(jobId: string, locationId: string, status: RunStatus, error?: string) {
  const run = runs.create(jobId, locationId);
  clock += 1000;
  db.prepare('UPDATE backup_runs SET started_at = ? WHERE id = ?').run(new Date(clock).toISOString(), run.id);
  runs.complete(run.id, status, error);
  return run.id;
}

describe('backups that need attention', () => {
  it('lists a job whose latest run to a location failed', () => {
    const job = createJob();
    const runId = finishRun(job.id, locA, 'failed', 'Not run: the folder already exists\nmore detail');
    expect(runs.findProblems()).toEqual([expect.objectContaining({
      runId, jobId: job.id, jobName: 'Documents', locationId: locA, locationName: 'Drive A',
      message: 'Not run: the folder already exists',
    })]);
  });

  it('clears a failure once a later run succeeds, but not after a cancelled one', () => {
    const job = createJob();
    finishRun(job.id, locA, 'failed', 'boom');
    finishRun(job.id, locA, 'cancelled');
    expect(runs.findProblems()).toHaveLength(1);
    finishRun(job.id, locA, 'completed');
    expect(runs.findProblems()).toEqual([]);
  });

  it('keeps each location apart', () => {
    const job = createJob('Documents', [locA, locB]);
    finishRun(job.id, locA, 'failed', 'A is offline');
    finishRun(job.id, locB, 'completed');
    expect(runs.findProblems().map((p) => p.locationName)).toEqual(['Drive A']);
  });

  it('hides a dismissed failure until another run fails', () => {
    const job = createJob();
    const first = finishRun(job.id, locA, 'failed', 'boom');
    expect(runs.dismiss(first)).toBe(true);
    expect(runs.findProblems()).toEqual([]);
    const second = finishRun(job.id, locA, 'failed', 'boom again');
    expect(runs.findProblems().map((p) => p.runId)).toEqual([second]);
  });

  it('only dismisses failed runs', () => {
    const job = createJob();
    expect(runs.dismiss(finishRun(job.id, locA, 'completed'))).toBe(false);
  });

  it('leaves out paused jobs, turned-off locations and locations a job no longer uses', () => {
    const paused = createJob('Paused');
    finishRun(paused.id, locA, 'failed', 'boom');
    jobs.update(paused.id, { isActive: false });

    const offline = createJob('Offline', [locB]);
    finishRun(offline.id, locB, 'failed', 'boom');
    locations.update(locB, { isActive: false });

    const moved = createJob('Moved', [locA]);
    finishRun(moved.id, locA, 'failed', 'boom');
    jobs.update(moved.id, { locationIds: [locB] });

    expect(runs.findProblems()).toEqual([]);
  });

  it('lists the most recent failures first', () => {
    const older = createJob('Older');
    const newer = createJob('Newer');
    finishRun(older.id, locA, 'failed', 'x');
    finishRun(newer.id, locA, 'failed', 'y');
    expect(runs.findProblems().map((p) => p.jobName)).toEqual(['Newer', 'Older']);
  });
});

describe('summarizeError', () => {
  it('uses the first line that has text', () => {
    expect(summarizeError('\n  ERROR 53: path not found  \nRetrying')).toBe('ERROR 53: path not found');
  });
  it('shortens a long line', () => {
    const summary = summarizeError('x'.repeat(500));
    expect(summary).toHaveLength(300);
    expect(summary.endsWith('...')).toBe(true);
  });
  it('says something when there is no message', () => {
    expect(summarizeError(null)).toBe('The backup failed.');
    expect(summarizeError('  \n ')).toBe('The backup failed.');
  });
});

describe('FailureAlerts', () => {
  let notices: FailureNotice[];
  let changes: BackupProblem[][];
  let enabled: boolean;
  let inFront: boolean;

  const createAlerts = () =>
    new FailureAlerts({
      runRepo: runs,
      enabled: () => enabled,
      isAppInFront: () => inFront,
      notify: (notice) => notices.push(notice),
      onChange: (problems) => changes.push(problems),
      batchMs: 1000,
    });
  const progress = (runId: string, status: RunStatus): BackupProgress => {
    const run = runs.findById(runId)!;
    return { runId, jobId: run.jobId, locationId: run.locationId, filesCopied: 0, bytesCopied: 0, currentFile: '', status };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    notices = [];
    changes = [];
    enabled = true;
    inFront = false;
  });
  afterEach(() => vi.useRealTimers());

  it('notifies about a failure, naming the job, location and reason', () => {
    const alerts = createAlerts();
    const job = createJob();
    alerts.runFinished(progress(finishRun(job.id, locA, 'failed', 'ERROR 53: path not found'), 'failed'));
    expect(notices).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(notices).toEqual([{ title: 'Backup failed: Documents', body: 'Drive A: ERROR 53: path not found', jobId: job.id }]);
  });

  it('combines failures that happen together', () => {
    const alerts = createAlerts();
    const job = createJob('Documents', [locA, locB]);
    alerts.runFinished(progress(finishRun(job.id, locA, 'failed', 'A offline'), 'failed'));
    alerts.runFinished(progress(finishRun(job.id, locB, 'failed', 'B offline'), 'failed'));
    vi.advanceTimersByTime(1000);
    expect(notices).toEqual([{
      title: '2 backups failed',
      body: 'Documents to Drive A: A offline\nDocuments to Drive B: B offline',
      jobId: job.id,
    }]);
  });

  it.each([
    ['the app is in front', () => { inFront = true; }],
    ['notifications are turned off', () => { enabled = false; }],
  ])('does not notify while %s, but still reports the failure', (_label, setUp) => {
    setUp();
    const alerts = createAlerts();
    const job = createJob();
    alerts.runFinished(progress(finishRun(job.id, locA, 'failed', 'boom'), 'failed'));
    vi.advanceTimersByTime(5000);
    expect(notices).toEqual([]);
    expect(changes.at(-1)).toHaveLength(1);
  });

  it('does not notify about a paused job, or a run that succeeded', () => {
    const alerts = createAlerts();
    const paused = createJob('Paused');
    jobs.update(paused.id, { isActive: false });
    alerts.runFinished(progress(finishRun(paused.id, locA, 'failed', 'boom'), 'failed'));
    const ok = createJob('OK');
    alerts.runFinished(progress(finishRun(ok.id, locA, 'completed'), 'completed'));
    vi.advanceTimersByTime(5000);
    expect(notices).toEqual([]);
  });

  it('reports the change when a later run succeeds or a failure is dismissed', () => {
    const alerts = createAlerts();
    const job = createJob('Documents', [locA, locB]);
    const failedA = finishRun(job.id, locA, 'failed', 'boom');
    const failedB = finishRun(job.id, locB, 'failed', 'boom');
    alerts.runFinished(progress(finishRun(job.id, locA, 'completed'), 'completed'));
    expect(changes.at(-1)!.map((p) => p.runId)).toEqual([failedB]);
    expect(alerts.dismiss(failedB)).toBe(true);
    expect(changes.at(-1)).toEqual([]);
    expect(alerts.dismiss(failedA)).toBe(true); // Already cleared by the success, but still a failed run
  });

  it('describes many failures briefly', () => {
    const problem = (n: number): BackupProblem => ({
      runId: `r${n}`, jobId: `j${n}`, jobName: `Job ${n}`, locationId: 'l', locationName: 'Drive',
      failedAt: '', message: 'boom',
    });
    const notice = describeFailures([1, 2, 3, 4, 5].map(problem));
    expect(notice.title).toBe('5 backups failed');
    expect(notice.body.split('\n')).toEqual([
      'Job 1 to Drive: boom', 'Job 2 to Drive: boom', 'Job 3 to Drive: boom', 'and 2 more',
    ]);
    expect(notice.jobId).toBeNull(); // Several jobs: open the dashboard
  });
});

describe('BackupService', () => {
  it('stops a job straight away, keeps its run cancelled, and skips the locations it had not reached', async () => {
    const service = new BackupService(db);
    const finished: BackupProgress[] = [];
    service.on('run-finished', (p: BackupProgress) => finished.push(p));
    const job = createJob('Documents', [locA, locB]);
    const other = createJob('Photos', [locA]);
    expect(service.stopJob(job.id)).toBe(false); // Not running

    const execution = service.executeJob(job.id);
    const otherExecution = service.executeJob(other.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(2));
    const [firstRun] = runs.findByJobId(job.id);
    expect(service.stopJob(job.id)).toBe(true);
    await execution;

    expect(robocopy.runs[0].killed).toBe(true);
    expect(robocopy.runs).toHaveLength(2); // Drive B never started
    expect(runs.findByJobId(job.id)).toEqual([expect.objectContaining({ id: firstRun.id, status: 'cancelled', errorMessage: STOPPED_BY_USER })]);
    expect(finished.map((p) => [p.runId, p.status])).toEqual([[firstRun.id, 'cancelled']]);
    expect(service.isJobRunning(job.id)).toBe(false);

    // Other jobs carry on, and the stopped job can run again
    expect(robocopy.runs[1].killed).toBe(false);
    robocopy.runs[1].finish(true);
    await otherExecution;
    const again = service.executeJob(job.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(3));
    robocopy.runs[2].finish(true);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(4));
    robocopy.runs[3].finish(true);
    await again;
    expect(runs.findByJobId(job.id).map((r) => r.status).sort()).toEqual(['cancelled', 'completed', 'completed']);
  });

  it('runs a job only once at a time, across all its locations', async () => {
    const service = new BackupService(db);
    const job = createJob('Documents', [locA, locB]);
    const other = createJob('Photos', [locA]);
    expect(service.isJobRunning(job.id)).toBe(false);

    const execution = service.executeJob(job.id);
    expect(service.isJobRunning(job.id)).toBe(true);
    await expect(service.executeJob(job.id)).rejects.toThrow(JOB_ALREADY_RUNNING);

    // Other jobs still run alongside it
    const otherExecution = service.executeJob(other.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(2));
    robocopy.runs[1].finish(true);
    await otherExecution;

    // Still running between its locations
    robocopy.runs[0].finish(true);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(3));
    await expect(service.executeJob(job.id)).rejects.toThrow(JOB_ALREADY_RUNNING);
    robocopy.runs[2].finish(false);
    await execution;

    expect(service.isJobRunning(job.id)).toBe(false);
    expect(runs.findByJobId(job.id)).toHaveLength(2); // The refused requests made no runs
    // Once finished, it can run again
    const again = service.executeJob(job.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(4));
    robocopy.runs[3].finish(true);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(5));
    robocopy.runs[4].finish(true);
    await again;
    expect(runs.findByJobId(job.id)).toHaveLength(4);
  });

  it('stops robocopy when the app quits, records the run as stopped, and starts nothing more', async () => {
    const service = new BackupService(db);
    const job = createJob('Documents', [locA, locB]);
    const execution = service.executeJob(job.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(1));

    service.stopAll();
    await execution;
    expect(robocopy.runs[0].killed).toBe(true);
    const [run] = runs.findByJobId(job.id);
    expect(run.status).toBe('cancelled');
    expect(run.errorMessage).toBe(STOPPED_BY_QUIT);
    expect(runs.findRunning()).toEqual([]);

    // Drive B was never started, and nothing runs after quitting
    await service.executeJob(job.id);
    expect(robocopy.runs).toHaveLength(1);
    expect(runs.findByJobId(job.id)).toHaveLength(1);
  });

  it('marks runs a crash left running as failed, so they need attention', () => {
    const job = createJob();
    const stale = runs.create(job.id, locA).id;
    const done = finishRun(job.id, locB, 'completed');
    const service = new BackupService(db);

    expect(service.failInterruptedRuns()).toBe(1);
    expect(runs.findById(stale)).toMatchObject({ status: 'failed', errorMessage: INTERRUPTED_RUN });
    expect(runs.findById(stale)!.completedAt).not.toBeNull();
    expect(runs.findById(done)!.status).toBe('completed');
    expect(runs.findProblems().map((p) => p.runId)).toEqual([stale]);
    expect(service.failInterruptedRuns()).toBe(0);
  });

  it('frees the job when running it throws', async () => {
    const service = new BackupService(db);
    const job = createJob();
    vi.spyOn(BackupJobRepository.prototype, 'setLastRunAt').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    const execution = service.executeJob(job.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(1));
    robocopy.runs[0].finish(true);
    await expect(execution).rejects.toThrow('database is locked');
    expect(service.isJobRunning(job.id)).toBe(false);
  });
});

describe('requests from the window', () => {
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args);

  it('lists and dismisses failed backups, telling the alerts', async () => {
    const onChange = vi.fn();
    const alerts = new FailureAlerts({
      runRepo: runs, enabled: () => true, isAppInFront: () => true, notify: () => {}, onChange,
    });
    registerIpcHandlers(db, { alerts });
    const job = createJob();
    const runId = finishRun(job.id, locA, 'failed', 'boom');

    expect(await call(IPC.RUN_PROBLEMS)).toEqual([expect.objectContaining({ runId })]);
    await call(IPC.RUN_DISMISS, runId);
    expect(onChange).toHaveBeenLastCalledWith([]);
    await expect(call(IPC.RUN_DISMISS, crypto.randomUUID())).rejects.toThrow('not found');
  });

  it("refuses Run Now while the job is running, and says whether it's running", async () => {
    const backupService = new BackupService(db);
    registerIpcHandlers(db, { backupService });
    const job = createJob();
    expect(await call(IPC.BACKUP_IS_RUNNING, job.id)).toBe(false);

    await call(IPC.BACKUP_RUN_NOW, job.id);
    expect(await call(IPC.BACKUP_IS_RUNNING, job.id)).toBe(true);
    await expect(call(IPC.BACKUP_RUN_NOW, job.id)).rejects.toThrow(JOB_ALREADY_RUNNING);

    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(1));
    robocopy.runs[0].finish(true);
    await vi.waitFor(async () => expect(await call(IPC.BACKUP_IS_RUNNING, job.id)).toBe(false));
    expect(robocopy.runs).toHaveLength(1);
  });

  it('stops a running job, and says so if it was not running', async () => {
    const backupService = new BackupService(db);
    registerIpcHandlers(db, { backupService });
    const job = createJob();
    await expect(call(IPC.BACKUP_STOP, job.id)).rejects.toThrow(JOB_NOT_RUNNING);

    await call(IPC.BACKUP_RUN_NOW, job.id);
    await vi.waitFor(() => expect(robocopy.runs).toHaveLength(1));
    await call(IPC.BACKUP_STOP, job.id);
    expect(robocopy.runs[0].killed).toBe(true);
    await vi.waitFor(async () => expect(await call(IPC.BACKUP_IS_RUNNING, job.id)).toBe(false));
    expect(runs.findByJobId(job.id)[0].status).toBe('cancelled');
  });

  it('updates what needs attention when a job is paused', async () => {
    const onChange = vi.fn();
    const alerts = new FailureAlerts({
      runRepo: runs, enabled: () => true, isAppInFront: () => true, notify: () => {}, onChange,
    });
    registerIpcHandlers(db, { alerts });
    const job = createJob();
    finishRun(job.id, locA, 'failed', 'boom');
    await call(IPC.BACKUP_UPDATE, job.id, { isActive: false });
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('attention icons', () => {
  const pixel = (bitmap: Buffer, width: number, x: number, y: number) => [...bitmap.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

  it('draws an opaque red dot with transparent corners', () => {
    const dot = dotBitmap(16);
    expect(pixel(dot, 16, 8, 8)).toEqual([0x26, 0x26, 0xdc, 255]); // BGRA
    expect(pixel(dot, 16, 0, 0)[3]).toBe(0);
  });

  it('marks the bottom-right corner of an icon and leaves the rest alone', () => {
    const icon = Buffer.alloc(16 * 16 * 4, 0x80); // Grey, half transparent
    const marked = withCornerDot(icon, 16, 16);
    expect(pixel(marked, 16, 0, 0)).toEqual([0x80, 0x80, 0x80, 0x80]);
    expect(pixel(marked, 16, 11, 11)).toEqual([0x26, 0x26, 0xdc, 255]);
    expect(icon.equals(Buffer.alloc(16 * 16 * 4, 0x80))).toBe(true); // Not changed in place
  });
});
