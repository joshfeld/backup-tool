import { describe, it, expect } from 'vitest';
import { frequencyToCron, computeNextRun, getScheduleError } from '../../src/main/services/scheduler.service';

describe('SchedulerService', () => {
  describe('frequencyToCron', () => {
    it('returns null for manual', () => {
      expect(frequencyToCron('manual', null)).toBeNull();
    });

    it('generates correct cron for interval (every 4 hours)', () => {
      expect(frequencyToCron('interval', { hours: 4 })).toBe('0 */4 * * *');
    });

    it('generates correct cron for interval (every 1 hour)', () => {
      expect(frequencyToCron('interval', { hours: 1 })).toBe('0 */1 * * *');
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

    it('runs intervals at hours divisible by the interval, counted from midnight', () => {
      expect(computeNextRun('interval', { hours: 4 }, now)).toBe(local(2026, 12, 7, 0));
      expect(computeNextRun('interval', { hours: 5 }, new Date(2026, 11, 7, 1))).toBe(local(2026, 12, 7, 5));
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
    ] as const)('%s %j -> %s', (type, value, expected) => {
      expect(getScheduleError(type, value as any)).toBe(expected);
    });
  });
});
