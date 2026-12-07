import { useEffect, useState } from 'react';
import type { UpdateStatus } from '../../shared/types';

/** The app's update status, kept current as checks and downloads progress. */
export function useUpdateStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);

  useEffect(() => {
    let active = true;
    window.electronAPI.updates.status().then((loaded) => {
      if (active) setStatus(loaded);
    });
    const stopListening = window.electronAPI.updates.onChange(setStatus);
    return () => {
      active = false;
      stopListening();
    };
  }, []);

  return [status, setStatus] as const;
}

/** An error's message without the prefix Electron adds to errors from the main process. */
export function mainProcessErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
}
