import { describe, expect, it } from 'vitest';
import { againText, doneRepeating, formatRepeat, missedTo, nextTime, parseRepeat, repeatText, timeFrom } from '../src/repeat';

const TZ = 'Europe/Amsterdam';
const d = (iso: string) => new Date(iso);
const next = (rule: string, after: string) => nextTime(parseRepeat(rule)!, d(after), TZ).toISOString();

describe('the rule', () => {
  it('reads what it writes', () => {
    for (const rule of ['daily@08:00', 'weekly:2@20:00', 'weekly:1,3,5@07:45', 'monthly:31@09:00']) expect(formatRepeat(parseRepeat(rule)!)).toBe(rule);
    expect(formatRepeat({ every: 'week', days: [7, 6, 5, 4, 3, 2, 1], clock: '08:00' })).toBe('daily@08:00');
    expect(formatRepeat({ every: 'week', days: [5, 1, 5], clock: '08:00' })).toBe('weekly:1,5@08:00');
  });
  it('refuses anything else', () => {
    for (const rule of [null, undefined, '', 'daily', 'daily@24:00', 'daily@8:00', 'weekly:@08:00', 'weekly:8@08:00', 'monthly:0@08:00', 'monthly:32@08:00', 'yearly@08:00']) expect(parseRepeat(rule)).toBeNull();
  });
  it('says it in words', () => {
    expect(['daily@08:00', 'weekly:2@20:00', 'weekly:1,5@20:00', 'weekly:1,2,3,4,5@08:00', 'monthly:1@09:00', null].map(repeatText)).toEqual(['every day', 'every Tue', 'every Mon, Fri', 'every weekday', 'every month', null]);
  });
});

describe('the next time', () => {
  it('is strictly after the moment', () => {
    expect(next('daily@08:00', '2026-12-23T06:59:00.000Z')).toBe('2026-12-23T07:00:00.000Z');
    expect(next('daily@08:00', '2026-12-23T07:00:00.000Z')).toBe('2026-12-24T07:00:00.000Z');
    expect(timeFrom(parseRepeat('daily@08:00')!, d('2026-12-23T07:00:00.000Z'), TZ).toISOString()).toBe('2026-12-23T07:00:00.000Z');
  });
  it('weekly: on the days picked (23 Dec 2026 is a Wednesday)', () => {
    expect(next('weekly:2@20:00', '2026-12-23T12:00:00.000Z')).toBe('2026-12-29T19:00:00.000Z');
    expect(next('weekly:1,3@20:00', '2026-12-23T12:00:00.000Z')).toBe('2026-12-23T19:00:00.000Z');
    expect(next('weekly:7@20:00', '2026-12-23T12:00:00.000Z')).toBe('2026-12-27T19:00:00.000Z');
  });
  it('monthly: the 31st is the last day of a shorter month, and comes back to the 31st', () => {
    expect(next('monthly:31@09:00', '2027-01-31T08:00:00.000Z')).toBe('2027-02-28T08:00:00.000Z');
    expect(next('monthly:31@09:00', '2027-02-28T08:00:00.000Z')).toBe('2027-03-31T07:00:00.000Z');
    expect(next('monthly:15@09:00', '2026-12-15T08:00:00.000Z')).toBe('2027-01-15T08:00:00.000Z');
    expect(next('monthly:29@09:00', '2028-02-01T08:00:00.000Z')).toBe('2028-02-29T08:00:00.000Z');
  });
  it('08:00 stays 08:00 through both daylight-saving switches', () => {
    expect(next('daily@08:00', '2027-03-27T07:00:00.000Z')).toBe('2027-03-28T06:00:00.000Z');
    expect(next('daily@08:00', '2026-10-24T06:00:00.000Z')).toBe('2026-10-25T07:00:00.000Z');
  });
  it('a time that does not exist or exists twice comes once that day', () => {
    expect(next('daily@02:30', '2027-03-27T12:00:00.000Z')).toBe('2027-03-28T01:30:00.000Z'); // shown as 03:30
    expect(next('daily@02:30', '2027-03-28T01:30:00.000Z')).toBe('2027-03-29T00:30:00.000Z');
    expect(next('daily@02:30', '2026-10-25T00:30:00.000Z')).toBe('2026-10-26T01:30:00.000Z');
  });
});

