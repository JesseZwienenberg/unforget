import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings';
import { readTypedSnooze } from '../src/typed-snooze';

const S = DEFAULT_SETTINGS; // Europe/Amsterdam
const read = (text: string, now: string, remindAt: string | null = null) => readTypedSnooze(text, new Date(now), S, { list: 'personal', remindAt })?.toISOString() ?? null;

// Friday 18 Dec 2026, winter time (UTC+1). 15:10 local = 14:10Z; the reminder was for 15:00.
const NOW = '2026-12-18T14:10:00.000Z';
const SET = '2026-12-18T14:00:00.000Z';

describe('an amount counts from now', () => {
  it('reads minutes and hours, Dutch and English, with or without "over" or "in"', () => {
    expect(read('2 uur', NOW, SET)).toBe('2026-12-18T16:10:00.000Z');
    expect(read('over 2 uur', NOW, SET)).toBe('2026-12-18T16:10:00.000Z');
    expect(read('in 2 hours', NOW, SET)).toBe('2026-12-18T16:10:00.000Z');
    expect(read('2h', NOW, SET)).toBe('2026-12-18T16:10:00.000Z');
    expect(read('30 min', NOW, SET)).toBe('2026-12-18T14:40:00.000Z');
    expect(read('45m', NOW, SET)).toBe('2026-12-18T14:55:00.000Z');
    expect(read('een uur', NOW, SET)).toBe('2026-12-18T15:10:00.000Z');
    expect(read('an hour', NOW, SET)).toBe('2026-12-18T15:10:00.000Z');
    expect(read('1,5 uur', NOW, SET)).toBe('2026-12-18T15:40:00.000Z');
    expect(read('Twee uurtjes.', NOW, SET)).toBe('2026-12-18T16:10:00.000Z');
  });

  it('reads the fixed amounts', () => {
    expect(read('half uur', NOW, SET)).toBe('2026-12-18T14:40:00.000Z');
    expect(read('over een half uur', NOW, SET)).toBe('2026-12-18T14:40:00.000Z');
    expect(read('een kwartier', NOW, SET)).toBe('2026-12-18T14:25:00.000Z');
    expect(read('anderhalf uur', NOW, SET)).toBe('2026-12-18T15:40:00.000Z');
    expect(read('half an hour', NOW, SET)).toBe('2026-12-18T14:40:00.000Z');
  });

  it('keeps the reminder\'s own clock time for days and weeks', () => {
    expect(read('1 dag', NOW, SET)).toBe('2026-12-19T14:00:00.000Z'); // tomorrow 15:00
    expect(read('2 dagen', NOW, SET)).toBe('2026-12-20T14:00:00.000Z');
    expect(read('1 day', NOW, SET)).toBe('2026-12-19T14:00:00.000Z');
    expect(read('een week', NOW, SET)).toBe('2026-12-25T14:00:00.000Z');
    expect(read('in 2 weeks', NOW, SET)).toBe('2027-01-01T14:00:00.000Z');
  });

  it('counts real time across both daylight-saving switches', () => {
    // Sunday 28 Mar 2027, 01:30 winter time: two hours later the clock says 04:30.
    expect(read('2 uur', '2027-03-28T00:30:00.000Z')).toBe('2027-03-28T02:30:00.000Z');
    // Sunday 25 Oct 2026, 01:30 summer time: two hours later the clock says 02:30.
    expect(read('2 uur', '2026-10-24T23:30:00.000Z')).toBe('2026-10-25T01:30:00.000Z');
  });

  it('keeps the wall clock for a day across both switches', () => {
    // Saturday 27 Mar 2027 18:00 winter time → Sunday 18:00 summer time.
    expect(read('1 dag', '2027-03-27T17:05:00.000Z', '2027-03-27T17:00:00.000Z')).toBe('2027-03-28T16:00:00.000Z');
    // Saturday 24 Oct 2026 18:00 summer time → Sunday 18:00 winter time.
    expect(read('1 dag', '2026-10-24T16:05:00.000Z', '2026-10-24T16:00:00.000Z')).toBe('2026-10-25T17:00:00.000Z');
  });

  it('turns down what is no amount, or too much', () => {
    expect(read('0 uur', NOW, SET)).toBeNull();
    expect(read('200 uur', NOW, SET)).toBeNull(); // more than a week of hours
    expect(read('1,5 dag', NOW, SET)).toBeNull(); // the model's
    expect(read('2', NOW, SET)).toBeNull();
    expect(read('', NOW, SET)).toBeNull();
    expect(read('x'.repeat(200), NOW, SET)).toBeNull();
  });
});

