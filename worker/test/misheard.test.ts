// Misheard words in short recordings: found by the model, checked by code, and the capture is filed
// from what was said. CI never calls the real model: stand-ins answer.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { parseSyncRequest } from '../../shared/src/validate';
import { sortCapture, type SortDeps } from '../src/sort/apply';
import { asMeant, buildListenRequest, canBeChecked, LISTEN_TOOL_NAME, type ListenInput } from '../src/sort/misheard';
import { buildRequest, buildUserMessage, MODEL, SPOKEN_NOTE, TOOL, type PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 16, 9, minute));
const TOKENS = { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0 };
const HEARD = 'leg de sleutel onder de mat zoetegene die komt schoonmaken erin kan';
const SAID = 'leg de sleutel onder de mat zodat degene die komt schoonmaken erin kan';
/** The model's answer. */
const wrote = (text: string, ...misheard: [string, string][]) => ({ misheard: misheard.map(([heard, meant]) => ({ heard, meant })), text });

describe('what was said', () => {
  const meant = (heard: string, written: string) => asMeant(heard, async () => wrote(written));

  it('is what was heard, with the misheard spots put right', async () => {
    expect(await meant(HEARD, SAID)).toBe(SAID);
    expect(await meant('moedig de verzekering nog bellen', 'Moet ik de verzekering nog bellen?')).toBe('Moet ik de verzekering nog bellen');
    expect(await meant('een cadeau kopen voor de bruine loft van Lisa', 'een cadeau kopen voor de bruiloft van Lisa')).toBe('een cadeau kopen voor de bruiloft van Lisa');
    expect(await meant('check if the in voice has been paid', 'check if the invoice has been paid')).toBe('check if the invoice has been paid');
  });

  it('is exactly what was heard when nothing was wrong, whatever marks the model adds', async () => {
    const heard = 'de zuurdesem  voeren voor het weekend';
    expect(await meant(heard, 'De zuurdesem voeren, voor het weekend.')).toBe(heard);
  });

  it.each([
    ['another name', 'vragen hoe het met Demi gaat', 'vragen hoe het met Demy gaat'],
    ['a word that sounds nothing like it', 'de vaas ophangen in de gang', 'de schilderij ophangen in de gang'],
    ['another number', 'om vier uur de taart ophalen', 'om vijf uur de taart ophalen'],
    ['another day', 'dinsdag de auto wegbrengen', 'donderdag de auto wegbrengen'],
    ['a “not” that was never said', 'de oven aan laten staan', 'de oven niet aan laten staan'],
    ['something he never said', 'de plant water geven', 'de plant in de woonkamer morgen water geven'],
    ['his note in other words', 'moeten we het nog over kerst hebben', 'Jesse wil het over de feestdagen hebben'],
    ['an answer instead of the note', 'wat is ook alweer de hoofdstad van Peru', 'Lima'],
  ])('keeps the words as heard for %s', async (_, heard, written) => {
    expect(await meant(heard, written)).toBe(heard);
  });

  it('a change that is fine stays when another one goes back', async () => {
    const heard = `${HEARD} en bel Demi om vier uur`;
    expect(await meant(heard, `${SAID} en bel Demy om vijf uur`)).toBe(`${SAID} en bel Demi om vier uur`);
  });

  it('throws when the answer holds no text', async () => {
    for (const answer of [null, 'tekst', {}, { misheard: [] }, { text: 3 }, { text: ' ' }]) await expect(asMeant(HEARD, async () => answer)).rejects.toThrow();
  });

  it('what he put right by hand before is accepted, and a name the app knows', async () => {
    const known = { names: ['Anouk'], corrected: [['de sjaak al', 'Sjaekel']] as [string, string][] };
    const asked: ListenInput[] = [];
    const text = await asMeant('vraag Anoek naar de sjaak al van vorige week', async (input) => (asked.push(input), wrote('vraag Anouk naar Sjaekel van vorige week')), known);
    expect(text).toBe('vraag Anouk naar Sjaekel van vorige week');
    expect(asked).toEqual([{ ...known, text: 'vraag Anoek naar de sjaak al van vorige week' }]);
  });

  it('is only worked out for three words or more, and not for a long recording', () => {
    expect(['melk', 'tandarts bellen', 'de vaas ophangen', HEARD, Array(50).fill('woord').join(' '), Array(51).fill('woord').join(' ')].map(canBeChecked)).toEqual([false, false, true, true, true, false]);
  });
});

