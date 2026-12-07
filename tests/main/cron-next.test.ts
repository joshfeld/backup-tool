import { describe, it, expect } from 'vitest';
import { nextCronRun, normalizeCronWeekdays, parseCron } from '../../src/main/services/cron-next';
// node-cron internals, imported by path for these checks only: the expression reader, and
// the matcher that decides at each second whether a job runs. Its getNextRun() is not used
// as a reference, because it gets weekday schedules wrong (a Sunday job "next runs" in 2034).
import interpret from '../../node_modules/node-cron/dist/cjs/pattern/convertion/index.js';
import { TimeMatcher } from '../../node_modules/node-cron/dist/cjs/time/time-matcher.js';

// Local times, so the results don't depend on the machine's time zone
const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s);

const expressions = [
  '0 2 * * *', '30 14 * * *', '0 2 * * 1', '0 3 * * 0', '0 18 * * 5', '0 2 1 * *', '0 12 15 * *',
  '0 */4 * * *', '0 */5 * * *', '*/15 9-17 * * 1-5', '0 0 * * 7', '0 9 * * mon-fri', '0 0 1 jan,jul *',
  '15,45 * * * *', '0 22-2 * * *', '*/10 * * * * *', '0 0 12 * * sun', '0 6 1-7 * 1', '0 2 31 * *',
  '0 0 29 2 *', '0 9 13 * fri', '0  2   *  * *', '0 0 1 JANUARY,July *', '0 8 * * Saturday',
];

describe('parseCron reads expressions as node-cron does', () => {
  for (const expression of expressions) {
    it(expression, () => {
      const theirs = (interpret as unknown as (e: string) => number[][])(expression).map((values) => [...new Set(values)].sort((a, b) => a - b));
      const ours = parseCron(expression).map((values) => [...values].sort((a, b) => a - b));
      expect(ours).toEqual(theirs);
    });
  }
});

describe('nextCronRun finds the time node-cron runs the job', () => {
  const starts = [
    at(2026, 12, 6, 22, 5), at(2026, 12, 31, 23, 59, 30), at(2027, 2, 28, 12), at(2027, 3, 14, 1, 59), // US clocks go forward Mar 14
    at(2027, 6, 15, 2, 0, 0), at(2027, 11, 7, 1, 30), at(2028, 2, 29, 0, 0, 1),
  ];

  for (const expression of expressions) {
    it(expression, () => {
      const matcher = new TimeMatcher(expression);
      const hasSeconds = expression.trim().split(/\s+/).length === 6;
      const step = hasSeconds ? 1000 : 60000;
      for (const start of starts) {
        const next = nextCronRun(expression, start);
        const label = `${expression} from ${start.toString()}`;
        expect(next, label).not.toBeNull();
        expect(matcher.match(next!), `${label}: node-cron runs at ${next}`).toBe(true);
        // No earlier time it would run, checked step by step where the gap is short enough
        const checkWithin = hasSeconds ? 3600000 : 3 * 86400000;
        if (next!.getTime() - start.getTime() <= checkWithin) {
          const first = new Date(start.getTime() + step);
          first.setMilliseconds(0);
          if (!hasSeconds) first.setSeconds(0);
          for (let t = first.getTime(); t < next!.getTime(); t += step) {
            if (matcher.match(new Date(t))) throw new Error(`${label}: missed earlier run at ${new Date(t)}`);
          }
        }
      }
    });
  }
});

