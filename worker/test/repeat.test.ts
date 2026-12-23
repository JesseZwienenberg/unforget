// Repeating reminders, minute by minute, as the cron runs them.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { shouldFade } from '../../shared/src/fading';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { parseSyncRequest } from '../../shared/src/validate';
import { applyAction } from '../src/actions';
import { saveSubscription, type Sender } from '../src/push';
import { deliverDueReminders, deliverNags } from '../src/reminders';
import { moveRepeats } from '../src/repeats';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const S = DEFAULT_SETTINGS;
/** A day in December 2026 and a local (winter) time. */
const at = (day: number, clock: string) => new Date(`2026-12-${day}T${clock}:00.000+01:00`);
const iso = (day: number, clock: string) => at(day, clock).toISOString();
const local = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(8, 16).replace('T', ' ');

let db: TestD1;
let sent: string[];
const send: Sender = async (sub) => ({ endpoint: sub.endpoint, ok: true, status: 201, gone: false, error: null });

async function run(from: Date, to: Date) {
  for (let t = from.getTime(); t <= to.getTime(); t += 60_000) {
    const now = new Date(t);
    const noting: Sender = async (...args) => (sent.push(local(now)), send(...args));
    await moveRepeats(db.d1, S, now);
    await deliverDueReminders(db.d1, noting, now, S);
    await deliverNags(db.d1, noting, now, S);
  }
}
async function add(patch: Partial<Item> = {}): Promise<Item> {
  const { capture, item } = createCapture('p pillen innemen', 'typed', at(22, '12:00'), S, newId);
  const full = { ...item, provisional: false, remindAt: iso(23, '08:00'), repeat: 'daily@08:00', ...patch };
  await sync(db.d1, { since: 0, captures: [capture], items: [full], settings: null }, at(22, '12:00'));
  return full;
}
const get = async (id: string) => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(22, '12:00'))).items.find((i) => i.id === id)!;
const save = (item: Item, when: Date) => sync(db.d1, { since: 0, captures: [], items: [{ ...item, updatedAt: when.toISOString(), touchedAt: when.toISOString() }], settings: null }, when);

beforeEach(async () => {
  db = createTestD1();
  sent = [];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await saveSubscription(db.d1, { endpoint: 'https://push.example/phone', p256dh: 'p', auth: 'a' }, null, at(22, '12:00'));
});

describe('repeating reminders', () => {
  it('Done moves it to tomorrow, where it goes off again', async () => {
    const item = await add();
    await run(at(23, '07:58'), at(23, '08:02'));
    const done = await applyAction(db.d1, item.id, 'done', at(23, '08:03'), S);
    expect(done).toMatchObject({ ok: true, item: { status: 'open', remindAt: iso(24, '08:00'), lastDoneAt: iso(23, '08:03'), notifiedAt: null } });
    await run(at(23, '08:04'), at(24, '08:05'));
    expect(sent).toEqual(['23 08:00', '24 08:00']);
  });

  it('Done pressed again (the answer got lost) does not skip tomorrow', async () => {
    const item = await add();
    await run(at(23, '07:58'), at(23, '08:02'));
    await applyAction(db.d1, item.id, 'done', at(23, '08:03'), S);
    await applyAction(db.d1, item.id, 'done', at(23, '08:04'), S);
    expect(await get(item.id)).toMatchObject({ remindAt: iso(24, '08:00'), lastDoneAt: iso(23, '08:03') });
  });

  it('never ticked off: it still comes every day, as one item', async () => {
    const item = await add();
    await run(at(23, '07:58'), at(25, '08:05'));
    expect(sent).toEqual(['23 08:00', '24 08:00', '25 08:00']);
    expect(await get(item.id)).toMatchObject({ remindAt: iso(25, '08:00'), status: 'open' });
    expect((await get(item.id)).lastDoneAt).toBeUndefined();
  });

  it('with Keep reminding: every 10 minutes until Done, then silent until tomorrow', async () => {
    const item = await add({ nag: true });
    await run(at(23, '07:55'), at(23, '08:21'));
    await applyAction(db.d1, item.id, 'done', at(23, '08:22'), S);
    await run(at(23, '08:22'), at(24, '08:12'));
    expect(sent).toEqual(['23 08:00', '23 08:10', '23 08:20', '24 08:00', '24 08:10']);
  });

  it('a snooze shifts only today', async () => {
    const item = await add();
    await run(at(23, '07:58'), at(23, '08:02'));
    await applyAction(db.d1, item.id, 'snooze:1h', at(23, '08:05'), S);
    await run(at(23, '08:06'), at(23, '09:10'));
    await applyAction(db.d1, item.id, 'done', at(23, '09:11'), S);
    await run(at(23, '09:12'), at(24, '08:05'));
    expect(sent).toEqual(['23 08:00', '23 09:05', '24 08:00']);
  });

  it('an app from before Repeat marks it done: it goes to its next time', async () => {
    const item = await add();
    await run(at(23, '07:58'), at(23, '08:02'));
    const { repeat: _repeat, ...old } = item;
    await save({ ...old, status: 'done' }, at(23, '08:05'));
    await run(at(23, '08:06'), at(24, '08:05'));
    expect(sent).toEqual(['23 08:00', '24 08:00']);
    expect(await get(item.id)).toMatchObject({ status: 'open', repeat: 'daily@08:00', lastDoneAt: iso(23, '08:05') });
  });

  it('deleted, archived or no longer repeating: it stops', async () => {
    const [a, b, c] = [await add(), await add(), await add()];
    await save({ ...a, deletedAt: iso(22, '13:00') }, at(22, '13:00'));
    await save({ ...b, status: 'archived' }, at(22, '13:00'));
    await save({ ...c, repeat: null, status: 'done' }, at(22, '13:00'));
    await run(at(23, '07:58'), at(23, '08:05'));
    expect(sent).toEqual([]);
  });

  it('never fades', async () => {
    const item = await add();
    expect(shouldFade(item, new Date('2027-03-01T00:00:00Z'), S)).toBe(false);
    expect(shouldFade({ ...item, repeat: null }, new Date('2027-03-01T00:00:00Z'), S)).toBe(true);
  });

  it('an older app that leaves the rule out keeps it; null takes it off', async () => {
    const item = await add({ lastDoneAt: iso(22, '08:00') });
    const { repeat: _repeat, lastDoneAt: _done, ...old } = item;
    await save({ ...old, title: 'Pillen' }, at(22, '13:00'));
    expect(await get(item.id)).toMatchObject({ title: 'Pillen', repeat: 'daily@08:00', lastDoneAt: iso(22, '08:00') });
    await save({ ...item, repeat: null }, at(22, '14:00'));
    expect((await get(item.id)).repeat).toBeUndefined();
  });

  it('a rule it does not know is no rule, and never blocks a sync', () => {
    const { item } = createCapture('p x', 'typed', at(22, '12:00'), S, newId);
    const read = (repeat: unknown) => parseSyncRequest({ since: 0, items: [{ ...item, repeat }] }, at(22, '12:00'));
    expect(read('daily@08:00')).toMatchObject({ ok: true, value: { items: [{ repeat: 'daily@08:00' }] } });
    for (const bad of ['yearly:1@08:00', 7, null]) expect(read(bad)).toMatchObject({ ok: true, value: { items: [{ repeat: null }] } });
  });
});
