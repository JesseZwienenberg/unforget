// A long message (told with the mic, typed or shared) stays whole, word for word, and still
// fits in a notification.
import { describe, expect, it } from 'vitest';
import { createCapture } from '../src/capture';
import { digestPayload } from '../src/digest';
import { clip, ends, isLong, LONG_AFTER_WORDS } from '../src/long';
import { wantsMessage } from '../src/message';
import { reminderPayload, type PushPayload } from '../src/notify';
import { parseCapture } from '../src/parse';
import { DEFAULT_SETTINGS } from '../src/settings';
import { MAX_TEXT_LENGTH, type Item } from '../src/types';
import { parseSyncRequest } from '../src/validate';

const S = DEFAULT_SETTINGS;
const NOW = new Date('2026-12-15T09:00:00.000Z');
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

/** What the push library accepts; anything bigger is never delivered. */
const MAX_PUSH_BYTES = 3993;
const bytes = (payload: PushPayload) => new TextEncoder().encode(JSON.stringify(payload)).length;

const STORY =
  'Ik zat te denken over de indeling van de app, want nu moet ik steeds zoeken waar iets staat. Gisteren zei Anouk dat ze over een half uur zou bellen, maar dat werd pas na het eten, dus toen heb ik alvast een lijstje gemaakt met dingen die beter kunnen. Ten eerste de kleuren, die zijn mooi maar in de zon zie je weinig verschil.';

describe('what is a long message', () => {
  it('is a text of more than 50 words', () => {
    expect(isLong('woord '.repeat(LONG_AFTER_WORDS))).toBe(false);
    expect(isLong('woord '.repeat(LONG_AFTER_WORDS + 1))).toBe(true);
    expect(isLong(STORY)).toBe(true);
    expect(isLong('')).toBe(false);
  });

  it('gives its first and last words', () => {
    expect(ends('een twee drie vier vijf', 2)).toEqual(['een twee', 'vier vijf']);
  });

  it('cuts a text for a small place, never halfway an emoji', () => {
    expect(clip('kort', 10)).toBe('kort');
    expect(clip('een wat langere tekst', 10)).toBe('een wat l…');
    expect(clip('een  wat', 5)).toBe('een…');
    expect(clip('abc🎉def', 5)).toBe('abc…');
  });
});

describe('the phone keeps a long message whole', () => {
  const parse = (text: string) => parseCapture(text, NOW, S.prefixes);

  it('a time halfway the story is part of it: no reminder, and no word is cut out', () => {
    expect(parse(STORY)).toEqual({ list: null, title: STORY, remindAt: null });
  });

  it('a time it opens with, or asks to be reminded at, is a reminder, and stays in the text', () => {
    const opens = `Over 2 uur Anouk appen: “${STORY}”`;
    expect(parse(opens)).toEqual({ list: null, title: opens, remindAt: '2026-12-15T11:00:00.000Z' });
    const asks = `${STORY} Herinner me hier over een uur aan.`;
    expect(parse(asks)).toEqual({ list: null, title: asks, remindAt: '2026-12-15T10:00:00.000Z' });
    const first = `Remind me in 10 minutes: ${STORY}`;
    expect(parse(first)).toEqual({ list: null, title: first, remindAt: '2026-12-15T09:10:00.000Z' });
  });

  it('a time that happens to be at the start or the end of the story is not', () => {
    expect(parse(`${STORY} En over een uur of wat merk ik dat dan pas.`).remindAt).toBeNull();
    expect(parse(`Ze zou over een half uur bellen. ${STORY}`).remindAt).toBeNull();
    // Asking for something else to be remembered, far away from the time, does not count either.
    expect(parse(`Over die herinnering gesproken: ${STORY} Ik ben over 10 minuten klaar.`).remindAt).toBeNull();
  });

  it('a prefix still picks the list', () => {
    expect(parse(`w ${STORY}`)).toEqual({ list: 'work', title: STORY, remindAt: null });
  });

  it('a short capture is read as before', () => {
    expect(parse('Anouk zou over een half uur bellen')).toEqual({ list: null, title: 'Anouk zou bellen', remindAt: '2026-12-15T09:30:00.000Z' });
  });
});

