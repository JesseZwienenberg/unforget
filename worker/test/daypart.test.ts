// "vanavond half 12" is 23:30 tonight, whatever the model makes of it (Jesse, 16 Dec: it became
// 11:30 in the morning once, and 20:00 the next day once).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { toInputValue } from '../../shared/src/time';
import { settle } from '../src/sort/apply';
import { heldToWords, saidTimes } from '../src/sort/daypart';
import { parseSortOutput, type SortedItem } from '../src/sort/output';
import { buildUserMessage } from '../src/sort/prompt';

const S = DEFAULT_SETTINGS;
const AFTERNOON = new Date('2026-11-26T13:03:00.000Z'); // Thursday 14:03 in Amsterdam
const LATE = new Date('2026-11-26T20:15:00.000Z'); // 21:15
const NIGHT = new Date('2026-11-26T23:10:00.000Z'); // Friday 00:10
const MORNING = new Date('2026-11-26T07:05:00.000Z'); // 08:05

const local = (iso: string) => (iso.length > 10 ? toInputValue(iso, S.timeZone).replace('T', ' ') : iso);
const clock = (minutes: number) => new Date(minutes * 60_000).toISOString().slice(11, 16);
/** The moment a text names, or only its clock time when the day is the model's to read. */
const means = (text: string, when = AFTERNOON) => {
  const [said, ...more] = saidTimes(text, when, S.timeZone);
  expect(more, text).toEqual([]);
  return said ? (said.at ? local(said.at) : clock(said.minutes)) : null;
};
const hints = (text: string, when = AFTERNOON) =>
  buildUserMessage({ text, capturedAt: when, settings: S, fixedList: null, deviceRemindAt: null })
    .split('\n')
    .find((line) => line.startsWith('Clock hints: '))!
    .slice('Clock hints: '.length);

