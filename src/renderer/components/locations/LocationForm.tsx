import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { BackupLocation } from '../../../shared/types';

interface LocationFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: { name: string; path: string }) => Promise<void>;
  editingLocation?: BackupLocation | null;
}

export function LocationForm({ open, onOpenChange, onSubmit, editingLocation }: LocationFormProps) {
  const [name, setName] = useState(editingLocation?.name ?? '');
  const [path, setPath] = useState(editingLocation?.path ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isEditing = !!editingLocation;

  const handleBrowse = async () => {
    const selected = await window.electronAPI.locations.browse();
    if (selected) {
      setPath(selected);
      if (!name) {
        // Auto-fill name from folder name
        const parts = selected.replace(/\\/g, '/').split('/');
        setName(parts[parts.length - 1] || parts[parts.length - 2] || 'Backup');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    if (!path.trim()) {
      setError('Path is required');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), path: path.trim() });
      setName('');
      setPath('');
      onOpenChange(false);
    } catch (err: any) {
      setError(err.message || 'Failed to save location');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => {
      if (!isOpen) {
        setName(editingLocation?.name ?? '');
        setPath(editingLocation?.path ?? '');
        setError(null);
      }
      onOpenChange(isOpen);
    }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-lg p-6 w-full max-w-md shadow-xl">
          <Dialog.Title className="text-lg font-semibold text-gray-900">
            {isEditing ? 'Edit Location' : 'Add Backup Location'}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-gray-500">
            {isEditing
              ? 'Update the backup location details.'
              : 'Choose a folder where backups will be stored.'}
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label htmlFor="loc-name" className="block text-sm font-medium text-gray-700">
                Name
              </label>
              <input
                id="loc-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. External SSD"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                maxLength={255}
              />
            </div>

            <div>
              <label htmlFor="loc-path" className="block text-sm font-medium text-gray-700">
                Path
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="loc-path"
                  type="text"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="E:\Backups"
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  readOnly
                />
                <button
                  type="button"
                  onClick={handleBrowse}
                  className="px-3 py-2 text-sm bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200"
                >
                  Browse
                </button>
              </div>
            </div>

            {error && (
              <p className="text-sm text-red-600">{error}</p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="px-4 py-2 text-sm rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Location'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
