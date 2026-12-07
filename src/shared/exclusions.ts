// What a folder job skips: folder names and file patterns, passed to robocopy as
// /XD and /XF. Both take names with * and ? wildcards, or full paths.

export type ExclusionKind = 'folder' | 'file';

export interface Exclusions {
  folders: string[];
  files: string[];
}

export const MAX_EXCLUSIONS = 50;
const MAX_LENGTH = 260;

/** Offered in the job form, as one-click additions */
export const SUGGESTED_FOLDERS = ['node_modules', '.git', '__pycache__', '.venv', '$RECYCLE.BIN', 'System Volume Information'];
export const SUGGESTED_FILES = ['*.tmp', '~$*', 'Thumbs.db', 'desktop.ini'];

const ABSOLUTE = /^([a-zA-Z]:\\|\\\\[^\\])/;

/**
 * Why a pattern can't be used, or null if it can. A full path must be inside
 * `sourcePath` when that's given, since robocopy matches paths in the source.
 */
export function getExclusionError(pattern: string, kind: ExclusionKind, sourcePath?: string): string | null {
  const value = pattern.trim();
  if (!value) return 'Enter a name or pattern';
  if (value.length > MAX_LENGTH) return `Use at most ${MAX_LENGTH} characters`;
  if (/["<>|;&`\r\n]/.test(value)) return 'Can\'t contain " < > | ; & or `';
  if (/^[*?.]+$/.test(value)) return 'This would skip everything';
  if (/[\\/]/.test(value)) {
    const path = value.replace(/\//g, '\\').replace(/\\+$/, '');
    if (!ABSOLUTE.test(path) || /(^|\\)\.\.(\\|$)/.test(path)) {
      return `Use a ${kind} name, or a full path inside the source folder`;
    }
    if (sourcePath) {
      const source = sourcePath.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
      if (!path.toLowerCase().startsWith(`${source}\\`)) return 'Use a full path inside the source folder';
    }
  }
  return null;
}

/** Trimmed, without blanks, trailing slashes or repeats (ignoring case, as Windows does). */
export function normalizeExclusions(patterns: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of patterns) {
    const value = raw.trim().replace(/\//g, '\\').replace(/(.)\\+$/, '$1');
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/** The first problem with a job's exclusions, naming the entry, or null. */
export function getExclusionsError(exclusions: Partial<Exclusions>, sourcePath?: string): string | null {
  const lists: [ExclusionKind, string[] | undefined][] = [['folder', exclusions.folders], ['file', exclusions.files]];
  for (const [kind, list] of lists) {
    if (!list) continue;
    if (list.length > MAX_EXCLUSIONS) return `Skip at most ${MAX_EXCLUSIONS} ${kind} patterns`;
    for (const pattern of list) {
      const error = getExclusionError(pattern, kind, sourcePath);
      if (error) return `${pattern.trim() || 'An empty entry'}: ${error}`;
    }
  }
  return null;
}
