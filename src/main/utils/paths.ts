import { app } from 'electron';
import path from 'path';
import fs from 'fs';

let appDataPath: string;

export function getAppDataPath(): string {
  if (!appDataPath) {
    appDataPath = path.join(app.getPath('userData'));
    if (!fs.existsSync(appDataPath)) {
      fs.mkdirSync(appDataPath, { recursive: true });
    }
  }
  return appDataPath;
}

export function getDatabasePath(): string {
  return path.join(getAppDataPath(), 'data.db');
}

export function getLogPath(): string {
  const logDir = path.join(getAppDataPath(), 'logs');
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
  return logDir;
}

export function validateAbsolutePath(p: string): boolean {
  // Must be absolute (Windows drive letter, UNC path, or Unix root)
  const isAbsolute = /^[a-zA-Z]:[/\\]/.test(p) || /^\\\\[^\\]/.test(p) || p.startsWith('/');
  // Must not contain parent traversal
  const hasTraversal = p.includes('..');
  return isAbsolute && !hasTraversal;
}

export function normalizePath(p: string): string {
  return path.normalize(p);
}
