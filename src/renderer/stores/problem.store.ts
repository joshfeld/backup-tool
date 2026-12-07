import { create } from 'zustand';
import type { BackupProblem } from '../../shared/types';

interface ProblemState {
  /** Backups whose latest run to a location failed */
  problems: BackupProblem[];
  fetchProblems: () => Promise<void>;
  setProblems: (problems: BackupProblem[]) => void;
  dismiss: (runId: string) => Promise<void>;
}

export const useProblemStore = create<ProblemState>((set) => ({
  problems: [],

  fetchProblems: async () => {
    set({ problems: await window.electronAPI.runs.problems() });
  },

  setProblems: (problems) => set({ problems }),

  // The main process sends the new list once it's dismissed
  dismiss: async (runId) => {
    await window.electronAPI.runs.dismiss(runId);
  },
}));
