import type Database from 'better-sqlite3';
import { AppSettingsSchema } from '../shared/validation';
import type { AppSettings } from '../shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  closeToTray: true,
  startOnBoot: false,
  logRetentionDays: 30,
  autoUpdate: true,
  notifyOnFailure: true,
};

/**
 * A value the app keeps for itself in the settings table. Its key isn't a setting,
 * so the window can't change it and SettingsStore ignores it.
 */
export class StoredValue {
  constructor(private db: Database.Database, private key: string) {
    if (key in DEFAULT_SETTINGS) throw new Error(`${key} is a setting`);
  }

  get(): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(this.key) as { value: string } | undefined;
    if (!row) return null;
    try {
      const value = JSON.parse(row.value);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  set(value: string): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(this.key, JSON.stringify(value));
  }
}

/** App settings, saved in the database so they survive restarts. */
export class SettingsStore {
  private current: AppSettings;

  constructor(private db: Database.Database) {
    this.current = this.load();
  }

  get(): AppSettings {
    return { ...this.current };
  }

  update(changes: unknown): AppSettings {
    const parsed = AppSettingsSchema.parse(changes);
    const save = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    this.db.transaction(() => {
      for (const [key, value] of Object.entries(parsed)) {
        if (value !== undefined) save.run(key, JSON.stringify(value));
      }
    })();
    this.current = { ...this.current, ...parsed };
    return this.get();
  }

  /** Saved values that are unknown or no longer valid fall back to the defaults. */
  private load(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const settings = { ...DEFAULT_SETTINGS };
    for (const { key, value } of rows) {
      if (!(key in DEFAULT_SETTINGS)) continue;
      try {
        const result = AppSettingsSchema.safeParse({ [key]: JSON.parse(value) });
        if (result.success) Object.assign(settings, result.data);
      } catch {
        // Unreadable value: keep the default
      }
    }
    return settings;
  }
}
