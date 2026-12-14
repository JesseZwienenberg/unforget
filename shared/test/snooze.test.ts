import { describe, expect, it } from 'vitest';
import { isLate, reminderPayload } from '../src/notify';
import { DEFAULT_SETTINGS } from '../src/settings';
import { actionLabel, atLocalTime, laterMoment, resolveSnooze, snoozeLabel } from '../src/snooze';
import { withDefaults } from '../src/settings';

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
    expect(resolveSnooze(preset, at('2026-11-27T21:00:00.000Z'), S, 'work')?.toISOString()).toBe('2026-11-30T06:45:00.000Z');
    expect(resolveSnooze('later', at('2026-11-27T09:40:00.000Z'), S)?.toISOString()).toBe('2026-11-27T19:00:00.000Z');
    expect(resolveSnooze('later@nonsense', at('2026-11-27T09:40:00.000Z'), S)?.toISOString()).toBe('2026-11-27T19:00:00.000Z');
  });

  it('has a name in Settings', () => {
    expect(actionLabel('snooze:later')).toBe('Later (picks the moment)');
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
  });
});

describe('labels', () => {
  it('names presets and buttons', () => {
    expect(snoozeLabel('1h')).toBe('+1 hour');
    expect(snoozeLabel('3h')).toBe('+3 hours');
    expect(snoozeLabel('15m')).toBe('+15 min');
    expect(snoozeLabel('tonight')).toBe('Tonight');
    expect(actionLabel('done')).toBe('Done');
    expect(actionLabel('snooze:1h')).toBe('Snooze 1h');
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
    const long = { ...item, title: 'Send Annika message: "Hey are you free this weekend? Maybe a run and dinner after?"', headline: 'Message Annika about the weekend' };
    const payload = reminderPayload(long, at('2026-11-27T13:13:05.000Z'), S);
    expect(payload.title).toBe('Message Annika about the weekend');
    expect(payload.body).toBe(`${long.title}\n⏰ 14:13 · Personal`);
    // Until the short title is there, the full text is the title, as before.
    expect(reminderPayload({ ...long, headline: null }, at('2026-11-27T13:13:05.000Z'), S)).toMatchObject({ title: long.title, body: '⏰ 14:13 · Personal' });
    expect(reminderPayload({ ...long, shortTitle: 'Annika!' }, at('2026-11-27T15:00:00.000Z'), S)).toMatchObject({
      title: 'Annika!',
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
