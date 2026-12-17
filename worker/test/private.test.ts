// Private items on the server: the flag syncs, the private prefix reaches the sorter's result,
// and private items get a cover title from the model. CI never calls the real model: a
// stand-in answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, SyncResponse } from '../../shared/src/types';
import { coverPending, MAX_COVER_TRIES, type CoverDeps, type Coverer } from '../src/cover/apply';
import { parseCoverOutput } from '../src/cover/output';
import { buildCoverMessage, buildCoverRequest, COVER_TOOL_NAME, type CoverInput } from '../src/cover/prompt';
import type { Env } from '../src/env';
import { HEADLINE_TOOL_NAME } from '../src/headline/prompt';
import worker, { runCron } from '../src/index';
import { sortCapture, type SortDeps } from '../src/sort/apply';
import { recentFixes } from '../src/sort/fixes';
import type { Sorter } from '../src/sort/llm';
import { InvalidOutput, type SortedItem } from '../src/sort/output';
import type { PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 11, 9, hour, minute));
let db: TestD1;

const tokens = { inputTokens: 500, outputTokens: 20, cacheWriteTokens: 0, cacheReadTokens: 0 };
let sortCalls: PromptInput[];
let sortAnswer: (input: PromptInput) => unknown;
const sorter: Sorter = async (input) => {
  sortCalls.push(input);
  return { output: sortAnswer(input), tokens };
};
let coverCalls: CoverInput[];
let coverAnswer: (input: CoverInput) => unknown;
const coverer: Coverer = async (input) => {
  coverCalls.push(input);
  return { output: coverAnswer(input), tokens };
};
const sortDeps = (minute = 4): SortDeps => ({ db: db.d1, sorter, settings: S, now: at(minute) });
const coverDeps = (minute = 5, settings = S): CoverDeps => ({ db: db.d1, coverer, settings, now: at(minute) });
const out = (...items: Partial<SortedItem>[]) => ({
  items: items.map((i) => ({ title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...i })),
});
const groc = (canonicalName: string, displayName: string) => ({
  title: displayName,
  list: 'groceries' as const,
  grocery: { canonicalName, displayName, quantity: null, section: 'Drugstore' },
});

async function put(text: string, minute = 1, change: Partial<Item> = {}) {
  const made = createCapture(text, 'typed', at(minute), S, newId, []);
  const item = { ...made.item, ...change };
  await sync(db.d1, { since: 0, captures: [made.capture], items: [item], settings: null }, at(minute));
  return { capture: made.capture, item };
}
const pull = async (since = 0, minute = 30) => sync(db.d1, { since, captures: [], items: [], settings: null }, at(minute));
const live = async () => (await pull()).items.filter((i) => !i.deletedAt);
const find = async (id: string) => (await pull()).items.find((i) => i.id === id)!;
const row = (id: string) => db.raw.prepare('SELECT private, cover, own_cover, cover_tries, cover_next_at FROM items WHERE id = ?').get(id) as Record<string, unknown>;
const edit = async (item: Item, change: Partial<Item>, minute: number) => {
  await sync(db.d1, { since: 0, captures: [], items: [{ ...item, ...change, updatedAt: at(minute).toISOString() }], settings: null }, at(minute));
};

beforeEach(() => {
  db = createTestD1();
  sortCalls = [];
  coverCalls = [];
  sortAnswer = () => out({ title: 'Tandarts bellen', list: 'personal' });
  coverAnswer = () => ({ title: 'Telefoontje plegen' });
});

