import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item, SyncResponse } from '../../shared/src/types';
import type { Env } from '../src/env';
import worker from '../src/index';
import { derivedId, MAX_ATTEMPTS, settle, sortCapture, sortPending, type SortDeps } from '../src/sort/apply';
import type { Sorter } from '../src/sort/llm';
import { extractToolInput, InvalidOutput, parseModelTime, parseSortOutput, type SortedItem } from '../src/sort/output';
import { bareHourHints, buildRequest, buildUserMessage, dutchClockHints, toLocalIso, type PromptInput } from '../src/sort/prompt';
import { sync } from '../src/sync';
import { usageReport } from '../src/usage';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const fixtures = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'llm', 'outputs.json'), 'utf8')) as {
  valid: { name: string; output: unknown; expected: SortedItem[] }[];
  invalid: { name: string; output: unknown }[];
};

const recorded = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'llm', 'recorded.json'), 'utf8')) as {
  recorded: { text: string; output: unknown }[];
};

describe('real recorded model answers', () => {
  it('has a recording for a good spread of captures', () => {
    expect(recorded.recorded.length).toBeGreaterThanOrEqual(30);
  });

  it.each(recorded.recorded)('validates: $text', ({ output }) => {
    const items = parseSortOutput(output, S);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.title).not.toBe('');
      if (item.remindAt) expect(item.remindAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/);
      if (item.list === 'groceries') expect(S.grocerySections).toContain(item.grocery!.section);
      else expect(item.grocery).toBeNull();
    }
  });

  it('turns a recorded answer into the right stored values', () => {
    const find = (text: string) => parseSortOutput(recorded.recorded.find((r) => r.text === text)!.output, S);
    expect(find('morgen om 9 uur garage bellen')[0]).toMatchObject({ list: 'personal', remindAt: '2026-11-27T08:00:00.000Z', dueAt: null });
    expect(find('voor vrijdag declaraties indienen')[0]).toMatchObject({ list: 'work', remindAt: null, dueAt: '2026-11-27' });
    expect(find('half 4 Lisa ophalen van school')[0]).toMatchObject({ remindAt: '2026-11-26T14:30:00.000Z' });
    expect(find('kaas, yoghurt en 2 komkommers').map((i) => [i.grocery!.canonicalName, i.grocery!.quantity, i.grocery!.section])).toEqual([
      // Recorded before 9 Dec with the old sections; they land in the new ones.
      ['cheese', null, 'Food'],
      ['yogurt', null, 'Food'],
      ['cucumber', 2, 'Food'],
    ]);
  });
});

describe('model output validation (fixtures)', () => {
  it.each(fixtures.valid)('accepts: $name', ({ output, expected }) => {
    expect(parseSortOutput(output, S)).toEqual(expected);
  });
  it.each(fixtures.invalid)('rejects: $name', ({ output }) => {
    expect(() => parseSortOutput(output, S)).toThrow(InvalidOutput);
  });

  it('reads the wall clock in the user zone on both sides of each clock change', () => {
    expect(parseModelTime('2026-03-28T07:45:00+01:00', S.timeZone)).toBe('2026-03-28T06:45:00.000Z');
    expect(parseModelTime('2026-03-29T07:45:00+01:00', S.timeZone)).toBe('2026-03-29T05:45:00.000Z');
    expect(parseModelTime('2026-10-24T07:45:00+02:00', S.timeZone)).toBe('2026-10-24T05:45:00.000Z');
    expect(parseModelTime('2026-10-25T07:45:00+02:00', S.timeZone)).toBe('2026-10-25T06:45:00.000Z');
  });

  it('finds the forced tool call in an API response', () => {
    const response = { content: [{ type: 'tool_use', id: 't', name: 'file_items', input: { items: [] } }] };
    expect(extractToolInput(response, 'file_items')).toEqual({ items: [] });
    expect(() => extractToolInput({ content: [{ type: 'text', text: 'hi' }] }, 'file_items')).toThrow(InvalidOutput);
    expect(() => extractToolInput({ error: 'x' }, 'file_items')).toThrow(InvalidOutput);
  });
});

