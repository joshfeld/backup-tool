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
          keepRemovedDays: 30,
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

  describe('keeping deleted and replaced files', () => {
    const fillIn = () => {
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Docs' } });
      fireEvent.change(screen.getByPlaceholderText(/Select or type a path/), { target: { value: 'C:\\Docs' } });
      fireEvent.click(screen.getByText('SSD Backup'));
    };
    const keepBox = () => screen.getByLabelText('Keep files this backup deletes or replaces') as HTMLInputElement;
    const create = () => (window as any).electronAPI.backups.create;

    it('is on for 30 days for a new folder job', async () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      expect(keepBox().checked).toBe(true);
      expect((screen.getByLabelText('for') as HTMLInputElement).value).toBe('30');
      fillIn();
      fireEvent.click(screen.getByText('Create Backup'));
      await waitFor(() => expect(create()).toHaveBeenCalledWith(expect.objectContaining({ keepRemovedDays: 30 })));
    });

    it('saves another number of days, or 0 when turned off', async () => {
      const { unmount } = render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.change(screen.getByLabelText('for'), { target: { value: '90' } });
      fireEvent.click(screen.getByText('Create Backup'));
      await waitFor(() => expect(create()).toHaveBeenLastCalledWith(expect.objectContaining({ keepRemovedDays: 90 })));
      unmount();

      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.click(keepBox());
      expect(screen.getByText(/deleted from the backup, and changed files are overwritten/)).toBeTruthy();
      fireEvent.click(screen.getByText('Create Backup'));
      await waitFor(() => expect(create()).toHaveBeenLastCalledWith(expect.objectContaining({ keepRemovedDays: 0 })));
    });

    it('refuses a number of days out of range', async () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.change(screen.getByLabelText('for'), { target: { value: '0' } });
      fireEvent.click(screen.getByText('Create Backup'));
      expect(await screen.findByText('Keep removed files for 1 to 3650 days')).toBeTruthy();
      expect(create()).not.toHaveBeenCalled();
    });

    it("isn't offered for a file job, which never deletes anything", () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fireEvent.click(screen.getByText('File'));
      expect(screen.queryByLabelText('Keep files this backup deletes or replaces')).toBeNull();
    });

    it('shows a job that keeps none as turned off, in an old job too', () => {
      render(
        <BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} editingJob={{
          id: '1', name: 'Docs', sourcePath: 'C:\\Docs', sourceType: 'folder', frequencyType: 'manual',
          frequencyValue: null, isActive: true, lastRunAt: null, nextRunAt: null, locationIds: ['loc-1'],
          keepRemovedDays: 0, createdAt: '', updatedAt: '',
        }} />
      );
      expect(keepBox().checked).toBe(false);
    });
  });

  describe('skipping folders and files', () => {
    const create = () => (window as any).electronAPI.backups.create;
    const fillIn = () => {
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Code' } });
      fireEvent.change(screen.getByPlaceholderText(/Select or type a path/), { target: { value: 'C:\\Code' } });
      fireEvent.click(screen.getByText('SSD Backup'));
    };
    const folders = () => screen.getByLabelText('Folders') as HTMLInputElement;
    const files = () => screen.getByLabelText('Files') as HTMLInputElement;

    it('adds suggestions and typed entries, removes them, and saves the lists', async () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.click(screen.getByRole('button', { name: '+ node_modules' }));
      fireEvent.click(screen.getByRole('button', { name: '+ .git' }));
      fireEvent.change(folders(), { target: { value: 'C:\\Code\\dist' } });
      fireEvent.keyDown(folders(), { key: 'Enter' });
      fireEvent.change(files(), { target: { value: '*.log' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[1]);
      fireEvent.click(screen.getByRole('button', { name: 'Stop skipping .git' }));

      expect(screen.queryByRole('button', { name: '+ node_modules' })).toBeNull(); // Already added
      fireEvent.click(screen.getByText('Create Backup'));
      await waitFor(() => expect(create()).toHaveBeenCalledWith(expect.objectContaining({
        excludeFolders: ['node_modules', 'C:\\Code\\dist'],
        excludeFiles: ['*.log'],
      })));
    });

    it('explains an entry it refuses, and does not add it', () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.change(files(), { target: { value: '*.*' } });
      fireEvent.keyDown(files(), { key: 'Enter' });
      expect(screen.getByText('This would skip everything')).toBeTruthy();
      fireEvent.change(folders(), { target: { value: 'D:\\Other\\dist' } });
      fireEvent.keyDown(folders(), { key: 'Enter' });
      expect(screen.getByText('Use a full path inside the source folder')).toBeTruthy();
      expect(screen.queryByRole('list', { name: 'Skipped folders' })).toBeNull();
    });

    it("refuses to save a full path that's no longer inside a changed source", async () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fillIn();
      fireEvent.change(folders(), { target: { value: 'C:\\Code\\dist' } });
      fireEvent.keyDown(folders(), { key: 'Enter' });
      fireEvent.change(screen.getByPlaceholderText(/Select or type a path/), { target: { value: 'C:\\Other' } });
      fireEvent.click(screen.getByText('Create Backup'));
      expect(await screen.findByText('C:\\Code\\dist: Use a full path inside the source folder')).toBeTruthy();
      expect(create()).not.toHaveBeenCalled();
    });

    it("isn't offered for a file job", () => {
      render(<BackupForm open={true} onOpenChange={() => {}} locations={mockLocations} />);
      fireEvent.click(screen.getByText('File'));
      expect(screen.queryByLabelText('Folders')).toBeNull();
    });
  });
});
