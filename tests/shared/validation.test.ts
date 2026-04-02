import { describe, it, expect } from 'vitest';
import {
  CreateLocationSchema,
  UpdateLocationSchema,
  CreateBackupJobSchema,
  UuidSchema,
  SourceBrowseSchema,
  AppSettingsSchema,
} from '../../src/shared/validation';

describe('CreateLocationSchema', () => {
  it('accepts valid location data', () => {
    const result = CreateLocationSchema.safeParse({
      name: 'External SSD',
      path: 'E:\\Backups',
    });
    expect(result.success).toBe(true);
  });

  it('accepts forward-slash absolute paths', () => {
    const result = CreateLocationSchema.safeParse({
      name: 'Linux Path',
      path: '/mnt/backups',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = CreateLocationSchema.safeParse({
      name: '',
      path: 'E:\\Backups',
    });
    expect(result.success).toBe(false);
  });

  it('rejects relative paths', () => {
    const result = CreateLocationSchema.safeParse({
      name: 'Bad Path',
      path: 'relative/path',
    });
    expect(result.success).toBe(false);
  });

  it('rejects paths with parent traversal', () => {
    const result = CreateLocationSchema.safeParse({
      name: 'Traversal Attack',
      path: 'C:\\Users\\..\\Admin\\secrets',
    });
    expect(result.success).toBe(false);
  });

  it('rejects paths exceeding max length', () => {
    const result = CreateLocationSchema.safeParse({
      name: 'Long Path',
      path: 'C:\\' + 'a'.repeat(1025),
    });
    expect(result.success).toBe(false);
  });
});

describe('UpdateLocationSchema', () => {
  it('accepts partial updates', () => {
    const result = UpdateLocationSchema.safeParse({ name: 'New Name' });
    expect(result.success).toBe(true);
  });

  it('rejects empty object', () => {
    const result = UpdateLocationSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

describe('CreateBackupJobSchema', () => {
  it('accepts valid backup job', () => {
    const result = CreateBackupJobSchema.safeParse({
      name: 'Daily Documents',
      sourcePath: 'C:\\Users\\me\\Documents',
      sourceType: 'folder',
      frequencyType: 'daily',
      frequencyValue: { time: '02:00' },
      locationIds: ['550e8400-e29b-41d4-a716-446655440000'],
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid source type', () => {
    const result = CreateBackupJobSchema.safeParse({
      name: 'Bad Job',
      sourcePath: 'C:\\test',
      sourceType: 'symlink',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: ['550e8400-e29b-41d4-a716-446655440000'],
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty location IDs', () => {
    const result = CreateBackupJobSchema.safeParse({
      name: 'No Locations',
      sourcePath: 'C:\\test',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: [],
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-UUID location IDs', () => {
    const result = CreateBackupJobSchema.safeParse({
      name: 'Bad UUID',
      sourcePath: 'C:\\test',
      sourceType: 'folder',
      frequencyType: 'manual',
      frequencyValue: null,
      locationIds: ['not-a-uuid'],
    });
    expect(result.success).toBe(false);
  });
});

describe('UuidSchema', () => {
  it('accepts valid UUID', () => {
    expect(UuidSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success).toBe(true);
  });

  it('rejects invalid UUID', () => {
    expect(UuidSchema.safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('SourceBrowseSchema', () => {
  it('accepts folder', () => {
    expect(SourceBrowseSchema.safeParse('folder').success).toBe(true);
  });

  it('accepts file', () => {
    expect(SourceBrowseSchema.safeParse('file').success).toBe(true);
  });

  it('rejects invalid type', () => {
    expect(SourceBrowseSchema.safeParse('symlink').success).toBe(false);
  });
});

describe('AppSettingsSchema', () => {
  it('accepts valid settings', () => {
    const result = AppSettingsSchema.safeParse({
      closeToTray: true,
      startOnBoot: false,
      logRetentionDays: 30,
    });
    expect(result.success).toBe(true);
  });

  it('rejects log retention beyond limits', () => {
    const result = AppSettingsSchema.safeParse({
      logRetentionDays: 999,
    });
    expect(result.success).toBe(false);
  });
});
