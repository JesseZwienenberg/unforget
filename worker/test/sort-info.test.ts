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
    const text = 'printer kantoor staat op 2B#';
    expect(settle([{ ...base, title: 'Printer kantoor staat op 2B', topic: 'Kantoor' }], null, null, S, { text })[0]).toMatchObject({ title: 'Printer kantoor staat op 2B#', topic: 'Kantoor' });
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
    expect(settle([{ ...base, topic: 'anouk' }], null, null, S, { topics: ['Anouk'] })[0]!.topic).toBe('anouk');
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

  it('a code goes under Codes, whatever group the model chose', () => {
    const topicOf = (text: string, topic: string | null, infoTopics: string[] = ['Codes', 'Kantoor']) => settle([{ ...base, title: text, topic }], null, null, S, { text, infoTopics })[0]!;
    for (const text of ['parkeercode kantoor 4821#', 'deurcode schuur 1975', 'garage door code 8841#', 'code hek bij de volkstuin vanaf maandag 2580', 'wifi wachtwoord bij oma: Lente#2024', 'fietsslot 4821', 'alarm aan 1234 uit 5678'])
      expect(topicOf(text, 'Kantoor').topic, text).toBe('Codes');
    expect(topicOf('fietsslot 4821', null, []).topic).toBe('Codes'); // also the very first one
  });

  it('other facts keep the group the model chose, and never land in Codes', () => {
    const topicOf = (text: string, topic: string | null) => settle([{ ...base, title: text, topic }], null, null, S, { text, infoTopics: ['Codes', 'Kantoor'] })[0]!.topic;
    expect(topicOf('kenteken van de leaseauto 31-XKB-7', 'Auto')).toBe('Auto');
    expect(topicOf('klantnummer Vattenfall 300412778', 'Vattenfall')).toBe('Vattenfall');
    // The model knows the group Codes too: it counts only when there is a code.
    expect(topicOf('klantnummer Vattenfall 300412778', 'Codes')).toBeNull();
    expect(topicOf('schoenmaat Demi 38', 'Codes')).toBeNull();
    expect(topicOf('sleutelkastje oma 5566', 'Codes')).toBe('Codes');
  });

  it('a group named in front stays the group; a name in front of a bare code is its name', () => {
    const one = (text: string, topic: string | null, title = text) => settle([{ ...base, title, topic }], null, null, S, { text, infoTopics: ['Codes', 'Kantoor'] })[0]!;
    expect(one('Kantoor: pincode printer 0420', 'Kantoor')).toMatchObject({ topic: 'Kantoor', title: 'Pincode printer 0420' });
    expect(one('kantoor: 4821#', 'Kantoor')).toMatchObject({ topic: 'Kantoor', title: '4821#' });
    // The model took the name for a group: the whole text comes back, under Codes.
    expect(one('wifi oma: lente#2024', 'Wifi oma', 'Lente#2024')).toMatchObject({ topic: 'Codes', title: 'Wifi oma: lente#2024' });
    expect(one('Fietsslot: 4821', 'Fiets', '4821')).toMatchObject({ topic: 'Codes', title: 'Fietsslot: 4821' });
    expect(one('Codes: fietsslot 4821', null)).toMatchObject({ topic: 'Codes', title: 'Fietsslot 4821' });
  });

  it('a code among other items goes under Codes too, and never gets a capital', () => {
    const melk: SortedItem = { ...base, list: 'groceries', title: 'melk', grocery: { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Food' } };
    expect(settle([melk, { ...base, title: 'de deurcode van mama is 1960', topic: 'Mama' }], null, null, S, { text: 'melk en de deurcode van mama is 1960' })[1]).toMatchObject({ topic: 'Codes' });
    expect(settle([{ ...base, title: 'Lente#2024 is het wachtwoord van de wifi' }], null, null, S, { text: 'lente#2024 is het wachtwoord van de wifi' })[0]!.title).toBe('lente#2024 is het wachtwoord van de wifi');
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

    const { capture, item } = await captureText('printer kantoor staat op 2B#', 3);
    answer = () => ({ items: [{ ...base, title: 'Printer kantoor staat op 2B', topic: 'kantoor' }] });
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');
    expect(calls[0]!.infoTopics).toEqual(['Kantoor']);
    expect((await live()).find((i) => i.id === item.id)).toMatchObject({ list: 'info', topic: 'Kantoor', title: 'Printer kantoor staat op 2B#', remindAt: null, provisional: false });
  });

  it('a code without the prefix is filed under Codes, exactly as typed, also when it is private', async () => {
    answer = () => ({ items: [{ ...base, title: 'Parkeercode kantoor 4821', topic: 'Kantoor' }] });
    const { capture, item } = await captureText('parkeercode kantoor 4821#', 3);
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');
    expect((await live()).find((i) => i.id === item.id)).toMatchObject({ list: 'info', topic: 'Codes', title: 'Parkeercode kantoor 4821#', remindAt: null, provisional: false });

    answer = () => ({ items: [{ ...base, title: 'Fietsslot 4821', topic: null }] });
    const secret = await captureText('x fietsslot 4821', 5);
    expect(await sortCapture(deps(6), secret.capture.id, 1000)).toBe('sorted');
    expect((await live()).find((i) => i.id === secret.item.id)).toMatchObject({ list: 'info', topic: 'Codes', title: 'Fietsslot 4821', private: true });
  });
});