describe('a clock time with a part of the day', () => {
  it.each([
    'vanavond half 12 de oven uit',
    'vanavond om half twaalf de oven uit',
    'de oven uit om half 12 vanavond',
    'half 12 vanavond de oven uit',
    // As speech recognition may write it.
    'vanavond om 11:30 uur de oven uit',
    'vanavond 11.30 uur de oven uit',
    'vanavond half 12 uur de oven uit',
    'vanavond half 12:00 de oven uit',
    'vanavond 23:30 de oven uit',
    'van avond half 12 de oven uit',
    'Vanavond laat, half 12 de oven uit',
    'vanavond rond half 12 de oven uit',
    'vanavond de oven uit om half 12',
    'oven off at 11:30 tonight',
    'tonight at half past 11 oven off',
    'this evening 11:30pm oven off',
  ])('is 23:30 tonight: %s', (text) => {
    for (const when of [MORNING, AFTERNOON, LATE]) expect(means(text, when)).toBe('2026-11-26 23:30');
  });

  it('knows every way to say the minutes', () => {
    expect(means('vanavond 11 uur x')).toBe('2026-11-26 23:00');
    expect(means('vanavond om 11 x')).toBe('2026-11-26 23:00');
    expect(means('vanavond om een uur of 11 x')).toBe('2026-11-26 23:00');
    expect(means('vanavond kwart voor 12 x')).toBe('2026-11-26 23:45');
    expect(means('vanavond kwart over 11 x')).toBe('2026-11-26 23:15');
    expect(means('vanavond 5 over half 12 x')).toBe('2026-11-26 23:35');
    expect(means('vanavond vijf voor half twaalf x')).toBe('2026-11-26 23:25');
    expect(means('vanavond 10 minuten voor 12 x')).toBe('2026-11-26 23:50');
    expect(means('tonight at a quarter to 12 x')).toBe('2026-11-26 23:45');
    expect(means("tonight 11 o'clock x")).toBe('2026-11-26 23:00');
  });

  it('goes on after midnight for an evening and a night', () => {
    expect(means('vanavond 12 uur x')).toBe('2026-11-27 00:00');
    expect(means('vanavond half 1 x')).toBe('2026-11-27 00:30');
    expect(means('vanavond 00:30 x')).toBe('2026-11-27 00:30');
    expect(means('vannacht om 3 uur x')).toBe('2026-11-27 03:00');
    expect(means('vannacht half 12 x')).toBe('2026-11-26 23:30');
    expect(means('morgenavond 12 uur x')).toBe('2026-11-28 00:00');
  });

  it('knows mornings and afternoons, today and later', () => {
    expect(means('vanmiddag om 4 uur x')).toBe('2026-11-26 16:00');
    expect(means('vanmiddag kwart voor 1 x', MORNING)).toBe('2026-11-26 12:45');
    expect(means('vanochtend 9 uur x', MORNING)).toBe('2026-11-26 09:00');
    expect(means('morgenochtend half 7 x')).toBe('2026-11-27 06:30');
    expect(means('morgen vroeg om 6 uur x')).toBe('2026-11-27 06:00');
    expect(means('morgenavond half 12 x')).toBe('2026-11-27 23:30');
    expect(means('overmorgenochtend kwart voor 7 x')).toBe('2026-11-28 06:45');
    expect(means('tomorrow morning at 6 x')).toBe('2026-11-27 06:00');
  });

  it('gives only the clock time when the model has to read the day, or when it is over', () => {
    expect(means('zaterdagavond 11 uur x')).toBe('23:00');
    expect(means('friday night at 11:30 x')).toBe('23:30');
    expect(means("om 11 uur 's avonds x")).toBe('23:00');
    expect(means('savonds om 11 uur x')).toBe('23:00');
    expect(means('elke avond om half 11 x')).toBe('22:30');
    expect(means('vanavond half 9 x', LATE)).toBe('20:30');
    // In the morning "vannacht" is mostly the night that is over.
    expect(means('vannacht om 3 uur lag ik wakker', MORNING)).toBe('03:00');
  });

  it('counts from the moment of writing, also just after midnight', () => {
    expect(means('vanavond half 12 x', NIGHT)).toBe('2026-11-27 23:30');
    expect(means('vanavond half 1 x', NIGHT)).toBe('2026-11-27 00:30');
    expect(means('vannacht om 3 uur x', NIGHT)).toBe('2026-11-27 03:00');
    expect(means('vanavond 12 uur x', NIGHT)).toBe('2026-11-28 00:00');
  });

  it('is right around both clock changes', () => {
    const utc = (text: string, when: string) => saidTimes(text, new Date(when), S.timeZone)[0]!.at;
    // Sunday 29 March 2026, 02:00 becomes 03:00: 02:30 does not exist, and moves on with the clock.
    expect(utc('vanavond half 12 x', '2026-03-28T20:00:00.000Z')).toBe('2026-03-28T22:30:00.000Z');
    expect(utc('vannacht half 3 x', '2026-03-28T20:00:00.000Z')).toBe('2026-03-29T01:30:00.000Z');
    expect(utc('morgenochtend half 7 x', '2026-03-28T20:00:00.000Z')).toBe('2026-03-29T04:30:00.000Z');
    expect(utc('vanavond half 12 x', '2026-03-29T10:00:00.000Z')).toBe('2026-03-29T21:30:00.000Z');
    // Sunday 25 October 2026, 03:00 becomes 02:00: 02:30 comes twice, the first one counts.
    expect(utc('vanavond half 12 x', '2026-10-24T20:00:00.000Z')).toBe('2026-10-24T21:30:00.000Z');
    expect(utc('vannacht half 3 x', '2026-10-24T20:00:00.000Z')).toBe('2026-10-25T00:30:00.000Z');
    expect(utc('morgenochtend half 7 x', '2026-10-24T20:00:00.000Z')).toBe('2026-10-25T05:30:00.000Z');
    expect(utc('vanavond half 12 x', '2026-10-25T10:00:00.000Z')).toBe('2026-10-25T22:30:00.000Z');
  });

  it('shows the right clock, still to come, at every hour of a year', () => {
    // [words for an hour, minutes after that hour]
    const ways: [(h: number) => string, number][] = [[(h) => `${h} uur`, 0], [(h) => `om ${h}:20`, 20], [(h) => `half ${(h % 12) + 1}`, 30], [(h) => `kwart voor ${(h % 12) + 1}`, 45]];
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 7 * 3_600_000) {
      const when = new Date(t);
      const today = toInputValue(when.toISOString(), S.timeZone).slice(0, 10);
      for (const [say, minute] of ways) {
        for (const h of [6, 8, 11]) {
          const said = saidTimes(`vanavond ${say(h)} iets doen`, when, S.timeZone)[0]!;
          const expected = `${today} ${h + 12}:${String(minute).padStart(2, '0')}`;
          const over = `${toInputValue(when.toISOString(), S.timeZone).replace('T', ' ')}` >= expected;
          expect(said.at ? local(said.at) : null, `${when.toISOString()} ${said.words}`).toBe(over ? null : expected);
        }
      }
    }
  });

  it.each([
    'vanavond 2 uur sporten',
    'vanavond een uur lezen',
    'vanavond een uur of twee gamen',
    'vanavond half uur wandelen',
    'vanavond om een afspraak vragen',
    'Bram vanavond om twee redenen bellen',
    'vanavond 11 flessen klaarzetten',
    'vanavond koken voor 4 personen',
    'vanavond € 11.30 overmaken',
    'vanavond 11.30 euro overmaken',
    'vanavond 1,5 uur hardlopen',
    'vanavond 10 uur 30 x',
    'vanavond om 10 uur 30 x',
    'vanavond over 2 uur x',
    'vanavond om 25:00 x',
    'look at 2 flats tonight',
    // No clock shows this in that part of the day.
    'vanmiddag half 12 x',
    'vanochtend 12 uur x',
    'vanavond half 5 x',
    // No part of the day: the model's own rule.
    'half 12 de oven uit',
    'morgen om half 7 x',
    'de vergadering van morgen om 6 uur voorbereiden',
    // Part of a message to send.
    'Anouk appen: "Ben je vanavond om 11 uur thuis?"',
  ])('is not seen in: %s', (text) => {
    expect(means(text)).toBeNull();
  });
});

