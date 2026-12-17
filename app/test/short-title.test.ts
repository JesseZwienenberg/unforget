import { describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Item } from '$shared/types';
import { itemLabel, opensInFull, popupHeading } from '../src/lib/views';

const LONG = 'vragen of ze zin heeft om in het voorjaar een weekend naar Lissabon te gaan, misschien rond haar verjaardag';
let n = 0;
const item = (text: string, patch: Partial<Item> = {}): Item => ({
  ...createCapture(text, 'typed', new Date('2026-11-30T15:00:00.000Z'), DEFAULT_SETTINGS, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, []).item,
  ...patch,
});

describe('a thought with a short title typed by hand', () => {
  it('shows that title on its row and in its popup, before the one Unforget made', () => {
    const own = item(`t Anouk: ${LONG}`, { headline: 'Weekend in Lissabon', shortTitle: 'Lissabon-plan' });
    expect(itemLabel(own)).toBe('Lissabon-plan');
    expect(popupHeading(own)).toBe('Lissabon-plan');
  });

  it('also on a short thought, which otherwise shows its own text', () => {
    expect(itemLabel(item('t Anouk: film?', { shortTitle: 'Bioscoop' }))).toBe('Bioscoop');
    expect(itemLabel(item('t Anouk: film?'))).toBe('Film?');
    expect(popupHeading(item('t Anouk: film?'))).toBeNull();
  });

  it('without one, a long thought shows the title Unforget made', () => {
    expect(popupHeading(item(`t Anouk: ${LONG}`, { headline: 'Weekend in Lissabon' }))).toBe('Weekend in Lissabon');
    expect(itemLabel(item(`t Anouk: ${LONG}`, { headline: 'Weekend in Lissabon', shortTitle: null }))).toBe('Weekend in Lissabon');
  });
});

describe('a long Personal or Work item', () => {
  const MESSAGE = 'Send Anouk message: "Hey are you free this weekend? Maybe a run and a restaurant in the evening?"';

  it('shows its short title on the row and opens in full first', () => {
    for (const prefix of ['p', 'w']) {
      const todo = item(`${prefix} ${MESSAGE}`, { headline: 'Message Anouk about the weekend' });
      expect(itemLabel(todo)).toBe('Message Anouk about the weekend');
      expect(popupHeading(todo)).toBe('Message Anouk about the weekend');
      expect(opensInFull(todo)).toBe(true);
    }
  });

  it('shows its first words until the short title arrives', () => {
    const todo = item(`p ${MESSAGE}`);
    expect(itemLabel(todo)).toBe('Send Anouk message: "Hey are you free this…');
    expect(popupHeading(todo)).toBeNull();
    expect(opensInFull(todo)).toBe(true);
  });

  it('a short to-do shows its text and goes straight to the edit sheet, unless it has a title typed by hand', () => {
    expect(itemLabel(item('p Anouk appen'))).toBe('Anouk appen');
    expect(opensInFull(item('p Anouk appen'))).toBe(false);
    expect(opensInFull(item('p Anouk appen', { headline: 'Oud' }))).toBe(false);
    const own = item('p Anouk appen', { shortTitle: 'Weekend' });
    expect(itemLabel(own)).toBe('Weekend');
    expect(opensInFull(own)).toBe(true);
  });

  it('anything with a reminder opens in full first, because that is where it is snoozed; a deadline does not', () => {
    const remindAt = '2026-12-18T17:00:00.000Z';
    expect(opensInFull(item('p Anouk appen', { remindAt }))).toBe(true);
    expect(opensInFull(item('g melk', { remindAt }))).toBe(true);
    expect(opensInFull(item('p Anouk appen', { dueAt: '2026-12-18' }))).toBe(false);
  });

  it('groceries never: they show their name and quantity, and open the edit sheet', () => {
    const grocery = item(`g ${MESSAGE}`, { headline: 'X', shortTitle: 'Y' });
    expect(itemLabel(grocery)).toBe(grocery.title);
    expect(opensInFull(grocery)).toBe(false);
  });

  it('every thought opens in full, long or short', () => {
    expect(opensInFull(item('t Anouk: film?'))).toBe(true);
  });
});
