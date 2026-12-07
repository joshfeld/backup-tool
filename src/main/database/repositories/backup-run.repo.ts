import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import type { BackupProblem, BackupRun, RunStatus } from '../../../shared/types';

export class BackupRunRepository {
  constructor(private db: Database.Database) {}

  findByJobId(jobId: string, limit = 50): BackupRun[] {
    const rows = this.db.prepare(
      'SELECT * FROM backup_runs WHERE job_id = ? ORDER BY started_at DESC LIMIT ?'
    ).all(jobId, limit) as any[];
    return rows.map(this.mapRow);
  }

  findById(id: string): BackupRun | null {
    const row = this.db.prepare('SELECT * FROM backup_runs WHERE id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findRunning(): BackupRun[] {
    const rows = this.db.prepare(
      "SELECT * FROM backup_runs WHERE status = 'running'"
    ).all() as any[];
    return rows.map(this.mapRow);
  }

  findRecent(limit = 20): BackupRun[] {
    const rows = this.db.prepare(
      'SELECT * FROM backup_runs ORDER BY started_at DESC LIMIT ?'
    ).all(limit) as any[];
    return rows.map(this.mapRow);
  }

  create(jobId: string, locationId: string): BackupRun {
    const id = uuidv4();
    const now = new Date().toISOString();

    this.db.prepare(
      `INSERT INTO backup_runs (id, job_id, location_id, status, started_at, files_copied, bytes_copied)
       VALUES (?, ?, ?, 'running', ?, 0, 0)`
    ).run(id, jobId, locationId, now);

    return this.findById(id)!;
  }

  updateProgress(id: string, filesCopied: number, bytesCopied: number): void {
    this.db.prepare(
      'UPDATE backup_runs SET files_copied = ?, bytes_copied = ? WHERE id = ?'
    ).run(filesCopied, bytesCopied, id);
  }

  complete(id: string, status: RunStatus, errorMessage?: string, outputLog?: string): void {
    const now = new Date().toISOString();
    this.db.prepare(
      'UPDATE backup_runs SET status = ?, completed_at = ?, error_message = ?, output_log = ? WHERE id = ?'
    ).run(status, now, errorMessage ?? null, outputLog ?? null, id);
  }

  /**
   * Marks every run still "running" as failed with `message`. Call it at startup,
   * before any run starts: those runs were cut off by a crash. Returns how many.
   */
  failRunning(message: string): number {
    const result = this.db.prepare(
      `UPDATE backup_runs SET status = 'failed', completed_at = ?, error_message = ?,
         output_log = COALESCE(output_log, ?)
       WHERE status = 'running'`
    ).run(new Date().toISOString(), message, message);
    return result.changes;
  }

  setDestPath(id: string, destPath: string): void {
    this.db.prepare('UPDATE backup_runs SET dest_path = ? WHERE id = ?').run(destPath, id);
  }

  /**
   * True if the job ran at this location before job folders were marked, and has not
   * run there since. Its folder from then has no marker, so it may be taken over once.
   * Runs the app refused ("Not run: ...") never touched the folder, so they don't count.
   */
  ranHereOnlyBeforeMarkers(jobId: string, locationId: string): boolean {
    const row = this.db.prepare(
      `SELECT
         COALESCE(SUM(dest_path IS NULL AND status != 'running'
           AND (error_message IS NULL OR error_message NOT LIKE 'Not run:%')), 0) AS legacy,
         COALESCE(SUM(dest_path IS NOT NULL), 0) AS marked
       FROM backup_runs WHERE job_id = ? AND location_id = ?`
    ).get(jobId, locationId) as { legacy: number; marked: number };
    return row.legacy > 0 && row.marked === 0;
  }

  /**
   * Backups that need attention: active jobs whose latest finished run to one of
   * their active locations failed, and that haven't been dismissed. A later
   * successful run clears a failure; cancelled runs leave things as they were.
   */
  findProblems(): BackupProblem[] {
    const rows = this.db.prepare(
      `SELECT r.id, r.job_id, r.location_id, r.started_at, r.error_message,
              j.name AS job_name, l.name AS location_name
       FROM backup_runs r
       JOIN backup_jobs j ON j.id = r.job_id AND j.is_active = 1
       JOIN backup_job_locations jl ON jl.job_id = r.job_id AND jl.location_id = r.location_id
       JOIN locations l ON l.id = r.location_id AND l.is_active = 1
       WHERE r.status = 'failed' AND r.dismissed_at IS NULL
         AND r.id = (
           SELECT r2.id FROM backup_runs r2
           WHERE r2.job_id = r.job_id AND r2.location_id = r.location_id
             AND r2.status IN ('completed', 'failed')
           ORDER BY r2.started_at DESC, r2.rowid DESC LIMIT 1
         )
       ORDER BY r.started_at DESC`
    ).all() as any[];
    return rows.map((row) => ({
      runId: row.id,
      jobId: row.job_id,
      jobName: row.job_name,
      locationId: row.location_id,
      locationName: row.location_name,
      failedAt: row.started_at,
      message: summarizeError(row.error_message),
    }));
  }

  /** Stops a failed run from needing attention. Returns false if there's no such failed run. */
  dismiss(id: string): boolean {
    const result = this.db.prepare(
      "UPDATE backup_runs SET dismissed_at = ? WHERE id = ? AND status = 'failed'"
    ).run(new Date().toISOString(), id);
    return result.changes > 0;
  }

  deleteOlderThan(days: number): number {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const result = this.db.prepare(
      'DELETE FROM backup_runs WHERE started_at < ? AND status != ?'
    ).run(cutoff.toISOString(), 'running');
    return result.changes;
  }

  private mapRow(row: any): BackupRun {
    return {
      id: row.id,
      jobId: row.job_id,
      locationId: row.location_id,
      status: row.status,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      filesCopied: row.files_copied,
      bytesCopied: row.bytes_copied,
      errorMessage: row.error_message,
      outputLog: row.output_log,
      destPath: row.dest_path ?? null,
    };
  }
}

const MAX_MESSAGE_LENGTH = 300;

/** The first line of an error, short enough for a notification or a list. */
export function summarizeError(error: string | null): string {
  const line = (error ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (!line) return 'The backup failed.';
  return line.length > MAX_MESSAGE_LENGTH ? `${line.slice(0, MAX_MESSAGE_LENGTH - 3)}...` : line;
}
