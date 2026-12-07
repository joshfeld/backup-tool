import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Settings } from '../../src/renderer/components/settings/Settings';

const saved = { closeToTray: true, startOnBoot: false, logRetentionDays: 30, autoUpdate: true };
const updateStatus = (changes: object = {}) => ({
  state: 'idle', currentVersion: '1.0.0', readyVersion: null, lastChecked: null, error: null, ...changes,
});
let update: ReturnType<typeof vi.fn>;
let updates: Record<string, ReturnType<typeof vi.fn>>;
let notifyUpdateChange: (status: object) => void;

beforeEach(() => {
  update = vi.fn(async (changes: object) => ({ ...saved, ...changes }));
  updates = {
    status: vi.fn().mockResolvedValue(updateStatus()),
    check: vi.fn().mockResolvedValue(updateStatus({ state: 'checking' })),
    install: vi.fn().mockResolvedValue(undefined),
    onChange: vi.fn((callback) => {
      notifyUpdateChange = callback;
      return () => {};
    }),
  };
  (window as any).electronAPI = {
    settings: { get: vi.fn().mockResolvedValue(saved), update },
    updates,
  };
});

const retentionBox = async () => (await screen.findByRole('spinbutton')) as HTMLInputElement;

describe('Settings', () => {
  it('saves the retention days once, when editing finishes', async () => {
    render(<Settings />);
    const box = await retentionBox();

    fireEvent.change(box, { target: { value: '1' } });
    fireEvent.change(box, { target: { value: '14' } });
    expect(update).not.toHaveBeenCalled();

    fireEvent.blur(box);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith({ logRetentionDays: 14 });
  });

  it.each(['0', '366', '', '2.5'])('restores the saved value instead of saving %j', async (value) => {
    render(<Settings />);
    const box = await retentionBox();
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
    expect(box.value).toBe('30');
    expect(update).not.toHaveBeenCalled();
  });

  it('saves the start on boot checkbox right away', async () => {
    render(<Settings />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /sign in to Windows/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ startOnBoot: true }));
  });

  it('shows an error when saving fails', async () => {
    update.mockRejectedValueOnce(new Error('disk full'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Settings />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /tray on close/ }));
    expect(await screen.findByText(/Could not save the setting/)).toBeTruthy();
  });

  describe('updates', () => {
    it('shows the version and checks when asked', async () => {
      render(<Settings />);
      expect(await screen.findByText('Version 1.0.0')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
      expect(await screen.findByText('Checking for updates...')).toBeTruthy();
      expect(updates.check).toHaveBeenCalledTimes(1);
      expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('offers a restart once a version has downloaded, and explains a refusal', async () => {
      updates.install.mockRejectedValueOnce(
        new Error("Error invoking remote method 'update:install': Error: A backup is running. Restart when it has finished.")
      );
      render(<Settings />);
      await screen.findByText('Version 1.0.0');
      act(() => notifyUpdateChange(updateStatus({ state: 'ready', readyVersion: '1.1.0' })));

      expect(await screen.findByText(/Version 1.1.0 has been downloaded/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
      expect(await screen.findByText('A backup is running. Restart when it has finished.')).toBeTruthy();
      expect(updates.install).toHaveBeenCalledTimes(1);
    });

    it('cannot check in a copy that was not installed', async () => {
      updates.status.mockResolvedValue(updateStatus({ state: 'unsupported' }));
      render(<Settings />);
      expect(await screen.findByText(/Only the app installed with the installer/)).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('saves the automatic check setting', async () => {
      render(<Settings />);
      fireEvent.click(await screen.findByRole('checkbox', { name: /Check for updates automatically/ }));
      await waitFor(() => expect(update).toHaveBeenCalledWith({ autoUpdate: false }));
    });
  });
});
