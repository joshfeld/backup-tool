/** Marks a folder as belonging to one backup job. Robocopy is told to leave it alone. */
export const MARKER_FILE = '.backup-tool-job';

/** Start of the message for an existing folder the user can claim with "Use this folder". */
export const FOLDER_NOT_CLAIMED = 'This folder already exists and was not created by this job';
