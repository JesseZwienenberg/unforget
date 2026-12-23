import { describe, expect, it } from 'vitest';
import { nagCutoff, nagQuiet } from '../src/nag';

const TZ = 'Europe/Amsterdam';
const quiet = (remindAt: string, now: string) => nagQuiet(remindAt, new Date(now), TZ);

describe('Keep reminding at night', () => {
  it('is quiet from 23:00 until 07:00 local time, in winter and in summer', () => {
    const winter = '2026-12-23T07:00:00.000Z';
    expect(quiet(winter, '2026-12-23T21:59:00.000Z')).toBe(false); // 22:59
    expect(quiet(winter, '2026-12-23T22:00:00.000Z')).toBe(true); // 23:00
    expect(quiet(winter, '2026-12-24T05:59:00.000Z')).toBe(true); // 06:59
    expect(quiet(winter, '2026-12-24T06:00:00.000Z')).toBe(false); // 07:00
    const summer = '2026-07-01T06:00:00.000Z';
    expect(quiet(summer, '2026-07-01T20:59:00.000Z')).toBe(false); // 22:59
    expect(quiet(summer, '2026-07-01T21:00:00.000Z')).toBe(true); // 23:00
    expect(quiet(summer, '2026-07-02T05:00:00.000Z')).toBe(false); // 07:00
  });

  it('follows the clock through both daylight-saving switches', () => {
    const before = '2027-03-27T08:00:00.000Z';
    expect(quiet(before, '2027-03-28T04:59:00.000Z')).toBe(true); // 06:59 summer time
    expect(quiet(before, '2027-03-28T05:00:00.000Z')).toBe(false);
    const autumn = '2026-10-24T08:00:00.000Z';
    expect(quiet(autumn, '2026-10-25T05:59:00.000Z')).toBe(true); // 06:59 winter time
    expect(quiet(autumn, '2026-10-25T06:00:00.000Z')).toBe(false);
  });

  it('a reminder set at night comes back that night, not the next', () => {
    const at = '2026-12-23T22:30:00.000Z'; // 23:30
    expect(quiet(at, '2026-12-23T22:40:00.000Z')).toBe(false);
    expect(quiet(at, '2026-12-24T05:00:00.000Z')).toBe(false);
    expect(quiet(at, '2026-12-24T22:40:00.000Z')).toBe(true);
    // Set for the evening: quiet from 23:00.
    expect(quiet('2026-12-23T21:55:00.000Z', '2026-12-23T22:05:00.000Z')).toBe(true);
  });
});

it('comes back after 10 minutes, also when the last one went out a few seconds past the minute', () => {
  const now = new Date('2026-12-23T08:10:00.000Z');
  expect('2026-12-23T08:00:20.000Z' <= nagCutoff(now)).toBe(true);
  expect('2026-12-23T08:01:00.000Z' <= nagCutoff(now)).toBe(false);
});
