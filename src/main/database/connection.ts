import Database from 'better-sqlite3';
import path from 'path';
import { runMigrations } from './migrations/runner';

let db: Database.Database | null = null;

export function getDatabase(dbPath?: string): Database.Database {
  if (db) return db;

  const resolvedPath = dbPath ?? getDefaultDbPath();
  db = new Database(resolvedPath);

  // Enable WAL mode for better concurrent read performance
  db.pragma('journal_mode = WAL');
  // Enable foreign keys
  db.pragma('foreign_keys = ON');

  runMigrations(db);

  return db;
}

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
  }
}

export function createInMemoryDatabase(): Database.Database {
  const memDb = new Database(':memory:');
  memDb.pragma('foreign_keys = ON');
  runMigrations(memDb);
  return memDb;
}

function getDefaultDbPath(): string {
  // Lazy import to avoid circular dependency at module load time
  // and to avoid requiring electron app to be ready at import time
  try {
    const { getDatabasePath } = require('../utils/paths');
    return getDatabasePath();
  } catch {
    // Fallback for testing or when electron is not available
    return path.join(process.cwd(), 'data.db');
  }
}
