/** The error when a job is asked to run while it's already running */
export const JOB_ALREADY_RUNNING = 'This backup is already running';

/** Why a run was stopped when the app quit during it */
export const STOPPED_BY_QUIT = 'Stopped because the app quit while it was running.';

/** Why a run was still "running" when the app next started: the app crashed or was ended */
export const INTERRUPTED_RUN =
  'The app closed before this backup finished. The next run copies whatever this one missed.';