describe('what the model is told', () => {
  it('the moment itself, instead of the hints that leave a choice', () => {
    expect(hints('vanavond half 12 de oven uit')).toBe('"vanavond half 12" means 2026-11-26T23:30:00+01:00');
    // Before: 'if "om 11:30 uur" is a clock time with no day or part of day mentioned, it means 11:30 tomorrow'.
    expect(hints('vanavond om 11:30 uur de oven uit', LATE)).toBe('"vanavond om 11:30 uur" means 2026-11-26T23:30:00+01:00');
    // Before: '"12 uur" is a clock time: 12:00 (noon)'.
    expect(hints('vanavond 12 uur de taart uit de vriezer')).toBe('"vanavond 12 uur" means 2026-11-27T00:00:00+01:00, or as a deadline 2026-11-26');
    expect(hints('zaterdagochtend half 7 x')).toBe('"zaterdagochtend half 7" means 06:30');
    expect(hints('zaterdagavond 12 uur x')).toBe('"zaterdagavond 12 uur" means 00:00 in the night after that day, so on the next date');
    expect(hints('vannacht om 3 uur x')).toBe('"vannacht om 3 uur" means 2026-11-27T03:00:00+01:00, when it is about the night to come');
    expect(hints('vanavond half 12 x en morgenochtend half 7 y')).toBe('"vanavond half 12" means 2026-11-26T23:30:00+01:00; "morgenochtend half 7" means 2026-11-27T06:30:00+01:00');
  });

  it('also after a question or "remind me that": there the time says when', () => {
    expect(hints('Anouk vragen of het gelukt is vanavond om 11 uur')).toBe('"vanavond om 11 uur" means 2026-11-26T23:00:00+01:00');
    expect(hints('herinner me eraan dat ik vanavond om 11 uur de oven uitzet')).toBe('"vanavond om 11 uur" means 2026-11-26T23:00:00+01:00');
    expect(hints("don't forget that tonight at 11 the oven goes off")).toBe('"tonight at 11" means 2026-11-26T23:00:00+01:00');
  });

  it('with an "if" when the two may not belong together or it may be no clock time, and what a deadline is', () => {
    expect(hints('vanavond de oven uit om half 12')).toBe('if "om half 12" belongs to "vanavond", it means 2026-11-26T23:30:00+01:00');
    expect(hints('morgenochtend 5 uur x')).toBe('if "morgenochtend 5 uur" is a clock time, it means 2026-11-27T05:00:00+01:00');
    expect(hints('vanavond voor 11 uur de was uit de machine')).toBe('in "vanavond voor 11 uur" the clock time means 2026-11-26T23:00:00+01:00');
    expect(hints('vanavond rond 11 x')).toBe('if "vanavond rond 11" is a clock time, it means 2026-11-26T23:00:00+01:00');
  });

  it('for a clock time that stands apart: the part of the day before it', () => {
    expect(hints('vanavond half 12 x en morgenochtend Bram bellen om kwart voor 7')).toBe(
      '"vanavond half 12" means 2026-11-26T23:30:00+01:00; if "om kwart voor 7" belongs to "morgenochtend", it means 2026-11-27T06:45:00+01:00',
    );
  });

  it('keeps the hints for every other clock time', () => {
    expect(hints('vanavond half 12 x en half 4 y')).toBe('"vanavond half 12" means 2026-11-26T23:30:00+01:00; "half 4" means 3:30 (so 3:30 or 15:30)');
    expect(hints('half 12 de oven uit')).toBe('"half 12" means 11:30 (so 11:30 or 23:30)');
    expect(hints('om 11 uur de oven uit')).toBe('if "om 11 uur" is a clock time with no day or part of day mentioned, it means 11:00 tomorrow');
    expect(hints('Anouk appen: "Ben je vanavond half 12 thuis?"')).toBe('"half 12" means 11:30 (so 11:30 or 23:30)');
    // Inside a question or news. Told what it means, the model left the time out of the text (eval, 16 Dec).
    expect(hints('Anouk vragen of ze vanavond om 11 uur nog wakker is')).toBe('if "om 11 uur" is a clock time with no day or part of day mentioned, it means 11:00 tomorrow');
    expect(hints('vanavond tegen Demi zeggen dat we om 10 uur bij het station afspreken')).toBe('if "om 10 uur" is a clock time with no day or part of day mentioned, it means 22:00 today');
    expect(hints('morgenochtend Bram bellen over de borrel om 6 uur')).toBe('if "om 6 uur" is a clock time with no day or part of day mentioned, it means 18:00 today');
    expect(hints('vanavond de was doen om 9 uur')).toBe('if "om 9 uur" is a clock time with no day or part of day mentioned, it means 21:00 today');
  });
});

