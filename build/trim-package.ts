// Removes files the packaged app never uses, to make the installer and updates smaller.
// Called from packaging hooks in forge.config.ts.
import fs from 'fs';
import path from 'path';

/** Chromium's languages the app keeps: its own text is in English only */
export const KEPT_LOCALES = ['en-US'];

function sizeOf(target: string): number {
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return stat.size;
  return fs.readdirSync(target).reduce((total, name) => total + sizeOf(path.join(target, name)), 0);
}

function remove(target: string): number {
  if (!fs.existsSync(target)) return 0;
  const size = sizeOf(target);
  fs.rmSync(target, { recursive: true, force: true });
  return size;
}

/**
 * Deletes Chromium's translations of its built-in messages, except `keep`. Chromium
 * falls back to US English, and Windows' own dialogs are unaffected. Returns the bytes removed.
 */
export function removeLocales(electronDir: string, keep = KEPT_LOCALES): number {
  const localesDir = path.join(electronDir, 'locales');
  if (!fs.existsSync(localesDir)) return 0;
  const kept = new Set(keep.map((locale) => `${locale}.pak`.toLowerCase()));
  if (![...fs.readdirSync(localesDir)].some((name) => kept.has(name.toLowerCase()))) {
    throw new Error(`None of the locales to keep (${keep.join(', ')}) are in ${localesDir}`);
  }
  let removed = 0;
  for (const name of fs.readdirSync(localesDir)) {
    if (!kept.has(name.toLowerCase())) removed += remove(path.join(localesDir, name));
  }
  return removed;
}

/**
 * Deletes better-sqlite3's C sources, only needed to compile it, and its prebuilt
 * binaries for other platforms. It loads prebuilds/<platform>-<arch>.node, so a
 * build without that file fails here rather than when the app starts.
 */
export function trimBetterSqlite(appDir: string, platform: string, arch: string): number {
  const moduleDir = path.join(appDir, 'node_modules', 'better-sqlite3');
  if (!fs.existsSync(moduleDir)) return 0;

  const binary = `${platform}-${arch}.node`;
  const prebuilds = path.join(moduleDir, 'prebuilds');
  if (!fs.existsSync(path.join(prebuilds, binary))) {
    throw new Error(`better-sqlite3 has no prebuilt binary for ${platform}-${arch} (${binary})`);
  }

  let removed = remove(path.join(moduleDir, 'deps')) + remove(path.join(moduleDir, 'src')) +
    remove(path.join(moduleDir, 'binding.gyp'));
  for (const name of fs.readdirSync(prebuilds)) {
    if (name !== binary) removed += remove(path.join(prebuilds, name));
  }
  return removed;
}
