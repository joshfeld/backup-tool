import { useState, useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useBackupStore } from '../../stores/backup.store';
import { FrequencyPicker } from '../scheduler/FrequencyPicker';
import { getJobNameError, suggestJobName } from '../../../shared/job-name';
import { DEFAULT_KEEP_REMOVED_DAYS, KEPT_FILES_DIR } from '../../../shared/destination';
import { getExclusionsError, SUGGESTED_FILES, SUGGESTED_FOLDERS } from '../../../shared/exclusions';
import { ExclusionList } from './ExclusionList';
import type { BackupJob, BackupLocation, SourceType, FrequencyType, FrequencyValue } from '../../../shared/types';

interface BackupFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingJob?: BackupJob | null;
  locations: BackupLocation[];
}

export function BackupForm({ open, onOpenChange, editingJob, locations }: BackupFormProps) {
  const { createJob, updateJob } = useBackupStore();
  const isEditing = !!editingJob;

  const [name, setName] = useState('');
  const [sourcePath, setSourcePath] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('folder');
  const [frequencyType, setFrequencyType] = useState<FrequencyType>('manual');
  const [frequencyValue, setFrequencyValue] = useState<FrequencyValue | null>(null);
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);
  const [keepRemoved, setKeepRemoved] = useState(true);
  const [keepDays, setKeepDays] = useState(String(DEFAULT_KEEP_REMOVED_DAYS));
  const [excludeFolders, setExcludeFolders] = useState<string[]>([]);
  const [excludeFiles, setExcludeFiles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (editingJob) {
      setName(editingJob.name);
      setSourcePath(editingJob.sourcePath);
      setSourceType(editingJob.sourceType);
      setFrequencyType(editingJob.frequencyType);
      setFrequencyValue(editingJob.frequencyValue);
      setSelectedLocationIds(editingJob.locationIds);
      setKeepRemoved(editingJob.keepRemovedDays > 0);
      setKeepDays(String(editingJob.keepRemovedDays > 0 ? editingJob.keepRemovedDays : DEFAULT_KEEP_REMOVED_DAYS));
      setExcludeFolders(editingJob.excludeFolders ?? []);
      setExcludeFiles(editingJob.excludeFiles ?? []);
    } else {
      setName('');
      setSourcePath('');
      setSourceType('folder');
      setFrequencyType('manual');
      setFrequencyValue(null);
      setSelectedLocationIds([]);
      setKeepRemoved(true);
      setKeepDays(String(DEFAULT_KEEP_REMOVED_DAYS));
      setExcludeFolders([]);
      setExcludeFiles([]);
    }
    setError(null);
  }, [editingJob, open]);

  const handleBrowseSource = async () => {
    const selected = await window.electronAPI.source.browse(sourceType);
    if (selected) {
      setSourcePath(selected);
      if (!name) {
        setName(suggestJobName(selected));
      }
    }
  };

  const toggleLocation = (id: string) => {
    setSelectedLocationIds((prev) =>
      prev.includes(id) ? prev.filter((l) => l !== id) : [...prev, id]
    );
  };

  const toggleAll = () => {
    const activeIds = locations.filter((l) => l.isActive).map((l) => l.id);
    if (selectedLocationIds.length === activeIds.length) {
      setSelectedLocationIds([]);
    } else {
      setSelectedLocationIds(activeIds);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const nameError = getJobNameError(name.trim());
    if (nameError) { setError(nameError); return; }
    if (!sourcePath.trim()) { setError('Source path is required'); return; }
    if (selectedLocationIds.length === 0) { setError('Select at least one backup location'); return; }
    const days = Number(keepDays);
    if (sourceType === 'folder' && keepRemoved && !(Number.isInteger(days) && days >= 1 && days <= 3650)) {
      setError('Keep removed files for 1 to 3650 days');
      return;
    }
    // File jobs never delete anything, so they keep the default
    const keepRemovedDays = sourceType === 'folder' ? (keepRemoved ? days : 0) : undefined;
    // File jobs copy their one file, so they skip nothing
    const exclusions = sourceType === 'folder' ? { excludeFolders, excludeFiles } : {};
    if (sourceType === 'folder') {
      const exclusionsError = getExclusionsError({ folders: excludeFolders, files: excludeFiles }, sourcePath.trim());
      if (exclusionsError) { setError(exclusionsError); return; }
    }

    setSubmitting(true);
    try {
      if (isEditing) {
        await updateJob(editingJob.id, {
          name: name.trim(),
          frequencyType,
          frequencyValue,
          locationIds: selectedLocationIds,
          keepRemovedDays,
          ...exclusions,
        });
      } else {
        await createJob({
          name: name.trim(),
          sourcePath: sourcePath.trim(),
          sourceType,
          frequencyType,
          frequencyValue,
          locationIds: selectedLocationIds,
          keepRemovedDays,
          ...exclusions,
        });
      }
      onOpenChange(false);
    } catch (err: any) {
      setError(err.message || 'Failed to save backup job');
    } finally {
      setSubmitting(false);
    }
  };

  const activeLocations = locations.filter((l) => l.isActive);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-lg p-6 w-full max-w-lg shadow-xl max-h-[85vh] overflow-y-auto">
          <Dialog.Title className="text-lg font-semibold text-gray-900">
            {isEditing ? 'Edit Backup Job' : 'Create Backup Job'}
          </Dialog.Title>

          {/* noValidate: handleSubmit checks everything and explains problems in the form */}
          <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-5">
            {/* Name */}
            <div>
              <label htmlFor="job-name" className="block text-sm font-medium text-gray-700">Name</label>
              <input
                id="job-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Daily Documents"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                maxLength={255}
              />
            </div>

            {/* Source */}
            <div>
              <label className="block text-sm font-medium text-gray-700">Source</label>
              <div className="mt-1 flex gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => setSourceType('folder')}
                  className={`px-3 py-1.5 text-xs rounded-md border ${
                    sourceType === 'folder' ? 'bg-blue-50 border-blue-300 text-blue-700' : 'border-gray-300 text-gray-600'
                  }`}
                  disabled={isEditing}
                >
                  Folder
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType('file')}
                  className={`px-3 py-1.5 text-xs rounded-md border ${
                    sourceType === 'file' ? 'bg-blue-50 border-blue-300 text-blue-700' : 'border-gray-300 text-gray-600'
                  }`}
                  disabled={isEditing}
                >
                  File
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={sourcePath}
                  onChange={(e) => setSourcePath(e.target.value)}
                  placeholder={`Select or type a path (e.g. \\\\wsl$\\Ubuntu\\home\\...)`}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm"
                  disabled={isEditing}
                />
                <button
                  type="button"
                  onClick={handleBrowseSource}
                  className="px-3 py-2 text-sm bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200"
                  disabled={isEditing}
                >
                  Browse
                </button>
              </div>
            </div>

            {/* Destination Locations */}
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-gray-700">Backup Locations</label>
                {activeLocations.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="text-xs text-blue-600 hover:text-blue-700"
                  >
                    {selectedLocationIds.length === activeLocations.length ? 'Deselect All' : 'Select All'}
                  </button>
                )}
              </div>
              {activeLocations.length === 0 ? (
                <p className="mt-1 text-sm text-gray-400">No active locations. Add one in the Locations tab.</p>
              ) : (
                <div className="mt-1 space-y-2 max-h-40 overflow-y-auto">
                  {activeLocations.map((loc) => (
                    <label key={loc.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-gray-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedLocationIds.includes(loc.id)}
                        onChange={() => toggleLocation(loc.id)}
                        className="rounded border-gray-300"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900">{loc.name}</p>
                        <p className="text-xs text-gray-400 truncate font-mono">{loc.path}</p>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Frequency */}
            <FrequencyPicker
              frequencyType={frequencyType}
              frequencyValue={frequencyValue}
              onFrequencyTypeChange={setFrequencyType}
              onFrequencyValueChange={setFrequencyValue}
            />

            {/* What a folder job skips */}
            {sourceType === 'folder' && (
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium text-gray-700">Skip</legend>
                <ExclusionList
                  id="exclude-folders"
                  label="Folders"
                  kind="folder"
                  values={excludeFolders}
                  onChange={setExcludeFolders}
                  suggestions={SUGGESTED_FOLDERS}
                  placeholder="Name, e.g. node_modules, or a full path"
                  sourcePath={sourcePath}
                />
                <ExclusionList
                  id="exclude-files"
                  label="Files"
                  kind="file"
                  values={excludeFiles}
                  onChange={setExcludeFiles}
                  suggestions={SUGGESTED_FILES}
                  placeholder="Name or pattern, e.g. *.tmp"
                  sourcePath={sourcePath}
                />
                <p className="text-xs text-gray-400">
                  Use * and ? as wildcards. A name skips every folder or file with that name, anywhere in the source.
                  Copies already in the backup stay there; delete them from the backup folder if you don't need them.
                </p>
              </fieldset>
            )}

            {/* Deletion protection, for folder jobs, whose mirror deletes and replaces files */}
            {sourceType === 'folder' && (
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    id="keep-removed"
                    type="checkbox"
                    checked={keepRemoved}
                    onChange={(e) => setKeepRemoved(e.target.checked)}
                    className="rounded border-gray-300"
                  />
                  <label htmlFor="keep-removed" className="text-sm font-medium text-gray-700">
                    Keep files this backup deletes or replaces
                  </label>
                  {keepRemoved && (
                    <>
                      <label htmlFor="keep-days" className="text-sm text-gray-700">for</label>
                      <input
                        id="keep-days"
                        type="number"
                        min={1}
                        max={3650}
                        value={keepDays}
                        onChange={(e) => setKeepDays(e.target.value)}
                        className="w-20 px-2 py-1 border border-gray-300 rounded-md text-sm"
                      />
                      <span className="text-sm text-gray-700">days</span>
                    </>
                  )}
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  {keepRemoved
                    ? `When files are deleted or changed in the source, their old copies in the backup are moved to a ${KEPT_FILES_DIR} folder inside it instead of being lost, so you can get them back. They use extra space until they're deleted.`
                    : 'Files deleted from the source are deleted from the backup, and changed files are overwritten, on the next run.'}
                </p>
              </div>
            )}

            {error && (
              <p className="text-sm text-red-600">{error}</p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Dialog.Close asChild>
                <button type="button" className="px-4 py-2 text-sm rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Backup'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
