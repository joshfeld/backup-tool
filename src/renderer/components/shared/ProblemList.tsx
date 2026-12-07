import { useState } from 'react';
import { useProblemStore } from '../../stores/problem.store';
import { mainProcessErrorMessage } from '../../hooks/useUpdateStatus';
import type { BackupProblem } from '../../../shared/types';

interface ProblemListProps {
  problems: BackupProblem[];
  /** Name each job, with a link to its page; leave out on the job's own page */
  onOpenJob?: (jobId: string) => void;
}

/** Failed backups, each with what went wrong and a way to dismiss it. */
export function ProblemList({ problems, onOpenJob }: ProblemListProps) {
  const dismiss = useProblemStore((state) => state.dismiss);
  const [error, setError] = useState<string | null>(null);

  const handleDismiss = async (runId: string) => {
    setError(null);
    try {
      await dismiss(runId);
    } catch (err) {
      setError(mainProcessErrorMessage(err));
    }
  };

  return (
    <div className="space-y-2">
      {problems.map((problem) => (
        <div
          key={problem.runId}
          className="flex items-start justify-between gap-4 px-4 py-3 bg-red-50 border border-red-200 rounded-md"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium text-red-800">
              {onOpenJob ? (
                <button onClick={() => onOpenJob(problem.jobId)} className="underline hover:text-red-900">
                  {problem.jobName}
                </button>
              ) : (
                'Backup failed'
              )}
              <span className="font-normal text-red-700">
                {' '}to {problem.locationName}, {new Date(problem.failedAt).toLocaleString()}
              </span>
            </p>
            <p className="mt-1 text-sm text-red-700 break-words">{problem.message}</p>
          </div>
          <button
            onClick={() => handleDismiss(problem.runId)}
            title="Hide this failure. It shows again if a later backup fails."
            className="shrink-0 px-3 py-1 text-xs border border-red-300 text-red-700 rounded-md bg-white hover:bg-red-100"
          >
            Dismiss
          </button>
        </div>
      ))}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