describe('prompt', () => {
  const input: PromptInput = {
    text: 'morgenochtend tandarts bellen',
    capturedAt: new Date('2026-11-26T13:03:20.000Z'),
    settings: S,
    fixedList: null,
    deviceRemindAt: null,
  };

  it('gives the model the local date, a calendar, the settings and the capture', () => {
    const message = buildUserMessage(input);
    expect(message).toContain('Capture time: Thursday 2026-11-26, 14:03 (Europe/Amsterdam, offset +01:00)');
    expect(message).toContain('Friday 2026-11-27 (tomorrow)');
    expect(message).toContain('Monday 2026-11-30');
    expect(message).toContain('Thursday 2026-12-10');
    expect(message).toContain('Vague times: morning 07:45, afternoon 13:00, evening 20:00, weekend Saturday 10:00');
    expect(message).toContain('Grocery sections: Food | Household | Drugstore | Other');
    expect(message).toContain('Fixed list: none');
    expect(message).toContain('Device reminder: none');
    expect(message).toContain('<capture>\nmorgenochtend tandarts bellen\n</capture>');
  });

  it('uses the summer offset in summer, and passes on a prefix and the device reminder', () => {
    const message = buildUserMessage({ ...input, capturedAt: new Date('2026-07-01T10:00:00.000Z'), fixedList: 'work', deviceRemindAt: '2026-07-01T10:10:00.000Z' });
    expect(message).toContain('Wednesday 2026-07-01, 12:00 (Europe/Amsterdam, offset +02:00)');
    expect(message).toContain('Fixed list: work');
    expect(message).toContain('Device reminder: 2026-07-01T12:10:00+02:00');
  });

  it('writes local times with the right offset', () => {
    expect(toLocalIso(new Date('2026-11-26T13:13:00.000Z'), S.timeZone)).toBe('2026-11-26T14:13:00+01:00');
    expect(toLocalIso(new Date('2026-03-29T01:30:00.000Z'), S.timeZone)).toBe('2026-03-29T03:30:00+02:00');
  });

  it('spells out Dutch clock phrases for the model', () => {
    expect(dutchClockHints('half 4 Lisa ophalen')).toEqual(['"half 4" means 3:30 (so 3:30 or 15:30)']);
    expect(dutchClockHints('morgen half negen tandarts')).toEqual(['"half negen" means 8:30 (so 8:30 or 20:30)']);
    expect(dutchClockHints('half 1 lunch')).toEqual(['"half 1" means 12:30 (so 12:30 or 0:30)']);
    expect(dutchClockHints('kwart voor 6 trein')).toEqual(['"kwart voor 6" means 5:45 (so 5:45 or 17:45)']);
    expect(dutchClockHints('kwart over 8 standup')).toEqual(['"kwart over 8" means 8:15 (so 8:15 or 20:15)']);
    expect(dutchClockHints('half uur wandelen, half 20 liter, de helft')).toEqual([]);
    expect(buildUserMessage({ ...input, text: 'half 4 ophalen' })).toContain('Clock hints: "half 4" means 3:30');
    expect(buildUserMessage(input)).toContain('Clock hints: none');
    // "12 uur" without "om" is noon; with "om" the bare-hour hint already says so.
    expect(dutchClockHints('Anouk vragen of het goed gaat morgen 12 uur')).toEqual(['"12 uur" is a clock time: 12:00 (noon)']);
    expect(dutchClockHints('om 12 uur lunch, 112 uur, 12 uren, 9.12 uur')).toEqual([]);
  });

  it('resolves a bare hour to the nearest upcoming one in waking hours', () => {
    const at1403 = new Date('2026-11-26T13:03:00.000Z'); // 14:03 local
    const hint = (text: string, when = at1403) => bareHourHints(text, when, S.timeZone);
    expect(hint('at 7 pick up the pizza')).toEqual(['if "at 7" is a clock time with no day or part of day mentioned, it means 19:00 today']);
    expect(hint('om 3 uur bellen')).toEqual(['if "om 3 uur" is a clock time with no day or part of day mentioned, it means 15:00 today']);
    expect(hint('om 2 uur bellen')).toEqual(['if "om 2 uur" is a clock time with no day or part of day mentioned, it means 14:00 tomorrow']);
    expect(hint('om 9.30 afspraak')).toEqual(['if "om 9.30" is a clock time with no day or part of day mentioned, it means 21:30 today']);
    expect(hint('at 9 standup', new Date('2026-11-26T06:30:00.000Z'))).toEqual(['if "at 9" is a clock time with no day or part of day mentioned, it means 09:00 today']);
    expect(hint('at 12 lunch', new Date('2026-11-26T08:00:00.000Z'))).toEqual(['if "at 12" is a clock time with no day or part of day mentioned, it means 12:00 today']);
    // Already unambiguous, or not a clock time at all
    expect(hint('om 15 uur bellen')).toEqual([]);
    expect(hint('at 7pm dinner')).toEqual([]);
    expect(hint('at 7 am gym')).toEqual([]);
    expect(hint('om 14:00 call')).toEqual([]);
    expect(hint('look at 3 options, om de 2 weken')).toEqual([]);
    expect(hint('Looking at 2 flats on Saturday')).toEqual([]);
    expect(hint('have a look at 4')).toEqual([]);
    expect(hint('book at 3 the dentist')).toEqual(['if "at 3" is a clock time with no day or part of day mentioned, it means 15:00 today']);
  });

  it('forces the tool, names the model, and sends no sampling parameters', () => {
    const request = buildRequest(input);
    expect(request.model).toBe('claude-haiku-5-5');
    expect(request.tool_choice).toEqual({ type: 'tool', name: 'file_items' });
    expect(request).not.toHaveProperty('temperature');
    expect(JSON.stringify(request.system)).toContain('melk, brood en 6 eieren');
  });
});

