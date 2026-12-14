// "een zak chips" is a bag of crisps: the model sometimes answers quantity 1 for it.
// A quantity of 1 is kept only when the capture says the number.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';
import { settle } from '../src/sort/apply';
import type { SortedItem } from '../src/sort/output';

const S = DEFAULT_SETTINGS;
const grocery = (name: string, quantity: number | null): SortedItem => ({
  title: name,
  list: 'groceries',
  topic: null,
  remindAt: null,
  dueAt: null,
  grocery: { canonicalName: name, displayName: name, quantity, section: 'Food' },
  confidence: 0.95,
});
const quantities = (text: string, items: SortedItem[]) => settle(items, null, null, S, { text }).map((i) => i.grocery?.quantity ?? null);

describe('a quantity of one', () => {
  it('is dropped when the capture only has an article', () => {
    expect(quantities('diepvriespizza, cola en een zak chips', [grocery('pizza', null), grocery('cola', null), grocery('chips', 1)])).toEqual([null, null, null]);
    expect(quantities('a bag of crisps', [grocery('crisps', 1)])).toEqual([null]);
  });

  it('stays when the capture says the number', () => {
    for (const text of ['1 zak chips', 'chips 1x', 'één zak chips', 'one bag of crisps', 'eentje chips', 'chips 1, cola 2'])
      expect(quantities(text, [grocery('chips', 1)]), text).toEqual([1]);
  });

  it('is not read from a larger or decimal number', () => {
    expect(quantities('10 eieren en een zak chips', [grocery('egg', 10), grocery('chips', 1)])).toEqual([10, null]);
    expect(quantities('1,5 liter melk en een brood', [grocery('milk', null), grocery('bread', 1)])).toEqual([null, null]);
  });

  it('leaves other quantities alone', () => {
    expect(quantities('2 cola zero and wc papier', [grocery('cola zero', 2), grocery('toilet paper', null)])).toEqual([2, null]);
  });
});
