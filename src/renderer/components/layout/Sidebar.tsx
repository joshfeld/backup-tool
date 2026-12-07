import { useState } from 'react';
import { useUIStore } from '../../stores/ui.store';
import { useProblemStore } from '../../stores/problem.store';
import { useUpdateStatus, mainProcessErrorMessage } from '../../hooks/useUpdateStatus';
import type { AppView } from '../../../shared/types';

const navItems: { view: AppView; label: string; icon: string }[] = [
  { view: 'dashboard', label: 'Dashboard', icon: '📊' },
  { view: 'locations', label: 'Locations', icon: '📁' },
  { view: 'backups', label: 'Backups', icon: '💾' },
  { view: 'settings', label: 'Settings', icon: '⚙️' },
];

export function Sidebar() {
  const { activeView, setActiveView } = useUIStore();
  const problemCount = useProblemStore((state) => state.problems.length);

  return (
    <aside className="w-56 bg-gray-900 text-white flex flex-col">
      <div className="p-4 border-b border-gray-700">
        <h1 className="text-lg font-bold">Backup Tool</h1>
      </div>
      <nav className="flex-1 p-2">
        {navItems.map((item) => (
          <button
            key={item.view}
            onClick={() => setActiveView(item.view)}
            className={`w-full text-left px-3 py-2 rounded-md mb-1 flex items-center gap-2 text-sm transition-colors ${
              activeView === item.view
                ? 'bg-gray-700 text-white'
                : 'text-gray-400 hover:bg-gray-800 hover:text-white'
            }`}
          >
            <span>{item.icon}</span>
            <span>{item.label}</span>
            {item.view === 'dashboard' && problemCount > 0 && (
              <span
                className="ml-auto min-w-5 px-1.5 rounded-full bg-red-600 text-white text-xs text-center"
                title={problemCount === 1 ? '1 backup needs attention' : `${problemCount} backups need attention`}
              >
                {problemCount}
              </span>
            )}
          </button>
        ))}
      </nav>
      <UpdateReady />
    </aside>
  );
}

/** Offers a restart once a new version has been downloaded. */
function UpdateReady() {
  const [status] = useUpdateStatus();
  const [error, setError] = useState<string | null>(null);
  if (status?.state !== 'ready') return null;

  const install = async () => {
    setError(null);
    try {
      await window.electronAPI.updates.install();
    } catch (err) {
      setError(mainProcessErrorMessage(err));
    }
  };

  return (
    <div className="p-3 border-t border-gray-700">
      <p className="text-xs text-gray-400 mb-2">
        {status.readyVersion ? `Version ${status.readyVersion}` : 'A new version'} is ready.
      </p>
      <button
        onClick={install}
        className="w-full px-3 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700"
      >
        Restart to update
      </button>
      {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
    </div>
  );
}
