import { describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Item } from '$shared/types';
import { fold, matches, searchView, searchWords } from '../src/lib/search';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function item(text: string, patch: Partial<Item> = {}, minute = 0): Item {
  const at = new Date(Date.UTC(2026, 11, 7, 10, minute));
  const made = createCapture(text, 'typed', at, DEFAULT_SETTINGS, newId).item;
  return { ...made, updatedAt: at.toISOString(), ...patch };
}
const titles = (items: Item[]) => items.map((i) => i.title);

describe('fold and searchWords', () => {
  it('ignores case and accents', () => {
    expect(fold('Café ÉÉN Ölfass')).toBe('cafe een olfass');
  });
  it('splits a query into words, ignoring extra spaces', () => {
    expect(searchWords('  Parkeer   CODE ')).toEqual(['parkeer', 'code']);
    expect(searchWords('   ')).toEqual([]);
  });
});

describe('matches', () => {
  it('finds a word anywhere in the text, also inside a longer word', () => {
    const code = item('p Parkeercode kantoor 4821#');
    expect(matches(code, searchWords('park'))).toBe(true);
    expect(matches(code, searchWords('4821'))).toBe(true);
    expect(matches(code, searchWords('KANTOOR'))).toBe(true);
  });
  it('needs every word of the query', () => {
    const code = item('p Parkeercode kantoor 4821');
    expect(matches(code, searchWords('kantoor code'))).toBe(true);
    expect(matches(code, searchWords('kantoor wifi'))).toBe(false);
  });
  it('finds a long recording by its tidied text, and by the words as they were heard', () => {
    const told = item('p ik moet de vaas nog ophangen', { tidied: 'Ik moet de was nog ophangen.' });
    expect(matches(told, searchWords('was ophangen'))).toBe(true);
    expect(matches(told, searchWords('vaas'))).toBe(true);
  });
  it('finds an item by its short titles, its topic and its grocery name', () => {
    expect(matches(item('p lange tekst', { shortTitle: 'Fietsslot' }), searchWords('slot'))).toBe(true);
    expect(matches(item('p lange tekst', { headline: 'Bericht aan Anouk' }), searchWords('anouk'))).toBe(true);
    expect(matches(item('t vragen hoe het ging', { list: 'thoughts', topic: 'Demi' }), searchWords('demi'))).toBe(true);
    expect(matches(item('g milk', { grocery: { canonicalName: 'melk', displayName: 'Halfvolle melk', quantity: null, section: 'Dairy & eggs' } }), searchWords('halfvolle'))).toBe(true);
  });
  it('an empty query matches nothing', () => {
    expect(matches(item('p iets'), [])).toBe(false);
  });
  it('finds "cafe" in "Café"', () => {
    expect(matches(item('p Café om de hoek proberen'), searchWords('cafe'))).toBe(true);
  });
});

describe('searchView', () => {
  it('lists open items starred first, then newest first', () => {
    const items = [item('p Code fiets', {}, 1), item('w Code alarm', {}, 3), item('p Code kluis', { starred: true }, 2)];
    expect(titles(searchView('code', items, []).open)).toEqual(['Code kluis', 'Code alarm', 'Code fiets']);
  });
  it('lists Info first: a search is often a lookup', () => {
    const items = [item('p Code fiets', { starred: true }, 5), item('c Code kluis', { list: 'info' }, 1)];
    expect(titles(searchView('code', items, []).open)).toEqual(['Code kluis', 'Code fiets']);
  });
  it('lists ticked-off and faded items apart, most recently changed first', () => {
    const done = item('p Code oud', { status: 'done', updatedAt: '2026-12-01T10:00:00.000Z' });
    const faded = item('p Code ouder', { status: 'archived', updatedAt: '2026-12-03T10:00:00.000Z' });
    const result = searchView('code', [done], [faded]);
    expect(result.open).toEqual([]);
    expect(titles(result.closed)).toEqual(['Code ouder', 'Code oud']);
  });
  it('never lists deleted items', () => {
    const gone = item('p Code weg', { deletedAt: '2026-12-02T10:00:00.000Z' });
    const goneArchived = item('p Code ook weg', { status: 'archived', deletedAt: '2026-12-02T10:00:00.000Z' });
    expect(searchView('code', [gone], [goneArchived])).toEqual({ open: [], closed: [] });
  });
  it('shows an item once: the copy in memory wins over an archived copy', () => {
    const restored = item('p Code terug');
    const stale = { ...restored, status: 'archived' as const };
    const result = searchView('code', [restored], [stale]);
    expect(titles(result.open)).toEqual(['Code terug']);
    expect(result.closed).toEqual([]);
  });
  it('lists a grocery bought many times once, and not while it is on the list', () => {
    const grocery = (status: Item['status'], minute: number) =>
      item('g melk', { status, updatedAt: new Date(Date.UTC(2026, 11, 7, 10, minute)).toISOString(), grocery: { canonicalName: 'melk', displayName: 'Melk', quantity: null, section: 'Dairy & eggs' } }, minute);
    const bought = [grocery('done', 1), grocery('done', 5), grocery('archived', 3)];
    expect(searchView('melk', bought.slice(0, 2), bought.slice(2)).closed).toHaveLength(1);
    expect(searchView('melk', bought.slice(0, 2), bought.slice(2)).closed[0]?.updatedAt).toBe('2026-12-07T10:05:00.000Z');
    const onList = grocery('open', 9);
    const result = searchView('melk', [...bought.slice(0, 2), onList], bought.slice(2));
    expect(result.open).toHaveLength(1);
    expect(result.closed).toEqual([]);
  });
  it('an empty query finds nothing', () => {
    expect(searchView('  ', [item('p iets')], [])).toEqual({ open: [], closed: [] });
  });
  it('shows at most the limit in each section', () => {
    const many = Array.from({ length: 8 }, (_, i) => item(`p Code ${i}`, {}, i));
    expect(searchView('code', many, [], 5).open).toHaveLength(5);
  });
});
