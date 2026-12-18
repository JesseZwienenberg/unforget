// Snooze presets and the two notification buttons. Used by the app (snooze sheet)
// and by the Worker (a button pressed on a notification), so both agree on times.
import type { Settings } from './settings';
import { roundToMinute } from './parse';
import { addDays, fromWallTime, localClock, localDate } from './time';
import type { Item, ListId } from './types';

function parseClock(hhmm: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : { hour: 9, minute: 0 };
}

/** The moment a local date + "HH:MM" setting refers to, in the user's time zone. */
export function atLocalTime(isoDate: string, hhmm: string, timeZone: string): Date {
  const [year = 0, month = 1, day = 1] = isoDate.split('-').map(Number);
  return fromWallTime({ year, month, day, ...parseClock(hhmm) }, timeZone);
}

/** The "Later" button: a snooze that picks the moment itself. */
export const LATER = 'later';
/** Later is never sooner than this: a moment that is almost now is no snooze. */
const LATER_GAP_MS = 30 * 60_000;

const isWorkday = (isoDate: string): boolean => {
  const [y = 0, m = 1, d = 1] = isoDate.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekday >= 1 && weekday <= 5;
};

/**
 * The next good moment for a reminder that came at a bad one, from Jesse's own morning,
 * afternoon and evening times:
 *  - Work: this afternoon on a workday while that is still ahead; otherwise the morning of
 *    the next workday (never the weekend).
 *  - Everything else: this evening on a workday (after work); at the weekend this afternoon,
 *    then this evening; once those have passed, tomorrow morning.
 * A moment less than half an hour away is skipped.
 */
export function laterMoment(now: Date, settings: Settings, list: ListId): Date {
  const { timeZone, vagueTimes } = settings;
  const today = localDate(now, timeZone);
  const ahead = (d: Date) => d.getTime() - now.getTime() >= LATER_GAP_MS;
  const afternoon = atLocalTime(today, vagueTimes.afternoon, timeZone);
  const evening = atLocalTime(today, vagueTimes.evening, timeZone);
  if (list === 'work') {
    if (isWorkday(today) && ahead(afternoon)) return afternoon;
    let day = addDays(today, 1);
    while (!isWorkday(day)) day = addDays(day, 1);
    return atLocalTime(day, vagueTimes.morning, timeZone);
  }
  if (!isWorkday(today) && ahead(afternoon)) return afternoon;
  if (ahead(evening)) return evening;
  return atLocalTime(addDays(today, 1), vagueTimes.morning, timeZone);
}

/** The Later button as it goes on a notification: the moment it shows is the moment it snoozes to. */
export function laterAction(now: Date, settings: Settings, list: ListId): { action: string; at: Date } {
  const at = laterMoment(now, settings, list);
  return { action: `snooze:${LATER}@${at.toISOString()}`, at };
}

/**
 * The "Later…" button: a text field on the notification where Jesse types when it should come
 * back ("2 uur", "morgen"), read by worker/src/later. Its stored name is the one the Snooze…
 * button had (18 Dec 2026), so that setting carries over and a revert gives Snooze… back.
 */
export const ASK = 'ask';
/** What the empty text field shows. */
export const ASK_PLACEHOLDER = '2 uur, morgen, na het eten…';

/** A day runs on until this long after midnight, and "+1 day" is never sooner than this. */
const NIGHT_MS = 4 * 3_600_000;

/**
 * "+1 day": the next day at the reminder's own time, however late it is pressed. So a reminder
 * that is put off every day stays at 18:00, and pressing twice doesn't add a second day.
 * Just after midnight it is still last night: 23:30, put off at 00:10, is back that same evening.
 */
function daysLater(days: number, now: Date, timeZone: string, remindAt: string | null | undefined): Date {
  const clock = localClock(remindAt ? new Date(remindAt) : now, timeZone);
  const today = localDate(new Date(now.getTime() - NIGHT_MS), timeZone);
  const at = atLocalTime(addDays(today, days), clock, timeZone);
  return at.getTime() - now.getTime() >= NIGHT_MS ? at : atLocalTime(addDays(today, days + 1), clock, timeZone);
}

