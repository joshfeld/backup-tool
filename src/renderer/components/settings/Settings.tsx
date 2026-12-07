import { useEffect, useState } from 'react';
import { Header } from '../layout/Header';
import { UpdateSettings } from './UpdateSettings';
import type { AppSettings } from '../../../shared/types';

export function Settings() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Typed value, saved only when complete, so "14" is never briefly saved as "1"
  const [retentionDraft, setRetentionDraft] = useState('');

  useEffect(() => {
    window.electronAPI.settings.get().then((loaded) => {
      setSettings(loaded);
      setRetentionDraft(String(loaded.logRetentionDays));
    });
  }, []);

  const updateSetting = async (updates: Partial<AppSettings>) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await window.electronAPI.settings.update(updates);
      setSettings(updated);
      setRetentionDraft(String(updated.logRetentionDays));
    } catch (err: any) {
      setError('Could not save the setting. Please try again.');
      console.error('Failed to update settings:', err);
    } finally {
      setSaving(false);
    }
  };

  const saveRetention = () => {
    if (!settings) return;
    const days = Number(retentionDraft);
    if (Number.isInteger(days) && days >= 1 && days <= 365) {
      if (days !== settings.logRetentionDays) updateSetting({ logRetentionDays: days });
    } else {
      setRetentionDraft(String(settings.logRetentionDays)); // Undo an invalid entry
    }
  };

  if (!settings) {
    return (
      <div>
        <Header title="Settings" />
        <p className="text-sm text-gray-500">Loading settings...</p>
      </div>
    );
  }

  return (
    <div>
      <Header title="Settings" />

      <div className="space-y-6 max-w-xl">
        {error && (
          <div className="px-3 py-2 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>
        )}

        {/* Close to Tray */}
        <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
          <h3 className="text-sm font-medium text-gray-900 mb-4">Application Behavior</h3>

          <div className="space-y-4">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm text-gray-700">Minimize to tray on close</p>
                <p className="text-xs text-gray-400">
                  When enabled, clicking X minimizes to the system tray instead of quitting.
                  Backups will continue to run in the background.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.closeToTray}
                onChange={(e) => updateSetting({ closeToTray: e.target.checked })}
                disabled={saving}
                className="rounded border-gray-300 h-4 w-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm text-gray-700">Start when you sign in to Windows</p>
                <p className="text-xs text-gray-400">
                  Opens in the system tray, so scheduled backups run without opening the app.
                  Applies to the installed app only.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.startOnBoot}
                onChange={(e) => updateSetting({ startOnBoot: e.target.checked })}
                disabled={saving}
                className="rounded border-gray-300 h-4 w-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm text-gray-700">Notify me when a backup fails</p>
                <p className="text-xs text-gray-400">
                  Shows a Windows notification when a backup fails while the app isn't in front.
                  Failed backups always show on the dashboard and on the tray icon.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnFailure}
                onChange={(e) => updateSetting({ notifyOnFailure: e.target.checked })}
                disabled={saving}
                className="rounded border-gray-300 h-4 w-4"
              />
            </label>
          </div>
        </div>

        {/* Log Retention */}
        <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
          <h3 className="text-sm font-medium text-gray-900 mb-4">Data Management</h3>

          <div className="flex items-center gap-3">
            <label className="text-sm text-gray-700">Keep backup run history for</label>
            <input
              type="number"
              min={1}
              max={365}
              value={retentionDraft}
              onChange={(e) => setRetentionDraft(e.target.value)}
              onBlur={saveRetention}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              disabled={saving}
              className="w-20 px-2 py-1 border border-gray-300 rounded-md text-sm"
            />
            <span className="text-sm text-gray-700">days</span>
          </div>
          <p className="mt-2 text-xs text-gray-400">
            Older runs are removed within an hour of a change, and while the app is running.
          </p>
        </div>

        <UpdateSettings
          autoUpdate={settings.autoUpdate}
          onAutoUpdateChange={(enabled) => updateSetting({ autoUpdate: enabled })}
          saving={saving}
        />
      </div>
    </div>
  );
}
