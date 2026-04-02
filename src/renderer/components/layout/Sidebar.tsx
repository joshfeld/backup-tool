import { useUIStore } from '../../stores/ui.store';
import type { AppView } from '../../../shared/types';

const navItems: { view: AppView; label: string; icon: string }[] = [
  { view: 'dashboard', label: 'Dashboard', icon: '📊' },
  { view: 'locations', label: 'Locations', icon: '📁' },
  { view: 'backups', label: 'Backups', icon: '💾' },
  { view: 'settings', label: 'Settings', icon: '⚙️' },
];

export function Sidebar() {
  const { activeView, setActiveView } = useUIStore();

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
          </button>
        ))}
      </nav>
    </aside>
  );
}
