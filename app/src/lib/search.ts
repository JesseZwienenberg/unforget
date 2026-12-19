// Search: finds items by their words, across every list, ticked-off items and the archive.
// Runs on the device over what it already holds, so it works offline and sends nothing.
import type { Item } from '$shared/types';
import { groceryKey } from './views';

/** Most results shown per section; a search is for finding, not browsing. */
export const SEARCH_LIMIT = 50;

/** Lowercase and without accents, so "cafe" finds "Café" and "EEN" finds "één". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('nl');
}

/** The words of a query; every one of them must occur in an item. */
export function searchWords(query: string): string[] {
  // A question mark after a word is how a question ends, not something to find.
  return fold(query)
    .split(/\s+/)
    .map((w) => w.replace(/(?<=.)\?+$/, ''))
    .filter(Boolean);
}

// Items are never changed in place (an edit makes a new object), so the folded text of each
// object can be kept between keystrokes.
const folded = new WeakMap<Item, string>();

/**
 * What an item is found by: its text (of a long recording both the tidied one and the words as
 * heard), its short titles, its topic and its grocery name. A
 * private item is found by its real text too (and by its cover); the result shows the cover.
 */
export function searchText(item: Item): string {
  let text = folded.get(item);
  if (text === undefined) {
    text = fold([item.title, item.tidied, item.shortTitle, item.headline, item.ownCover, item.cover, item.topic, item.grocery?.displayName].filter(Boolean).join('\n'));
    folded.set(item, text);
  }
  return text;
}

export function matches(item: Item, words: readonly string[]): boolean {
  if (!words.length) return false;
  const text = searchText(item);
  return words.every((w) => text.includes(w));
}

export interface SearchResult {
  /** Open items: Info first (a search is often a lookup), then starred, then newest first. */
  open: Item[];
  /** Ticked off or faded, most recently changed first. */
  closed: Item[];
}

/**
 * Searches `items` (what the app holds in memory: open and ticked off) and `archived`
 * (faded items, read from the device's database when search opens). An item in memory
 * wins over its archived copy, so a just-restored item never shows twice. A grocery that
 * was bought many times is listed once (the latest), and not at all while it is on the list.
 */
export function searchView(query: string, items: readonly Item[], archived: readonly Item[], limit = SEARCH_LIMIT): SearchResult {
  const words = searchWords(query);
  if (!words.length) return { open: [], closed: [] };
  const inMemory = new Set(items.map((i) => i.id));
  const live = (i: Item) => i.deletedAt === null;
  const hits = [...items.filter(live), ...archived.filter((i) => live(i) && i.status === 'archived' && !inMemory.has(i.id))].filter((i) => matches(i, words));

  const open = hits
    .filter((i) => i.status === 'open')
    .sort((a, b) => Number(b.list === 'info') - Number(a.list === 'info') || Number(Boolean(b.starred)) - Number(Boolean(a.starred)) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, limit);

  const openGroceries = new Set(items.filter((i) => live(i) && i.status === 'open' && i.list === 'groceries').map(groceryKey));
  const seenGroceries = new Set<string>();
  const closed: Item[] = [];
  for (const item of hits.filter((i) => i.status !== 'open').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))) {
    if (item.list === 'groceries') {
      const key = groceryKey(item);
      if (openGroceries.has(key) || seenGroceries.has(key)) continue;
      seenGroceries.add(key);
    }
    closed.push(item);
    if (closed.length === limit) break;
  }
  return { open, closed };
}
