// A long recording is tidied up by the model after sorting. CI never calls the real model: a
// stand-in answers. Whether an answer may be used is tested in tidy-check.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { digestPayload } from '../../shared/src/digest';
import { reminderPayload } from '../../shared/src/notify';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, SyncResponse } from '../../shared/src/types';
import type { Env } from '../src/env';
import { HEADLINE_TOOL_NAME } from '../src/headline/prompt';
import worker, { runCron } from '../src/index';
import { sortCapture } from '../src/sort/apply';
import { InvalidOutput } from '../src/sort/output';
import { MODEL, TOOL_NAME } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { MAX_TIDY_TRIES, tidyPending, type TidyDeps } from '../src/tidy/apply';
import { parseTidyOutput } from '../src/tidy/output';
import { ONE_CALL_WORDS, partsOf, tidyText } from '../src/tidy/parts';
import { buildTidyRequest, TIDY_MODEL, TIDY_TOOL_NAME, type TidyInput } from '../src/tidy/prompt';
import { TIDY_DAILY_CALLS, usageReport } from '../src/usage';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const HEARD =
  'ik zat net te denken over de schuur want die staat nu zo vol dat je er niet meer in kan en ik vindt eigenlijk dat we daar dit voorjaar iets aan moeten doen we kunnen beginnen met die oude fietsen want daar rijd niemand meer op en dan de verf die kan naar de milieu straat en als er dan ruimte is wil ik graag een werk bank maken onder het raam';
const WRITTEN = [
  'Ik zat net te denken over de schuur, want die staat nu zo vol dat je er niet meer in kan. En ik vind eigenlijk dat we daar dit voorjaar iets aan moeten doen.',
  'We kunnen beginnen met die oude fietsen, want daar rijdt niemand meer op, en dan de verf, die kan naar de milieustraat. En als er dan ruimte is, wil ik graag een werkbank maken onder het raam.',
];
const TIDY = WRITTEN.join('\n\n');
const TITLE = `I${HEARD.slice(1)}`;
const TOKENS = { inputTokens: 2000, outputTokens: 400, cacheWriteTokens: 0, cacheReadTokens: 0 };
const USD = (2000 * 2 + 400 * 10) / 1e6;

describe('what is sent', () => {
  it('the message, to the model that can’t be forced to use a tool', () => {
    const request = buildTidyRequest({ text: HEARD }) as { model: string; tool_choice: object; messages: { content: string }[]; system: object[]; max_tokens: number };
    expect(request).toMatchObject({ model: TIDY_MODEL, tool_choice: { type: 'auto' }, output_config: { effort: 'low' } });
    for (const refused of ['temperature', 'top_p', 'thinking']) expect(request).not.toHaveProperty(refused);
    expect(request.messages[0]!.content).toBe(`Message:\n<message>\n${HEARD}\n</message>`);
    expect(request.system[0]).not.toHaveProperty('cache_control');
    expect(request.max_tokens).toBeGreaterThan(HEARD.length / 2);
  });

  it('a part of a longer message, with what came before it', () => {
    const request = buildTidyRequest({ text: 'en toen', before: 'Zo begon het.', more: true }) as { messages: { content: string }[]; system: object[] };
    expect(request.messages[0]!.content).toMatch(/<before>\nZo begon het\.\n<\/before>[\s\S]*may stop halfway[\s\S]*<message>\nen toen\n<\/message>$/);
    expect(request.system[0]).toHaveProperty('cache_control');
  });
});

describe('reading the answer', () => {
  it('paragraphs, also when they come as one text', () => {
    expect(parseTidyOutput({ misheard: [], paragraphs: [' Een.  ', '', 'Twee.\n\nDrie.\nVier.'] })).toEqual(['Een.', 'Twee.', 'Drie. Vier.']);
    expect(parseTidyOutput({ paragraphs: 'Een.\n\nTwee.' })).toEqual(['Een.', 'Twee.']);
  });

  it('refuses anything else', () => {
    for (const bad of [null, {}, { paragraphs: [] }, { paragraphs: [' '] }, { paragraphs: [1] }, { paragraphs: { a: 1 } }]) expect(() => parseTidyOutput(bad)).toThrow(InvalidOutput);
  });
});

