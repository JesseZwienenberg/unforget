import { describe, expect, it } from 'vitest';
import { digestPayload } from '../src/digest';
import { reminderPayload } from '../src/notify';
import { coverOf, infoCover, PRIVATE_PLACEHOLDER, splitPrivate } from '../src/private';
import { DEFAULT_SETTINGS, settingsProblems, withDefaults } from '../src/settings';
import type { Item } from '../src/types';

const S = DEFAULT_SETTINGS;
const P = S.prefixes;

describe('the private prefix', () => {
  it('alone: private, and the list is left to the sorter', () => {
    expect(splitPrivate('x huisarts bellen', 'x', P)).toEqual({ isPrivate: true, text: 'huisarts bellen' });
    expect(splitPrivate('  X  huisarts\nbellen ', 'x', P)).toEqual({ isPrivate: true, text: 'huisarts\nbellen' });
  });

  it('joined to a list prefix, either way round, any capitals: the list prefix is put back', () => {
    expect(splitPrivate('xw brief afmaken', 'x', P)).toEqual({ isPrivate: true, text: 'w brief afmaken' });
    expect(splitPrivate('Xw brief afmaken', 'x', P)).toEqual({ isPrivate: true, text: 'w brief afmaken' });
    expect(splitPrivate('wx brief afmaken', 'x', P)).toEqual({ isPrivate: true, text: 'w brief afmaken' });
    expect(splitPrivate('XG condooms', 'x', P)).toEqual({ isPrivate: true, text: 'g condooms' });
    expect(splitPrivate('xt Annika: over zondag', 'x', P)).toEqual({ isPrivate: true, text: 't Annika: over zondag' });
    expect(splitPrivate('cx Bank: 1234', 'x', P)).toEqual({ isPrivate: true, text: 'c Bank: 1234' });
    expect(splitPrivate('xp tandarts', 'x', P)).toEqual({ isPrivate: true, text: 'p tandarts' });
  });

  it('leaves everything else alone', () => {
    for (const text of ['xylofoon kopen', 'x-factor kijken', 'x', 'xw', 'w brief afmaken', 'xq iets', 'wxp iets', 'huisarts x bellen']) {
      expect(splitPrivate(text, 'x', P)).toEqual({ isPrivate: false, text: text.trim() });
    }
  });

  it('follows the prefixes in the settings', () => {
    expect(splitPrivate('pr brief', 'pr', P)).toEqual({ isPrivate: true, text: 'brief' });
    expect(splitPrivate('prw brief', 'pr', P)).toEqual({ isPrivate: true, text: 'w brief' });
    expect(splitPrivate('xj brief', 'x', { ...P, work: 'j' })).toEqual({ isPrivate: true, text: 'j brief' });
    expect(splitPrivate('x brief', '', P)).toEqual({ isPrivate: false, text: 'x brief' });
  });

  it('is a setting: "x" by default, never the same as a list prefix', () => {
    expect(S.privatePrefix).toBe('x');
    expect(withDefaults({}).privatePrefix).toBe('x');
    expect(withDefaults({ privatePrefix: 'pr' }).privatePrefix).toBe('pr');
    expect(withDefaults({ privatePrefix: 'W' }).privatePrefix).toBe('x');
    expect(withDefaults({ privatePrefix: 'two words' }).privatePrefix).toBe('x');
    expect(settingsProblems({ ...S, privatePrefix: 'w' })).toEqual(['The private prefix must differ from the list prefixes.']);
    expect(settingsProblems({ ...S, privatePrefix: '' })).toEqual(['The private prefix must be 1 to 12 characters without spaces.']);
    expect(settingsProblems(S)).toEqual([]);
  });
});

describe('what a private item shows', () => {
  const base = { list: 'personal' as const, title: 'Huisarts bellen over de uitslag' };

  it('nothing special when it is not private', () => {
    expect(coverOf(base)).toBeNull();
    expect(coverOf({ ...base, private: false, cover: 'Telefoontje plegen' })).toBeNull();
  });

  it('the cover typed by hand, else the model’s, else the placeholder', () => {
    expect(coverOf({ ...base, private: true, cover: 'Telefoontje plegen', ownCover: 'Bellen!' })).toBe('Bellen!');
    expect(coverOf({ ...base, private: true, cover: 'Telefoontje plegen' })).toBe('Telefoontje plegen');
    expect(coverOf({ ...base, private: true })).toBe(PRIVATE_PLACEHOLDER);
    expect(coverOf({ ...base, private: true, cover: null, ownCover: null })).toBe(PRIVATE_PLACEHOLDER);
  });

  it('Info: its label and dots, never the model’s words', () => {
    expect(infoCover('Wi-Fi thuis: hunter2')).toBe('Wi-Fi thuis: ••••');
    expect(infoCover('hunter2')).toBe(PRIVATE_PLACEHOLDER);
    expect(infoCover(': hunter2')).toBe(PRIVATE_PLACEHOLDER);
    expect(infoCover(`${'a'.repeat(31)}: 1234`)).toBe(PRIVATE_PLACEHOLDER);
    expect(coverOf({ list: 'info', title: 'Pincode bank: 1234', private: true })).toBe('Pincode bank: ••••');
    expect(coverOf({ list: 'info', title: 'Pincode bank: 1234', private: true, ownCover: 'Bank' })).toBe('Bank');
  });
});

describe('notifications and the digest of a private item', () => {
  const now = new Date('2026-12-09T07:00:00.000Z'); // Wednesday 08:00 local
  const item = (change: Partial<Item>): Item => ({
    id: '00000000-0000-4000-8000-000000000001',
    captureId: null,
    list: 'personal',
    title: 'Huisarts bellen over de uitslag van het bloedonderzoek van vorige week',
    remindAt: '2026-12-09T09:00:00.000Z',
    dueAt: null,
    notifiedAt: null,
    status: 'open',
    touchedAt: '2026-12-08T12:00:00.000Z',
    grocery: null,
    unsorted: false,
    provisional: false,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    deletedAt: null,
    ...change,
  });

  it('a reminder shows only the cover, never the text, even with a short title', () => {
    const payload = reminderPayload(item({ private: true, cover: 'Telefoontje plegen', headline: 'Uitslag bloedonderzoek' }), new Date('2026-12-09T09:00:05.000Z'), S);
    expect(payload).toMatchObject({ title: 'Telefoontje plegen', body: '⏰ 10:00 · Personal' });
    expect(JSON.stringify(payload)).not.toMatch(/huisarts|bloed|uitslag/i);
    // Before the model made one: the placeholder.
    expect(reminderPayload(item({ private: true }), new Date('2026-12-09T09:00:05.000Z'), S).title).toBe('Private');
  });

  it('the digest names it by its cover', () => {
    const body = digestPayload([item({ private: true, cover: 'Telefoontje plegen', headline: 'Uitslag bloedonderzoek' })], now, S)!.body;
    expect(body).toBe('⏰ 10:00 Telefoontje plegen');
  });
});
