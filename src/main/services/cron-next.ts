// Finds when a cron expression next runs, interpreting it exactly as node-cron does.
// node-cron's own getNextRun() rolls impossible dates over (it reports "February 30"
// as March 2), although it never actually runs on them; this one skips them.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT_WEEKDAYS = WEEKDAYS.map((d) => d.slice(0, 3));
const FULL_RANGES = ['0-59', '0-59', '0-23', '1-31', '1-12', '0-6'];

// Long enough for the rarest valid date: February 29 on a given weekday recurs within 28 years
const SEARCH_DAYS = 366 * 30;

/** Replaces names with their position in the list plus `offset`, full names before short ones. */
function replaceNames(field: string, names: string[], shortNames: string[], offset: number): string {
  const replace = (value: string, list: string[]) =>
    list.reduce((v, name, i) => v.replace(new RegExp(name, 'gi'), String(i + offset)), value);
  return replace(replace(field, names), shortNames);
}

function expandRanges(field: string): string {
  const range = /(\d+)-(\d+)(\/(\d+)|)/;
  let match = range.exec(field);
  while (match) {
    let first = parseInt(match[1], 10);
    let last = parseInt(match[2], 10);
    if (first > last) [first, last] = [last, first];
    const step = parseInt(match[4] || '1', 10);
    const values: number[] = [];
    for (let i = first; i <= last; i += step) values.push(i);
    field = field.replace(match[0], values.join(','));
    match = range.exec(field);
  }
  return field;
}

/** A weekday as 0-7 (0 and 7 both Sunday), from a number or an English name, or null. */
function weekdayNumber(token: string): number | null {
  const value = token.trim().toLowerCase();
  if (/^[0-7]$/.test(value)) return Number(value);
  const index = WEEKDAYS.indexOf(value);
  if (index >= 0) return index;
  const short = SHORT_WEEKDAYS.indexOf(value);
  return short >= 0 ? short : null;
}

/** A weekday field as the days it means, e.g. "5-7" as "0,5,6", or null to leave it as it is. */
function expandWeekdays(field: string): string | null {
  if (field === '*' || field === '?') return null;
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const match = part.match(/^([^/]+?)(?:\/(\d+))?$/);
    if (!match) return null;
    const [, base, stepText] = match;
    const step = stepText ? Number(stepText) : 1;
    let first: number | null;
    let last: number | null;
    if (base === '*') {
      [first, last] = [0, 6];
    } else if (base.includes('-')) {
      const [from, to, ...rest] = base.split('-');
      if (rest.length) return null;
      first = weekdayNumber(from);
      last = weekdayNumber(to);
      if (last === 0 && first !== null && first > 0) last = 7; // "mon-sun": Sunday at the end of the week
    } else {
      if (stepText) return null; // "1/2" isn't standard; leave it to node-cron
      first = last = weekdayNumber(base);
    }
    if (first === null || last === null || first > last || step < 1) return null;
    for (let day = first; day <= last; day += step) days.add(day % 7);
  }
  return [...days].sort((a, b) => a - b).join(',');
}

/**
 * Rewrites an expression's weekday field as a plain list of days 0-6. node-cron
 * turns 7 (Sunday) into 0 before reading ranges, so "1-7" (Monday to Sunday)
 * becomes Sunday and Monday only, and "5-7" Sunday to Friday. Fields it can't
 * read are left for node-cron to accept or refuse.
 */
export function normalizeCronWeekdays(expression: string): string {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5 && fields.length !== 6) return expression;
  const weekdays = expandWeekdays(fields[fields.length - 1]);
  if (weekdays === null) return expression;
  fields[fields.length - 1] = weekdays;
  return fields.join(' ');
}

/** The allowed values for second, minute, hour, day, month and weekday, as node-cron reads them. */
export function parseCron(expression: string): Set<number>[] {
  let fields = expression.replace(/\s{2,}/g, ' ').trim().split(' ');
  if (fields.length === 5) fields = ['0', ...fields];
  // Month names become 1-12; weekday names 0-6, and weekday 7 is Sunday
  fields[4] = replaceNames(fields[4], MONTHS, SHORT_MONTHS, 1);
  fields[5] = replaceNames(fields[5].replace('7', '0'), WEEKDAYS, SHORT_WEEKDAYS, 0);
  fields = fields.map((field, i) => expandRanges(field.replace('*', FULL_RANGES[i])));
  return fields.map((field) => new Set(field.split(',').map((n) => parseInt(n, 10))));
}

/** The first time strictly after `after` that the expression runs, in local time, or null if never. */
export function nextCronRun(expression: string, after: Date = new Date()): Date | null {
  const [seconds, minutes, hours, days, months, weekdays] = parseCron(expression).map((set) =>
    [...set].filter((n) => !Number.isNaN(n)).sort((a, b) => a - b)
  );
  const daySet = new Set(days);
  const monthSet = new Set(months);
  const weekdaySet = new Set(weekdays);

  for (let i = 0; i < SEARCH_DAYS; i++) {
    const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i);
    if (!monthSet.has(day.getMonth() + 1) || !daySet.has(day.getDate()) || !weekdaySet.has(day.getDay())) continue;
    for (const hour of hours) {
      for (const minute of minutes) {
        for (const second of seconds) {
          const time = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, second);
          if (time.getHours() !== hour) continue; // Skipped by a daylight saving change
          if (time.getTime() > after.getTime()) return time;
        }
      }
    }
  }
  return null;
}
