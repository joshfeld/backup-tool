export const IPC = {
  // Locations
  LOCATION_LIST: 'location:list',
  LOCATION_CREATE: 'location:create',
  LOCATION_UPDATE: 'location:update',
  LOCATION_DELETE: 'location:delete',
  LOCATION_BROWSE: 'location:browse',

  // Backup Jobs
  BACKUP_LIST: 'backup:list',
  BACKUP_GET: 'backup:get',
  BACKUP_CREATE: 'backup:create',
  BACKUP_UPDATE: 'backup:update',
  BACKUP_DELETE: 'backup:delete',
  BACKUP_RUN_NOW: 'backup:run-now',
  BACKUP_IS_RUNNING: 'backup:is-running',
  BACKUP_CANCEL: 'backup:cancel',
  BACKUP_CLAIM_FOLDER: 'backup:claim-folder',
  BACKUP_OPEN_FOLDER: 'backup:open-folder',

  // Runs / Progress
  RUN_HISTORY: 'run:history',
  RUN_GET: 'run:get',
  RUN_PROGRESS: 'run:progress',
  RUN_PROBLEMS: 'run:problems',
  RUN_DISMISS: 'run:dismiss',
  RUN_OPEN_FOLDER: 'run:open-folder',
  PROBLEMS_CHANGED: 'run:problems-changed',

  // Sent by the main process, e.g. when a failure notification is clicked
  OPEN_JOB: 'ui:open-job',

  // Source selection
  SOURCE_BROWSE: 'source:browse',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',

  // App updates
  UPDATE_STATUS: 'update:status',
  UPDATE_CHECK: 'update:check',
  UPDATE_INSTALL: 'update:install',
  UPDATE_CHANGED: 'update:changed',
} as const;
