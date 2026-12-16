import type { Item } from './types';

/** What an item says: the tidied text of a long recording, else its own text. */
export const textOf = (item: Pick<Item, 'title' | 'tidied'>): string => item.tidied || item.title;

/** First letter as a capital. Links are left alone ("https://…" must stay a working link). */
export function capitalizeFirst(text: string): string {
  const trimmed = text.trimStart();
  if (!trimmed || /^(https?:\/\/|www\.)/i.test(trimmed)) return trimmed;
  const first = String.fromCodePoint(trimmed.codePointAt(0)!);
  return first.toLocaleUpperCase('nl') + trimmed.slice(first.length);
}

/** A passage in double quotation marks, marks included. */
export const QUOTED = /"([^"]+)"|“([^“”]+)”|„([^„“”]+)[“”]/g;

/**
 * Passages in double quotation marks ("…", “…”, „…”), without the marks: the words of a
 * message Jesse wants to send, kept exactly. Apostrophes ("avocado's") never count.
 */
export function quotedPassages(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(QUOTED)) {
    const inner = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (inner) found.push(inner);
  }
  return found;
}

/**
 * Passages in round brackets, without the brackets: a detail Jesse added to a task
 * ("koppelmaatjes uitzoeken (Mevrouw Jansen bellen)"). A lone ":)" never counts.
 */
export function bracketedPassages(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/\(([^()]+)\)/g)) {
    const inner = (m[1] ?? '').trim();
    if (inner) found.push(inner);
  }
  return found;
}
