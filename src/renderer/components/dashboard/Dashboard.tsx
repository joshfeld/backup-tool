import { useEffect } from 'react';
import { useLocationStore } from '../../stores/location.store';
import { useBackupStore } from '../../stores/backup.store';
import { Header } from '../layout/Header';

export function Dashboard() {
  const { locations, fetchLocations } = useLocationStore();
  const { jobs, fetchJobs } = useBackupStore();

  useEffect(() => {
    fetchLocations();
    fetchJobs();
  }, [fetchLocations, fetchJobs]);

  const activeLocations = locations.filter((l) => l.isActive).length;
  const activeJobs = jobs.filter((j) => j.isActive).length;
  const nextScheduled = jobs
    .filter((j) => j.nextRunAt && j.isActive)
    .sort((a, b) => (a.nextRunAt! > b.nextRunAt! ? 1 : -1))[0];

  return (
    <div>
      <Header title="Dashboard" />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
          <p className="text-sm text-gray-500">Backup Locations</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{activeLocations}</p>
          <p className="text-xs text-gray-400 mt-1">{locations.length} total</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
          <p className="text-sm text-gray-500">Backup Jobs</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{activeJobs}</p>
          <p className="text-xs text-gray-400 mt-1">{jobs.length} total</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-5 shadow-sm">
          <p className="text-sm text-gray-500">Next Scheduled</p>
          <p className="text-lg font-bold text-gray-900 mt-1">
            {nextScheduled?.nextRunAt
              ? new Date(nextScheduled.nextRunAt).toLocaleString()
              : 'None'}
          </p>
          {nextScheduled && (
            <p className="text-xs text-gray-400 mt-1">{nextScheduled.name}</p>
          )}
        </div>
      </div>
    </div>
  );
}
