import { describe, expect, it } from 'vitest';
import { firstWords, needsHeadline, shortTitleOf, wordCount } from '../src/headline';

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

describe('the short title shown for an item', () => {
  const LONG = 'Send Annika message: "Hey are you free this weekend, maybe a run and dinner?"';

  it('a long thought, Personal or Work item shows the model title once it is there', () => {
    for (const list of ['thoughts', 'personal', 'work'] as const) {
      expect(shortTitleOf({ list, title: LONG, headline: 'Message Annika about the weekend' })).toBe('Message Annika about the weekend');
      expect(shortTitleOf({ list, title: LONG })).toBeNull();
    }
  });

  it('a short text is its own title, and a stale model title on it is ignored', () => {
    expect(shortTitleOf({ list: 'personal', title: 'Annika appen', headline: 'Oud' })).toBeNull();
  });

  it('a title typed by hand always wins, also on a short text', () => {
    expect(shortTitleOf({ list: 'work', title: LONG, headline: 'Model', shortTitle: 'Mine' })).toBe('Mine');
    expect(shortTitleOf({ list: 'personal', title: 'kort', shortTitle: 'Mine' })).toBe('Mine');
  });

  it('groceries never get one', () => {
    expect(shortTitleOf({ list: 'groceries', title: LONG, headline: 'X', shortTitle: 'Y' })).toBeNull();
  });
});
