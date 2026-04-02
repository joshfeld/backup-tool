import { useEffect, useState } from 'react';
import { Header } from '../layout/Header';
import type { AppSettings } from '../../../shared/types';

export function Settings() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.electronAPI.settings.get().then(setSettings);
  }, []);

  const updateSetting = async (updates: Partial<AppSettings>) => {
    setSaving(true);
    try {
      const updated = await window.electronAPI.settings.update(updates);
      setSettings(updated);
    } catch (err) {
      console.error('Failed to update settings:', err);
    } finally {
      setSaving(false);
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
                <p className="text-sm text-gray-700">Start on system boot</p>
                <p className="text-xs text-gray-400">
                  Automatically launch Backup Tool when Windows starts.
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
              value={settings.logRetentionDays}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (val >= 1 && val <= 365) {
                  updateSetting({ logRetentionDays: val });
                }
              }}
              disabled={saving}
              className="w-20 px-2 py-1 border border-gray-300 rounded-md text-sm"
            />
            <span className="text-sm text-gray-700">days</span>
          </div>
        </div>
      </div>
    </div>
  );
}
