import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, OLD_GROCERY_SECTIONS, sectionFor, withDefaults } from '../src/settings';

describe('grocery sections by store', () => {
  it('has four simple sections by default', () => {
    expect(DEFAULT_SETTINGS.grocerySections).toEqual(['Food', 'Household', 'Drugstore', 'Other']);
  });

  it('replaces a stored copy of the old default list, untouched, with the new one', () => {
    expect(withDefaults({ grocerySections: OLD_GROCERY_SECTIONS }).grocerySections).toEqual(DEFAULT_SETTINGS.grocerySections);
  });

  it('keeps a list Jesse edited himself', () => {
    const edited = OLD_GROCERY_SECTIONS.filter((s) => s !== 'Frozen');
    expect(withDefaults({ grocerySections: edited }).grocerySections).toEqual(edited);
    expect(withDefaults({ grocerySections: ['Supermarket', 'Gamma'] }).grocerySections).toEqual(['Supermarket', 'Gamma']);
  });

  it('maps every old section to a new one', () => {
    const sections = DEFAULT_SETTINGS.grocerySections;
    const mapped = Object.fromEntries(OLD_GROCERY_SECTIONS.map((s) => [s, sectionFor(s, sections)]));
    expect(mapped).toEqual({
      'Fruit & vegetables': 'Food',
      'Bread & bakery': 'Food',
      'Dairy & eggs': 'Food',
      'Cheese & deli': 'Food',
      'Meat & fish': 'Food',
      Frozen: 'Food',
      Pantry: 'Food',
      Drinks: 'Food',
      Snacks: 'Food',
      Household: 'Household',
      'Personal care': 'Drugstore',
      Other: 'Other',
    });
  });

  it('puts unknown or missing sections under Other, or the last section without Other', () => {
    expect(sectionFor('Nonsense', ['Food', 'Other'])).toBe('Other');
    expect(sectionFor(null, ['Food', 'Other'])).toBe('Other');
    expect(sectionFor('Snacks', ['Supermarket', 'Gamma'])).toBe('Gamma');
  });
});