describe('settle', () => {
  const base: SortedItem = { title: 'x', list: 'work', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };

  it('a prefix overrides the model for every item', () => {
    const out = settle([base, { ...base, list: 'personal' }], 'groceries', null, S);
    expect(out.map((i) => i.list)).toEqual(['groceries', 'groceries']);
    expect(out[0]!.grocery).toEqual({ canonicalName: 'x', displayName: 'X', quantity: null, section: 'Other' });
  });

  it('low confidence goes to Personal, marked unsorted', () => {
    expect(settle([{ ...base, confidence: 0.4 }], null, null, S)[0]).toMatchObject({ list: 'personal', unsorted: true });
    expect(settle([{ ...base, confidence: 0.6 }], null, null, S)[0]).toMatchObject({ list: 'work', unsorted: false });
  });

  it('low confidence never overrides a prefix', () => {
    expect(settle([{ ...base, confidence: 0.1 }], 'work', null, S)[0]).toMatchObject({ list: 'work', unsorted: false });
  });

  it('keeps the exact time the phone computed', () => {
    const device = '2026-11-26T13:13:00.000Z';
    expect(settle([{ ...base, remindAt: '2026-11-26T13:14:00.000Z' }], null, device, S)[0]!.remindAt).toBe(device);
    expect(settle([{ ...base }], null, device, S)[0]!.remindAt).toBe(device);
    // With several items, only the one within two minutes of it (since 17 Dec: groceries and one other).
    const melk = { ...base, list: 'groceries' as const, grocery: { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Food' } };
    const two = settle([{ ...melk, remindAt: '2026-11-26T13:14:00.000Z' }, { ...base, remindAt: '2026-11-27T06:45:00.000Z' }], 'groceries', device, S);
    expect(two.map((i) => i.remindAt)).toEqual([device, '2026-11-27T06:45:00.000Z']);
  });
});

// ---- the full path against a real SQLite database -------------------------------

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number, hour = 13) => new Date(Date.UTC(2026, 10, 26, hour, minute));
let db: TestD1;
let calls: PromptInput[];
let answer: (input: PromptInput) => unknown;

const sorter: Sorter = async (input) => {
  calls.push(input);
  return { output: answer(input), tokens: { inputTokens: 2000, outputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const deps = (minute = 4, settings = S): SortDeps => ({ db: db.d1, sorter, settings, now: at(minute) });
const out = (...items: Partial<SortedItem>[]) => ({
  items: items.map((i) => ({ title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...i })),
});
const groc = (canonicalName: string, displayName: string, quantity: number | null = null, section = 'Food') => ({
  title: displayName,
  list: 'groceries' as const,
  grocery: { canonicalName, displayName, quantity, section },
});

async function captureText(text: string, minute = 3) {
  const made = createCapture(text, 'typed', at(minute), S, newId);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(minute));
  return made;
}
const allItems = async (): Promise<Item[]> => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(30))).items;
const live = async () => (await allItems()).filter((i) => !i.deletedAt);
const captureRow = (id: string) => db.raw.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown>;

beforeEach(() => {
  db = createTestD1();
  calls = [];
  answer = () => out({ title: 'sorted', list: 'work' });
});

describe('sortCapture', () => {
  it('replaces the provisional item in place and marks the capture sorted', async () => {
    const { capture, item } = await captureText('kwartaalcijfers nakijken');
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');
    const items = await live();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: item.id, title: 'Sorted', list: 'work', provisional: false, unsorted: false, captureId: capture.id });
    expect(captureRow(capture.id)).toMatchObject({ sort_status: 'sorted', text: 'kwartaalcijfers nakijken' });
    expect(calls[0]).toMatchObject({ text: 'kwartaalcijfers nakijken', fixedList: null, deviceRemindAt: null });
  });

  it('splits one capture into several items with ids that are the same on a retry', async () => {
    const { capture, item } = await captureText('melk, brood en bel de tandarts morgen');
    answer = () => out(groc('milk', 'melk'), groc('bread', 'brood'), { title: 'bel de tandarts', remindAt: '2026-11-27T07:45:00+01:00' });
    await sortCapture(deps(), capture.id, 1000);
    const items = await live();
    expect(items.map((i) => i.title).sort()).toEqual(['Bel de tandarts', 'Brood', 'Melk']);
    expect(items.find((i) => i.title === 'Melk')!.id).toBe(item.id);
    expect(items.find((i) => i.title === 'Brood')!.id).toBe(await derivedId(capture.id, 1));
    expect(items.find((i) => i.title === 'Bel de tandarts')).toMatchObject({ id: await derivedId(capture.id, 2), remindAt: '2026-11-27T06:45:00.000Z', list: 'personal' });
    const inOrder = [...items].sort((x, y) => x.createdAt.localeCompare(y.createdAt)).map((i) => i.title);
    expect(inOrder).toEqual(['Melk', 'Brood', 'Bel de tandarts']);
    expect(items.find((i) => i.title === 'Brood')!.grocery).toEqual({ canonicalName: 'bread', displayName: 'Brood', quantity: null, section: 'Food' });
  });

  it('sends the text without its prefix and forces the list', async () => {
    const { capture } = await captureText('w taart regelen voor Anna');
    answer = () => out({ title: 'taart regelen voor Anna', list: 'personal' });
    await sortCapture(deps(), capture.id, 1000);
    expect(calls[0]).toMatchObject({ text: 'taart regelen voor Anna', fixedList: 'work' });
    expect((await live())[0]).toMatchObject({ list: 'work', title: 'Taart regelen voor Anna' });
  });

  it('keeps the reminder the phone computed, and does not re-send it if it already fired', async () => {
    const { capture, item } = await captureText('over 10 minuten oven uit');
    db.raw.prepare('UPDATE items SET notified_at = ? WHERE id = ?').run(at(13).toISOString(), item.id);
    answer = () => out({ title: 'oven uit', remindAt: '2026-11-26T14:14:00+01:00' });
    await sortCapture(deps(20), capture.id, 1000);
    expect(calls[0]!.deviceRemindAt).toBe(item.remindAt);
    expect((await live())[0]).toMatchObject({ title: 'Oven uit', remindAt: item.remindAt, notifiedAt: at(13).toISOString() });
  });

  it('sets "vanavond half 12" at 23:30 that evening, whatever the model made of it and whenever it is sorted', async () => {
    for (const now of [at(4), new Date('2026-11-27T09:00:00.000Z')]) {
      const { capture, item } = await captureText('vanavond half 12 oven uit');
      answer = () => out({ title: 'oven uit', remindAt: '2026-11-27T11:30:00+01:00' });
      expect(await sortCapture({ ...deps(), now }, capture.id, 1000)).toBe('sorted');
      expect((await live()).find((i) => i.id === item.id)).toMatchObject({ title: 'Oven uit', remindAt: '2026-11-26T22:30:00.000Z', notifiedAt: null });
    }
  });

  it('puts a guess under Personal, marked unsorted', async () => {
    const { capture } = await captureText('blauw');
    answer = () => out({ title: 'blauw', list: 'work', confidence: 0.2 });
    await sortCapture(deps(), capture.id, 1000);
    expect((await live())[0]).toMatchObject({ list: 'personal', unsorted: true });
  });

  it('wins over the phone copy even when the phone clock runs ahead', async () => {
    const made = createCapture('iets', 'typed', at(3), S, newId);
    const ahead = at(9).toISOString(); // phone is 5 minutes ahead of the server
    await sync(db.d1, { since: 0, captures: [made.capture], items: [{ ...made.item, updatedAt: ahead }], settings: null }, at(4));
    await sortCapture(deps(4), made.capture.id, 1000);
    expect((await live())[0]!.updatedAt > ahead).toBe(true);
  });
});

