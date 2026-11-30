// Long thoughts get a short title ("headline") made by the model, so a list of
// thoughts stays readable. The full text is never changed.

/** A thought longer than this many words (about one line on the phone) gets a headline. */
export const HEADLINE_AFTER_WORDS = 10;
/** Longest headline accepted from the model. */
export const MAX_HEADLINE_LENGTH = 60;
export const MAX_HEADLINE_WORDS = 8;

export const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/** Whether a thought is long enough to get a headline. */
export const needsHeadline = (text: string): boolean => wordCount(text) > HEADLINE_AFTER_WORDS;

/** While the headline is not there yet: the first words, then "…". */
export function firstWords(text: string, words = 8): string {
  const all = text.trim().split(/\s+/).filter(Boolean);
  return all.length <= words ? text.trim() : `${all.slice(0, words).join(' ')}…`;
}
