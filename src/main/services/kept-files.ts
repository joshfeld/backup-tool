import fs from 'fs';
import path from 'path';
import { KEPT_FILES_DIR, MARKER_FILE } from '../../shared/destination';
import type { PlannedChange } from './robocopy';

export interface KeepResult {
  kept: number;
  bytes: number;
  /** The run's folder of kept files, or null if nothing needed keeping */
  folder: string | null;
  failures: { path: string; error: string }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_FOLDER = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})/;

/** A run's folder name, in local time, e.g. "2026-12-07 10.26.14". */
export function keptFolderName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}`;
}

/**
 * Moves files in the job's folder that the mirror is about to delete or replace
 * into KEPT_FILES_DIR\<date and time>, keeping their place in the folder. Files
 * already gone are skipped. Moving within the folder is quick, even for big files.
 */
export function keepFiles(jobFolder: string, changes: PlannedChange[], date: Date): KeepResult {
  const result: KeepResult = { kept: 0, bytes: 0, folder: null, failures: [] };
  const root = path.join(jobFolder, KEPT_FILES_DIR);

  for (const change of changes) {
    const relative = path.relative(jobFolder, change.path);
    // Only files inside the job's folder, and never the marker or files already kept
    const [top] = relative.split(path.sep);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) continue;
    if (top.toLowerCase() === KEPT_FILES_DIR || relative.toLowerCase() === MARKER_FILE) continue;
    if (!fs.existsSync(change.path)) continue;

    result.folder ??= uniqueFolder(path.join(root, keptFolderName(date)));
    const target = path.join(result.folder, relative);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(change.path, target);
      result.kept++;
      result.bytes += change.bytes;
    } catch (err: any) {
      result.failures.push({ path: change.path, error: err?.message ?? String(err) });
    }
  }
  return result;
}

/**
 * Deletes runs' folders of kept files from more than `days` days ago, going by
 * their names. Returns how many it deleted. Removes KEPT_FILES_DIR once empty.
 */
export function pruneKeptFiles(jobFolder: string, days: number, now: Date): number {
  const root = path.join(jobFolder, KEPT_FILES_DIR);
  if (days <= 0 || !fs.existsSync(root)) return 0;
  let deleted = 0;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const match = entry.isDirectory() && entry.name.match(RUN_FOLDER);
    if (!match) continue;
    const [, y, mo, d, h, mi, s] = match.map(Number);
    const keptAt = new Date(y, mo - 1, d, h, mi, s);
    if (now.getTime() - keptAt.getTime() > days * DAY_MS) {
      fs.rmSync(path.join(root, entry.name), { recursive: true, force: true });
      deleted++;
    }
  }
  if (fs.readdirSync(root).length === 0) fs.rmdirSync(root);
  return deleted;
}

/** Says what was kept and cleared, for the run's log. */
export function describeKeeping(result: KeepResult, pruned: number, days: number): string {
  const lines: string[] = [];
  if (result.kept > 0) {
    const files = result.kept === 1 ? '1 file' : `${result.kept} files`;
    lines.push(`Kept ${files} (${formatBytes(result.bytes)}) this run would have deleted or replaced, in ${result.folder}`);
  }
  if (pruned > 0) {
    const runs = pruned === 1 ? '1 earlier run' : `${pruned} earlier runs`;
    lines.push(`Deleted files kept by ${runs} more than ${days} days ago`);
  }
  return lines.join('\n');
}

function uniqueFolder(folder: string): string {
  let candidate = folder;
  for (let n = 2; fs.existsSync(candidate); n++) candidate = `${folder} (${n})`;
  return candidate;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
