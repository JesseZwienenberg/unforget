// "Later…" on a reminder: Jesse types into the notification when it should come back. What is
// clear without the AI is read here, on the spot: an amount ("2 uur", "30 min", "1 dag") or a
// clock time ("om 3 uur", "14:30", "half 9"). Everything else ("morgen", "na het eten",
// "zaterdag") goes to the model (worker/src/later). Dutch and English clock words ("kwart over 7",
// "tien voor half 6", "quarter past 7") are read here too: the model got "tien over half 6" wrong.
//
// An amount counts from now, as with "Snooze 1h". In this box "2 uur" is two hours, not 14:00:
// he types how long. Whole days and weeks keep the reminder's own clock time, as "+1 day" does.
import { roundToMinute } from './parse';
import type { Settings } from './settings';
import { resolveSnooze } from './snooze';
import { addDays, fromWallTime, localDate } from './time';
import type { Item } from './types';

/** Longer than this is not a moment, and is not sent to the model either. */
export const MAX_TYPED = 120;

const NUMBER_WORDS: Record<string, number> = {
  een: 1, 'één': 1, a: 1, an: 1, one: 1, twee: 2, two: 2, drie: 3, three: 3, vier: 4, four: 4,
  vijf: 5, five: 5, zes: 6, six: 6, zeven: 7, seven: 7, acht: 8, eight: 8, negen: 9, nine: 9,
  tien: 10, ten: 10, elf: 11, eleven: 11, twaalf: 12, twelve: 12, vijftien: 15, fifteen: 15,
  twintig: 20, twenty: 20, dertig: 30, thirty: 30, veertig: 40, forty: 40, vijftig: 50, fifty: 50,
};

const MINUTES = 'm|min|mins|minuut|minuten|minuutjes|minute|minutes';
const HOURS = 'u|uur|uren|uurtje|uurtjes|h|hr|hrs|hour|hours';
const DAYS = 'd|dag|dagen|dagje|day|days';
const WEEKS = 'w|wk|week|weken|weekje|weeks';

const AMOUNT = new RegExp(String.raw`^(\d+(?:[.,]\d+)?|${Object.keys(NUMBER_WORDS).join('|')})\s*(${MINUTES}|${HOURS}|${DAYS}|${WEEKS})$`, 'u');
/** Amounts with no number of their own. */
const FIXED_MINUTES: Record<string, number> = {
  'half uur': 30, 'half uurtje': 30, 'half hour': 30, 'half an hour': 30, 'a half hour': 30,
  'anderhalf uur': 90, 'an hour and a half': 90,
  kwartier: 15, kwartiertje: 15, 'a quarter of an hour': 15, 'quarter of an hour': 15, 'quarter hour': 15,
  driekwartier: 45, 'drie kwartier': 45,
};
const MAX_MINUTES = 7 * 24 * 60;
const MAX_DAYS = 366;

