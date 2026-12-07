import { app } from 'electron';
import fs from 'fs';
import path from 'path';

/** Passed when Windows starts the app at sign-in, so it opens in the tray only. */
export const START_HIDDEN_ARG = '--hidden';

/**
 * What Windows should run at sign-in. An installed copy lives in a versioned
 * folder (app-1.0.0) that changes on every update, so it is started through
 * Squirrel's Update.exe one level up, whose path stays the same.
 */
export function getLoginItemTarget(execPath = process.execPath): { path: string; args: string[] } {
  const updateExe = path.resolve(path.dirname(execPath), '..', 'Update.exe');
  if (fs.existsSync(updateExe)) {
    // Unquoted: Electron quotes each argument itself, and Update.exe rejects doubled quotes
    return {
      path: updateExe,
      args: ['--processStart', path.basename(execPath), '--process-start-args', START_HIDDEN_ARG],
    };
  }
  return { path: execPath, args: [START_HIDDEN_ARG] };
}

/** Adds or removes the app from Windows' sign-in startup list. */
export function setStartOnBoot(enabled: boolean): void {
  // A development run would register electron.exe instead of the app
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, ...getLoginItemTarget() });
}
