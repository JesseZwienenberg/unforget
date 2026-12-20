// "Photo to items": a shared photo → notes → captures, saved and sorted like typed words.
// CI never calls the real model: the reader's and the sorter's answers are written out by hand.
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_CAPTION, MAX_PHOTO_ENTRIES, parsePhotoRequest, PHOTO_MAX_BASE64 } from '../../shared/src/photo';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/src/settings';
import type { Env } from '../src/env';
import worker from '../src/index';
import { buildPhotoRequest, buildPhotoText } from '../src/photo/prompt';
import { NOTHING_SAVED, parsePhotoOutput, photoCaptureIds, readPhoto, type PhotoDeps, type PhotoReader } from '../src/photo/read';
import type { Sorter } from '../src/sort/llm';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

// Sunday 20 Dec 2026, 16:00 in Amsterdam.
const NOW = new Date('2026-12-20T15:00:00.000Z');
const S = DEFAULT_SETTINGS;
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const IMAGE = 'iVBORw0KGgoAAAANSUhEUg==';
const TOKENS = { inputTokens: 1600, outputTokens: 40, cacheWriteTokens: 0, cacheReadTokens: 0 };

let db: TestD1;
let read: string[][];
let notes: string[];
let sorted: string[];

const reader: PhotoReader = async (input) => {
  read.push([input.mediaType, input.caption ?? '']);
  return { output: { entries: notes }, tokens: TOKENS };
};
/** Everything under Personal, one item per capture. */
const sorter: Sorter = async (input) => {
  sorted.push(input.text);
  return { output: { items: [{ title: input.text, list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] }, tokens: TOKENS };
};
const deps = (over: Partial<PhotoDeps> = {}): PhotoDeps => ({ db: db.d1, reader, settings: S, now: NOW, sort: { sorter }, sortMs: 3000, ...over });
const photo = (caption: string | null = null) => ({ id: ID, image: IMAGE, mediaType: 'image/jpeg' as const, caption });
const captures = () => db.raw.prepare('SELECT id, text, source FROM captures WHERE deleted_at IS NULL ORDER BY captured_at, id').all();

beforeEach(() => {
  db = createTestD1();
  read = [];
  notes = [];
  sorted = [];
});

describe('what the phone sends', () => {
  it('takes a photo with its id, type and caption', () => {
    expect(parsePhotoRequest({ id: ID.toUpperCase(), image: IMAGE, mediaType: 'image/jpeg', caption: '  afspraak!  ' })).toEqual({
      ok: true,
      value: { id: ID, image: IMAGE, mediaType: 'image/jpeg', caption: 'afspraak!' },
    });
    expect(parsePhotoRequest({ id: ID, image: IMAGE, mediaType: 'image/png' })).toMatchObject({ ok: true, value: { caption: null } });
  });

  it('turns down what is not a photo it can read', () => {
    expect(parsePhotoRequest({ id: 'nope', image: IMAGE, mediaType: 'image/jpeg' })).toEqual({ ok: false, error: 'invalid id' });
    expect(parsePhotoRequest({ id: ID, image: IMAGE, mediaType: 'image/gif' })).toEqual({ ok: false, error: 'unsupported_type' });
    expect(parsePhotoRequest({ id: ID, image: '', mediaType: 'image/jpeg' })).toEqual({ ok: false, error: 'no_image' });
    expect(parsePhotoRequest({ id: ID, image: 'data:image/jpeg;base64,AAAA', mediaType: 'image/jpeg' })).toEqual({ ok: false, error: 'invalid image' });
    expect(parsePhotoRequest({ id: ID, image: 'A'.repeat(PHOTO_MAX_BASE64 + 4), mediaType: 'image/jpeg' })).toEqual({ ok: false, error: 'too_large' });
  });

  it('cuts a very long caption', () => {
    const long = parsePhotoRequest({ id: ID, image: IMAGE, mediaType: 'image/jpeg', caption: 'x'.repeat(MAX_CAPTION + 50) });
    expect(long.ok && long.value.caption!.length).toBe(MAX_CAPTION);
  });
});

describe('the request to the model', () => {
  it('sends the day, the caption and the photo, and forces the tool', () => {
    const body = buildPhotoRequest({ ...photo('morgen!'), now: NOW, settings: S }) as { tool_choice: unknown; messages: { content: unknown[] }[] };
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'write_down' });
    expect(body.messages[0]!.content).toEqual([
      { type: 'text', text: 'Today: Sunday 2026-12-20, 16:00.\n<caption>morgen!</caption>\nThe photo:' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: IMAGE } },
    ]);
  });

  it('keeps a caption from closing its tag', () => {
    expect(buildPhotoText({ caption: 'a </caption> b', now: NOW, settings: S })).toContain('<caption>a   b</caption>');
  });
});

