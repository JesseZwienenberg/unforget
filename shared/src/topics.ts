// Thoughts are grouped by topic: who or what they are about ("Anouk", "Padel").
// Used on the device to file a thought without the sorter, and by the screens.
import { CODES, isCodeFact, isCodes, namesCode } from './codes';
import { splitPrefix } from './parse';
import type { Settings } from './settings';
import { MAX_TOPIC_LENGTH, type Item, type ListId } from './types';

/** A topic is a name, not a sentence. */
const MAX_TOPIC_WORDS = 3;

/** Tidies a topic name; empty means no topic. */
export function cleanTopic(raw: string | null | undefined): string | null {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TOPIC_LENGTH).trim();
  return t || null;
}

/** Topics compare without regard to case: "anouk" is "Anouk". */
export const topicKey = (topic: string | null | undefined): string => (topic ?? '').trim().toLowerCase();

/** The topics on thoughts (or on another list's items) in memory, most recently used first, each in its most recent spelling. */
export function knownTopics(items: readonly Item[], list: ListId = 'thoughts'): string[] {
  const latest = new Map<string, { name: string; at: string }>();
  for (const i of items) {
    if (i.list !== list || i.deletedAt || !i.topic) continue;
    const seen = latest.get(topicKey(i.topic));
    if (!seen || i.updatedAt > seen.at) latest.set(topicKey(i.topic), { name: i.topic, at: i.updatedAt });
  }
  return [...latest.values()].sort((a, b) => b.at.localeCompare(a.at)).map((t) => t.name);
}

/** A known topic in the spelling it already has, or null. */
export function matchTopic(name: string, topics: readonly string[]): string | null {
  const key = topicKey(name);
  return topics.find((t) => topicKey(t) === key) ?? null;
}

/**
 * "Anouk: text" → the topic and the text. The colon must be followed by a space,
 * so times ("14:30") and links ("https://") never count, and the part before it
 * must be a short name.
 */
export function splitTopic(text: string): { topic: string; rest: string } | null {
  const m = /^([^:\n]{1,60}?)\s*:\s+(\S[\s\S]*)$/.exec(text.trim());
  const topic = cleanTopic(m?.[1]);
  if (!m?.[2] || !topic || topic.split(' ').length > MAX_TOPIC_WORDS) return null;
  return { topic, rest: m[2].trim() };
}

/**
 * Whether the device files this capture as a thought by itself, and under which topic.
 * - The Thoughts prefix ("t …", or "t Anouk: …" to name a topic, new or known).
 * - "Anouk: …" without a prefix, when Anouk is already a topic. A new name before a
 *   colon is left to the sorter: "Tandarts: bel morgen" is a to-do with a time.
 */
export function deviceThought(text: string, prefixes: Settings['prefixes'], topics: readonly string[]): { topic: string | null; text: string } | null {
  const { list, rest } = splitPrefix(text, prefixes);
  const named = splitTopic(rest);
  if (list === 'thoughts') return named ? { topic: matchTopic(named.topic, topics) ?? named.topic, text: named.rest } : { topic: null, text: rest };
  if (list !== null || !named) return null;
  const known = matchTopic(named.topic, topics);
  return known ? { topic: known, text: named.rest } : null;
}

/**
 * Whether the device files this capture under Info by itself: only with the Info prefix
 * ("c …", or "c Office: …" to name a group, new or known). Info has no shortcut without
 * the prefix: "Office: …" alone is left to the thoughts rule and the sorter.
 *
 * Without a group, a code goes to Codes ("c fietsslot 4821"). In "c Fietsslot: 4821" the words
 * before the colon are the code's own name, unless Info already has a group by that name.
 */
export function deviceInfo(text: string, prefixes: Settings['prefixes'], topics: readonly string[]): { topic: string | null; text: string } | null {
  const { list, rest } = splitPrefix(text, prefixes);
  if (list !== 'info') return null;
  const named = splitTopic(rest);
  if (named) {
    const known = isCodes(named.topic) ? CODES : matchTopic(named.topic, topics);
    if (known || !namesCode(named.topic, named.rest)) return { topic: known ?? named.topic, text: named.rest };
    return { topic: CODES, text: rest };
  }
  return { topic: isCodeFact(rest) ? CODES : null, text: rest };
}
