import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrationsFromSQL } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';

let db: Database.Database;
let repo: LocationRepository;

function createTestDb(): Database.Database {
  const testDb = new Database(':memory:');
  testDb.pragma('foreign_keys = ON');
  const sql = fs.readFileSync(
    path.join(__dirname, '../../src/main/database/migrations/001_initial.sql'),
    'utf-8'
  );
  runMigrationsFromSQL(testDb, [sql]);
  return testDb;
}

beforeEach(() => {
  db = createTestDb();
  repo = new LocationRepository(db);
});

afterEach(() => {
  db.close();
});

describe('LocationRepository', () => {
  describe('create', () => {
    it('creates a location and returns it', () => {
      const loc = repo.create({ name: 'Test Drive', path: 'E:\\Backups' });
      expect(loc.id).toBeTruthy();
      expect(loc.name).toBe('Test Drive');
      expect(loc.path).toBe('E:\\Backups');
      expect(loc.isActive).toBe(true);
      expect(loc.createdAt).toBeTruthy();
    });

    it('rejects duplicate paths', () => {
      repo.create({ name: 'First', path: 'E:\\Backups' });
      expect(() => repo.create({ name: 'Second', path: 'E:\\Backups' })).toThrow();
    });
  });

  describe('findAll', () => {
    it('returns all locations sorted by name', () => {
      repo.create({ name: 'Zeta', path: 'Z:\\Backups' });
      repo.create({ name: 'Alpha', path: 'A:\\Backups' });
      const all = repo.findAll();
      expect(all.length).toBe(2);
      expect(all[0].name).toBe('Alpha');
      expect(all[1].name).toBe('Zeta');
    });

    it('returns empty array when no locations', () => {
      expect(repo.findAll()).toEqual([]);
    });
  });

  describe('findById', () => {
    it('finds existing location', () => {
      const created = repo.create({ name: 'Test', path: 'E:\\Backups' });
      const found = repo.findById(created.id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('returns null for non-existent id', () => {
      expect(repo.findById('non-existent')).toBeNull();
    });
  });

  describe('findActive', () => {
    it('only returns active locations', () => {
      const loc = repo.create({ name: 'Active', path: 'E:\\Active' });
      repo.create({ name: 'Inactive', path: 'F:\\Inactive' });
      repo.update(repo.findAll().find(l => l.name === 'Inactive')!.id, { isActive: false });

      const active = repo.findActive();
      expect(active.length).toBe(1);
      expect(active[0].name).toBe('Active');
    });
  });

  describe('update', () => {
    it('updates name', () => {
      const loc = repo.create({ name: 'Old Name', path: 'E:\\Backups' });
      const updated = repo.update(loc.id, { name: 'New Name' });
      expect(updated!.name).toBe('New Name');
      expect(updated!.path).toBe('E:\\Backups');
    });

    it('updates isActive', () => {
      const loc = repo.create({ name: 'Test', path: 'E:\\Backups' });
      const updated = repo.update(loc.id, { isActive: false });
      expect(updated!.isActive).toBe(false);
    });

    it('returns null for non-existent id', () => {
      expect(repo.update('non-existent', { name: 'Test' })).toBeNull();
    });
  });

  describe('delete', () => {
    it('deletes existing location', () => {
      const loc = repo.create({ name: 'Test', path: 'E:\\Backups' });
      expect(repo.delete(loc.id)).toBe(true);
      expect(repo.findById(loc.id)).toBeNull();
    });

    it('returns false for non-existent id', () => {
      expect(repo.delete('non-existent')).toBe(false);
    });
  });

  describe('existsByPath', () => {
    it('returns true for existing path', () => {
      repo.create({ name: 'Test', path: 'E:\\Backups' });
      expect(repo.existsByPath('E:\\Backups')).toBe(true);
    });

    it('returns false for non-existing path', () => {
      expect(repo.existsByPath('E:\\Nothing')).toBe(false);
    });
  });
});