describe('what the sorter chose', () => {
  const chosen = (id: string) => db.raw.prepare('SELECT list, topic, sorted_list, sorted_topic FROM items WHERE id = ?').get(id) as Record<string, unknown>;

  it('is kept with each item it writes, a topic only for a thought', async () => {
    const { capture, item } = await captureText('batterijen en Anouk vragen naar haar knie');
    answer = () => out({ ...groc('battery', 'batterijen', null, 'Household'), topic: 'Garage' }, { title: 'vragen naar haar knie', list: 'thoughts', topic: 'Anouk' });
    await sortCapture(deps(), capture.id, 1000);
    expect(chosen(item.id)).toMatchObject({ list: 'groceries', sorted_list: 'groceries', sorted_topic: null });
    expect(chosen(await derivedId(capture.id, 1))).toMatchObject({ list: 'thoughts', sorted_list: 'thoughts', topic: 'Anouk', sorted_topic: 'Anouk' });
  });

  it('stays as it was when Jesse moves the item later', async () => {
    const { capture, item } = await captureText('schroevendraaier');
    answer = () => out({ title: 'schroevendraaier', list: 'personal' });
    await sortCapture(deps(), capture.id, 1000);
    const sorted = (await live())[0]!;
    const fixed = { ...sorted, list: 'groceries' as const, grocery: { canonicalName: 'screwdriver', displayName: 'Schroevendraaier', quantity: null, section: 'Other' }, updatedAt: at(10).toISOString() };
    await sync(db.d1, { since: 0, captures: [], items: [fixed], settings: null }, at(10));
    expect(chosen(item.id)).toMatchObject({ list: 'groceries', sorted_list: 'personal' });
  });

  it('is empty for an item the sorter never wrote', async () => {
    const { item } = await captureText('t idee voor een app');
    expect(chosen(item.id)).toMatchObject({ sorted_list: null, sorted_topic: null });
  });
});

