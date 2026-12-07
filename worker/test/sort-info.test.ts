// The sorter files Info: a fact to look up later, kept character for character, under a
// group, never with a reminder. CI never calls the real model: a stand-in answers.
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
const base: SortedItem = { title: 'x', list: 'info', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
const input: PromptInput = { text: 'iets', capturedAt: new Date('2026-11-26T13:03:00.000Z'), settings: S, fixedList: null, deviceRemindAt: null };

describe('reading Info from the model', () => {
  const answer = (item: Record<string, unknown>) => ({ items: [{ title: 'x', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }] });

  it('accepts the info list with a tidied group', () => {
    expect(parseSortOutput(answer({ list: 'info', topic: '  Kantoor ' }), S)[0]).toMatchObject({ list: 'info', topic: 'Kantoor' });
    expect(parseSortOutput(answer({ list: 'info' }), S)[0]).toMatchObject({ list: 'info', topic: null });
  });

  it('offers the model the info list', () => {
    expect(TOOL.input_schema.properties.items.items.properties.list.enum).toContain('info');
  });

  it('tells the model the Info groups, and only once there are any', () => {
    expect(buildUserMessage(input)).not.toContain('Known info groups');
    expect(buildUserMessage({ ...input, infoTopics: ['Kantoor', 'Thuis'] })).toContain('Known info groups: Kantoor | Thuis');
  });
});

describe('settling Info', () => {
  it('one Info item is the capture exactly as typed, whatever the model made of it', () => {
    const text = 'parkeercode kantoor 4821#';
    expect(settle([{ ...base, title: 'Parkeercode kantoor 4821', topic: 'Kantoor' }], null, null, S, { text })[0]).toMatchObject({ title: 'Parkeercode kantoor 4821#', topic: 'Kantoor' });
    expect(settle([{ ...base, title: 'Wifi: guest' }], null, null, S, { text: 'wifi:  GuestNet / Welkom!2026' })[0]!.title).toBe('Wifi:  GuestNet / Welkom!2026');
  });

  it('a leading "Group:" moves into the topic only when it is the topic', () => {
    expect(settle([{ ...base, topic: 'kantoor' }], null, null, S, { text: 'Kantoor: pincode printer 0420', infoTopics: ['Kantoor'] })[0]).toMatchObject({
      title: 'Pincode printer 0420',
      topic: 'Kantoor',
    });
    expect(settle([{ ...base, topic: 'Thuis' }], null, null, S, { text: 'Kantoor: pincode printer 0420' })[0]!.title).toBe('Kantoor: pincode printer 0420');
  });

  it('uses the spelling of an Info group that already exists, and keeps thought topics apart', () => {
    expect(settle([{ ...base, topic: 'KANTOOR' }], null, null, S, { infoTopics: ['Kantoor'], topics: ['KANTOOR?'] })[0]!.topic).toBe('Kantoor');
    expect(settle([{ ...base, topic: 'annika' }], null, null, S, { topics: ['Annika'] })[0]!.topic).toBe('annika');
  });

  it('never has a reminder or a deadline, not even the phone one', () => {
    const settled = settle([{ ...base, remindAt: '2026-11-30T06:45:00.000Z', dueAt: '2026-11-30' }], null, '2026-11-26T13:13:00.000Z', S, { text: 'code hek vanaf maandag 2580' })[0]!;
    expect(settled).toMatchObject({ remindAt: null, dueAt: null, title: 'Code hek vanaf maandag 2580' });
  });

  it('among several items, an Info title that is not literally in the capture becomes the capture text', () => {
    const text = 'melk en de deurcode van mama is 1960';
    const melk: SortedItem = { ...base, list: 'groceries', title: 'melk', grocery: { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Dairy & eggs' } };
    const kept = settle([melk, { ...base, title: 'de deurcode van mama is 1960' }], null, null, S, { text });
    expect(kept.map((i) => i.title)).toEqual(['Melk', 'De deurcode van mama is 1960']);
    const changed = settle([melk, { ...base, title: 'Deurcode mama: 1960' }], null, null, S, { text });
    expect(changed[1]!.title).toBe('Melk en de deurcode van mama is 1960');
    const corrected = settle([melk, { ...base, title: 'de deurcode van mama is 1961' }], null, null, S, { text });
    expect(corrected[1]!.title).toBe('Melk en de deurcode van mama is 1960');
  });

  it('a prefix or a guess moves it elsewhere without its group', () => {
    expect(settle([{ ...base, topic: 'Kantoor' }], 'personal', null, S)[0]).not.toHaveProperty('topic');
    expect(settle([{ ...base, topic: 'Kantoor', confidence: 0.3 }], null, null, S)[0]).toMatchObject({ list: 'personal', unsorted: true });
  });
});

// ---- the full path against a real SQLite database -------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number) => new Date(Date.UTC(2026, 10, 26, 13, minute));
let db: TestD1;
let calls: PromptInput[];
let answer: (input: PromptInput) => unknown;

const sorter: Sorter = async (prompt) => {
  calls.push(prompt);
  return { output: answer(prompt), tokens: { inputTokens: 2000, outputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (minute = 4): SortDeps => ({ db: db.d1, sorter, settings: S, now: at(minute) });

async function captureText(text: string, minute = 3, infoTopics: string[] = []) {
  const made = createCapture(text, 'typed', at(minute), S, newId, [], infoTopics);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
  return made;
}
const live = async (): Promise<Item[]> => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(50))).items.filter((i) => !i.deletedAt);

beforeEach(() => {
  db = createTestD1();
  calls = [];
  answer = () => ({ items: [{ ...base }] });
});

describe('sorting Info', () => {
  it('"c …" never reaches the model; a capture without the prefix is filed under the known group, exactly as typed', async () => {
    const first = await captureText('c Kantoor: wifi gasten GuestNet', 1);
    expect(await sortCapture(deps(), first.capture.id, 1000)).toBe('skipped');
    expect(calls).toHaveLength(0);
    expect(await knownTopics(db.d1, 30, 'info')).toEqual(['Kantoor']);
    expect(await knownTopics(db.d1)).toEqual([]); // Info groups are not thought topics

    const { capture, item } = await captureText('parkeercode kantoor 4821#', 3);
    answer = () => ({ items: [{ ...base, title: 'Parkeercode kantoor 4821', topic: 'kantoor' }] });
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');
    expect(calls[0]!.infoTopics).toEqual(['Kantoor']);
    expect((await live()).find((i) => i.id === item.id)).toMatchObject({ list: 'info', topic: 'Kantoor', title: 'Parkeercode kantoor 4821#', remindAt: null, provisional: false });
  });
});
