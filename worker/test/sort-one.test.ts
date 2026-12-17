// Only groceries are split (Jesse, 17 Dec): everything else in a capture is one item, whatever the
// model makes of it. CI never calls the real model: a stand-in answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { ListId } from '../../shared/src/types';
import { settle, sortCapture } from '../src/sort/apply';
import { oneBesideGroceries } from '../src/sort/one';
import type { SortedItem } from '../src/sort/output';
import { SPOKEN_NOTE, SYSTEM_PROMPT, TOOL } from '../src/sort/prompt';
import { LONG_NOTE } from '../src/sort/whole';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
const grocery = (name: string, canonicalName = name): SortedItem => ({
  ...base,
  title: name,
  list: 'groceries',
  grocery: { canonicalName, displayName: name, quantity: null, section: 'Food' },
});
const settled = (items: SortedItem[], text: string, fixedList: ListId | null = null) => settle(items, fixedList, null, S, { text });

// Made up, like the message Jesse reported (his own stays out of the repo): a time, a name, and
// what he wants to say to that person, in two sentences.
const MESSAGE = '9:00 Sanne nog bedankt voor de lift gisteren. Zonder jou had ik die trein nooit gehaald, echt top.';
const WORDS = MESSAGE.slice('9:00 '.length);
const NOW = new Date('2026-12-17T22:40:00.000Z'); // 23:40 in Amsterdam
const NINE = '2026-12-18T08:00:00.000Z'; // 09:00 the next morning

describe('one item beside the groceries', () => {
  it('leaves a capture alone that already is one item, or groceries and one item', () => {
    const one = [{ ...base, title: 'een' }];
    expect(oneBesideGroceries(one, (i) => i.list === 'groceries', 'een', S.timeZone)).toEqual(one);
    const mixed = [grocery('melk'), { ...base, title: 'bellen' }, grocery('brood')];
    expect(oneBesideGroceries(mixed, (i) => i.list === 'groceries', 'melk, bellen en brood', S.timeZone)).toEqual(mixed);
  });

  it('two to-dos are one item: the capture as typed, the first one’s list, and its times', () => {
    const items = settled(
      [
        { ...base, title: 'Jeroen bellen', list: 'work', remindAt: '2026-11-27T08:00:00.000Z' },
        { ...base, title: 'declaraties indienen', list: 'work', dueAt: '2026-11-30' },
      ],
      'morgen 9:00 Jeroen bellen en maandag declaraties indienen',
    );
    expect(items).toEqual([
      expect.objectContaining({ list: 'work', title: 'Morgen 9:00 Jeroen bellen en maandag declaraties indienen', remindAt: '2026-11-27T08:00:00.000Z', dueAt: '2026-11-30' }),
    ]);
  });

  it('takes the earliest reminder and the earliest deadline', () => {
    const items = settled(
      [
        { ...base, title: 'een', remindAt: '2026-11-28T09:00:00.000Z', dueAt: '2026-12-02' },
        { ...base, title: 'twee', remindAt: '2026-11-27T09:00:00.000Z', dueAt: '2026-12-01T10:00:00.000Z' },
        { ...base, title: 'drie', dueAt: '2026-12-01' },
      ],
      'een twee drie',
    );
    expect(items).toEqual([expect.objectContaining({ remindAt: '2026-11-27T09:00:00.000Z', dueAt: '2026-12-01T10:00:00.000Z' })]);
  });

  it('groceries stay where they are; the rest is one item with the model’s titles one after the other', () => {
    const items = settled([grocery('melk', 'milk'), { ...base, title: 'Bram bellen' }, grocery('brood', 'bread'), { ...base, title: 'fiets maken' }], 'melk, Bram bellen, brood en fiets maken');
    expect(items.map((i) => [i.list, i.title])).toEqual([
      ['groceries', 'Melk'],
      ['personal', 'Bram bellen, fiets maken'],
      ['groceries', 'Brood'],
    ]);
  });

  it('a prefix decides what is a grocery: with w everything is one item, with g every grocery stays', () => {
    const answer = [grocery('melk'), { ...base, title: 'bellen' }];
    expect(settled(answer, 'melk en bellen', 'work')).toEqual([expect.objectContaining({ list: 'work', title: 'Melk en bellen' })]);
    expect(settled(answer, 'melk en bellen', 'groceries').map((i) => [i.list, i.title])).toEqual([
      ['groceries', 'Melk'],
      ['groceries', 'Bellen'],
    ]);
  });

  it('a grocery the model is unsure of is no grocery: it joins the rest', () => {
    const items = settled([{ ...grocery('blauw'), confidence: 0.3 }, { ...base, title: 'bellen' }], 'blauw bellen');
    expect(items).toEqual([expect.objectContaining({ list: 'personal', unsorted: true, title: 'Blauw bellen', grocery: null })]);
  });

  it('a thought takes a topic from a later thought when it has none itself', () => {
    const items = settled([{ ...base, list: 'thoughts', topic: null, title: 'een' }, { ...base, list: 'thoughts', topic: 'Bram', title: 'twee' }], 'een twee');
    expect(items).toEqual([expect.objectContaining({ list: 'thoughts', topic: 'Bram', title: 'Een twee' })]);
  });

  it('Info first: one Info item with the text exactly as typed', () => {
    const items = settled([{ ...base, list: 'info', topic: 'Codes', title: 'fietsslot 4821' }, { ...base, title: 'oude slot weggooien' }], 'fietsslot 4821 en het oude slot weggooien');
    expect(items).toEqual([expect.objectContaining({ list: 'info', title: 'Fietsslot 4821 en het oude slot weggooien', remindAt: null })]);
  });
});

