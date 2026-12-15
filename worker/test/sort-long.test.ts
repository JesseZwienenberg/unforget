// A long message keeps every word, whatever the sorter makes of it. CI never calls the real
// model: a stand-in answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, ListId } from '../../shared/src/types';
import { settle, sortCapture } from '../src/sort/apply';
import { heardAsMeant } from '../src/sort/misheard';
import { InvalidOutput, parseSortOutput, type SortedItem } from '../src/sort/output';
import { buildRequest, buildUserMessage, SPOKEN_TOOL, type PromptInput } from '../src/sort/prompt';
import { holdsMost, LONG_NOTE } from '../src/sort/whole';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const NOW = new Date('2026-12-15T09:00:00.000Z');
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
const grocery = (name: string): SortedItem => ({ ...base, title: name, list: 'groceries', grocery: { canonicalName: name, displayName: name, quantity: null, section: 'Food' } });

const STORY =
  'ik zat te denken over de indeling van de app want nu moet ik steeds zoeken waar iets staat gisteren zei Anouk dat ze over een half uur zou bellen maar dat werd pas na het eten dus toen heb ik alvast een lijstje gemaakt met dingen die beter kunnen ten eerste de kleuren die zijn mooi maar in de zon zie je weinig verschil';
const WHOLE = `I${STORY.slice(1)}`;
const SHOPPING =
  'oké even kijken wat hebben we allemaal nodig melk eieren belegen kaas yoghurt een heel brood pindakaas hagelslag bananen appels komkommer tomaten paprika uien knoflook kipfilet spaghetti tomatensaus rijst sperziebonen en dan nog koffie thee afwasmiddel toiletpapier vuilniszakken tandpasta shampoo en oh ja ook nog olijfolie boter karnemelk en een zak chips voor zaterdag';
const PRODUCTS =
  'melk eieren belegen kaas|yoghurt|brood|pindakaas|hagelslag|bananen|appels|komkommer|tomaten|paprika|uien|knoflook|kipfilet|spaghetti|tomatensaus|rijst|sperziebonen|koffie|thee|afwasmiddel|toiletpapier|vuilniszakken|tandpasta'.split('|');
const CHORES =
  'wat moet er deze week allemaal nog gebeuren de tandarts bellen voor een nieuwe afspraak de belastingaangifte afmaken de fiets naar de fietsenmaker brengen een verjaardagscadeau voor oma kopen de planten op het balkon water geven de schuur opruimen en de oude verf wegbrengen naar de milieustraat en het logeerbed opmaken voor Bram';
const TASKS = [
  'tandarts bellen voor een nieuwe afspraak',
  'belastingaangifte afmaken',
  'fiets naar de fietsenmaker brengen',
  'verjaardagscadeau voor oma kopen',
  'planten op het balkon water geven',
  'schuur opruimen',
  'oude verf wegbrengen naar de milieustraat',
  'logeerbed opmaken voor Bram',
];

describe('what the model is asked', () => {
  const input: PromptInput = { text: STORY, capturedAt: NOW, settings: S, fixedList: null, deviceRemindAt: null };

  it('a long message comes with a note, away from the time lines', () => {
    const parts = buildUserMessage({ ...input, spoken: true }).split('\n\n');
    expect(parts.at(-1)).toMatch(/^Capture:/);
    expect(parts.at(-2)).toMatch(/^Clock hints:/);
    expect(parts.at(-3)).toMatch(/^Device reminder:/);
    expect(parts.at(-4)).toBe(LONG_NOTE);
    expect(buildRequest({ ...input, spoken: true })).toMatchObject({ tools: [SPOKEN_TOOL] });
  });

  it('a capture of 50 words or less gets exactly the request it got before', () => {
    const short = { ...input, text: STORY.split(' ').slice(0, 50).join(' ') };
    expect(buildUserMessage(short)).not.toContain('Long capture');
    expect(buildUserMessage(input)).toContain('Long capture');
  });

  it('a list gets room for an answer with every product in it', () => {
    const room = (text: string) => (buildRequest({ ...input, text }) as { max_tokens: number }).max_tokens;
    expect(room('melk')).toBe(1500);
    expect(room('morgen om 9 uur de garage bellen over de winterbanden')).toBe(1500);
    expect(room('melk '.repeat(40))).toBe(3000); // about 70 tokens a product
    expect(room('melk '.repeat(5000))).toBe(5000);
  });
});

