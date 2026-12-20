// A message to send ("Anouk appen: '…'") is a to-do, and the words in quotation marks
// reach the item exactly as typed. CI never calls the real model: a stand-in answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { quotedPassages } from '../../shared/src/text';
import { settle, sortCapture, type SortDeps } from '../src/sort/apply';
import type { Sorter } from '../src/sort/llm';
import type { SortedItem } from '../src/sort/output';
import { SYSTEM_PROMPT } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };

const MESSAGE =
  'Hey are you free this weekend because I was wondering if you would want to do something together. Maybe we could go for a run and go to a restaurant in the evening? Or maybe something else if you have better ideas.';
const CAPTURE = `Tomorrow 18:00 send Anouk message: "${MESSAGE}"`;

describe('quoted passages', () => {
  it('finds straight, curly and Dutch quotation marks', () => {
    expect(quotedPassages('send Anouk: "Hoi, zin in eten?"')).toEqual(['Hoi, zin in eten?']);
    expect(quotedPassages('appen: “kom je ook?” en daarna “tot zo”')).toEqual(['kom je ook?', 'tot zo']);
    expect(quotedPassages('zeggen: „ik ben er om 8”')).toEqual(['ik ben er om 8']);
    expect(quotedPassages('mail: "regel één\nregel twee"')).toEqual(['regel één\nregel twee']);
  });

  it('ignores apostrophes and text without quotation marks', () => {
    expect(quotedPassages("2 avocado's en Anouk's cadeau")).toEqual([]);
    expect(quotedPassages('Anouk bellen')).toEqual([]);
    expect(quotedPassages('half: "" leeg')).toEqual([]);
  });
});

describe('settling a message to send', () => {
  it('keeps the model title when the quoted words are in it, whatever quotation marks it used', () => {
    const title = `send Anouk message: “${MESSAGE}”`;
    // The model made "Tomorrow 18:00" its reminder, as it does.
    const remindAt = '2026-12-02T18:00:00+01:00';
    expect(settle([{ ...base, title, remindAt }], null, null, S, { text: CAPTURE })[0]!.title).toBe(`Send Anouk message: “${MESSAGE}”`);
  });

  it('uses the capture as typed when the model changed or dropped the quoted words', () => {
    const changed = `send Anouk message: "${MESSAGE.replace('Hey are', 'Hey, are')}"`;
    expect(settle([{ ...base, title: changed }], null, null, S, { text: CAPTURE })[0]!.title).toBe(CAPTURE);
    expect(settle([{ ...base, title: 'Anouk appen over het weekend' }], null, null, S, { text: CAPTURE })[0]!.title).toBe(CAPTURE);
    // Also for Work, and also when a prefix chose the list.
    expect(settle([{ ...base, title: 'mail Pieter', list: 'work' }], null, null, S, { text: 'mail Pieter: "kan het donderdag?"' })[0]!.title).toBe(
      'Mail Pieter: "kan het donderdag?"',
    );
    expect(settle([{ ...base, title: 'mail Pieter', list: 'thoughts' }], 'work', null, S, { text: 'mail Pieter: "kan het donderdag?"' })[0]!.title).toBe(
      'Mail Pieter: "kan het donderdag?"',
    );
  });

  it('only differences in spacing do not count as a change', () => {
    const text = 'Anouk appen: "Zin in   eten?\nIk kook"';
    expect(settle([{ ...base, title: 'Anouk appen: "Zin in eten? Ik kook"' }], null, null, S, { text })[0]!.title).toBe('Anouk appen: "Zin in eten? Ik kook"');
  });

  it('leaves groceries, thoughts and a to-do next to groceries alone', () => {
    const grocery: SortedItem = {
      ...base,
      list: 'groceries',
      title: 'chips',
      grocery: { canonicalName: 'chips', displayName: 'chips', quantity: null, section: 'Snacks' },
    };
    expect(settle([grocery], null, null, S, { text: 'chips "naturel"' })[0]!.title).toBe('Chips');
    // The quoted words may belong to the grocery.
    const two = settle([grocery, { ...base, title: 'Anouk appen' }], null, null, S, { text: 'chips "naturel" en Anouk appen' });
    expect(two.map((i) => i.title)).toEqual(['Chips', 'Anouk appen']);
  });

  it('a capture the model split anyway is one item that keeps the message', () => {
    const one = settle([{ ...base, title: 'eerst iets' }, { ...base, title: 'Anouk appen' }], null, null, S, { text: 'eerst iets en Anouk appen: "hoi"' });
    expect(one.map((i) => i.title)).toEqual(['Eerst iets en Anouk appen: "hoi"']);
  });

  it('keeps the reminder the model read from the capture', () => {
    const item = settle([{ ...base, title: 'x', remindAt: '2026-11-27T18:00:00+01:00' }], null, null, S, { text: CAPTURE })[0]!;
    expect(item).toMatchObject({ list: 'personal', remindAt: '2026-11-27T18:00:00+01:00' });
  });

  it('the prompt tells the model that a message to send is a to-do, kept word for word', () => {
    expect(SYSTEM_PROMPT).toContain('sending a message, a text, an app or a mail: all to-dos');
    expect(SYSTEM_PROMPT).toContain('copied exactly as he wrote it');
  });

  it('the prompt tells the model that asking or telling someone is a to-do, and where its time goes (Jesse, 11 Dec)', () => {
    expect(SYSTEM_PROMPT).toContain('Asking someone something, telling or saying something to someone');
    expect(SYSTEM_PROMPT).toContain('A thought is written as a thought, not as a task');
    expect(SYSTEM_PROMPT).toContain('A time before or after the whole question or news, also at the very end of the capture');
  });
});

// ---- the full path against a real SQLite database -------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 10, 26, hour, minute));
let db: TestD1;
let answer: () => unknown;
const sorter: Sorter = async () => ({ output: answer(), tokens: { inputTokens: 2000, outputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0 } });
const deps = (): SortDeps => ({ db: db.d1, sorter, settings: S, now: at(4) });
const live = async (): Promise<Item[]> => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(50))).items.filter((i) => !i.deletedAt);

beforeEach(() => {
  db = createTestD1();
});

describe('sorting a message to send', () => {
  it('becomes a Personal item with its reminder and the message word for word', async () => {
    const made = createCapture(CAPTURE, 'typed', at(3), S, newId, ['Anouk']);
    expect(made.item.provisional).toBe(true); // not filed as a thought on the phone
    await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(3));
    answer = () => ({ items: [{ ...base, title: `send Anouk message: "${MESSAGE}"`, topic: null, remindAt: '2026-11-27T18:00:00+01:00' }] });
    expect(await sortCapture(deps(), made.capture.id, 1000)).toBe('sorted');

    const stored = (await live())[0]!;
    expect(stored).toMatchObject({ list: 'personal', title: `Send Anouk message: "${MESSAGE}"`, remindAt: '2026-11-27T17:00:00.000Z', provisional: false });
    expect(stored).not.toHaveProperty('topic');
  });
});
