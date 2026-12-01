// Long thoughts and long to-dos get a short title ("headline") made by the model, so a
// list stays readable. The full text is never changed.
import type { Item, ListId } from './types';

/** The lists whose long items get a short title. Groceries are names, never long texts. */
export const TITLED_LISTS: readonly ListId[] = ['thoughts', 'personal', 'work'];
export const hasShortTitles = (list: ListId): boolean => TITLED_LISTS.includes(list);

/** An item longer than this many words (about one line on the phone) gets a headline. */
export const HEADLINE_AFTER_WORDS = 10;
/** Longest headline accepted from the model. */
export const MAX_HEADLINE_LENGTH = 60;
export const MAX_HEADLINE_WORDS = 8;

export const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/** Whether a text is long enough to get a headline. */
export const needsHeadline = (text: string): boolean => wordCount(text) > HEADLINE_AFTER_WORDS;

/** While the headline is not there yet: the first words, then "…". */
export function firstWords(text: string, words = 8): string {
  const all = text.trim().split(/\s+/).filter(Boolean);
  return all.length <= words ? text.trim() : `${all.slice(0, words).join(' ')}…`;
}

/**
 * The short title shown instead of the full text: one typed by hand, else the model's
 * for a long text. Null when the text is its own title (or the model's is not there yet).
 */
export function shortTitleOf(item: Pick<Item, 'list' | 'title' | 'headline' | 'shortTitle'>): string | null {
  if (!hasShortTitles(item.list)) return null;
  return item.shortTitle || (needsHeadline(item.title) ? (item.headline ?? null) : null);
}