describe('syncing private items', () => {
  it('keeps private and a typed cover, and sends them back', async () => {
    const { item } = await put('p tandarts bellen', 1, { private: true, ownCover: 'Belletje' });
    expect(await find(item.id)).toMatchObject({ private: true, ownCover: 'Belletje' });
    expect(row(item.id)).toMatchObject({ private: 1, own_cover: 'Belletje' });
  });

  it('an app version from before private items leaves both out: the server keeps them', async () => {
    const { item } = await put('p tandarts bellen', 1, { private: true, ownCover: 'Belletje' });
    const { private: _p, ownCover: _o, ...older } = await find(item.id);
    await edit(older as Item, { status: 'done' }, 5);
    expect(await find(item.id)).toMatchObject({ status: 'done', private: true, ownCover: 'Belletje' });
  });

  it('an item that is not private keeps the shape older app versions know', async () => {
    const { item } = await put('p tandarts bellen');
    const back = await find(item.id);
    for (const key of ['private', 'cover', 'ownCover']) expect(back).not.toHaveProperty(key);
  });

  it('making it public again, and clearing the typed cover, both stick', async () => {
    const { item } = await put('p tandarts bellen', 1, { private: true, ownCover: 'Belletje' });
    await edit(await find(item.id), { private: false, ownCover: null }, 5);
    expect(row(item.id)).toMatchObject({ private: 0, own_cover: null });
  });

  it('ignores a cover sent by a device: the cover is the server’s', async () => {
    const { item } = await put('p tandarts bellen', 1, { private: true });
    await edit(item, { cover: 'Verzonnen' } as Partial<Item>, 5);
    expect(row(item.id).cover).toBeNull();
  });

  it('rejects a private flag that is not true or false', async () => {
    const made = createCapture('p tandarts bellen', 'typed', at(1), S, newId, []);
    const env: Env = { DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok' };
    const res = await worker.fetch(
      new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify({ since: 0, items: [{ ...made.item, private: 'yes' }] }) }),
      env,
    );
    expect(res.status).toBe(400);
  });
});

describe('the private prefix on the server', () => {
  it('"xw …" is private Work; the model never sees the prefix', async () => {
    const { capture, item } = await put('xw sollicitatiebrief afmaken');
    sortAnswer = () => out({ title: 'Sollicitatiebrief afmaken', list: 'personal' });
    expect(await sortCapture(sortDeps(), capture.id, 1000)).toBe('sorted');
    expect(sortCalls[0]).toMatchObject({ text: 'sollicitatiebrief afmaken', fixedList: 'work' });
    expect(await find(item.id)).toMatchObject({ list: 'work', title: 'Sollicitatiebrief afmaken', private: true });
  });

  it('either order, any capitals: "Px …" is private Personal', async () => {
    const { capture, item } = await put('Px psycholoog mailen');
    await sortCapture(sortDeps(), capture.id, 1000);
    expect(sortCalls[0]).toMatchObject({ text: 'psycholoog mailen', fixedList: 'personal' });
    expect(await find(item.id)).toMatchObject({ list: 'personal', private: true });
  });

  it('"x …" alone is private and the model picks the list', async () => {
    const { capture, item } = await put('X morgen om 9 uur huisarts bellen');
    sortAnswer = () => out({ title: 'Huisarts bellen', list: 'personal', remindAt: '2026-12-10T09:00:00+01:00' });
    await sortCapture(sortDeps(), capture.id, 1000);
    expect(sortCalls[0]).toMatchObject({ text: 'morgen om 9 uur huisarts bellen', fixedList: null });
    expect(await find(item.id)).toMatchObject({ list: 'personal', private: true, remindAt: '2026-12-10T08:00:00.000Z' });
  });

  it('a relative time after the prefix still counts from the moment of typing', async () => {
    const { capture, item } = await put('xp over 10 min apotheek bellen', 3);
    sortAnswer = () => out({ title: 'Apotheek bellen', list: 'personal', remindAt: '2026-12-09T14:20:00+01:00' });
    await sortCapture(sortDeps(4), capture.id, 1000);
    expect(sortCalls[0]).toMatchObject({ deviceRemindAt: at(13).toISOString() });
    expect((await find(item.id)).remindAt).toBe(at(13).toISOString());
  });

  it('makes every item of the capture private', async () => {
    const { capture } = await put('x condooms en de huisarts bellen');
    sortAnswer = () => out(groc('condoms', 'Condooms'), { title: 'Huisarts bellen', list: 'personal' });
    await sortCapture(sortDeps(), capture.id, 1000);
    expect((await live()).map((i) => [i.title, i.private]).sort()).toEqual([
      ['Condooms', true],
      ['Huisarts bellen', true],
    ]);
  });

  it('words that only start like the prefix are not private', async () => {
    const { capture, item } = await put('xylofoon kopen voor Bram');
    sortAnswer = () => out({ title: 'Xylofoon kopen voor Bram', list: 'personal' });
    await sortCapture(sortDeps(), capture.id, 1000);
    expect(sortCalls[0]!.text).toBe('xylofoon kopen voor Bram');
    expect(await find(item.id)).not.toHaveProperty('private');
  });

  it('made private on the phone while it was being sorted: it stays private', async () => {
    const { capture, item } = await put('huisarts bellen en paracetamol');
    db.raw.prepare('UPDATE items SET private = 1 WHERE id = ?').run(item.id);
    sortAnswer = () => out({ title: 'Huisarts bellen' }, groc('paracetamol', 'Paracetamol'));
    await sortCapture(sortDeps(), capture.id, 1000);
    expect((await live()).map((i) => i.private)).toEqual([true, true]);
  });

  it('a private grocery is never merged with one on the list, nor the other way round', async () => {
    const first = await put('g condooms');
    sortAnswer = () => out(groc('condoms', 'Condooms'));
    await sortCapture(sortDeps(), first.capture.id, 1000);
    const second = await put('xg condooms', 5);
    await sortCapture(sortDeps(6), second.capture.id, 1000);
    const third = await put('g condooms', 7);
    await sortCapture(sortDeps(8), third.capture.id, 1000);
    const lines = (await live()).map((i) => [i.id, i.private ?? false, i.grocery!.quantity]);
    expect(lines.sort()).toEqual([
      [first.item.id, false, 2],
      [second.item.id, true, null],
    ]);
  });

  it('a fix of a private capture is learned without the prefix', async () => {
    const { capture, item } = await put('x sollicitatiebrief afmaken');
    sortAnswer = () => out({ title: 'Sollicitatiebrief afmaken', list: 'personal' });
    await sortCapture(sortDeps(), capture.id, 1000);
    await edit(await find(item.id), { list: 'work' }, 6);
    expect(await recentFixes(db.d1, S.prefixes, undefined, S.privatePrefix)).toEqual([expect.objectContaining({ text: 'sollicitatiebrief afmaken', list: 'work' })]);
    // "xw" forced the list: moving it teaches nothing.
    const forced = await put('xw psycholoog mailen', 7);
    sortAnswer = () => out({ title: 'Psycholoog mailen', list: 'work' });
    await sortCapture(sortDeps(8), forced.capture.id, 1000);
    await edit(await find(forced.item.id), { list: 'personal' }, 9);
    expect(await recentFixes(db.d1, S.prefixes, undefined, S.privatePrefix)).toHaveLength(1);
  });
});

