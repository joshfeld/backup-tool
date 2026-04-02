import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import { validateAbsolutePath } from '../utils/paths';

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
}

// Characters that could be used for command injection
const DANGEROUS_CHARS = /[;&|`$><\n\r]/;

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

  const result = new Promise<RobocopyResult>((resolve) => {
    proc.stdout?.on('data', (data: Buffer) => {
      const lines = data.toString().split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Parse robocopy output lines
        // New File lines look like: "          1234    C:\path\to\file.txt"
        const fileMatch = trimmed.match(/^\s*(\d+)\s+(.+)$/);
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

      resolve({
        exitCode,
        filesCopied,
        bytesCopied,
        success,
        errorMessage: success ? null : (stderrOutput || `Robocopy exited with code ${exitCode}`),
      });
    });

    proc.on('error', (err) => {
      resolve({
        exitCode: -1,
        filesCopied,
        bytesCopied,
        success: false,
        errorMessage: err.message,
      });
    });
  });

  return { process: proc, result };
}
