// Keep reminding: a reminder that comes back until it is ticked off.
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '../../shared/src/capture';
import { shouldFade } from '../../shared/src/fading';
import type { PushPayload } from '../../shared/src/notify';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { snoozeAll } from '../../shared/src/snooze';
import { lateItems, todayView } from '../../shared/src/today';
import type { Item } from '../../shared/src/types';
import { parseSyncRequest } from '../../shared/src/validate';
import { applyAction } from '../src/actions';
import { saveSubscription, type Sender } from '../src/push';
import { deliverDueReminders, deliverNags } from '../src/reminders';
import { sync } from '../src/sync';
import { createTestD1, type TestD1 } from './d1';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
/** Minutes after 14:00 local time. */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 13, minute));
const iso = (minute: number) => at(minute).toISOString();
const S = DEFAULT_SETTINGS;

let db: TestD1;
let sent: { at: number; payload: PushPayload; ttl: number }[];
let ok: boolean;

async function minute(m: number) {
  const send: Sender = async (sub, payload, ttl) => {
    if (ok) sent.push({ at: m, payload, ttl });
    return { endpoint: sub.endpoint, ok, status: ok ? 201 : 503, gone: false, error: ok ? null : '503' };
  };
  await deliverDueReminders(db.d1, send, at(m), S);
  return deliverNags(db.d1, send, at(m), S);
}
async function minutes(from: number, to: number) {
  for (let m = from; m <= to; m++) await minute(m);
}
async function add(patch: Partial<Item> = {}): Promise<Item> {
  const { capture, item } = createCapture('p pillen innemen', 'typed', at(0), S, newId);
  const full = { ...item, provisional: false, remindAt: iso(5), nag: true, ...patch };
  await sync(db.d1, { since: 0, captures: [capture], items: [full], settings: null }, at(0));
  return full;
}
const get = async (id: string) => (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(0))).items.find((i) => i.id === id)!;
const save = (item: Item, m: number) => sync(db.d1, { since: 0, captures: [], items: [{ ...item, updatedAt: iso(m) }], settings: null }, at(m));

beforeEach(async () => {
  db = createTestD1();
  sent = [];
  ok = true;
  await saveSubscription(db.d1, { endpoint: 'https://push.example/phone', p256dh: 'p', auth: 'a' }, null, at(0));
});

describe('Keep reminding', () => {
  it('comes back every 10 minutes, replacing the one before', async () => {
    const item = await add();
    await minutes(0, 36);
    expect(sent.map((s) => s.at)).toEqual([5, 15, 25, 35]);
    expect(new Set(sent.map((s) => s.payload.tag))).toEqual(new Set([`item-${item.id}`]));
    expect(sent[1]!.payload.body).toBe('Still open · since 14:05 · Personal');
    expect(sent.map((s) => s.ttl)).toEqual([12 * 3600, 600, 600, 600]);
  });

  it('an ordinary reminder is still sent once', async () => {
    await add({ nag: false });
    await minutes(0, 40);
    expect(sent).toHaveLength(1);
  });

  it('stops at Done', async () => {
    const item = await add();
    await minutes(0, 16);
    await applyAction(db.d1, item.id, 'done', at(17), S);
    await minutes(17, 60);
    expect(sent.map((s) => s.at)).toEqual([5, 15]);
  });

  it('a snooze pauses it until its new time, and then it goes on', async () => {
    const item = await add();
    await minutes(0, 8);
    await applyAction(db.d1, item.id, 'snooze:1h', at(8), S);
    await minutes(9, 90);
    expect(sent.map((s) => s.at)).toEqual([5, 68, 78, 88]);
  });

  it('goes straight on through "Snooze all", which puts off the others', async () => {
    const pills = await add();
    const other = await add({ nag: false });
    await minutes(0, 30);
    const items = (await sync(db.d1, { since: 0, captures: [], items: [], settings: null }, at(30))).items;
    const moved = snoozeAll(lateItems(todayView(items, at(30), S.timeZone), at(30)), at(150), at(30), S); // two hours
    for (const change of moved) await save({ ...items.find((i) => i.id === change.id)!, ...change }, 30);
    await minutes(31, 160);
    const times = (id: string) => sent.filter((s) => s.payload.itemId === id).map((s) => s.at);
    expect(times(pills.id)).toEqual([5, 15, 25, 35, 45, 55, 65, 75, 85, 95, 105, 115, 125, 135, 145, 155]);
    expect(times(other.id)).toEqual([5, 150]);
  });

  it('can be turned on after the reminder went off, and off again', async () => {
    const item = await add({ nag: false });
    await minutes(0, 30);
    await save({ ...item, nag: true }, 30);
    await minutes(31, 45);
    expect(sent.map((s) => s.at)).toEqual([5, 31, 41]);
    await save({ ...item, nag: false }, 46);
    await minutes(46, 70);
    expect(sent).toHaveLength(3);
  });

  it('two overlapping runs send it once', async () => {
    await add();
    await minutes(0, 14);
    await Promise.all([minute(15), minute(15)]);
    expect(sent.map((s) => s.at)).toEqual([5, 15]);
  });

  it('tries again the next minute when it could not be sent', async () => {
    await add();
    await minutes(0, 14);
    ok = false;
    await minutes(15, 17);
    ok = true;
    await minutes(18, 28);
    expect(sent.map((s) => s.at)).toEqual([5, 18, 28]);
  });

  it('is silent at night and goes on at 07:00', async () => {
    await add({ remindAt: iso(8 * 60 + 45) }); // 22:45
    await minutes(8 * 60 + 40, 17 * 60 + 5);
    expect(sent.map((s) => s.at)).toEqual([8 * 60 + 45, 8 * 60 + 55, 17 * 60]);
  });

  it('many at once: a few each minute, and each still comes back', async () => {
    for (let i = 0; i < 12; i++) await add();
    await minutes(0, 20);
    expect(sent).toHaveLength(24);
  });

  it('never fades while it keeps reminding', () => {
    const { item } = createCapture('p pillen', 'typed', at(0), S, newId);
    const late = new Date(at(0).getTime() + 30 * 86_400_000);
    expect(shouldFade({ ...item, remindAt: iso(5) }, late, S)).toBe(true);
    expect(shouldFade({ ...item, remindAt: iso(5), nag: true }, late, S)).toBe(false);
  });
});

describe('the switch in a sync', () => {
  it('reaches the other devices, and an older app that leaves it out keeps it', async () => {
    const item = await add();
    expect((await get(item.id)).nag).toBe(true);
    const { nag: _nag, ...old } = item;
    await save({ ...old, title: 'Pillen' }, 1);
    expect(await get(item.id)).toMatchObject({ title: 'Pillen', nag: true });
    await save({ ...item, nag: false }, 2);
    expect((await get(item.id)).nag).toBeUndefined();
  });

  it('is checked', async () => {
    const { item } = createCapture('p x', 'typed', at(0), S, newId);
    expect(parseSyncRequest({ since: 0, items: [{ ...item, nag: true }] }, at(0))).toMatchObject({ ok: true, value: { items: [{ nag: true }] } });
    expect(parseSyncRequest({ since: 0, items: [{ ...item, nag: 'yes' }] }, at(0))).toMatchObject({ ok: false });
  });
});
