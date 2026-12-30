// The warning that sorting is down: when it starts, when it does not, and that it ends by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { SyncResponse } from '../../shared/src/types';
import type { Env } from '../src/env';
import worker, { runCron } from '../src/index';
import { noteDown, sortingDown, whyDown } from '../src/sort/down';
import { createTestD1, type TestD1 } from './d1';

const TZ = DEFAULT_SETTINGS.timeZone;
const T0 = new Date('2026-12-30T09:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const env = () => ({ DB: t.d1, APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'x' }) as unknown as Env;
let t: TestD1;
let n = 0;
let calls: { probe: boolean }[];
let answer: () => Response;

const REFUSED = () => new Response('{"error":{"type":"authentication_error","message":"invalid x-api-key"}}', { status: 401 });
const NO_CREDIT = () => new Response('{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}', { status: 400 });
const BUSY = () => new Response('overloaded', { status: 529 });
const NONSENSE = () => Response.json({ content: [{ type: 'tool_use', name: 'file_items', input: { items: [{ title: 'x', list: 'inbox' }] } }], usage: { input_tokens: 5, output_tokens: 5 } });
const FINE = () =>
  Response.json({
    content: [{ type: 'tool_use', name: 'file_items', input: { items: [{ title: 'iets', list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] } }],
    usage: { input_tokens: 5, output_tokens: 5 },
  });

beforeEach(() => {
  t = createTestD1();
  calls = [];
  answer = FINE;
  vi.useFakeTimers({ now: T0, toFake: ['Date'] });
  for (const level of ['log', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    calls.push({ probe: !(JSON.parse(init.body) as { tools?: unknown }).tools });
    return answer();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function post(texts: string[] = [], settings: unknown = null): Promise<SyncResponse> {
  const made = texts.map((text) => createCapture(text, 'typed', new Date(), DEFAULT_SETTINGS, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`));
  const body = JSON.stringify({ since: 0, captures: made.map((m) => m.capture), items: made.map((m) => m.item), settings });
  const response = await worker.fetch(new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body }), env());
  expect(response.status).toBe(200);
  return (await response.json()) as SyncResponse;
}
const cron = async (minutes: number) => {
  vi.setSystemTime(at(minutes));
  await runCron(env(), at(minutes));
};
const statuses = () => (t.raw.prepare('SELECT sort_status AS s FROM captures ORDER BY id').all() as { s: string }[]).map((r) => r.s);

describe('a refused key or no credit', () => {
  it.each([
    ['key', REFUSED],
    ['credit', NO_CREDIT],
  ] as const)('is in the very answer to the capture (%s)', async (why, reply) => {
    expect((await post(['iets'])).sortingDown).toBeNull();
    answer = reply;
    expect((await post(['nog iets'])).sortingDown).toEqual({ why, since: T0.toISOString() });
    vi.setSystemTime(at(3));
    expect((await post()).sortingDown).toEqual({ why, since: T0.toISOString() }); // any later sync, also from the laptop
  });

  it('ends within minutes of a new key, and what waited is sorted in the same run', async () => {
    answer = REFUSED;
    await post(['een', 'twee']);
    for (let minute = 1; minute <= 60; minute++) await cron(minute);
    expect((await post()).sortingDown).toEqual({ why: 'key', since: T0.toISOString() });
    expect(calls.length).toBeLessThan(30); // not one a minute
    answer = FINE;
    for (let minute = 61; minute <= 66; minute++) await cron(minute);
    expect((await post()).sortingDown).toBeNull();
    expect(statuses()).toEqual(['sorted', 'sorted']);
  });

  it('ends too when nothing waits, and then asks nothing any more', async () => {
    answer = REFUSED;
    await post(['een']);
    t.raw.prepare("UPDATE captures SET sort_status = 'sorted'").run();
    answer = FINE;
    for (let minute = 1; minute <= 30; minute++) await cron(minute);
    expect((await post()).sortingDown).toBeNull();
    expect(calls.filter((c) => c.probe)).toHaveLength(1);
  });
});

describe('errors', () => {
  it('a hiccup is no outage; half an hour of errors is', async () => {
    answer = BUSY;
    expect((await post(['iets'])).sortingDown).toBeNull();
    await cron(1);
    await cron(3);
    expect((await post()).sortingDown).toBeNull(); // three in a row, but only for 3 minutes
    for (let minute = 4; minute <= 30; minute++) await cron(minute);
    expect((await post()).sortingDown).toEqual({ why: 'error', since: T0.toISOString() });
    answer = FINE;
    for (let minute = 31; minute <= 36; minute++) await cron(minute);
    expect((await post()).sortingDown).toBeNull();
    expect(statuses()).toEqual(['sorted']);
  });

  it('an answer that makes no sense is about that capture, not about sorting', async () => {
    answer = NONSENSE;
    await post(['iets']);
    for (let minute = 1; minute <= 90; minute++) await cron(minute);
    expect((await post()).sortingDown).toBeNull();
    expect(statuses()).toEqual(['failed']);
  });

  it('a 403 is not blamed on the key', () => {
    expect(whyDown('Anthropic API 403: Request not allowed')).toBe('error');
    expect(whyDown('Anthropic API 401: invalid x-api-key')).toBe('key');
    expect(whyDown('The operation was aborted due to timeout')).toBe('error');
  });
});

describe('the daily limit', () => {
  const limit = (dailyCap: number, minutes: number) => ({ value: { ...DEFAULT_SETTINGS, llm: { ...DEFAULT_SETTINGS.llm, dailyCap } }, updatedAt: at(minutes).toISOString() });

  it('is a warning until midnight, or until the limit goes up; then what waited is sorted', async () => {
    await post([], limit(1, 0));
    expect((await post(['een'])).sortingDown).toBeNull();
    expect((await post(['twee'])).sortingDown).toMatchObject({ why: 'limit' });
    await cron(6);
    expect(calls).toHaveLength(1); // nothing to find out
    vi.setSystemTime(at(7));
    expect((await post([], limit(50, 7))).sortingDown).toBeNull();
    await cron(8);
    expect(statuses()).toEqual(['sorted', 'sorted']);
  });

  it('is over at local midnight', async () => {
    await noteDown(t.d1, 'limit', T0, TZ);
    expect(await sortingDown(t.d1, new Date('2026-12-30T22:59:00.000Z'))).toMatchObject({ why: 'limit' });
    expect(await sortingDown(t.d1, new Date('2026-12-30T23:00:00.000Z'))).toBeNull();
    for (const [now, midnight] of [['2027-03-28T12:00:00.000Z', '2027-03-28T22:00:00.000Z'], ['2027-10-31T12:00:00.000Z', '2027-10-31T23:00:00.000Z']] as const) {
      await noteDown(t.d1, 'limit', new Date(now), TZ);
      expect(await sortingDown(t.d1, new Date(Date.parse(midnight) - 60_000))).not.toBeNull();
      expect(await sortingDown(t.d1, new Date(midnight))).toBeNull();
    }
  });
});
