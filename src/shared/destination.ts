/** Marks a folder as belonging to one backup job. Robocopy is told to leave it alone. */
export const MARKER_FILE = '.backup-tool-job';

/**
 * Folder inside a job's folder holding files the mirror would have deleted or
 * replaced, in one dated subfolder per run. Robocopy is told to leave it alone.
 */
export const KEPT_FILES_DIR = '.backup-tool-removed';

/** Days kept files are kept for when a job doesn't say otherwise. */
export const DEFAULT_KEEP_REMOVED_DAYS = 30;

/** Start of the message for an existing folder the user can claim with "Use this folder". */
export const FOLDER_NOT_CLAIMED = 'This folder already exists and was not created by this job';
