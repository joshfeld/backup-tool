import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { Dashboard } from '../../src/renderer/components/dashboard/Dashboard';
import { Sidebar } from '../../src/renderer/components/layout/Sidebar';
import { BackupCard } from '../../src/renderer/components/backups/BackupCard';
import { BackupDetail } from '../../src/renderer/components/backups/BackupDetail';
import { useProblemStore } from '../../src/renderer/stores/problem.store';
import { useUIStore } from '../../src/renderer/stores/ui.store';
import type { BackupJob, BackupLocation, BackupProblem } from '../../src/shared/types';

const job = (id: string, name: string): BackupJob => ({
  id, name, sourcePath: 'C:\\Data', sourceType: 'folder', frequencyType: 'daily', frequencyValue: { time: '02:00' },
  isActive: true, lastRunAt: null, nextRunAt: null, locationIds: ['loc-1'], keepRemovedDays: 30,
  excludeFolders: [], excludeFiles: [], createdAt: '', updatedAt: '',
});
const locations: BackupLocation[] = [
  { id: 'loc-1', name: 'Drive A', path: 'E:\\Backups', isActive: true, createdAt: '', updatedAt: '' },
];
const problem = (runId: string, jobId: string, jobName: string): BackupProblem => ({
  runId, jobId, jobName, locationId: 'loc-1', locationName: 'Drive A',
  failedAt: '2026-12-07T10:00:00Z', message: `${jobName} source is missing`,
});

let dismiss: ReturnType<typeof vi.fn>;

beforeEach(() => {
  dismiss = vi.fn().mockResolvedValue(undefined);
  (window as any).electronAPI = {
    locations: { list: vi.fn().mockResolvedValue(locations) },
    backups: { list: vi.fn().mockResolvedValue([job('job-1', 'Documents'), job('job-2', 'Photos')]), runNow: vi.fn() },
    runs: {
      history: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      onProgress: vi.fn(() => () => {}),
      dismiss,
    },
    updates: {
      status: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '1.0.0', readyVersion: null, lastChecked: null, error: null }),
      onChange: vi.fn(() => () => {}),
    },
  };
  useProblemStore.setState({ problems: [] });
  useUIStore.setState({ activeView: 'dashboard', pendingJobId: null });
});

describe('the dashboard', () => {
  it('lists failed backups, opens their job, and dismisses them', async () => {
    useProblemStore.setState({ problems: [problem('run-1', 'job-1', 'Documents'), problem('run-2', 'job-2', 'Photos')] });
    render(<Dashboard />);

    const section = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(section).getByText('2 backups need attention')).toBeTruthy();
    expect(within(section).getByText('Documents source is missing')).toBeTruthy();

    fireEvent.click(within(section).getByRole('button', { name: 'Photos' }));
    expect(useUIStore.getState()).toMatchObject({ activeView: 'backups', pendingJobId: 'job-2' });

    fireEvent.click(within(section).getAllByRole('button', { name: 'Dismiss' })[0]);
    expect(dismiss).toHaveBeenCalledWith('run-1');
  });

  it('says so when nothing failed', async () => {
    render(<Dashboard />);
    expect(await screen.findByText('No failed backups.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
  });
});

describe('the sidebar', () => {
  it('counts failed backups on the dashboard link', () => {
    useProblemStore.setState({ problems: [problem('run-1', 'job-1', 'Documents')] });
    render(<Sidebar />);
    expect(screen.getByTitle('1 backup needs attention').textContent).toBe('1');
  });

  it('shows no count when nothing failed', () => {
    render(<Sidebar />);
    expect(screen.queryByTitle(/need/)).toBeNull();
  });
});

describe('a job', () => {
  it('is marked in the list when its last run failed', () => {
    render(<BackupCard job={job('job-1', 'Documents')} locations={locations} failed onClick={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    expect(screen.getByText('Last run failed')).toBeTruthy();
  });

  it('shows only its own failures on its page', () => {
    useProblemStore.setState({ problems: [problem('run-1', 'job-1', 'Documents'), problem('run-2', 'job-2', 'Photos')] });
    render(<BackupDetail job={job('job-1', 'Documents')} locations={locations} onBack={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    expect(screen.getByText('Documents source is missing')).toBeTruthy();
    expect(screen.queryByText('Photos source is missing')).toBeNull();
    expect(screen.getByText('Backup failed')).toBeTruthy();
  });
});
