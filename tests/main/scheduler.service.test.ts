import { describe, it, expect } from 'vitest';
import { frequencyToCron, computeNextRun } from '../../src/main/services/scheduler.service';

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
    it('returns null for manual', () => {
      expect(computeNextRun('manual', null)).toBeNull();
    });

    it('returns future date for interval', () => {
      const result = computeNextRun('interval', { hours: 4 });
      expect(result).toBeTruthy();
      const nextDate = new Date(result!);
      const now = new Date();
      // Should be approximately 4 hours from now
      const diffHours = (nextDate.getTime() - now.getTime()) / (1000 * 3600);
      expect(diffHours).toBeGreaterThan(3.9);
      expect(diffHours).toBeLessThan(4.1);
    });

    it('returns future date for daily', () => {
      const result = computeNextRun('daily', { time: '02:00' });
      expect(result).toBeTruthy();
      const nextDate = new Date(result!);
      expect(nextDate.getTime()).toBeGreaterThan(Date.now());
    });

    it('returns future date for weekly', () => {
      const result = computeNextRun('weekly', { day: 'monday', time: '02:00' });
      expect(result).toBeTruthy();
      const nextDate = new Date(result!);
      expect(nextDate.getTime()).toBeGreaterThan(Date.now());
      expect(nextDate.getDay()).toBe(1); // Monday
    });

    it('returns future date for monthly', () => {
      const result = computeNextRun('monthly', { dayOfMonth: 15, time: '02:00' });
      expect(result).toBeTruthy();
      const nextDate = new Date(result!);
      expect(nextDate.getTime()).toBeGreaterThan(Date.now());
      expect(nextDate.getDate()).toBe(15);
    });

    it('returns future date for cron (approximation)', () => {
      const result = computeNextRun('cron', { expression: '0 2 * * *' });
      expect(result).toBeTruthy();
      const nextDate = new Date(result!);
      expect(nextDate.getTime()).toBeGreaterThan(Date.now());
    });
  });
});