describe('the reminder the model made', () => {
  const held = (text: string, answer: string, when = LATE, use: 'reminder' | 'deadline' = 'reminder') =>
    local(heldToWords(text, when, S)(new Date(`${answer.replace(' ', 'T')}:00+01:00`).toISOString(), use));

  it.each(['2026-11-27 11:30', '2026-11-26 11:30', '2026-11-27 20:00', '2026-11-26 20:00', '2026-11-26 22:59', '2026-11-27 23:30', '2026-11-26 23:30'])('%s becomes half past eleven tonight', (answer) => {
    for (const text of ['vanavond half 12 de oven uit', 'de oven uit vanavond om 11:30 uur', 'vanavond half 12 2 pillen innemen', 'vanavond rond half 12 Anouk appen: "Morgen om 9 uur?"']) {
      expect(held(text, answer)).toBe('2026-11-26 23:30');
    }
  });

  it('is not for the morning or for tomorrow when the clock time stands apart', () => {
    for (const answer of ['2026-11-27 11:30', '2026-11-26 11:30', '2026-11-27 20:00']) expect(held('vanavond de oven uit om half 12', answer)).toBe('2026-11-26 23:30');
    expect(held('zaterdagavond Demi ophalen om 11 uur', '2026-11-28 11:00')).toBe('2026-11-28 23:00');
  });

  it('keeps the day the model read from the calendar', () => {
    expect(held('zaterdagavond 11 uur Demi ophalen', '2026-11-28 11:00')).toBe('2026-11-28 23:00');
    expect(held('zaterdagavond 11 uur Demi ophalen', '2026-11-28 20:00')).toBe('2026-11-28 23:00');
    // After midnight the date may already be the next one: left to the model.
    expect(held('zaterdagavond 12 uur Demi ophalen', '2026-11-29 00:00')).toBe('2026-11-29 00:00');
  });

  it('stays in that part of the day when the clock time can be about something else', () => {
    const evening = '2026-11-26 20:00';
    for (const text of [
      'vanavond Bram bellen over de afspraak om 11 uur',
      'Anouk vragen of ze vanavond om 11 uur nog wakker is',
      'vanavond voor 11 uur de was uit de machine',
      'voor vanavond 11 uur de was uit de machine',
      'van 8 tot 10 uur vanavond bij Bram',
      'vanavond tussen 8 en 10 uur Bram bellen',
      'vanavond de wekker zetten op 6:30',
      'zaterdagavond Bram bellen over de afspraak om 11 uur',
    ]) {
      expect(held(text, evening, AFTERNOON), text).toBe(evening);
    }
    expect(held('vanmiddag vergadering van 3 tot 5 uur', '2026-11-26 15:00', AFTERNOON)).toBe('2026-11-26 15:00');
    // The alarm is for the morning: code does not make it half past six in the evening.
    expect(held('vanavond de wekker zetten op 6:30', '2026-11-27 06:30', LATE)).toBe('2026-11-27 06:30');
    expect(held('morgenochtend Bram bellen over de borrel om 6 uur', '2026-11-27 18:00', AFTERNOON)).toBe('2026-11-27 18:00');
    expect(held('Bram bellen over het feest vanavond om 11 uur', evening, AFTERNOON)).toBe(evening);
    // At the end of a question the time says when to ask.
    expect(held('Anouk vragen of het gelukt is vanavond half 12', evening, AFTERNOON)).toBe('2026-11-26 23:30');
  });

  it('stays when the capture says more about time', () => {
    for (const text of ['vanavond half 12 de oven uit en morgen Bram bellen', 'vanavond half 12 x en morgenochtend y', 'vanavond om 11 uur x en om half 12 y', 'vanavond half 12 x en dinsdagavond y', 'vanavond half 12 x, over 3 dagen y']) {
      expect(held(text, '2026-11-27 07:45')).toBe('2026-11-27 07:45');
    }
  });

  it('stays when what was said is over, except for the half of the day', () => {
    const after = new Date('2026-11-26T22:45:00.000Z'); // 23:45
    expect(held('vanavond half 12 de oven uit', '2026-11-26 23:30', after)).toBe('2026-11-26 23:30');
    expect(held('vanavond half 12 de oven uit', '2026-11-27 11:30', after)).toBe('2026-11-27 23:30');
  });

  it('a deadline at midnight falls on the day itself, where the app shows it', () => {
    expect(held('uiterlijk vanavond 12 uur de aangifte indienen', '2026-11-26 12:00', AFTERNOON, 'deadline')).toBe('2026-11-26');
    expect(held('uiterlijk vanavond 12 uur de aangifte indienen', '2026-11-27 00:00', AFTERNOON, 'deadline')).toBe('2026-11-26');
    expect(held('voor vanavond half 12 de aangifte indienen', '2026-11-26 11:30', AFTERNOON, 'deadline')).toBe('2026-11-26 23:30');
  });
});

