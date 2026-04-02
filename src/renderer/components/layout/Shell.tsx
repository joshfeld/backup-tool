import { Sidebar } from './Sidebar';
import { useUIStore } from '../../stores/ui.store';
import { LocationList } from '../locations/LocationList';
import { Dashboard } from '../dashboard/Dashboard';
import { BackupList } from '../backups/BackupList';
import { Settings } from '../settings/Settings';

export function Shell() {
  const { activeView } = useUIStore();

  return (
    <div className="flex h-screen bg-gray-50">
      <Sidebar />
      <main className="flex-1 overflow-y-auto p-6">
        {activeView === 'dashboard' && <Dashboard />}
        {activeView === 'locations' && <LocationList />}
        {activeView === 'backups' && <BackupList />}
        {activeView === 'settings' && <Settings />}
      </main>
    </div>
  );
}
