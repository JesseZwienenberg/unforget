// The names and words that go along with a long recording: from his topics, from what he typed,
// and from what he put right by hand. Every name here is made up.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { sortCapture } from '../src/sort/apply';
import { sync } from '../src/sync';
import { tidyPending } from '../src/tidy/apply';
import { differences, sameName } from '../src/tidy/check';
import { buildTidyMessage, type TidyInput } from '../src/tidy/prompt';
import { corrections, knownWords, namesIn } from '../src/tidy/words';
import { createTestD1, type TestD1 } from './d1';

describe('names in what he typed', () => {
  it('words with a capital, but not the first of a sentence', () => {
    expect(namesIn('Cadeau voor Anouk kopen. Daarna Bram bellen over Vattenfall')).toEqual(['Anouk', 'Bram', 'Vattenfall']);
    expect(namesIn('appen met Anouk: Zin in Hyrox?\nMorgen met De Boer')).toEqual(['Anouk', 'Hyrox', 'De', 'Boer']);
    expect(namesIn("Anouk's fiets naar Jan-Willem, en de ING bellen")).toEqual(['Jan-Willem', 'ING']);
  });

  it('no links, codes, "I" or the days', () => {
    expect(namesIn('zie https://Example.com/Pad en code A4B7 want I think Monday works for Sanne')).toEqual(['Sanne']);
  });
});

describe('the same name', () => {
  it.each([['Anoek', 'Anouk'], ['Haneke', 'Hanneke'], ['Marc', 'Mark'], ['Eric', 'Erik'], ['Vattenval', 'Vattenfall'], ['Karin', 'Karen']])('%s is %s', (a, b) => expect(sameName(a, b)).toBe(true));
  it.each([['Tim', 'Tom'], ['Anna', 'Anouk'], ['Bram', 'Bart'], ['Sanne', 'Hanneke'], ['Joris', 'Joost'], ['Demi', 'Dennis']])('%s is not %s', (a, b) => expect(sameName(a, b)).toBe(false));
});

describe('what he put right', () => {
  it('is the words that differ, when they sound alike', () => {
    expect(corrections('Ik heb met Anoek gebeld over Vattenval, en over de poel rekwest.', 'Ik heb met Anouk gebeld over Vattenfall, en over de pull request.')).toEqual([
      ['Anoek', 'Anouk'],
      ['Vattenval', 'Vattenfall'],
      ['poel rekwest', 'pull request'],
    ]);
    expect(corrections('De vaas moet nog aan de lijn', 'De was moet nog aan de lijn')).toEqual([['vaas', 'was']]);
    expect(corrections('De bandera ging goed, Denis het klaar', 'De bandeja ging goed, dan is het klaar')).toEqual([
      ['bandera', 'bandeja'],
      ['Denis', 'dan is'],
    ]);
    expect(corrections('Anoek bellen', 'Anouk bellen')).toEqual([['Anoek', 'Anouk']]);
  });

  it.each([
    ['another choice', 'Ik vraag Bram om te helpen', 'Ik vraag Sanne om te helpen'],
    ['another day', 'We gaan dinsdag weer', 'We gaan donderdag weer'],
    ['another number', 'Het kost vier euro', 'Het kost vijf euro'],
    ['“niet” added', 'Ik vind het leuk', 'Ik vind het niet leuk'],
    ['another form of the word', 'Hij gaat naar huis en loopt', 'Hij gaan naar huis en loop'],
    ['one little word for another', 'Ik kan het wel doen met die fiets', 'Ik kon het wel doen met de fiets'],
    ['a day, also when it becomes something else', 'We gaan naar Morgen toe', 'We gaan naar Morgan toe'],
    ['a sentence added or taken out', 'Ik ga naar huis. Dat was het.', 'Ik ga naar huis.'],
    ['full stops and capitals', 'ik ga naar huis dat was het', 'Ik ga naar huis. Dat was het!'],
    ['a word cut in two', 'De test omgeving ligt eruit', 'De testomgeving ligt eruit'],
    ['another text altogether', 'Iets over de vakantie in Spanje', 'Melk, brood en eieren halen'],
  ])('%s teaches nothing', (_, before, after) => expect(corrections(before, after)).toEqual([]));

  it('differences: nothing for two texts that have little in common', () => {
    expect(differences('a b c', 'a b c')).toEqual([]);
    const other = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    expect(differences(other, 'iets heel anders')).toEqual([]);
  });
});

