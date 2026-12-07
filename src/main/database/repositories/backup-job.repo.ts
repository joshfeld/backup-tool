import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import type { BackupJob, CreateBackupJobDto, UpdateBackupJobDto } from '../../../shared/types';
import { DEFAULT_KEEP_REMOVED_DAYS } from '../../../shared/destination';

export class BackupJobRepository {
  constructor(private db: Database.Database) {}

  findAll(): BackupJob[] {
    const rows = this.db.prepare('SELECT * FROM backup_jobs ORDER BY name').all() as any[];
    return rows.map((row) => this.hydrate(row));
  }

  findById(id: string): BackupJob | null {
    const row = this.db.prepare('SELECT * FROM backup_jobs WHERE id = ?').get(id) as any;
    return row ? this.hydrate(row) : null;
  }

  findActive(): BackupJob[] {
    const rows = this.db.prepare('SELECT * FROM backup_jobs WHERE is_active = 1 ORDER BY name').all() as any[];
    return rows.map((row) => this.hydrate(row));
  }

  findDue(beforeTime: string): BackupJob[] {
    const rows = this.db.prepare(
      'SELECT * FROM backup_jobs WHERE is_active = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?'
    ).all(beforeTime) as any[];
    return rows.map((row) => this.hydrate(row));
  }

  /** Other jobs with the same name, ignoring case as Windows folder names do. */
  findOthersWithName(name: string, excludeId?: string): BackupJob[] {
    const key = name.trim().toUpperCase();
    return this.findAll().filter((job) => job.id !== excludeId && job.name.toUpperCase() === key);
  }

  create(dto: CreateBackupJobDto): BackupJob {
    const id = uuidv4();
    const now = new Date().toISOString();
    const frequencyValue = dto.frequencyValue ? JSON.stringify(dto.frequencyValue) : null;

    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO backup_jobs (id, name, source_path, source_type, frequency_type, frequency_value, is_active,
           keep_removed_days, exclude_folders, exclude_files, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
      ).run(id, dto.name, dto.sourcePath, dto.sourceType, dto.frequencyType, frequencyValue,
        dto.keepRemovedDays ?? DEFAULT_KEEP_REMOVED_DAYS,
        JSON.stringify(dto.excludeFolders ?? []), JSON.stringify(dto.excludeFiles ?? []), now, now);

      const insertLocation = this.db.prepare(
        'INSERT INTO backup_job_locations (job_id, location_id) VALUES (?, ?)'
      );
      for (const locationId of dto.locationIds) {
        insertLocation.run(id, locationId);
      }
    })();

    return this.findById(id)!;
  }

  update(id: string, dto: UpdateBackupJobDto): BackupJob | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = new Date().toISOString();

    this.db.transaction(() => {
      const name = dto.name ?? existing.name;
      const frequencyType = dto.frequencyType ?? existing.frequencyType;
      const frequencyValue = dto.frequencyValue !== undefined
        ? (dto.frequencyValue ? JSON.stringify(dto.frequencyValue) : null)
        : (existing.frequencyValue ? JSON.stringify(existing.frequencyValue) : null);
      const isActive = dto.isActive !== undefined ? (dto.isActive ? 1 : 0) : (existing.isActive ? 1 : 0);
      const keepRemovedDays = dto.keepRemovedDays ?? existing.keepRemovedDays;
      const excludeFolders = JSON.stringify(dto.excludeFolders ?? existing.excludeFolders);
      const excludeFiles = JSON.stringify(dto.excludeFiles ?? existing.excludeFiles);

      this.db.prepare(
        `UPDATE backup_jobs SET name = ?, frequency_type = ?, frequency_value = ?, is_active = ?,
           keep_removed_days = ?, exclude_folders = ?, exclude_files = ?, updated_at = ? WHERE id = ?`
      ).run(name, frequencyType, frequencyValue, isActive, keepRemovedDays, excludeFolders, excludeFiles, now, id);

      if (dto.locationIds) {
        this.db.prepare('DELETE FROM backup_job_locations WHERE job_id = ?').run(id);
        const insertLocation = this.db.prepare(
          'INSERT INTO backup_job_locations (job_id, location_id) VALUES (?, ?)'
        );
        for (const locationId of dto.locationIds) {
          insertLocation.run(id, locationId);
        }
      }
    })();

    return this.findById(id)!;
  }

  updateRunTimestamps(id: string, lastRunAt: string, nextRunAt: string | null): void {
    this.db.prepare(
      'UPDATE backup_jobs SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?'
    ).run(lastRunAt, nextRunAt, new Date().toISOString(), id);
  }

  setLastRunAt(id: string, lastRunAt: string): void {
    this.db.prepare('UPDATE backup_jobs SET last_run_at = ?, updated_at = ? WHERE id = ?')
      .run(lastRunAt, new Date().toISOString(), id);
  }

  setNextRunAt(id: string, nextRunAt: string | null): void {
    this.db.prepare('UPDATE backup_jobs SET next_run_at = ?, updated_at = ? WHERE id = ?')
      .run(nextRunAt, new Date().toISOString(), id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM backup_jobs WHERE id = ?').run(id);
    return result.changes > 0;
  }

  private getLocationIds(jobId: string): string[] {
    const rows = this.db.prepare(
      'SELECT location_id FROM backup_job_locations WHERE job_id = ?'
    ).all(jobId) as any[];
    return rows.map((r) => r.location_id);
  }

  private hydrate(row: any): BackupJob {
    return {
      id: row.id,
      name: row.name,
      sourcePath: row.source_path,
      sourceType: row.source_type,
      frequencyType: row.frequency_type,
      frequencyValue: row.frequency_value ? JSON.parse(row.frequency_value) : null,
      isActive: row.is_active === 1,
      lastRunAt: row.last_run_at,
      nextRunAt: row.next_run_at,
      locationIds: this.getLocationIds(row.id),
      keepRemovedDays: row.keep_removed_days ?? DEFAULT_KEEP_REMOVED_DAYS,
      excludeFolders: parseList(row.exclude_folders),
      excludeFiles: parseList(row.exclude_files),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

/** A saved JSON list of strings; anything unreadable counts as empty. */
function parseList(value: string | null | undefined): string[] {
  try {
    const list = JSON.parse(value ?? '[]');
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}
