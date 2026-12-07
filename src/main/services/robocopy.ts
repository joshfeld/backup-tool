import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import { validateAbsolutePath } from '../utils/paths';
import { MARKER_FILE } from '../../shared/destination';

export interface RobocopyProgress {
  filesCopied: number;
  bytesCopied: number;
  currentFile: string;
}

export interface RobocopyResult {
  exitCode: number;
  filesCopied: number;
  bytesCopied: number;
  success: boolean;
  errorMessage: string | null;
  outputLog: string;
}

// Characters that could be used for command injection
// Note: $ is allowed because UNC paths like \\wsl$\Ubuntu use it.
// This is safe because we use spawn with shell: false (no shell expansion).
const DANGEROUS_CHARS = /[;&|`><\n\r]/;

export function validatePathForExec(p: string): void {
  if (!validateAbsolutePath(p)) {
    throw new Error(`Invalid path: must be absolute without parent traversal: ${p}`);
  }
  if (DANGEROUS_CHARS.test(p)) {
    throw new Error(`Path contains dangerous characters: ${p}`);
  }
}

export function buildRobocopyArgs(
  sourcePath: string,
  destPath: string,
  sourceType: 'folder' | 'file'
): string[] {
  validatePathForExec(sourcePath);
  validatePathForExec(destPath);

  if (sourceType === 'folder') {
    return [
      sourcePath,
      destPath,
      '/MIR',        // Mirror - incremental, only copies changes
      '/XF', MARKER_FILE, // Keep the job's folder marker; don't copy any from the source
      '/R:3',        // Retry 3 times
      '/W:5',        // Wait 5 seconds between retries
      '/NJH',        // No job header
      '/NJS',        // No job summary
      '/NDL',        // No directory listing
      '/NP',         // No progress percentage per file
      '/BYTES',      // Show sizes in bytes
    ];
  }

  // Single file: robocopy copies file from source dir to dest dir
  const sourceDir = path.dirname(sourcePath);
  const fileName = path.basename(sourcePath);
  return [
    sourceDir,
    destPath,
    fileName,
    '/R:3',
    '/W:5',
    '/NJH',
    '/NJS',
    '/NDL',
    '/NP',
    '/BYTES',
  ];
}

/**
 * Says why robocopy failed. It reports errors in its normal output, as a line like
 * "2026/12/07 10:26:14 ERROR 2 (0x00000002) Accessing Source Directory C:\Data\"
 * followed by Windows' description, e.g. "The system cannot find the file specified."
 */
export function describeRobocopyError(stdout: string, stderr: string, exitCode: number): string {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim());
  const errorAt = lines.findIndex((l) => /\bERROR \d+ \(0x[0-9a-f]+\) /i.test(l));
  if (errorAt >= 0) {
    const action = lines[errorAt].replace(/^.*?\bERROR \d+ \(0x[0-9a-f]+\) /i, '').trim();
    const reason = lines.slice(errorAt + 1).find(Boolean);
    return reason && !/^(\d{4}\/|Waiting|ERROR)/i.test(reason) ? `${action}: ${reason}` : action;
  }
  if (stderr.trim()) return stderr.trim();
  if (exitCode >= 16) return `Robocopy couldn't copy anything (exit code ${exitCode})`;
  if (exitCode >= 8) return `Some files couldn't be copied (exit code ${exitCode})`;
  return `Robocopy exited with code ${exitCode}`;
}

export function spawnRobocopy(
  sourcePath: string,
  destPath: string,
  sourceType: 'folder' | 'file',
  onProgress?: (progress: RobocopyProgress) => void
): { process: ChildProcess; result: Promise<RobocopyResult> } {
  const args = buildRobocopyArgs(sourcePath, destPath, sourceType);

  // Use spawn with argument array - NEVER shell: true
  const proc = spawn('robocopy', args, {
    shell: false,
    windowsHide: true,
  });

  let filesCopied = 0;
  let bytesCopied = 0;
  let currentFile = '';
  let stderrOutput = '';
  let stdoutOutput = '';

  const result = new Promise<RobocopyResult>((resolve) => {
    proc.stdout?.on('data', (data: Buffer) => {
      stdoutOutput += data.toString();
      const lines = data.toString().split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Parse robocopy output lines
        // With /NJH /NJS /NDL /NP /BYTES, lines look like:
        //   "New File           1234    C:\path\to\file.txt"
        //   "Newer              1234    C:\path\to\file.txt"
        const fileMatch = trimmed.match(/^(?:New File|Newer|Older|Changed|Modified|Extra File|Lonely)\s+(\d+)\s+(.+)$/i);
        if (fileMatch) {
          const bytes = parseInt(fileMatch[1], 10);
          if (!isNaN(bytes)) {
            filesCopied++;
            bytesCopied += bytes;
            currentFile = fileMatch[2].trim();

            onProgress?.({
              filesCopied,
              bytesCopied,
              currentFile,
            });
          }
        }
      }
    });

    proc.stderr?.on('data', (data: Buffer) => {
      stderrOutput += data.toString();
    });

    proc.on('close', (code) => {
      // Robocopy exit codes:
      // 0: No files copied, no errors
      // 1: Files copied successfully
      // 2: Extra files/dirs found (with /MIR they get deleted)
      // 3: Files copied + extras
      // 4: Mismatched files
      // 8+: Errors
      const exitCode = code ?? 1;
      const success = exitCode < 8;

      const outputLog = (stdoutOutput + (stderrOutput ? '\n--- STDERR ---\n' + stderrOutput : '')).trim();
      resolve({
        exitCode,
        filesCopied,
        bytesCopied,
        success,
        errorMessage: success ? null : describeRobocopyError(stdoutOutput, stderrOutput, exitCode),
        outputLog,
      });
    });

    proc.on('error', (err) => {
      const outputLog = (stdoutOutput + (stderrOutput ? '\n--- STDERR ---\n' + stderrOutput : '')).trim();
      resolve({
        exitCode: -1,
        filesCopied,
        bytesCopied,
        success: false,
        errorMessage: err.message,
        outputLog: outputLog || err.message,
      });
    });
  });

  return { process: proc, result };
}