describe('what the model is told', () => {
  const text = 'ik sprak Anoek';
  it('the names and the corrected words, before the message', () => {
    const message = buildTidyMessage({ text, names: ['Anouk', 'Vattenfall'], corrected: [['poel rekwest', 'pull request']] });
    expect(message).toMatch(/spelled right: Anouk \| Vattenfall\.[\s\S]*- poel rekwest → pull request\n[\s\S]*<message>\nik sprak Anoek\n<\/message>$/);
  });
  it('nothing extra when nothing is known', () => {
    expect(buildTidyMessage({ text, names: [], corrected: [] })).toBe(buildTidyMessage({ text }));
  });
});

// ---- against a real SQLite database --------------------------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 16, 13, minute));
const TOKENS = { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 };
const REST = 'en daarna zijn we met de trein naar huis gegaan omdat het al laat was en iedereen wilde slapen maar ik bleef nog even op de bank zitten met een boek over vogels en een kop thee want ik was nog lang niet moe en ik moest nog nadenken over morgen';
let db: TestD1;
let minute: number;
beforeEach(() => {
  db = createTestD1();
  minute = 0;
});
const find = async (id: string) => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(minute))).items.find((i) => i.id === id)!;
const known = (settings: Settings = DEFAULT_SETTINGS) => knownWords(db.d1, settings, 'none');
const editedFrom = (id: string) => (db.raw.prepare('SELECT edited_from FROM items WHERE id = ?').get(id) as { edited_from: string | null }).edited_from;