describe('what the model may answer', () => {
  const answer = (title: string) => ({ items: [{ title, list: 'thoughts', topic: 'App', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] });

  it('a thought copied word for word is accepted, however long the capture is', () => {
    const text = `${STORY} `.repeat(5).trim();
    expect(text.length).toBeGreaterThan(1500);
    expect(parseSortOutput(answer(text), S, text)[0]!.title).toBe(text);
  });

  it('a shopping list of 60 products is accepted, more is not', () => {
    const list = (count: number) => ({ items: Array.from({ length: count }, (_, i) => grocery(`product ${i}`)) });
    expect(parseSortOutput(list(60), S)).toHaveLength(60);
    expect(() => parseSortOutput(list(61), S)).toThrow(InvalidOutput);
  });

  it('a title far longer than the capture is still refused', () => {
    expect(() => parseSortOutput(answer('x'.repeat(301)), S, 'melk')).toThrow(InvalidOutput);
    expect(() => parseSortOutput(answer(`${STORY} ${STORY}`), S, STORY)).toThrow(InvalidOutput);
  });
});

describe('settling a long message', () => {
  const settled = (items: SortedItem[], text: string, fixedList: ListId | null = null) => settle(items, fixedList, null, S, { text });

  it.each(['personal', 'work', 'thoughts', 'info'] as const)('one item on %s holds every word', (list) => {
    expect(settled([{ ...base, list, title: 'indeling van de app' }], STORY)).toEqual([expect.objectContaining({ list, title: WHOLE })]);
  });

  it('keeps the reminder the model found', () => {
    const remindAt = '2026-12-16T08:00:00.000Z';
    expect(settled([{ ...base, title: 'indeling van de app', remindAt }], STORY)[0]).toMatchObject({ title: WHOLE, remindAt });
  });

  it('a guess, or a list picked with a prefix, holds every word too', () => {
    expect(settled([{ ...base, confidence: 0.3 }], STORY)[0]).toMatchObject({ list: 'personal', unsorted: true, title: WHOLE });
    expect(settled([{ ...base, list: 'thoughts' }], STORY, 'work')).toEqual([expect.objectContaining({ list: 'work', title: WHOLE })]);
  });

  it('a list of groceries, or of separate tasks, is split as usual', () => {
    expect(settled(PRODUCTS.map(grocery), SHOPPING)).toHaveLength(PRODUCTS.length);
    expect(settled(TASKS.map((title) => ({ ...base, title })), CHORES).map((i) => i.title.toLowerCase())).toEqual(TASKS.map((t) => t.toLowerCase()));
  });

  it('a split that would lose words keeps the message itself as well, with the tasks and their times', () => {
    const remindAt = '2026-12-15T09:30:00.000Z';
    const items = settled([{ ...base, title: 'Anouk bellen', remindAt }, { ...base, title: 'kleuren van de app' }], STORY);
    expect(items.map((i) => [i.list, i.title, i.remindAt])).toEqual([
      ['personal', 'Anouk bellen', remindAt],
      ['personal', 'Kleuren van de app', null],
      ['thoughts', WHOLE, null],
    ]);
    expect(items[2]!.topic).toBeNull();
    // With a prefix the message stays on the list it picked; that list has no topics.
    const work = settled([{ ...base, title: 'een' }, { ...base, title: 'twee' }], STORY, 'work');
    expect(work.at(-1)).toMatchObject({ list: 'work', title: WHOLE });
    expect(work.at(-1)).not.toHaveProperty('topic');
  });

  it('a story the model takes for one grocery is kept', () => {
    expect(settled([grocery('melk')], STORY).map((i) => i.list)).toEqual(['groceries', 'thoughts']);
  });

  it('a short capture is settled as before', () => {
    expect(settled([{ ...base, title: 'tandarts bellen' }], 'niet vergeten de tandarts te bellen')[0]!.title).toBe('Tandarts bellen');
    expect(settled([{ ...base, title: 'een' }, { ...base, title: 'twee' }], 'een en nog veel meer woorden en dan twee')).toHaveLength(2);
  });

  it('holdsMost leaves out small words and times', () => {
    const items = [{ ...base, title: 'tandarts bellen' }];
    expect(holdsMost(items, 'morgen om 9 uur de tandarts bellen')).toBe(true);
    expect(holdsMost(items, 'tandarts bellen want mijn linker kies doet pijn')).toBe(false);
  });
});

describe('a misheard word in a long message', () => {
  it('is put right only where it is clear which one is meant', () => {
    const misheard = [{ heard: 'vaas', meant: 'was' }];
    const once = `${STORY} en ik moet de vaas nog ophangen`;
    expect(heardAsMeant(once, { misheard })).toBe(once.replace('vaas', 'was'));
    const twice = `de vaas staat op tafel ${once}`;
    expect(heardAsMeant(twice, { misheard })).toBe(twice);
  });
});

// ---- the full path against a real SQLite database -------------------------------

describe('a long message from the phone to the list', () => {
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  let db: TestD1;
  beforeEach(() => {
    db = createTestD1();
  });

  async function file(text: string, output: unknown, spoken = true): Promise<{ outcome: string; items: Item[]; raw: string }> {
    const { capture, item } = createCapture(text, 'typed', NOW, S, newId);
    await sync(db.d1, { since: 0, captures: [spoken ? { ...capture, spoken } : capture], items: [item], settings: null }, NOW);
    const sorter = async () => ({ output, tokens: { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 } });
    const outcome = await sortCapture({ db: db.d1, sorter, settings: S, now: NOW }, capture.id, 1000);
    const back = await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, NOW);
    return { outcome, items: back.items.filter((i) => !i.deletedAt), raw: back.captures[0]!.text };
  }
  const one = (item: Record<string, unknown>) => ({ misheard: [], items: [{ title: 'Indeling van de app', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }] });

  it('ends up as one item with all its words, and no reminder from halfway the story', async () => {
    const { outcome, items, raw } = await file(STORY, one({ list: 'personal' }));
    expect(outcome).toBe('sorted');
    expect(items).toEqual([expect.objectContaining({ list: 'personal', title: WHOLE, remindAt: null, provisional: false })]);
    expect(raw).toBe(STORY);
  });

  it('also when the model copies the whole text (this failed before, after six tries)', async () => {
    const { outcome, items } = await file(STORY, one({ list: 'thoughts', title: STORY, topic: 'App' }));
    expect(outcome).toBe('sorted');
    expect(items).toEqual([expect.objectContaining({ list: 'thoughts', topic: 'App', title: WHOLE })]);
  });

  it('a message of 8,000 words arrives in full', async () => {
    const text = Array.from({ length: 8000 }, (_, i) => `w${i}`).join(' ');
    const { items } = await file(text, one({ list: 'thoughts' }));
    expect(items).toHaveLength(1);
    expect(items[0]!.title).toBe(`W${text.slice(1)}`);
  });

  it('a shopping list of 60 products becomes 60 groceries, in the order they were said', async () => {
    const names = Array.from({ length: 60 }, (_, i) => `product${String(i).padStart(2, '0')}`);
    const { outcome, items } = await file(names.join(' '), { misheard: [], items: names.map((name) => ({ ...grocery(name) })) });
    expect(outcome).toBe('sorted');
    expect(items.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((i) => i.title.toLowerCase())).toEqual(names);
  });

  it('a split that loses words leaves the tasks and the whole message', async () => {
    const task = { topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9, list: 'personal' };
    const { items } = await file(STORY, { misheard: [], items: [{ ...task, title: 'Anouk bellen' }, { ...task, title: 'kleuren van de app' }] });
    expect(items.map((i) => [i.list, i.title]).sort()).toEqual([
      ['personal', 'Anouk bellen'],
      ['personal', 'Kleuren van de app'],
      ['thoughts', WHOLE],
    ]);
    expect(new Set(items.map((i) => i.id)).size).toBe(3);
  });
});
