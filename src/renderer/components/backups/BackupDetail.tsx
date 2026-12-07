import { useCallback, useEffect, useState } from 'react';
import { useBackupStore } from '../../stores/backup.store';
import { Header } from '../layout/Header';
import { FREQUENCY_LABELS } from '../../lib/constants';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ProblemList } from '../shared/ProblemList';
import { useProblemStore } from '../../stores/problem.store';
import { FOLDER_NOT_CLAIMED, KEPT_FILES_DIR } from '../../../shared/destination';
import { JOB_ALREADY_RUNNING } from '../../../shared/backup-run';
import { mainProcessErrorMessage } from '../../hooks/useUpdateStatus';
import type { BackupJob, BackupLocation, BackupProgress, BackupRun } from '../../../shared/types';

interface BackupDetailProps {
  job: BackupJob;
  locations: BackupLocation[];
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BackupDetail({ job, locations, onBack, onEdit, onDelete }: BackupDetailProps) {
  const { runs, fetchRunHistory, runNow, handleProgress } = useBackupStore();
  const jobRuns = runs[job.id] || [];
  const problems = useProblemStore((state) => state.problems);
  const jobProblems = problems.filter((p) => p.jobId === job.id);
  const targetLocations = locations.filter((l) => job.locationIds.includes(l.id));
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [runDetail, setRunDetail] = useState<BackupRun | null>(null);
  const [loadingLog, setLoadingLog] = useState(false);
  const [confirmClaim, setConfirmClaim] = useState(false);
  const [claimResult, setClaimResult] = useState<{ ok: boolean; message: string } | null>(null);

  // A run refused because its folder already existed can be pointed at that folder
  const claimableRun =
    job.sourceType === 'folder' && runDetail?.errorMessage?.includes(FOLDER_NOT_CLAIMED) ? runDetail : null;
  const claimLocation = claimableRun ? locations.find((l) => l.id === claimableRun.locationId) : undefined;
  const claimFolder = claimLocation ? `${claimLocation.path.replace(/[\\/]+$/, '')}\\${job.name}` : '';

  const handleClaim = async () => {
    if (!claimableRun) return;
    try {
      const { folder } = await window.electronAPI.backups.claimFolder(claimableRun.id);
      setClaimResult({ ok: true, message: `${folder} is now this job's folder. Use Run Now to back up into it.` });
    } catch (err: any) {
      const message = String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      setClaimResult({ ok: false, message });
    }
  };

  // Whether the job is running, so Run Now can't start it a second time
  const [running, setRunning] = useState(false);
  const [runNowError, setRunNowError] = useState<string | null>(null);
  const refreshRunning = useCallback(async () => {
    try {
      setRunning(await window.electronAPI.backups.isRunning(job.id));
    } catch {
      setRunning(false);
    }
  }, [job.id]);

  useEffect(() => {
    fetchRunHistory(job.id);
    refreshRunning();
  }, [job.id, fetchRunHistory, refreshRunning]);

  // Subscribe to real-time progress updates
  useEffect(() => {
    const unsubscribe = window.electronAPI.runs.onProgress((progress: BackupProgress) => {
      if (progress.jobId === job.id) {
        handleProgress(progress);
        refreshRunning();
      }
      // Re-fetch from DB when a run completes/fails to get accurate final state
      if (progress.jobId === job.id && progress.status !== 'running') {
        fetchRunHistory(job.id);
      }
    });
    return unsubscribe;
  }, [job.id, handleProgress, fetchRunHistory, refreshRunning]);

  const handleRunNow = async () => {
    setRunNowError(null);
    try {
      await runNow(job.id);
    } catch (err) {
      setRunNowError(mainProcessErrorMessage(err));
    }
    refreshRunning();
    fetchRunHistory(job.id);
  };

  const [confirmStop, setConfirmStop] = useState(false);
  const handleStop = async () => {
    setRunNowError(null);
    try {
      await window.electronAPI.backups.stop(job.id);
    } catch (err) {
      setRunNowError(mainProcessErrorMessage(err));
    }
    refreshRunning();
    fetchRunHistory(job.id);
  };

  const [openBackupError, setOpenBackupError] = useState<{ locationId: string; message: string } | null>(null);
  const openBackup = async (locationId: string) => {
    setOpenBackupError(null);
    try {
      await window.electronAPI.backups.openFolder(job.id, locationId);
    } catch (err) {
      setOpenBackupError({ locationId, message: mainProcessErrorMessage(err) });
    }
  };

  const [openError, setOpenError] = useState<string | null>(null);
  const openFolder = async (runId: string) => {
    setOpenError(null);
    try {
      await window.electronAPI.runs.openFolder(runId);
    } catch (err) {
      setOpenError(mainProcessErrorMessage(err));
    }
  };

  const handleRowClick = async (runId: string) => {
    setClaimResult(null);
    setOpenError(null);
    if (expandedRunId === runId) {
      setExpandedRunId(null);
      setRunDetail(null);
      return;
    }
    setExpandedRunId(runId);
    setLoadingLog(true);
    try {
      const detail = await window.electronAPI.runs.get(runId);
      setRunDetail(detail);
    } finally {
      setLoadingLog(false);
    }
  };

  return (
    <div>
      <button onClick={onBack} className="mb-4 text-sm text-blue-600 hover:text-blue-700">
        &larr; Back to Backup Jobs
      </button>

      <Header
        title={job.name}
        action={
          <div className="flex gap-2">
            <button
              onClick={handleRunNow}
              disabled={running}
              title={running ? JOB_ALREADY_RUNNING : undefined}
              className="px-4 py-2 text-sm bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-60 disabled:hover:bg-green-600"
            >
              {running ? 'Running…' : 'Run Now'}
            </button>
            {running && (
              <button
                onClick={() => setConfirmStop(true)}
                className="px-4 py-2 text-sm border border-red-300 text-red-600 rounded-md hover:bg-red-50"
              >
                Stop
              </button>
            )}
            <button
              onClick={onEdit}
              className="px-4 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
            >
              Edit
            </button>
            <button
              onClick={onDelete}
              className="px-4 py-2 text-sm border border-red-300 text-red-600 rounded-md hover:bg-red-50"
            >
              Delete
            </button>
          </div>
        }
      />

      {runNowError && (
        <p role="alert" className="mb-4 text-sm text-red-600">{runNowError}</p>
      )}

      {jobProblems.length > 0 && (
        <div className="mb-6">
          <ProblemList problems={jobProblems} />
        </div>
      )}

      {/* Job Info */}
      <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm mb-6">
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-gray-500">Source</dt>
            <dd className="mt-1 font-mono text-gray-900 break-all">{job.sourcePath}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Type</dt>
            <dd className="mt-1 text-gray-900 capitalize">{job.sourceType}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Frequency</dt>
            <dd className="mt-1 text-gray-900">{FREQUENCY_LABELS[job.frequencyType]}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Status</dt>
            <dd className="mt-1 text-gray-900">{job.isActive ? 'Active' : 'Paused'}</dd>
          </div>
          {job.sourceType === 'folder' && (
            <div className="col-span-2">
              <dt className="text-gray-500">Skips</dt>
              <dd className="mt-1 text-gray-900">
                {job.excludeFolders.length + job.excludeFiles.length === 0 ? (
                  'Nothing'
                ) : (
                  <span className="font-mono text-sm break-all">
                    {[
                      job.excludeFolders.length > 0 && `Folders: ${job.excludeFolders.join(', ')}`,
                      job.excludeFiles.length > 0 && `Files: ${job.excludeFiles.join(', ')}`,
                    ].filter(Boolean).join(' · ')}
                  </span>
                )}
              </dd>
            </div>
          )}
          {job.sourceType === 'folder' && (
            <div className="col-span-2">
              <dt className="text-gray-500">Deleted and replaced files</dt>
              <dd className="mt-1 text-gray-900">
                {job.keepRemovedDays > 0
                  ? `Kept for ${job.keepRemovedDays} day${job.keepRemovedDays === 1 ? '' : 's'}, in the ${KEPT_FILES_DIR} folder of each backup`
                  : 'Not kept: deleted from the backup when deleted from the source'}
              </dd>
            </div>
          )}
          <div className="col-span-2">
            <dt className="text-gray-500">Backup Locations</dt>
            <dd className="mt-1 text-gray-900">
              {targetLocations.length === 0 ? 'None' : (
                <ul className="space-y-1">
                  {targetLocations.map((l) => (
                    <li key={l.id} className="flex items-center gap-3">
                      <span>{l.name}</span>
                      <button
                        onClick={() => openBackup(l.id)}
                        aria-label={`Open backup folder on ${l.name}`}
                        className="px-2 py-0.5 text-xs border border-gray-300 rounded-md bg-white hover:bg-gray-100"
                      >
                        Open backup folder
                      </button>
                      {openBackupError?.locationId === l.id && (
                        <span className="text-xs text-red-600">{openBackupError.message}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {/* Run History */}
      <h3 className="text-lg font-medium text-gray-900 mb-3">Run History</h3>
      {jobRuns.length === 0 ? (
        <p className="text-sm text-gray-500">No backup runs yet.</p>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Location</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Files</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {jobRuns.map((run) => {
                const loc = locations.find((l) => l.id === run.locationId);
                const isExpanded = expandedRunId === run.id;
                return (
                  <tr
                    key={run.id}
                    className="cursor-pointer hover:bg-gray-50"
                    onClick={() => handleRowClick(run.id)}
                  >
                    <td className="px-4 py-3 text-sm text-gray-900">
                      {new Date(run.startedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">{loc?.name ?? 'Unknown'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        run.status === 'completed' ? 'bg-green-100 text-green-700' :
                        run.status === 'failed' ? 'bg-red-100 text-red-700' :
                        run.status === 'running' ? 'bg-blue-100 text-blue-700' :
                        'bg-gray-100 text-gray-600'
                      }`}>
                        {run.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">{run.filesCopied}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">
                      {formatBytes(run.bytesCopied)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Expanded log panel */}
          {expandedRunId && (
            <div className="border-t border-gray-200 bg-gray-50 p-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-medium text-gray-700">Output Log</h4>
                <button
                  onClick={() => { setExpandedRunId(null); setRunDetail(null); }}
                  className="text-xs text-gray-500 hover:text-gray-700"
                >
                  Close
                </button>
              </div>
              {loadingLog ? (
                <p className="text-sm text-gray-400">Loading...</p>
              ) : runDetail?.errorMessage ? (
                <div className="mb-3 px-3 py-2 bg-red-50 border border-red-200 rounded text-sm text-red-700">
                  {runDetail.errorMessage}
                </div>
              ) : null}
              {!loadingLog && claimableRun && claimLocation && !claimResult?.ok && (
                <div className="mb-3 flex items-center gap-3">
                  <button
                    onClick={() => setConfirmClaim(true)}
                    className="px-3 py-1.5 text-sm border border-gray-300 rounded-md bg-white hover:bg-gray-100"
                  >
                    Use this folder
                  </button>
                  <span className="text-xs text-gray-500">Only if this folder is meant for this backup.</span>
                </div>
              )}
              {!loadingLog && claimResult && (
                <div className={`mb-3 px-3 py-2 rounded text-sm border ${
                  claimResult.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'
                }`}>
                  {claimResult.message}
                </div>
              )}
              {!loadingLog && runDetail?.destPath && (
                <div className="mb-2 flex items-center gap-3">
                  <p className="text-xs text-gray-500">
                    Destination: <span className="font-mono">{runDetail.destPath}</span>
                  </p>
                  <button
                    onClick={() => openFolder(runDetail.id)}
                    className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white hover:bg-gray-100"
                  >
                    Open folder
                  </button>
                  {openError && <span className="text-xs text-red-600">{openError}</span>}
                </div>
              )}
              {!loadingLog && (
                <pre className="text-xs text-gray-600 bg-white border border-gray-200 rounded p-3 max-h-64 overflow-auto whitespace-pre-wrap font-mono">
                  {runDetail?.outputLog || 'No output log available for this run.'}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title="Stop this backup?"
        description={'Copying stops straight away, and locations it hasn\'t reached are skipped. ' +
          'Files already copied stay in the backup, and the next run copies the rest; until then the backup is only partly up to date.' +
          (job.keepRemovedDays > 0 ? ` Files it had already moved aside stay in ${KEPT_FILES_DIR}.` : '')}
        confirmLabel="Stop backup"
        destructive
        onConfirm={handleStop}
      />

      <ConfirmDialog
        open={confirmClaim}
        onOpenChange={setConfirmClaim}
        title="Use this existing folder?"
        description={`Backups for "${job.name}" will go into ${claimFolder}. Each run makes it an exact copy of the source. ` +
          (job.keepRemovedDays > 0
            ? `Anything else in it is moved to its ${KEPT_FILES_DIR} folder and permanently deleted after ${job.keepRemovedDays} days.`
            : 'Anything else in it is permanently deleted.')}
        confirmLabel="Use this folder"
        destructive
        onConfirm={handleClaim}
      />
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}
