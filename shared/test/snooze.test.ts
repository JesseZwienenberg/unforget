import { describe, expect, it } from 'vitest';
import { isLate, reminderPayload } from '../src/notify';
import { DEFAULT_SETTINGS, withDefaults } from '../src/settings';
import { createCapture } from '../src/capture';
import { actionLabel, ASK_PLACEHOLDER, atLocalTime, laterMoment, resolveSnooze, snoozeAll, snoozeAllWhen, snoozeLabel, snoozeOptions, type SnoozedItem } from '../src/snooze';
import { formatWhen, localClock } from '../src/time';
import { lateItems, todayView } from '../src/today';
import type { Item } from '../src/types';

const S = DEFAULT_SETTINGS; // Europe/Amsterdam, morning 07:45, evening 20:00
const at = (iso: string) => new Date(iso);
const snooze = (preset: string, now: string) => resolveSnooze(preset, at(now), S)?.toISOString() ?? null;

describe('vague times map to the settings', () => {
  it('uses the configured clock times in the configured zone', () => {
    expect(atLocalTime('2026-11-27', S.vagueTimes.morning, S.timeZone).toISOString()).toBe('2026-11-27T06:45:00.000Z');
    expect(atLocalTime('2026-07-01', S.vagueTimes.morning, S.timeZone).toISOString()).toBe('2026-07-01T05:45:00.000Z');
    expect(atLocalTime('2026-11-27', S.vagueTimes.afternoon, S.timeZone).toISOString()).toBe('2026-11-27T12:00:00.000Z');
    expect(atLocalTime('2026-11-27', S.vagueTimes.evening, S.timeZone).toISOString()).toBe('2026-11-27T19:00:00.000Z');
  });

  it('follows changed settings', () => {
    const mine = { ...S, timeZone: 'America/New_York', vagueTimes: { ...S.vagueTimes, morning: '06:30' } };
    expect(resolveSnooze('tomorrow-morning', at('2026-11-27T15:00:00Z'), mine)?.toISOString()).toBe('2026-11-28T11:30:00.000Z');
  });
});

