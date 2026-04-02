import { useState } from 'react';
import type { BackupLocation } from '../../../shared/types';

interface LocationCardProps {
  location: BackupLocation;
  onEdit: (location: BackupLocation) => void;
  onDelete: (id: string) => void;
  onToggleActive: (id: string, isActive: boolean) => void;
}

export function LocationCard({ location, onEdit, onDelete, onToggleActive }: LocationCardProps) {
  const [showActions, setShowActions] = useState(false);

  return (
    <div
      className={`border rounded-lg p-4 bg-white shadow-sm transition-colors ${
        location.isActive ? 'border-gray-200' : 'border-gray-200 opacity-60'
      }`}
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-gray-900 truncate">{location.name}</h3>
            {!location.isActive && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-600">
                Inactive
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500 truncate font-mono">{location.path}</p>
        </div>

        {showActions && (
          <div className="flex items-center gap-1 ml-2">
            <button
              onClick={() => onToggleActive(location.id, !location.isActive)}
              className="p-1 text-xs text-gray-500 hover:text-gray-700 rounded hover:bg-gray-100"
              title={location.isActive ? 'Deactivate' : 'Activate'}
            >
              {location.isActive ? 'Disable' : 'Enable'}
            </button>
            <button
              onClick={() => onEdit(location)}
              className="p-1 text-xs text-blue-600 hover:text-blue-700 rounded hover:bg-blue-50"
            >
              Edit
            </button>
            <button
              onClick={() => onDelete(location.id)}
              className="p-1 text-xs text-red-600 hover:text-red-700 rounded hover:bg-red-50"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
