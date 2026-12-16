// Private items on the phone: the private prefix, what a row and a toast show, and search.
import { describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { mergeItem } from '$shared/merge';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Item } from '$shared/types';
import { matches, searchWords } from '../src/lib/search';
import { groceryLabel, itemLabel, opensInFull, shownText } from '../src/lib/views';

const S = DEFAULT_SETTINGS;
const AT = new Date('2026-12-09T12:00:00.000Z');
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const make = (text: string, topics: string[] = [], infoTopics: string[] = []) => createCapture(text, 'typed', AT, S, newId, topics, infoTopics);
const item = (text: string, patch: Partial<Item> = {}): Item => ({ ...make(text).item, ...patch });

describe('the private prefix on the phone', () => {
  it('"xw …": a private Work item; the capture keeps what was typed', () => {
    const { capture, item } = make('xw sollicitatiebrief afmaken');
    expect(capture.text).toBe('xw sollicitatiebrief afmaken');
    expect(item).toMatchObject({ list: 'work', title: 'Sollicitatiebrief afmaken', private: true, provisional: true });
  });

  it('"x …" alone: private, the sorter picks the list; a relative time still works', () => {
    expect(make('X over 10 min huisarts bellen').item).toMatchObject({
      list: 'personal',
      title: 'Huisarts bellen',
      private: true,
      remindAt: '2026-12-09T12:10:00.000Z',
    });
  });

  it('a private thought or Info item is filed on the phone, as without the prefix', () => {
    expect(make('xt Anouk: over zondag praten').item).toMatchObject({ list: 'thoughts', topic: 'Anouk', title: 'Over zondag praten', private: true, provisional: false });
    expect(make('cx Bank: pincode 1234').item).toMatchObject({ list: 'info', topic: 'Bank', title: 'Pincode 1234', private: true, provisional: false });
    expect(make('x Anouk: over zondag', ['Anouk']).item).toMatchObject({ list: 'thoughts', topic: 'Anouk', private: true });
  });

  it('without the prefix nothing is private', () => {
    for (const text of ['w brief afmaken', 'xylofoon kopen', 'Anouk: hoi']) expect(make(text, ['Anouk']).item).not.toHaveProperty('private');
  });
});

describe('what a private item shows', () => {
  const todo = item('p huisarts bellen over de uitslag', { private: true, cover: 'Telefoontje plegen' });

  it('the row shows the cover; revealed, the text as before', () => {
    expect(itemLabel(todo)).toBe('Telefoontje plegen');
    expect(itemLabel(todo, true)).toBe('Huisarts bellen over de uitslag');
    expect(itemLabel({ ...todo, ownCover: 'Bellen' })).toBe('Bellen');
    expect(itemLabel({ ...todo, cover: null })).toBe('Private');
    expect(itemLabel({ ...todo, private: false })).toBe('Huisarts bellen over de uitslag');
  });

  it('a long private item shows its cover, not its short title', () => {
    const long = item('p huisarts bellen over de uitslag van het bloedonderzoek van vorige week dinsdag', { private: true, cover: 'Telefoontje plegen', headline: 'Uitslag bloedonderzoek' });
    expect(itemLabel(long)).toBe('Telefoontje plegen');
    expect(itemLabel(long, true)).toBe('Uitslag bloedonderzoek');
  });

  it('a grocery shows its cover with its quantity; Info its label and dots', () => {
    const grocery = item('g condooms', { list: 'groceries', private: true, cover: 'Drogisterij-artikel', grocery: { canonicalName: 'condoms', displayName: 'Condooms', quantity: 2, section: 'Drugstore' } });
    expect(groceryLabel(grocery)).toBe('Drogisterij-artikel × 2');
    expect(itemLabel(grocery)).toBe('Drogisterij-artikel × 2');
    expect(itemLabel(grocery, true)).toBe('Condooms × 2');
    // "c Group: value" files the value under its group, which is shown already: only dots.
    expect(itemLabel(make('xc Wi-Fi thuis: Lente#2024', [], ['Wi-Fi thuis']).item)).toBe('••••');
    expect(itemLabel(item('c Lente#2024', { title: 'Wi-Fi: Lente#2024', private: true }))).toBe('Wi-Fi: ••••');
  });

  it('a private code shows what it is for, never the code', () => {
    expect(itemLabel(make('xc fietsslot 4821').item)).toBe('Fietsslot: ••••');
    expect(itemLabel(make('xc Wifi oma: Lente#2024').item)).toBe('Wifi oma: ••••');
    expect(itemLabel(make('xc fietsslot 4821').item, true)).toBe('Fietsslot 4821');
    // Not clear which word is the secret: dots only.
    expect(itemLabel(make('xc wifi oma Lente#2024').item)).toBe('••••');
    // In another group it stays as it was: dots only.
    expect(itemLabel(make('xc Kantoor: kluis 4821').item)).toBe('••••');
  });

  it('a tap on a private row always opens the text first', () => {
    expect(opensInFull(item('p huisarts bellen'))).toBe(false);
    expect(opensInFull(todo)).toBe(true);
  });

  it('toasts and closed search results name it by its cover', () => {
    expect(shownText(todo)).toBe('Telefoontje plegen');
    expect(shownText(todo, true)).toBe('Huisarts bellen over de uitslag');
    expect(shownText(item('p huisarts bellen'))).toBe('Huisarts bellen');
  });

  it('search finds it by its real text and by its cover', () => {
    expect(matches(todo, searchWords('uitslag'))).toBe(true);
    expect(matches(todo, searchWords('telefoontje'))).toBe(true);
    expect(matches({ ...todo, ownCover: 'Bellen' }, searchWords('bellen'))).toBe(true);
  });
});

describe('the cover after a sync', () => {
  it('a newer local edit keeps the server’s cover while the text is the same', () => {
    const server = item('p huisarts bellen', { private: true, cover: 'Telefoontje plegen', updatedAt: '2026-12-09T12:00:00.000Z' });
    const local = { ...server, cover: null, starred: true, updatedAt: '2026-12-09T12:01:00.000Z' };
    expect(mergeItem(local, server, true).item).toMatchObject({ starred: true, cover: 'Telefoontje plegen' });
    expect(mergeItem({ ...local, title: 'Apotheek bellen' }, server, true).item.cover).toBeNull();
  });
});