describe('the request', () => {
  it('lets the small model think first, and tells it what the app knows', () => {
    const request = buildListenRequest({ text: HEARD, names: ['Anouk', 'Hyrox'], corrected: [['high rocks', 'Hyrox']] }) as { messages: { content: string }[] };
    expect(request).toMatchObject({ model: MODEL, tool_choice: { type: 'auto' }, output_config: { effort: 'low' }, tools: [{ name: LISTEN_TOOL_NAME }] });
    expect(request.messages[0]!.content).toMatch(/spelled right: Anouk \| Hyrox\.[\s\S]*- high rocks → Hyrox\n[\s\S]*<note>\nleg de sleutel/);
    const bare = buildListenRequest({ text: HEARD }) as { messages: { content: string }[] };
    expect(bare.messages[0]!.content).toBe(`Note:\n<note>\n${HEARD}\n</note>`);
  });

  it('the sorter is told that something was spoken, away from the time lines; a typed capture gets the request it got before', () => {
    const input: PromptInput = { text: HEARD, capturedAt: at(0), settings: S, fixedList: null, deviceRemindAt: null };
    const parts = buildUserMessage({ ...input, spoken: true }).split('\n\n');
    expect(parts.at(-1)).toMatch(/^Capture:/);
    expect(parts.at(-2)).toMatch(/^Clock hints:/);
    expect(parts.at(-3)).toMatch(/^Device reminder:/);
    expect(parts.at(-4)).toBe(SPOKEN_NOTE);
    expect(buildUserMessage(input)).not.toContain('Spoken');
    expect(buildRequest({ ...input, spoken: false })).toEqual(buildRequest(input));
    expect((buildRequest({ ...input, spoken: true }) as { tools: unknown[] }).tools).toEqual([TOOL]);
  });
});

// ---- the full path against a real SQLite database -------------------------------

