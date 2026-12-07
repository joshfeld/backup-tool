// A folder job copies into <location>\<job name> with robocopy /MIR, which deletes
// anything there that is not in the source. The name must therefore be a single,
// ordinary folder name, or the mirror could land outside the job's own folder.
const INVALID_CHARS = /[<>:"/\\|?*\x00-\x1f]/;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function getJobNameError(name: string): string | null {
  if (!name.trim()) return 'Name is required';
  if (INVALID_CHARS.test(name)) return 'Name cannot contain \\ / : * ? " < > |';
  // Windows drops trailing dots and spaces. This also rejects "." and ".."
  if (/[. ]$/.test(name)) return 'Name cannot end with a dot or a space';
  if (RESERVED_NAMES.test(name)) return 'Name is reserved by Windows';
  return null;
}

/** Default job name for a chosen source, e.g. "D:\" becomes "D". */
export function suggestJobName(sourcePath: string): string {
  const last = sourcePath.split(/[\\/]/).filter(Boolean).pop() ?? '';
  const name = last.replace(new RegExp(INVALID_CHARS, 'g'), '').replace(/[. ]+$/, '');
  return getJobNameError(name) ? 'Backup' : name;
}