describe('grocery de-duplication', () => {
  it('merges across languages and bumps the quantity instead of adding a duplicate', async () => {
    const first = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);

    const second = await captureText('milk', 5);
    answer = () => out(groc('milk', 'milk'));
    await sortCapture(deps(6), second.capture.id, 1000);

    const items = await live();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: first.item.id, title: 'Melk', grocery: { canonicalName: 'milk', displayName: 'Melk', quantity: 2 } });
    expect((await allItems()).find((i) => i.id === second.item.id)!.deletedAt).not.toBeNull();
    expect(captureRow(second.capture.id)).toMatchObject({ sort_status: 'sorted', text: 'milk' });
  });

  it('adds given quantities', async () => {
    const first = await captureText('2 pakken melk');
    answer = () => out(groc('milk', 'pakken melk', 2));
    await sortCapture(deps(), first.capture.id, 1000);
    const second = await captureText('3 melk', 5);
    answer = () => out(groc('milk', 'melk', 3));
    await sortCapture(deps(6), second.capture.id, 1000);
    expect((await live())[0]!.grocery!.quantity).toBe(5);
  });

  it('lowers the quantity again when a merged capture is undone, once', async () => {
    const first = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);
    const second = await captureText('2 melk', 5);
    answer = () => out(groc('milk', 'melk', 2));
    await sortCapture(deps(6), second.capture.id, 1000);
    expect((await live())[0]!.grocery!.quantity).toBe(3);

    // Undo on the phone: the capture comes back deleted, its own (already deleted) item too.
    const undone = { ...second.capture, deletedAt: at(7).toISOString(), updatedAt: at(7).toISOString() };
    const res = await sync(db.d1, { since: 0, captures: [undone], items: [], settings: null }, at(7));
    expect(res.items.find((i) => i.id === first.item.id)!.grocery!.quantity).toBeNull();
    // Sent again (no answer reached the phone): nothing more changes.
    await sync(db.d1, { since: 0, captures: [undone], items: [], settings: null }, at(8));
    expect((await live())[0]!.grocery!.quantity).toBeNull();
    expect(captureRow(second.capture.id).merged).toBeNull();
  });

  it('takes only its own amount off a line that grew again later', async () => {
    const first = await captureText('2 melk');
    answer = () => out(groc('milk', 'melk', 2));
    await sortCapture(deps(), first.capture.id, 1000);
    const second = await captureText('melk', 5);
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(6), second.capture.id, 1000);
    const third = await captureText('3 melk', 8);
    answer = () => out(groc('milk', 'melk', 3));
    await sortCapture(deps(9), third.capture.id, 1000);
    expect((await live())[0]!.grocery!.quantity).toBe(6);

    const undone = { ...second.capture, deletedAt: at(10).toISOString(), updatedAt: at(10).toISOString() };
    await sync(db.d1, { since: 0, captures: [undone], items: [], settings: null }, at(10));
    expect((await live())[0]!.grocery!.quantity).toBe(5);
  });

  it('leaves a line alone when the capture was not a merge, or the line is ticked off', async () => {
    const first = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);
    const undone = { ...first.capture, deletedAt: at(7).toISOString(), updatedAt: at(7).toISOString() };
    await sync(db.d1, { since: 0, captures: [undone], items: [], settings: null }, at(7));
    expect(captureRow(first.capture.id).merged).toBeNull();
    expect((await allItems()).find((i) => i.id === first.item.id)!.grocery!.quantity).toBeNull();
  });

  it('merges only the duplicate when a capture mixes new and known groceries', async () => {
    const first = await captureText('melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);
    const second = await captureText('brood en melk', 5);
    answer = () => out(groc('bread', 'brood'), groc('milk', 'melk'));
    await sortCapture(deps(6), second.capture.id, 1000);
    const items = await live();
    expect(items.map((i) => `${i.title}:${i.grocery!.quantity}`).sort()).toEqual(['Brood:null', 'Melk:2']);
    expect(items.find((i) => i.title === 'Brood')!.id).toBe(second.item.id);
  });

  it('merges a product named twice in one capture', async () => {
    const { capture } = await captureText('melk en nog een melk');
    answer = () => out(groc('milk', 'melk'), groc('milk', 'melk'));
    await sortCapture(deps(), capture.id, 1000);
    const items = await live();
    expect(items).toHaveLength(1);
    expect(items[0]!.grocery!.quantity).toBe(2);
  });

  it('does not merge into a ticked-off grocery: it is a new line', async () => {
    const first = await captureText('melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);
    db.raw.prepare("UPDATE items SET status = 'done' WHERE id = ?").run(first.item.id);
    const second = await captureText('melk', 5);
    await sortCapture(deps(6), second.capture.id, 1000);
    expect((await live()).filter((i) => i.status === 'open').map((i) => i.id)).toEqual([second.item.id]);
  });
});

