// "Elke ochtend 8 uur …, blijf herinneren": what code reads from it, and what becomes of the item.
// CI never calls the real model: its answers are written out by hand.
import { describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { saidIn, settleSaid, sortCapture } from '../src/sort/apply';
import { readEvery } from '../src/sort/every';
import type { SortedItem } from '../src/sort/output';
import { sync } from '../src/sync';
import { createTestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const AT = new Date('2026-12-23T14:00:00+01:00'); // a Wednesday
const rule = (text: string) => {
  const { every } = readEvery(text);
  return every && `${every.every}${every.days.length ? `:${every.days.join()}` : ''}`;
};

describe('how often', () => {
  it.each([
    ['elke ochtend 8 uur medicijnen', 'day', 'morgenochtend 8 uur medicijnen'],
    ['pillen innemen elke avond', 'day', 'pillen innemen morgenavond'],
    ['dagelijks om 9 uur vitamine D', 'day', 'morgen om 9 uur vitamine D'],
    ['every morning at 8 pills', 'day', 'tomorrow morning at 8 pills'],
    ['elke dinsdagavond 20:00 bak buiten', 'week:2', 'morgenavond 20:00 bak buiten'],
    ['elke maandag, woensdag en vrijdag om 7 uur rennen', 'week:1,3,5', 'morgen om 7 uur rennen'],
    ['elke week op vrijdag uren inleveren', 'week:5', 'morgen uren inleveren'],
    ['every Monday and Thursday at 7 gym bag', 'week:1,4', 'tomorrow at 7 gym bag'],
    ['elke werkdag 17:00 uren', 'week:1,2,3,4,5', 'morgen 17:00 uren'],
    ['elk weekend planten water geven', 'week:6', 'dit weekend planten water geven'],
    ['elke 25e van de maand factuur', 'month:25', 'morgen factuur'],
    ['op de 1e van elke maand filters', 'month:1', 'morgen filters'],
    ['every month on the 15th pay rent', 'month:15', 'tomorrow pay rent'],
    ['herinner me eraan dat ik elke avond mijn lenzen uitdoe', 'day', 'herinner me eraan dat ik morgenavond mijn lenzen uitdoe'],
  ])('%s', (text, expected, forSorter) => {
    expect(rule(text)).toBe(expected);
    expect(readEvery(text).text).toBe(forSorter);
  });

  it.each([
    'Anouk vragen of ze elke dinsdag traint',
    'ik vraag me af waarom Bram elke dag te laat is',
    'elke 2 weken papier buiten zetten',
    'elke ochtend en avond pillen',
    'elke dag om 8 uur en elke avond pillen',
    'elke eerste maandag van de maand sirene',
    'elke dag behalve zondag brood halen',
    'elke 32e van de maand iets',
    'Bram appen "elke dag een beetje beter"',
    'morgen 8 uur pillen',
    `elke dag ${'woord '.repeat(60)}`,
  ])('left as typed: %s', (text) => {
    expect(readEvery(text)).toEqual({ text, standIn: null, every: null, nag: false });
  });
});

describe('keep reminding', () => {
  it.each([
    ['om 8 uur pillen, blijf herinneren', 'om 8 uur pillen'],
    ['om 8 uur pillen en blijf me eraan herinneren', 'om 8 uur pillen'],
    ['blijf me herinneren aan pillen om 8 uur', 'pillen om 8 uur'],
    ['keep reminding me to call mum at 3', 'call mum at 3'],
    ["pills at 8, keep bugging me until it's done", 'pills at 8'],
  ])('%s', (text, rest) => {
    expect(readEvery(text)).toMatchObject({ text: rest, nag: true });
  });
  it.each(['blijf herinneren', 'Bram zeggen dat hij me moet blijven herinneren', 'Sanne appen "blijf me herinneren"'])('left as typed: %s', (text) => {
    expect(readEvery(text)).toMatchObject({ text, nag: false });
  });
});

describe('what becomes of the item', () => {
  const settled = (text: string, item: Partial<SortedItem>, fixed: 'personal' | null = null) =>
    settleSaid([{ title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }], saidIn(text, fixed), fixed, null, S, { text, capturedAt: AT })[0]!;

  it('the clock time of the model and the days of the code make the rule', () => {
    const item = settled('elke dinsdag 20:00 bak buiten, blijf herinneren', { title: 'bak buiten', remindAt: '2026-12-24T19:00:00.000Z' });
    expect(item).toMatchObject({ title: 'Bak buiten', repeat: 'weekly:2@20:00', remindAt: '2026-12-29T19:00:00.000Z', nag: true });
  });
  it('starts today when that time is still to come', () => {
    expect(settled('elke avond 22:00 lenzen uit', { title: 'lenzen uit', remindAt: '2026-12-24T21:00:00.000Z' })).toMatchObject({ repeat: 'daily@22:00', remindAt: '2026-12-23T21:00:00.000Z' });
  });
  it.each([
    ['elke dag om 8 uur pillen', '2026-12-23T19:00:00.000Z', 'daily@08:00'],
    ['elke dag om 8 uur pillen', '2026-12-24T07:00:00.000Z', 'daily@08:00'],
    ['elke dag half 8 pillen', '2026-12-23T18:30:00.000Z', 'daily@07:30'],
    ['every day at 7 pills', '2026-12-23T18:00:00.000Z', 'daily@07:00'],
    ['elke dag om 3 uur thee', '2026-12-24T02:00:00.000Z', 'daily@15:00'],
    ['elke dag om 12 uur lunch', '2026-12-24T11:00:00.000Z', 'daily@12:00'],
    ['elke dag 20:00 pillen', '2026-12-23T19:00:00.000Z', 'daily@20:00'],
    ['every day at 8pm pills', '2026-12-23T19:00:00.000Z', 'daily@20:00'],
    ['elke avond om 8 uur pillen', '2026-12-24T19:00:00.000Z', 'daily@20:00'],
    ["elke dag 's avonds om 8 uur pillen", '2026-12-23T19:00:00.000Z', 'daily@20:00'],
    ['elke dinsdagavond 8 uur bak buiten', '2026-12-24T19:00:00.000Z', 'weekly:2@20:00'],
  ])('a bare hour: %s, read as %s', (text, remindAt, repeat) => {
    expect(settled(text, { title: 'pillen', remindAt }).repeat).toBe(repeat);
  });
  it('without a clock time: the morning; "elke week" and "elke maand" count from today', () => {
    expect(settled('elke dag pillen', { title: 'pillen' })).toMatchObject({ repeat: 'daily@07:45', remindAt: '2026-12-24T06:45:00.000Z' });
    expect(settled('elke week planten', { title: 'planten' })).toMatchObject({ repeat: 'weekly:3@07:45', remindAt: '2026-12-30T06:45:00.000Z' });
    expect(settled('elke maand filters', { title: 'filters' })).toMatchObject({ repeat: 'monthly:23@07:45' });
  });
  it('the word put in never stays in the title', () => {
    expect(settled('pillen elke ochtend', { title: 'pillen morgenochtend', remindAt: '2026-12-24T06:45:00.000Z' }).title).toBe('Pillen');
  });
  it('a clock time that came back as a deadline is the reminder', () => {
    expect(settled('elke vrijdag voor 17:00 uren inleveren', { title: 'uren inleveren', list: 'work', dueAt: '2026-12-24T16:00:00.000Z' })).toMatchObject({ repeat: 'weekly:5@17:00', dueAt: null });
  });
  it('a thought keeps his words and gets no time he never said', () => {
    const text = 'elke dinsdag traint Anouk tegenwoordig';
    const item = settled(text, { title: 'morgen traint Anouk tegenwoordig', list: 'thoughts', topic: 'Anouk', remindAt: '2026-12-24T06:45:00.000Z' });
    expect(item).toMatchObject({ title: 'Elke dinsdag traint Anouk tegenwoordig', remindAt: null });
    expect(item.repeat).toBeUndefined();
  });
  it('keep reminding without a time: nothing to remind of, so the words stay', () => {
    const item = settled('belasting regelen, blijf herinneren', { title: 'belasting regelen, blijf herinneren' });
    expect(item.nag).toBeUndefined();
    expect(item.title).toContain('blijf herinneren');
  });
  it('is not read after the Groceries, Thoughts or Info prefix', () => {
    expect(saidIn('elke dag melk', 'groceries').every).toBeNull();
    expect(saidIn('elke dag pillen', 'personal').every).not.toBeNull();
  });
});

it('end to end: the sorter sees one time, the item on the phone repeats', async () => {
  const db = createTestD1();
  let n = 0;
  const { capture, item } = createCapture('elke ochtend 8 uur medicijnen innemen, blijf herinneren', 'typed', AT, S, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`);
  await sync(db.d1, { since: 0, captures: [capture], items: [item], settings: null }, AT);
  let seen = '';
  const sorter = async (input: { text: string }) => {
    seen = input.text;
    const answer = { title: 'medicijnen innemen', list: 'personal', topic: null, remindAt: '2026-12-24T08:00:00+01:00', dueAt: null, grocery: null, confidence: 0.95 };
    return { output: { items: [answer] }, tokens: { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 } };
  };
  expect(await sortCapture({ db: db.d1, sorter, settings: S, now: AT }, capture.id, 1000)).toBe('sorted');
  expect(seen).toBe('morgenochtend 8 uur medicijnen innemen');
  const { items } = await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, AT);
  expect(items).toEqual([expect.objectContaining({ title: 'Medicijnen innemen', remindAt: '2026-12-24T07:00:00.000Z', repeat: 'daily@08:00', nag: true })]);
});
