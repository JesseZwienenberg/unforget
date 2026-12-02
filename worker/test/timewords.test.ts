// A thought may lose only the time words the sorter turned into its reminder or deadline.
import { describe, expect, it } from 'vitest';
import { withoutTimeWords } from '../src/sort/timewords';

describe('time words left out of a thought', () => {
  it('takes the time out at the start, in the middle or at the end', () => {
    expect(withoutTimeWords('Om 5 uur Demi vragen of het allemaal gelukt is', 'Demi vragen of het allemaal gelukt is')).toBe('Demi vragen of het allemaal gelukt is');
    expect(withoutTimeWords('Annika vanavond vertellen over het project', 'Annika vertellen over het project')).toBe('Annika vertellen over het project');
    expect(withoutTimeWords('Demi vragen of het gelukt is, om 17:00', 'Demi vragen of het gelukt is')).toBe('Demi vragen of het gelukt is');
    expect(withoutTimeWords('tomorrow morning ask Bram how the move went', 'ask Bram how the move went')).toBe('ask Bram how the move went');
    expect(withoutTimeWords("vrijdag 's avonds Bram vragen naar zijn nieuwe baan", 'Bram vragen naar zijn nieuwe baan')).toBe('Bram vragen naar zijn nieuwe baan');
    expect(withoutTimeWords('morgen om half vijf Annika vragen hoe het ging', 'Annika vragen hoe het ging')).toBe('Annika vragen hoe het ging');
  });

  it('keeps everything else exactly: punctuation, capitals, line breaks', () => {
    expect(withoutTimeWords('Om 5 uur: Demi vragen, echt waar!', 'demi vragen echt waar')).toBe('Demi vragen, echt waar!');
    expect(withoutTimeWords('morgen Demi vragen\nen ook Bram  bellen', 'Demi vragen en ook Bram bellen')).toBe('Demi vragen\nen ook Bram  bellen');
    expect(withoutTimeWords('Demi vragen – om 5 uur', 'Demi vragen')).toBe('Demi vragen');
  });

  it('only the time: a time word that is part of the thought may stay', () => {
    // The first "morgen" is when; the second is what he wants to ask.
    expect(withoutTimeWords('morgen Demi vragen of ze morgen kan', 'Demi vragen of ze morgen kan')).toBe('Demi vragen of ze morgen kan');
  });

  it('refuses anything but taking out time words', () => {
    // Nothing taken out.
    expect(withoutTimeWords('Demi vragen of het gelukt is', 'Demi vragen of het gelukt is')).toBeNull();
    // A name or another word taken out too.
    expect(withoutTimeWords('Om 5 uur Demi vragen of het gelukt is', 'vragen of het gelukt is')).toBeNull();
    expect(withoutTimeWords('Om 5 uur Demi vragen of het echt gelukt is', 'Demi vragen of het gelukt is')).toBeNull();
    // Reworded, or words added.
    expect(withoutTimeWords('Om 5 uur Demi vragen of het gelukt is', 'Demi vragen of alles gelukt is')).toBeNull();
    expect(withoutTimeWords('Om 5 uur Demi vragen', 'Demi vragen hoe het ging')).toBeNull();
    // Only filler went ("om de", "the"): no time word that says when.
    expect(withoutTimeWords('Demi vragen om de sleutel', 'Demi vragen sleutel')).toBeNull();
    // Everything taken out.
    expect(withoutTimeWords('morgen om 5 uur', '')).toBeNull();
  });
});
