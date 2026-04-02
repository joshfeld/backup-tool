import { useEffect, useState } from 'react';
import { useLocationStore } from '../../stores/location.store';
import { LocationCard } from './LocationCard';
import { LocationForm } from './LocationForm';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EmptyState } from '../shared/EmptyState';
import { Header } from '../layout/Header';
import type { BackupLocation } from '../../../shared/types';

export function LocationList() {
  const { locations, loading, error, fetchLocations, createLocation, updateLocation, deleteLocation } =
    useLocationStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<BackupLocation | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  const handleCreate = async (data: { name: string; path: string }) => {
    await createLocation(data);
  };

  const handleEdit = (location: BackupLocation) => {
    setEditingLocation(location);
    setFormOpen(true);
  };

  const handleUpdate = async (data: { name: string; path: string }) => {
    if (!editingLocation) return;
    await updateLocation(editingLocation.id, data);
    setEditingLocation(null);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleteError(null);
    try {
      await deleteLocation(deleteId);
      setDeleteId(null);
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to delete location');
    }
  };

  const handleToggleActive = async (id: string, isActive: boolean) => {
    await updateLocation(id, { isActive });
  };

  return (
    <div>
      <Header
        title="Backup Locations"
        action={
          <button
            onClick={() => {
              setEditingLocation(null);
              setFormOpen(true);
            }}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
          >
            Add Location
          </button>
        }
      />

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Loading locations...</p>
      ) : locations.length === 0 ? (
        <EmptyState
          title="No backup locations"
          description="Add a backup location to get started. This is where your backups will be stored."
          action={
            <button
              onClick={() => setFormOpen(true)}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
            >
              Add Location
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {locations.map((location) => (
            <LocationCard
              key={location.id}
              location={location}
              onEdit={handleEdit}
              onDelete={setDeleteId}
              onToggleActive={handleToggleActive}
            />
          ))}
        </div>
      )}

      <LocationForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingLocation(null);
        }}
        onSubmit={editingLocation ? handleUpdate : handleCreate}
        editingLocation={editingLocation}
      />

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteId(null);
            setDeleteError(null);
          }
        }}
        title="Delete Location"
        description={
          deleteError
            ? `Error: ${deleteError}. This location may be in use by backup jobs.`
            : 'Are you sure you want to delete this backup location? This will not delete any backed-up files.'
        }
        confirmLabel="Delete"
        onConfirm={handleDelete}
        destructive
      />
    </div>
  );
}
