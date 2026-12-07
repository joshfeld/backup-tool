import { useEffect, useState } from 'react';
import { useBackupStore } from '../../stores/backup.store';
import { useLocationStore } from '../../stores/location.store';
import { useUIStore } from '../../stores/ui.store';
import { useProblemStore } from '../../stores/problem.store';
import { BackupCard } from './BackupCard';
import { BackupForm } from './BackupForm';
import { BackupDetail } from './BackupDetail';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EmptyState } from '../shared/EmptyState';
import { Header } from '../layout/Header';
import type { BackupJob } from '../../../shared/types';

export function BackupList() {
  const { jobs, loading, error, fetchJobs, deleteJob } = useBackupStore();
  const { locations, fetchLocations } = useLocationStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<BackupJob | null>(null);
  const [viewingJob, setViewingJob] = useState<BackupJob | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { pendingJobId, clearPendingJob } = useUIStore();
  const problems = useProblemStore((state) => state.problems);

  useEffect(() => {
    fetchJobs();
    fetchLocations();
  }, [fetchJobs, fetchLocations]);

  // Opened for a particular job, e.g. from a failure notification or the dashboard
  useEffect(() => {
    if (!pendingJobId) return;
    const job = jobs.find((j) => j.id === pendingJobId);
    if (job) {
      setViewingJob(job);
      clearPendingJob();
    } else if (!loading && jobs.length > 0) {
      clearPendingJob(); // Deleted since
    }
  }, [pendingJobId, jobs, loading, clearPendingJob]);

  const handleEdit = (job: BackupJob) => {
    setEditingJob(job);
    setFormOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    await deleteJob(deleteId);
    setDeleteId(null);
  };

  if (viewingJob) {
    return (
      <BackupDetail
        job={viewingJob}
        locations={locations}
        onBack={() => setViewingJob(null)}
        onEdit={() => {
          handleEdit(viewingJob);
          setViewingJob(null);
        }}
        onDelete={() => {
          setDeleteId(viewingJob.id);
          setViewingJob(null);
        }}
      />
    );
  }

  return (
    <div>
      <Header
        title="Backup Jobs"
        action={
          <button
            onClick={() => {
              setEditingJob(null);
              setFormOpen(true);
            }}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
          >
            Create Backup
          </button>
        }
      />

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Loading backup jobs...</p>
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No backup jobs"
          description="Create a backup job to start protecting your files."
          action={
            <button
              onClick={() => setFormOpen(true)}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
            >
              Create Backup
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <BackupCard
              key={job.id}
              job={job}
              locations={locations}
              failed={problems.some((p) => p.jobId === job.id)}
              onClick={() => setViewingJob(job)}
              onEdit={() => handleEdit(job)}
              onDelete={() => setDeleteId(job.id)}
            />
          ))}
        </div>
      )}

      <BackupForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingJob(null);
        }}
        editingJob={editingJob}
        locations={locations}
      />

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => { if (!open) setDeleteId(null); }}
        title="Delete Backup Job"
        description="Are you sure you want to delete this backup job? This will not delete any backed-up files."
        confirmLabel="Delete"
        onConfirm={handleDelete}
        destructive
      />
    </div>
  );
}
