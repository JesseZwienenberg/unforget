import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import type { Env } from '../src/env';
import worker from '../src/index';
import { quickCapture, savedLine, type QuickDeps } from '../src/quick';
import type { Sorter } from '../src/sort/llm';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

// Friday 18 Dec 2026, 07:05 in Amsterdam: the digest has just come in.
const NOW = new Date('2026-12-18T06:05:00.000Z');
const S = DEFAULT_SETTINGS;
let db: TestD1;
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
let sorted: string[];

/** Files everything under Personal, except "melk en brood", which becomes two groceries. */
const sorter: Sorter = async (input) => {
  sorted.push(input.text);
  const grocery = (name: string) => ({ title: name, list: 'groceries', topic: null, remindAt: null, dueAt: null, confidence: 0.95, grocery: { canonicalName: name, displayName: name, quantity: null, section: 'Food' } });
  const items = input.text === 'melk en brood' ? [grocery('melk'), grocery('brood')] : [{ title: input.text, list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }];
  return { output: { items }, tokens: { inputTokens: 10, outputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (withModel = true): QuickDeps => ({ db: db.d1, settings: S, now: NOW, sort: withModel ? { sorter } : null, sortMs: 3000 });
const save = (text: string, withModel = true, id = newId()) => quickCapture(deps(withModel), text, id);
const rows = () => db.raw.prepare('SELECT list, title, remind_at, provisional, private FROM items WHERE deleted_at IS NULL ORDER BY created_at, id').all();

beforeEach(() => {
  db = createTestD1();
  sorted = [];
});

describe('a capture typed into the digest', () => {
  it('is saved and sorted, and the answer says where it went', async () => {
    const out = await save('fietsband plakken');
    expect(out).toMatchObject({ ok: true, saved: 'Saved → Personal · Fietsband plakken' });
    expect(sorted).toEqual(['fietsband plakken']);
    expect(rows()).toEqual([{ list: 'personal', title: 'Fietsband plakken', remind_at: null, provisional: 0, private: 0 }]);
  });

  it('reaches the phone with its next sync', async () => {
    await save('fietsband plakken');
    const delta = await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, NOW);
    expect(delta.captures.map((c) => [c.text, c.source])).toEqual([['fietsband plakken', 'typed']]);
    expect(delta.items.map((i) => i.title)).toEqual(['Fietsband plakken']);
  });

  it('follows the prefixes and reads "over 10 min" on the spot, as the app does', async () => {
    expect(await save('w offerte nasturen over 10 min', false)).toMatchObject({ ok: true, saved: 'Saved · ⏰ 07:15 · Offerte nasturen' });
    expect(rows()).toEqual([{ list: 'work', title: 'Offerte nasturen', remind_at: '2026-12-18T06:15:00.000Z', provisional: 1, private: 0 }]);
  });

  it('names a split capture by all its parts', async () => {
    expect(await save('melk en brood')).toMatchObject({ ok: true, saved: 'Saved → 2 items · Melk · Brood' });
  });

  it('files "Anouk: …" into a topic that exists, without the sorter', async () => {
    const { capture, item } = createCapture('t Anouk: vragen naar haar reis', 'typed', NOW, S, newId);
    await sync(db.d1, { since: 0, captures: [capture], items: [item], settings: null }, NOW);
    expect(await save('anouk: samen naar de film?')).toMatchObject({ ok: true, saved: 'Saved → Thoughts › Anouk · Samen naar de film?' });
    expect(sorted).toEqual([]);
  });

  it('never shows a private text on the lock screen', async () => {
    const out = await save('x huisarts bellen over de uitslag');
    expect(out.ok && out.saved).toBe('Saved → Personal · Private');
    expect(out.ok && out.saved).not.toMatch(/huisarts/i);
  });

  it('without the model it is saved as typed, and the answer names no list', async () => {
    expect(await save('fietsband plakken', false)).toMatchObject({ ok: true, saved: 'Saved · Fietsband plakken' });
    expect(rows()).toEqual([{ list: 'personal', title: 'Fietsband plakken', remind_at: null, provisional: 1, private: 0 }]);
  });

  it('is saved once when the same words come twice', async () => {
    const id = newId();
    await save('fietsband plakken', true, id);
    expect(await save('fietsband plakken', true, id)).toMatchObject({ ok: true, saved: 'Saved → Personal · Fietsband plakken' });
    expect(rows()).toHaveLength(1);
    expect(sorted).toHaveLength(1);
  });

  it('turns down nothing, too much, or no id', async () => {
    expect(await save('   ')).toEqual({ ok: false, status: 400, error: 'nothing_typed' });
    expect(await save('x'.repeat(50_001))).toEqual({ ok: false, status: 400, error: 'too_long' });
    expect(await save('melk', true, 'not-an-id')).toEqual({ ok: false, status: 400, error: 'invalid id' });
    expect(rows()).toEqual([]);
  });
});

describe('the line on the notification', () => {
  const item = (patch: Partial<Item>): Item => ({ ...createCapture('x', 'typed', NOW, S, newId).item, provisional: false, ...patch });

  it('reads like the toast in the app', () => {
    expect(savedLine([item({ title: 'Bel de garage', list: 'work' })], S, NOW)).toBe('Saved → Work · Bel de garage');
    expect(savedLine([item({ title: 'Wifi: Gast-2026', list: 'info', topic: 'Kantoor' })], S, NOW)).toBe('Saved → Info › Kantoor · Wifi: Gast-2026');
    expect(savedLine([], S, NOW)).toBe('Saved → Groceries · already on the list, quantity raised');
    expect(savedLine([item({ title: 'a'.repeat(200) })], S, NOW).length).toBeLessThan(110);
  });
});

describe('over HTTP', () => {
  afterEach(() => vi.unstubAllGlobals());
  const env = (extra: Partial<Env> = {}): Env => ({ DB: db.d1, APP_TOKEN: 'tok', ...extra }) as Env;
  const call = (body: unknown, token = 'tok', e = env()) =>
    worker.fetch(new Request('https://w.example/v1/capture', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), e);

  it('needs the token, words and an id', async () => {
    expect((await call({ id: newId(), text: 'melk' }, 'wrong')).status).toBe(401);
    expect((await call({ id: newId() })).status).toBe(400);
    expect((await call({ text: 'melk' })).status).toBe(400);
  });

  it('saves, and sorts when there is a key', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'tool_use', name: 'file_items', input: { items: [{ title: 'bel de garage', list: 'work', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] } }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      ),
    );
    const res = await call({ id: newId(), text: 'bel de garage' }, 'tok', env({ ANTHROPIC_API_KEY: 'x' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, saved: 'Saved → Work · Bel de garage' });
    const plain = await call({ id: newId(), text: 'fietsband plakken' });
    expect(await plain.json()).toEqual({ ok: true, saved: 'Saved · Fietsband plakken' });
  });
});
