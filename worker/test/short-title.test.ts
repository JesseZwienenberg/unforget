// A short title typed by hand: stored as sent, kept when an older app says nothing
// about it, and while it is set the model is not asked for one.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { titlePending, type Titler } from '../src/headline/apply';
import type { HeadlineInput } from '../src/headline/prompt';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

const S = DEFAULT_SETTINGS;
const LONG = 'vragen of ze zin heeft om in het voorjaar een weekend naar Lissabon te gaan, misschien rond haar verjaardag';
const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 15, minute));
let n = 0;
let db: TestD1;
let calls: HeadlineInput[];

const titler: Titler = async (input) => {
  calls.push(input);
  return { output: { title: 'Weekend in Lissabon' }, tokens: { inputTokens: 400, outputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0 } };
};
const titles = (minute: number) => titlePending({ db: db.d1, titler, settings: S, now: at(minute) }, 5, 1000);

async function put(text: string): Promise<Item> {
  const made = createCapture(text, 'typed', at(1), S, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, []);
  await sync(db.d1, { since: 0, captures: [made.capture], items: [made.item], settings: null }, at(1));
  return made.item;
}
const send = (item: Item, minute: number) => sync(db.d1, { since: 0, captures: [], items: [{ ...item, updatedAt: at(minute).toISOString() }], settings: null }, at(minute));
const find = async (id: string) => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(50))).items.find((i) => i.id === id)!;

beforeEach(() => {
  db = createTestD1();
  calls = [];
});

describe('a short title typed by hand', () => {
  it('is stored and sent to every device; an older app that leaves it out keeps it; null clears it', async () => {
    const t = await put(`t Annika: ${LONG}`);
    await send({ ...t, shortTitle: 'Lissabon-plan' }, 2);
    expect(await find(t.id)).toMatchObject({ shortTitle: 'Lissabon-plan' });

    const { shortTitle: _gone, ...older } = { ...t, status: 'done' as const };
    await send(older as Item, 3);
    expect(await find(t.id)).toMatchObject({ status: 'done', shortTitle: 'Lissabon-plan' });

    await send({ ...t, shortTitle: null }, 4);
    expect(await find(t.id)).not.toHaveProperty('shortTitle');
  });

  it('while it is set, the model is not asked for a title; cleared, it is', async () => {
    const t = await put(`t Annika: ${LONG}`);
    await send({ ...t, shortTitle: 'Lissabon-plan' }, 2);
    await titles(5);
    expect(calls).toHaveLength(0);

    await send({ ...t, shortTitle: null }, 6);
    await titles(7);
    expect(calls).toHaveLength(1);
    expect(await find(t.id)).toMatchObject({ headline: 'Weekend in Lissabon' });
  });

  it('survives a new text, which only replaces the model\'s title', async () => {
    const t = await put(`t Annika: ${LONG}`);
    await titles(2);
    await send({ ...t, shortTitle: 'Lissabon-plan' }, 3);
    await send({ ...t, title: `${LONG}, of anders in de zomer`, shortTitle: 'Lissabon-plan' }, 4);
    const after = await find(t.id);
    expect(after).toMatchObject({ shortTitle: 'Lissabon-plan' });
    expect(after).not.toHaveProperty('headline');
  });
});
