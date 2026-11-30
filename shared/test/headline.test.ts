import { describe, expect, it } from 'vitest';
import { firstWords, needsHeadline, wordCount } from '../src/headline';

describe('which thoughts get a short title', () => {
  it('more than 10 words, about one line on the phone', () => {
    expect(needsHeadline('een twee drie vier vijf zes zeven acht negen tien')).toBe(false);
    expect(needsHeadline('een twee drie vier vijf zes zeven acht negen tien elf')).toBe(true);
    expect(needsHeadline('  een\ttwee\ndrie  ')).toBe(false);
    expect(wordCount('  een\ttwee\ndrie  ')).toBe(3);
    expect(wordCount('')).toBe(0);
  });

  it('shows the first words until the title is there', () => {
    expect(firstWords('vragen hoe de presentatie bij de klant is gegaan, ze was er nerveus voor')).toBe('vragen hoe de presentatie bij de klant is…');
    expect(firstWords('kort')).toBe('kort');
  });
});
