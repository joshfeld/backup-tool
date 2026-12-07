import { useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { useUIStore } from '../../stores/ui.store';
import { useProblemStore } from '../../stores/problem.store';
import { LocationList } from '../locations/LocationList';
import { Dashboard } from '../dashboard/Dashboard';
import { BackupList } from '../backups/BackupList';
import { Settings } from '../settings/Settings';

export function Shell() {
  const { activeView, openJob } = useUIStore();
  const { fetchProblems, setProblems } = useProblemStore();

  // Keep what needs attention current, and open the job a notification was about
  useEffect(() => {
    fetchProblems();
    const stopProblems = window.electronAPI.runs.onProblemsChanged(setProblems);
    const stopOpenJob = window.electronAPI.ui.onOpenJob(openJob);
    return () => {
      stopProblems();
      stopOpenJob();
    };
  }, [fetchProblems, setProblems, openJob]);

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
