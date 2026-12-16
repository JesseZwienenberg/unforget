// Learning from Jesse's fixes. When the sorter writes an item it also keeps what it
// decided (items.sorted_list, items.sorted_topic). The phone never changes those, so
// when Jesse later moves the item to another list or gives a thought another topic,
// the difference is a fix. The newest fixes go to the sorter as examples.
import { splitPrefix } from '../../../shared/src/parse';
import { splitPrivate } from '../../../shared/src/private';
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/src/settings';
import type { ListId } from '../../../shared/src/types';

export interface Fix {
  /** The capture text, without a list prefix. */
  text: string;
  /** The item's title now. */
  title: string;
  /** What the sorter decided. */
  sortedList: ListId;
  sortedTopic: string | null;
  /** What Jesse made of it. */
  list: ListId;
  topic: string | null;
}

/** At most this many fixes go with each capture (about 40 tokens each). */
export const MAX_FIXES = 30;

interface Row {
  text: string;
  title: string;
  list: ListId;
  topic: string | null;
  sorted_list: ListId;
  sorted_topic: string | null;
}

const norm = (topic: string | null) => (topic ?? '').trim().toLowerCase();

/** Items that are on another list or topic than the sorter chose. Deleted ones are left out: deleting the item is the way to drop a fix. */
export const fixesQuery = (db: D1Database, limit = MAX_FIXES): D1PreparedStatement =>
  db
    .prepare(
      `SELECT c.text, i.title, i.list, i.topic, i.sorted_list, i.sorted_topic
       FROM items AS i JOIN captures AS c ON c.id = i.capture_id
       WHERE i.sorted_list IS NOT NULL AND i.deleted_at IS NULL AND c.deleted_at IS NULL
         AND (i.list != i.sorted_list OR lower(coalesce(i.topic, '')) != lower(coalesce(i.sorted_topic, '')))
       ORDER BY i.updated_at DESC LIMIT ?1`,
    )
    .bind(limit * 2);

/** Jesse's most recent fixes, newest first, one per capture and item. */
export async function recentFixes(db: D1Database, prefixes: Settings['prefixes'], limit = MAX_FIXES, privatePrefix: string = DEFAULT_SETTINGS.privatePrefix): Promise<Fix[]> {
  return fixesIn(await fixesQuery(db, limit).all(), prefixes, limit, privatePrefix);
}

/** The same from an answer to `fixesQuery`. */
export function fixesIn(answer: D1Result, prefixes: Settings['prefixes'], limit = MAX_FIXES, privatePrefix: string = DEFAULT_SETTINGS.privatePrefix): Fix[] {
  const fixes: Fix[] = [];
  const seen = new Set<string>();
  for (const r of answer.results as unknown as Row[]) {
    const { list: forced, rest } = splitPrefix(splitPrivate(r.text, privatePrefix, prefixes).text, prefixes);
    // A list forced by a prefix was Jesse's choice, not the sorter's: moving it teaches nothing.
    // (A Thoughts prefix never reaches the sorter, so a topic is always the sorter's choice.)
    const listFixed = r.list !== r.sorted_list && forced === null;
    const topicFixed = r.list === 'thoughts' && r.sorted_list === 'thoughts' && norm(r.topic) !== norm(r.sorted_topic);
    if (!listFixed && !topicFixed) continue;
    const key = `${rest.trim().toLowerCase()}\n${r.title.trim().toLowerCase()}`;
    if (seen.has(key)) continue; // an older fix of the same thing: the newest wins
    seen.add(key);
    fixes.push({ text: rest.trim(), title: r.title, sortedList: r.sorted_list, sortedTopic: r.sorted_topic, list: r.list, topic: r.topic });
    if (fixes.length >= limit) break;
  }
  return fixes;
}

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const filed = (list: ListId, topic: string | null) => (list !== 'thoughts' ? list : topic ? `thoughts, topic "${topic}"` : 'thoughts, no topic');

/** The fixes as a section of the user message. Empty when there are none. */
export function describeFixes(fixes: readonly Fix[]): string {
  if (!fixes.length) return '';
  const lines = fixes.map((f) => {
    const text = clip(f.text, 140);
    const title = clip(f.title, 80);
    const item = title.toLowerCase() === text.toLowerCase() ? '' : ` (item "${title}")`;
    return `- "${text}"${item}: you filed it as ${filed(f.sortedList, f.sortedTopic)}; Jesse changed it to ${filed(f.list, f.topic)}.`;
  });
  return [
    "Jesse's fixes: captures you filed earlier that Jesse corrected by hand, newest first. File the same or a similar capture the way he corrected it: the same person, place or kind of thing goes to the same list or topic. When fixes disagree, the newest wins. Captures unlike these are filed as usual.",
    ...lines,
  ].join('\n');
}
