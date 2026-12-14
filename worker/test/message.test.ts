// The WhatsApp message the server writes for a to-do like "Sanne appen of ze mee wil rijden".
// CI never calls the real model: a stand-in answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { mergeItem } from '../../shared/src/merge';
import { wantsMessage } from '../../shared/src/message';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { MAX_MESSAGE_TRIES, messagePending, type MessageDeps, type Messenger } from '../src/message/apply';
import { parseMessageOutput } from '../src/message/output';
import { buildMessageMessage, buildMessageRequest, MESSAGE_TOOL_NAME, type MessageInput } from '../src/message/prompt';
import { InvalidOutput } from '../src/sort/output';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 11, 14, hour, minute));
let db: TestD1;

const tokens = { inputTokens: 400, outputTokens: 20, cacheWriteTokens: 0, cacheReadTokens: 0 };
let calls: MessageInput[];
let answer: (input: MessageInput) => unknown;
const messenger: Messenger = async (input) => {
  calls.push(input);
  return { output: answer(input), tokens };
};
const deps = (minute = 5, settings = S): MessageDeps => ({ db: db.d1, messenger, settings, now: at(minute) });

async function put(text: string, minute = 1, change: Partial<Item> = {}) {
  const made = createCapture(text, 'typed', at(minute), S, newId, []);
  const item = { ...made.item, provisional: false, ...change };
  await sync(db.d1, { since: 0, captures: [made.capture], items: [item], settings: null }, at(minute));
  return item;
}
const pull = async (since = 0, minute = 30) => sync(db.d1, { since, captures: [], items: [], settings: null }, at(minute));
const find = async (id: string) => (await pull()).items.find((i) => i.id === id)!;
const row = (id: string) => db.raw.prepare('SELECT message, message_tries, message_next_at FROM items WHERE id = ?').get(id) as Record<string, unknown>;

beforeEach(() => {
  db = createTestD1();
  calls = [];
  answer = () => ({ message: 'Wil je samen naar Hyrox rijden?' });
});

describe('which to-dos get a message', () => {
  it('"appen" as a whole word, on Personal or Work, without quoted words, not private', () => {
    const todo = (title: string, list: Item['list'] = 'personal', isPrivate = false) => ({ title, list, private: isPrivate });
    expect(wantsMessage(todo('Sanne appen of ze samen naar Hyrox wil rijden'))).toBe(true);
    expect(wantsMessage(todo('Whatsapp Tom about Saturday', 'work'))).toBe(true);
    expect(wantsMessage(todo('Lisa een appje sturen om te bedanken'))).toBe(true);
    expect(wantsMessage(todo('Appeltaart bakken'))).toBe(false);
    expect(wantsMessage(todo('Nieuwe app installeren op de laptop'))).toBe(true); // the model answers with an empty message
    expect(wantsMessage(todo('Sanne appen: "Ben er om 6 uur"'))).toBe(false);
    expect(wantsMessage(todo('Sanne appen of ze mee wil', 'thoughts'))).toBe(false);
    expect(wantsMessage(todo('Sanne appen of ze mee wil', 'personal', true))).toBe(false);
  });
});

describe('the model answer', () => {
  it('is tidied, and an empty one means there is nothing to send', () => {
    expect(parseMessageOutput({ message: ' "Wil je  mee?" ' }, 'Sanne appen of ze mee wil')).toBe('Wil je mee?');
    expect(parseMessageOutput({ message: '' }, 'Sanne appen')).toBeNull();
    expect(parseMessageOutput({ message: '  ' }, 'Sanne appen')).toBeNull();
  });

  it('rejects no text, a far too long text, and a day or time that is not in the to-do', () => {
    expect(() => parseMessageOutput({}, 'Sanne appen of ze mee wil')).toThrow(InvalidOutput);
    expect(() => parseMessageOutput({ message: 'x'.repeat(400) }, 'Sanne appen of ze mee wil')).toThrow(InvalidOutput);
    expect(() => parseMessageOutput({ message: 'Wil je zaterdag mee?' }, 'Sanne appen of ze mee wil')).toThrow(InvalidOutput);
    expect(parseMessageOutput({ message: 'Kun je zaterdag de boor meenemen?' }, 'Tom appen of hij zaterdag de boor mee kan nemen')).toBe('Kun je zaterdag de boor meenemen?');
  });

  it('the request forces the tool and names the language', () => {
    const request = buildMessageRequest({ text: 'Sanne appen of ze samen naar Hyrox wil rijden' });
    expect(request.tool_choice).toEqual({ type: 'tool', name: MESSAGE_TOOL_NAME });
    expect(buildMessageMessage({ text: 'Sanne appen of ze samen naar Hyrox wil rijden' })).toContain('Dutch');
    expect(buildMessageMessage({ text: 'Whatsapp Tom to ask if he can bring the drill' })).toContain('English');
  });
});