describe('a message to someone, written to that person (Jesse, 17 Dec)', () => {
  it('as one thought, as the prompt asks: his words, without the time that became the reminder', () => {
    const items = settle([{ ...base, list: 'thoughts', topic: 'Sanne', title: WORDS, remindAt: NINE }], null, null, S, { text: MESSAGE, capturedAt: NOW, topics: ['Sanne'] });
    expect(items).toEqual([expect.objectContaining({ list: 'thoughts', topic: 'Sanne', title: WORDS, remindAt: NINE })]);
  });

  it('split by the model anyway: one item with every word and the reminder', () => {
    const asTodo = settled([{ ...base, title: 'Sanne bedanken voor de lift', remindAt: NINE }, { ...base, list: 'thoughts', topic: 'Sanne', title: 'Zonder jou had ik die trein nooit gehaald, echt top.' }], MESSAGE);
    expect(asTodo).toEqual([expect.objectContaining({ list: 'personal', title: MESSAGE, remindAt: NINE })]);
    const asThought = settled([{ ...base, list: 'thoughts', topic: 'Sanne', title: 'Sanne nog bedankt voor de lift gisteren.', remindAt: NINE }, { ...base, title: 'trein' }], MESSAGE);
    expect(asThought).toEqual([expect.objectContaining({ list: 'thoughts', topic: 'Sanne', title: MESSAGE, remindAt: NINE })]);
  });

  describe('from the phone to the list', () => {
    let n = 0;
    const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    let db: TestD1;
    beforeEach(() => {
      db = createTestD1();
    });

    it('a split answer is written as one item, in place of the phone’s own', async () => {
      const { capture, item } = createCapture(MESSAGE, 'typed', NOW, S, newId);
      await sync(db.d1, { since: 0, captures: [capture], items: [item], settings: null }, NOW);
      const answer = (title: string, extra: Record<string, unknown>) => ({ title, list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...extra });
      const output = { items: [answer('Sanne bedanken voor de lift', { remindAt: '2026-12-18T09:00:00+01:00' }), answer('Zonder jou had ik die trein nooit gehaald', { list: 'thoughts', topic: 'Sanne' })] };
      const sorter = async () => ({ output, tokens: { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 } });
      expect(await sortCapture({ db: db.d1, sorter, settings: S, now: NOW }, capture.id, 1000)).toBe('sorted');
      const back = await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, NOW);
      expect(back.items.filter((i) => !i.deletedAt)).toEqual([expect.objectContaining({ id: item.id, list: 'personal', title: MESSAGE, remindAt: NINE, provisional: false })]);
    });
  });
});

describe('what the model is told', () => {
  it('only groceries are split, also in a long or spoken capture', () => {
    expect(SYSTEM_PROMPT).toContain('Only groceries are split');
    expect(SYSTEM_PROMPT).not.toContain('tasks that have nothing to do with each other');
    expect(TOOL.input_schema.properties.items.description).toMatch(/^One entry per grocery, and one entry for everything else/);
    expect(LONG_NOTE).toContain('(2) Anything else, also a list of tasks');
    expect(SPOKEN_NOTE).not.toMatch(/\btasks?\b/);
  });

  it('words written to someone, without a verb that makes it a task, are a thought for that person', () => {
    expect(SYSTEM_PROMPT).toContain('the words he wants to say to someone, written to that person');
    expect(SYSTEM_PROMPT).toContain('"17:30 Bram sorry voor gisteren');
  });
});
