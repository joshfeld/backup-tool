import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Settings } from '../../src/renderer/components/settings/Settings';

const saved = { closeToTray: true, startOnBoot: false, logRetentionDays: 30 };
let update: ReturnType<typeof vi.fn>;

beforeEach(() => {
  update = vi.fn(async (changes: object) => ({ ...saved, ...changes }));
  (window as any).electronAPI = {
    settings: { get: vi.fn().mockResolvedValue(saved), update },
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
});
