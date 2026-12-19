import { describe, expect, it } from 'vitest';
import { MAX_ASK_ITEMS, MAX_ASK_TEXT, parseAskRequest } from '$shared/ask';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS, withDefaults } from '$shared/settings';
import type { Item } from '$shared/types';
import { askItem, askProblem, askWords, closestMatches, excerpt, isQuestion, mayAsk, pickForAsk, rank } from '../src/lib/ask';
import { searchWords } from '../src/lib/search';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const TZ = 'Europe/Amsterdam';

function item(text: string, patch: Partial<Item> = {}, minute = 0): Item {
  const at = new Date(Date.UTC(2026, 11, 7, 10, minute));
  const made = createCapture(text, 'typed', at, DEFAULT_SETTINGS, newId).item;
  return { ...made, updatedAt: at.toISOString(), ...patch };
}
const titles = (items: Item[]) => items.map((i) => i.title);
const ALL = { showPrivate: true, info: true };
const SAFE = { showPrivate: false, info: false };

describe('the words of a question', () => {
  it('leaves out the small words, in Dutch and English', () => {
    expect(askWords('Wat was het slotnummer van mijn fiets?')).toEqual(['slotnummer', 'fiets']);
    expect(askWords('what did I want to tell Sanne again?')).toEqual(['want', 'tell', 'sanne']);
    expect(askWords('wifi-wachtwoord oma')).toEqual(['wifi-wachtwoord', 'oma']);
    expect(askWords('code 4821 of 9040#')).toEqual(['code', '4821', '9040#']);
    expect(askWords('wat is het?')).toEqual([]);
  });

  it('knows a question from a plain search', () => {
    expect(isQuestion('wat was het slotnummer')).toBe(true);
    expect(isQuestion('fietsslot?')).toBe(true);
    expect(isQuestion('fietsslot')).toBe(false);
    expect(isQuestion('parkeercode kantoor')).toBe(false);
    expect(isQuestion('?')).toBe(false);
    expect(isQuestion('   ')).toBe(false);
  });

  it('search itself no longer trips over the question mark', () => {
    expect(searchWords('fietsslot?')).toEqual(['fietsslot']);
    expect(searchWords('? wat')).toEqual(['?', 'wat']); // a lone one is left alone
  });
});

describe('the best matches', () => {
  const bike = item('c Fietsslot 7731');
  const tyre = item('p fietsband plakken', {}, 1);
  const dentist = item('p tandarts bellen', {}, 2);
  const sanne = item('t Sanne: de serie Severance aanraden', {}, 3);
  const pool = [bike, tyre, dentist, sanne];

  it('finds words in any order, and part of a compound word', () => {
    // "slotnummer" is in no item, but shares "slot" with "Fietsslot".
    expect(titles(rank('wat was het slotnummer van mijn fiets?', pool).map((r) => r.item))).toEqual(['Fietsslot 7731', 'Fietsband plakken']);
    expect(titles(rank('wat wilde ik Sanne ook alweer aanraden?', pool).map((r) => r.item))).toEqual(['De serie Severance aanraden']);
  });

  it('counts a rare word for more than a common one', () => {
    const many = [...Array.from({ length: 30 }, (_, i) => item(`p kantoor ding ${i}`, {}, i)), item('p parkeercode kantoor')];
    expect(rank('parkeercode kantoor', many)[0]!.item.title).toBe('Parkeercode kantoor');
  });

  it('puts open before closed, then the newest first, when the match is equal', () => {
    const a = item('p garage bellen', { status: 'done' }, 5);
    const b = item('p garage mailen', {}, 1);
    const c = item('p garage appen', {}, 9);
    expect(titles(rank('garage', [a, b, c]).map((r) => r.item))).toEqual(['Garage appen', 'Garage mailen', 'Garage bellen']);
  });

  it('gives nothing for a question of small words only, or when nothing matches', () => {
    expect(rank('wat is het?', pool)).toEqual([]);
    expect(rank('zwembad openingstijden', pool)).toEqual([]);
    expect(rank('fiets', [])).toEqual([]);
  });

  it('a number only matches whole', () => {
    expect(rank('77310', pool)).toEqual([]);
    expect(titles(rank('7731', pool).map((r) => r.item))).toEqual(['Fietsslot 7731']);
  });
});

