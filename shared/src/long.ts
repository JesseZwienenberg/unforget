// Long messages: a story told with the mic, or a long typed or shared text. The rule is the
// same everywhere: it stays whole, word for word. Rows show its short title, and places with
// little room (a toast, a notification) show the start.
import { wordCount } from './headline';

/** A text of more words than this is a long message (about 20 seconds of talking). */
export const LONG_AFTER_WORDS = 50;

export const isLong = (text: string): boolean => wordCount(text) > LONG_AFTER_WORDS;

/** The first and the last words of a text: where someone says what to do with the message itself. */
export function ends(text: string, words = 10): [string, string] {
  const all = text.trim().split(/\s+/);
  return [all.slice(0, words).join(' '), all.slice(-words).join(' ')];
}

/** A text of at most `max` characters, with "…" where it was cut. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  // Never end on half an emoji.
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}
