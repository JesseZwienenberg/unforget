// Something with a time is never a grocery (Jesse, 24 Dec): "8:30 folie kopen" landed on the
// shopping list. With a time he wants to be told at that moment, so it is a to-do. Done by code:
// the prompt, which gets worse at other captures with every rule added to it, stays as it is.
import { parseCapture } from '../../../shared/src/parse';
import { clockTimes } from './daypart';
import { oneBesideGroceries } from './one';
import type { SortedItem } from './output';

const WEEKDAY = 'maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag';
const WEEKDAY_EN = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const PART_EN = String.raw`(?:\s+(?:morning|afternoon|evening|night))?`;
/** A day or a part of it, with the small word in front that belongs to it. */
const DAY = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:(?:op|voor|uiterlijk|on|by|before)\s+)?(?:` +
    String.raw`van(?:morgen|ochtend|middag|avond|nacht|daag)|(?:over)?morgen(?:ochtend|middag|avond|vroeg)?|` +
    String.raw`(?:(?:volgende|komende|aanstaande)\s+)?(?:${WEEKDAY})(?:ochtend|middag|avond)?|(?:dit|komend)\s+weekend|` +
    String.raw`['’‘]s\s+(?:ochtends|morgens|middags|avonds)|` +
    String.raw`today|tonight|tomorrow${PART_EN}|this\s+(?:morning|afternoon|evening|weekend)|(?:next\s+)?(?:${WEEKDAY_EN})${PART_EN})(?![\p{L}\p{N}])`,
  'giu',
);

/** The capture without its time, or as typed when it names several: then the title has to say which is what. */
function withoutTime(text: string, capturedAt: Date | undefined, relative: boolean): string {
  const typed = text.trim();
  // "over een uur": the phone reads that, and knows what is left.
  if (relative && capturedAt) return parseCapture(typed, capturedAt, {}).title;
  const clocks = clockTimes(typed);
  const days = [...typed.matchAll(DAY)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  if (clocks.length > 1 || days.length > 1) return typed;
  let left = typed;
  for (const { start, end } of [...clocks, ...days].sort((a, b) => b.start - a.start)) left = `${left.slice(0, start)} ${left.slice(end)}`;
  const tidy = left
    .replace(/[ \t]+/g, ' ')
    .replace(/ (?=[,.;:!?])/g, '')
    .replace(/^[\s,.;:–-]+|[\s,;:–-]+$/g, '');
  return /\p{L}/u.test(tidy) ? tidy : typed;
}

export interface When {
  text: string | undefined;
  capturedAt: Date | undefined;
  /** The reminder the phone worked out from a relative time. */
  deviceRemindAt: string | null;
  /** "Elke zaterdag" was read by code. */
  every: boolean;
  timeZone: string;
}

/**
 * The model's items, in which nothing with a time is a grocery.
 *
 * Only groceries, and a time anywhere: all of it is one Personal to-do in his own words, also when
 * the model gave the time to one of them ("18:00 melk en brood halen"). Next to something else,
 * the time is mostly that of the other thing ("melk, en morgen Bram bellen"), so only a grocery
 * that got a time itself moves.
 */
export function timedIsNoGrocery(items: SortedItem[], isGrocery: (item: SortedItem) => boolean, when: When): SortedItem[] {
  const timed = (item: SortedItem) => Boolean(item.remindAt ?? item.dueAt);
  const todo = (item: SortedItem): SortedItem => {
    const quantity = item.grocery?.quantity ?? 1;
    return { ...item, list: 'personal', grocery: null, title: quantity > 1 ? `${quantity} ${item.title}` : item.title };
  };
  if (!items.length || !items.every(isGrocery)) return items.map((i) => (isGrocery(i) && timed(i) ? todo(i) : i));

  const relative = when.deviceRemindAt !== null;
  if (!items.some(timed) && !relative && !when.every && !(when.text && clockTimes(when.text).length)) return items;
  const [one] = oneBesideGroceries(items.map(todo), () => false, when.text, when.timeZone);
  if (!one || !when.text?.trim()) return one ? [one] : items;
  // A time that became no reminder stays in the title, so it is not lost.
  const known = timed(one) || relative || when.every;
  return [{ ...one, title: known ? withoutTime(when.text, when.capturedAt, relative) : when.text.trim() }];
}
