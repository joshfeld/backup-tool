import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { getExclusionError, getExclusionsError, normalizeExclusions } from '../../src/shared/exclusions';
import { CreateBackupJobSchema } from '../../src/shared/validation';
import { buildRobocopyArgs, buildRobocopyPreviewArgs } from '../../src/main/services/robocopy';
import { runMigrations } from '../../src/main/database/migrations/runner';
import { LocationRepository } from '../../src/main/database/repositories/location.repo';
import { BackupJobRepository } from '../../src/main/database/repositories/backup-job.repo';
import { BackupRunRepository } from '../../src/main/database/repositories/backup-run.repo';
import { BackupService } from '../../src/main/services/backup.service';
import { registerIpcHandlers } from '../../src/main/ipc-handlers';
import { IPC } from '../../src/shared/ipc-channels';
import { KEPT_FILES_DIR, MARKER_FILE } from '../../src/shared/destination';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.0', setLoginItemSettings: () => {} },
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, fn) },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

describe('what a job may skip', () => {
  it.each([
    ['node_modules', 'folder'],
    ['.g*', 'folder'],
    ['build output', 'folder'],
    ['*.tmp', 'file'],
    ['~$*', 'file'],
    ['Thumbs.db', 'file'],
    ['C:\\Code\\app\\dist', 'folder'],
    ['c:/code/app/dist/', 'folder'],
  ] as const)('accepts %j as a %s pattern', (pattern, kind) => {
    expect(getExclusionError(pattern, kind, 'C:\\Code')).toBeNull();
  });

  it.each([
    ['', 'Enter a name or pattern'],
    ['   ', 'Enter a name or pattern'],
    ['*', 'skip everything'],
    ['*.*', 'skip everything'],
    ['a"b', "Can't contain"],
    ['a & b', "Can't contain"],
    ['a|b', "Can't contain"],
    ['app\\dist', 'full path inside the source'],
    ['C:\\Code\\..\\Windows', 'full path inside the source'],
    ['D:\\Elsewhere\\dist', 'inside the source folder'],
    ['C:\\Code', 'inside the source folder'], // The source itself
    ['x'.repeat(261), 'at most 260'],
  ])('refuses %j', (pattern, message) => {
    expect(getExclusionError(pattern, 'folder', 'C:\\Code')).toContain(message);
  });

  it('tidies a list: trims, drops blanks, trailing slashes and repeats', () => {
    expect(normalizeExclusions([' node_modules ', '', 'Node_Modules', 'C:/Code/dist/', '.git\\'])).toEqual(
      ['node_modules', 'C:\\Code\\dist', '.git']
    );
  });

  it('names the entry with a problem, and limits how many there are', () => {
    expect(getExclusionsError({ folders: ['ok', '*'] })).toBe('*: This would skip everything');
    expect(getExclusionsError({ files: Array.from({ length: 51 }, (_, i) => `f${i}`) })).toContain('at most 50');
    expect(getExclusionsError({ folders: ['node_modules'], files: ['*.tmp'] })).toBeNull();
  });

  it('is tidied and checked when a job is saved', () => {
    const job = {
      name: 'Code', sourcePath: 'C:\\Code', sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
      locationIds: ['6f0b3f3e-8d4e-4b8a-9c41-6d2f1e0a7b11'],
    };
    expect(CreateBackupJobSchema.parse({ ...job, excludeFolders: ['.git', '.GIT', ' node_modules '] }).excludeFolders)
      .toEqual(['.git', 'node_modules']);
    expect(() => CreateBackupJobSchema.parse({ ...job, excludeFiles: ['*.*'] })).toThrow('skip everything');
  });
});

describe('robocopy arguments', () => {
  const exclusions = { folders: ['node_modules', 'build output'], files: ['*.tmp'] };

  it('skips the marker, kept files and the job\'s patterns, in the mirror and its preview', () => {
    for (const args of [
      buildRobocopyArgs('C:\\Code', 'E:\\B\\Code', 'folder', exclusions),
      buildRobocopyPreviewArgs('C:\\Code', 'E:\\B\\Code', exclusions),
    ]) {
      const xf = args.indexOf('/XF');
      const xd = args.indexOf('/XD');
      expect(args.slice(xf, xd)).toEqual(['/XF', MARKER_FILE, '*.tmp']);
      expect(args.slice(xd, xd + 4)).toEqual(['/XD', KEPT_FILES_DIR, 'node_modules', 'build output']);
    }
  });

  it('refuses a pattern with dangerous characters, even past the form', () => {
    expect(() => buildRobocopyArgs('C:\\Code', 'E:\\B', 'folder', { folders: ['x & del *'], files: [] })).toThrow('dangerous');
  });
});

