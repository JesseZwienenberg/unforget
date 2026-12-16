import { describe, expect, it } from 'vitest';
import { DAY_CENTS, limitFor, resultsName, RUN_CENTS, setsIn, spentBefore } from './eval-limit.mjs';

const NOW = new Date('2026-12-16T12:00:00Z');
const artifact = (name, created_at) => ({ name, created_at });

describe('what a run with the real AI may cost', () => {
  it('does only the sets that are named', () => {
    expect(setsIn('eval sorting')).toEqual(['sorting']);
    expect(setsIn('eval titles covers titles')).toEqual(['titles', 'covers']);
    expect(setsIn('Heard, tidy')).toEqual(['heard', 'tidy']);
    expect(() => setsIn('eval')).toThrow(/which sets/);
    expect(() => setsIn('eval everything')).toThrow(/no set called everything/);
    expect(() => setsIn('eval sorting; rm -rf /')).toThrow();
  });

  it('adds up what earlier runs cost in the last 24 hours, from the names of their results', () => {
    const runs = [
      artifact(resultsName(4.213, false), '2026-12-16T08:00:00Z'),
      artifact(resultsName(0.2, false), '2026-12-15T12:00:01Z'),
      artifact(resultsName(4.9, false), '2026-12-15T11:59:59Z'), // over a day ago
      artifact(resultsName(21, true), '2026-12-16T09:00:00Z'), // Jesse's own choice
      artifact('github-pages', '2026-12-16T10:00:00Z'),
      artifact('eval-results', '2026-12-16T06:00:00Z'), // from before this limit
    ];
    expect(spentBefore(runs, NOW)).toBeCloseTo(4.41);
    expect(spentBefore([], NOW)).toBe(0);
  });

  it('stops at the limit of a run, and at what is left of the day', () => {
    const auto = (spent) => limitFor({ byHand: false, asked: '50', spent });
    expect(auto(0)).toBe(RUN_CENTS);
    expect(auto(4.4)).toBe(RUN_CENTS);
    expect(auto(7.5)).toBe(2.5);
    expect(() => auto(9.8)).toThrow(/ask Jesse/);
    expect(() => auto(DAY_CENTS + 3)).toThrow(/ask Jesse/);
  });

  it('by hand Jesse decides, up to a dollar', () => {
    const own = (asked) => limitFor({ byHand: true, asked, spent: 9 });
    expect(own('25')).toBe(25);
    for (const odd of ['', '0', '-5', '101', 'veel', undefined]) expect(() => own(odd)).toThrow(/cents/);
  });
});
