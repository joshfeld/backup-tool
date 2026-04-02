import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BackupForm } from '../../src/renderer/components/backups/BackupForm';
import type { BackupLocation } from '../../src/shared/types';

const mockLocations: BackupLocation[] = [
  { id: 'loc-1', name: 'SSD Backup', path: 'E:\\Backups', isActive: true, createdAt: '', updatedAt: '' },
  { id: 'loc-2', name: 'HDD Backup', path: 'F:\\Backups', isActive: true, createdAt: '', updatedAt: '' },
  { id: 'loc-3', name: 'Disabled', path: 'G:\\Old', isActive: false, createdAt: '', updatedAt: '' },
];

beforeEach(() => {
  vi.clearAllMocks();
  (window as any).electronAPI = {
    source: { browse: vi.fn().mockResolvedValue(null) },
    backups: {
      create: vi.fn().mockResolvedValue({ id: 'new-1', name: 'Test' }),
      update: vi.fn().mockResolvedValue({ id: 'edit-1', name: 'Updated' }),
      list: vi.fn().mockResolvedValue([]),
    },
  };
});

describe('BackupForm', () => {
  it('renders create form', () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );
    expect(screen.getByText('Create Backup Job')).toBeTruthy();
  });

  it('renders edit form when editingJob is provided', () => {
    render(
      <BackupForm
        open={true}
        onOpenChange={() => {}}
        locations={mockLocations}
        editingJob={{
          id: '1',
          name: 'Existing Job',
          sourcePath: 'C:\\Data',
          sourceType: 'folder',
          frequencyType: 'daily',
          frequencyValue: { time: '03:00' },
          isActive: true,
          lastRunAt: null,
          nextRunAt: null,
          locationIds: ['loc-1'],
          createdAt: '',
          updatedAt: '',
        }}
      />
    );
    expect(screen.getByText('Edit Backup Job')).toBeTruthy();
  });

  it('only shows active locations for selection', () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );
    expect(screen.getByText('SSD Backup')).toBeTruthy();
    expect(screen.getByText('HDD Backup')).toBeTruthy();
    // Disabled location should not appear in the selection list
    expect(screen.queryByText('Disabled')).toBeNull();
  });

  it('shows Select All / Deselect All toggle', () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );
    expect(screen.getByText('Select All')).toBeTruthy();
  });

  it('shows error when submitting without name', async () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );

    fireEvent.click(screen.getByText('Create Backup'));
    await waitFor(() => {
      expect(screen.getByText('Name is required')).toBeTruthy();
    });
  });

  it('has folder and file source type buttons', () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );
    expect(screen.getByText('Folder')).toBeTruthy();
    expect(screen.getByText('File')).toBeTruthy();
  });

  it('renders frequency picker', () => {
    render(
      <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />
    );
    expect(screen.getByText('Backup Frequency')).toBeTruthy();
    expect(screen.getByText('Manual')).toBeTruthy();
  });
});
