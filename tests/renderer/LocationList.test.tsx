import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { LocationList } from '../../src/renderer/components/locations/LocationList';

beforeEach(() => {
  vi.clearAllMocks();
  (window as any).electronAPI = {
    locations: {
      list: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      browse: vi.fn(),
    },
  };
});

describe('LocationList', () => {
  it('renders empty state when no locations', async () => {
    render(<LocationList />);
    await waitFor(() => {
      expect(screen.getByText('No backup locations')).toBeTruthy();
    });
  });

  it('renders locations when available', async () => {
    (window as any).electronAPI.locations.list.mockResolvedValue([
      {
        id: '1',
        name: 'External SSD',
        path: 'E:\\Backups',
        isActive: true,
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
      {
        id: '2',
        name: 'Internal HDD',
        path: 'D:\\Backups',
        isActive: false,
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
    ]);

    render(<LocationList />);

    await waitFor(() => {
      expect(screen.getByText('External SSD')).toBeTruthy();
      expect(screen.getByText('Internal HDD')).toBeTruthy();
    });
  });

  it('shows inactive badge for inactive locations', async () => {
    (window as any).electronAPI.locations.list.mockResolvedValue([
      {
        id: '1',
        name: 'Disabled Drive',
        path: 'F:\\Old',
        isActive: false,
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
    ]);

    render(<LocationList />);

    await waitFor(() => {
      expect(screen.getByText('Inactive')).toBeTruthy();
    });
  });

  it('renders header with title', async () => {
    render(<LocationList />);
    await waitFor(() => {
      expect(screen.getByText('Backup Locations')).toBeTruthy();
    });
  });

  it('renders Add Location button', async () => {
    render(<LocationList />);
    await waitFor(() => {
      const buttons = screen.getAllByText('Add Location');
      expect(buttons.length).toBeGreaterThan(0);
    });
  });
});
