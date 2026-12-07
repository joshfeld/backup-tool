import { describe, it, expect } from 'vitest';
import { frequencyToCron, computeNextRun, getScheduleError, nextIntervalRun } from '../../src/main/services/scheduler.service';

describe('SchedulerService', () => {
  describe('frequencyToCron', () => {
    it('returns null for manual', () => {
      expect(frequencyToCron('manual', null)).toBeNull();
    });

    it('uses no cron expression for intervals, which have their own timer', () => {
      expect(frequencyToCron('interval', { hours: 4 })).toBeNull();
    });

    it('generates correct cron for daily at 02:00', () => {
      expect(frequencyToCron('daily', { time: '02:00' })).toBe('0 2 * * *');
    });

    it('generates correct cron for daily at 14:30', () => {
      expect(frequencyToCron('daily', { time: '14:30' })).toBe('30 14 * * *');
    });

    it('generates correct cron for weekly Monday at 02:00', () => {
      expect(frequencyToCron('weekly', { day: 'monday', time: '02:00' })).toBe('0 2 * * 1');
    });

    it('generates correct cron for weekly Sunday at 03:00', () => {
      expect(frequencyToCron('weekly', { day: 'sunday', time: '03:00' })).toBe('0 3 * * 0');
    });

    it('generates correct cron for weekly Friday at 18:00', () => {
      expect(frequencyToCron('weekly', { day: 'friday', time: '18:00' })).toBe('0 18 * * 5');
    });

    it('generates correct cron for monthly day 1 at 02:00', () => {
      expect(frequencyToCron('monthly', { dayOfMonth: 1, time: '02:00' })).toBe('0 2 1 * *');
    });

    it('generates correct cron for monthly day 15 at 12:00', () => {
      expect(frequencyToCron('monthly', { dayOfMonth: 15, time: '12:00' })).toBe('0 12 15 * *');
    });

    it('passes through cron expression', () => {
      expect(frequencyToCron('cron', { expression: '*/5 * * * *' })).toBe('*/5 * * * *');
    });

    it('returns null for cron with no expression', () => {
      expect(frequencyToCron('cron', {})).toBeNull();
    });

    it('returns null for unknown type', () => {
      expect(frequencyToCron('unknown' as any, null)).toBeNull();
    });
  });

  describe('computeNextRun', () => {
    // Sunday, December 6, 2026 at 22:05 local time
    const now = new Date(2026, 11, 6, 22, 5);
    const local = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();

    it('returns null for manual', () => {
      expect(computeNextRun('manual', null, now)).toBeNull();
    });

    it('runs an interval that many hours later, at any time of day', () => {
      expect(computeNextRun('interval', { hours: 4 }, now)).toBe(local(2026, 12, 7, 2, 5));
      expect(computeNextRun('interval', { hours: 5 }, new Date(2026, 11, 7, 1))).toBe(local(2026, 12, 7, 6));
      expect(computeNextRun('interval', { hours: 0 }, now)).toBeNull();
    });

    it('returns the next daily time', () => {
      expect(computeNextRun('daily', { time: '02:00' }, now)).toBe(local(2026, 12, 7, 2));
      expect(computeNextRun('daily', { time: '23:30' }, now)).toBe(local(2026, 12, 6, 23, 30));
    });

    it('returns the next weekly time', () => {
      expect(computeNextRun('weekly', { day: 'monday', time: '02:00' }, now)).toBe(local(2026, 12, 7, 2));
      expect(computeNextRun('weekly', { day: 'sunday', time: '03:00' }, now)).toBe(local(2026, 12, 13, 3));
    });

    it('returns the next monthly time, skipping months without the day', () => {
      expect(computeNextRun('monthly', { dayOfMonth: 15, time: '02:00' }, now)).toBe(local(2026, 12, 15, 2));
      expect(computeNextRun('monthly', { dayOfMonth: 31, time: '02:00' }, new Date(2027, 0, 31, 3))).toBe(local(2027, 3, 31, 2));
    });

    it('returns the real next time for a custom cron expression', () => {
      expect(computeNextRun('cron', { expression: '0 2 * * *' }, now)).toBe(local(2026, 12, 7, 2));
      expect(computeNextRun('cron', { expression: '*/15 9-17 * * 1-5' }, now)).toBe(local(2026, 12, 7, 9));
    });

    it('returns null for an invalid expression', () => {
      expect(computeNextRun('cron', { expression: 'every day' }, now)).toBeNull();
    });
  });

  describe('getScheduleError', () => {
    it.each([
      ['manual', null, null],
      ['daily', { time: '02:00' }, null],
      ['cron', { expression: '0 2 * * mon' }, null],
      ['cron', { expression: 'every day' }, 'This is not a valid cron expression'],
      ['cron', { expression: '0 0 30 2 *' }, 'This schedule never runs'],
      ['daily', { time: '25:00' }, 'This schedule is not valid'],
      ['interval', { hours: 5 }, null],
      ['interval', { hours: 8760 }, null],
      ['interval', { hours: 0 }, 'This schedule is not valid'],
      ['interval', { hours: 1.5 }, 'This schedule is not valid'],
      ['interval', {}, 'This schedule is not valid'],
    ] as const)('%s %j -> %s', (type, value, expected) => {
      expect(getScheduleError(type, value as any)).toBe(expected);
    });
  });

  describe('custom weekday ranges ending on Sunday', () => {
    it('run every day they cover, not just Sunday and Monday', () => {
      // From Monday, December 7, 2026 at 03:00, "Monday to Sunday" next runs on Tuesday
      const monday = new Date(2026, 11, 7, 3);
      expect(computeNextRun('cron', { expression: '0 2 * * 1-7' }, monday)).toBe(new Date(2026, 11, 8, 2).toISOString());
      expect(getScheduleError('cron', { expression: '0 2 * * mon-sun' })).toBeNull();
    });
  });

  describe('nextIntervalRun', () => {
    const HOUR = 3_600_000;
    it('comes one interval after the previous run', () => {
      expect(nextIntervalRun(0, 5 * HOUR, 5 * HOUR)).toBe(10 * HOUR);
    });
    it('keeps the spacing after runs missed while the computer slept', () => {
      // Due at 5h, but the computer woke at 17h: the next is 20h, not 22h
      expect(nextIntervalRun(5 * HOUR, 5 * HOUR, 17 * HOUR)).toBe(20 * HOUR);
    });
  });
});