describe('a star set before sorting', () => {
  const star = (id: string) => db.raw.prepare('UPDATE items SET starred = 1 WHERE id = ?').run(id);

  it('carries over to every item the capture became', async () => {
    const { capture, item } = await captureText('melk en bel de tandarts');
    star(item.id);
    answer = () => out(groc('milk', 'melk'), { title: 'bel de tandarts' });
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('sorted');
    expect((await live()).map((i) => [i.title, i.starred]).sort()).toEqual([
      ['Bel de tandarts', true],
      ['Melk', true],
    ]);
  });

  it('moves to the grocery line it was merged into', async () => {
    const first = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);

    const second = await captureText('milk', 5);
    star(second.item.id);
    answer = () => out(groc('milk', 'milk'));
    await sortCapture(deps(6), second.capture.id, 1000);
    expect(await live()).toEqual([expect.objectContaining({ id: first.item.id, starred: true })]);
  });

  it('is not invented: an unstarred capture stays unstarred, and a merge keeps an existing star', async () => {
    const first = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    await sortCapture(deps(), first.capture.id, 1000);
    expect('starred' in (await live())[0]!).toBe(false);

    star(first.item.id);
    const second = await captureText('milk', 5);
    answer = () => out(groc('milk', 'milk'));
    await sortCapture(deps(6), second.capture.id, 1000);
    expect((await live())[0]).toMatchObject({ starred: true, grocery: { quantity: 2 } });
  });
});

describe('never overwrite the user', () => {
  it('skips a capture whose item was fixed by hand', async () => {
    const { capture, item } = await captureText('iets');
    await sync(db.d1, { since: 0, captures: [], items: [{ ...item, title: 'by hand', provisional: false, updatedAt: at(4).toISOString() }], settings: null }, at(4));
    expect(await sortCapture(deps(5), capture.id, 1000)).toBe('skipped');
    expect(calls).toEqual([]);
    expect((await live())[0]!.title).toBe('by hand');
    expect(captureRow(capture.id).sort_status).toBe('sorted');
  });

  it('leaves an undone capture alone', async () => {
    const { capture, item } = await captureText('vergissing');
    const stamp = at(4).toISOString();
    await sync(db.d1, { since: 0, captures: [{ ...capture, deletedAt: stamp, updatedAt: stamp }], items: [{ ...item, deletedAt: stamp, updatedAt: stamp }], settings: null }, at(4));
    expect(await sortCapture(deps(5), capture.id, 1000)).toBe('busy');
    expect(calls).toEqual([]);
  });

  it('a later hand edit still wins over the sorted item (last write wins)', async () => {
    const { capture, item } = await captureText('iets');
    await sortCapture(deps(4), capture.id, 1000);
    await sync(db.d1, { since: 0, captures: [], items: [{ ...item, title: 'mine', provisional: false, updatedAt: at(10).toISOString() }], settings: null }, at(10));
    expect((await live())[0]!.title).toBe('mine');
  });
});

