import { create } from 'zustand';
import type { AppView } from '../../shared/types';

interface UIState {
  activeView: AppView;
  /** A job whose page the Backups view should open */
  pendingJobId: string | null;
  setActiveView: (view: AppView) => void;
  /** Opens a job's page, or the dashboard when jobId is null */
  openJob: (jobId: string | null) => void;
  clearPendingJob: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  activeView: 'dashboard',
  pendingJobId: null,
  setActiveView: (view) => set({ activeView: view, pendingJobId: null }),
  openJob: (jobId) => set(jobId ? { activeView: 'backups', pendingJobId: jobId } : { activeView: 'dashboard', pendingJobId: null }),
  clearPendingJob: () => set({ pendingJobId: null }),
}));
