// A clock time that did not become the reminder or deadline is part of what Jesse wants to do or
// say, and must reach the title (checked by code). CI never calls the real model: the model's
// answers are written out by hand.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { settle } from '../src/sort/apply';
import { clockTimes } from '../src/sort/daypart';
import type { SortedItem } from '../src/sort/output';

const S = DEFAULT_SETTINGS;
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
const AT = new Date('2026-12-16T09:00:00+01:00');
const DEMI = 'vanavond tegen Demi zeggen dat we om 10 uur bij het station afspreken';

const title = (item: Partial<SortedItem>, text: string, deviceRemindAt: string | null = null) =>
  settle([{ ...base, ...item }], null, deviceRemindAt, S, { text, capturedAt: AT })[0]!.title;

describe('clock times in a capture', () => {
  it('finds a clock time with its minutes', () => {
    expect(clockTimes(DEMI).map((c) => [c.words, c.minutes])).toEqual([['om 10 uur', 600]]);
    expect(clockTimes('afspraak half 12 bij de kapper').map((c) => c.minutes)).toEqual([690]);
    expect(clockTimes('trein van 17:30').map((c) => [c.minutes, c.exact])).toEqual([[1050, true]]);
  });

  it('skips how long until something, quoted words, money and plain numbers', () => {
    expect(clockTimes('over 6 uur de oven uit')).toEqual([]);
    expect(clockTimes('in 3 hours call mum')).toEqual([]);
    expect(clockTimes('Anouk appen "we zijn er om 10 uur"')).toEqual([]);
    expect(clockTimes('boete van 11.30 euro betalen')).toEqual([]);
    expect(clockTimes('2 pakken melk')).toEqual([]);
  });
});

describe('settling a capture with a clock time', () => {
  it('puts the time back where it stood when the model dropped it', () => {
    const item = { title: 'Demi zeggen dat we bij het station afspreken', remindAt: '2026-12-16T20:00:00+01:00' };
    expect(title(item, DEMI)).toBe('Demi zeggen dat we om 10 uur bij het station afspreken');
  });

  it('keeps the title when it still holds the time', () => {
    const item = { title: 'Demi zeggen dat we om 10 uur bij het station afspreken', remindAt: '2026-12-16T20:00:00+01:00' };
    expect(title(item, DEMI)).toBe(item.title);
  });

  it('lets the time go when it became the reminder, also on the other half of the clock', () => {
    expect(title({ title: 'Demi bellen', remindAt: '2026-12-16T10:00:00+01:00' }, 'om 10 uur Demi bellen')).toBe('Demi bellen');
    expect(title({ title: 'Oven uit', remindAt: '2026-12-16T23:30:00+01:00' }, 'vanavond half 12 oven uit')).toBe('Oven uit');
    expect(title({ title: 'Rapport inleveren', list: 'work', dueAt: '2026-12-17T17:30:00+01:00' }, 'rapport inleveren morgen 17:30')).toBe('Rapport inleveren');
  });

  it('adds it at the end when no word before it is in the title', () => {
    expect(title({ title: 'Kapper', remindAt: '2026-12-16T20:00:00+01:00' }, 'om half 12 morgen kapper, vanavond eraan denken')).toBe('Kapper om half 12');
  });

  it('works for a thought, and leaves a relative time the phone computed alone', () => {
    const thought = { title: 'Demi: we spreken af bij het station', list: 'thoughts' as const, remindAt: '2026-12-16T20:00:00+01:00' };
    expect(title(thought, 'vanavond Demi: we spreken om 10 uur af bij het station')).toContain('om 10 uur');
    expect(title({ title: 'Oven uit' }, 'over 6 uur oven uit', '2026-12-16T15:00:00+01:00')).toBe('Oven uit');
  });

  it('never touches Info; a grocery with a clock time is a to-do (24 Dec)', () => {
    const grocery = { title: 'Melk', list: 'groceries' as const, grocery: { canonicalName: 'melk', displayName: 'Melk', quantity: null, section: 'Food' } };
    expect(title(grocery, 'melk halen om 10 uur')).toBe('Melk halen om 10 uur');
  });
});
