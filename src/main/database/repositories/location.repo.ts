import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import type { BackupLocation, CreateLocationDto, UpdateLocationDto } from '../../../shared/types';

export class LocationRepository {
  constructor(private db: Database.Database) {}

  findAll(): BackupLocation[] {
    const rows = this.db.prepare('SELECT * FROM locations ORDER BY name').all() as any[];
    return rows.map(this.mapRow);
  }

  findById(id: string): BackupLocation | null {
    const row = this.db.prepare('SELECT * FROM locations WHERE id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findActive(): BackupLocation[] {
    const rows = this.db.prepare('SELECT * FROM locations WHERE is_active = 1 ORDER BY name').all() as any[];
    return rows.map(this.mapRow);
  }

  create(dto: CreateLocationDto): BackupLocation {
    const id = uuidv4();
    const now = new Date().toISOString();

    this.db.prepare(
      'INSERT INTO locations (id, name, path, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
    ).run(id, dto.name, dto.path, now, now);

    return this.findById(id)!;
  }

  update(id: string, dto: UpdateLocationDto): BackupLocation | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const name = dto.name ?? existing.name;
    const path = dto.path ?? existing.path;
    const isActive = dto.isActive !== undefined ? (dto.isActive ? 1 : 0) : (existing.isActive ? 1 : 0);

    this.db.prepare(
      'UPDATE locations SET name = ?, path = ?, is_active = ?, updated_at = ? WHERE id = ?'
    ).run(name, path, isActive, now, id);

    return this.findById(id)!;
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM locations WHERE id = ?').run(id);
    return result.changes > 0;
  }

  existsByPath(path: string): boolean {
    const row = this.db.prepare('SELECT 1 FROM locations WHERE path = ?').get(path);
    return !!row;
  }

  private mapRow(row: any): BackupLocation {
    return {
      id: row.id,
      name: row.name,
      path: row.path,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