describe('the Later button picks the moment', () => {
  // Amsterdam, winter time (UTC+1). 27 Nov 2026 is a Friday, 28 Nov a Saturday.
  const later = (list: 'work' | 'personal' | 'thoughts', now: string) => laterMoment(at(now), S, list).toISOString();

  it('Personal on a workday: this evening, after work', () => {
    expect(later('personal', '2026-11-27T09:40:00.000Z')).toBe('2026-11-27T19:00:00.000Z'); // 10:40 → 20:00
    expect(later('thoughts', '2026-11-27T05:00:00.000Z')).toBe('2026-11-27T19:00:00.000Z');
  });

  it('Personal late in the evening: tomorrow morning', () => {
    expect(later('personal', '2026-11-27T21:30:00.000Z')).toBe('2026-11-28T06:45:00.000Z'); // 22:30 → 07:45
  });

  it('a moment less than half an hour away is skipped', () => {
    expect(later('personal', '2026-11-27T18:29:00.000Z')).toBe('2026-11-27T19:00:00.000Z'); // 19:29 → 20:00
    expect(later('personal', '2026-11-27T18:31:00.000Z')).toBe('2026-11-28T06:45:00.000Z'); // 19:31 → tomorrow
  });

  it('Personal at the weekend: this afternoon, then this evening', () => {
    expect(later('personal', '2026-11-28T08:00:00.000Z')).toBe('2026-11-28T12:00:00.000Z'); // Sat 09:00 → 13:00
    expect(later('personal', '2026-11-28T13:00:00.000Z')).toBe('2026-11-28T19:00:00.000Z'); // Sat 14:00 → 20:00
  });

  it('Work: this afternoon on a workday, otherwise the next workday morning, never the weekend', () => {
    expect(later('work', '2026-11-26T08:00:00.000Z')).toBe('2026-11-26T12:00:00.000Z'); // Thu 09:00 → 13:00
    expect(later('work', '2026-11-26T14:00:00.000Z')).toBe('2026-11-27T06:45:00.000Z'); // Thu 15:00 → Fri 07:45
    expect(later('work', '2026-11-27T14:00:00.000Z')).toBe('2026-11-30T06:45:00.000Z'); // Fri 15:00 → Mon 07:45
    expect(later('work', '2026-11-28T09:00:00.000Z')).toBe('2026-11-30T06:45:00.000Z'); // Sat → Mon 07:45
  });

  it('follows the clock change: the evening after the switch to summer time', () => {
    // Sun 28 Mar 2027 02:00 → 03:00. Saturday 27 Mar 22:00 local (UTC+1) → Sunday 07:45 local (UTC+2).
    expect(later('personal', '2027-03-27T21:00:00.000Z')).toBe('2027-03-28T05:45:00.000Z');
    // Sun 25 Oct 2026 03:00 → 02:00. Saturday 24 Oct 22:00 local (UTC+2) → Sunday 07:45 local (UTC+1).
    expect(later('personal', '2026-10-24T20:00:00.000Z')).toBe('2026-10-25T06:45:00.000Z');
  });

  it('the button shows the moment and snoozes to exactly that moment', () => {
    const settings = withDefaults({ notificationButtons: ['done', 'snooze:later'] });
    expect(settings.notificationButtons).toEqual(['done', 'snooze:later']);
    const now = at('2026-11-27T09:40:00.000Z');
    const payload = reminderPayload({ id: 'x', title: 'Zorgverzekering vergelijken', list: 'personal', remindAt: '2026-11-27T09:40:00.000Z' }, now, settings);
    expect(payload.actions).toEqual([
      { action: 'done', title: 'Done' },
      { action: 'snooze:later@2026-11-27T19:00:00.000Z', title: 'Later · 20:00' },
    ]);
    const work = reminderPayload({ id: 'y', title: 'Offerte', list: 'work', remindAt: '2026-11-27T14:00:00.000Z' }, at('2026-11-27T14:00:00.000Z'), settings);
    expect(work.actions[1]).toEqual({ action: 'snooze:later@2026-11-30T06:45:00.000Z', title: 'Later · Mon 30 Nov 07:45' });
  });

  it('pressed in time it goes to the moment on the button; pressed after that moment it picks again', () => {
    const preset = 'later@2026-11-27T19:00:00.000Z';
    expect(resolveSnooze(preset, at('2026-11-27T12:00:00.000Z'), S)?.toISOString()).toBe('2026-11-27T19:00:00.000Z');
    expect(resolveSnooze(preset, at('2026-11-27T21:00:00.000Z'), S)?.toISOString()).toBe('2026-11-28T06:45:00.000Z');
    expect(resolveSnooze(preset, at('2026-11-27T21:00:00.000Z'), S, { list: 'work' })?.toISOString()).toBe('2026-11-30T06:45:00.000Z');
    expect(resolveSnooze('later', at('2026-11-27T09:40:00.000Z'), S)?.toISOString()).toBe('2026-11-27T19:00:00.000Z');
    expect(resolveSnooze('later@nonsense', at('2026-11-27T09:40:00.000Z'), S)?.toISOString()).toBe('2026-11-27T19:00:00.000Z');
  });

  it('has a name in Settings', () => {
    expect(actionLabel('snooze:later')).toBe('Later (picks the moment)');
  });
});

describe('the Later… button', () => {
  // Stored as 'snooze:ask', the name the Snooze… button had: that setting carries over.
  const settings = withDefaults({ notificationButtons: ['done', 'snooze:ask'] });
  const reminder = { id: 'x', title: 'Zorgverzekering vergelijken', list: 'personal' as const, remindAt: '2026-11-27T09:40:00.000Z' };

  it('can be picked in Settings, where it says what it does', () => {
    expect(settings.notificationButtons).toEqual(['done', 'snooze:ask']);
    // Through storage and the server, and read again there.
    expect(withDefaults(JSON.parse(JSON.stringify(settings))).notificationButtons).toEqual(['done', 'snooze:ask']);
    expect(actionLabel('snooze:ask')).toBe('Later… (you type when)');
  });

  it('goes out as a text field; the other buttons are plain buttons', () => {
    const now = at('2026-11-27T09:40:00.000Z');
    expect(reminderPayload(reminder, now, settings).actions).toStrictEqual([
      { action: 'done', title: 'Done' },
      { action: 'snooze:ask', title: 'Later…', type: 'text', placeholder: ASK_PLACEHOLDER },
    ]);
    const others = withDefaults({ notificationButtons: ['snooze:1d', 'snooze:later'] });
    expect(reminderPayload(reminder, now, others).actions.some((a) => 'type' in a || 'choices' in a)).toBe(false);
  });

  it('is a question and not a time', () => {
    expect(resolveSnooze('ask', at('2026-11-27T09:45:00.000Z'), S, reminder)).toBeNull();
    // So it is no option for the snooze sheet either.
    expect(withDefaults({ snoozePresets: ['1h', 'ask'], oneDayOffered: true }).snoozePresets).toEqual(['1h']);
  });
});