describe('a lock or star set on the phone in the first seconds, after the server sorted', () => {
  it('is taken, but the phone’s copy from before sorting does not undo the sorting', async () => {
    const { capture, item } = await put('morgen 9 uur huisarts bellen', 1);
    sortAnswer = () => out({ title: 'Huisarts bellen', list: 'personal', remindAt: '2026-12-10T09:00:00+01:00' });
    await sortCapture(sortDeps(2), capture.id, 1000);
    // The phone still has its provisional copy and locks and stars it a moment later.
    await edit(item, { private: true, starred: true }, 3);
    expect(await find(item.id)).toMatchObject({
      title: 'Huisarts bellen',
      list: 'personal',
      provisional: false,
      remindAt: '2026-12-10T08:00:00.000Z',
      private: true,
      starred: true,
    });
  });

  it('ticking off or undoing it still works', async () => {
    const { capture, item } = await put('huisarts bellen', 1);
    await sortCapture(sortDeps(2), capture.id, 1000);
    await edit(item, { status: 'done' }, 3);
    expect(await find(item.id)).toMatchObject({ title: 'Tandarts bellen', status: 'done' });
    await edit(item, { deletedAt: at(4).toISOString() }, 4);
    expect((await find(item.id)).deletedAt).toBe(at(4).toISOString());
  });

  it('a hand edit after sorting still wins as before', async () => {
    const { capture, item } = await put('huisarts bellen', 1);
    await sortCapture(sortDeps(2), capture.id, 1000);
    await edit(await find(item.id), { title: 'Huisarts bellen over uitslag', list: 'work' }, 3);
    expect(await find(item.id)).toMatchObject({ title: 'Huisarts bellen over uitslag', list: 'work' });
  });
});

