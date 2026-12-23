// "Elke ochtend 8 uur pillen innemen, blijf herinneren": how often, and that it should keep
// reminding, read by code. The sorter gets the text as if it were for one time ("morgenochtend
// 8 uur pillen innemen"), so its prompt, which changes for the worse with every rule added to it,
// knows nothing of repeating. Afterwards the clock time it found and the days found here make the rule.
//
// Careful on purpose: a phrase that is part of a question, a story or quoted words, or that says
// something this can't do ("elke 2 weken", "elke ochtend en avond"), is left to the sorter as
// typed. Then nothing repeats, and the toast shows that.
import { isLong } from '../../../shared/src/long';
import { formatRepeat, parseRepeat, timeFrom, type Repeat } from '../../../shared/src/repeat';
import type { Settings } from '../../../shared/src/settings';
import { capitalizeFirst, QUOTED } from '../../../shared/src/text';
import { localClock, localDate } from '../../../shared/src/time';
import { clockTimes } from './daypart';
import type { SortedItem } from './output';

export interface Said {
  /** What the sorter gets, and what the item is made from. */
  text: string;
  /** The words put in for the phrase, which are not his ("morgenochtend"). */
  standIn: string | null;
  every: Pick<Repeat, 'every' | 'days'> | null;
  nag: boolean;
}

const EVERY = String.raw`(?:elke|elk|iedere|ieder|every|each)`;
const DAYS: Record<string, number> = {
  maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6, zondag: 7,
  monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7,
};
const DAY = `(?:${Object.keys(DAYS).join('|')})`;
const PART = String.raw`(?:\s?(?:ochtend|morgen|middag|avond)|\s(?:morning|afternoon|evening|night))`;
/** "maandag, woensdag en vrijdagavond" */
const DAY_LIST = String.raw`${DAY}s?(?:(?:\s*,\s*|\s+(?:en|and|&)\s+)(?:(?:op|on|${EVERY})\s+)?${DAY}s?)*(${PART}s?)?`;
/** "op de 15e", "on the 1st" */
const NTH = String.raw`(\d{1,2})\s?(?:e|de|ste|st|nd|rd|th)`;

const PHRASES: { re: string; read: (m: RegExpExecArray) => { every: Repeat['every']; days: number[]; part?: string } | null }[] = [
  { re: String.raw`(?:${EVERY}\s+(?:werkdag|doordeweekse\s+dag|weekday|workday|working\s+day))`, read: () => ({ every: 'week', days: [1, 2, 3, 4, 5] }) },
  { re: String.raw`(?:${EVERY}\s+weekend)`, read: () => ({ every: 'week', days: [6], part: 'weekend' }) },
  { re: String.raw`(?:(?:${EVERY}\s+week|wekelijks|weekly)\s+(?:(?:op|on)\s+)?|${EVERY}\s+)${DAY_LIST}`, read: (m) => ({ every: 'week', days: daysIn(m[0]), part: m[1] }) },
  { re: String.raw`(?:(?:${EVERY}\s+maand|maandelijks|every\s+month|monthly)\s+(?:op|on)\s+(?:de|the)\s+${NTH})`, read: (m) => monthly(m[1]) },
  { re: String.raw`(?:(?:op\s+(?:de\s+)?|on\s+(?:the\s+)?)?${EVERY}\s+${NTH}(?:\s+dag|\s+day)?\s+(?:van|of)\s+(?:de|the)\s+(?:maand|month))`, read: (m) => monthly(m[1]) },
  { re: String.raw`(?:(?:op\s+)?(?:de\s+|the\s+)?${NTH}(?:\s+dag|\s+day)?\s+(?:van|of)\s+${EVERY}\s+(?:maand|month))`, read: (m) => monthly(m[1]) },
  { re: String.raw`(?:${EVERY}\s+(?:dag|day)|dagelijks|daily)`, read: () => ({ every: 'day', days: [] }) },
  { re: String.raw`(?:${EVERY}\s+(ochtend|morgen|middag|avond|morning|afternoon|evening|night))`, read: (m) => ({ every: 'day', days: [], part: m[1] }) },
  { re: String.raw`(?:${EVERY}\s+week|wekelijks|weekly)`, read: () => ({ every: 'week', days: [] }) },
  { re: String.raw`(?:${EVERY}\s+(?:maand|month)|maandelijks|monthly)`, read: () => ({ every: 'month', days: [] }) },
];