describe('resolveSnooze', () => {
  it('+1 hour counts from now and rounds to the minute', () => {
    expect(snooze('1h', '2026-11-27T12:46:20.000Z')).toBe('2026-11-27T13:46:00.000Z');
    expect(snooze('15m', '2026-11-27T12:46:40.000Z')).toBe('2026-11-27T13:02:00.000Z');
    expect(snooze('3h', '2026-11-27T12:00:00.000Z')).toBe('2026-11-27T15:00:00.000Z');
  });

  it('tonight is today at the evening time', () => {
    expect(snooze('tonight', '2026-11-27T12:46:00.000Z')).toBe('2026-11-27T19:00:00.000Z');
  });

  it('tonight after the evening time is tomorrow evening, never the past', () => {
    expect(snooze('tonight', '2026-11-27T19:00:00.000Z')).toBe('2026-11-28T19:00:00.000Z');
    expect(snooze('tonight', '2026-11-27T21:30:00.000Z')).toBe('2026-11-28T19:00:00.000Z');
  });

  it('tomorrow morning is tomorrow at the morning time, by the local date', () => {
    expect(snooze('tomorrow-morning', '2026-11-27T12:46:00.000Z')).toBe('2026-11-28T06:45:00.000Z');
    // 00:30 local on the 28th is still the 27th in UTC: "tomorrow" is the 29th.
    expect(snooze('tomorrow-morning', '2026-11-27T23:30:00.000Z')).toBe('2026-11-29T06:45:00.000Z');
  });

  it('is right across the spring clock change (07:45 stays 07:45)', () => {
    // Sat 28 Mar 2026 22:00 CET → Sun 29 Mar 07:45 CEST = 05:45Z
    expect(snooze('tomorrow-morning', '2026-03-28T21:00:00.000Z')).toBe('2026-03-29T05:45:00.000Z');
    // +1 hour across the gap is still exactly 60 minutes
    expect(snooze('1h', '2026-03-29T00:30:00.000Z')).toBe('2026-03-29T01:30:00.000Z');
  });

  it('is right across the autumn clock change', () => {
    // Sat 24 Oct 2026 22:00 CEST → Sun 25 Oct 07:45 CET = 06:45Z
    expect(snooze('tomorrow-morning', '2026-10-24T20:00:00.000Z')).toBe('2026-10-25T06:45:00.000Z');
    expect(snooze('tonight', '2026-10-25T08:00:00.000Z')).toBe('2026-10-25T19:00:00.000Z');
  });

  it('rejects unknown presets', () => {
    expect(snooze('someday', '2026-11-27T12:00:00.000Z')).toBeNull();
    expect(snooze('0m', '2026-11-27T12:00:00.000Z')).toBeNull();
    expect(snooze('0d', '2026-11-27T12:00:00.000Z')).toBeNull();
  });
});

