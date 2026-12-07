import { create } from 'zustand';
import type { BackupJob, CreateBackupJobDto, UpdateBackupJobDto, BackupRun, BackupProgress } from '../../shared/types';

interface BackupState {
  jobs: BackupJob[];
  runs: Record<string, BackupRun[]>;
  loading: boolean;
  error: string | null;
  fetchJobs: () => Promise<void>;
  createJob: (dto: CreateBackupJobDto) => Promise<BackupJob>;
  updateJob: (id: string, dto: UpdateBackupJobDto) => Promise<BackupJob>;
  deleteJob: (id: string) => Promise<void>;
  runNow: (id: string) => Promise<void>;
  fetchRunHistory: (jobId: string) => Promise<void>;
  handleProgress: (progress: BackupProgress) => void;
}

export const useBackupStore = create<BackupState>((set) => ({
  jobs: [],
  runs: {},
  loading: false,
  error: null,

  fetchJobs: async () => {
    set({ loading: true, error: null });
    try {
      const jobs = await window.electronAPI.backups.list();
      set({ jobs, loading: false });
    } catch (err: any) {
      set({ error: err.message, loading: false });
    }
  },

  createJob: async (dto) => {
    const job = await window.electronAPI.backups.create(dto);
    set((state) => ({ jobs: [...state.jobs, job] }));
    return job;
  },

  updateJob: async (id, dto) => {
    const updated = await window.electronAPI.backups.update(id, dto);
    set((state) => ({
      jobs: state.jobs.map((j) => (j.id === id ? updated : j)),
    }));
    return updated;
  },

  deleteJob: async (id) => {
    await window.electronAPI.backups.delete(id);
    set((state) => ({
      jobs: state.jobs.filter((j) => j.id !== id),
    }));
  },

  runNow: async (id) => {
    await window.electronAPI.backups.runNow(id);
  },

  fetchRunHistory: async (jobId) => {
    const history = await window.electronAPI.runs.history(jobId);
    set((state) => ({
      runs: { ...state.runs, [jobId]: history },
    }));
  },

  handleProgress: (progress) => {
    set((state) => {
      const jobRuns = state.runs[progress.jobId];
      if (!jobRuns) return state;

      const existingRun = jobRuns.find((r) => r.id === progress.runId);
      let updatedRuns: BackupRun[];

      if (existingRun) {
        updatedRuns = jobRuns.map((r) =>
          r.id === progress.runId
            ? { ...r, status: progress.status, filesCopied: progress.filesCopied, bytesCopied: progress.bytesCopied }
            : r
        );
      } else {
        // New run appeared — add a placeholder entry
        updatedRuns = [
          {
            id: progress.runId,
            jobId: progress.jobId,
            locationId: progress.locationId,
            status: progress.status,
            filesCopied: progress.filesCopied,
            bytesCopied: progress.bytesCopied,
            startedAt: new Date().toISOString(),
            completedAt: null,
            errorMessage: null,
            outputLog: null,
            destPath: null,
          },
          ...jobRuns,
        ];
      }

      return { runs: { ...state.runs, [progress.jobId]: updatedRuns } };
    });
  },
}));
