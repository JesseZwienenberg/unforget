// Cloudflare's free plan lets one request or cron run ask the database 50 things; a batch is one.
// After that every question fails: the sync answers with an error, and what a job was doing is left
// half done until a later try. One capture stays far below it, but after a while offline several
// arrive at once, each wanting a short title, a message or a cover. This counts the real thing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { SyncResponse } from '../../shared/src/types';
import type { Env } from '../src/env';
import worker, { runCron } from '../src/index';
import { saveSubscription } from '../src/push';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const ALLOWED = 50;
const S = DEFAULT_SETTINGS;
let t: TestD1;
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const env = () => ({ DB: t.d1, APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x' }) as unknown as Env;

/** Wants a short title (more than 10 words) and a WhatsApp message. */
const busy = (i: number) => `Sanne appen of ze zaterdag ${i} mee wil naar de markt en daarna nog even koffie drinken`;
/** The same, said out loud and misheard. */
const said = (i: number) => busy(i).replace('en daarna', 'zoetegene');
const STORY = Array.from({ length: 60 }, (_, i) => `woord${i}`).join(' ');
const capture = (text: string, { spoken = false, isPrivate = false, remindAt = null as string | null } = {}, when = new Date()) => {
  const made = createCapture(text, 'typed', when, S, newId);
  return { capture: spoken ? { ...made.capture, spoken } : made.capture, item: { ...made.item, ...(isPrivate ? { private: true } : {}), ...(remindAt ? { remindAt } : {}) } };
};

beforeEach(() => {
  t = createTestD1();
  for (const level of ['log', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const request = JSON.parse(init.body) as { tools: { name: string }[]; messages: { content: string }[] };
    const name = request.tools[0]!.name;
    const text = /<(\w+)>\n([\s\S]*)\n<\/\1>/.exec(request.messages[0]!.content)?.[2] ?? '';
    const answers: Record<string, unknown> = {
      file_items: { items: [{ title: text, list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] },
      title_note: { title: 'Een korte titel' },
      cover_note: { title: 'Iets regelen' },
      write_message: { message: 'Ga je mee naar de markt?' },
      write_out: { misheard: [], paragraphs: [text] },
      write_note: { misheard: [], text: text.replace('zoetegene', 'zodat degene') },
    };
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name, input: answers[name] }], usage: { input_tokens: 1, output_tokens: 1 } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A sync request with these captures, and how many questions it took, also for what it does after answering. */
async function post(made: ReturnType<typeof capture>[]): Promise<{ status: number; asked: number; body: SyncResponse }> {
  t.asked();
  const later: Promise<unknown>[] = [];
  const request = new Request('https://w.example/v1/sync', {
    method: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify({ since: 0, captures: made.map((m) => m.capture), items: made.map((m) => m.item), settings: null }),
  });
  const response = await worker.fetch(request, env(), { waitUntil: (p: Promise<unknown>) => void later.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext);
  await Promise.all(later);
  return { status: response.status, asked: t.asked(), body: (await response.json()) as SyncResponse };
}

/** Everything that can wait for the model, from before: titles, messages, covers and a long recording. */
async function backlog(): Promise<void> {
  const before = new Date(Date.now() - 60_000);
  const made = [
    ...[1, 2, 3].map((i) => capture(`p ${busy(i)}`, {}, before)),
    ...[1, 2, 3].map((i) => capture(`p geheim ${i}`, { isPrivate: true }, before)),
    capture(STORY, { spoken: true }, before),
  ];
  await sync(t.d1, { since: 0, captures: made.map((m) => m.capture), items: made.map((m) => m.item), settings: null }, before);
  t.raw.prepare("UPDATE captures SET sort_status = 'sorted'").run();
  t.raw.prepare('UPDATE items SET provisional = 0').run();
}
const count = (where: string) => (t.raw.prepare(`SELECT count(*) AS n FROM items WHERE deleted_at IS NULL AND ${where}`).get() as { n: number }).n;

describe('a sync request', () => {
  it.each([
    ['no capture, only a change', []],
    ['one capture', [busy(7)]],
    ['one recording', [said(7)]],
    ['one long recording', [STORY]],
    ['two', [busy(7), busy(8)]],
    ['two recordings', [said(7), said(8)]],
    ['three', [busy(7), busy(8), busy(9)]],
    ['three recordings', [said(7), said(8), said(9)]],
    ['ten, after a day offline', Array.from({ length: 10 }, (_, i) => said(10 + i))],
  ])('stays below the limit with %s, and everything else waiting', async (_, texts) => {
    await backlog();
    // A device, and a reminder that came due while the phone was offline.
    await saveSubscription(t.d1, { endpoint: 'https://push.example/1', p256dh: 'x', auth: 'x' }, null, new Date());
    const due = capture('p was uit de machine halen', { remindAt: new Date(Date.now() - 60_000).toISOString() });
    const made = texts.map((text) => capture(text, { spoken: text === STORY || text.includes('zoetegene') }));
    const { status, asked, body } = await post([...made, { ...due, capture: { ...due.capture, sortStatus: 'sorted' } }]);
    expect(status).toBe(200);
    expect(asked).toBeLessThanOrEqual(ALLOWED);
    // The first three are in their list when the phone gets its answer.
    const ids = made.slice(0, 3).map((m) => m.item.id);
    const filed = body.items.filter((i) => ids.includes(i.id));
    expect(filed.map((i) => i.provisional)).toEqual(ids.map(() => false));
    expect(filed.filter((i) => i.title.includes('zoetegene'))).toEqual([]);
  });

  it('one capture still gets its title and message in the same answer', async () => {
    const { body, asked } = await post([capture(busy(1))]);
    expect(body.items).toEqual([expect.objectContaining({ headline: 'Een korte titel', message: 'Ga je mee naar de markt?' })]);
    expect(asked).toBeLessThan(30);
  });
});

describe('a capture typed into the digest', () => {
  it('stays far below the limit, with everything else waiting', async () => {
    await backlog();
    t.asked();
    const request = new Request('https://w.example/v1/capture', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify({ id: newId(), text: busy(30) }) });
    const response = await worker.fetch(request, env());
    expect(response.status).toBe(200);
    expect(t.asked()).toBeLessThan(25);
  });
});

describe('the every-minute job', () => {
  it('works through everything that waits, a bit each minute, below the limit', async () => {
    await backlog();
    const made = Array.from({ length: 8 }, (_, i) => capture(i % 2 ? said(20 + i) : busy(20 + i), { spoken: i % 2 === 1 }, new Date(Date.now() - 50_000)));
    await sync(t.d1, { since: 0, captures: made.map((m) => m.capture), items: made.map((m) => m.item), settings: null }, new Date());
    t.asked();
    const asked: number[] = [];
    for (let minute = 1; minute <= 12; minute++) {
      await runCron(env(), new Date(Date.now() + minute * 60_000));
      asked.push(t.asked());
    }
    expect(Math.max(...asked), asked.join(' ')).toBeLessThanOrEqual(ALLOWED);
    expect(count('provisional = 1')).toBe(0);
    expect(count("headline IS NOT NULL AND message IS NOT NULL AND title LIKE 'Sanne appen%'")).toBe(11);
    expect(count('private = 1 AND cover IS NULL')).toBe(0);
    expect(count('tidied IS NOT NULL')).toBe(5); // the long one, and the four short recordings
    expect(asked.at(-1)).toBeLessThan(15); // nothing left to do
  });
});
