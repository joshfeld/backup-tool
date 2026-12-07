import { useState } from 'react';
import { useUpdateStatus, mainProcessErrorMessage } from '../../hooks/useUpdateStatus';
import type { UpdateStatus } from '../../../shared/types';

interface Props {
  autoUpdate: boolean;
  onAutoUpdateChange: (enabled: boolean) => void;
  saving: boolean;
}

function describe(status: UpdateStatus): string {
  const checked = status.lastChecked ? ` Last checked ${new Date(status.lastChecked).toLocaleString()}.` : '';
  switch (status.state) {
    case 'unsupported':
      return 'Only the app installed with the installer can update itself.';
    case 'idle':
      return 'Not checked yet.';
    case 'checking':
      return 'Checking for updates...';
    case 'downloading':
      return 'Downloading a new version...';
    case 'up-to-date':
      return `You have the latest version.${checked}`;
    case 'ready':
      return `${status.readyVersion ? `Version ${status.readyVersion}` : 'A new version'} has been downloaded. ` +
        'It is used the next time the app starts, or restart now.';
    case 'error':
      return `${status.error ?? 'Could not check for updates.'}${checked}`;
  }
}

export function UpdateSettings({ autoUpdate, onAutoUpdateChange, saving }: Props) {
  const [status, setStatus] = useUpdateStatus();
  const [installError, setInstallError] = useState<string | null>(null);

  if (!status) return null;

  const busy = status.state === 'checking' || status.state === 'downloading';
  const unsupported = status.state === 'unsupported';

  const check = async () => {
    setInstallError(null);
    setStatus(await window.electronAPI.updates.check());
  };

  const install = async () => {
    setInstallError(null);
    try {
      await window.electronAPI.updates.install();
    } catch (err) {
      setInstallError(mainProcessErrorMessage(err));
    }
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
      <h3 className="text-sm font-medium text-gray-900 mb-4">Updates</h3>

      <div className="space-y-4">
        <div>
          <p className="text-sm text-gray-700">Version {status.currentVersion}</p>
          <p className={`text-xs ${status.state === 'error' ? 'text-red-600' : 'text-gray-400'}`} data-testid="update-status">
            {describe(status)}
          </p>
          {installError && <p className="text-xs text-red-600 mt-1">{installError}</p>}
        </div>

        <div className="flex gap-2">
          {status.state === 'ready' ? (
            <button
              onClick={install}
              className="px-4 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700"
            >
              Restart now
            </button>
          ) : (
            <button
              onClick={check}
              disabled={unsupported || busy}
              className="px-4 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
            >
              Check for updates
            </button>
          )}
        </div>

        <label className="flex items-center justify-between cursor-pointer">
          <div>
            <p className="text-sm text-gray-700">Check for updates automatically</p>
            <p className="text-xs text-gray-400">
              Checks every few hours and downloads new versions in the background.
              They're used the next time the app starts.
            </p>
          </div>
          <input
            type="checkbox"
            checked={autoUpdate}
            onChange={(e) => onAutoUpdateChange(e.target.checked)}
            disabled={saving}
            className="rounded border-gray-300 h-4 w-4"
          />
        </label>
      </div>
    </div>
  );
}