describe('reading the cover from the model', () => {
  it('accepts a short cover and tidies small slips', () => {
    expect(parseCoverOutput({ title: '"telefoontje plegen."' }, 'Huisarts bellen over de uitslag')).toBe('Telefoontje plegen');
    // A name's initial keeps its full stop.
    expect(parseCoverOutput({ title: 'Iets bestellen voor A.' }, 'Cadeau voor Anouk bestellen')).toBe('Iets bestellen voor A.');
    expect(parseCoverOutput({ title: '"Vragen naar B."' }, 'Bram vragen hoe het gaat')).toBe('Vragen naar B.');
  });

  it('rejects anything that hides nothing or is not a short label', () => {
    const note = 'Huisarts bellen over de uitslag';
    for (const bad of [{}, { title: '' }, { title: 'een twee drie vier vijf zes zeven' }, { title: 'x'.repeat(61) }, null]) {
      expect(() => parseCoverOutput(bad, note)).toThrow(InvalidOutput);
    }
    // The whole note again, or all of its words: that is no cover.
    expect(() => parseCoverOutput({ title: 'Condooms' }, 'Condooms')).toThrow(InvalidOutput);
    expect(() => parseCoverOutput({ title: 'Bellen huisarts' }, 'huisarts bellen')).toThrow(InvalidOutput);
    expect(parseCoverOutput({ title: 'Drogisterij-artikel' }, 'Condooms')).toBe('Drogisterij-artikel');
  });

  it('rejects a day or time the note does not have; keeps one it has', () => {
    const note = 'Afspraak maken bij de dermatoloog voor die vlek op mijn rug';
    for (const title of ['Afspraak maken voor woensdag', 'Afspraak maken volgende week', 'Iets ophalen vandaag', 'Bellen om 5 uur', 'Plans for next year']) {
      expect(() => parseCoverOutput({ title }, note)).toThrow(InvalidOutput);
    }
    expect(parseCoverOutput({ title: 'Afspraak dinsdag verzetten' }, 'Psycholoog mailen om de afspraak van dinsdag te verzetten')).toBe('Afspraak dinsdag verzetten');
    expect(parseCoverOutput({ title: 'Betaling regelen voor maart' }, 'Belastingschuld van 2.400 euro aflossen voor 1 maart')).toBe('Betaling regelen voor maart');
    expect(parseCoverOutput({ title: 'Plans for next year' }, 'I think I want to quit my job and start my own company next year')).toBe('Plans for next year');
    expect(parseCoverOutput({ title: 'Iets voor morgen' }, 'morgenochtend condooms kopen')).toBe('Iets voor morgen');
  });

  it('sends the note, its kind and its language, and forces the tool', () => {
    expect(buildCoverMessage({ text: 'Condooms', list: 'groceries', topic: null })).toContain('Kind: shopping item');
    expect(buildCoverMessage({ text: 'huisarts bellen', list: 'work', topic: null })).toContain('Kind: to-do (work)');
    const thought = buildCoverMessage({ text: 'ik wil haar vertellen dat ik me rot voel over de ruzie', list: 'thoughts', topic: 'Anouk' });
    expect(thought).toContain('Kind: thought\n\nTopic: Anouk');
    expect(thought).toContain('Write the cover title in Dutch.');
    expect(thought).toContain('<note>\nik wil haar vertellen dat ik me rot voel over de ruzie\n</note>');
    expect(buildCoverMessage({ text: 'ask HR about the raise before my review', list: 'work', topic: null })).toContain('Write the cover title in English.');
    const request = buildCoverRequest({ text: 'Condooms', list: 'groceries', topic: null });
    expect(request).toMatchObject({ model: 'claude-haiku-5-5', tool_choice: { type: 'tool', name: COVER_TOOL_NAME } });
    expect(request).not.toHaveProperty('temperature');
  });
});