/** A capture that was sorted into one item. */
async function add(text: string, { spoken = false, list = 'personal', topic = null as string | null } = {}): Promise<Item> {
  const now = at(++minute);
  const { capture, item } = createCapture(text, 'typed', now, DEFAULT_SETTINGS, newId);
  await sync(db.d1, { since: 0, captures: [spoken ? { ...capture, spoken } : capture], items: [item], settings: null }, now);
  const title = item.title;
  const sorter = async () => ({ output: { misheard: [], items: [{ title, list, topic, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] }, tokens: TOKENS });
  await sortCapture({ db: db.d1, sorter, settings: DEFAULT_SETTINGS, now }, capture.id, 1000);
  return find(item.id);
}
async function change(item: Item, patch: Partial<Item>): Promise<Item> {
  const now = at(++minute);
  await sync(db.d1, { since: 0, captures: [], items: [{ ...item, ...patch, updatedAt: now.toISOString() }], settings: null }, now);
  return find(item.id);
}
async function tidy(paragraphs: string[]): Promise<TidyInput> {
  let asked!: TidyInput;
  const tidier = async (input: TidyInput) => ((asked = input), { output: { paragraphs }, tokens: TOKENS });
  const titler = async () => ({ output: { title: 'Een titel' }, tokens: TOKENS });
  const tally = await tidyPending({ db: db.d1, tidier, titler, settings: DEFAULT_SETTINGS, now: at(++minute) }, 1, 1000);
  expect(tally.tidied).toBe(1);
  return asked;
}

describe('what the app knows', () => {
  it('his topics and the names he typed, one spelling each, the most used and newest first', async () => {
    await add('Ik wil nog iets bespreken', { list: 'thoughts', topic: 'Anouk' });
    await add('Cadeau voor Sanne kopen');
    await add('p Naar Hyrox met Sanne');
    await add('Morgen Anoek en Bram appen');
    expect(await known()).toEqual({ names: ['Anouk', 'Sanne', 'Bram', 'Hyrox'], corrected: [] });
  });

  it('not what was spoken, Info, or what is gone', async () => {
    await add('ik moet Anoek nog bellen', { spoken: true });
    await add('c Kantoor: wifi van Geheim', { list: 'info' });
    await add('de code van Kluis is 1234', { list: 'info' });
    const gone = await add('Bellen met Joris');
    const stamp = at(++minute).toISOString();
    db.raw.prepare('UPDATE captures SET deleted_at = ? WHERE id = ?').run(stamp, gone.captureId);
    expect(await known()).toEqual({ names: [], corrected: [] });
  });

  it('the topic of the recording itself does not count: it may be misheard too', async () => {
    const item = await add(`ik sprak Anoek gisteren ${REST}`, { spoken: true, list: 'thoughts', topic: 'Anoek' });
    expect((await knownWords(db.d1, DEFAULT_SETTINGS, item.captureId!)).names).toEqual([]);
    expect((await known()).names).toEqual(['Anoek']);
  });
});

describe('a word he puts right by hand', () => {
  const heard = `ik heb vandaag met Vattenval gebeld over de poel rekwest ${REST}`;
  const first = `Ik heb vandaag met Vattenval gebeld over de poel rekwest. En ${REST.slice(3)}.`;

  it('is understood in the next recording', async () => {
    const item = await add(heard, { spoken: true });
    expect(await tidy([first])).toMatchObject({ names: [], corrected: [] });
    const tidied = await find(item.id);
    expect(tidied.tidied).toBe(first);
    await change(tidied, { title: first.replace('Vattenval', 'Vattenfall').replace('poel rekwest', 'pull request') });

    const next = await add(`morgen nog een keer naar Vattenval want die poel rekwest is nog niet klaar ${REST}`, { spoken: true });
    const asked = await tidy([`Morgen nog een keer naar Vattenfall, want die pull request is nog niet klaar. En ${REST.slice(3)}.`]);
    expect(asked.corrected).toEqual([
      ['Vattenval', 'Vattenfall'],
      ['poel rekwest', 'pull request'],
    ]);
    expect(asked.names).toEqual(['Vattenfall']);
    // A name for another name: only accepted because he put it right himself.
    expect((await find(next.id)).tidied).toContain('Morgen nog een keer naar Vattenfall, want die pull request is nog niet klaar.');
  });

  it('also in a short recording, and after changing it more than once', async () => {
    const item = await add('Anoek appen over zaterdag', { spoken: true });
    const once = await change(item, { title: 'Anook appen over zaterdag' });
    const twice = await change(once, { title: 'Anouk appen over zaterdag' });
    expect(editedFrom(item.id)).toBe('Anoek appen over zaterdag');
    expect(await known()).toEqual({ names: ['Anouk'], corrected: [['Anoek', 'Anouk']] });
    // Moving it or ticking it off changes nothing; deleting it makes the app forget.
    await change(twice, { list: 'work', status: 'done' });
    expect((await known()).corrected).toHaveLength(1);
    await change(await find(item.id), { deletedAt: at(++minute).toISOString() });
    expect(await known()).toEqual({ names: [], corrected: [] });
  });

  it('not from something he typed, not from Info, and not when learning is off', async () => {
    const typed = await add('Anoek mailen');
    await change(typed, { title: 'Anouk mailen' });
    expect((await known()).corrected).toEqual([]);
    const spoken = await add('Anoek bellen', { spoken: true });
    await change(spoken, { title: 'Anouk bellen' });
    const off = { ...DEFAULT_SETTINGS, llm: { ...DEFAULT_SETTINGS.llm, learnFromFixes: false } };
    expect((await known(off)).corrected).toEqual([]);
    expect((await known()).corrected).toEqual([['Anoek', 'Anouk']]);
    await change(await find(spoken.id), { list: 'info' });
    expect((await known()).corrected).toEqual([]);
  });

  it('the newest one wins when he put the same word right in two ways', async () => {
    for (const [was, now] of [['Kwak', 'Quack'], ['Kwak', 'Kwack']]) {
      const item = await add(`${was} bellen over zaterdag`, { spoken: true });
      await change(item, { title: `${now} bellen over zaterdag` });
    }
    expect((await known()).corrected).toEqual([['Kwak', 'Kwack']]);
  });

  it('the app’s own text is kept only when the text changes', async () => {
    const item = await add('Anouk bellen', { spoken: true });
    await change(item, { starred: true });
    expect(editedFrom(item.id)).toBeNull();
  });
});