describe('a short recording from the phone to the list', () => {
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  let db: TestD1;
  let sorted: PromptInput[];
  let listened: ListenInput[];
  beforeEach(() => {
    db = createTestD1();
    sorted = [];
    listened = [];
  });

  const state = async () => await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(1));
  const items = async () => (await state()).items.filter((i) => !i.deletedAt);
  const calls = () => (db.raw.prepare('SELECT calls, input_tokens FROM llm_usage').get() as { calls: number; input_tokens: number } | undefined) ?? { calls: 0, input_tokens: 0 };
  /** A sorter that files the text as it gets it, as one to-do or as `item` says. */
  const sorter = (item: Partial<Item> = {}): SortDeps['sorter'] => async (input) => {
    sorted.push(input);
    return { output: { items: [{ title: input.text, list: 'personal', topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }] }, tokens: TOKENS };
  };
  const listener = (answer: unknown): NonNullable<SortDeps['listener']> => async (input) => {
    listened.push(input);
    if (answer instanceof Error) throw answer;
    return { output: answer, tokens: TOKENS };
  };
  async function capture(text: string, spoken = true): Promise<{ id: string; item: Item }> {
    const made = createCapture(text, 'typed', at(0), S, newId);
    const body = { since: 0, captures: [spoken ? { ...made.capture, spoken } : made.capture], items: [made.item], settings: null };
    const parsed = parseSyncRequest(JSON.parse(JSON.stringify(body)), at(0));
    if (!parsed.ok) throw new Error(parsed.error);
    await sync(db.d1, parsed.value, at(0));
    return { id: made.capture.id, item: made.item };
  }
  const sort = (id: string, deps: Partial<SortDeps>) => sortCapture({ db: db.d1, sorter: sorter(), settings: S, now: at(1), ...deps }, id, 1000);

  it('is filed from what was said; what was heard stays with it', async () => {
    const { id } = await capture(HEARD);
    expect(await sort(id, { listener: listener(wrote(SAID, ['zoetegene', 'zodat degene'])) })).toBe('sorted');
    expect(await items()).toEqual([expect.objectContaining({ title: `L${SAID.slice(1)}`, list: 'personal', provisional: false })]);
    expect((await state()).captures).toEqual([expect.objectContaining({ text: HEARD, spoken: true })]);
    // Asked at once with the words as heard, and again with what was said. All of it is counted.
    expect(sorted.map((s) => [s.text, s.spoken])).toEqual([[HEARD, true], [SAID, true]]);
    expect(calls()).toEqual({ calls: 3, input_tokens: 3 });
  });

  it('a thought too, word for word', async () => {
    const { id } = await capture('Anouk vragen hoe haar presentatie bij de klant kink');
    await sort(id, { sorter: sorter({ list: 'thoughts', topic: 'Anouk', title: 'presentatie' }), listener: listener(wrote('Anouk vragen hoe haar presentatie bij de klant ging')) });
    expect(await items()).toEqual([expect.objectContaining({ title: 'Anouk vragen hoe haar presentatie bij de klant ging', list: 'thoughts', topic: 'Anouk' })]);
  });

  it('asks the sorter once when every word was right', async () => {
    const { id } = await capture('de kat moet weer ontvlooid worden');
    await sort(id, { listener: listener(wrote('De kat moet weer ontvlooid worden.')) });
    expect((await items())[0]!.title).toBe('De kat moet weer ontvlooid worden');
    expect(sorted).toHaveLength(1);
    expect(calls().calls).toBe(2);
  });

  it('a time that was misheard still becomes the reminder, worked out by code', async () => {
    const { id } = await capture('de was ophangen over tienminuten');
    await sort(id, { listener: listener(wrote('de was ophangen over tien minuten', ['tienminuten', 'tien minuten'])) });
    expect((await items())[0]!.remindAt).toBe(at(10).toISOString());
  });

  it('is filed as it was heard when the check fails, or makes another text of it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const answer of [new Error('timeout'), {}, wrote('Sleutel onder de mat leggen')]) {
      const { id } = await capture(HEARD);
      sorted = [];
      expect(await sort(id, { listener: listener(answer) })).toBe('sorted');
      expect(sorted.map((s) => s.text)).toEqual([HEARD]);
      expect((await items()).at(-1)!.title).toBe(`L${HEARD.slice(1)}`);
    }
    // What he said never goes into a log.
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/sleutel/i);
    log.mockRestore();
  });

  it('is tried again later when the sorter fails, as before', async () => {
    const { id } = await capture(HEARD);
    const failing: SortDeps['sorter'] = async () => Promise.reject(new Error('overloaded'));
    expect(await sort(id, { sorter: failing, listener: listener(wrote(SAID)) })).toBe('failed');
    expect(await sort(id, { listener: listener(wrote(SAID)), now: at(5) })).toBe('sorted');
    expect((await items())[0]!.title).toBe(`L${SAID.slice(1)}`);
  });

  it('something typed, something very short and a long recording are not checked', async () => {
    const long = Array(51).fill('woord').join(' ');
    for (const [text, spoken] of [[HEARD, false], ['was machine', true], [long, true]] as const) {
      const { id } = await capture(text, spoken);
      expect(await sort(id, { listener: listener(wrote('iets anders')) })).toBe('sorted');
    }
    expect(listened).toEqual([]);
    expect(sorted).toHaveLength(3);
  });

  it('stays within the daily cap', async () => {
    const capped = (dailyCap: number) => ({ ...S, llm: { ...S.llm, dailyCap } });
    const first = await capture(HEARD);
    expect(await sort(first.id, { settings: capped(1), listener: listener(wrote(SAID)) })).toBe('sorted');
    expect(listened).toEqual([]);
    const second = await capture(HEARD);
    expect(await sort(second.id, { settings: capped(3), listener: listener(wrote(SAID)) })).toBe('sorted');
    expect(listened).toHaveLength(1); // no call left to ask the sorter again
    expect((await items()).map((i) => i.title)).toEqual([`L${HEARD.slice(1)}`, `L${HEARD.slice(1)}`]);
    expect(calls().calls).toBe(3);
  });

  it('learns: a word he puts right by hand is told the next time, unless learning is off', async () => {
    const { id } = await capture('de offerte naar Vattenval sturen');
    await sort(id, {});
    const [item] = await items();
    await sync(db.d1, { since: 0, captures: [], items: [{ ...item!, title: 'De offerte naar Vattenfall sturen', updatedAt: at(2).toISOString() }], settings: null }, at(2));
    const next = await capture('morgen Vattenval bellen over de offerte');
    await sort(next.id, { listener: listener(wrote('morgen Vattenfall bellen over de offerte')), now: at(3) });
    expect(listened[0]).toMatchObject({ names: ['Vattenfall'], corrected: [['Vattenval', 'Vattenfall']] });
    expect((await items()).map((i) => i.title)).toContain('Morgen Vattenfall bellen over de offerte');
    const off = await capture('Vattenval mailen over de offerte');
    await sort(off.id, { settings: { ...S, llm: { ...S.llm, learnFromFixes: false } }, listener: listener(wrote('Vattenval mailen over de offerte')), now: at(4) });
    expect(listened[1]).toMatchObject({ corrected: [] });
  });

  it('what he changes while the model is answering stands', async () => {
    const { id, item } = await capture(HEARD);
    const meanwhile: NonNullable<SortDeps['listener']> = async () => {
      await sync(db.d1, { since: 0, captures: [], items: [{ ...item, title: 'Sleutel onder de mat', list: 'work', provisional: false, updatedAt: at(2).toISOString() }], settings: null }, at(2));
      return { output: wrote(SAID), tokens: TOKENS };
    };
    expect(await sort(id, { listener: meanwhile })).toBe('skipped');
    expect(await items()).toEqual([expect.objectContaining({ title: 'Sleutel onder de mat', list: 'work' })]);
    expect(await sort(id, { now: at(9) })).toBe('busy'); // and nothing is left to do
  });

  it('only something said with the app’s mic is marked as spoken', async () => {
    const made = createCapture('iets', 'typed', at(0), S, newId);
    const parsed = parseSyncRequest(JSON.parse(JSON.stringify({ since: 0, captures: [{ ...made.capture, spoken: 'yes' }], items: [made.item], settings: null })), at(0));
    if (!parsed.ok) throw new Error(parsed.error);
    await sync(db.d1, parsed.value, at(0));
    await capture(HEARD, false);
    expect((await state()).captures.map((c) => 'spoken' in c)).toEqual([false, false]);
  });
});