/** A preset that is an amount of time: "15m", "3h", "1d". */
const AMOUNT = /^(\d+)([mhd])$/;

/**
 * When a snooze preset fires.
 *  - "15m", "1h", "3h": that long from now, rounded to the minute
 *  - "1d": tomorrow at the reminder's own time (daysLater)
 *  - "tonight": today at the evening time; once that has passed, tomorrow evening
 *  - "tomorrow-morning": tomorrow at the morning time
 * Returns null for an unknown preset.
 */
export function resolveSnooze(preset: string, now: Date, settings: Settings, item: Partial<Pick<Item, 'list' | 'remindAt'>> = {}): Date | null {
  // "later" or "later@<moment shown on the button>": that moment while it is still ahead,
  // otherwise (the button was pressed long after) a fresh pick.
  const later = /^later(?:@(.+))?$/.exec(preset);
  if (later) {
    const shown = later[1] ? Date.parse(later[1]) : NaN;
    return Number.isFinite(shown) && shown - now.getTime() >= 60_000 ? new Date(shown) : laterMoment(now, settings, item.list ?? 'personal');
  }
  const amount = AMOUNT.exec(preset);
  if (amount) {
    const n = Number(amount[1]);
    if (n === 0) return null;
    if (amount[2] === 'd') return daysLater(n, now, settings.timeZone, item.remindAt);
    return new Date(roundToMinute(now.getTime() + n * (amount[2] === 'h' ? 60 : 1) * 60_000));
  }
  const today = localDate(now, settings.timeZone);
  if (preset === 'tonight') {
    const tonight = atLocalTime(today, settings.vagueTimes.evening, settings.timeZone);
    return tonight.getTime() > now.getTime() ? tonight : atLocalTime(addDays(today, 1), settings.vagueTimes.evening, settings.timeZone);
  }
  if (preset === 'tomorrow-morning') {
    return atLocalTime(addDays(today, 1), settings.vagueTimes.morning, settings.timeZone);
  }
  return null;
}

export interface SnoozeOption {
  id: string;
  label: string;
  at: Date;
}

/**
 * The snooze options for an item, each with the moment it leads to. Snoozing only ever puts a
 * reminder off: while its time is still ahead, "+1 hour" and "+1 day" count from that time and not
 * from now, and "Tonight" or "Tomorrow morning" is left out when the reminder is already later.
 */
export function snoozeOptions(item: Pick<Item, 'list' | 'remindAt'>, now: Date, settings: Settings): SnoozeOption[] {
  const remindAt = item.remindAt ? new Date(item.remindAt) : now;
  const from = remindAt > now ? remindAt : now;
  return settings.snoozePresets.flatMap((id) => {
    const at = resolveSnooze(id, AMOUNT.test(id) ? from : now, settings, item);
    return at && at > from ? [{ id, label: snoozeLabel(id), at }] : [];
  });
}

export function snoozeLabel(preset: string): string {
  const [, n, unit] = AMOUNT.exec(preset) ?? [];
  if (unit === 'm') return `+${n} min`;
  if (unit) return `+${n} ${unit === 'h' ? 'hour' : 'day'}${n === '1' ? '' : 's'}`;
  if (preset === 'tonight') return 'Tonight';
  if (preset === 'tomorrow-morning') return 'Tomorrow morning';
  return preset;
}

/** The name of an action id ('done' or 'snooze:<preset>') in Settings. Also the text on the button, except for Later and Later… (reminderPayload). */
export function actionLabel(action: string): string {
  if (action === 'done') return 'Done';
  const preset = snoozePreset(action);
  if (!preset) return action;
  if (preset === LATER || preset.startsWith(`${LATER}@`)) return 'Later (picks the moment)';
  if (preset === ASK) return 'Later… (you type when)';
  const [, n, unit] = AMOUNT.exec(preset) ?? [];
  if (unit === 'd') return `Snooze ${n} ${n === '1' ? 'day' : 'days'}`;
  return unit ? `Snooze ${n}${unit}` : snoozeLabel(preset);
}

export function snoozePreset(action: string): string | null {
  return action.startsWith('snooze:') ? action.slice('snooze:'.length) : null;
}
