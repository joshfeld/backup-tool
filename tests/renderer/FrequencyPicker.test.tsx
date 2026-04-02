import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FrequencyPicker } from '../../src/renderer/components/scheduler/FrequencyPicker';

describe('FrequencyPicker', () => {
  const defaultProps = {
    frequencyType: 'manual' as const,
    frequencyValue: null,
    onFrequencyTypeChange: vi.fn(),
    onFrequencyValueChange: vi.fn(),
  };

  it('renders all frequency type buttons', () => {
    render(<FrequencyPicker {...defaultProps} />);
    expect(screen.getByText('Manual')).toBeTruthy();
    expect(screen.getByText('Every N Hours')).toBeTruthy();
    expect(screen.getByText('Daily')).toBeTruthy();
    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText('Monthly')).toBeTruthy();
    expect(screen.getByText('Custom (Cron)')).toBeTruthy();
  });

  it('calls onFrequencyTypeChange when type is clicked', () => {
    const onTypeChange = vi.fn();
    render(<FrequencyPicker {...defaultProps} onFrequencyTypeChange={onTypeChange} />);
    fireEvent.click(screen.getByText('Daily'));
    expect(onTypeChange).toHaveBeenCalledWith('daily');
  });

  it('shows hours input for interval type', () => {
    render(
      <FrequencyPicker
        {...defaultProps}
        frequencyType="interval"
        frequencyValue={{ hours: 4 }}
      />
    );
    expect(screen.getByText('Every')).toBeTruthy();
    expect(screen.getByText('hours')).toBeTruthy();
  });

  it('shows time input for daily type', () => {
    render(
      <FrequencyPicker
        {...defaultProps}
        frequencyType="daily"
        frequencyValue={{ time: '02:00' }}
      />
    );
    expect(screen.getByText('At')).toBeTruthy();
  });

  it('shows day selector and time for weekly type', () => {
    render(
      <FrequencyPicker
        {...defaultProps}
        frequencyType="weekly"
        frequencyValue={{ day: 'monday', time: '02:00' }}
      />
    );
    expect(screen.getByText('Monday')).toBeTruthy();
  });

  it('shows day of month input for monthly type', () => {
    render(
      <FrequencyPicker
        {...defaultProps}
        frequencyType="monthly"
        frequencyValue={{ dayOfMonth: 1, time: '02:00' }}
      />
    );
    expect(screen.getByText('Day')).toBeTruthy();
  });

  it('shows cron input for cron type', () => {
    render(
      <FrequencyPicker
        {...defaultProps}
        frequencyType="cron"
        frequencyValue={{ expression: '0 2 * * *' }}
      />
    );
    expect(screen.getByPlaceholderText('0 2 * * *')).toBeTruthy();
  });

  it('shows no value inputs for manual type', () => {
    const { container } = render(<FrequencyPicker {...defaultProps} />);
    // Manual should only have the type buttons, no extra inputs
    const inputs = container.querySelectorAll('input');
    expect(inputs.length).toBe(0);
  });
});