describe('what goes along with a question', () => {
  const code = item('c Fietsslot 7731');
  const secret = item('p afspraak dermatoloog fiets', { private: true }, 1);
  const open = item('p fiets naar de fietsenmaker', {}, 2);
  const gone = item('p fiets verkopen', { deletedAt: '2026-12-08T00:00:00.000Z' }, 3);
  const faded = item('p fiets schoonmaken', { status: 'archived' }, 4);

  it('leaves out private items and Info unless he said so, and deleted ones always', () => {
    expect(titles(pickForAsk('fiets', [code, secret, open, gone], [faded], SAFE))).toEqual(['Fiets naar de fietsenmaker', 'Fiets schoonmaken']);
    expect(titles(pickForAsk('fiets', [code, secret, open, gone], [faded], { showPrivate: false, info: true }))).toContain('Fietsslot 7731');
    expect(titles(pickForAsk('fiets', [code, secret, open, gone], [faded], { showPrivate: true, info: false }))).toContain('Afspraak dermatoloog fiets');
    expect(mayAsk(gone, ALL)).toBe(false);
  });

  it('Info stays out by default', () => {
    expect(DEFAULT_SETTINGS.llm.askInfo).toBe(false);
    // Settings saved before the switch existed, or by an older app.
    expect(withDefaults({ llm: { enabled: true, dailyCap: 300, learnFromFixes: true } }).llm.askInfo).toBe(false);
    expect(withDefaults({ llm: { askInfo: true } }).llm.askInfo).toBe(true);
    expect(withDefaults({ llm: { askInfo: 'yes' } }).llm.askInfo).toBe(false);
  });

  it('is fifty items at most, and an archived copy of an item in memory counts once', () => {
    const many = Array.from({ length: 80 }, (_, i) => item(`p fiets ding ${i}`, {}, i % 60));
    expect(pickForAsk('fiets', many, [], ALL)).toHaveLength(MAX_ASK_ITEMS);
    expect(pickForAsk('fiets', [open], [{ ...open, status: 'archived' }], ALL)).toHaveLength(1);
  });

  it('sends an item with its list, topic, days and times in local time', () => {
    const thought = item('t Sanne: de serie Severance aanraden', { remindAt: '2026-12-22T09:30:00.000Z', dueAt: '2026-12-24' });
    expect(askItem(thought, [], TZ)).toEqual({ id: thought.id, list: 'Thoughts', topic: 'Sanne', text: 'De serie Severance aanraden', added: '2026-12-07', remind: '2026-12-22 10:30', due: '2026-12-24' });
    const done = item('p garage bellen', { status: 'done', dueAt: '2026-07-01T07:00:00.000Z' });
    expect(askItem(done, [], TZ)).toMatchObject({ list: 'Personal', status: 'done', due: '2026-07-01 09:00' }); // summer time
    // A long recording goes as its tidied text.
    expect(askItem(item('p ik moet de vaas nog ophangen', { tidied: 'Ik moet de was nog ophangen.' }), [], TZ).text).toBe('Ik moet de was nog ophangen.');
  });

  it('is what the server accepts, unchanged', () => {
    const items = [item('c Wifi oma: Lente#2024', { remindAt: '2026-12-22T09:30:00.000Z' }), item('p garage bellen', { status: 'archived' })].map((i) => askItem(i, [], TZ));
    const parsed = parseAskRequest({ question: 'wifi oma?', items });
    expect(parsed).toEqual({ ok: true, value: { question: 'wifi oma?', items } });
  });

  it('sends the part of a long text around the word that was asked for', () => {
    const long = `${'begin woord '.repeat(200)}de code van de kluis is 4455 ${'einde woord '.repeat(200)}`;
    const part = excerpt(long, ['kluis']);
    expect(part.length).toBeLessThanOrEqual(MAX_ASK_TEXT);
    expect(part).toContain('de code van de kluis is 4455');
    expect(part.startsWith('…')).toBe(true);
    expect(part.endsWith('…')).toBe(true);
    expect(excerpt('kort', ['kort'])).toBe('kort');
    // No word of the question in it (it matched on its topic): the start.
    expect(excerpt(long, ['sanne']).startsWith('begin woord')).toBe(true);
    // Near the end: still a full part.
    expect(excerpt(`${'x '.repeat(900)}kluis 4455`, ['kluis'])).toContain('kluis 4455');
  });
});

describe('closest matches on the screen', () => {
  it('shows what comes closest, also Info and private items (nothing is sent), without bought groceries', () => {
    const code = item('c Fietsslot 7731');
    const secret = item('p fiets dermatoloog', { private: true }, 1);
    const bought = item('g fietsolie', { status: 'done' }, 2);
    const faded = item('p fiets schoonmaken', { status: 'archived' }, 3);
    expect(titles(closestMatches('wat was het slotnummer van mijn fiets?', [code, secret, bought], [faded]))).toEqual(['Fietsslot 7731', 'Fiets dermatoloog', 'Fiets schoonmaken']);
  });
});

describe('why a question could not be asked', () => {
  it('says it in plain words', () => {
    expect(askProblem(429)).toMatch(/limit/);
    expect(askProblem(503)).toMatch(/right now/);
    expect(askProblem(401)).toMatch(/connected/);
    expect(askProblem(500)).toMatch(/500/);
  });
});
