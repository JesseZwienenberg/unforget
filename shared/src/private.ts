// Private items: what they show instead of their text, and the private prefix. Private
// keeps eyes off the screen; the text itself is stored and sorted like any other.
import { isCodes, safeCodeName } from './codes';
import type { Item, ListId } from './types';

/** Shown while a private item has no cover title yet (or the model can't be used). */
export const PRIVATE_PLACEHOLDER = 'Private';
/** Longest cover title, typed or made by the model. */
export const MAX_COVER_LENGTH = 60;
/** The lists whose private items get a cover title from the model. Info never reaches the model. */
export const COVERED_LISTS: readonly ListId[] = ['work', 'personal', 'groceries', 'thoughts'];
/** Info shows the label before its colon and dots for the rest ("Wi-Fi: ••••"). */
const INFO_LABEL_MAX = 30;
export const DOTS = '••••';

/**
 * Splits the private prefix off a capture: alone ("x tandarts bellen", the sorter picks the
 * list) or joined to a list prefix, either way round ("xw …", "wx …"). The list prefix is
 * put back, so the rest of the parsing works on the text as if it had never been private.
 * Capitals don't matter: the keyboard capitalises the first letter.
 */
export function splitPrivate(text: string, privatePrefix: string, prefixes: Partial<Record<ListId, string>>): { isPrivate: boolean; text: string } {
  const trimmed = text.trim();
  const x = privatePrefix.trim().toLowerCase();
  const m = /^(\S+)\s+(\S[\s\S]*)$/.exec(trimmed);
  if (!x || !m?.[1] || !m[2]) return { isPrivate: false, text: trimmed };
  const head = m[1].toLowerCase();
  const rest = m[2].trim();
  if (head === x) return { isPrivate: true, text: rest };
  for (const prefix of Object.values(prefixes)) {
    const p = prefix?.trim();
    if (!p) continue;
    const lp = p.toLowerCase();
    if (head === x + lp || head === lp + x) return { isPrivate: true, text: `${p} ${rest}` };
  }
  return { isPrivate: false, text: trimmed };
}

/**
 * What a private Info item may still say: the label before its colon ("Wi-Fi"). Under Codes also
 * the name of a plain number without a colon ("Fietsslot 4821"), or you can't tell which code it
 * is. Empty when neither is there (its group is shown already).
 */
export function infoLabel(title: string, topic?: string | null): string {
  const colon = title.indexOf(':');
  const label = colon > 0 ? title.slice(0, colon).replace(/\s+/g, ' ').trim() : isCodes(topic) ? safeCodeName(title) : '';
  return label.length <= INFO_LABEL_MAX ? label : '';
}

/** Info's cover: its label and dots ("Wi-Fi: ••••"), or only dots when it has no label. */
export function infoCover(title: string, topic?: string | null): string {
  const label = infoLabel(title, topic);
  return label ? `${label}: ${DOTS}` : DOTS;
}

/**
 * What a private item shows instead of its text: the cover Jesse typed, else the model's,
 * else the placeholder; Info its label and dots. Null when the item is not private.
 */
export function coverOf(item: Pick<Item, 'list' | 'title' | 'topic' | 'private' | 'cover' | 'ownCover'>): string | null {
  if (!item.private) return null;
  if (item.ownCover) return item.ownCover;
  if (item.list === 'info') return infoCover(item.title, item.topic);
  return item.cover || PRIVATE_PLACEHOLDER;
}