describe('a message in parts', () => {
  // Sentences of 8 to 12 words that are all different, so a lost or doubled one shows.
  const sentence = (n: number) => `zin nummer w${n} gaat over ${['huis', 'tuin', 'keuken', 'zolder'][n % 4]} en dan ${'nog wat '.repeat(n % 3)}einde w${n}`;
  const long = (count: number) => Array.from({ length: count }, (_, n) => sentence(n));
  const proper = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}.`;
  /** A model that writes sentences: it knows where they end, also in a part that starts or stops halfway. */
  const writes = (seen: TidyInput[]) => async (input: TidyInput) => {
    seen.push(input);
    const pieces = input.text.split(/(?<=einde w\d+) /);
    return [pieces.map((p) => (/einde w\d+$/.test(p) ? proper(p) : proper(p).slice(0, -1))).join(' ')];
  };

  it('up to five minutes of talking goes in one call', async () => {
    const seen: TidyInput[] = [];
    const done = await tidyText(long(60).join(' '), writes(seen));
    expect(seen).toEqual([{ text: long(60).join(' '), names: [], corrected: [] }]);
    expect(done).toMatchObject({ calls: 1, asHeard: 0, text: long(60).map(proper).join(' ') });
    expect(partsOf(long(60).join(' '))).toBe(1);
  });

  it('a longer one in parts; a sentence that is cut off goes along with the next part, once', async () => {
    const all = long(400);
    const seen: TidyInput[] = [];
    const done = await tidyText(all.join(' '), writes(seen));
    expect(done.text).toBe(all.map(proper).join(' '));
    expect(seen.length).toBeGreaterThan(5);
    expect(done.calls).toBe(seen.length);
    expect(Math.abs(partsOf(all.join(' ')) - seen.length)).toBeLessThanOrEqual(1);
    expect(seen.every((i) => i.text.split(' ').length <= ONE_CALL_WORDS)).toBe(true);
    // Each part knows how the one before it ended, and only the last is told that nothing follows.
    expect(seen[0]).not.toHaveProperty('before');
    expect(seen.slice(1).every((i) => all.map(proper).join(' ').includes(i.before!) && i.before!.length > 300)).toBe(true);
    expect(seen.map((i) => i.more ?? false)).toEqual(seen.map((_, n) => n < seen.length - 1));
  });

  it('keeps the paragraphs, also where two parts meet', async () => {
    const all = long(200);
    const done = await tidyText(all.join(' '), async (input) => input.text.split(/(?<=einde w\d+) /).map((p) => (/einde w\d+$/.test(p) ? proper(p) : proper(p).slice(0, -1))));
    expect(done.text).toBe(all.map(proper).join('\n\n'));
  });

  it('a part that strays too far is tried once more, and then stays as heard', async () => {
    const all = long(200);
    const seen: TidyInput[] = [];
    const good = writes([]);
    const done = await tidyText(all.join(' '), async (input) => {
      seen.push(input);
      return seen.length === 2 || seen.length === 3 ? ['Een korte samenvatting.'] : good(input);
    });
    expect(seen[1]!.text).toBe(seen[2]!.text);
    expect(done.asHeard).toBe(1);
    // Every word is still there, in order.
    expect(done.text!.toLowerCase().replace(/\./g, '')).toBe(all.join(' '));
    expect(done.text).toContain(seen[1]!.text);
  });

  it('an answer that can’t be read gets one more try; when nothing can be used there is no text', async () => {
    let calls = 0;
    const done = await tidyText(HEARD, async () => {
      if (++calls === 1) throw new InvalidOutput('response has no tool call');
      return WRITTEN;
    });
    expect(done).toMatchObject({ text: TIDY, calls: 2 });
    expect(await tidyText(HEARD, async () => ['Iets heel anders.'])).toMatchObject({ text: null, calls: 2, asHeard: 1 });
  });

  it('any other error ends it', async () => {
    await expect(tidyText(HEARD, async () => Promise.reject(new Error('Anthropic API 529: overloaded')))).rejects.toThrow('529');
  });

  it('a part without a single full stop does not go on forever', async () => {
    const text = Array.from({ length: 2000 }, (_, n) => `w${n}`).join(' ');
    const done = await tidyText(text, async (input) => [input.text]);
    expect(done.text).toBe(text);
    expect(done.calls).toBeLessThan(6);
  });
});

// ---- the job, against a real SQLite database ----------------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 11, 16, hour, minute));
let db: TestD1;
let asked: TidyInput[];
let titled: [text: string, topic: string | null][];
let answer: (input: TidyInput) => unknown;

const tidyDeps = (minute = 5, settings = S): TidyDeps => ({
  db: db.d1,
  tidier: async (input) => {
    asked.push(input);
    return { output: answer(input), tokens: TOKENS };
  },
  titler: async (input) => {
    titled.push([input.text, input.topic]);
    return { output: { title: 'Schuur opruimen' }, tokens: { ...TOKENS, inputTokens: 500, outputTokens: 20 } };
  },
  settings,
  now: at(minute),
});
const pull = (since = 0, minute = 50) => sync(db.d1, { since, captures: [], items: [], settings: null }, at(minute));
const find = async (id: string) => (await pull()).items.find((i) => i.id === id)!;
const state = (captureId: string) => db.raw.prepare('SELECT tidy, tidy_tries, tidy_next_at FROM captures WHERE id = ?').get(captureId) as Record<string, unknown>;

const filed = (title: string, list = 'thoughts') => ({ title, list, topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 });

/** A capture that was sorted: one item on `list`, or what `items` says. */
async function record(text: string, { spoken = true, list = 'thoughts', items, minute = 1 }: { spoken?: boolean; list?: string; items?: object[]; minute?: number } = {}): Promise<Item> {
  const { capture, item } = createCapture(text, 'typed', at(minute), S, newId);
  await sync(db.d1, { since: 0, captures: [spoken ? { ...capture, spoken } : capture], items: [item], settings: null }, at(minute));
  const one = { title: 'een label', list, topic: list === 'thoughts' ? 'Schuur' : null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
  const sorter = async () => ({ output: { misheard: [], items: items ?? [one] }, tokens: TOKENS });
  await sortCapture({ db: db.d1, sorter, settings: S, now: at(minute) }, capture.id, 1000);
  return find(item.id);
}

beforeEach(() => {
  db = createTestD1();
  asked = [];
  titled = [];
  answer = () => ({ misheard: [], paragraphs: WRITTEN });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('tidying a long recording', () => {
  it('puts the text next to the words as heard, with a new short title', async () => {
    const item = await record(HEARD);
    expect(item).toMatchObject({ title: TITLE, list: 'thoughts' });
    const { cursor } = await pull();
    expect(await tidyPending(tidyDeps(), 2, 1000)).toMatchObject({ tidied: 1 });
    expect(asked).toEqual([{ text: HEARD, names: [], corrected: [] }]);
    expect(titled).toEqual([[TIDY, 'Schuur']]);
    // Only this item travels to the devices, and its updatedAt is the same: a device's own edit keeps winning.
    const changes = await pull(cursor);
    expect(changes.items).toEqual([{ ...item, tidied: TIDY, headline: 'Schuur opruimen' }]);
    expect(changes.captures).toEqual([]);
    // Done: no second call.
    await tidyPending(tidyDeps(6), 2, 1000);
    expect(asked).toHaveLength(1);
    expect(state(item.captureId!)).toMatchObject({ tidy: 0 });
  });

  it.each(['personal', 'work'])('on %s too', async (list) => {
    const item = await record(HEARD, { list });
    await tidyPending(tidyDeps(), 2, 1000);
    expect(await find(item.id)).toMatchObject({ list, title: TITLE, tidied: TIDY });
  });

  it('leaves everything else alone: typed, a few words, a code, a list of groceries', async () => {
    await record(HEARD, { spoken: false });
    await record('ik moet de was nog ophangen en dan koken', { items: [filed('Ik moet de was nog ophangen en dan koken')] });
    await record(HEARD, { list: 'info' });
    const grocery = (name: string) => ({ title: name, list: 'groceries', remindAt: null, dueAt: null, grocery: { canonicalName: name, displayName: name, quantity: null, section: 'Food' }, confidence: 0.9 });
    const products = Array.from({ length: 55 }, (_, i) => `product${i}`);
    await record(products.join(' '), { items: products.map(grocery) });
    expect(await tidyPending(tidyDeps(), 9, 1000)).toMatchObject({ tidied: 0 });
    expect(asked).toEqual([]);
    // And is not looked at again.
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM captures WHERE tidy = 1').get()).toMatchObject({ n: 0 });
  });

  it('recordings from before this step stay as they are', async () => {
    const item = await record(HEARD);
    db.raw.prepare('UPDATE captures SET tidy = 0').run(); // what the migration gives them
    await tidyPending(tidyDeps(), 2, 1000);
    expect(asked).toEqual([]);
    expect(await find(item.id)).not.toHaveProperty('tidied');
  });

  it('waits for the sorter, and skips a recording that was undone', async () => {
    const first = createCapture(HEARD, 'typed', at(1), S, newId);
    await sync(db.d1, { since: 0, captures: [{ ...first.capture, spoken: true }], items: [first.item], settings: null }, at(1));
    await tidyPending(tidyDeps(), 2, 1000);
    expect(asked).toEqual([]);
    const gone = await record(HEARD, { minute: 2 });
    const deletedAt = at(3).toISOString();
    const capture = (await pull()).captures.find((c) => c.id === gone.captureId)!;
    await sync(db.d1, { since: 0, captures: [{ ...capture, deletedAt, updatedAt: deletedAt }], items: [{ ...gone, deletedAt, updatedAt: deletedAt }], settings: null }, at(3));
    await tidyPending(tidyDeps(), 2, 1000);
    expect(asked).toEqual([]);
  });

  it('a private recording keeps its cover', async () => {
    const item = await record(HEARD);
    db.raw.prepare("UPDATE items SET private = 1, cover = 'Iets thuis' WHERE id = ?").run(item.id);
    await tidyPending(tidyDeps(), 2, 1000);
    expect(await find(item.id)).toMatchObject({ private: true, cover: 'Iets thuis', tidied: TIDY });
  });

  it('a short title he typed himself stays; when a new one can’t be made, the old one does', async () => {
    const own = await record(HEARD);
    db.raw.prepare("UPDATE items SET short_title = 'De schuur' WHERE id = ?").run(own.id);
    await tidyPending(tidyDeps(), 2, 1000);
    expect(titled).toEqual([]);
    expect(await find(own.id)).toMatchObject({ shortTitle: 'De schuur', tidied: TIDY });
    const other = await record(HEARD, { minute: 2 });
    db.raw.prepare("UPDATE items SET headline = 'De volle schuur' WHERE id = ?").run(other.id);
    const broken = { ...tidyDeps(), titler: async () => Promise.reject(new Error('Anthropic API 529')) };
    await tidyPending(broken, 2, 1000);
    expect(await find(other.id)).toMatchObject({ headline: 'De volle schuur', tidied: TIDY });
  });
});

describe('a short recording', () => {
  const SAID = 'twee dingen voor de buurman een wanneer komt de nieuwe schutting twee mag de boom dan ook weg want die staat in de weg';
  const POINTS = ['Twee dingen voor de buurman:', '1. Wanneer komt de nieuwe schutting?', '2. Mag de boom dan ook weg? Want die staat in de weg.'];
  beforeEach(() => {
    answer = () => ({ misheard: [], paragraphs: POINTS });
  });

  it('gets its sentences too, from the smaller model; its short title stays', async () => {
    const item = await record(SAID);
    db.raw.prepare("UPDATE items SET headline = 'Schutting en boom' WHERE id = ?").run(item.id);
    const before = await usageReport(db.d1, S, at(5));
    expect(await tidyPending(tidyDeps(), 2, 1000)).toMatchObject({ tidied: 1 });
    expect(asked).toEqual([{ text: item.title, names: [], corrected: [], short: true }]);
    expect(titled).toEqual([]);
    expect(await find(item.id)).toMatchObject({ title: item.title, tidied: POINTS.join('\n\n'), headline: 'Schutting en boom' });
    expect(state(item.captureId!)).toMatchObject({ tidy: 0 });
    const after = await usageReport(db.d1, S, at(5));
    expect(after.today.calls - before.today.calls).toBe(1);
    expect(after.today.costUsd - before.today.costUsd).toBeCloseTo((2000 * 0.1 + 400 * 0.5) / 1e6, 8);
    expect(db.raw.prepare('SELECT tidy_calls FROM llm_usage').get()).toMatchObject({ tidy_calls: 0 });
  });

  it('starts from the text it was filed with: the time that became its reminder stays away', async () => {
    const title = 'Sanne vragen of de sleutel al terug is en of ze zondag mee wil naar de markt';
    const item = await record(`om 5 uur ${title}`, { items: [{ ...filed(title, 'personal'), remindAt: '2026-12-16T17:00' }] });
    answer = () => ({ paragraphs: [`${title}.`] });
    await tidyPending(tidyDeps(), 2, 1000);
    expect(asked[0]!.text).toBe(title);
    expect(await find(item.id)).toMatchObject({ title, remindAt: item.remindAt, tidied: `${title}.` });
  });

  it('not when he changed the text before it was its turn', async () => {
    const item = await record(SAID);
    const updatedAt = at(4).toISOString();
    await sync(db.d1, { since: 0, captures: [], items: [{ ...item, title: `${item.title} en snel`, updatedAt }], settings: null }, at(4));
    expect(await tidyPending(tidyDeps(), 2, 1000)).toMatchObject({ tidied: 0, none: 1 });
    expect(asked).toEqual([]);
  });

  it('goes to the model that can’t be forced either, with the same request', () => {
    const [short, long] = [buildTidyRequest({ text: SAID, short: true }), buildTidyRequest({ text: SAID })];
    expect(short).toEqual({ ...long, model: MODEL });
    expect(long.model).toBe(TIDY_MODEL);
  });
});

describe('what Jesse does with it', () => {
  const edit = async (item: Item, patch: Partial<Item>, minute: number) =>
    sync(db.d1, { since: 0, captures: [], items: [{ ...item, ...patch, updatedAt: at(minute).toISOString() }], settings: null }, at(minute));

  it('moving it, ticking it off or a reminder keeps the tidied text, also from an app that does not know it', async () => {
    const before = await record(HEARD);
    await tidyPending(tidyDeps(), 2, 1000);
    // `before` is the phone's copy from before the text was tidied.
    await edit(before, { list: 'personal', remindAt: at(0, 18).toISOString() }, 10);
    expect(await find(before.id)).toMatchObject({ list: 'personal', title: TITLE, tidied: TIDY });
    await edit(before, { status: 'done' }, 11);
    expect(await find(before.id)).toMatchObject({ status: 'done', tidied: TIDY });
  });

  it('a text he changes is his: the tidied one goes and does not come back', async () => {
    const item = await record(HEARD);
    await tidyPending(tidyDeps(), 2, 1000);
    await edit(await find(item.id), { title: 'De schuur moet leeg.' }, 10);
    const now = await find(item.id);
    expect(now.title).toBe('De schuur moet leeg.');
    expect(now).not.toHaveProperty('tidied');
    await tidyPending(tidyDeps(11), 2, 1000);
    expect(asked).toHaveLength(1);
  });

  it('a change he makes while the model is writing wins', async () => {
    const item = await record(HEARD);
    answer = () => {
      db.raw.prepare("UPDATE items SET title = 'Mijn eigen tekst' WHERE id = ?").run(item.id);
      return { paragraphs: WRITTEN };
    };
    await tidyPending(tidyDeps(), 2, 1000);
    const now = await find(item.id);
    expect(now).toMatchObject({ title: 'Mijn eigen tekst' });
    expect(now).not.toHaveProperty('tidied');
  });

  it('a tidied text sent by a device is ignored', async () => {
    const item = await record(HEARD);
    await edit(item, { tidied: 'Verzonnen', starred: true }, 10);
    expect(await find(item.id)).not.toHaveProperty('tidied');
  });
});

describe('when it goes wrong', () => {
  it('waits longer each time, gives up after the last try, and the text stays as heard', async () => {
    const item = await record(HEARD);
    answer = () => {
      throw new Error('Anthropic API 529: overloaded');
    };
    expect(await tidyPending(tidyDeps(5), 2, 1000)).toMatchObject({ failed: 1 });
    expect(state(item.captureId!)).toMatchObject({ tidy: 1, tidy_tries: 1, tidy_next_at: at(6).toISOString() });
    await tidyPending(tidyDeps(5), 2, 1000); // still waiting
    expect(asked).toHaveLength(1);
    for (let i = 2; i <= MAX_TIDY_TRIES; i++) await tidyPending({ ...tidyDeps(), now: new Date(state(item.captureId!).tidy_next_at as string) }, 2, 1000);
    expect(asked).toHaveLength(MAX_TIDY_TRIES);
    expect(state(item.captureId!)).toMatchObject({ tidy: 0 });
    expect(await find(item.id)).not.toHaveProperty('tidied');
  });

  it('a text that strays too far is never stored', async () => {
    const item = await record(HEARD);
    answer = () => ({ paragraphs: ['De schuur is vol en moet worden opgeruimd.'] });
    expect(await tidyPending(tidyDeps(), 2, 1000)).toMatchObject({ failed: 1 });
    expect(asked).toHaveLength(2); // one more try right away
    expect(await find(item.id)).not.toHaveProperty('tidied');
  });

  it('never puts what he said in a log', async () => {
    await record(HEARD);
    await tidyPending(tidyDeps(), 2, 1000);
    await record(HEARD, { minute: 2 });
    answer = () => ({ paragraphs: ['De schuur is vol.'] });
    await tidyPending(tidyDeps(), 2, 1000);
    const logged = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join(' ').toLowerCase();
    expect(logged).toContain('tidy');
    for (const word of ['schuur', 'fietsen', 'werkbank']) expect(logged).not.toContain(word);
  });

  it('two runs at once do it once', async () => {
    await record(HEARD);
    const both = await Promise.all([tidyPending(tidyDeps(), 2, 1000), tidyPending(tidyDeps(), 2, 1000)]);
    expect(both.map((t) => t.tidied).sort()).toEqual([0, 1]);
    expect(asked).toHaveLength(1);
  });

  it('stops at the cap for all calls, and at its own, without using up a try', async () => {
    const item = await record(HEARD);
    expect(await tidyPending(tidyDeps(5, { ...S, llm: { ...S.llm, dailyCap: 1 } }), 2, 1000)).toMatchObject({ capped: 1 }); // the sorter used that one
    expect(state(item.captureId!)).toMatchObject({ tidy: 1, tidy_tries: 0, tidy_next_at: at(5, 14).toISOString() });
    db.raw.prepare('UPDATE llm_usage SET tidy_calls = ?').run(TIDY_DAILY_CALLS);
    expect(await tidyPending({ ...tidyDeps(), now: at(6, 14) }, 2, 1000)).toMatchObject({ capped: 1 });
    expect(asked).toEqual([]);
  });

  it('counts what it costs, at the price of its own model', async () => {
    await record(HEARD);
    const before = await usageReport(db.d1, S, at(5));
    await tidyPending(tidyDeps(), 2, 1000);
    const after = await usageReport(db.d1, S, at(5));
    // One call to the bigger model, and one for the short title.
    expect(after.today.calls - before.today.calls).toBe(2);
    expect(after.today.costUsd - before.today.costUsd).toBeCloseTo(USD + (500 * 0.1 + 20 * 0.5) / 1e6, 8);
    expect(after.allTime.costUsd).toBe(after.today.costUsd);
    expect(after.days[0]!.costUsd).toBe(after.today.costUsd);
  });
});

describe('from the phone and back', () => {
  const env = (): Env => ({ DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-test' });
  const reply = (name: string, input: unknown) => new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'tool_use', id: 't', name, input }], usage: { input_tokens: 400, output_tokens: 15 } }), { status: 200 });
  const models: string[] = [];
  const model = (tidyAnswer: () => Response | Promise<Response>) =>
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const request = JSON.parse(init.body as string) as { model: string; tools: { name: string }[] };
      models.push(request.model);
      const name = request.tools[0]!.name;
      if (name === TIDY_TOOL_NAME) return tidyAnswer();
      if (name === HEADLINE_TOOL_NAME) return reply(name, { title: 'Schuur opruimen' });
      return reply(TOOL_NAME, { misheard: [], items: [{ title: 'schuur', list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] });
    });
  const post = (body: unknown, later: Promise<unknown>[]) =>
    worker.fetch(new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) }), env(), { waitUntil: (p: Promise<unknown>) => void later.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext);

  it('the phone gets its item right away, and the tidied text when it asks again', async () => {
    let finish!: (r: Response) => void;
    model(() => new Promise((resolve) => (finish = resolve)));
    const later: Promise<unknown>[] = [];
    const { capture, item } = createCapture(HEARD, 'typed', new Date(), S, newId);
    const first = (await (await post({ since: 0, captures: [{ ...capture, spoken: true }], items: [item] }, later)).json()) as SyncResponse;
    expect(first.items).toEqual([expect.objectContaining({ id: item.id, title: TITLE, provisional: false })]);
    expect(first.items[0]).not.toHaveProperty('tidied');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish(reply(TIDY_TOOL_NAME, { misheard: [], paragraphs: WRITTEN }));
    await Promise.all(later);
    const second = (await (await post({ since: first.cursor, captures: [], items: [] }, later)).json()) as SyncResponse;
    expect(second.items).toEqual([expect.objectContaining({ id: item.id, title: TITLE, tidied: TIDY, headline: 'Schuur opruimen' })]);
    expect(models.filter((m) => m === TIDY_MODEL)).toHaveLength(1);
  });

  it('a very long one waits for the cron, which also does what went wrong after a sync', async () => {
    const asks = vi.fn(() => reply(TIDY_TOOL_NAME, { paragraphs: WRITTEN }));
    model(asks);
    const later: Promise<unknown>[] = [];
    const long = createCapture(Array.from({ length: ONE_CALL_WORDS + 50 }, (_, i) => `w${i}`).join(' '), 'typed', new Date(), S, newId);
    await post({ since: 0, captures: [{ ...long.capture, spoken: true }], items: [long.item] }, later);
    await Promise.all(later);
    expect(asks).not.toHaveBeenCalled();
    db.raw.prepare('UPDATE captures SET tidy = 0').run();

    asks.mockReturnValueOnce(new Response('overloaded', { status: 529 }));
    const { capture, item } = createCapture(HEARD, 'typed', new Date(), S, newId);
    await post({ since: 0, captures: [{ ...capture, spoken: true }], items: [item] }, later);
    await Promise.all(later);
    expect(asks).toHaveBeenCalledTimes(1);
    expect(await find(item.id)).not.toHaveProperty('tidied');
    await runCron(env(), new Date(Date.now() + 2 * 60_000));
    expect(await find(item.id)).toMatchObject({ tidied: TIDY });
  });

  it('nothing is sent when sorting is switched off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const later: Promise<unknown>[] = [];
    const { capture, item } = createCapture(HEARD, 'typed', new Date(), S, newId);
    await post({ since: 0, captures: [{ ...capture, spoken: true }], items: [item], settings: { value: { ...S, llm: { ...S.llm, enabled: false } }, updatedAt: new Date().toISOString() } }, later);
    await Promise.all(later);
    await runCron(env(), new Date(Date.now() + 2 * 60_000));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('where it is read', () => {
  const item = { id: 'i', title: TITLE, tidied: TIDY, list: 'personal', remindAt: at(0).toISOString() } as Item;
  it('a reminder shows the tidied text, under its short title or first words', () => {
    expect(reminderPayload({ ...item, headline: 'Schuur opruimen' }, at(0), S)).toMatchObject({ title: 'Schuur opruimen', body: expect.stringContaining('En ik vind eigenlijk dat we') });
    expect(reminderPayload(item, at(0), S).title).toBe('Ik zat net te denken over de schuur,…');
    // A private one still shows only its cover.
    const hidden = reminderPayload({ ...item, private: true, cover: 'Iets thuis' }, at(0), S);
    expect(hidden.title).toBe('Iets thuis');
    expect(hidden.body).not.toContain('schuur');
  });

  it('so does the digest', () => {
    const full = { ...item, status: 'open', deletedAt: null, dueAt: null, touchedAt: at(0).toISOString(), updatedAt: at(0).toISOString(), createdAt: at(0).toISOString() } as Item;
    expect(digestPayload([full], at(0, 7), S)?.body).toContain('Ik zat net te denken over de schuur, want');
  });
});
