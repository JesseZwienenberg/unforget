import { describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Item } from '$shared/types';
import { itemLabel, thoughtHeading } from '../src/lib/views';

const LONG = 'vragen of ze zin heeft om in het voorjaar een weekend naar Lissabon te gaan, misschien rond haar verjaardag';
let n = 0;
const item = (text: string, patch: Partial<Item> = {}): Item => ({
  ...createCapture(text, 'typed', new Date('2026-11-30T15:00:00.000Z'), DEFAULT_SETTINGS, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, []).item,
  ...patch,
});

describe('a thought with a short title typed by hand', () => {
  it('shows that title on its row and in its popup, before the one Unforget made', () => {
    const own = item(`t Annika: ${LONG}`, { headline: 'Weekend in Lissabon', shortTitle: 'Lissabon-plan' });
    expect(itemLabel(own)).toBe('Lissabon-plan');
    expect(thoughtHeading(own)).toBe('Lissabon-plan');
  });

  it('also on a short thought, which otherwise shows its own text', () => {
    expect(itemLabel(item('t Annika: film?', { shortTitle: 'Bioscoop' }))).toBe('Bioscoop');
    expect(itemLabel(item('t Annika: film?'))).toBe('Film?');
    expect(thoughtHeading(item('t Annika: film?'))).toBeNull();
  });

  it('without one, a long thought shows the title Unforget made', () => {
    expect(thoughtHeading(item(`t Annika: ${LONG}`, { headline: 'Weekend in Lissabon' }))).toBe('Weekend in Lissabon');
    expect(itemLabel(item(`t Annika: ${LONG}`, { headline: 'Weekend in Lissabon', shortTitle: null }))).toBe('Weekend in Lissabon');
  });
});
