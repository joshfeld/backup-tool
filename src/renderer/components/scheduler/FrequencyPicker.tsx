import { FREQUENCY_LABELS, DAY_LABELS } from '../../lib/constants';
import type { FrequencyType, FrequencyValue } from '../../../shared/types';

interface FrequencyPickerProps {
  frequencyType: FrequencyType;
  frequencyValue: FrequencyValue | null;
  onFrequencyTypeChange: (type: FrequencyType) => void;
  onFrequencyValueChange: (value: FrequencyValue | null) => void;
}

const frequencyTypes: FrequencyType[] = ['manual', 'interval', 'daily', 'weekly', 'monthly', 'cron'];

export function FrequencyPicker({
  frequencyType,
  frequencyValue,
  onFrequencyTypeChange,
  onFrequencyValueChange,
}: FrequencyPickerProps) {
  const handleTypeChange = (type: FrequencyType) => {
    onFrequencyTypeChange(type);
    if (type === 'manual') {
      onFrequencyValueChange(null);
    } else if (type === 'interval') {
      onFrequencyValueChange({ hours: 4 });
    } else if (type === 'daily') {
      onFrequencyValueChange({ time: '02:00' });
    } else if (type === 'weekly') {
      onFrequencyValueChange({ day: 'monday', time: '02:00' });
    } else if (type === 'monthly') {
      onFrequencyValueChange({ dayOfMonth: 1, time: '02:00' });
    } else if (type === 'cron') {
      onFrequencyValueChange({ expression: '0 2 * * *' });
    }
  };

  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-2">Backup Frequency</label>

      {/* Type selector */}
      <div className="flex flex-wrap gap-2 mb-3">
        {frequencyTypes.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => handleTypeChange(type)}
            className={`px-3 py-1.5 text-xs rounded-md border ${
              frequencyType === type
                ? 'bg-blue-50 border-blue-300 text-blue-700'
                : 'border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {FREQUENCY_LABELS[type]}
          </button>
        ))}
      </div>

      {/* Value inputs based on type */}
      {frequencyType === 'interval' && (
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-600">Every</span>
            <input
              type="number"
              min={1}
              max={8760}
              value={frequencyValue?.hours ?? 4}
              onChange={(e) => onFrequencyValueChange({ hours: parseInt(e.target.value) || 1 })}
              className="w-20 px-2 py-1 border border-gray-300 rounded-md text-sm"
            />
            <span className="text-sm text-gray-600">hours</span>
          </div>
          <p className="mt-1 text-xs text-gray-400">
            Runs at midnight and every so many hours after it, starting again each midnight.
            1, 2, 3, 4, 6, 8 or 12 hours gives even gaps; 24 or more runs once a day.
          </p>
        </div>
      )}

      {frequencyType === 'daily' && (
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-600">At</span>
          <input
            type="time"
            value={frequencyValue?.time ?? '02:00'}
            onChange={(e) => onFrequencyValueChange({ time: e.target.value })}
            className="px-2 py-1 border border-gray-300 rounded-md text-sm"
          />
        </div>
      )}

      {frequencyType === 'weekly' && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-gray-600">Every</span>
          <select
            value={frequencyValue?.day ?? 'monday'}
            onChange={(e) => onFrequencyValueChange({ ...frequencyValue, day: e.target.value })}
            className="px-2 py-1 border border-gray-300 rounded-md text-sm"
          >
            {Object.entries(DAY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <span className="text-sm text-gray-600">at</span>
          <input
            type="time"
            value={frequencyValue?.time ?? '02:00'}
            onChange={(e) => onFrequencyValueChange({ ...frequencyValue, time: e.target.value })}
            className="px-2 py-1 border border-gray-300 rounded-md text-sm"
          />
        </div>
      )}

      {frequencyType === 'monthly' && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-gray-600">Day</span>
          <input
            type="number"
            min={1}
            max={31}
            value={frequencyValue?.dayOfMonth ?? 1}
            onChange={(e) => onFrequencyValueChange({ ...frequencyValue, dayOfMonth: parseInt(e.target.value) || 1 })}
            className="w-16 px-2 py-1 border border-gray-300 rounded-md text-sm"
          />
          <span className="text-sm text-gray-600">at</span>
          <input
            type="time"
            value={frequencyValue?.time ?? '02:00'}
            onChange={(e) => onFrequencyValueChange({ ...frequencyValue, time: e.target.value })}
            className="px-2 py-1 border border-gray-300 rounded-md text-sm"
          />
          {(frequencyValue?.dayOfMonth ?? 1) > 28 && (
            <p className="w-full text-xs text-gray-400">Months without this day are skipped.</p>
          )}
        </div>
      )}

      {frequencyType === 'cron' && (
        <div>
          <input
            type="text"
            value={frequencyValue?.expression ?? '0 2 * * *'}
            onChange={(e) => onFrequencyValueChange({ expression: e.target.value })}
            placeholder="0 2 * * *"
            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm font-mono"
          />
          <p className="mt-1 text-xs text-gray-400">Standard cron expression (min hour dayOfMonth month dayOfWeek)</p>
        </div>
      )}
    </div>
  );
}
