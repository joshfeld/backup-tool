import type { BackupJob, BackupLocation } from '../../../shared/types';
import { FREQUENCY_LABELS } from '../../lib/constants';

interface BackupCardProps {
  job: BackupJob;
  locations: BackupLocation[];
  /** The latest run to one of its locations failed */
  failed?: boolean;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BackupCard({ job, locations, failed = false, onClick, onEdit, onDelete }: BackupCardProps) {
  const targetLocations = locations.filter((l) => job.locationIds.includes(l.id));
  const frequencyLabel = FREQUENCY_LABELS[job.frequencyType] || job.frequencyType;

  return (
    <div
      className={`border rounded-lg p-4 bg-white shadow-sm cursor-pointer hover:border-blue-300 transition-colors ${
        failed ? 'border-red-300' : 'border-gray-200'
      } ${job.isActive ? '' : 'opacity-60'}`}
      onClick={onClick}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-gray-900">{job.name}</h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-600">
              {job.sourceType}
            </span>
            {!job.isActive && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 text-yellow-700">
                Paused
              </span>
            )}
            {failed && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700">
                Last run failed
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500 truncate font-mono">{job.sourcePath}</p>
          <div className="mt-2 flex items-center gap-4 text-xs text-gray-400">
            <span>{frequencyLabel}</span>
            <span>{targetLocations.length} location{targetLocations.length !== 1 ? 's' : ''}</span>
            {job.lastRunAt && (
              <span>Last: {new Date(job.lastRunAt).toLocaleDateString()}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 ml-2" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={onEdit}
            className="p-1 text-xs text-blue-600 hover:text-blue-700 rounded hover:bg-blue-50"
          >
            Edit
          </button>
          <button
            onClick={onDelete}
            className="p-1 text-xs text-red-600 hover:text-red-700 rounded hover:bg-red-50"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
