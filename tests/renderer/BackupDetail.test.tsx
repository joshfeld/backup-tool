import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BackupDetail } from '../../src/renderer/components/backups/BackupDetail';
import type { BackupJob, BackupLocation } from '../../src/shared/types';

const mockJob: BackupJob = {
  id: 'job-1',
  name: 'Daily Documents',
  sourcePath: 'C:\\Users\\me\\Documents',
  sourceType: 'folder',
  frequencyType: 'daily',
  frequencyValue: { time: '02:00' },
  isActive: true,
  lastRunAt: '2024-01-15T02:00:00Z',
  nextRunAt: '2024-01-16T02:00:00Z',
  locationIds: ['loc-1'],
  keepRemovedDays: 30,
  excludeFolders: [],
  excludeFiles: [],
  createdAt: '2024-01-01',
  updatedAt: '2024-01-15',
};

const mockLocations: BackupLocation[] = [
  { id: 'loc-1', name: 'SSD Backup', path: 'E:\\Backups', isActive: true, createdAt: '', updatedAt: '' },
];

beforeEach(() => {
  vi.clearAllMocks();
  (window as any).electronAPI = {
    runs: {
      history: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      // Returns the unsubscribe function, like the real bridge
      onProgress: vi.fn(() => () => {}),
    },
    backups: {
      runNow: vi.fn().mockResolvedValue(undefined),
      isRunning: vi.fn().mockResolvedValue(false),
      list: vi.fn().mockResolvedValue([]),
    },
  };
});

describe('BackupDetail', () => {
  const renderDetail = () =>
    render(<BackupDetail job={mockJob} locations={mockLocations} onBack={() => {}} onEdit={() => {}} onDelete={() => {}} />);

  it("turns Run Now off while the job is running", async () => {
    (window as any).electronAPI.backups.isRunning.mockResolvedValue(true);
    renderDetail();
    const button = await screen.findByRole('button', { name: 'Running…' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect((window as any).electronAPI.backups.isRunning).toHaveBeenCalledWith('job-1');
  });

  it('stops a running job once the user confirms', async () => {
    const api = (window as any).electronAPI.backups;
    api.isRunning.mockResolvedValue(true);
    api.stop = vi.fn().mockResolvedValue(undefined);
    renderDetail();
    (await screen.findByRole('button', { name: 'Stop' })).click();
    expect(await screen.findByText('Stop this backup?')).toBeTruthy();
    expect(api.stop).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'Stop backup' }).click();
    await vi.waitFor(() => expect(api.stop).toHaveBeenCalledWith('job-1'));
  });

  it('offers Stop only while the job is running', async () => {
    renderDetail();
    await screen.findByRole('button', { name: 'Run Now' });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('says why Run Now did nothing, if the job had just started', async () => {
    (window as any).electronAPI.backups.runNow.mockRejectedValue(
      new Error("Error invoking remote method 'backup:run-now': Error: This backup is already running")
    );
    renderDetail();
    screen.getByRole('button', { name: 'Run Now' }).click();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'This backup is already running');
  });

  it('opens the backup folder at a location, and explains why it could not', async () => {
    const openFolder = vi.fn().mockRejectedValue(
      new Error("Error invoking remote method 'backup:open-folder': Error: SSD Backup isn't available. Is its drive connected?")
    );
    (window as any).electronAPI.backups.openFolder = openFolder;
    render(<BackupDetail job={mockJob} locations={mockLocations} onBack={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    screen.getByRole('button', { name: 'Open backup folder on SSD Backup' }).click();
    expect(await screen.findByText("SSD Backup isn't available. Is its drive connected?")).toBeTruthy();
    expect(openFolder).toHaveBeenCalledWith('job-1', 'loc-1');
  });

  it('renders job name as title', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('Daily Documents')).toBeTruthy();
  });

  it('shows source path', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('C:\\Users\\me\\Documents')).toBeTruthy();
  });

  it('shows frequency type', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('Daily')).toBeTruthy();
  });

  it('shows Run Now button', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('Run Now')).toBeTruthy();
  });

  it('shows back navigation link', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText(/Back to Backup Jobs/)).toBeTruthy();
  });

  it('shows run history section', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('Run History')).toBeTruthy();
  });

  it('shows location name', () => {
    render(
      <BackupDetail
        job={mockJob}
        locations={mockLocations}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    );
    expect(screen.getByText('SSD Backup')).toBeTruthy();
  });
});