describe('failures, retries and the daily cap', () => {
  it('keeps the provisional item and retries with growing pauses', async () => {
    const { capture, item } = await captureText('over 10 minuten thee');
    answer = () => {
      throw new Error('Anthropic API 529: overloaded');
    };
    expect(await sortCapture(deps(4), capture.id, 1000)).toBe('failed');
    expect(captureRow(capture.id)).toMatchObject({ sort_status: 'pending', sort_attempts: 1, sort_next_at: at(5).toISOString(), sort_error: 'Anthropic API 529: overloaded' });
    expect((await live())[0]).toMatchObject({ id: item.id, provisional: true, remindAt: item.remindAt });

    expect(await sortCapture(deps(4), capture.id, 1000)).toBe('busy'); // too soon
    expect(await sortCapture(deps(5), capture.id, 1000)).toBe('failed');
    expect(captureRow(capture.id)).toMatchObject({ sort_attempts: 2, sort_next_at: at(7).toISOString() });

    answer = () => out({ title: 'thee' });
    expect(await sortCapture(deps(7), capture.id, 1000)).toBe('sorted');
    expect((await live())[0]).toMatchObject({ title: 'Thee', provisional: false });
  });

  it('treats invalid model output as a failure', async () => {
    const { capture } = await captureText('iets');
    answer = () => ({ items: [{ title: 'x', list: 'inbox' }] });
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('failed');
    expect(String(captureRow(capture.id).sort_error)).toContain('list');
    expect((await live())[0]!.provisional).toBe(true);
  });

  it('gives up after the last attempt and leaves the item as it was', async () => {
    const { capture } = await captureText('iets');
    answer = () => {
      throw new Error('down');
    };
    let now = at(4);
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      expect(await sortCapture({ ...deps(), now }, capture.id, 1000)).toBe('failed');
      now = new Date(now.getTime() + 7 * 3_600_000);
    }
    expect(captureRow(capture.id)).toMatchObject({ sort_status: 'failed', sort_attempts: MAX_ATTEMPTS });
    expect(await sortCapture({ ...deps(), now }, capture.id, 1000)).toBe('busy');
    expect(calls).toHaveLength(MAX_ATTEMPTS);
  });

  it.each([
    'Anthropic API 401: {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    'Anthropic API 400: {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
  ])('a refused account uses up no attempts: sorted once it works again (%s)', async (refusal) => {
    const first = await captureText('iets');
    const second = await captureText('nog iets');
    answer = () => {
      throw new Error(refusal);
    };
    let now = at(4);
    for (let i = 0; i < MAX_ATTEMPTS * 3; i++) {
      // One question to find out, not one for each capture that waits.
      const before = calls.length;
      expect(await sortPending({ ...deps(), now }, 10, 1000)).toMatchObject({ refused: 1, failed: 0 });
      expect(calls).toHaveLength(before + 1);
      now = new Date(now.getTime() + 11 * 60_000);
    }
    expect(captureRow(first.capture.id)).toMatchObject({ sort_status: 'pending', sort_attempts: 0 });
    expect(db.raw.prepare('SELECT calls FROM llm_usage').all()).toEqual([{ calls: 0 }]);
    answer = () => out({ title: 'iets' });
    expect(await sortPending({ ...deps(), now }, 10, 1000)).toMatchObject({ sorted: 2 });
    expect(captureRow(second.capture.id)).toMatchObject({ sort_status: 'sorted' });
  });

  it('retries a capture whose run died half-way, once the lease is over', async () => {
    const { capture } = await captureText('iets');
    db.raw.prepare("UPDATE captures SET sort_status = 'sorting', sort_attempts = 1, sort_next_at = ? WHERE id = ?").run(at(6).toISOString(), capture.id);
    expect(await sortCapture(deps(5), capture.id, 1000)).toBe('busy');
    expect(await sortCapture(deps(6), capture.id, 1000)).toBe('sorted');
  });

  it('two runs at once sort a capture only once', async () => {
    const { capture } = await captureText('g melk');
    answer = () => out(groc('milk', 'melk'));
    const results = await Promise.all([sortCapture(deps(), capture.id, 1000), sortCapture(deps(), capture.id, 1000)]);
    expect(results.sort()).toEqual(['busy', 'sorted']);
    expect(calls).toHaveLength(1);
  });

  it('stops calling the model at the daily cap and picks up again the next day', async () => {
    const capped = { ...S, llm: { ...S.llm, dailyCap: 2 } };
    const made = [await captureText('a'), await captureText('b'), await captureText('c')];
    const tally = await sortPending({ ...deps(4, capped) }, 10, 1000);
    expect(tally).toMatchObject({ sorted: 2, capped: 1 });
    expect(calls).toHaveLength(2);
    expect(captureRow(made[2]!.capture.id)).toMatchObject({ sort_status: 'pending', sort_attempts: 0, sort_error: 'daily cap reached' });
    expect(db.raw.prepare('SELECT day, calls FROM llm_usage').all()).toEqual([{ day: '2026-11-26', calls: 2 }]);

    const tomorrow: SortDeps = { ...deps(4, capped), now: new Date('2026-11-27T08:00:00.000Z') };
    expect(await sortPending(tomorrow, 10, 1000)).toMatchObject({ sorted: 1 });
  });

  it('the cron sorts waiting captures oldest first, a few per run', async () => {
    await captureText('eerste', 1);
    await captureText('tweede', 2);
    await captureText('derde', 3);
    answer = (input) => out({ title: input.text });
    expect(await sortPending(deps(), 2, 1000)).toMatchObject({ sorted: 2 });
    expect(calls.map((c) => c.text)).toEqual(['eerste', 'tweede']);
  });
});

