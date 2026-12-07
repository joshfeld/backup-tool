import { useState } from 'react';
import { getExclusionError, MAX_EXCLUSIONS, type ExclusionKind } from '../../../shared/exclusions';

interface ExclusionListProps {
  id: string;
  label: string;
  kind: ExclusionKind;
  values: string[];
  onChange: (values: string[]) => void;
  suggestions: string[];
  placeholder: string;
  /** Full paths must be inside it */
  sourcePath: string;
}

/** Names or patterns to skip, each removable, with suggestions to add in one click. */
export function ExclusionList({ id, label, kind, values, onChange, suggestions, placeholder, sourcePath }: ExclusionListProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const has = (value: string) => values.some((v) => v.toLowerCase() === value.toLowerCase());

  const add = (raw: string) => {
    const value = raw.trim().replace(/\//g, '\\');
    const problem = getExclusionError(value, kind, sourcePath.trim() || undefined);
    if (problem) { setError(problem); return; }
    if (values.length >= MAX_EXCLUSIONS) { setError(`Skip at most ${MAX_EXCLUSIONS}`); return; }
    if (!has(value)) onChange([...values, value]);
    setDraft('');
    setError(null);
  };

  const unused = suggestions.filter((s) => !has(s));

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-gray-600">{label}</label>
      {values.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-1" aria-label={`Skipped ${label.toLowerCase()}`}>
          {values.map((value) => (
            <li key={value} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded bg-gray-100 text-xs font-mono text-gray-700">
              {value}
              <button
                type="button"
                onClick={() => onChange(values.filter((v) => v !== value))}
                aria-label={`Stop skipping ${value}`}
                className="px-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200"
              >
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          type="text"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setError(null); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (draft.trim()) add(draft); }
          }}
          placeholder={placeholder}
          className="flex-1 px-2 py-1 border border-gray-300 rounded-md text-sm font-mono"
        />
        <button
          type="button"
          onClick={() => add(draft)}
          disabled={!draft.trim()}
          className="px-3 py-1 text-xs bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200 disabled:opacity-50"
        >
          Add
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      {unused.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span className="text-xs text-gray-400">Common:</span>
          {unused.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="px-1.5 py-0.5 text-xs font-mono text-blue-600 rounded hover:bg-blue-50"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