describe('+1 day', () => {
  // Amsterdam, winter time (UTC+1): 18:00 local is 17:00Z. 26 Nov 2026 is a Thursday.
  const oneDay = (remindAt: string | null, now: string, preset = '1d') => resolveSnooze(preset, at(now), S, { remindAt })?.toISOString() ?? null;
  const THU_1800 = '2026-11-26T17:00:00.000Z';
  const FRI_1800 = '2026-11-27T17:00:00.000Z';
  const SAT_1800 = '2026-11-28T17:00:00.000Z';

  it("is tomorrow at the reminder's own time, however late it is pressed", () => {
    expect(oneDay(THU_1800, '2026-11-26T17:00:05.000Z')).toBe(FRI_1800);
    expect(oneDay(THU_1800, '2026-11-26T17:25:00.000Z')).toBe(FRI_1800);
    expect(oneDay(THU_1800, '2026-11-26T22:55:00.000Z')).toBe(FRI_1800); // 23:55
    // 09:00, pressed at 22:00: tomorrow morning, although that is only 11 hours away.
    expect(oneDay('2026-11-26T08:00:00.000Z', '2026-11-26T21:00:00.000Z')).toBe('2026-11-27T08:00:00.000Z');
  });

  it('counts from the day it is pressed when the reminder is older', () => {
    expect(oneDay(THU_1800, '2026-11-27T07:00:00.000Z')).toBe(SAT_1800); // Friday 08:00
    expect(oneDay('2026-11-20T17:00:00.000Z', '2026-11-26T20:00:00.000Z')).toBe(FRI_1800);
  });

  it('just after midnight it is still last night', () => {
    const THU_2330 = '2026-11-26T22:30:00.000Z';
    expect(oneDay(THU_2330, '2026-11-26T22:31:00.000Z')).toBe('2026-11-27T22:30:00.000Z');
    expect(oneDay(THU_2330, '2026-11-26T23:10:00.000Z')).toBe('2026-11-27T22:30:00.000Z'); // 00:10 → that same evening
    expect(oneDay(THU_1800, '2026-11-26T23:30:00.000Z')).toBe(FRI_1800); // 00:30
  });

  it('a reminder after midnight comes back the next night, never within four hours', () => {
    const FRI_0030 = '2026-11-26T23:30:00.000Z';
    const SAT_0030 = '2026-11-27T23:30:00.000Z';
    expect(oneDay(FRI_0030, '2026-11-26T23:31:00.000Z')).toBe(SAT_0030);
    expect(oneDay(FRI_0030, '2026-11-27T11:00:00.000Z')).toBe(SAT_0030); // Friday 12:00
    expect(oneDay(FRI_0030, '2026-11-27T22:00:00.000Z')).toBe('2026-11-28T23:30:00.000Z'); // Friday 23:00: not in an hour and a half
  });

  it('keeps the clock time across both clock changes', () => {
    // Sat 28 Mar 2026 18:00 CET → Sun 29 Mar 18:00 CEST: 23 hours
    expect(oneDay('2026-03-28T17:00:00.000Z', '2026-03-28T17:05:00.000Z')).toBe('2026-03-29T16:00:00.000Z');
    // Sat 24 Oct 2026 18:00 CEST → Sun 25 Oct 18:00 CET: 25 hours
    expect(oneDay('2026-10-24T16:00:00.000Z', '2026-10-24T16:05:00.000Z')).toBe('2026-10-25T17:00:00.000Z');
    // 02:30 does not exist on 29 Mar: 03:30
    expect(oneDay('2026-03-28T01:30:00.000Z', '2026-03-28T01:31:00.000Z')).toBe('2026-03-29T01:30:00.000Z');
  });

  it('pressed twice it is still one day (the first press got through, its answer did not)', () => {
    const once = oneDay(THU_1800, '2026-11-26T17:05:00.000Z');
    expect(oneDay(once, '2026-11-26T17:06:00.000Z')).toBe(once);
  });

  it('without a reminder time it counts from now', () => {
    expect(oneDay(null, '2026-11-26T14:12:40.000Z')).toBe('2026-11-27T14:12:00.000Z');
    expect(oneDay(null, '2026-11-26T23:10:00.000Z')).toBe('2026-11-27T23:10:00.000Z'); // 00:10 → the next 00:10
    expect(snooze('1d', '2026-11-26T14:12:00.000Z')).toBe('2026-11-27T14:12:00.000Z');
  });

  it('works for more days too', () => {
    expect(oneDay(THU_1800, '2026-11-26T17:05:00.000Z', '2d')).toBe(SAT_1800);
    expect(oneDay(THU_1800, '2026-11-26T17:05:00.000Z', '7d')).toBe('2026-12-03T17:00:00.000Z');
  });

  it('at any moment of the year: the same clock time, 4 to 44 hours from now', () => {
    const H = 3_600_000;
    const start = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 4000; i++) {
      // Steps that visit every hour of the day and every day of the year, without chance.
      const now = new Date(start + ((i * 7919) % (365 * 24 * 60)) * 60_000);
      const remindAt = new Date(now.getTime() - ((i * 611) % (72 * 60)) * 60_000);
      const until = resolveSnooze('1d', now, S, { remindAt: remindAt.toISOString() })!;
      const wait = (until.getTime() - now.getTime()) / H;
      const seen = `${remindAt.toISOString()} pressed ${now.toISOString()} → ${until.toISOString()}`;
      // An hour of slack for the two nights on which the clocks change.
      expect(wait, seen).toBeGreaterThanOrEqual(3);
      expect(wait, seen).toBeLessThanOrEqual(45);
      const clock = localClock(remindAt, S.timeZone);
      if (!/^02:/.test(clock)) expect(localClock(until, S.timeZone), seen).toBe(clock);
    }
  });
});

