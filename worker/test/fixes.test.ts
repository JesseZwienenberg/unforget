import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, ListId } from '../../shared/src/types';
import { sortCapture, type SortDeps } from '../src/sort/apply';
import { describeFixes, recentFixes, type Fix } from '../src/sort/fixes';
import type { Sorter } from '../src/sort/llm';
import type { SortedItem } from '../src/sort/output';
import { buildUserMessage, type PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 9, minute));
let db: TestD1;
let calls: PromptInput[];
let answer: (input: PromptInput) => Partial<SortedItem>[];
let minute = 0;

const sorter: Sorter = async (input) => {
  calls.push(input);
  const items = answer(input).map((i) => ({ title: input.text, list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...i }));
  return { output: { items }, tokens: { inputTokens: 100, outputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (settings = S): SortDeps => ({ db: db.d1, sorter, settings, now: at(++minute) });
const items = async (): Promise<Item[]> => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(59))).items;

/** Captures `text` and lets the sorter file it as `filed`. Returns the sorted items. */
async function captured(text: string, ...filed: Partial<SortedItem>[]): Promise<Item[]> {
  const made = createCapture(text, 'typed', at(++minute), S, newId);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
  answer = () => (filed.length ? filed : [{}]);
  await sortCapture(deps(), made.capture.id, 1000);
  return (await items()).filter((i) => i.captureId === made.capture.id);
}

/** What Jesse does on the phone: change an item and let it sync. */
async function edit(item: Item, change: Partial<Item>): Promise<void> {
  const stamp = at(++minute).toISOString();
  await sync(db.d1, { since: 0, captures: [], items: [{ ...item, ...change, updatedAt: stamp }], settings: null }, at(minute));
}
const move = (item: Item, list: ListId) => edit(item, { list, grocery: list === 'groceries' ? { canonicalName: item.title.toLowerCase(), displayName: item.title, quantity: null, section: 'Other' } : null });

beforeEach(() => {
  db = createTestD1();
  calls = [];
  n = 0;
  minute = 0;
});

describe('recentFixes', () => {
  it('finds an item Jesse moved to another list, and nothing else', async () => {
    const [moved] = await captured('schroevendraaier', { list: 'personal' });
    await captured('melk', { list: 'groceries', grocery: { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Dairy & eggs' } });
    const [ticked] = await captured('garage bellen', { list: 'personal' });
    await edit(ticked!, { status: 'done' }); // ticking off is not a fix
    await move(moved!, 'groceries');

    expect(await recentFixes(db.d1, S.prefixes)).toEqual([
      { text: 'schroevendraaier', title: 'Schroevendraaier', sortedList: 'personal', sortedTopic: null, list: 'groceries', topic: null },
    ]);
  });

  it('keeps a fix when the item is ticked off afterwards', async () => {
    const [item] = await captured('Jeroen bellen', { list: 'personal' });
    await move(item!, 'work');
    await edit({ ...item!, list: 'work' }, { status: 'done' });
    expect((await recentFixes(db.d1, S.prefixes)).map((f) => f.list)).toEqual(['work']);
  });

  it('finds a new topic for a thought', async () => {
    const [named] = await captured('vragen hoe het met zijn knie gaat', { list: 'thoughts', topic: 'Annika' });
    const [none] = await captured('idee: app die planten water geeft', { list: 'thoughts', topic: null });
    await edit(named!, { topic: 'Bram' });
    await edit(none!, { topic: 'Side projects' });

    expect(await recentFixes(db.d1, S.prefixes)).toEqual([
      { text: 'idee: app die planten water geeft', title: 'Idee: app die planten water geeft', sortedList: 'thoughts', sortedTopic: null, list: 'thoughts', topic: 'Side projects' },
      { text: 'vragen hoe het met zijn knie gaat', title: 'Vragen hoe het met zijn knie gaat', sortedList: 'thoughts', sortedTopic: 'Annika', list: 'thoughts', topic: 'Bram' },
    ]);
  });

  it('ignores a topic written differently only in capitals', async () => {
    const [thought] = await captured('padel: meer aan het net spelen', { list: 'thoughts', topic: 'Padel' });
    await edit(thought!, { topic: 'padel' });
    expect(await recentFixes(db.d1, S.prefixes)).toEqual([]);
  });

  it('learns nothing from moving an item whose list a prefix chose', async () => {
    const [item] = await captured('w taart regelen voor Anna', { list: 'personal' });
    expect(item!.list).toBe('work'); // the prefix wins over the sorter
    await move(item!, 'personal');
    expect(await recentFixes(db.d1, S.prefixes)).toEqual([]);
  });

  it('learns nothing from items the sorter never filed', async () => {
    const made = createCapture('iets', 'typed', at(++minute), S, newId);
    await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
    await move((await items())[0]!, 'work');
    // A thought filed on the phone (Thoughts prefix) never reaches the sorter either.
    const [thought] = await captured('t idee voor een app');
    expect(thought).toMatchObject({ list: 'thoughts', provisional: false });
    await edit(thought!, { topic: 'Side projects' });
    expect(calls).toHaveLength(0);
    expect(await recentFixes(db.d1, S.prefixes)).toEqual([]);
  });

  it('drops the fix of a deleted item', async () => {
    const [item] = await captured('schroevendraaier', { list: 'personal' });
    await move(item!, 'groceries');
    await edit({ ...item!, list: 'groceries' }, { deletedAt: at(50).toISOString() });
    expect(await recentFixes(db.d1, S.prefixes)).toEqual([]);
  });

  it('uses the item, not the whole capture, when one capture made several items', async () => {
    const both = await captured('kaas en schroevendraaier', { title: 'kaas', list: 'groceries', grocery: { canonicalName: 'cheese', displayName: 'kaas', quantity: null, section: 'Cheese & deli' } }, { title: 'schroevendraaier', list: 'groceries', grocery: { canonicalName: 'screwdriver', displayName: 'schroevendraaier', quantity: null, section: 'Other' } });
    expect(both).toHaveLength(2);
    await move(both.find((i) => i.title === 'Schroevendraaier')!, 'personal');
    expect(await recentFixes(db.d1, S.prefixes)).toMatchObject([{ text: 'kaas en schroevendraaier', title: 'Schroevendraaier', sortedList: 'groceries', list: 'personal' }]);
  });

  it('gives the newest fix of the same capture once, and no more than the limit, newest first', async () => {
    const [first] = await captured('verf', { list: 'personal' });
    await move(first!, 'groceries');
    const [second] = await captured('verf', { list: 'groceries', grocery: { canonicalName: 'paint', displayName: 'verf', quantity: null, section: 'Other' } });
    await move(second!, 'personal');
    expect((await recentFixes(db.d1, S.prefixes)).map((f) => [f.text, f.list])).toEqual([['verf', 'personal']]);

    for (const word of ['hamer', 'zaag', 'boor']) {
      const [item] = await captured(word, { list: 'personal' });
      await move(item!, 'work');
    }
    expect((await recentFixes(db.d1, S.prefixes, 2)).map((f) => f.text)).toEqual(['boor', 'zaag']);
  });
});

describe('the sorter and the switch', () => {
  it('sends recent fixes with a new capture when learning is on', async () => {
    const [item] = await captured('Jeroen bellen', { list: 'personal' });
    await move(item!, 'work');
    await captured('Jeroen appen', { list: 'work' });
    expect(calls[0]!.fixes).toEqual([]);
    expect(calls[1]!.fixes).toMatchObject([{ text: 'Jeroen bellen', sortedList: 'personal', list: 'work' }]);
    expect(buildUserMessage(calls[1]!)).toContain('- "Jeroen bellen": you filed it as personal; Jesse changed it to work.');
  });

  it('sends none when learning is off', async () => {
    const [item] = await captured('Jeroen bellen', { list: 'personal' });
    await move(item!, 'work');
    const made = createCapture('Jeroen appen', 'typed', at(++minute), S, newId);
    await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
    answer = () => [{ list: 'work' }];
    await sortCapture(deps({ ...S, llm: { ...S.llm, learnFromFixes: false } }), made.capture.id, 1000);
    expect(calls[1]!.fixes).toEqual([]);
    expect(buildUserMessage(calls[1]!)).not.toContain('fixes');
  });
});

describe('describeFixes', () => {
  const fix = (f: Partial<Fix>): Fix => ({ text: 'x', title: 'X', sortedList: 'personal', sortedTopic: null, list: 'work', topic: null, ...f });

  it('adds nothing to the message when there are no fixes', () => {
    const input: PromptInput = { text: 'melk', capturedAt: at(1), settings: S, fixedList: null, deviceRemindAt: null, topics: [] };
    expect(buildUserMessage({ ...input, fixes: [] })).toBe(buildUserMessage(input));
    expect(describeFixes([])).toBe('');
  });

  it('names the item only when it differs from the capture, and the topics of thoughts', () => {
    const text = describeFixes([
      fix({ text: 'kaas en schroevendraaier', title: 'Schroevendraaier', sortedList: 'groceries', list: 'personal' }),
      fix({ text: 'idee voor een app', title: 'Idee voor een app', sortedList: 'thoughts', list: 'thoughts', topic: 'Side projects' }),
      fix({ text: 'knie', title: 'Knie', sortedList: 'thoughts', sortedTopic: 'Annika', list: 'personal' }),
    ]);
    expect(text.split('\n').slice(1)).toEqual([
      '- "kaas en schroevendraaier" (item "Schroevendraaier"): you filed it as groceries; Jesse changed it to personal.',
      '- "idee voor een app": you filed it as thoughts, no topic; Jesse changed it to thoughts, topic "Side projects".',
      '- "knie": you filed it as thoughts, topic "Annika"; Jesse changed it to personal.',
    ]);
  });

  it('keeps long captures short and on one line', () => {
    const line = describeFixes([fix({ text: `${'woord '.repeat(60)}\nnog meer`, title: 'Kort' })]).split('\n')[1]!;
    expect(line.length).toBeLessThan(260);
    expect(line).toContain('…"');
  });
});