describe('nextCronRun on dates some months lack', () => {
  it('skips months without the day', () => {
    expect(nextCronRun('0 2 31 * *', at(2026, 11, 1))).toEqual(at(2026, 12, 31, 2));
    expect(nextCronRun('0 2 31 * *', at(2027, 1, 31, 3))).toEqual(at(2027, 3, 31, 2));
  });

  it('waits for the next leap year for February 29', () => {
    expect(nextCronRun('0 0 29 2 *', at(2026, 12, 6))).toEqual(at(2028, 2, 29));
  });

  it('returns null for a date that never exists', () => {
    expect(nextCronRun('0 0 30 2 *', at(2026, 12, 6))).toBeNull();
    expect(nextCronRun('0 0 31 4,6,9,11 *', at(2026, 12, 6))).toBeNull();
  });

  it('requires both the day and the weekday to match, as node-cron does', () => {
    // The next Friday the 13th after December 6, 2026 is August 13, 2027
    expect(nextCronRun('0 9 13 * 5', at(2026, 12, 6))).toEqual(at(2027, 8, 13, 9));
  });
});

describe('nextCronRun timing', () => {
  it('is strictly after the given time', () => {
    expect(nextCronRun('0 2 * * *', at(2026, 12, 6, 2, 0, 0))).toEqual(at(2026, 12, 7, 2));
    expect(nextCronRun('0 2 * * *', new Date(at(2026, 12, 6, 1, 59, 59).getTime() + 999))).toEqual(at(2026, 12, 6, 2));
  });

  it('skips a time that daylight saving removes', () => {
    const gap = at(2027, 3, 14, 2, 30);
    if (gap.getHours() === 2) return; // No clock change here
    expect(nextCronRun('30 2 * * *', at(2027, 3, 14, 1))).toEqual(at(2027, 3, 15, 2, 30));
  });
});

describe('normalizeCronWeekdays', () => {
  // A week from Sunday, December 6, 2026, at 02:00
  const week = Array.from({ length: 7 }, (_, day) => at(2026, 12, 6 + day, 2));
  /** The weekdays (0 = Sunday) on which node-cron would really run the expression */
  const runsOn = (expression: string) => {
    const matcher = new TimeMatcher(expression);
    return week.filter((date) => matcher.match(date)).map((date) => date.getDay());
  };

  it.each([
    ['1-7', [0, 1, 2, 3, 4, 5, 6]], // Monday to Sunday: node-cron alone runs it on Sunday and Monday only
    ['mon-sun', [0, 1, 2, 3, 4, 5, 6]],
    ['5-7', [0, 5, 6]], // Friday to Sunday: node-cron alone runs it Sunday to Friday
    ['fri-sun', [0, 5, 6]],
    ['1-7/2', [0, 1, 3, 5]], // Mon, Wed, Fri, Sun: node-cron alone runs it on Sunday only
    ['7', [0]],
    ['0', [0]],
    ['sun', [0]],
    ['MON-FRI', [1, 2, 3, 4, 5]],
    ['sat,sun', [0, 6]],
    ['6,7', [0, 6]],
    ['*/2', [0, 2, 4, 6]],
    ['1-3,5', [1, 2, 3, 5]],
  ])('makes node-cron run "0 2 * * %s" on the days it means', (field, days) => {
    expect(runsOn(normalizeCronWeekdays(`0 2 * * ${field}`))).toEqual(days);
  });

  it('shows the same next run as node-cron uses', () => {
    // From Monday at 03:00, "Friday to Sunday" next runs on Friday
    const expression = normalizeCronWeekdays('0 2 * * 5-7');
    expect(nextCronRun(expression, at(2026, 12, 7, 3))).toEqual(at(2026, 12, 11, 2));
  });

  it('handles six fields, with seconds', () => {
    expect(normalizeCronWeekdays('30 0 2 * * 1-7')).toBe('30 0 2 * * 0,1,2,3,4,5,6');
  });

  it.each(['*', '?', 'fri-mon', '8', '1-7/0', 'xyz', '1/2', '1-2-3'])(
    'leaves "%s" for node-cron to accept or refuse',
    (field) => {
      expect(normalizeCronWeekdays(`0 2 * * ${field}`)).toBe(`0 2 * * ${field}`);
    }
  );

  it('leaves expressions without five or six fields alone', () => {
    expect(normalizeCronWeekdays('every day')).toBe('every day');
  });
});