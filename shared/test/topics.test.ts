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

describe('Info the device files by itself', () => {
  const info = (text: string, infoTopics: string[] = [], topics: string[] = []) => createCapture(text, 'typed', NOW, DEFAULT_SETTINGS, newId, topics, infoTopics).item;

  it('files "c …" under Info, final at once, so the sorter never sees it', () => {
    const item = info('c parkeercode kantoor 4821#');
    expect(item).toMatchObject({ list: 'info', title: 'Parkeercode kantoor 4821#', topic: null, provisional: false, remindAt: null });
  });

  it('"c Office: …" names a group, in the spelling Info already uses', () => {
    expect(info('c Kantoor: parkeercode 4821#')).toMatchObject({ list: 'info', topic: 'Kantoor', title: 'Parkeercode 4821#' });
    expect(info('C kantoor: wifi Gast-2026', ['Kantoor'])).toMatchObject({ list: 'info', topic: 'Kantoor', title: 'Wifi Gast-2026' });
  });

  it('keeps the text as typed: no time is read from it', () => {
    expect(info('c alarm over 10 min uit: 1234')).toMatchObject({ list: 'info', remindAt: null });
  });

  it('never catches an English sentence that starts with "I", nor a group without the prefix', () => {
    expect(info('I need to call mom')).toMatchObject({ list: 'personal', provisional: true });
    expect(info('i need to call mom')).toMatchObject({ list: 'personal', provisional: true });
    expect(info('Kantoor: parkeercode 4821#', ['Kantoor'])).toMatchObject({ provisional: true });
    expect(info('C-vitamine kopen')).toMatchObject({ provisional: true });
  });

  it('Info topics and thought topics are kept apart', () => {
    const items = [
      { ...info('c Kantoor: code 1'), updatedAt: '2026-11-30T11:00:00.000Z' },
      { ...capture('t Annika: iets'), updatedAt: '2026-11-30T11:01:00.000Z' },
    ];
    expect(knownTopics(items)).toEqual(['Annika']);
    expect(knownTopics(items, 'info')).toEqual(['Kantoor']);
    // A thought topic does not make "Kantoor: …" Info, and an Info topic does not make it a thought.
    expect(info('Kantoor: iets', [], ['Annika'])).toMatchObject({ provisional: true });
  });

  it('"t …" still makes a thought, and the Info prefix wins only for itself', () => {
    expect(info('t Annika: iets')).toMatchObject({ list: 'thoughts', topic: 'Annika' });
    expect(deviceThought('c Kantoor: code', P, ['Kantoor'])).toBeNull();
  });
});
