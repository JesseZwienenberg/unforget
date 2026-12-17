// What Jesse puts in brackets is a detail of the same task: the capture stays one item
// (the prompt's job) and the brackets' words reach its title (checked by code here).
// CI never calls the real model: the model's answers are written out by hand.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { bracketedPassages } from '../../shared/src/text';
import { settle } from '../src/sort/apply';
import type { SortedItem } from '../src/sort/output';
import { SYSTEM_PROMPT } from '../src/sort/prompt';
import { holdsWords } from '../src/sort/timewords';

const S = DEFAULT_SETTINGS;
const base: SortedItem = { title: 'x', list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.9 };
const MONDAY_9 = '2026-11-30T09:00:00+01:00';
const KOPPEL = 'koppelmaatjes uitzoeken (Mevrouw Jansen bellen)';

const title = (item: Partial<SortedItem>, text: string, fixedList: SortedItem['list'] | null = null) =>
  settle([{ ...base, ...item }], fixedList, null, S, { text })[0]!.title;

describe('bracketed passages', () => {
  it('finds each passage in round brackets, without the brackets', () => {
    expect(bracketedPassages(KOPPEL)).toEqual(['Mevrouw Jansen bellen']);
    expect(bracketedPassages('a (b) c ( d e ) f')).toEqual(['b', 'd e']);
  });

  it('ignores smileys, empty brackets and a bracket that is never closed', () => {
    expect(bracketedPassages('leuk :) en (  ) en (nog open')).toEqual([]);
  });
});

describe('holdsWords', () => {
  it('ignores capitals, punctuation and small words', () => {
    expect(holdsWords('Koppelmaatjes uitzoeken, mevrouw jansen bellen.', 'Mevrouw Jansen bellen', false)).toBe(true);
    expect(holdsWords('Huisarts bellen', 'de huisarts bellen', false)).toBe(true);
    expect(holdsWords('Koppelmaatjes uitzoeken', 'Mevrouw Jansen bellen', false)).toBe(false);
  });

  it('lets time words go only when they became a reminder or deadline', () => {
    expect(holdsWords('Tandarts bellen', 'maandag 9:00', true)).toBe(true);
    expect(holdsWords('Was ophangen', 'over 10 minuten', true)).toBe(true);
    expect(holdsWords('Tandarts bellen', 'maandag 9:00', false)).toBe(false);
  });

  it('never treats a phone number as a time', () => {
    expect(holdsWords('Garage bellen', '0612345678', true)).toBe(false);
  });
});

describe('settling a capture with brackets', () => {
  it('adds the passage back when the model dropped it', () => {
    expect(title({ title: 'koppelmaatjes uitzoeken', list: 'work' }, KOPPEL)).toBe(KOPPEL.replace('k', 'K'));
  });

  it('keeps the model title when it holds the words, with or without the brackets', () => {
    expect(title({ title: KOPPEL, list: 'work' }, KOPPEL)).toBe('Koppelmaatjes uitzoeken (Mevrouw Jansen bellen)');
    expect(title({ title: 'koppelmaatjes uitzoeken, Mevrouw Jansen bellen' }, KOPPEL)).toBe('Koppelmaatjes uitzoeken, Mevrouw Jansen bellen');
  });

  it('also when a prefix chose the list', () => {
    expect(title({ title: 'koppelmaatjes uitzoeken', list: 'personal' }, KOPPEL, 'work')).toBe('Koppelmaatjes uitzoeken (Mevrouw Jansen bellen)');
  });

  it('leaves out a passage that only said when, once it is the reminder', () => {
    const text = 'tandarts bellen (maandag 9:00)';
    expect(title({ title: 'tandarts bellen', remindAt: MONDAY_9 }, text)).toBe('Tandarts bellen');
    // Without a reminder those words were not used for anything, so they stay.
    expect(title({ title: 'tandarts bellen' }, text)).toBe('Tandarts bellen (maandag 9:00)');
  });

  it('keeps a detail next to the time it was written with', () => {
    const text = 'tandarts bellen (maandag 9:00, vragen naar de rekening)';
    expect(title({ title: 'tandarts bellen, vragen naar de rekening', remindAt: MONDAY_9 }, text)).toBe('Tandarts bellen, vragen naar de rekening');
    expect(title({ title: 'tandarts bellen', remindAt: MONDAY_9 }, text)).toBe('Tandarts bellen (maandag 9:00, vragen naar de rekening)');
  });

  it('adds back only the passages that went missing, in order', () => {
    const text = 'offerte aanvragen (bij Bouwmans) en kozijnen opmeten (eerst de achterkant)';
    expect(title({ title: 'offerte aanvragen bij Bouwmans en kozijnen opmeten' }, text)).toBe(
      'Offerte aanvragen bij Bouwmans en kozijnen opmeten (eerst de achterkant)',
    );
  });

  it('leaves thoughts, Info, groceries and split captures alone', () => {
    // A thought keeps the capture word for word anyway, and Info keeps it as typed.
    expect(title({ title: 'iets', list: 'thoughts', topic: 'Anouk' }, 'Anouk vragen (over de film)')).toBe('Anouk vragen (over de film)');
    expect(title({ title: 'pincode printer 0420', list: 'info', topic: 'Kantoor' }, 'pincode printer 0420 (nieuw)')).toBe('Pincode printer 0420 (nieuw)');
    const grocery = { canonicalName: 'milk', displayName: 'melk', quantity: null, section: 'Dairy & eggs' };
    expect(title({ title: 'melk', list: 'groceries', grocery }, 'melk (halfvol)')).toBe('Melk');
    // Next to groceries the brackets may belong to a grocery ("melk (halfvol)").
    const two = settle([{ ...base, title: 'melk', list: 'groceries', grocery }, { ...base, title: 'tandarts bellen' }], null, null, S, {
      text: 'melk (halfvol) en tandarts bellen',
    });
    expect(two.map((i) => i.title)).toEqual(['Melk', 'Tandarts bellen']);
  });

  it('a capture the model split anyway is one item, brackets and all', () => {
    const one = settle([{ ...base, title: 'tandarts bellen' }, { ...base, title: 'fiets maken' }], null, null, S, {
      text: 'tandarts bellen (rekening) en fiets maken',
    });
    expect(one.map((i) => i.title)).toEqual(['Tandarts bellen (rekening) en fiets maken']);
  });

  it('the prompt splits only groceries, and keeps brackets inside the one item', () => {
    expect(SYSTEM_PROMPT).toContain('Only groceries are split');
    expect(SYSTEM_PROMPT).toContain('"offerte schilder aanvragen (eerst kozijnen opmeten)"');
  });
});
