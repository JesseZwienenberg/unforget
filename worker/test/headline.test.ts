// Long thoughts and long Personal and Work items get a short title from the model. CI never calls the real model:
// a stand-in answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, SyncResponse } from '../../shared/src/types';
import type { Env } from '../src/env';
import { MAX_HEADLINE_TRIES, titlePending, type HeadlineDeps, type Titler } from '../src/headline/apply';
import { parseHeadlineOutput } from '../src/headline/output';
import { noteLanguage } from '../src/headline/language';
import { buildHeadlineMessage, buildHeadlineRequest, HEADLINE_TOOL_NAME, type HeadlineInput } from '../src/headline/prompt';
import worker, { runCron } from '../src/index';
import { InvalidOutput } from '../src/sort/output';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const LONG = 'vragen hoe de presentatie bij de klant is gegaan, ze was er vorige week heel zenuwachtig voor';

describe('reading the title from the model', () => {
  it('accepts a short title and tidies small slips', () => {
    expect(parseHeadlineOutput({ title: 'Presentatie bij de klant' })).toBe('Presentatie bij de klant');
    expect(parseHeadlineOutput({ title: '  "presentatie  bij de klant."  ' })).toBe('Presentatie bij de klant');
    expect(parseHeadlineOutput({ title: '“Lisbon in spring”' })).toBe('Lisbon in spring');
  });

  it('rejects anything that is not a short title', () => {
    for (const bad of [{}, { title: 3 }, { title: '' }, { title: '"."' }, { title: 'een twee drie vier vijf zes zeven acht negen' }, { title: 'x'.repeat(61) }, null]) {
      expect(() => parseHeadlineOutput(bad)).toThrow(InvalidOutput);
    }
  });

  it('sends the note and its topic, and forces the tool', () => {
    const input: HeadlineInput = { text: LONG, topic: 'Annika' };
    expect(buildHeadlineMessage(input)).toContain('Topic: Annika');
    expect(buildHeadlineMessage(input)).toContain(`<note>\n${LONG}\n</note>`);
    expect(buildHeadlineMessage({ text: LONG, topic: null })).toContain('Topic: none');
    const request = buildHeadlineRequest(input);
    expect(request).toMatchObject({ model: 'claude-haiku-5-5', tool_choice: { type: 'tool', name: HEADLINE_TOOL_NAME } });
    expect(request).not.toHaveProperty('temperature');
  });

  it('says whether it is a thought (with its topic) or a to-do', () => {
    expect(buildHeadlineMessage({ text: LONG, topic: 'Annika' })).toContain('Kind: thought');
    expect(buildHeadlineMessage({ text: LONG, topic: 'Annika', list: 'thoughts' })).toContain('Kind: thought');
    const todo = buildHeadlineMessage({ text: LONG, topic: null, list: 'work' });
    expect(todo).toContain('Kind: to-do (work)');
    expect(todo).not.toContain('Topic:');
    expect(buildHeadlineMessage({ text: LONG, topic: null, list: 'personal' })).toContain('Kind: to-do (personal)');
  });

  it('tells the model the language of the note, so an English note keeps an English title', () => {
    expect(noteLanguage(LONG)).toBe('Dutch');
    expect(noteLanguage('maybe I should start running again in the mornings before work, it really helped with my sleep')).toBe('English');
    expect(noteLanguage('ask her what she thought of the book I lent her, especially the ending')).toBe('English');
    expect(noteLanguage('tegen Sanne zeggen dat the client was happy met de demo')).toBe('Dutch');
    expect(noteLanguage('Lissabon Lisbon 2027')).toBeNull();
    expect(buildHeadlineMessage({ text: 'ask her what she thought of the book I lent her', topic: 'Annika' })).toContain('Write the title in English.');
    expect(buildHeadlineMessage({ text: LONG, topic: 'Annika' })).toContain('Write the title in Dutch.');
  });
});

// ---- the job, against a real SQLite database ----------------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 10, 30, hour, minute));
let db: TestD1;
let calls: HeadlineInput[];
let answer: (input: HeadlineInput) => unknown;