describe('making cover titles', () => {
  it('covers private items of every list but Info, and nothing else', async () => {
    const todo = await put('w sollicitatiebrief afmaken', 1, { private: true, provisional: false });
    const grocery = await put('g condooms', 2, { private: true, provisional: false });
    const thought = await put('t Anouk: ik voel me rot over zondag', 3, { private: true });
    await put('c Bank: pincode 1234', 4, { private: true });
    await put('w kwartaalcijfers nakijken', 4, { provisional: false });
    expect(await coverPending(coverDeps(), 10, 1000)).toMatchObject({ covered: 3, failed: 0 });
    expect(coverCalls.map((c) => [c.list, c.topic])).toEqual([
      ['thoughts', 'Anouk'],
      ['groceries', null],
      ['work', null],
    ]);
    expect(await find(todo.item.id)).toMatchObject({ cover: 'Telefoontje plegen' });
    expect(await find(grocery.item.id)).toMatchObject({ cover: 'Telefoontje plegen' });
    expect(await find(thought.item.id)).toMatchObject({ cover: 'Telefoontje plegen' });
    await coverPending(coverDeps(6), 10, 1000);
    expect(coverCalls).toHaveLength(3);
  });

  it('a cover typed by hand means none is made', async () => {
    await put('w sollicitatiebrief afmaken', 1, { private: true, provisional: false, ownCover: 'Brief' });
    expect(await coverPending(coverDeps(), 10, 1000)).toMatchObject({ covered: 0 });
    expect(coverCalls).toHaveLength(0);
  });

  it('waits for the sorter, unless sorting takes too long', async () => {
    const { item } = await put('x huisarts bellen', 1, { private: true });
    await coverPending(coverDeps(5), 10, 1000);
    expect(coverCalls).toHaveLength(0);
    await coverPending(coverDeps(12), 10, 1000);
    expect(row(item.id).cover).toBe('Telefoontje plegen');
  });

  it('reaches devices without changing updatedAt, so a device edit keeps winning', async () => {
    const { item } = await put('w sollicitatiebrief afmaken', 1, { private: true, provisional: false });
    const { cursor } = await pull();
    await coverPending(coverDeps(), 10, 1000);
    const changes = await pull(cursor);
    expect(changes.items).toEqual([expect.objectContaining({ id: item.id, cover: 'Telefoontje plegen', updatedAt: item.updatedAt })]);
  });

  it('a new text clears the cover and gets a new one; other edits keep it', async () => {
    const { item } = await put('w sollicitatiebrief afmaken', 1, { private: true, provisional: false });
    await coverPending(coverDeps(), 10, 1000);
    await edit(await find(item.id), { status: 'done' }, 6);
    expect(row(item.id).cover).toBe('Telefoontje plegen');
    await edit(await find(item.id), { title: 'Sollicitatiebrief Bol afmaken', status: 'open' }, 7);
    expect(row(item.id)).toMatchObject({ cover: null, cover_tries: 0 });
    coverAnswer = () => ({ title: 'Brief afmaken' });
    await coverPending(coverDeps(8), 10, 1000);
    expect(coverCalls.at(-1)!.text).toBe('Sollicitatiebrief Bol afmaken');
    expect(row(item.id).cover).toBe('Brief afmaken');
  });

  it('a text the sorter rewrites gets its cover after sorting, from the new text', async () => {
    const { capture, item } = await put('xw sollicitatiebrief coolblue afmaken');
    sortAnswer = () => out({ title: 'Sollicitatiebrief Coolblue afmaken', list: 'work' });
    await sortCapture(sortDeps(2), capture.id, 1000);
    await coverPending(coverDeps(3), 10, 1000);
    expect(coverCalls).toEqual([{ text: 'Sollicitatiebrief Coolblue afmaken', list: 'work', topic: null }]);
    expect(row(item.id).cover).toBe('Telefoontje plegen');
  });

  it('does not store a cover for a text that changed while the model was answering', async () => {
    const { item } = await put('w sollicitatiebrief afmaken', 1, { private: true, provisional: false });
    coverAnswer = () => {
      db.raw.prepare("UPDATE items SET title = 'Iets heel anders' WHERE id = ?").run(item.id);
      return { title: 'Brief afmaken' };
    };
    await coverPending(coverDeps(), 10, 1000);
    expect(row(item.id).cover).toBeNull();
  });

  it('a failed attempt waits longer each time, and gives up after the last one', async () => {
    const { item } = await put('g condooms', 1, { private: true, provisional: false });
    coverAnswer = () => ({ title: 'Condooms' }); // hides nothing
    expect(await coverPending(coverDeps(5), 10, 1000)).toMatchObject({ failed: 1 });
    expect(row(item.id)).toMatchObject({ cover: null, cover_tries: 1, cover_next_at: at(6).toISOString() });
    await coverPending(coverDeps(5), 10, 1000);
    expect(coverCalls).toHaveLength(1);
    for (let i = 2; i <= MAX_COVER_TRIES; i++) {
      await coverPending({ ...coverDeps(), now: new Date(Date.parse(row(item.id).cover_next_at as string)) }, 10, 1000);
    }
    expect(coverCalls).toHaveLength(MAX_COVER_TRIES);
    await coverPending({ ...coverDeps(), now: new Date(Date.UTC(2027, 0, 30)) }, 10, 1000);
    expect(coverCalls).toHaveLength(MAX_COVER_TRIES);
  });

  it('stops at the daily cap without using up an attempt', async () => {
    const { item } = await put('g condooms', 1, { private: true, provisional: false });
    const capped = { ...S, llm: { ...S.llm, dailyCap: 0 } };
    expect(await coverPending(coverDeps(5, capped), 10, 1000)).toMatchObject({ capped: 1 });
    expect(coverCalls).toHaveLength(0);
    expect(row(item.id)).toMatchObject({ cover_tries: 0, cover_next_at: at(5, 14).toISOString() });
  });

  it('two runs at once cover an item only once', async () => {
    await put('g condooms', 1, { private: true, provisional: false });
    const both = await Promise.all([coverPending(coverDeps(), 10, 1000), coverPending(coverDeps(), 10, 1000)]);
    expect(both.map((t) => t.covered).sort()).toEqual([0, 1]);
    expect(coverCalls).toHaveLength(1);
  });
});

