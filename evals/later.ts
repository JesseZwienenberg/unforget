// The eval set for "Later…": words typed into a reminder that code can't read itself ("morgen",
// "na het eten") → the moment the reminder comes back. Run against the real model with the
// "Eval" workflow (the label "eval later"). Never run in CI.
// Amounts and plain clock times ("2 uur", "om 4", "14:30") never reach the model; they are in
// shared/test/typed-snooze.test.ts.
export interface LaterCase {
  text: string;
  /** Local time in Amsterdam when it was typed, "YYYY-MM-DD HH:MM". */
  now: string;
  /** Local time the reminder was set for. */
  set: string;
  /** The moment it should come back, local "YYYY-MM-DD HH:MM"; several when either is fine; null = not understood. */
  expect: string | string[] | null;
}

// Friday 18 Dec 2026, 15:10, a reminder for 15:00. His times: morning 07:45, afternoon 13:00, evening 20:00, weekend 10:00.
const FRI = { now: '2026-12-18 15:10', set: '2026-12-18 15:00' };
// The same Friday, late: 22:15, a reminder for 21:00.
const LATE = { now: '2026-12-18 22:15', set: '2026-12-18 21:00' };
// Sunday 20 Dec 2026, 10:00, a reminder for 09:30.
const SUN = { now: '2026-12-20 10:00', set: '2026-12-20 09:30' };

export const LATER_CASES: LaterCase[] = [
  // --- a day: the reminder's own time
  { text: 'morgen', ...FRI, expect: '2026-12-19 15:00' },
  { text: 'overmorgen', ...FRI, expect: '2026-12-20 15:00' },
  { text: 'zaterdag', ...FRI, expect: '2026-12-19 15:00' },
  { text: 'maandag', ...FRI, expect: '2026-12-21 15:00' },
  { text: 'volgende week', ...FRI, expect: '2026-12-21 15:00' },
  { text: '1 januari', ...FRI, expect: '2027-01-01 15:00' },
  { text: 'tomorrow', ...FRI, expect: '2026-12-19 15:00' },
  { text: 'next Monday', ...FRI, expect: ['2026-12-21 15:00', '2026-12-28 15:00'] },
  { text: 'morgen', ...LATE, expect: '2026-12-19 21:00' },
  { text: 'maandag', ...SUN, expect: '2026-12-21 09:30' },
  { text: 'volgende week', ...SUN, expect: ['2026-12-21 09:30', '2026-12-28 09:30'] },
  // --- a part of the day: his own times
  { text: 'morgenochtend', ...FRI, expect: '2026-12-19 07:45' },
  { text: 'morgenavond', ...FRI, expect: '2026-12-19 20:00' },
  { text: 'vanavond', ...FRI, expect: '2026-12-18 20:00' },
  { text: 'na het eten', ...FRI, expect: '2026-12-18 20:00' },
  { text: 'zondagmiddag', ...FRI, expect: '2026-12-20 13:00' },
  { text: 'maandagochtend', ...FRI, expect: '2026-12-21 07:45' },
  { text: 'het weekend', ...FRI, expect: '2026-12-19 10:00' },
  { text: 'tomorrow morning', ...FRI, expect: '2026-12-19 07:45' },
  { text: 'tonight', ...FRI, expect: '2026-12-18 20:00' },
  { text: 'after dinner', ...FRI, expect: '2026-12-18 20:00' },
  { text: 'morgenochtend', ...LATE, expect: '2026-12-19 07:45' },
  { text: 'vanmiddag', ...SUN, expect: '2026-12-20 13:00' },
  // --- a clock time in words
  { text: 'kwart over 7', ...FRI, expect: '2026-12-18 19:15' },
  { text: 'kwart voor 5', ...FRI, expect: '2026-12-18 16:45' },
  { text: 'tien over half 6', ...FRI, expect: '2026-12-18 17:40' },
  { text: 'morgen 9 uur', ...FRI, expect: '2026-12-19 09:00' },
  { text: 'dinsdag om 10 uur', ...FRI, expect: '2026-12-22 10:00' },
  { text: 'zaterdagavond 8 uur', ...FRI, expect: '2026-12-19 20:00' },
  { text: 'om 3 uur s nachts', ...FRI, expect: '2026-12-19 03:00' },
  { text: 'morgen om zeven uur', ...LATE, expect: ['2026-12-19 07:00', '2026-12-19 19:00'] },
  // --- no moment, or one that has passed
  { text: 'vanmiddag', ...FRI, expect: null },
  { text: 'vanavond', ...LATE, expect: null },
  { text: 'ok', ...FRI, expect: null },
  { text: 'bel mama', ...FRI, expect: null },
  { text: 'asdfgh', ...FRI, expect: null },
];