const daysIn = (text: string): number[] => [...new Set([...text.toLowerCase().matchAll(new RegExp(DAY, 'g'))].map((m) => DAYS[m[0]]!))].sort();
const monthly = (n: string | undefined) => (Number(n) >= 1 && Number(n) <= 31 ? { every: 'month' as const, days: [Number(n)] } : null);

/** After the phrase, something that makes it another rule: "en avond", "behalve zondag", "van 9 tot 5". */
const MORE = /^\s*(?:,\s*)?(?:(?:en|and|&)\s+(?:'s\s+)?(?:ochtend|morgen|middag|avond|nacht|morning|afternoon|evening|night)|behalve|except|tot\b|until\b|t\/m)/iu;
/** Before it, a word that makes it part of a question or a story. */
const INSIDE = /(?<![\p{L}\p{N}])(?:of|dat|waarom|hoe|wat|wie|omdat|als|die|if|whether|that|why|how|what|who|because|when)(?![\p{L}\p{N}])/iu;
/** Openings that only ask for the reminder: the "dat" in them is no story. */
const OPENING = /(?:herinner\s+(?:me|mij)(?:\s+er)?\s?(?:aan|eraan)?|niet\s+vergeten|vergeet\s+niet|remind\s+me|don'?t\s+forget)\s+(?:dat|that)(?![\p{L}\p{N}])/giu;

/** "blijf me eraan herinneren", "keep bugging me until it's done" */
const NAG = /(?<![\p{L}\p{N}])(?:(?:en|and)\s+)?(?:blijf\s+(?:(?:me|mij|er|eraan|hieraan|aan|maar|hier)\s+)*(?:herinneren|zeuren)|keep\s+(?:reminding|bugging|nagging|pestering)(?:\s+me)?)(?:\s+(?:eraan|hieraan|about\s+(?:it|this)))?(?:\s+(?:tot(?:dat)?|until|till)\s+(?:ik\s+het\s+(?:heb\s+)?(?:gedaan|afgevinkt)(?:\s+heb)?|het\s+(?:klaar|gedaan|af)\s+is|i(?:'ve|\s+have)?\s+(?:do|did|done)\s+it|it(?:'s|\s+is)\s+done))?(?![\p{L}\p{N}])/giu;
/** Left at the start once that is gone: "blijf me herinneren aan pillen", "keep reminding me to call". */
const LINK = /^\s*[,.;:–-]*\s*(?:(?:om\s+te|aan|dat\s+ik|to|about|that\s+i)(?![\p{L}\p{N}]))?\s*/iu;

const tidy = (text: string) => text.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/([,;:])(?:\s*[,.;:])+/g, '$1').replace(/^[\s,.;:–-]+|[\s,;:–-]+$/gu, '').trim();

/** Where quoted words stand: nothing in there is an instruction. */
const quotes = (text: string): [number, number][] => [...text.matchAll(QUOTED)].map((m) => [m.index, m.index + m[0].length]);
const outside = (text: string, m: RegExpMatchArray) => !quotes(text).some(([from, to]) => m.index! < to && m.index! + m[0].length > from);

/** Reads the phrases out of a capture. A long message keeps every word, so nothing is read from it. */
export function readEvery(typed: string): Said {
  const none: Said = { text: typed, standIn: null, every: null, nag: false };
  if (isLong(typed)) return none;
  let text = typed;
  let nag = false;
  const asked = [...text.matchAll(NAG)].filter((m) => outside(text, m) && !INSIDE.test(text.slice(0, m.index).replace(OPENING, '')));
  if (asked.length === 1) {
    const [m] = asked;
    const before = text.slice(0, m!.index);
    const after = text.slice(m!.index! + m![0].length);
    const rest = tidy(before.trim() ? `${before} ${after}` : after.replace(LINK, ''));
    if (rest) [text, nag] = [rest, true];
  }

  const all = PHRASES.flatMap(({ re, read }) => [...text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}'])${re}(?![\p{L}\p{N}])`, 'giu'))].map((m) => ({ m, read })));
  // The widest phrase at the first place; a second place says too much for one rule.
  all.sort((a, b) => a.m.index! - b.m.index! || b.m[0].length - a.m[0].length);
  const [first] = all;
  const every = first?.read(first.m as RegExpExecArray) ?? null;
  if (!first || !every) return nag ? { ...none, text, nag } : none;
  const start = first.m.index!;
  const end = start + first.m[0].length;
  const alone = all.every(({ m }) => m.index! < end);
  if (!alone || !outside(text, first.m) || MORE.test(text.slice(end)) || INSIDE.test(text.slice(0, start).replace(OPENING, ''))) return nag ? { ...none, text, nag } : none;

  // One time in its place, so the sorter reads the clock time as it always does.
  const part = (every.part ?? '').trim().toLowerCase().replace(/s$/, '');
  const english = /every|each|daily|weekly|monthly/i.test(first.m[0]);
  const standIn = part === 'weekend' ? (english ? 'this weekend' : 'dit weekend') : english ? `tomorrow${part ? ` ${part}` : ''}` : `morgen${part === 'morgen' ? 'ochtend' : part}`;
  return { text: tidy(`${text.slice(0, start)} ${standIn} ${text.slice(end)}`), standIn, every: { every: every.every, days: every.days }, nag };
}

/**
 * Puts what was read onto the sorted items: the one that is a to-do gets the rule and the switch.
 * Null when there is no such item (a thought, only groceries), or no time to keep reminding of:
 * then the text must be filed as he typed it.
 */
export function withEvery<T extends SortedItem>(items: readonly T[], said: Said, capturedAt: Date, settings: Settings): (T & { repeat?: string; nag?: boolean })[] | null {
  const { timeZone } = settings;
  const todo = items.find((i) => i.list === 'personal' || i.list === 'work');
  if (!todo) return null;
  const done: T & { repeat?: string; nag?: boolean } = { ...todo };
  if (said.every) {
    // A clock time after "voor" came back as a deadline: then that is when it reminds.
    const time = todo.remindAt ?? (todo.dueAt && todo.dueAt.length > 10 ? todo.dueAt : null);
    const clock = time ? inTheDay(localClock(new Date(time), timeZone), said.text) : settings.vagueTimes.morning;
    const today = localDate(capturedAt, timeZone);
    const { every } = said.every;
    // "Elke week" and "elke maand" without a day: counted from today.
    const days = said.every.days.length || every === 'day' ? said.every.days : every === 'week' ? [new Date(`${today}T00:00:00Z`).getUTCDay() || 7] : [Number(today.slice(8))];
    const rule = parseRepeat(formatRepeat({ every, days, clock }))!;
    done.repeat = formatRepeat(rule);
    done.remindAt = timeFrom(rule, capturedAt, timeZone).toISOString();
    done.dueAt = null;
    if (said.standIn) done.title = withoutWords(done.title, said.standIn);
  }
  if (said.nag) {
    if (!done.remindAt) return null;
    done.nag = true;
  }
  return items.map((i) => (i === todo ? done : i));
}

/** Says which half of the day it is. */
const HALF = /ochtend|middag|avond|nacht|morning|afternoon|evening|night|noon|(?<![\p{L}])[ap]\.?m(?![\p{L}])/iu;

/**
 * "Elke dag om 8 uur" is 08:00. For something that happens once, a bare hour is the nearest one
 * still to come, and in the afternoon the model made this 20:00 (eval, 23 Dec). For something that
 * repeats, the moment of typing says nothing: 7 to 11 is the morning, 12 to 6 the afternoon.
 */
function inTheDay(clock: string, text: string): string {
  const clocks = clockTimes(text);
  const [said] = clocks;
  if (clocks.length !== 1 || !said || said.exact || HALF.test(text)) return clock;
  const half = 12 * 60;
  const found = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  const meant = said.minutes % half;
  if (found % half !== meant) return clock; // the model read another time: not ours to change
  const minutes = meant < 7 * 60 ? meant + half : meant;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The stand-in is not his word: it never stays in a title. */
function withoutWords(title: string, words: string): string {
  const left = tidy(title.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${words}(?![\p{L}\p{N}])`, 'giu'), ' '));
  return left ? capitalizeFirst(left) : title;
}
