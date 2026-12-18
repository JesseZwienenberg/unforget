import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS, withDefaults } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { applyAction, TYPED_ACTION } from '../src/actions';
import type { Env } from '../src/env';
import worker from '../src/index';
import { buildLaterMessage, buildLaterRequest, LATER_SYSTEM_PROMPT } from '../src/later/prompt';
import { parseLaterOutput, readLater, type LaterReader } from '../src/later/read';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
// Friday 18 Dec 2026, 15:10 in Amsterdam (UTC+1); the reminder was for 15:00.
const NOW = new Date('2026-12-18T14:10:00.000Z');
const SET = '2026-12-18T14:00:00.000Z';
const S = DEFAULT_SETTINGS;

let db: TestD1;
let asked: string[];
/** A stand-in for the model: answers every question with `answer`. */
const reader =
  (answer: unknown, fail = false): LaterReader =>
  async (input) => {
    asked.push(input.text);
    if (fail) throw new Error('Anthropic API 529: overloaded');
    return { output: answer, tokens: { inputTokens: 900, outputTokens: 30, cacheWriteTokens: 0, cacheReadTokens: 0 } };
  };

async function add(text: string, remindAt: string | null): Promise<Item> {
  const { capture, item } = createCapture(text, 'typed', NOW, S, newId);
  const full = { ...item, remindAt };
  await sync(db.d1, { since: 0, captures: [capture], items: [full], settings: null }, NOW);
  return full;
}
const row = (id: string) => db.raw.prepare('SELECT remind_at, notified_at FROM items WHERE id = ?').get(id) as { remind_at: string; notified_at: string | null };
const usage = () => (db.raw.prepare('SELECT calls, input_tokens FROM llm_usage').get() as { calls: number; input_tokens: number } | undefined) ?? { calls: 0, input_tokens: 0 };

beforeEach(() => {
  db = createTestD1();
  asked = [];
});

describe("the model's answer is checked", () => {
  const parse = (output: unknown) => parseLaterOutput(output, NOW, S.timeZone)?.toISOString() ?? null;

  it('takes a moment in his time zone', () => {
    expect(parse({ understood: true, date: '2026-12-19', time: '15:00' })).toBe('2026-12-19T14:00:00.000Z');
    expect(parse({ understood: true, date: '2027-07-01', time: '9:30' })).toBe('2027-07-01T07:30:00.000Z'); // summer time
  });

  it('turns down what was not understood, has passed, or is no date', () => {
    expect(parse({ understood: false })).toBeNull();
    expect(parse({ understood: false, date: '2026-12-19', time: '15:00' })).toBeNull();
    expect(parse({ understood: true, date: '2026-12-18', time: '15:00' })).toBeNull(); // passed
    expect(parse({ understood: true, date: '2026-12-18', time: '15:10' })).toBeNull(); // now
    expect(parse({ understood: true, date: '2027-02-31', time: '10:00' })).toBeNull();
    expect(parse({ understood: true, date: '2026-12-19', time: '24:00' })).toBeNull();
    expect(parse({ understood: true, date: '19-12-2026', time: '15:00' })).toBeNull();
    expect(parse({ understood: true, date: '2028-12-19', time: '15:00' })).toBeNull(); // two years off
    expect(parse('2026-12-19 15:00')).toBeNull();
    expect(parse(null)).toBeNull();
  });
});

