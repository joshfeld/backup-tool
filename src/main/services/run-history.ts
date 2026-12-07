import type { BackupRunRepository } from '../database/repositories/backup-run.repo';

const HOUR = 60 * 60 * 1000;

/**
 * Deletes finished runs older than the retention setting, now and then every hour.
 * Reads the setting each time, so changes apply at the next pass. Returns a stop function.
 */
export function startRunHistoryPruning(
  runs: BackupRunRepository,
  getRetentionDays: () => number,
  intervalMs = HOUR
): () => void {
  const prune = () => {
    try {
      runs.deleteOlderThan(getRetentionDays());
    } catch (err) {
      console.error('Could not trim backup run history:', err);
    }
  };
  prune();
  const timer = setInterval(prune, intervalMs);
  return () => clearInterval(timer);
}