describe('covers inside the sync request and on the cron', () => {
  const env = (extra: Partial<Env> = {}): Env => ({ DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-test', ...extra });
  const post = (body: unknown, e = env()) =>
    worker.fetch(new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) }), e);
  const reply = (name: string, input: unknown) =>
    new Response(JSON.stringify({ content: [{ type: 'tool_use', id: 't', name, input }], usage: { input_tokens: 400, output_tokens: 15 } }), { status: 200 });
  const toolOf = (init: RequestInit) => (JSON.parse(init.body as string) as { tool_choice: { name: string } }).tool_choice.name;

  afterEach(() => vi.unstubAllGlobals());

  it('a private capture comes back sorted and with its cover in the same answer', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const tool = toolOf(init);
      seen.push(tool);
      if (tool === COVER_TOOL_NAME) return reply(tool, { title: 'Brief afmaken' });
      return reply(tool, out({ title: 'Sollicitatiebrief afmaken', list: 'work' }));
    });
    const made = createCapture('xw sollicitatiebrief afmaken', 'typed', at(3), S, newId, []);
    const body = (await (await post({ since: 0, captures: [made.capture], items: [made.item] })).json()) as SyncResponse;
    expect(body.items[0]).toMatchObject({ id: made.item.id, list: 'work', private: true, cover: 'Brief afmaken' });
    expect(seen).toEqual(['file_items', COVER_TOOL_NAME]);
  });

  it('a long private thought gets its short title and its cover side by side', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const tool = toolOf(init);
      return reply(tool, { title: tool === HEADLINE_TOOL_NAME ? 'Ruzie van zondag uitpraten' : 'Over zondag' });
    });
    const made = createCapture('t Anouk: ik wil haar vertellen dat ik me nog steeds rot voel over de ruzie van zondag', 'typed', at(3), S, newId, []);
    const body = (await (await post({ since: 0, captures: [made.capture], items: [{ ...made.item, private: true }] })).json()) as SyncResponse;
    expect(body.items[0]).toMatchObject({ private: true, cover: 'Over zondag', headline: 'Ruzie van zondag uitpraten' });
  });

  it('the cron picks up what the sync request could not finish', async () => {
    vi.stubGlobal('fetch', async () => new Response('overloaded', { status: 529 }));
    const made = createCapture('g condooms', 'typed', at(3), S, newId, []);
    await post({ since: 0, captures: [], items: [{ ...made.item, private: true, provisional: false }] });
    expect(row(made.item.id).cover).toBeNull();
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => reply(toolOf(init), { title: 'Drogisterij-artikel' }));
    await runCron(env(), new Date(Date.now() + 10 * 60_000));
    expect(row(made.item.id).cover).toBe('Drogisterij-artikel');
  });

  it('nothing is sent when sorting is switched off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const made = createCapture('g condooms', 'typed', at(3), S, newId, []);
    await post({ since: 0, items: [{ ...made.item, private: true, provisional: false }], settings: { value: { ...S, llm: { ...S.llm, enabled: false } }, updatedAt: at(3).toISOString() } });
    await runCron(env(), at(20));
    expect(spy).not.toHaveBeenCalled();
  });
});