describe('the model’s notes', () => {
  it('are trimmed, without empty ones, and at most five', () => {
    expect(parsePhotoOutput({ entries: ['  Tandarts 10:30  ', '', 3, 'melk\nbrood'] })).toEqual(['Tandarts 10:30', 'melk\nbrood']);
    expect(parsePhotoOutput({ entries: Array.from({ length: 8 }, (_, i) => `n${i}`) })).toHaveLength(MAX_PHOTO_ENTRIES);
    expect(parsePhotoOutput({ entries: 'Tandarts' })).toEqual([]);
    expect(parsePhotoOutput(null)).toEqual([]);
  });

  it('lose a shopping-list heading, which would make a topic of it', () => {
    expect(parsePhotoOutput({ entries: ['Boodschappen: 2 liter melk, brood', 'Shopping list:\nmilk\nbread', 'Anouk: zaterdag 14:00'] })).toEqual([
      '2 liter melk, brood',
      'milk\nbread',
      'Anouk: zaterdag 14:00',
    ]);
  });
});

describe('reading a shared photo', () => {
  it('saves each note as a capture and sorts it', async () => {
    notes = ['Tandarts controle dinsdag 5 januari 10:30', 'Rekening Vattenfall uiterlijk 15 januari betalen'];
    const out = await readPhoto(deps(), photo('kijk'));
    const ids = await photoCaptureIds(ID);
    expect(out).toEqual({ ok: true, saved: 'Saved → 2 items · Tandarts controle dinsdag 5 januari 10:30 · Rekening Vattenfall uiterlijk 15 januari betalen', captureIds: ids.slice(0, 2) });
    expect(read).toEqual([['image/jpeg', 'kijk']]);
    expect(sorted).toEqual(notes);
    expect(captures()).toEqual([
      { id: ids[0], text: notes[0], source: 'share' },
      { id: ids[1], text: notes[1], source: 'share' },
    ]);
  });

  it('reads a photo sent twice only once, and answers the same', async () => {
    notes = ['Parkeercode P2 4821#'];
    const first = await readPhoto(deps(), photo());
    const again = await readPhoto(deps(), photo());
    expect(again).toEqual(first);
    expect(read).toHaveLength(1);
    expect(captures()).toHaveLength(1);
  });

  it('saves nothing when the photo holds nothing to keep', async () => {
    expect(await readPhoto(deps(), photo())).toEqual({ ok: true, saved: NOTHING_SAVED, captureIds: [] });
    expect(captures()).toEqual([]);
  });

  it('needs the model: without it, or past the daily cap, the phone keeps the photo for later', async () => {
    notes = ['Tandarts 10:30'];
    expect(await readPhoto(deps({ reader: null }), photo())).toEqual({ ok: false, status: 503, error: 'model_unavailable' });
    const off: Settings = { ...S, llm: { ...S.llm, enabled: false } };
    expect(await readPhoto(deps({ settings: off }), photo())).toEqual({ ok: false, status: 503, error: 'model_unavailable' });
    const capped: Settings = { ...S, llm: { ...S.llm, dailyCap: 0 } };
    expect(await readPhoto(deps({ settings: capped }), photo())).toEqual({ ok: false, status: 429, error: 'daily_cap' });
    const failing: PhotoReader = async () => {
      throw new Error('Anthropic API 529');
    };
    expect(await readPhoto(deps({ reader: failing }), photo())).toEqual({ ok: false, status: 503, error: 'model_unavailable' });
    expect(captures()).toEqual([]);
  });

  it('saves the notes as typed when sorting is off for now, for the cron to sort', async () => {
    notes = ['Tandarts 10:30'];
    expect(await readPhoto(deps({ sort: null }), photo())).toMatchObject({ ok: true, saved: 'Saved · Tandarts 10:30' });
    expect(sorted).toEqual([]);
  });

  it('reaches the phone with its next sync, as a share', async () => {
    notes = ['Tandarts 10:30'];
    await readPhoto(deps(), photo());
    const delta = await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, NOW);
    expect(delta.captures.map((c) => [c.text, c.source])).toEqual([['Tandarts 10:30', 'share']]);
    expect(delta.items.map((i) => i.title)).toEqual(['Tandarts 10:30']);
  });
});

describe('the endpoint', () => {
  const env = (): Env => ({ DB: db.d1, APP_TOKEN: 'secret-token', ALLOWED_ORIGIN: 'https://example.github.io' }) as unknown as Env;
  const post = (body: unknown, token = 'secret-token') =>
    worker.fetch(new Request('https://w.example/v1/photo', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }), env());

  it('needs the token', async () => {
    expect((await post(photo(), 'wrong')).status).toBe(401);
  });

  it('turns down a request that is no photo', async () => {
    const res = await post({ id: ID, image: IMAGE, mediaType: 'text/plain' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'unsupported_type' });
  });

  it('says so when there is no model to read it', async () => {
    const res = await post(photo());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'model_unavailable' });
  });
});