describe('settle', () => {
  const answer = (item: Partial<Record<'title' | 'remindAt' | 'dueAt', string | null>>) =>
    parseSortOutput({ items: [{ title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9, ...item }] }, S);
  const sorted = (text: string, items: SortedItem[], capturedAt: Date, device: string | null = null) => settle(items, null, device, S, { text, capturedAt })[0]!;

  // What the real model answered on 16 Dec, before it got the right hints.
  it.each([
    ['vanavond om 11:30 uur oven uitzetten', LATE, '2026-11-27T11:30:00+01:00', '2026-11-26 23:30'],
    ['vanavond om 11:30 uur oven uitzetten', LATE, '2026-11-26T11:30:00+01:00', '2026-11-26 23:30'],
    ['oven uitzetten vanavond om 11:30 uur', LATE, '2026-11-27T11:30:00+01:00', '2026-11-26 23:30'],
    ['vanavond 11 uur oven uitzetten', LATE, '2026-11-26T22:59:00+01:00', '2026-11-26 23:00'],
    ['vanavond 11 uur oven uitzetten', LATE, '2026-11-26T22:00:00+01:00', '2026-11-26 23:00'],
    ['vanavond 11:30 uur de oven uitzetten', AFTERNOON, '2026-11-26T20:00:00+01:00', '2026-11-26 23:30'],
    ['om 11 uur vanavond Bram bellen', AFTERNOON, '2026-11-26T20:00:00+01:00', '2026-11-26 23:00'],
    ['vanavond 12 uur de taart uit de vriezer halen', AFTERNOON, '2026-11-26T12:00:00+01:00', '2026-11-27 00:00'],
  ])('puts a wrong answer right: %s (%s, %s)', (text, when, remindAt, expected) => {
    expect(local(sorted(text, answer({ remindAt }), when).remindAt!)).toBe(expected);
  });

  it('does the same for a deadline with a clock time, and leaves one that is only a day', () => {
    expect(sorted('uiterlijk vanavond 12 uur de aangifte indienen', answer({ dueAt: '2026-11-26T12:00:00+01:00' }), AFTERNOON).dueAt).toBe('2026-11-26');
    expect(sorted('uiterlijk vanavond half 12 de aangifte indienen', answer({ dueAt: '2026-11-26' }), AFTERNOON).dueAt).toBe('2026-11-26');
  });

  it('makes no reminder where the model made none', () => {
    expect(sorted('Anouk vragen of ze vanavond om 11 uur nog wakker is', answer({}), AFTERNOON)).toMatchObject({ remindAt: null, dueAt: null });
  });

  it('leaves the time the phone worked out alone', () => {
    const device = '2026-11-26T13:13:00.000Z';
    expect(sorted('over 10 minuten kijken wat er vanavond om 11 uur is', answer({ remindAt: '2026-11-26T14:13:00+01:00' }), AFTERNOON, device).remindAt).toBe(device);
  });
});