describe('ticking off', () => {
  // Every day at 08:00 (07:00 UTC in December).
  const item = (remindAt: string, lastDoneAt: string | null = null, repeat = 'daily@08:00') => ({ repeat, remindAt, lastDoneAt, notifiedAt: null });
  const tick = (i: Parameters<typeof doneRepeating>[0], now: string) => doneRepeating(i, d(now), TZ)!;
  const T23 = '2026-12-23T07:00:00.000Z';
  const T24 = '2026-12-24T07:00:00.000Z';
  const T25 = '2026-12-25T07:00:00.000Z';

  it('goes to tomorrow and remembers when', () => {
    expect(tick(item(T23), '2026-12-23T07:05:00.000Z')).toEqual({ remindAt: T24, lastDoneAt: '2026-12-23T07:05:00.000Z', notifiedAt: null });
  });
  it('an item that does not repeat is not ours', () => {
    expect(doneRepeating({ repeat: null, remindAt: T23, lastDoneAt: null, notifiedAt: null }, d(T23), TZ)).toBeNull();
  });
  it('ticked twice, tomorrow is not skipped and the first time stays', () => {
    const once = tick(item(T23), '2026-12-23T07:05:00.000Z');
    expect(tick({ ...item(once.remindAt!), ...once }, '2026-12-23T07:06:00.000Z')).toEqual(once);
    expect(tick({ ...item(once.remindAt!), ...once }, '2026-12-23T21:00:00.000Z')).toEqual(once);
  });
  it('early: ticked at 07:50 it does not come at 08:00, and twice is still once', () => {
    const early = tick(item(T24, '2026-12-23T07:05:00.000Z'), '2026-12-24T06:50:00.000Z');
    expect(early).toMatchObject({ remindAt: T25, lastDoneAt: '2026-12-24T06:50:00.000Z' });
    expect(tick({ ...item(T25), ...early }, '2026-12-24T06:51:00.000Z')).toEqual(early);
  });
  it('the evening before is not early: tomorrow still comes', () => {
    expect(tick(item(T24), '2026-12-23T20:00:00.000Z').remindAt).toBe(T24);
  });
  it('snoozed to 09:00 or to tonight: tomorrow is at 08:00 again', () => {
    expect(tick(item('2026-12-23T08:00:00.000Z'), '2026-12-23T07:30:00.000Z').remindAt).toBe(T24);
    expect(tick(item('2026-12-23T19:00:00.000Z'), '2026-12-23T19:05:00.000Z').remindAt).toBe(T24);
  });
  it('snoozed for a day and then done tonight: tomorrow still comes', () => {
    expect(tick(item(T24, '2026-12-22T07:05:00.000Z'), '2026-12-23T18:00:00.000Z').remindAt).toBe(T24);
  });
  it('yesterday 22:00, done after midnight, pressed twice: tonight still comes', () => {
    const once = tick(item('2026-12-22T21:00:00.000Z', null, 'daily@22:00'), '2026-12-22T23:10:00.000Z');
    expect(once.remindAt).toBe(T23.replace('07:00', '21:00'));
    expect(tick({ ...item(''), repeat: 'daily@22:00', ...once }, '2026-12-22T23:11:00.000Z')).toEqual(once);
  });
  it('the bins: done on Tuesday afternoon, silent that evening', () => {
    expect(tick(item('2026-12-29T19:00:00.000Z', null, 'weekly:2@20:00'), '2026-12-29T13:00:00.000Z').remindAt).toBe('2027-01-05T19:00:00.000Z');
  });
});

describe('missed', () => {
  const to = (remindAt: string, now: string, rule = 'daily@08:00') => missedTo(parseRepeat(rule)!, remindAt, d(now), TZ)?.toISOString() ?? null;
  it('moves when the next time comes, not before', () => {
    expect(to('2026-12-23T07:00:00.000Z', '2026-12-24T06:59:00.000Z')).toBeNull();
    expect(to('2026-12-23T07:00:00.000Z', '2026-12-24T07:00:00.000Z')).toBe('2026-12-24T07:00:00.000Z');
  });
  it('goes to the latest one after days or years without a run', () => {
    expect(to('2026-12-23T07:00:00.000Z', '2026-12-27T12:00:00.000Z')).toBe('2026-12-27T07:00:00.000Z');
    expect(to('2024-12-23T07:00:00.000Z', '2026-12-27T12:00:00.000Z')).toBe('2026-12-27T07:00:00.000Z');
  });
});

it('the line after saving says how it comes back', () => {
  expect(againText({ repeat: 'daily@08:00', nag: true })).toBe(' · every day · keeps reminding');
  expect(againText({})).toBe('');
});
