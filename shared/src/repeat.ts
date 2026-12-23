// Repeat: a reminder that comes every day, on chosen weekdays or every month. It stays one item:
// ticking it off moves it to its next time. The rule keeps its own clock time, so a snooze
// (08:00 put off to 09:00) does not shift the days after it. All in local time, so 08:00 stays
// 08:00 through both daylight-saving switches.
import { atLocalTime } from './snooze';
import { addDays, localDate } from './time';
import type { Item } from './types';

export type Every = 'day' | 'week' | 'month';
export interface Repeat {
  every: Every;
  /** week: weekdays, 1 = Monday to 7 = Sunday. month: one day of the month. day: empty. */
  days: number[];
  /** HH:MM, local. */
  clock: string;
}

const RULE = /^(?:daily|weekly:([1-7](?:,[1-7])*)|monthly:(\d{1,2}))@((?:[01]\d|2[0-3]):[0-5]\d)$/;

/** Reads a stored rule; null for none, or for one this version does not know. */
export function parseRepeat(rule: string | null | undefined): Repeat | null {
  const m = RULE.exec(rule ?? '');
  if (!m) return null;
  const clock = m[3]!;
  if (m[1]) return { every: 'week', days: [...new Set(m[1].split(',').map(Number))].sort(), clock };
  if (!m[2]) return { every: 'day', days: [], clock };
  const day = Number(m[2]);
  return day >= 1 && day <= 31 ? { every: 'month', days: [day], clock } : null;
}

export function formatRepeat({ every, days, clock }: Repeat): string {
  if (every === 'month') return `monthly:${days[0]}@${clock}`;
  const week = [...new Set(days)].sort();
  return every === 'day' || week.length === 7 ? `daily@${clock}` : `weekly:${week.join(',')}@${clock}`;
}

/** 1 = Monday to 7 = Sunday. */
export function weekdayOf(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay() || 7;
}

function falls(isoDate: string, { every, days }: Repeat): boolean {
  if (every === 'day') return true;
  if (every === 'week') return days.includes(weekdayOf(isoDate));
  // The 31st is the last day in a shorter month.
  const last = addDays(isoDate, 1).slice(8) === '01';
  const day = Number(isoDate.slice(8));
  return day === days[0] || (last && days[0]! > day);
}

/** The first time of the rule strictly after a moment. */
export function nextTime(repeat: Repeat, after: Date, timeZone: string): Date {
  let day = localDate(after, timeZone);
  for (;;) {
    if (falls(day, repeat)) {
      const at = atLocalTime(day, repeat.clock, timeZone);
      if (at > after) return at;
    }
    day = addDays(day, 1);
  }
}

/** The first time of the rule at or after a moment. */
export const timeFrom = (repeat: Repeat, from: Date, timeZone: string): Date => nextTime(repeat, new Date(from.getTime() - 1), timeZone);

type Repeating = Pick<Item, 'repeat' | 'remindAt' | 'lastDoneAt' | 'notifiedAt'>;

/**
 * What ticking off a repeating item changes: it goes to its next time and remembers when it was
 * done. Null when it does not repeat. Made so that ticking twice (a double tap, a button pressed
 * again after a lost answer) never skips a time: better reminded once too often than a dose missed.
 *  - The reminder has gone off, or was snoozed: the first time after now.
 *  - Its next time is still to come: ticked off early only when that is later today and it was
 *    not ticked off today already; else the time stays.
 */
export function doneRepeating(item: Repeating, now: Date, timeZone: string): Required<Pick<Item, 'remindAt' | 'lastDoneAt' | 'notifiedAt'>> | null {
  const repeat = parseRepeat(item.repeat);
  if (!repeat) return null;
  const at = item.remindAt ? new Date(item.remindAt) : null;
  const today = localDate(now, timeZone);
  const isToday = (d: Date) => localDate(d, timeZone) === today;
  const doneToday = Boolean(item.lastDoneAt && isToday(new Date(item.lastDoneAt)));
  let next = nextTime(repeat, now, timeZone);
  if (at && at > now && timeFrom(repeat, at, timeZone).getTime() === at.getTime()) {
    if (doneToday || !isToday(at)) next = at;
    else next = nextTime(repeat, at, timeZone);
    // The second tick for the same time: the first one said when it was done.
    if (doneToday) return { remindAt: item.remindAt, lastDoneAt: item.lastDoneAt!, notifiedAt: item.notifiedAt };
  }
  const remindAt = next.toISOString();
  return { remindAt, lastDoneAt: now.toISOString(), notifiedAt: remindAt === item.remindAt ? item.notifiedAt : null };
}

/**
 * A repeating reminder that was not ticked off before its next time came: the time it moves to,
 * so there is one of it and never two. Null while its next time is still ahead.
 */
export function missedTo(repeat: Repeat, remindAt: string, now: Date, timeZone: string): Date | null {
  // After a long gap (over a month) the ones far back don't matter.
  let last: Date | null = null;
  let at = nextTime(repeat, new Date(Math.max(Date.parse(remindAt), now.getTime() - 40 * 86_400_000)), timeZone);
  while (at <= now) {
    last = at;
    at = nextTime(repeat, at, timeZone);
  }
  return last;
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** "every day", "every weekday", "every Tue, Fri", "every month". */
export function repeatText(rule: string | null | undefined): string | null {
  const repeat = parseRepeat(rule);
  if (!repeat) return null;
  if (repeat.every !== 'week') return `every ${repeat.every}`;
  if (repeat.days.join() === '1,2,3,4,5') return 'every weekday';
  return `every ${repeat.days.map((d) => DAY_NAMES[d - 1]).join(', ')}`;
}

/** For the line after saving: " · every day · keeps reminding", or nothing for an ordinary reminder. */
export function againText(item: Pick<Item, 'repeat' | 'nag'>): string {
  const often = repeatText(item.repeat);
  return `${often ? ` · ${often}` : ''}${item.nag ? ' · keeps reminding' : ''}`;
}