describe('the server takes a long message', () => {
  const request = (length: number) => {
    const { capture, item } = createCapture('woord '.repeat(length / 6).slice(0, length - 1) + 'x', 'typed', NOW, S, newId);
    return { since: 0, captures: [capture], items: [item], settings: null };
  };

  it('up to the limit the app keeps to, an hour of talking', () => {
    expect(parseSyncRequest(request(MAX_TEXT_LENGTH), NOW).ok).toBe(true);
    expect(parseSyncRequest(request(MAX_TEXT_LENGTH + 6), NOW)).toEqual({ ok: false, error: 'invalid capture.text' });
  });
});

describe('a long message in a notification', () => {
  const item = (patch: Partial<Item>): Item => ({ ...createCapture('p x', 'typed', NOW, S, newId).item, remindAt: NOW.toISOString(), ...patch });

  it('shows its short title and the start of the text', () => {
    const text = `${STORY} `.repeat(20).trim();
    const payload = reminderPayload(item({ title: text, headline: 'Indeling van de app' }), NOW, S);
    expect(payload.title).toBe('Indeling van de app');
    const [shown, time] = payload.body.split('\n');
    expect(text.startsWith(shown!.slice(0, -1))).toBe(true);
    expect(shown).toHaveLength(1000);
    expect(shown!.endsWith('…')).toBe(true);
    expect(time).toBe('⏰ 10:00 · Personal');
  });

  it('is named by its first words while it has no short title', () => {
    const payload = reminderPayload(item({ title: STORY }), NOW, S);
    expect(payload.title).toBe('Ik zat te denken over de indeling van…');
    expect(payload.body).toBe(`${STORY}\n⏰ 10:00 · Personal`);
  });

  it('always fits in a push message, whatever is in it', () => {
    const texts = ['a', 'é', '“', '"', '漢', '🎉', '\n', 'woord '].map((c) => c.repeat(Math.ceil(MAX_TEXT_LENGTH / c.length)).slice(0, MAX_TEXT_LENGTH));
    for (const title of texts) {
      for (const headline of [null, 'Een korte titel']) {
        expect(bytes(reminderPayload(item({ title, headline }), NOW, S))).toBeLessThan(MAX_PUSH_BYTES);
        expect(bytes(reminderPayload(item({ title: `een twee drie ${title} ${'woord '.repeat(60)}`, headline }), NOW, S))).toBeLessThan(MAX_PUSH_BYTES);
        // The Snooze… button is the longest there is: it brings its choices along.
        expect(bytes(reminderPayload(item({ title, headline }), NOW, { ...S, notificationButtons: ['snooze:ask', 'snooze:ask'] }))).toBeLessThan(MAX_PUSH_BYTES);
      }
      const many = Array.from({ length: 9 }, () => item({ title, remindAt: '2026-12-15T18:00:00.000Z' }));
      expect(bytes(digestPayload(many, NOW, S)!)).toBeLessThan(MAX_PUSH_BYTES);
    }
  });

  it('a text that fits is sent in full, as before', () => {
    const title = 'Anouk appen: “Heb je zin om zaterdag samen te koken? Ik neem de wijn mee en jij het toetje”';
    expect(reminderPayload(item({ title, headline: 'Anouk appen over zaterdag' }), NOW, S).body).toBe(`${title}\n⏰ 10:00 · Personal`);
  });
});

describe('a long message that mentions an app', () => {
  it('gets no WhatsApp message written for it', () => {
    expect(wantsMessage({ list: 'personal', title: 'Sanne appen of ze mee wil' })).toBe(true);
    expect(wantsMessage({ list: 'personal', title: STORY })).toBe(false);
  });
});