describe('a clock time is the first moment it comes', () => {
  it('reads 24-hour times as written', () => {
    expect(read('17:30', NOW, SET)).toBe('2026-12-18T16:30:00.000Z');
    expect(read('om 21.15', NOW, SET)).toBe('2026-12-18T20:15:00.000Z');
    expect(read('14:00', NOW, SET)).toBe('2026-12-19T13:00:00.000Z'); // passed today: tomorrow
    expect(read('07:30', NOW, SET)).toBe('2026-12-19T06:30:00.000Z'); // a leading zero is the morning
  });

  it('takes the half of the day that comes first, skipping the night', () => {
    expect(read('om 4 uur', NOW, SET)).toBe('2026-12-18T15:00:00.000Z'); // 16:00, not 04:00
    expect(read('om 4', NOW, SET)).toBe('2026-12-18T15:00:00.000Z');
    expect(read('at 9', NOW, SET)).toBe('2026-12-18T20:00:00.000Z'); // 21:00 tonight
    expect(read('9:30', NOW, SET)).toBe('2026-12-18T20:30:00.000Z');
    // At 22:15: "om 7" is tomorrow morning, "om 3" tomorrow afternoon (03:00 is night).
    expect(read('om 7', '2026-12-18T21:15:00.000Z')).toBe('2026-12-19T06:00:00.000Z');
    expect(read('om 3', '2026-12-18T21:15:00.000Z')).toBe('2026-12-19T14:00:00.000Z');
    expect(read('om 12 uur', NOW, SET)).toBe('2026-12-19T11:00:00.000Z'); // noon tomorrow
  });

  it('reads Dutch "half 9" as 8:30', () => {
    expect(read('half 9', NOW, SET)).toBe('2026-12-18T19:30:00.000Z'); // 20:30
    expect(read('om half 5', NOW, SET)).toBe('2026-12-18T15:30:00.000Z'); // 16:30
    expect(read('half 1', NOW, SET)).toBe('2026-12-19T11:30:00.000Z'); // 12:30 tomorrow
  });

  it('reads Dutch and English clock words', () => {
    expect(read('kwart over 7', NOW, SET)).toBe('2026-12-18T18:15:00.000Z'); // 19:15
    expect(read('kwart voor 5', NOW, SET)).toBe('2026-12-18T15:45:00.000Z'); // 16:45
    expect(read('tien over half 6', NOW, SET)).toBe('2026-12-18T16:40:00.000Z'); // 17:40
    expect(read('om vijf voor half 9', NOW, SET)).toBe('2026-12-18T19:25:00.000Z'); // 20:25
    expect(read('5 over 8', NOW, SET)).toBe('2026-12-18T19:05:00.000Z'); // 20:05
    expect(read('twintig voor 4', NOW, SET)).toBe('2026-12-18T14:40:00.000Z'); // 15:40
    expect(read('kwart voor 1', NOW, SET)).toBe('2026-12-19T11:45:00.000Z'); // 12:45 tomorrow, not 00:45
    expect(read('quarter past 7', NOW, SET)).toBe('2026-12-18T18:15:00.000Z');
    expect(read('a quarter to 5', NOW, SET)).toBe('2026-12-18T15:45:00.000Z');
    expect(read('ten to 9', NOW, SET)).toBe('2026-12-18T19:50:00.000Z'); // 20:50
    expect(read('kwart over 19', NOW, SET)).toBe('2026-12-18T18:15:00.000Z');
    // No Dutch, or too far from the hour: the model's.
    expect(read('kwart over half 6', NOW, SET)).toBeNull();
    expect(read('20 over half 6', NOW, SET)).toBeNull();
    expect(read('half past 6', NOW, SET)).toBeNull();
  });

  it('turns down an impossible time', () => {
    expect(read('25:00', NOW, SET)).toBeNull();
    expect(read('om 9:75', NOW, SET)).toBeNull();
  });

  it('leaves words to the model', () => {
    for (const words of ['morgen', 'na het eten', 'zaterdag', 'vanavond', 'morgen 9 uur', 'ok']) expect(read(words, NOW, SET)).toBeNull();
  });
});