describe('writing messages on the server', () => {
  it('writes one for an "appen" to-do and sends it to devices; other items are never sent to the model', async () => {
    const todo = await put('p Sanne appen of ze samen naar Hyrox wil rijden', 1);
    const quoted = await put('p Sanne appen: "Ben er om 6 uur"', 2);
    const taart = await put('p appeltaart bakken', 2);
    const thought = await put('t Sanne: appen of ze mee wil', 3);
    const hidden = await put('p Mark appen over het sollicitatiegesprek', 3, { private: true });
    expect(await messagePending(deps(), 10, 1000)).toMatchObject({ written: 1, none: 2, failed: 0 });
    expect(calls).toEqual([{ text: 'Sanne appen of ze samen naar Hyrox wil rijden' }]);
    expect((await find(todo.id)).message).toBe('Wil je samen naar Hyrox rijden?');
    for (const other of [quoted, taart, thought, hidden]) expect((await find(other.id)).message).toBeUndefined();
    // Nothing is looked at twice.
    expect(await messagePending(deps(6), 10, 1000)).toMatchObject({ written: 0, none: 0 });
    expect(calls).toHaveLength(1);
  });

  it('an empty answer settles the item: it is not asked again', async () => {
    answer = () => ({ message: '' });
    const todo = await put('p Sanne appen', 1);
    expect(await messagePending(deps(), 10, 1000)).toMatchObject({ none: 1 });
    expect(row(todo.id)).toMatchObject({ message: null, message_tries: MAX_MESSAGE_TRIES });
    await messagePending(deps(40), 10, 1000);
    expect(calls).toHaveLength(1);
  });

  it('a bad answer is retried later and given up after a few tries', async () => {
    answer = () => ({ message: 'Wil je morgen mee?' }); // invents a day
    const todo = await put('p Sanne appen of ze mee wil', 1);
    expect(await messagePending(deps(5), 10, 1000)).toMatchObject({ failed: 1 });
    expect(await messagePending(deps(5), 10, 1000)).toMatchObject({ failed: 0 }); // waiting out the pause
    for (const hour of [14, 15, 19, 23]) await messagePending({ ...deps(), now: new Date(Date.UTC(2026, 11, 15 + hour, 0)) }, 10, 1000);
    expect(row(todo.id).message_tries).toBe(MAX_MESSAGE_TRIES);
    const before = calls.length;
    await messagePending({ ...deps(), now: new Date(Date.UTC(2027, 1, 1)) }, 10, 1000);
    expect(calls).toHaveLength(before);
    expect((await find(todo.id)).message).toBeUndefined();
  });

  it('waits for the sorter, unless sorting takes too long', async () => {
    const todo = await put('Sanne appen of ze mee wil', 1, { provisional: true });
    await messagePending(deps(5), 10, 1000);
    expect(calls).toHaveLength(0);
    await messagePending(deps(12), 10, 1000);
    expect(row(todo.id).message).toBe('Wil je samen naar Hyrox rijden?');
  });

  it('respects the daily cap without using up an attempt', async () => {
    const todo = await put('p Sanne appen of ze mee wil', 1);
    const capped = { ...S, llm: { ...S.llm, dailyCap: 0 } };
    expect(await messagePending(deps(5, capped), 10, 1000)).toMatchObject({ capped: 1 });
    expect(calls).toHaveLength(0);
    expect(row(todo.id).message_tries).toBe(0);
  });

  it('a new text clears the message and a new one is written; updatedAt is not touched by the server', async () => {
    const todo = await put('p Sanne appen of ze mee wil', 1);
    await messagePending(deps(5), 10, 1000);
    const written = await find(todo.id);
    expect(written.updatedAt).toBe(todo.updatedAt);
    await sync(db.d1, { since: 0, captures: [], items: [{ ...todo, title: 'Sanne appen of ze zaterdag mee wil', updatedAt: at(8).toISOString() }], settings: null }, at(8));
    expect(row(todo.id)).toMatchObject({ message: null, message_tries: 0 });
    answer = () => ({ message: 'Wil je zaterdag mee?' });
    await messagePending(deps(9), 10, 1000);
    expect((await find(todo.id)).message).toBe('Wil je zaterdag mee?');
    // An older app that sends the item back without the field does not wipe it.
    const { message: _dropped, ...old } = await find(todo.id);
    await sync(db.d1, { since: 0, captures: [], items: [{ ...old, starred: true, updatedAt: at(11).toISOString() }], settings: null }, at(11));
    expect((await find(todo.id)).message).toBe('Wil je zaterdag mee?');
  });
});

describe('merging on the device', () => {
  it('keeps the server message when a local edit wins, unless the text changed', () => {
    const base = createCapture('p Sanne appen of ze mee wil', 'typed', at(1), S, newId, []).item;
    const incoming = { ...base, message: 'Wil je mee?' };
    const starred = { ...base, starred: true, updatedAt: at(3).toISOString() };
    expect(mergeItem(starred, incoming, true).item.message).toBe('Wil je mee?');
    const retitled = { ...base, title: 'Sanne appen of ze zondag mee wil', updatedAt: at(3).toISOString() };
    expect(mergeItem(retitled, incoming, true).item.message).toBeNull();
  });
});
