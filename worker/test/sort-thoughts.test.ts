// The sorter files thoughts: the list, the topic in the spelling already in use, and
// Jesse's own words. CI never calls the real model: a stand-in answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { knownTopics, settle, sortCapture, type SortDeps } from '../src/sort/apply';
import type { Sorter } from '../src/sort/llm';
import { parseSortOutput, type SortedItem } from '../src/sort/output';
import { buildUserMessage, TOOL, type PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const base: SortedItem = { title: 'x', list: 'thoughts', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };

describe('reading a thought from the model', () => {
  const answer = (item: Record<string, unknown>) => ({ items: [{ title: 'x', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }] });

  it('accepts the thoughts list with a tidied topic', () => {
    expect(parseSortOutput(answer({ list: 'thoughts', topic: '  Anouk ' }), S)[0]).toMatchObject({ list: 'thoughts', topic: 'Anouk' });
    expect(parseSortOutput(answer({ list: 'thoughts', topic: null }), S)[0]).toMatchObject({ list: 'thoughts', topic: null });
    expect(parseSortOutput(answer({ list: 'thoughts' }), S)[0]).toMatchObject({ list: 'thoughts', topic: null });
  });

  it('ignores a topic on any other list', () => {
    expect(parseSortOutput(answer({ list: 'personal', topic: 'Anouk' }), S)[0]).not.toHaveProperty('topic');
  });

  it('offers the model the thoughts list and a topic field', () => {
    const item = TOOL.input_schema.properties.items.items;
    expect(item.properties.list.enum).toContain('thoughts');
    expect(item.properties).toHaveProperty('topic');
  });

  it('tells the model which topics exist', () => {
    const input: PromptInput = { text: 'iets', capturedAt: new Date('2026-11-26T13:03:00.000Z'), settings: S, fixedList: null, deviceRemindAt: null };
    expect(buildUserMessage(input)).toContain('Known topics: none');
    expect(buildUserMessage({ ...input, topics: ['Anouk', 'Padel'] })).toContain('Known topics: Anouk | Padel');
  });
});

describe('settling a thought', () => {
  const device = '2026-11-26T15:03:00.000Z';

  it('keeps the exact words, and drops a leading topic name', () => {
    const text = 'vragen aan anouk hoe haar presentatie ging, en of ze zaterdag kan';
    expect(settle([{ ...base, title: 'presentatie Anouk', topic: 'Anouk' }], null, null, S, { text })[0]!.title).toBe(
      'Vragen aan anouk hoe haar presentatie ging, en of ze zaterdag kan',
    );
    expect(settle([{ ...base, topic: 'Bram' }], null, null, S, { text: 'Bram: het over de verhuizing hebben' })[0]!.title).toBe('Het over de verhuizing hebben');
    // A name before a colon that is not the topic stays part of the text.
    expect(settle([{ ...base, topic: 'Anouk' }], null, null, S, { text: 'Idee: samen padel spelen' })[0]!.title).toBe('Idee: samen padel spelen');
  });

  it('uses the spelling of a topic that already exists', () => {
    expect(settle([{ ...base, topic: 'anouk' }], null, null, S, { topics: ['Padel', 'Anouk'] })[0]!.topic).toBe('Anouk');
    expect(settle([{ ...base, topic: 'Bram' }], null, null, S, { topics: ['Anouk'] })[0]!.topic).toBe('Bram');
  });

  it('does not force the phone reminder onto a thought', () => {
    expect(settle([{ ...base }], null, device, S, { text: 'over 2 uur vragen hoe het ging' })[0]!.remindAt).toBeNull();
    // A reminder the model did give is still snapped to the exact phone time.
    expect(settle([{ ...base, remindAt: '2026-11-26T15:04:00.000Z' }], null, device, S)[0]!.remindAt).toBe(device);
  });

  it('only thoughts keep a topic: a prefix or a guess moves it elsewhere without one', () => {
    const forced = settle([{ ...base, topic: 'Anouk' }], 'personal', null, S)[0]!;
    expect(forced).toMatchObject({ list: 'personal' });
    expect(forced).not.toHaveProperty('topic');
    const unsure = settle([{ ...base, topic: 'Anouk', confidence: 0.3 }], null, null, S)[0]!;
    expect(unsure).toMatchObject({ list: 'personal', unsorted: true });
    expect(unsure).not.toHaveProperty('topic');
  });

  it('leaves out the time words the model turned into its reminder, and nothing else', () => {
    const remindAt = '2026-12-02T16:00:00.000Z';
    const text = 'Om 5 uur Demi vragen of het allemaal gelukt is';
    const settled = settle([{ ...base, title: 'Demi vragen of het allemaal gelukt is', topic: 'Demi', remindAt }], null, null, S, { text })[0]!;
    expect(settled).toMatchObject({ title: 'Demi vragen of het allemaal gelukt is', remindAt, topic: 'Demi' });
    // Without a reminder or deadline the words stay, whatever the model wrote.
    expect(settle([{ ...base, title: 'Demi vragen of het allemaal gelukt is' }], null, null, S, { text })[0]!.title).toBe(text);
    // A model that drops more than the time, or rewords, gets the text as typed.
    expect(settle([{ ...base, title: 'Vragen of het allemaal gelukt is', remindAt }], null, null, S, { text })[0]!.title).toBe(text);
    expect(settle([{ ...base, title: 'Demi vragen of alles gelukt is', remindAt }], null, null, S, { text })[0]!.title).toBe(text);
    // With a "Name:" topic the time goes too.
    const named = settle([{ ...base, title: 'Vragen hoe het ging', topic: 'Demi', remindAt }], null, null, S, { text: 'Demi: morgen vragen hoe het ging' })[0]!;
    expect(named.title).toBe('Vragen hoe het ging');
  });

  it('a thought next to groceries keeps the model title', () => {
    const melk: SortedItem = { ...base, title: 'melk', list: 'groceries', grocery: { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Food' } };
    const two = settle([{ ...base, title: 'eerste ding' }, melk], null, null, S, { text: 'eerst iets en melk' });
    expect(two.map((i) => i.title)).toEqual(['Eerste ding', 'Melk']);
  });

  it('a capture the model split anyway is one thought, in his own words', () => {
    const one = settle([{ ...base, title: 'eerste ding' }, { ...base, title: 'twee', list: 'personal' }], null, null, S, { text: 'eerst iets en dan twee' });
    expect(one).toEqual([expect.objectContaining({ list: 'thoughts', title: 'Eerst iets en dan twee' })]);
  });
});

// ---- the full path against a real SQLite database -------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 10, 26, hour, minute));
let db: TestD1;
let calls: PromptInput[];
let answer: (input: PromptInput) => unknown;

const sorter: Sorter = async (input) => {
  calls.push(input);
  return { output: answer(input), tokens: { inputTokens: 2000, outputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (minute = 4): SortDeps => ({ db: db.d1, sorter, settings: S, now: at(minute) });
const thought = (topic: string | null, title = 'x') => ({ items: [{ ...base, title, topic }] });

async function captureText(text: string, minute = 3, topics: string[] = []) {
  const made = createCapture(text, 'typed', at(minute), S, newId, topics);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
  return made;
}
const live = async (): Promise<Item[]> => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(50))).items.filter((i) => !i.deletedAt);

beforeEach(() => {
  db = createTestD1();
  calls = [];
  answer = () => thought(null);
});

describe('sorting a thought', () => {
  it('files it under the known topic, word for word, without a reminder', async () => {
    const first = await captureText('t Anouk: ik vind het fijn dat ze zo eerlijk is', 1);
    expect(first.item).toMatchObject({ list: 'thoughts', topic: 'Anouk', provisional: false });

    const { capture, item } = await captureText('over 2 uur vragen aan anouk hoe haar presentatie ging', 3, ['Anouk']);
    expect(item.remindAt).not.toBeNull(); // the phone saw a time
    answer = () => thought('ANOUK', 'presentatie Anouk');
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');

    expect(calls[0]!.topics).toEqual(['Anouk']);
    const stored = (await live()).find((i) => i.id === item.id)!;
    expect(stored).toMatchObject({
      list: 'thoughts',
      topic: 'Anouk',
      title: 'Over 2 uur vragen aan anouk hoe haar presentatie ging',
      remindAt: null,
      provisional: false,
    });
  });

  it('a new "Name:" goes to the model and starts a topic', async () => {
    const { capture, item } = await captureText('Bram: het over de verhuizing hebben');
    expect(item.provisional).toBe(true);
    expect(item.list).not.toBe('thoughts');
    answer = () => thought('Bram', 'het over de verhuizing hebben');
    await sortCapture(deps(), capture.id, 1000);
    expect((await live())[0]).toMatchObject({ list: 'thoughts', topic: 'Bram', title: 'Het over de verhuizing hebben' });
  });

  it('a to-do about a person stays a to-do, with no topic', async () => {
    const { capture } = await captureText('morgen Anouk bellen');
    answer = () => ({ items: [{ ...base, title: 'Anouk bellen', list: 'personal', topic: 'Anouk', remindAt: '2026-11-27T07:45:00+01:00' }] });
    await sortCapture(deps(), capture.id, 1000);
    const stored = (await live())[0]!;
    expect(stored).toMatchObject({ list: 'personal', title: 'Anouk bellen', remindAt: '2026-11-27T06:45:00.000Z' });
    expect(stored).not.toHaveProperty('topic');
  });
});

describe('known topics', () => {
  it('lists each topic once, most recently used first, in its latest spelling', async () => {
    await captureText('t padel: vaker aan het net', 1);
    await captureText('t anouk: iets', 2);
    await captureText('t Padel: lob oefenen', 3);
    await captureText('t Anouk: nog iets', 4);
    await captureText('gewoon een notitie', 5);
    expect(await knownTopics(db.d1)).toEqual(['Anouk', 'Padel']);
  });

  it('leaves out deleted thoughts', async () => {
    const { item } = await captureText('t Bram: verhuizing', 1);
    await sync(db.d1, { since: 0, captures: [], items: [{ ...item, deletedAt: at(2).toISOString(), updatedAt: at(2).toISOString() }], settings: null }, at(2));
    expect(await knownTopics(db.d1)).toEqual([]);
  });
});
