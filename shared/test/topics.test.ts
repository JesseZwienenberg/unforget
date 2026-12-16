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
    expect(splitTopic('Anouk: vragen hoe het ging')).toEqual({ topic: 'Anouk', rest: 'vragen hoe het ging' });
    expect(splitTopic('  padel  :   nieuwe grip kopen ')).toEqual({ topic: 'padel', rest: 'nieuwe grip kopen' });
    expect(splitTopic('Anouk en ik: weekendje weg')).toEqual({ topic: 'Anouk en ik', rest: 'weekendje weg' });
    expect(splitTopic('om 14:30 bellen')).toBeNull();
    expect(splitTopic('https://example.com/a')).toBeNull();
    expect(splitTopic('dit is echt een hele zin: met een dubbele punt')).toBeNull();
    expect(splitTopic('Anouk:')).toBeNull();
    expect(splitTopic('Anouk:zonder spatie')).toBeNull();
  });

  it('tidies topic names, and an empty one is no topic', () => {
    expect(cleanTopic('  Anouk   B. ')).toBe('Anouk B.');
    expect(cleanTopic('   ')).toBeNull();
    expect(cleanTopic(null)).toBeNull();
    expect(cleanTopic('x'.repeat(80))).toHaveLength(60);
  });

  it('knows the topics in use, newest first, in their latest spelling, ignoring case', () => {
    const items = [
      thought('anouk', '2026-11-28T10:00:00.000Z'),
      thought('Padel', '2026-11-29T10:00:00.000Z'),
      thought('Anouk', '2026-11-30T09:00:00.000Z'),
      thought(null, '2026-11-30T10:00:00.000Z'),
      thought('Old', '2026-11-30T10:00:00.000Z', { deletedAt: '2026-11-30T10:00:00.000Z' }),
      { ...capture('p iets'), topic: 'Not a thought' },
    ];
    expect(knownTopics(items)).toEqual(['Anouk', 'Padel']);
    expect(matchTopic('ANOUK ', ['Anouk', 'Padel'])).toBe('Anouk');
    expect(matchTopic('Bram', ['Anouk'])).toBeNull();
  });
});

describe('thoughts the device files by itself', () => {
  it('the Thoughts prefix makes a thought, with a topic when one is named', () => {
    expect(deviceThought('t Anouk: vragen hoe het ging', P, [])).toEqual({ topic: 'Anouk', text: 'vragen hoe het ging' });
    expect(deviceThought('T anouk: nog iets', P, ['Anouk'])).toEqual({ topic: 'Anouk', text: 'nog iets' });
    expect(deviceThought('t gewoon een gedachte', P, [])).toEqual({ topic: null, text: 'gewoon een gedachte' });
  });

  it('"Topic: …" without a prefix only counts for a topic that already exists', () => {
    expect(deviceThought('anouk: samen naar de film?', P, ['Anouk'])).toEqual({ topic: 'Anouk', text: 'samen naar de film?' });
    // A new name before a colon goes to the sorter: this one is a to-do with a time.
    expect(deviceThought('Tandarts: bel morgen om 9', P, ['Anouk'])).toBeNull();
    expect(deviceThought('p Anouk: cadeau kopen', P, ['Anouk'])).toBeNull(); // another prefix wins
    expect(deviceThought('gewoon iets', P, ['Anouk'])).toBeNull();
  });

  it('a thought is final at once: not provisional, words kept, no reminder read from them', () => {
    const item = capture('Anouk: we hadden het over 2 uur durende films', ['Anouk']);
    expect(item).toMatchObject({ list: 'thoughts', topic: 'Anouk', title: 'We hadden het over 2 uur durende films', remindAt: null, provisional: false });
    const plain = capture('t over een kwartier begint de film');
    expect(plain).toMatchObject({ list: 'thoughts', topic: null, title: 'Over een kwartier begint de film', remindAt: null, provisional: false });
  });

  it('everything else stays as before: provisional, for the sorter', () => {
    const item = capture('in 10 min oven uit', ['Anouk']);
    expect(item).toMatchObject({ list: 'personal', provisional: true, title: 'Oven uit' });
    expect('topic' in item).toBe(false);
    expect(capture('Tandarts: bel morgen', ['Anouk'])).toMatchObject({ list: 'personal', provisional: true });
  });
});

describe('Info the device files by itself', () => {
  const info = (text: string, infoTopics: string[] = [], topics: string[] = []) => createCapture(text, 'typed', NOW, DEFAULT_SETTINGS, newId, topics, infoTopics).item;

  it('files "c …" under Info, final at once, so the sorter never sees it', () => {
    const item = info('c huissleutel ligt bij de buren');
    expect(item).toMatchObject({ list: 'info', title: 'Huissleutel ligt bij de buren', topic: null, provisional: false, remindAt: null });
  });

  it('puts a code under Codes by itself', () => {
    expect(info('c fietsslot 4821')).toMatchObject({ list: 'info', topic: 'Codes', title: 'Fietsslot 4821', provisional: false, remindAt: null });
    expect(info('c parkeercode kantoor 4821#', ['Kantoor'])).toMatchObject({ topic: 'Codes', title: 'Parkeercode kantoor 4821#' });
    expect(info('c alarm over 10 min uit: 1234')).toMatchObject({ topic: 'Codes', remindAt: null });
    expect(info('c kenteken leaseauto 31-XKB-7')).toMatchObject({ topic: null });
  });

  it('"c Fietsslot: 4821" names the code, not a group; a group that exists stays a group', () => {
    expect(info('c Fietsslot: 4821')).toMatchObject({ topic: 'Codes', title: 'Fietsslot: 4821' });
    expect(info('c wifi oma: lente#2024')).toMatchObject({ topic: 'Codes', title: 'Wifi oma: lente#2024' });
    expect(info('c Kantoor: 4821#', ['Kantoor'])).toMatchObject({ topic: 'Kantoor', title: '4821#' });
    expect(info('c Kantoor: pincode printer 0420')).toMatchObject({ topic: 'Kantoor', title: 'Pincode printer 0420' });
  });

  it('"c Codes: …" and "c code: …" are the same group', () => {
    expect(info('c Codes: fietsslot 4821')).toMatchObject({ topic: 'Codes', title: 'Fietsslot 4821' });
    expect(info('c code: fietsslot: 4821')).toMatchObject({ topic: 'Codes', title: 'Fietsslot: 4821' });
  });

  it('never puts a capital in a code', () => {
    expect(info('c Codes: lente#2024')).toMatchObject({ title: 'lente#2024' });
    expect(info('c kantoor: gast2026', ['Kantoor'])).toMatchObject({ topic: 'Kantoor', title: 'gast2026' });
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
      { ...capture('t Anouk: iets'), updatedAt: '2026-11-30T11:01:00.000Z' },
    ];
    expect(knownTopics(items)).toEqual(['Anouk']);
    expect(knownTopics(items, 'info')).toEqual(['Kantoor']);
    // A thought topic does not make "Kantoor: …" Info, and an Info topic does not make it a thought.
    expect(info('Kantoor: iets', [], ['Anouk'])).toMatchObject({ provisional: true });
  });

  it('"t …" still makes a thought, and the Info prefix wins only for itself', () => {
    expect(info('t Anouk: iets')).toMatchObject({ list: 'thoughts', topic: 'Anouk' });
    expect(deviceThought('c Kantoor: code', P, ['Kantoor'])).toBeNull();
  });
});