describe('spending', () => {
  it('records the tokens of every call, per local day, and reports the cost', async () => {
    await captureText('a', 1);
    await captureText('b', 2);
    await sortPending(deps(4), 10, 1000);
    const late = await captureText('c', 3);
    // 23:30 UTC on the 26th is already the 27th in Amsterdam.
    await sortCapture({ ...deps(), now: new Date('2026-11-26T23:30:00.000Z') }, late.capture.id, 1000);

    const report = await usageReport(db.d1, S, new Date('2026-11-27T09:00:00.000Z'));
    expect(report.today).toMatchObject({ calls: 1, inputTokens: 2000, outputTokens: 100 });
    expect(report.month).toMatchObject({ calls: 3, inputTokens: 6000, outputTokens: 300 });
    expect(report.allTime.costUsd).toBeCloseTo((6000 * 0.1 + 300 * 0.5) / 1_000_000);
    expect(report.days.map((d) => [d.day, d.calls])).toEqual([
      ['2026-11-27', 1],
      ['2026-11-26', 2],
    ]);
    expect(report.dailyCap).toBe(300);
    expect(report.since).toBe('2026-11-26');
  });

  it('counts tokens even when the answer was unusable', async () => {
    const { capture } = await captureText('iets');
    answer = () => ({ items: 'nonsense' });
    expect(await sortCapture(deps(), capture.id, 1000)).toBe('failed');
    expect((await usageReport(db.d1, S, at(5))).today).toMatchObject({ calls: 1, inputTokens: 2000, outputTokens: 100 });
  });

  it('is empty before the first call', async () => {
    const report = await usageReport(db.d1, S, at(5));
    expect(report.allTime).toMatchObject({ calls: 0, costUsd: 0 });
    expect(report.days).toEqual([]);
    expect(report.since).toBeNull();
  });
});

describe('sorting inside the sync request', () => {
  const env = (extra: Partial<Env> = {}): Env => ({ DB: db.d1, ALLOWED_ORIGINS: 'https://jessezwienenberg.github.io', APP_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-test', ...extra });
  const post = (body: unknown, e = env()) =>
    worker.fetch(new Request('https://w.example/v1/sync', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) }), e);
  const anthropic = (input: unknown) =>
    new Response(
      JSON.stringify({
        content: [{ type: 'tool_use', id: 't', name: 'file_items', input }],
        usage: { input_tokens: 310, output_tokens: 95, cache_creation_input_tokens: 0, cache_read_input_tokens: 2400 },
      }),
      { status: 200 },
    );

  afterEach(() => vi.unstubAllGlobals());

  it('returns the sorted items in the same response', async () => {
    const seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
      return anthropic(out(groc('ketchup', 'ketchup')));
    });
    const made = createCapture('ketchup', 'typed', at(3), S, newId);
    const res = await post({ since: 0, captures: [made.capture], items: [made.item] });
    const body = (await res.json()) as SyncResponse;
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ id: made.item.id, title: 'Ketchup', list: 'groceries', provisional: false, grocery: { canonicalName: 'ketchup', section: 'Food' } });
    expect(body.captures[0]).toMatchObject({ sortStatus: 'sorted', text: 'ketchup' });

    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(seen[0]!.headers['x-api-key']).toBe('sk-test');
    expect(seen[0]!.headers['anthropic-version']).toBe('2023-06-01');
    expect(seen[0]!.body.model).toBe('claude-haiku-5-5');

    // The API's own token counts end up in the spending overview.
    const usage = await worker.fetch(new Request('https://w.example/v1/usage', { headers: { authorization: 'Bearer tok' } }), env());
    const report = (await usage.json()) as { allTime: { calls: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; costUsd: number } };
    expect(report.allTime).toMatchObject({ calls: 1, inputTokens: 310, outputTokens: 95, cacheReadTokens: 2400 });
    expect(report.allTime.costUsd).toBeCloseTo((310 * 0.1 + 95 * 0.5 + 2400 * 0.01) / 1_000_000);
    expect((await worker.fetch(new Request('https://w.example/v1/usage'), env())).status).toBe(401);
  });

  it('answers with the provisional item when the model fails, and never loses the capture', async () => {
    vi.stubGlobal('fetch', async () => new Response('overloaded', { status: 529 }));
    const made = createCapture('over 10 minuten oven uit', 'typed', at(3), S, newId);
    const res = await post({ since: 0, captures: [made.capture], items: [made.item] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SyncResponse;
    expect(body.items[0]).toMatchObject({ id: made.item.id, provisional: true, remindAt: made.item.remindAt });
    expect(captureRow(made.capture.id).sort_status).toBe('pending');
  });

  it('does not call the model when sorting is switched off or no key is set', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const a = createCapture('een', 'typed', at(3), S, newId);
    await post({ since: 0, captures: [a.capture], items: [a.item], settings: { value: { ...S, llm: { enabled: false, dailyCap: 300 } }, updatedAt: at(3).toISOString() } });
    const b = createCapture('twee', 'typed', at(3), S, newId);
    await post({ since: 0, captures: [b.capture], items: [b.item] }, env({ ANTHROPIC_API_KEY: undefined }));
    expect(spy).not.toHaveBeenCalled();
  });

  it('never exposes the API key', async () => {
    vi.stubGlobal('fetch', async () => anthropic(out({ title: 'x' })));
    const made = createCapture('iets', 'typed', at(3), S, newId);
    const text = await (await post({ since: 0, captures: [made.capture], items: [made.item] })).text();
    expect(text).not.toContain('sk-test');
  });
});