describe('the question to the model', () => {
  it('holds the moment, his times, the coming weekdays and the words, and nothing of the reminder', () => {
    const message = buildLaterMessage({ text: 'zaterdag <b>', now: NOW, remindAt: SET, settings: S });
    expect(message).toContain('Now: Friday 2026-12-18 15:10 (Europe/Amsterdam).');
    expect(message).toContain('The reminder was set for: Friday 2026-12-18 15:00.');
    expect(message).toContain('morning 07:45, afternoon 13:00, evening 20:00, weekend 10:00');
    expect(message).toContain('Saturday 2026-12-19, Sunday 2026-12-20, Monday 2026-12-21');
    expect(message).toContain('<typed>zaterdag  b </typed>'); // no tags of his own
  });

  it('keeps the fixed part cacheable', () => {
    const request = buildLaterRequest({ text: 'morgen', now: NOW, remindAt: SET, settings: S });
    expect(request.system).toEqual([{ type: 'text', text: LATER_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]);
    expect(LATER_SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s*$/); // nothing of today at the end
  });
});

describe('reading what was typed', () => {
  const deps = (r: LaterReader | null, settings = S) => ({ db: db.d1, reader: r, settings, now: NOW });
  const item = { list: 'personal' as const, remindAt: SET };

  it('reads an amount or a clock time on the spot, without the model', async () => {
    expect(await readLater(deps(reader({})), '2 uur', item)).toEqual({ ok: true, at: new Date('2026-12-18T16:10:00.000Z') });
    expect(await readLater(deps(reader({})), 'om 4 uur', item)).toEqual({ ok: true, at: new Date('2026-12-18T15:00:00.000Z') });
    expect(asked).toEqual([]);
    expect(usage().calls).toBe(0);
  });

  it('asks the model for the rest, and counts the call and its tokens', async () => {
    const out = await readLater(deps(reader({ understood: true, date: '2026-12-19', time: '15:00' })), '  zaterdag ', item);
    expect(out).toEqual({ ok: true, at: new Date('2026-12-19T14:00:00.000Z') });
    expect(asked).toEqual(['zaterdag']);
    expect(usage()).toEqual({ calls: 1, input_tokens: 900 });
  });

  it('says not understood when the model did not understand', async () => {
    expect(await readLater(deps(reader({ understood: false })), 'bel mama', item)).toEqual({ ok: false, error: 'not_understood' });
  });

  it('says the model is unavailable when it fails, is off or has no key', async () => {
    expect(await readLater(deps(reader({}, true)), 'morgen', item)).toEqual({ ok: false, error: 'model_unavailable' });
    expect(await readLater(deps(null), 'morgen', item)).toEqual({ ok: false, error: 'model_unavailable' });
    const off = withDefaults({ llm: { enabled: false, dailyCap: 300, learnFromFixes: true } });
    expect(await readLater(deps(reader({ understood: true, date: '2026-12-19', time: '15:00' }), off), 'overmorgen', item)).toEqual({ ok: false, error: 'model_unavailable' });
    expect(asked).toEqual(['morgen']);
  });

  it("stays inside the day's cap that sorting uses", async () => {
    const capped = withDefaults({ llm: { enabled: true, dailyCap: 1, learnFromFixes: true } });
    expect(await readLater(deps(reader({ understood: false }), capped), 'eerste', item)).toEqual({ ok: false, error: 'not_understood' });
    expect(await readLater(deps(reader({ understood: true, date: '2026-12-19', time: '15:00' }), capped), 'morgen', item)).toEqual({ ok: false, error: 'model_unavailable' });
    expect(asked).toEqual(['eerste']);
    // What code reads itself still works.
    expect(await readLater(deps(reader({}), capped), '1 dag', item)).toEqual({ ok: true, at: new Date('2026-12-19T14:00:00.000Z') });
  });

  it('never sends a very long text', async () => {
    expect(await readLater(deps(reader({ understood: true, date: '2026-12-19', time: '15:00' })), 'x'.repeat(500), item)).toEqual({ ok: false, error: 'not_understood' });
    expect(asked).toEqual([]);
  });
});

describe('Later… on a notification', () => {
  it('moves the reminder to the typed moment and re-arms it', async () => {
    const it1 = await add('p bel de garage', SET);
    db.raw.prepare('UPDATE items SET notified_at = ? WHERE id = ?').run(SET, it1.id);
    const result = await applyAction(db.d1, it1.id, TYPED_ACTION, NOW, S, { text: 'over 2 uur', reader: null });
    expect(result).toMatchObject({ ok: true, item: { remindAt: '2026-12-18T16:10:00.000Z', notifiedAt: null, status: 'open' } });
    expect(row(it1.id)).toEqual({ remind_at: '2026-12-18T16:10:00.000Z', notified_at: null });
  });

  it('asks the model for words, and leaves the reminder alone when they are no moment', async () => {
    const it1 = await add('p bel de garage', SET);
    const tomorrow = await applyAction(db.d1, it1.id, TYPED_ACTION, NOW, S, { text: 'morgen', reader: reader({ understood: true, date: '2026-12-19', time: '15:00' }) });
    expect(tomorrow).toMatchObject({ ok: true, item: { remindAt: '2026-12-19T14:00:00.000Z' } });
    const nonsense = await applyAction(db.d1, it1.id, TYPED_ACTION, NOW, S, { text: 'ok', reader: reader({ understood: false }) });
    expect(nonsense).toEqual({ ok: false, status: 422, error: 'not_understood' });
    expect(row(it1.id).remind_at).toBe('2026-12-19T14:00:00.000Z');
  });

  it('needs words, and an item that exists', async () => {
    const it1 = await add('p bel de garage', SET);
    expect(await applyAction(db.d1, it1.id, TYPED_ACTION, NOW, S)).toEqual({ ok: false, status: 400, error: 'nothing_typed' });
    expect(await applyAction(db.d1, it1.id, TYPED_ACTION, NOW, S, { text: '   ', reader: null })).toEqual({ ok: false, status: 400, error: 'nothing_typed' });
    expect(await applyAction(db.d1, newId(), TYPED_ACTION, NOW, S, { text: 'morgen', reader: reader({ understood: true, date: '2026-12-19', time: '15:00' }) })).toEqual({
      ok: false,
      status: 404,
      error: 'not_found',
    });
    expect(asked).toEqual([]); // no money spent on an item that is gone
  });

  it('works over HTTP and says where the reminder went', async () => {
    const env = (): Env => ({ DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok' }) as Env;
    const call = (id: string, body: unknown) =>
      worker.fetch(new Request(`https://w.example/v1/items/${id}/action`, { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) }), env());
    const it1 = await add('p bel de garage', SET);
    const res = await call(it1.id, { action: TYPED_ACTION, text: '2 uur' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; when: string; item: Item };
    expect(body.ok).toBe(true);
    expect(body.when).toMatch(/^(?:\d{2}:\d{2}|tomorrow \d{2}:\d{2})$/);
    // Without a key, words need the model: the phone hears that it could not be done.
    expect((await call(it1.id, { action: TYPED_ACTION, text: 'morgen' })).status).toBe(503);
    expect((await call(it1.id, { action: TYPED_ACTION })).status).toBe(400);
    expect((await call(it1.id, { action: TYPED_ACTION, text: 42 })).status).toBe(400);
  });
});
