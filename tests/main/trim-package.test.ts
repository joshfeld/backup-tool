import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { removeLocales, trimBetterSqlite } from '../../build/trim-package';

let tmp: string;
const file = (p: string, bytes = 10) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, Buffer.alloc(bytes));
};
const list = (dir: string) => fs.readdirSync(dir).sort();

beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trim-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('removeLocales', () => {
  it('keeps only US English, and says how much it removed', () => {
    for (const locale of ['de', 'en-GB', 'en-US', 'fr', 'zh-CN']) file(path.join(tmp, 'locales', `${locale}.pak`), 100);
    expect(removeLocales(tmp)).toBe(400);
    expect(list(path.join(tmp, 'locales'))).toEqual(['en-US.pak']);
  });

  it('refuses to remove every language', () => {
    file(path.join(tmp, 'locales', 'de.pak'));
    expect(() => removeLocales(tmp)).toThrow('None of the locales to keep');
    expect(list(path.join(tmp, 'locales'))).toEqual(['de.pak']);
  });
});

describe('trimBetterSqlite', () => {
  const moduleDir = () => path.join(tmp, 'node_modules', 'better-sqlite3');
  const setUp = () => {
    for (const p of ['lib/index.js', 'lib/binding.js', 'package.json', 'LICENSE', 'binding.gyp', 'src/better_sqlite3.cpp']) {
      file(path.join(moduleDir(), p));
    }
    file(path.join(moduleDir(), 'deps', 'sqlite3', 'sqlite3.c'), 1000);
    for (const target of ['darwin-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']) {
      file(path.join(moduleDir(), 'prebuilds', `${target}.node`), 100);
    }
  };

  it('keeps what loads at run time and the binary for the target only', () => {
    setUp();
    expect(trimBetterSqlite(tmp, 'win32', 'x64')).toBe(1000 + 10 + 10 + 300);
    expect(list(moduleDir())).toEqual(['LICENSE', 'lib', 'package.json', 'prebuilds']);
    expect(list(path.join(moduleDir(), 'prebuilds'))).toEqual(['win32-x64.node']);
  });

  it('fails, removing nothing, when there is no binary for the target', () => {
    setUp();
    expect(() => trimBetterSqlite(tmp, 'win32', 'ia32')).toThrow('no prebuilt binary for win32-ia32');
    expect(fs.existsSync(path.join(moduleDir(), 'deps'))).toBe(true);
  });

  it('does nothing for an app without it', () => {
    expect(trimBetterSqlite(tmp, 'win32', 'x64')).toBe(0);
  });
});
