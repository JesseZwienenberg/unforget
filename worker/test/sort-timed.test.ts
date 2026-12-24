// Something with a time is never a grocery (Jesse, 24 Dec). CI never calls the real model:
// the items here are what it answers.
import { describe, expect, it } from 'vitest';
import { parseCapture } from '../../shared/src/parse';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { ListId } from '../../shared/src/types';
import { saidIn, settleSaid } from '../src/sort/apply';
import type { SortedItem } from '../src/sort/output';

const S = DEFAULT_SETTINGS;
const NOW = new Date('2026-12-24T00:02:00.000Z'); // 01:02 in Amsterdam
const AT_830 = '2026-12-24T07:30:00.000Z';
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.95 };
const grocery = (name: string, more: Partial<SortedItem> = {}, quantity: number | null = null): SortedItem => ({
  ...base,
  title: name,
  list: 'groceries',
  grocery: { canonicalName: name, displayName: name, quantity, section: 'Household' },
  ...more,
});
const settled = (text: string, items: SortedItem[], fixedList: ListId | null = null) =>
  settleSaid(items, saidIn(text, fixedList), fixedList, parseCapture(text, NOW, {}).remindAt, S, { text, capturedAt: NOW });

describe('something with a time is never a grocery', () => {
  it('"8:30 folie kopen" is a Personal to-do with its reminder and his own words', () => {
    expect(settled('8:30 folie kopen', [grocery('folie', { remindAt: AT_830 })])).toEqual([
      expect.objectContaining({ list: 'personal', title: 'Folie kopen', remindAt: AT_830, grocery: null, unsorted: false }),
    ]);
  });

  it('also when the model dropped the time: then it stays in the title', () => {
    expect(settled('8:30 folie kopen', [grocery('folie')])).toEqual([expect.objectContaining({ list: 'personal', title: '8:30 folie kopen', grocery: null })]);
  });

  it.each([
    ['morgen melk halen', 'Melk halen'],
    ['melk halen morgenavond', 'Melk halen'],
    ['zaterdag om half 11 2 pakken melk', '2 pakken melk'],
    ['tomorrow morning at 9 buy milk', 'Buy milk'],
    ['vanavond melk en zaterdag brood', 'Vanavond melk en zaterdag brood'],
  ])('%s → %s', (text, title) => {
    const [item, ...more] = settled(text, [grocery('melk', { remindAt: '2026-12-26T09:30:00.000Z' })]);
    expect(more).toEqual([]);
    expect(item).toMatchObject({ list: 'personal', title, grocery: null });
    expect(item!.remindAt).not.toBeNull();
  });

  it('a deadline is a time too', () => {
    expect(settled('voor vrijdag melk kopen', [grocery('melk', { dueAt: '2026-12-25' })])).toEqual([expect.objectContaining({ list: 'personal', title: 'Melk kopen', dueAt: '2026-12-25' })]);
  });

  it('several products with one time are one to-do, also when only one of them got the time', () => {
    expect(settled('8:30 melk en brood halen', [grocery('melk', { remindAt: AT_830 }), grocery('brood')])).toEqual([
      expect.objectContaining({ list: 'personal', title: 'Melk en brood halen', remindAt: AT_830 }),
    ]);
  });

  it('a relative time, read by the phone', () => {
    expect(settled('over een uur melk halen', [grocery('melk')])).toEqual([expect.objectContaining({ list: 'personal', title: 'Melk halen', remindAt: '2026-12-24T01:02:00.000Z' })]);
  });

  it('something that repeats', () => {
    expect(settled('elke zaterdag 10:00 melk kopen', [grocery('melk', { remindAt: '2026-12-25T09:00:00.000Z' })])).toEqual([
      expect.objectContaining({ list: 'personal', title: 'Melk kopen', repeat: 'weekly:6@10:00', remindAt: '2026-12-26T09:00:00.000Z' }),
    ]);
    expect(settled('elke zaterdag melk kopen', [grocery('melk')])).toEqual([expect.objectContaining({ list: 'personal', title: 'Melk kopen', repeat: 'weekly:6@07:45' })]);
  });

  it('next to something else, groceries stay when the time is that of the other thing', () => {
    const items = settled('melk en morgen 8:30 Bram bellen', [grocery('melk'), { ...base, title: 'Bram bellen', remindAt: '2026-12-25T07:30:00.000Z' }]);
    expect(items.map((i) => [i.list, i.title])).toEqual([['groceries', 'Melk'], ['personal', 'Bram bellen']]);
  });

  it('next to something else, a grocery with a time of its own joins that to-do', () => {
    const items = settled('melk, 8:30 2 rollen folie kopen en Bram bellen', [grocery('melk'), grocery('rollen folie', { remindAt: AT_830 }, 2), { ...base, title: 'Bram bellen' }]);
    expect(items.map((i) => [i.list, i.title, i.remindAt])).toEqual([['groceries', 'Melk', null], ['personal', '2 rollen folie, Bram bellen', AT_830]]);
  });

  it('without a time nothing changes, and numbers are no time', () => {
    for (const text of ['folie kopen', '2 pakken melk', 'melk 1.50', '500 gram gehakt']) {
      expect(settled(text, [grocery('melk')])).toEqual([expect.objectContaining({ list: 'groceries', title: 'Melk' })]);
    }
  });

  it('the Groceries prefix still wins', () => {
    expect(settled('8:30 folie', [grocery('folie', { remindAt: AT_830 })], 'groceries')).toEqual([expect.objectContaining({ list: 'groceries', remindAt: AT_830 })]);
  });
});