describe('Snooze all (Home, Overdue)', () => {
  // Sunday 20 Dec 2026, 13:40 in Amsterdam (UTC+1).
  const NOW = at('2026-12-20T12:40:00.000Z');
  let n = 0;
  const item = (patch: Partial<Item>): Item => ({ ...createCapture('p iets', 'typed', at('2026-12-10T09:00:00.000Z'), S, () => `id${++n}`).item, ...patch });
  const fri1800 = item({ title: 'A', remindAt: '2026-12-18T17:00:00.000Z' });
  const sat0830 = item({ title: 'B', remindAt: '2026-12-19T07:30:00.000Z' });
  const dueFri = item({ title: 'C', dueAt: '2026-12-18' });
  const dueThu1700 = item({ title: 'D', dueAt: '2026-12-17T16:00:00.000Z' });
  // Its reminder is still to come (Tuesday 10:00), but its deadline (Saturday) has passed.
  const remindTueDueSat = item({ title: 'E', remindAt: '2026-12-22T09:00:00.000Z', dueAt: '2026-12-19' });
  const all = [fri1800, sat0830, dueFri, dueThu1700, remindTueDueSat];
  const moves = (choice: string | Date, items = all, now = NOW) => Object.fromEntries(snoozeAll(items, choice, now, S).map(({ id, ...rest }) => [items.find((i) => i.id === id)!.title, rest]));
  const apply = (items: Item[], moved: SnoozedItem[]) => items.map((i) => ({ ...i, ...moved.find((m) => m.id === i.id), id: i.id }));

  it('the test items are all overdue', () => {
    expect(todayView(all, NOW, S.timeZone).overdue.map((i) => i.title).sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('"+1 day": tomorrow, each reminder at its own time; passed deadlines move along', () => {
    expect(moves('1d')).toEqual({
      A: { remindAt: '2026-12-21T17:00:00.000Z' },
      B: { remindAt: '2026-12-21T07:30:00.000Z' },
      C: { dueAt: '2026-12-21' },
      D: { dueAt: '2026-12-21T16:00:00.000Z' }, // its own 17:00
      // A reminder still to come counts from its own time, as in the app; the deadline goes to that day.
      E: { remindAt: '2026-12-23T09:00:00.000Z', dueAt: '2026-12-23' },
    });
  });

  it('"Tonight": every reminder at 20:00; one that is later already stays, its deadline goes to its day', () => {
    expect(moves('tonight')).toEqual({
      A: { remindAt: '2026-12-20T19:00:00.000Z' },
      B: { remindAt: '2026-12-20T19:00:00.000Z' },
      C: { dueAt: '2026-12-20' },
      D: { dueAt: '2026-12-20T16:00:00.000Z' },
      E: { dueAt: '2026-12-22' },
    });
  });

  it('"+1 hour" and "Tomorrow morning"', () => {
    expect(moves('1h').A).toEqual({ remindAt: '2026-12-20T13:40:00.000Z' });
    expect(moves('1h').C).toEqual({ dueAt: '2026-12-20' });
    expect(moves('tomorrow-morning').B).toEqual({ remindAt: '2026-12-21T06:45:00.000Z' });
    expect(moves('tomorrow-morning').D).toEqual({ dueAt: '2026-12-21T16:00:00.000Z' });
  });

  it('a moment picked by hand: every reminder goes there, every passed deadline to that day', () => {
    const picked = at('2026-12-24T08:00:00.000Z');
    expect(moves(picked)).toEqual({
      A: { remindAt: '2026-12-24T08:00:00.000Z' },
      B: { remindAt: '2026-12-24T08:00:00.000Z' },
      C: { dueAt: '2026-12-24' },
      D: { dueAt: '2026-12-24T16:00:00.000Z' },
      E: { remindAt: '2026-12-24T08:00:00.000Z', dueAt: '2026-12-24' },
    });
  });

  it('an item with only a deadline gets no reminder', () => {
    for (const choice of ['1h', 'tonight', 'tomorrow-morning', '1d', at('2026-12-24T08:00:00.000Z')]) {
      expect(moves(choice).C).not.toHaveProperty('remindAt');
      expect(moves(choice).D).not.toHaveProperty('remindAt');
    }
  });

  it('afterwards nothing is overdue, whatever was picked', () => {
    for (const choice of ['1h', 'tonight', 'tomorrow-morning', '1d', at('2026-12-20T13:00:00.000Z')]) {
      const after = apply(all, snoozeAll(all, choice, NOW, S));
      expect(todayView(after, NOW, S.timeZone).overdue, String(choice)).toEqual([]);
    }
  });

  // Under Due today: one reminder that went off at 13:00, one still to come at 18:00.
  const went1300 = item({ title: 'G', remindAt: '2026-12-20T12:00:00.000Z' });
  const comes1800 = item({ title: 'H', remindAt: '2026-12-20T17:00:00.000Z' });
  const dueToday = item({ title: 'I', dueAt: '2026-12-20' });

  it('covers everything in red: Overdue, and reminders under Due today that have gone off', () => {
    const view = todayView([...all, went1300, comes1800, dueToday], NOW, S.timeZone);
    expect(view.today.map((i) => i.title).sort()).toEqual(['G', 'H', 'I']);
    expect(lateItems(view, NOW).map((i) => i.title).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'G']);
    expect(lateItems(todayView([went1300, comes1800, dueToday], NOW, S.timeZone), NOW).map((i) => i.title)).toEqual(['G']);
    expect(lateItems(todayView([comes1800, dueToday], NOW, S.timeZone), NOW)).toEqual([]);
  });

  it('a reminder that went off today: "+1 day" is tomorrow at its time, "Tonight" 20:00, "+1 hour" from now', () => {
    expect(moves('1d', [went1300])).toEqual({ G: { remindAt: '2026-12-21T12:00:00.000Z' } });
    expect(moves('tonight', [went1300])).toEqual({ G: { remindAt: '2026-12-20T19:00:00.000Z' } });
    expect(moves('1h', [went1300])).toEqual({ G: { remindAt: '2026-12-20T13:40:00.000Z' } });
  });

  it('afterwards nothing is red, whatever was picked', () => {
    const items = [...all, went1300, comes1800, dueToday];
    for (const choice of ['1h', 'tonight', 'tomorrow-morning', '1d', at('2026-12-20T13:00:00.000Z')]) {
      const after = apply(items, snoozeAll(lateItems(todayView(items, NOW, S.timeZone), NOW), choice, NOW, S));
      expect(lateItems(todayView(after, NOW, S.timeZone), NOW), String(choice)).toEqual([]);
    }
  });

  it('what keeps reminding stays, whatever was picked; the switch without a reminder means nothing', () => {
    const pills = item({ title: 'P', remindAt: '2026-12-20T07:00:00.000Z', nag: true });
    const yesterday = item({ title: 'Q', remindAt: '2026-12-19T07:00:00.000Z', dueAt: '2026-12-19', nag: true });
    const noReminder = item({ title: 'N', dueAt: '2026-12-18', nag: true });
    for (const choice of ['1h', 'tonight', 'tomorrow-morning', '1d', at('2026-12-24T08:00:00.000Z')]) {
      expect(Object.keys(moves(choice, [pills, went1300, yesterday, noReminder])), String(choice)).toEqual(['G', 'N']);
    }
  });

  it('a deadline that has not passed stays where it is', () => {
    const dueNextWeek = item({ title: 'F', remindAt: '2026-12-18T17:00:00.000Z', dueAt: '2026-12-28' });
    expect(moves('1d', [dueNextWeek])).toEqual({ F: { remindAt: '2026-12-21T17:00:00.000Z' } });
  });

  it('keeps the clock times across both clock changes', () => {
    // Spring: Saturday 27 Mar 2027 13:00 CET; tomorrow is summer time.
    const spring = at('2027-03-27T12:00:00.000Z');
    const items = [item({ title: 'R', remindAt: '2027-03-26T17:00:00.000Z' }), item({ title: 'D', dueAt: '2027-03-25T16:00:00.000Z' })];
    expect(moves('1d', items, spring)).toEqual({ R: { remindAt: '2027-03-28T16:00:00.000Z' }, D: { dueAt: '2027-03-28T15:00:00.000Z' } }); // 18:00 and 17:00 CEST
    // Autumn: Saturday 24 Oct 2026 14:00 CEST; tomorrow is winter time.
    const autumn = at('2026-10-24T12:00:00.000Z');
    const later = [item({ title: 'R', remindAt: '2026-10-23T16:00:00.000Z' }), item({ title: 'D', dueAt: '2026-10-22T15:00:00.000Z' })];
    expect(moves('1d', later, autumn)).toEqual({ R: { remindAt: '2026-10-25T17:00:00.000Z' }, D: { dueAt: '2026-10-25T16:00:00.000Z' } }); // 18:00 and 17:00 CET
  });

  it('says where they go in a few words', () => {
    const when = (choice: string, items = all) => snoozeAllWhen(snoozeAll(items, choice, NOW, S), NOW, S.timeZone);
    expect(when('tonight')).toBe('20:00');
    expect(when('tomorrow-morning')).toBe('tomorrow 07:45');
    expect(when('1d', [fri1800, sat0830])).toBe('tomorrow, each at its own time');
    expect(when('1d')).toBe('each at its own time'); // E goes to Wednesday
    expect(when('1d', [fri1800])).toBe('tomorrow 18:00');
    expect(when('1d', [dueFri, dueThu1700])).toBe('due tomorrow');
    expect(when('1h', [dueFri])).toBe('due today');
  });
});

describe('labels', () => {
  it('names presets and buttons', () => {
    expect(snoozeLabel('1h')).toBe('+1 hour');
    expect(snoozeLabel('3h')).toBe('+3 hours');
    expect(snoozeLabel('15m')).toBe('+15 min');
    expect(snoozeLabel('1d')).toBe('+1 day');
    expect(snoozeLabel('2d')).toBe('+2 days');
    expect(snoozeLabel('tonight')).toBe('Tonight');
    expect(actionLabel('done')).toBe('Done');
    expect(actionLabel('snooze:1h')).toBe('Snooze 1h');
    expect(actionLabel('snooze:1d')).toBe('Snooze 1 day');
    expect(actionLabel('snooze:2d')).toBe('Snooze 2 days');
    expect(actionLabel('snooze:tomorrow-morning')).toBe('Tomorrow morning');
  });
});

describe('reminder notification', () => {
  const item = { id: 'abc', title: 'oven uit', list: 'personal' as const, remindAt: '2026-11-27T13:13:00.000Z' };

  it('shows the title, time, list and the two configured buttons', () => {
    expect(reminderPayload(item, at('2026-11-27T13:13:05.000Z'), S)).toEqual({
      kind: 'reminder',
      title: 'oven uit',
      body: '⏰ 14:13 · Personal',
      tag: 'item-abc',
      itemId: 'abc',
      actions: [
        { action: 'done', title: 'Done' },
        { action: 'snooze:1h', title: 'Snooze 1h' },
      ],
    });
  });

  it('a long item with a short title shows that on top and its full text below', () => {
    const long = { ...item, title: 'Send Anouk message: "Hey are you free this weekend? Maybe a run and dinner after?"', headline: 'Message Anouk about the weekend' };
    const payload = reminderPayload(long, at('2026-11-27T13:13:05.000Z'), S);
    expect(payload.title).toBe('Message Anouk about the weekend');
    expect(payload.body).toBe(`${long.title}\n⏰ 14:13 · Personal`);
    // Until the short title is there, the full text is the title, as before.
    expect(reminderPayload({ ...long, headline: null }, at('2026-11-27T13:13:05.000Z'), S)).toMatchObject({ title: long.title, body: '⏰ 14:13 · Personal' });
    expect(reminderPayload({ ...long, shortTitle: 'Anouk!' }, at('2026-11-27T15:00:00.000Z'), S)).toMatchObject({
      title: 'Anouk!',
      body: `${long.title}\nLate · was due 14:13 · Personal`,
    });
  });

  it('is marked late when it goes out well after its time', () => {
    expect(isLate(item.remindAt, at('2026-11-27T13:14:00.000Z'))).toBe(false);
    expect(isLate(item.remindAt, at('2026-11-27T13:15:00.000Z'))).toBe(true);
    expect(reminderPayload(item, at('2026-11-27T15:00:00.000Z'), S).body).toBe('Late · was due 14:13 · Personal');
    expect(reminderPayload(item, at('2026-11-28T08:00:00.000Z'), S).body).toBe('Late · was due yesterday 14:13 · Personal');
  });
});

describe('snoozeOptions: what an item offers, in the app and in the sheet of its notification', () => {
  // Amsterdam, winter time. 26 Nov 2026 is a Thursday; "now" is 14:00 unless said otherwise.
  const offered = (remindAt: string | null, now = '2026-11-26T13:00:00.000Z', settings = S) =>
    snoozeOptions({ list: 'personal', remindAt }, at(now), settings).map((o) => `${o.label}: ${formatWhen(o.at.toISOString(), S.timeZone, at(now))}`);

  it('a reminder whose time has come: everything counts from now', () => {
    const all = ['+1 hour: 15:00', 'Tonight: 20:00', 'Tomorrow morning: tomorrow 07:45', '+1 day: tomorrow 12:30'];
    expect(offered('2026-11-26T11:30:00.000Z')).toEqual(all); // 12:30 today
    expect(offered('2026-11-20T11:30:00.000Z')).toEqual(all); // last week
  });

  it('a reminder later today: it only moves later, counted from its own time', () => {
    expect(offered('2026-11-26T17:00:00.000Z')).toEqual(['+1 hour: 19:00', 'Tonight: 20:00', 'Tomorrow morning: tomorrow 07:45', '+1 day: tomorrow 18:00']);
    // 21:00 is later than "tonight", and 20:00 is tonight already.
    expect(offered('2026-11-26T20:00:00.000Z')).toEqual(['+1 hour: 22:00', 'Tomorrow morning: tomorrow 07:45', '+1 day: tomorrow 21:00']);
    expect(offered('2026-11-26T19:00:00.000Z')).toEqual(['+1 hour: 21:00', 'Tomorrow morning: tomorrow 07:45', '+1 day: tomorrow 20:00']);
  });

  it('a reminder next week stays next week: "+1 day" is the day after it, not tomorrow', () => {
    expect(offered('2026-12-02T09:00:00.000Z')).toEqual(['+1 hour: Wed 2 Dec 11:00', '+1 day: Thu 3 Dec 10:00']);
  });

  it('a reminder at night: "+1 day" is the next night', () => {
    expect(offered('2026-11-26T23:30:00.000Z')).toContain('+1 day: Sat 28 Nov 00:30'); // tonight at 00:30
  });

  it('keeps the clock time when the clocks change in between', () => {
    // Sunday 28 Mar 2027 is 23 hours long, Sunday 31 Oct 2027 25.
    expect(offered('2027-03-27T17:00:00.000Z', '2027-03-24T13:00:00.000Z')).toContain('+1 day: Sun 28 Mar 18:00');
    expect(offered('2027-10-30T16:00:00.000Z', '2027-10-27T12:00:00.000Z')).toContain('+1 day: Sun 31 Oct 18:00');
  });

  it('shows what the settings say, in that order', () => {
    const mine = withDefaults({ ...S, snoozePresets: ['1d', 'tonight'] });
    expect(offered('2026-11-26T11:30:00.000Z', undefined, mine)).toEqual(['+1 day: tomorrow 12:30', 'Tonight: 20:00']);
    expect(offered('2026-12-02T09:00:00.000Z', undefined, withDefaults({ ...S, snoozePresets: ['tonight'] }))).toEqual([]);
  });

  it('without a reminder time (it was removed on another device) it counts from now', () => {
    expect(offered(null)).toEqual(['+1 hour: 15:00', 'Tonight: 20:00', 'Tomorrow morning: tomorrow 07:45', '+1 day: tomorrow 14:00']);
  });

  it('never moves a reminder to an earlier moment, or into the past', () => {
    const all = withDefaults({ ...S, snoozePresets: ['15m', '30m', '1h', '3h', 'tonight', 'tomorrow-morning', '1d'] });
    const start = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 4000; i++) {
      const now = new Date(start + ((i * 7919) % (365 * 24 * 60)) * 60_000);
      // From three days ago to nine days ahead.
      const remindAt = new Date(now.getTime() + (((i * 611) % (12 * 24 * 60)) - 3 * 24 * 60) * 60_000);
      const options = snoozeOptions({ list: 'personal', remindAt: remindAt.toISOString() }, now, all);
      const seen = `${remindAt.toISOString()} at ${now.toISOString()}`;
      for (const o of options) expect(o.at.getTime(), `${o.id} for ${seen}`).toBeGreaterThan(Math.max(now.getTime(), remindAt.getTime()));
      expect(options.map((o) => o.id), seen).toContain('1d');
    }
  });
});