const titler: Titler = async (input) => {
  calls.push(input);
  return { output: answer(input), tokens: { inputTokens: 500, outputTokens: 20, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (minute = 5, settings = S): HeadlineDeps => ({ db: db.d1, titler, settings, now: at(minute) });

async function put(text: string, minute = 1): Promise<Item> {
  const made = createCapture(text, 'typed', at(minute), S, newId, []);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
  return made.item;
}
const pull = async (since = 0, minute = 30) => sync(db.d1, { since, captures: [], items: [], settings: null }, at(minute));
const find = async (id: string) => (await pull()).items.find((i) => i.id === id)!;
const row = (id: string) => db.raw.prepare('SELECT headline, headline_tries, headline_next_at FROM items WHERE id = ?').get(id) as Record<string, unknown>;

beforeEach(() => {
  db = createTestD1();
  calls = [];
  answer = () => ({ title: 'Presentatie bij de klant' });
});

describe('titling long items', () => {
  it('titles a long thought, and only long thoughts', async () => {
    const long = await put(`t Annika: ${LONG}`);
    await put('t Annika: samen naar de film?');
    expect(await titlePending(deps(), 5, 1000)).toMatchObject({ titled: 1, failed: 0 });
    expect(calls).toEqual([{ text: 'Vragen hoe de presentatie bij de klant is gegaan, ze was er vorige week heel zenuwachtig voor', topic: 'Annika', list: 'thoughts' }]);
    expect(await find(long.id)).toMatchObject({ headline: 'Presentatie bij de klant', title: long.title });
    // Nothing left to do: no second call.
    await titlePending(deps(6), 5, 1000);
    expect(calls).toHaveLength(1);
  });

  it('titles long Personal and Work items too, without a topic; never groceries or short ones', async () => {
    const personal = await put(`p ${LONG}`, 1);
    const work = await put(`w ${LONG}`, 2);
    await put('p Annika appen', 3);
    await put(`g ${LONG}`, 4);
    answer = (input) => ({ title: input.list === 'work' ? 'Presentatie klant nabespreken' : 'Annika vragen over presentatie' });
    expect(await titlePending(deps(), 5, 1000)).toMatchObject({ titled: 2, failed: 0 });
    expect(calls.map((c) => [c.list, c.topic])).toEqual([
      ['work', null],
      ['personal', null],
    ]);
    expect(await find(personal.id)).toMatchObject({ list: 'personal', headline: 'Annika vragen over presentatie' });
    expect(await find(work.id)).toMatchObject({ list: 'work', headline: 'Presentatie klant nabespreken' });
  });

  it('reaches devices without changing updatedAt, so a device edit keeps winning', async () => {
    const long = await put(`t Annika: ${LONG}`);
    const { cursor } = await pull();
    await titlePending(deps(), 5, 1000);
    const changes = await pull(cursor);
    expect(changes.items).toHaveLength(1);
    expect(changes.items[0]).toMatchObject({ id: long.id, headline: 'Presentatie bij de klant', updatedAt: long.updatedAt });
  });

  it('items without a headline keep the shape older app versions know', async () => {
    const short = await put('t Annika: samen naar de film?');
    expect(await find(short.id)).not.toHaveProperty('headline');
  });

  it('a new text clears the headline and gets a new one; other edits keep it', async () => {
    const long = await put(`t Annika: ${LONG}`);
    await titlePending(deps(), 5, 1000);
    const titled = await find(long.id);
    // Ticking it off keeps the title.
    await sync(db.d1, { since: 0, captures: [], items: [{ ...titled, status: 'done', updatedAt: at(10).toISOString() }], settings: null }, at(10));
    expect((await find(long.id)).headline).toBe('Presentatie bij de klant');
    // A new text: the old title no longer fits.
    const text = 'Toch vragen of ze zaterdag mee wil naar het verjaardagsfeest van mijn zus in Utrecht';
    await sync(db.d1, { since: 0, captures: [], items: [{ ...titled, title: text, status: 'open', updatedAt: at(11).toISOString() }], settings: null }, at(11));
    expect(await find(long.id)).not.toHaveProperty('headline');
    answer = () => ({ title: 'Verjaardag van mijn zus' });
    await titlePending(deps(12), 5, 1000);
    expect((await find(long.id)).headline).toBe('Verjaardag van mijn zus');
    expect(calls.at(-1)!.text).toBe(text);
  });

  it('ignores a headline sent by a device', async () => {
    const short = await put('t Annika: samen naar de film?');
    await sync(db.d1, { since: 0, captures: [], items: [{ ...short, headline: 'Verzonnen', updatedAt: at(5).toISOString() } as Item], settings: null }, at(5));
    expect(row(short.id).headline).toBeNull();
  });

  it('does not store a title for a text that changed while the model was answering', async () => {
    const long = await put(`t Annika: ${LONG}`);
    answer = () => {
      db.raw.prepare("UPDATE items SET title = 'Iets heel anders' WHERE id = ?").run(long.id);
      return { title: 'Presentatie bij de klant' };
    };
    await titlePending(deps(), 5, 1000);
    expect(row(long.id).headline).toBeNull();
  });

  it('a failed attempt waits longer each time, and gives up after the last one', async () => {
    const long = await put(`t Annika: ${LONG}`);
    answer = () => ({ title: '' }); // unusable
    expect(await titlePending(deps(5), 5, 1000)).toMatchObject({ failed: 1 });
    expect(row(long.id)).toMatchObject({ headline: null, headline_tries: 1, headline_next_at: at(6).toISOString() });
    await titlePending(deps(5), 5, 1000); // still waiting: no call
    expect(calls).toHaveLength(1);
    // Each retry exactly when its pause is over.
    for (let i = 2; i <= MAX_HEADLINE_TRIES; i++) {
      await titlePending({ ...deps(), now: new Date(Date.parse(row(long.id).headline_next_at as string)) }, 5, 1000);
    }
    expect(calls).toHaveLength(MAX_HEADLINE_TRIES);
    await titlePending({ ...deps(), now: new Date(Date.UTC(2026, 11, 30)) }, 5, 1000);
    expect(calls).toHaveLength(MAX_HEADLINE_TRIES);
    // The tokens of every call were counted, useless answers included.
    expect(db.raw.prepare('SELECT SUM(calls) AS c, SUM(input_tokens) AS t FROM llm_usage').get()).toMatchObject({ c: MAX_HEADLINE_TRIES, t: 500 * MAX_HEADLINE_TRIES });
  });

  it('a new text starts the attempts over', async () => {
    const long = await put(`t Annika: ${LONG}`);
    answer = () => {
      throw new Error('Anthropic API 529: overloaded');
    };
    await titlePending(deps(), 5, 1000);
    expect(row(long.id)).toMatchObject({ headline_tries: 1 });
    const current = await find(long.id);
    await sync(db.d1, { since: 0, captures: [], items: [{ ...current, title: `${LONG} en of het goed ging`, updatedAt: at(6).toISOString() }], settings: null }, at(6));
    expect(row(long.id)).toMatchObject({ headline_tries: 0, headline_next_at: null });
  });

  it('stops at the daily cap without using up an attempt', async () => {
    const long = await put(`t Annika: ${LONG}`);
    const capped = { ...S, llm: { ...S.llm, dailyCap: 0 } };
    expect(await titlePending(deps(5, capped), 5, 1000)).toMatchObject({ capped: 1 });
    expect(calls).toHaveLength(0);
    expect(row(long.id)).toMatchObject({ headline_tries: 0, headline_next_at: at(5, 14).toISOString() });
  });

  it('two runs at once title a thought only once', async () => {
    await put(`t Annika: ${LONG}`);
    const both = await Promise.all([titlePending(deps(), 5, 1000), titlePending(deps(), 5, 1000)]);
    expect(both.map((t) => t.titled).sort()).toEqual([0, 1]);
    expect(calls).toHaveLength(1);
  });

  it('newest first, a few per run', async () => {
    for (let i = 0; i < 4; i++) await put(`t Annika: ${LONG} (${i})`, i);
    await titlePending(deps(10), 2, 1000);
    expect(calls.map((c) => c.text.slice(-3))).toEqual(['(3)', '(2)']);
  });
});

// ---- inside the sync request and on the cron ----------------------------------------

describe('titles inside the sync request', () => {
  const env = (extra: Partial<Env> = {}): Env => ({ DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-test', ...extra });
  const post = (body: unknown, e = env()) =>
    worker.fetch(new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) }), e);
  const reply = (name: string, input: unknown) =>
    new Response(JSON.stringify({ content: [{ type: 'tool_use', id: 't', name, input }], usage: { input_tokens: 400, output_tokens: 15 } }), { status: 200 });

  afterEach(() => vi.unstubAllGlobals());

  it('a long thought comes back with its title in the same answer', async () => {
    const seen: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      seen.push(JSON.parse(init.body as string));
      return reply(HEADLINE_TOOL_NAME, { title: 'Presentatie bij de klant' });
    });
    const made = createCapture(`t Annika: ${LONG}`, 'typed', at(3), S, newId, []);
    const body = (await (await post({ since: 0, captures: [made.capture], items: [made.item] })).json()) as SyncResponse;
    expect(body.items[0]).toMatchObject({ id: made.item.id, list: 'thoughts', topic: 'Annika', headline: 'Presentatie bij de klant' });
    // A thought filed on the device is not sorted: the only call is the title.
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ tool_choice: { name: HEADLINE_TOOL_NAME } });
  });

  it('nothing is sent when sorting is switched off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const made = createCapture(`t Annika: ${LONG}`, 'typed', at(3), S, newId, []);
    await post({ since: 0, captures: [made.capture], items: [made.item], settings: { value: { ...S, llm: { enabled: false, dailyCap: 300 } }, updatedAt: at(3).toISOString() } });
    await runCron(env(), at(10));
    expect(spy).not.toHaveBeenCalled();
    expect(row(made.item.id).headline).toBeNull();
  });

  it('the cron picks up what the sync request could not finish', async () => {
    vi.stubGlobal('fetch', async () => new Response('overloaded', { status: 529 }));
    const made = createCapture(`t Annika: ${LONG}`, 'typed', at(3), S, newId, []);
    await post({ since: 0, captures: [made.capture], items: [made.item] });
    expect(row(made.item.id).headline).toBeNull();
    vi.stubGlobal('fetch', async () => reply(HEADLINE_TOOL_NAME, { title: 'Presentatie bij de klant' }));
    await runCron(env(), new Date(Date.now() + 10 * 60_000));
    expect(row(made.item.id).headline).toBe('Presentatie bij de klant');
  });
});
