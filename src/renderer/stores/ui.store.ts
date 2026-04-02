import { create } from 'zustand';
import type { AppView } from '../../shared/types';

interface UIState {
  activeView: AppView;
  setActiveView: (view: AppView) => void;
}

export const useUIStore = create<UIState>((set) => ({
  activeView: 'dashboard',
  setActiveView: (view) => set({ activeView: view }),
}));
