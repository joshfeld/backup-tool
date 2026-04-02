import { create } from 'zustand';
import type { BackupLocation, CreateLocationDto, UpdateLocationDto } from '../../shared/types';

interface LocationState {
  locations: BackupLocation[];
  loading: boolean;
  error: string | null;
  fetchLocations: () => Promise<void>;
  createLocation: (dto: CreateLocationDto) => Promise<BackupLocation>;
  updateLocation: (id: string, dto: UpdateLocationDto) => Promise<BackupLocation>;
  deleteLocation: (id: string) => Promise<void>;
}

export const useLocationStore = create<LocationState>((set, get) => ({
  locations: [],
  loading: false,
  error: null,

  fetchLocations: async () => {
    set({ loading: true, error: null });
    try {
      const locations = await window.electronAPI.locations.list();
      set({ locations, loading: false });
    } catch (err: any) {
      set({ error: err.message, loading: false });
    }
  },

  createLocation: async (dto) => {
    const location = await window.electronAPI.locations.create(dto);
    set((state) => ({ locations: [...state.locations, location] }));
    return location;
  },

  updateLocation: async (id, dto) => {
    const updated = await window.electronAPI.locations.update(id, dto);
    set((state) => ({
      locations: state.locations.map((l) => (l.id === id ? updated : l)),
    }));
    return updated;
  },

  deleteLocation: async (id) => {
    await window.electronAPI.locations.delete(id);
    set((state) => ({
      locations: state.locations.filter((l) => l.id !== id),
    }));
  },
}));
