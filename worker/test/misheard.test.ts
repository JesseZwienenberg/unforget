import { describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { parseSyncRequest } from '../../shared/src/validate';
import { settle, sortCapture } from '../src/sort/apply';
import type { Sorter } from '../src/sort/llm';
import { heardAsMeant, SPOKEN_NOTE, withMisheardFixed } from '../src/sort/misheard';
import type { SortedItem } from '../src/sort/output';
import { buildRequest, buildUserMessage, SPOKEN_TOOL, TOOL, type PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1 } from './d1';

describe('withMisheardFixed', () => {
  it('puts the misheard word right and keeps the rest exactly', () => {
    expect(withMisheardFixed('de vaas ophangen', 'De was ophangen')).toBe('de was ophangen');
    expect(withMisheardFixed('Morgen de vuilnisbak aan de straat zitten, en dan koffie.', 'morgen de vuilnisbak aan de straat zetten en dan koffie')).toBe(
      'Morgen de vuilnisbak aan de straat zetten, en dan koffie.',
    );
    expect(withMisheardFixed('Plumper bellen over de lekkende kraan', 'plumber bellen over de lekkende kraan')).toBe('Plumber bellen over de lekkende kraan');
  });

  it('allows one swap per five words, at most three', () => {
    const long = 'ik wil de vaas ophangen en daarna de hond uitladen en dan de planten water geven voor het weekend';
    expect(withMisheardFixed(long, long.replace('vaas', 'was').replace('uitladen', 'uitlaten'))).toBe(long.replace('vaas', 'was').replace('uitladen', 'uitlaten'));
    expect(withMisheardFixed('de vaas ophangen en zo', 'de was ophangen en zo')).toBe('de was ophangen en zo');
    expect(withMisheardFixed('de vaas ophangen en hond uitladen', 'de was ophangen en hond uitlaten')).toBeNull(); // 2 swaps in 6 words
  });

  it('refuses anything more than swapping similar words', () => {
    expect(withMisheardFixed('de vaas ophangen', 'de was ophangen vandaag')).toBeNull(); // a word added
    expect(withMisheardFixed('de vaas ophangen', 'was ophangen')).toBeNull(); // a word dropped
    expect(withMisheardFixed('de vaas ophangen', 'de schilderij ophangen')).toBeNull(); // not alike
    expect(withMisheardFixed('de vaas ophangen', 'de vaas ophangen')).toBeNull(); // nothing to fix
    expect(withMisheardFixed('de vaas ophangen', 'de w@s ophangen')).toBeNull(); // not a word
  });

  it('never swaps a name', () => {
    expect(withMisheardFixed('vragen hoe het met Demi gaat', 'vragen hoe het met Demy gaat')).toBeNull();
    // A capital at the start of a sentence is not a name.
    expect(withMisheardFixed('Vaas ophangen. Daarna koffie', 'was ophangen. daarna koffie')).toBe('Was ophangen. Daarna koffie');
  });
});

describe('the sorter message', () => {
  const input: PromptInput = { text: 'de vaas ophangen', capturedAt: new Date('2026-12-04T09:00:00Z'), settings: DEFAULT_SETTINGS, fixedList: null, deviceRemindAt: null, topics: [] };

  it('tells the sorter only about a spoken capture', () => {
    expect(buildUserMessage({ ...input, spoken: true })).toContain(SPOKEN_NOTE);
    expect(buildUserMessage({ ...input, spoken: false })).toBe(buildUserMessage(input));
    expect(buildUserMessage(input)).not.toContain('Spoken');
  });

  it('keeps the time lines right before the capture', () => {
    const parts = buildUserMessage({ ...input, spoken: true }).split('\n\n');
    expect(parts.at(-1)).toMatch(/^Capture:/);
    expect(parts.at(-2)).toMatch(/^Clock hints:/);
    expect(parts.at(-3)).toMatch(/^Device reminder:/);
    expect(parts.at(-4)).toBe(SPOKEN_NOTE);
  });
});

describe('heardAsMeant', () => {
  const text = 'Annika vragen hoe haar presentatie bij de klant kink';

  it('takes `said` when it only put a misheard word right', () => {
    expect(heardAsMeant(text, { said: 'Annika vragen hoe haar presentatie bij de klant ging', items: [] })).toBe('Annika vragen hoe haar presentatie bij de klant ging');
  });

  it('keeps the words as heard when `said` is missing, odd or rewrites more', () => {
    expect(heardAsMeant(text, { items: [] })).toBe(text);
    expect(heardAsMeant(text, { said: 42 })).toBe(text);
    expect(heardAsMeant(text, null)).toBe(text);
    expect(heardAsMeant(text, { said: 'Annika vragen hoe het ging' })).toBe(text);
  });

  it('gives a thought the words put right, and still takes its time words out', () => {
    const thought: SortedItem = { title: 'Demi vragen hoe haar examen ging', list: 'thoughts', remindAt: '2026-12-04T20:00:00+01:00', dueAt: null, grocery: null, confidence: 0.9, topic: 'Demi' };
    const heard = 'vanavond Demi vragen hoe haar examen kink';
    const meant = heardAsMeant(heard, { said: 'vanavond Demi vragen hoe haar examen ging' });
    const [item] = settle([thought], null, null, DEFAULT_SETTINGS, { text: meant });
    expect(item!.title).toBe('Demi vragen hoe haar examen ging');
  });
});

describe('the spoken request', () => {
  const input: PromptInput = { text: 'de vaas ophangen', capturedAt: new Date('2026-12-04T09:00:00Z'), settings: DEFAULT_SETTINGS, fixedList: null, deviceRemindAt: null, topics: [] };

  it('asks for `said` first, only for a spoken capture', () => {
    const spoken = buildRequest({ ...input, spoken: true }) as { tools: (typeof SPOKEN_TOOL)[] };
    expect(spoken.tools).toEqual([SPOKEN_TOOL]);
    expect(Object.keys(SPOKEN_TOOL.input_schema.properties)).toEqual(['said', 'items']);
    expect(SPOKEN_TOOL.input_schema.required).toEqual(['said', 'items']);
    expect(SPOKEN_TOOL.name).toBe(TOOL.name);
  });

  it('leaves the typed request exactly as it was', () => {
    expect(buildRequest(input)).toEqual(buildRequest({ ...input, spoken: false }));
    expect((buildRequest(input) as { tools: unknown[] }).tools).toEqual([TOOL]);
    expect(Object.keys(TOOL.input_schema.properties)).toEqual(['items']);
  });
});

describe('the spoken label on its way', () => {
  const S = DEFAULT_SETTINGS;
  const at = new Date('2026-12-04T09:00:00Z');
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

  it('is stored, returned and given to the sorter; a typed capture has none', async () => {
    const db = createTestD1();
    const spoken = createCapture('de vaas ophangen', 'typed', at, S, newId);
    const typed = createCapture('de vaas ophangen', 'typed', at, S, newId);
    const odd = createCapture('iets', 'typed', at, S, newId);
    const body = {
      since: 0,
      captures: [{ ...spoken.capture, spoken: true }, typed.capture, { ...odd.capture, spoken: 'yes' }],
      items: [spoken.item, typed.item, odd.item],
      settings: null,
    };
    const parsed = parseSyncRequest(JSON.parse(JSON.stringify(body)), at);
    if (!parsed.ok) throw new Error(parsed.error);
    const res = await sync(db.d1, parsed.value, at);
    const back = Object.fromEntries(res.captures.map((c) => [c.id, c]));
    expect(back[spoken.capture.id]!.spoken).toBe(true);
    expect('spoken' in back[typed.capture.id]!).toBe(false);
    expect('spoken' in back[odd.capture.id]!).toBe(false);
    expect(db.raw.prepare('SELECT spoken FROM captures WHERE id = ?').get(spoken.capture.id)).toEqual({ spoken: 1 });

    const calls: PromptInput[] = [];
    const sorter: Sorter = async (input) => {
      calls.push(input);
      return { output: { items: [{ title: 'de was ophangen', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }] }, tokens: { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 } };
    };
    await sortCapture({ db: db.d1, sorter, settings: S, now: at }, spoken.capture.id, 1000);
    await sortCapture({ db: db.d1, sorter, settings: S, now: at }, typed.capture.id, 1000);
    expect(calls.map((c) => c.spoken)).toEqual([true, false]);
  });

  it('files a spoken thought from what was said, and a typed one word for word', async () => {
    const db = createTestD1();
    const words = 'Annika vragen hoe haar presentatie bij de klant kink';
    const made = [createCapture(words, 'typed', at, S, newId), createCapture(words, 'typed', at, S, newId)];
    const body = { since: 0, captures: [{ ...made[0]!.capture, spoken: true }, made[1]!.capture], items: made.map((m) => m.item), settings: null };
    const parsed = parseSyncRequest(JSON.parse(JSON.stringify(body)), at);
    if (!parsed.ok) throw new Error(parsed.error);
    await sync(db.d1, parsed.value, at);
    const sorter: Sorter = async () => ({
      output: {
        said: 'Annika vragen hoe haar presentatie bij de klant ging',
        items: [{ title: 'Annika vragen hoe haar presentatie bij de klant ging', list: 'thoughts', topic: 'Annika', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 }],
      },
      tokens: { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 },
    });
    for (const m of made) await sortCapture({ db: db.d1, sorter, settings: S, now: at }, m.capture.id, 1000);
    const titles = (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at)).items.filter((i) => !i.deletedAt);
    const byCapture = Object.fromEntries(titles.map((i) => [i.captureId, i.title]));
    expect(byCapture[made[0]!.capture.id]).toBe('Annika vragen hoe haar presentatie bij de klant ging');
    expect(byCapture[made[1]!.capture.id]).toBe('Annika vragen hoe haar presentatie bij de klant kink');
  });
});
