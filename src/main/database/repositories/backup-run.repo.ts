import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import type { BackupRun, RunStatus } from '../../../shared/types';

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
    };
  }
}
