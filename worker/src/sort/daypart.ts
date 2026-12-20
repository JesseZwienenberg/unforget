// "vanavond half 12", "morgenochtend om kwart voor 7", "at 11 tonight": a clock time with a part of
// the day says exactly which of the two it is, 11:30 or 23:30. The model got that wrong where the
// prompt's rule for a clock time on its own (the nearest one between 07:00 and 22:59) can't give it:
// "vanavond om 11:30 uur" became 11:30 the next morning, "om 11 uur vanavond" 20:00 and "vanavond
// 11 uur" 22:59 (eval, 16 Dec, after Jesse's report). So code works it out: as a hint for the model
// (prompt.ts), and to hold its answer to it (settle).
import type { Settings } from '../../../shared/src/settings';
import { QUOTED } from '../../../shared/src/text';
import { addDays, fromInputValue, localDate, toInputValue, toWallTime } from '../../../shared/src/time';
import { bareWords, isTimeWord } from './timewords';

type Part = 'morning' | 'afternoon' | 'evening' | 'night';

export const DAY = 24 * 60;

/**
 * From when to when each part of the day runs, in minutes from the start of its day; an evening and
 * a night go on after midnight. All shorter than 12 hours, so a clock shows each time once in it.
 */
const RUNS: Record<Part, readonly [from: number, to: number]> = {
  morning: [1 * 60, 12 * 60],
  afternoon: [12 * 60, 19 * 60],
  evening: [18 * 60, 27 * 60],
  night: [21 * 60, 31 * 60],
};

const WEEKDAYS = 'maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag';
const WEEKDAYS_EN = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const NL_DAY = `(?:(?:over)?morgen|${WEEKDAYS})(?: |)`;
const EN_DAY = `(?:tomorrow|${WEEKDAYS_EN})`;
/** "'s avonds", and "savonds" as it is often typed. */
const S = "['’‘`]?s(?: |)";

const PARTS: Record<Part, RegExp> = {
  // "van morgen" with a space is about tomorrow ("de vergadering van morgen").
  morning: words(`vanmorgen|van(?: |)ochtend|this morning|${NL_DAY}(?:ochtend|morgen|vroeg)|${EN_DAY} morning|${S}(?:ochtends|morgens)|(?:in de|elke|iedere) ochtend|(?:in the|every) morning`),
  afternoon: words(`van(?: |)middag|this afternoon|${NL_DAY}middag|${EN_DAY} afternoon|${S}middags|(?:in de|elke|iedere) middag|(?:in the|every) afternoon`),
  evening: words(`van(?: |)avond|this evening|tonight|${NL_DAY}avond|${EN_DAY} (?:evening|night)|${S}avonds|(?:in de|elke|iedere) avond|(?:in the|every) evening|every night`),
  night: words(`van(?: |)nacht|${NL_DAY}nacht|${S}nachts|(?:in de|elke|iedere) nacht|(?:in the|at) night`),
};