/** Lowercase, single spaces, no closing punctuation, without a leading "in", "over", "nog", "about". */
function normalise(text: string): string {
  let s = text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!?]+$/u, '').trim();
  s = s.replace(/^(?:nog\s+)?(?:in|over)\s+/u, '').replace(/^(?:about|around|ongeveer|zo'n|een\s+(?=half|kwartier))\s*/u, '');
  return s.trim();
}

function quantity(raw: string): number {
  return NUMBER_WORDS[raw] ?? Number(raw.replace(',', '.'));
}

/** That many minutes from now, rounded to the minute. */
const minutesFrom = (now: Date, minutes: number) => new Date(roundToMinute(now.getTime() + minutes * 60_000));

/**
 * The first moment that `hour:minute` comes that is at least a minute away. A clock time of 1 to
 * 12 written without a leading zero can be either half of the day ("om 3 uur" at 10:00 is 15:00);
 * the night (00:00 to 05:59) is skipped then. With a leading zero ("07:30") or from 13 on, it is
 * what it says.
 */
function nextClock(hour: number, minute: number, twelveHour: boolean, now: Date, timeZone: string): Date | null {
  if (hour > 23 || minute > 59) return null;
  const hours = twelveHour && hour >= 1 && hour <= 11 ? [hour, hour + 12] : [hour];
  const today = localDate(now, timeZone);
  const moments: Date[] = [];
  for (const h of hours) {
    for (const day of [today, addDays(today, 1)]) {
      const [year = 0, month = 1, d = 1] = day.split('-').map(Number);
      const at = fromWallTime({ year, month, day: d, hour: h, minute }, timeZone);
      if (at.getTime() - now.getTime() >= 60_000) {
        moments.push(at);
        break;
      }
    }
  }
  const awake = twelveHour && hours.length > 1 ? moments.filter((_, i) => (hours[i] ?? 0) >= 6) : moments;
  const pick = (awake.length ? awake : moments).sort((a, b) => a.getTime() - b.getTime())[0];
  return pick ?? null;
}

const COUNT = String.raw`(?:\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})`;
const CLOCK_WORDS = new RegExp(String.raw`^(?:om\s+|at\s+)?(?:a\s+)?(kwart|quarter|${COUNT})\s+(over|voor|past|to)\s+(half\s+)?(${COUNT})$`, 'u');

function readClock(s: string, now: Date, timeZone: string): Date | null {
  // "14:30", "9.15", "om 9:15", "at 21:00", "14:30 uur"
  let m = /^(?:om\s+|at\s+)?(\d{1,2})[:.](\d{2})(?:\s*uur)?$/u.exec(s);
  if (m) return nextClock(Number(m[1]), Number(m[2]), !m[1]!.startsWith('0') && Number(m[1]) <= 12, now, timeZone);
  // "om 3", "om 3 uur", "at 9"
  m = /^(?:om|at)\s+(\d{1,2})(?:\s*(?:uur|u|o'clock))?$/u.exec(s);
  if (m) return nextClock(Number(m[1]), 0, !m[1]!.startsWith('0') && Number(m[1]) <= 12, now, timeZone);
  // Clock words: "kwart over 7", "tien voor half 6", "5 over 8", "quarter past 7", "ten to 5".
  m = CLOCK_WORDS.exec(s);
  if (m) {
    const [, rawMinutes = '', side = '', half, rawHour = ''] = m;
    const minutes = rawMinutes === 'kwart' || rawMinutes === 'quarter' ? 15 : quantity(rawMinutes);
    const hour = quantity(rawHour);
    const english = side === 'past' || side === 'to';
    if (half && (english || minutes === 15)) return null; // "kwart over half" is no Dutch
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > (half ? 14 : 29) || !Number.isInteger(hour) || hour < 1 || hour > 24) return null;
    // Minutes after midnight of the hour it is counted from: "half 6" is 5:30.
    const from = half ? (hour - 1) * 60 + 30 : hour * 60;
    const total = (side === 'over' || side === 'past' ? from + minutes : from - minutes + 1440) % 1440;
    const h = Math.floor(total / 60);
    return nextClock(h === 0 && hour <= 12 ? 12 : h, total % 60, hour <= 12, now, timeZone);
  }
  // Dutch "half 9" is 8:30.
  m = /^(?:om\s+)?half\s+(\d{1,2})$/u.exec(s);
  if (m) {
    const hour = Number(m[1]);
    if (hour < 1 || hour > 24) return null;
    return nextClock(hour - 1 || 12, 30, hour <= 12, now, timeZone);
  }
  return null;
}

/**
 * The moment typed into "Later…", or null when it takes the model to read it (or it is no
 * moment). Never a moment less than a minute away.
 */
export function readTypedSnooze(text: string, now: Date, settings: Settings, item: Partial<Pick<Item, 'list' | 'remindAt'>> = {}): Date | null {
  if (text.length > MAX_TYPED) return null;
  const s = normalise(text);
  if (!s) return null;
  const fixed = FIXED_MINUTES[s];
  if (fixed) return minutesFrom(now, fixed);
  const amount = AMOUNT.exec(s);
  if (amount) {
    const n = quantity(amount[1]!);
    const unit = amount[2]!;
    if (!(n > 0)) return null;
    const isUnit = (units: string) => units.split('|').includes(unit);
    if (isUnit(MINUTES) || isUnit(HOURS)) {
      const minutes = Math.round(n * (isUnit(HOURS) ? 60 : 1));
      return minutes >= 1 && minutes <= MAX_MINUTES ? minutesFrom(now, minutes) : null;
    }
    // Days and weeks keep the reminder's own time; half a day is the model's.
    const days = n * (isUnit(WEEKS) ? 7 : 1);
    if (!Number.isInteger(days) || days > MAX_DAYS) return null;
    return resolveSnooze(`${days}d`, now, settings, item);
  }
  return readClock(s, now, settings.timeZone);
}