describe('backing up with real robocopy', () => {
  let tmp: string;
  let db: Database.Database;
  let jobs: BackupJobRepository;

  const file = (p: string, content = 'x') => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  const listFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
      .sort();

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exclusions-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    jobs = new BackupJobRepository(db);
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('skips what the job says, and leaves copies made before then alone', async () => {
    const source = path.join(tmp, 'Code');
    const backups = path.join(tmp, 'Backups');
    fs.mkdirSync(backups);
    file(path.join(source, 'main.js'));
    file(path.join(source, 'node_modules', 'lib', 'index.js'));
    file(path.join(source, 'app', 'node_modules', 'other.js'));
    file(path.join(source, 'dist', 'bundle.js'));
    file(path.join(source, 'app', 'dist', 'kept.js')); // Only the top dist is skipped, by full path
    file(path.join(source, 'notes.tmp'));
    const locationId = new LocationRepository(db).create({ name: 'Backups', path: backups }).id;
    const job = jobs.create({
      name: 'Code', sourcePath: source, sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
      locationIds: [locationId],
    });
    const service = new BackupService(db);
    const backup = path.join(backups, 'Code');

    await service.executeJob(job.id); // Everything, before anything is skipped
    jobs.update(job.id, { excludeFolders: ['node_modules', path.join(source, 'dist')], excludeFiles: ['*.tmp'] });
    file(path.join(source, 'node_modules', 'lib', 'new.js'));
    file(path.join(source, 'later.tmp'));
    fs.rmSync(path.join(source, 'notes.tmp')); // Deleted, but skipped, so the backup's copy stays
    await service.executeJob(job.id);

    expect(new BackupRunRepository(db).findByJobId(job.id)[0].status).toBe('completed');
    expect(listFiles(backup)).toEqual([
      MARKER_FILE,
      path.join('app', 'dist', 'kept.js'),
      path.join('app', 'node_modules', 'other.js'),
      path.join('dist', 'bundle.js'),
      'main.js',
      path.join('node_modules', 'lib', 'index.js'),
      'notes.tmp',
    ]);
    // Skipped files aren't treated as deleted, so nothing was moved aside
    expect(fs.existsSync(path.join(backup, KEPT_FILES_DIR))).toBe(false);
  });
});

describe('saving a job', () => {
  let db: Database.Database;
  let locationId: string;
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args);
  const dto = (overrides: object = {}) => ({
    name: 'Code', sourcePath: os.tmpdir(), sourceType: 'folder', frequencyType: 'manual', frequencyValue: null,
    locationIds: [locationId], ...overrides,
  });

  beforeEach(() => {
    handlers.clear();
    db = new Database(':memory:');
    runMigrations(db);
    locationId = new LocationRepository(db).create({ name: 'L', path: 'E:\\B' }).id;
    registerIpcHandlers(db);
  });
  afterEach(() => db.close());

  it('stores and changes what a job skips', async () => {
    const job = (await call(IPC.BACKUP_CREATE, dto({ excludeFolders: ['node_modules'], excludeFiles: ['*.tmp'] }))) as any;
    expect(job).toMatchObject({ excludeFolders: ['node_modules'], excludeFiles: ['*.tmp'] });
    const updated = (await call(IPC.BACKUP_UPDATE, job.id, { excludeFiles: [] })) as any;
    expect(updated).toMatchObject({ excludeFolders: ['node_modules'], excludeFiles: [] });
    expect((await call(IPC.BACKUP_UPDATE, job.id, { name: 'Renamed' }) as any).excludeFolders).toEqual(['node_modules']);
  });

  it('refuses a full path outside the source, when creating or editing', async () => {
    const outside = 'D:\\Somewhere\\else';
    await expect(call(IPC.BACKUP_CREATE, dto({ excludeFolders: [outside] }))).rejects.toThrow('inside the source folder');
    const job = (await call(IPC.BACKUP_CREATE, dto())) as any;
    await expect(call(IPC.BACKUP_UPDATE, job.id, { excludeFolders: [outside] })).rejects.toThrow('inside the source folder');
    const inside = path.join(os.tmpdir(), 'cache');
    expect((await call(IPC.BACKUP_UPDATE, job.id, { excludeFolders: [inside] }) as any).excludeFolders).toEqual([inside]);
  });

  it('reads an unreadable saved list as empty', () => {
    const job = new BackupJobRepository(db).create(dto() as any);
    db.prepare('UPDATE backup_jobs SET exclude_folders = ? WHERE id = ?').run('not json', job.id);
    expect(new BackupJobRepository(db).findById(job.id)!.excludeFolders).toEqual([]);
  });
});