/** Whole words only; a space stands for any white space. */
function words(source: string): RegExp {
  return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${source.replaceAll(' ', String.raw`\s+`)})(?![\p{L}\p{N}])`, 'giu');
}

/** How many days ahead, when the words say so themselves; null for "vrijdagavond" and "'s avonds". */
function daysAhead(partWords: string): number | null {
  if (/^(?:van|this|tonight)/i.test(partWords)) return 0;
  if (/^(?:morgen|tomorrow)/i.test(partWords)) return 1;
  return /^overmorgen/i.test(partWords) ? 2 : null;
}

const HOURS: Record<string, number> = {
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12,
};
/** "kwart voor", "5 over": only the ones people say. "8 voor 10 personen" is no clock time. */
const MINUTES: Record<string, number> = { kwart: 15, quarter: 15, vijf: 5, tien: 10, twintig: 20, five: 5, ten: 10, twenty: 20, '5': 5, '10': 10, '20': 20, '25': 25 };
/** "vanavond voor half 12" can be a reminder this evening and a deadline. */
const BEFORE = 'voor|vóór|uiterlijk|before|by';

/** "half 12", "om kwart voor 12", "5 over half 12", "11:30", "23.30 uur", "om 11", "rond 11", "een uur of 11", "at 11", "half past 11", "11pm". */
const CLOCK = new RegExp(
  String.raw`(?<![\p{L}\p{N}:.,€]|€\s)(?:(?:(?<before>${BEFORE})|(?<near>rond|rondom|omstreeks|tegen|na|vanaf|around|about|after|from))\s+)?` +
    // "look at 3 options" counts things.
    String.raw`(?:(?<at>om|(?<!(?<!\p{L})look(?:s|ed|ing)?\s)at)\s+)?` +
    String.raw`(?:(?:a\s+)?(?<min>${Object.keys(MINUTES).join('|')})(?:\s+(?:min|minuten|minutes))?\s+(?<way>voor|over|to|past)\s+)?` +
    String.raw`(?<half>half\s+(?<past>past\s+)?)?(?<about>een\s+uur(?:tje)?\s+of\s+)?` +
    String.raw`(?<hour>\d{1,2}|${Object.keys(HOURS).join('|')})(?:(?<dot>[:.])(?<minute>\d\d))?` +
    // Not "11.30 euro", and "10 uur 30" is left to the model.
    String.raw`(?:\s*(?<unit>uur|u|o['’]?clock|[ap]\.?m\.?))?(?![\p{L}\p{N}€]|[:.,]\p{N}|\s*(?:euro|uur(?!\p{L}))|\s+\d\d(?!\p{N}))`,
  'giu',
);

interface Span {
  start: number;
  end: number;
}

interface Clock extends Span {
  minutes: number;
  /** Written on the 24-hour clock ("23:30", "0:30"): there is only one of it in a day. */
  exact: boolean;
  /** False when it may also be how long something takes ("5 uur"), a number of things ("rond 11") or money ("11.30"). */
  sure: boolean;
  /** "voor half 12". */
  before: boolean;
}

/** A clock time that a part of the day makes exact. */
export interface SaidTime extends Span {
  /** The words as typed: "vanavond half 12" when they stand side by side, else only the clock time. */
  words: string;
  partWords: string;
  part: Part;
  /** Minutes from the start of the day the part belongs to: 1410 is 23:30, 1440 the midnight after it. */
  minutes: number;
  /** See daysAhead. */
  days: number | null;
  /** The moment itself, when the words say which day and it is still ahead. */
  at: string | null;
  /** False when the clock time stands apart from the part of the day, and may belong to something else in the note. */
  beside: boolean;
  /** See Clock. */
  sure: boolean;
  before: boolean;
  /** Part of a question or news: "vragen of ze vanavond om 11 uur kan". */
  inside: boolean;
  /** It can only be the moment of the to-do: no deadline, no end of something, and not inside a question. */
  isWhen: boolean;
}

function clocksIn(text: string): Clock[] {
  const found: Clock[] = [];
  for (const m of text.matchAll(CLOCK)) {
    const g = m.groups as Record<string, string | undefined>;
    const raw = g.hour!.toLowerCase();
    const hour = HOURS[raw] ?? Number(raw);
    const minute = Number(g.minute ?? 0);
    const spoken = Boolean(g.min ?? g.half);
    if (minute > 59 || hour * 60 + minute > DAY || (spoken && (hour < 1 || hour > 12 || minute > 0))) continue;
    const unit = g.unit ?? g.about;
    let sure = true;
    if (!spoken && !g.dot && !(g.at && unit) && !/^(?:o|[ap])/i.test(unit ?? '')) {
      // Only a number, with "uur" or a word like "om" or "rond". "om een afspraak" is none, and
      // "vanavond 2 uur sporten" is how long it takes.
      const digits = /\d/.test(raw);
      if (!unit && !(digits && (g.at ?? g.near ?? g.before))) continue;
      if (!g.at && hour < 5) continue;
      sure = Boolean(g.at) || (Boolean(unit) && hour > 5);
    } else if (g.dot === '.' && !g.at && !unit) sure = false;
    let minutes = hour * 60 + minute;
    if (g.half) minutes += g.past ? 30 : -30;
    if (g.min) minutes += MINUTES[g.min.toLowerCase()]! * (/^(?:voor|to)$/i.test(g.way!) ? -1 : 1);
    const exact = !spoken && (hour > 12 || hour === 0);
    found.push({ start: m.index, end: m.index + m[0].length, minutes: exact ? minutes : (minutes + DAY) % (DAY / 2), exact, sure, before: Boolean(g.before) });
  }
  return found;
}

/** "over 6 uur", "in 3 hours": how long until, not a clock time. */
const UNTIL = /(?<!\p{L})(?:over|in|binnen|within|for|duurt|takes)\s+$/iu;

/**
 * Every clock time written outside quotation marks that is surely one ("om 10 uur", "half 12",
 * "17:30"), with its minutes on the 12-hour clock (or the 24-hour one when it is exact).
 */
export function clockTimes(text: string): { start: number; end: number; words: string; minutes: number; exact: boolean }[] {
  const open = text.replace(QUOTED, (quote) => '|'.repeat(quote.length));
  return clocksIn(open)
    .filter((c) => c.sure && !UNTIL.test(open.slice(0, c.start)))
    .map((c) => ({ start: c.start, end: c.end, words: text.slice(c.start, c.end), minutes: c.minutes, exact: c.exact }));
}

/** What may stand between a part of the day and its clock time. */
const BETWEEN = /^\s+(?:(?:laat|vroeg|ergens|late|early)\s+)*$/iu;
/** "voor vanavond half 12" is a deadline. */
const DEADLINE = new RegExp(String.raw`(?<!\p{L})(?:${BEFORE}|deadline)[\s:]*$`, 'iu');
/** "van 8 tot 10 uur vanavond" starts at 8. */
const RANGE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:\d{1,2}|${Object.keys(HOURS).join('|')})\s*(?:[-–/]|tot|t/m|en|of|to|till|until|and|or)\s*$`, 'iu');
/** What a question or news starts with. A time halfway it is part of it, and says nothing about the reminder. */
const CLAUSE = /(?<!\p{L})(?:of|dat|hoe|wat|waar|wanneer|if|whether|that|how|what|where|when)(?!\p{L})/iu;
/** "herinner me eraan dat ik vanavond om 11 uur …": no news, but the to-do itself. */
const REMINDS = /(?<!\p{L})(?:herinner|remind|vergeet|vergeten|forget|zorg|zorgen|denk|make\s+sure)(?:\s+(?:me|mij|er|eraan|ervoor|aan|even))*\s+(?:dat|that)(?!\p{L})/giu;
/** "Bram bellen over de afspraak om 11 uur": a time after this is mostly that of the appointment. */
const ABOUT = /(?<!\p{L})(?:over|about)(?!\p{L})/iu;

/** A number of minutes from the start of a local day, as a moment. */
function momentOf(day: string, minutes: number, timeZone: string): string {
  const clock = new Date(minutes * 60_000).toISOString().slice(11, 16);
  return fromInputValue(`${addDays(day, Math.floor(minutes / DAY))}T${clock}`, timeZone)!;
}

/** The moment, when the words say which day and it is still ahead. */
function ahead(part: Part, days: number | null, minutes: number, capturedAt: Date, timeZone: string): string | null {
  if (days === null) return null;
  // In the morning "vannacht" is mostly the night that is over.
  const { hour } = toWallTime(capturedAt, timeZone);
  if (part === 'night' && days === 0 && hour >= 5 && hour < 12) return null;
  const day = addDays(localDate(capturedAt, timeZone), days);
  // Shortly after midnight "vannacht om 3 uur" is still this same night.
  const from = days === 0 && minutes >= DAY ? [addDays(day, -1), day] : [day];
  return from.map((d) => momentOf(d, minutes, timeZone)).find((iso) => iso > capturedAt.toISOString()) ?? null;
}

/** A text of the same length in which a piece can no longer be read. */
export const blank = (text: string, { start, end }: Span): string => text.slice(0, start) + '|'.repeat(end - start) + text.slice(end);

/** An hour of talking can hold hundreds of clock times, and the Worker gets little time per request. More than this is a story, not a moment. */
const MOST = 20;

/** Every clock time that a part of the day makes exact, and whether that is the only thing in the capture that says when. */
function find(text: string, capturedAt: Date, timeZone: string): { said: SaidTime[]; only: boolean } {
  // A time in a message to send is part of the message.
  const open = text.replace(QUOTED, (quote) => '|'.repeat(quote.length));
  const parts = (Object.keys(PARTS) as Part[])
    .flatMap((part) => [...open.matchAll(PARTS[part])].map((m) => ({ part, start: m.index, end: m.index + m[0].length })))
    .sort((a, b) => a.start - b.start);
  const clocks = clocksIn(parts.reduce(blank, open));
  const said: SaidTime[] = [];
  for (const clock of clocks.slice(0, MOST)) {
    const next = parts.find((p) => (p.end <= clock.start ? BETWEEN.test(open.slice(p.end, clock.start)) : /^\s+$/.test(open.slice(clock.end, p.start))));
    // Else the one before it: "vanavond de oven uit om half 12".
    const part = next ?? parts.filter((p) => p.end <= clock.start).at(-1) ?? parts[0];
    if (!part) continue;
    const between = open.slice(part.end <= clock.start ? part.end : 0, clock.start);
    if (!next && (CLAUSE.test(between) || ABOUT.test(between))) continue;
    const [from, to] = RUNS[part.part];
    let minutes = clock.minutes;
    while (minutes < from) minutes += clock.exact ? DAY : DAY / 2;
    if (minutes >= to) continue;
    const beside = next !== undefined;
    const both = { start: Math.min(clock.start, part.start), end: Math.max(clock.end, part.end) };
    const before = open.slice(0, both.start).replace(REMINDS, ' ');
    const inside = ABOUT.test(before) || (CLAUSE.test(before) && /[\p{L}\p{N}]/u.test(open.slice(both.end)));
    const partWords = text.slice(part.start, part.end);
    const days = daysAhead(partWords);
    said.push({
      start: clock.start,
      end: clock.end,
      words: beside ? text.slice(both.start, both.end) : text.slice(clock.start, clock.end),
      partWords,
      part: part.part,
      minutes,
      days,
      at: ahead(part.part, days, minutes, capturedAt, timeZone),
      beside,
      sure: clock.sure,
      before: clock.before,
      inside,
      isWhen: beside && clock.sure && !clock.before && !DEADLINE.test(before) && !RANGE.test(open.slice(0, clock.start)) && !inside,
    });
  }
  const alone = said.length === 1 && clocks.length === 1 && parts.length === 1;
  return { said, only: alone && !bareWords(blank(blank(open, clocks[0]!), parts[0]!)).some(saysWhen) };
}

/** Whether another word is about time too. A plain number counts things ("2 pillen"); a month or a unit next to it says so by itself. */
const saysWhen = (word: string): boolean => !/^\d+$/.test(word) && !Object.hasOwn(HOURS, word) && (isTimeWord(word) || /^(?:dagen|days)$/.test(word));

/** Every clock time in a capture that a part of the day makes exact, in the order written. */
export const saidTimes = (text: string, capturedAt: Date, timeZone: string): SaidTime[] => find(text, capturedAt, timeZone).said;

/**
 * Holds the model to what was said. When a part of the day and one clock time are all the capture
 * says about time, a reminder the model made of them can't be for 11:30, or for tomorrow. Returns
 * what to do with each time it gave: one that fits stays as it is.
 */
export function heldToWords(text: string, capturedAt: Date, settings: Settings): (time: string, use: 'reminder' | 'deadline') => string {
  const { timeZone } = settings;
  const found = find(text, capturedAt, timeZone);
  const said = found.only ? found.said[0] : undefined;
  if (!said) return (time) => time;
  const now = capturedAt.toISOString();
  const today = localDate(capturedAt, timeZone);
  const [from, to] = RUNS[said.part];

  const hold = (time: string): string => {
    const [day = '', clock = ''] = toInputValue(time, timeZone).split('T');
    if (!said.isWhen) {
      // The clock time can be about something else ("vanavond de was doen, de film is om 11 uur"),
      // so any moment in that part of the day is fine.
      const minutes = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
      const fits = [minutes, minutes + DAY].some((m) => m >= from && m < to && (said.days === null || addDays(today, said.days + Math.floor(m / DAY)) === day));
      if (time > now && fits) return time;
      if (!said.at && said.days !== null) return time;
    }
    // For "vrijdagavond" the model read the day off the calendar. After midnight code can't tell
    // whether it already went on to the next date, so then its answer stays.
    const held = said.at ?? (said.minutes < DAY ? momentOf(day, said.minutes, timeZone) : time);
    return held > now ? held : time;
  };
  return (time, use) => {
    const held = hold(time);
    // A deadline at midnight is the end of the day before: there the app has to show it.
    return use === 'deadline' && said.minutes === DAY && held === said.at ? addDays(localDate(new Date(held), timeZone), -1) : held;
  };
}
