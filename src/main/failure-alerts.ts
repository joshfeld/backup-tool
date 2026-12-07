import type { BackupProblem, BackupProgress } from '../shared/types';
import type { BackupRunRepository } from './database/repositories/backup-run.repo';

export interface FailureNotice {
  title: string;
  body: string;
  /** The job to open when the notice is clicked, or null for the dashboard */
  jobId: string | null;
}

export interface FailureAlertsOptions {
  runRepo: Pick<BackupRunRepository, 'findProblems' | 'dismiss'>;
  /** Whether failures should show a Windows notification */
  enabled: () => boolean;
  /** True while the app's window is in front, where failures already show */
  isAppInFront: () => boolean;
  notify: (notice: FailureNotice) => void;
  /** Called with the backups that need attention whenever they may have changed */
  onChange: (problems: BackupProblem[]) => void;
  /** Failures this close together share one notification */
  batchMs?: number;
}

const MAX_LISTED = 3;

/**
 * Keeps track of backups that need attention, and shows a Windows notification
 * when a backup fails while the app isn't in front.
 */
export class FailureAlerts {
  private pending: BackupProblem[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private options: FailureAlertsOptions) {}

  getProblems(): BackupProblem[] {
    return this.options.runRepo.findProblems();
  }

  /** Call when a run completes, fails or is cancelled. */
  runFinished(progress: BackupProgress): void {
    const problems = this.refresh();
    if (progress.status !== 'failed') return;
    if (!this.options.enabled() || this.options.isAppInFront()) return;
    // Failures that don't need attention, e.g. of a paused job, aren't notified
    const problem = problems.find((p) => p.runId === progress.runId);
    if (!problem) return;
    this.pending.push(problem);
    this.timer ??= setTimeout(() => this.flush(), this.options.batchMs ?? 2000);
  }

  dismiss(runId: string): boolean {
    const dismissed = this.options.runRepo.dismiss(runId);
    this.refresh();
    return dismissed;
  }

  /** Re-reads what needs attention and reports it. */
  refresh(): BackupProblem[] {
    const problems = this.getProblems();
    this.options.onChange(problems);
    return problems;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = [];
  }

  private flush(): void {
    this.timer = null;
    const failures = this.pending;
    this.pending = [];
    if (failures.length > 0) this.options.notify(describeFailures(failures));
  }
}

export function describeFailures(failures: BackupProblem[]): FailureNotice {
  const jobIds = new Set(failures.map((f) => f.jobId));
  const onlyJob = jobIds.size === 1 ? failures[0].jobId : null;
  if (failures.length === 1) {
    const [f] = failures;
    return { title: `Backup failed: ${f.jobName}`, body: `${f.locationName}: ${f.message}`, jobId: onlyJob };
  }
  const lines = failures.slice(0, MAX_LISTED).map((f) => `${f.jobName} to ${f.locationName}: ${f.message}`);
  if (failures.length > MAX_LISTED) lines.push(`and ${failures.length - MAX_LISTED} more`);
  return { title: `${failures.length} backups failed`, body: lines.join('\n'), jobId: onlyJob };
}
