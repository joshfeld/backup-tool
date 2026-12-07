import fs from 'fs';
import path from 'path';
import { MARKER_FILE, FOLDER_NOT_CLAIMED } from '../../shared/destination';
import type { BackupJob, BackupLocation } from '../../shared/types';

// A folder job mirrors into its folder, deleting anything that is not in the source.
// So it only ever runs into a folder it created, which it marks with its job ID.

export function getDestinationPath(
  job: Pick<BackupJob, 'name' | 'sourceType'>,
  location: Pick<BackupLocation, 'path'>
): string {
  return job.sourceType === 'folder' ? path.join(location.path, job.name) : location.path;
}

export type ClaimResult = { ok: true } | { ok: false; message: string };

export interface ClaimOptions {
  jobId: string;
  folder: string;
  /** Every backup location. A job never mirrors over one of them. */
  locationPaths: string[];
  /** Whether an existing, unmarked folder with files in it may be taken over. */
  adoptExisting: boolean;
}

/** Checks that the folder is this job's, creating and marking it if it is free. */
export function claimJobFolder(options: ClaimOptions): ClaimResult {
  try {
    return claim(options);
  } catch (err: any) {
    return { ok: false, message: `Could not prepare ${options.folder}: ${err.message}` };
  }
}

function claim({ jobId, folder, locationPaths, adoptExisting }: ClaimOptions): ClaimResult {
  const target = comparable(folder);
  const coversLocation = locationPaths.some((location) => {
    const other = comparable(location);
    return other === target || other.startsWith(target + path.sep);
  });
  if (coversLocation) {
    return { ok: false, message: `${folder} is or contains another backup location. Rename the job or change your locations.` };
  }

  const parent = path.dirname(folder);
  if (!fs.existsSync(parent)) {
    return { ok: false, message: `Backup location not found: ${parent}` };
  }

  const marker = path.join(folder, MARKER_FILE);
  if (fs.existsSync(marker)) {
    return readMarkerJobId(marker) === jobId
      ? { ok: true }
      : { ok: false, message: `${folder} belongs to another backup job.` };
  }

  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder);
  } else if (!fs.statSync(folder).isDirectory()) {
    return { ok: false, message: `${folder} is a file, not a folder.` };
  } else if (fs.readdirSync(folder).length > 0 && !adoptExisting) {
    return { ok: false, message: `${FOLDER_NOT_CLAIMED}: ${folder}` };
  }

  const contents = {
    jobId,
    claimedAt: new Date().toISOString(),
    note: 'Marks this folder as belonging to one Backup Tool job. Without it, the job stops backing up here until you confirm the folder again.',
  };
  fs.writeFileSync(marker, JSON.stringify(contents, null, 2) + '\n', { flag: 'wx' });
  return { ok: true };
}

function readMarkerJobId(marker: string): string | null {
  try {
    return JSON.parse(fs.readFileSync(marker, 'utf8')).jobId ?? null;
  } catch {
    return null;
  }
}

/** Windows paths ignore case and trailing separators. */
function comparable(p: string): string {
  return path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
}
