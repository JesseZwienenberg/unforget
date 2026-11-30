import { describe, expect, it } from 'vitest';
import { createCapture } from '../src/capture';
import { DEFAULT_SETTINGS } from '../src/settings';
import { cleanTopic, deviceThought, knownTopics, matchTopic, splitTopic } from '../src/topics';
import type { Item } from '../src/types';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = new Date('2026-11-30T11:00:00.000Z');
const P = DEFAULT_SETTINGS.prefixes;
const capture = (text: string, topics: string[] = []) => createCapture(text, 'typed', NOW, DEFAULT_SETTINGS, newId, topics).item;

function thought(topic: string | null, updatedAt: string, patch: Partial<Item> = {}): Item {
  return { ...capture('t iets'), topic, updatedAt, ...patch };
}

describe('topics', () => {
  it('splits "Topic: text", but not times, links or sentences', () => {
    expect(splitTopic('Annika: vragen hoe het ging')).toEqual({ topic: 'Annika', rest: 'vragen hoe het ging' });
    expect(splitTopic('  padel  :   nieuwe grip kopen ')).toEqual({ topic: 'padel', rest: 'nieuwe grip kopen' });
    expect(splitTopic('Annika en ik: weekendje weg')).toEqual({ topic: 'Annika en ik', rest: 'weekendje weg' });
    expect(splitTopic('om 14:30 bellen')).toBeNull();
    expect(splitTopic('https://example.com/a')).toBeNull();
    expect(splitTopic('dit is echt een hele zin: met een dubbele punt')).toBeNull();
    expect(splitTopic('Annika:')).toBeNull();
    expect(splitTopic('Annika:zonder spatie')).toBeNull();
  });

  it('tidies topic names, and an empty one is no topic', () => {
    expect(cleanTopic('  Annika   B. ')).toBe('Annika B.');
    expect(cleanTopic('   ')).toBeNull();
    expect(cleanTopic(null)).toBeNull();
    expect(cleanTopic('x'.repeat(80))).toHaveLength(60);
  });

  it('knows the topics in use, newest first, in their latest spelling, ignoring case', () => {
    const items = [
      thought('annika', '2026-11-28T10:00:00.000Z'),
      thought('Padel', '2026-11-29T10:00:00.000Z'),
      thought('Annika', '2026-11-30T09:00:00.000Z'),
      thought(null, '2026-11-30T10:00:00.000Z'),
      thought('Old', '2026-11-30T10:00:00.000Z', { deletedAt: '2026-11-30T10:00:00.000Z' }),
      { ...capture('p iets'), topic: 'Not a thought' },
    ];
    expect(knownTopics(items)).toEqual(['Annika', 'Padel']);
    expect(matchTopic('ANNIKA ', ['Annika', 'Padel'])).toBe('Annika');
    expect(matchTopic('Bram', ['Annika'])).toBeNull();
  });
});

describe('thoughts the device files by itself', () => {
  it('the Thoughts prefix makes a thought, with a topic when one is named', () => {
    expect(deviceThought('t Annika: vragen hoe het ging', P, [])).toEqual({ topic: 'Annika', text: 'vragen hoe het ging' });
    expect(deviceThought('T annika: nog iets', P, ['Annika'])).toEqual({ topic: 'Annika', text: 'nog iets' });
    expect(deviceThought('t gewoon een gedachte', P, [])).toEqual({ topic: null, text: 'gewoon een gedachte' });
  });

  it('"Topic: …" without a prefix only counts for a topic that already exists', () => {
    expect(deviceThought('annika: samen naar de film?', P, ['Annika'])).toEqual({ topic: 'Annika', text: 'samen naar de film?' });
    // A new name before a colon goes to the sorter: this one is a to-do with a time.
    expect(deviceThought('Tandarts: bel morgen om 9', P, ['Annika'])).toBeNull();
    expect(deviceThought('p Annika: cadeau kopen', P, ['Annika'])).toBeNull(); // another prefix wins
    expect(deviceThought('gewoon iets', P, ['Annika'])).toBeNull();
  });

  it('a thought is final at once: not provisional, words kept, no reminder read from them', () => {
    const item = capture('Annika: we hadden het over 2 uur durende films', ['Annika']);
    expect(item).toMatchObject({ list: 'thoughts', topic: 'Annika', title: 'We hadden het over 2 uur durende films', remindAt: null, provisional: false });
    const plain = capture('t over een kwartier begint de film');
    expect(plain).toMatchObject({ list: 'thoughts', topic: null, title: 'Over een kwartier begint de film', remindAt: null, provisional: false });
  });

  it('everything else stays as before: provisional, for the sorter', () => {
    const item = capture('in 10 min oven uit', ['Annika']);
    expect(item).toMatchObject({ list: 'personal', provisional: true, title: 'Oven uit' });
    expect('topic' in item).toBe(false);
    expect(capture('Tandarts: bel morgen', ['Annika'])).toMatchObject({ list: 'personal', provisional: true });
  });
});
