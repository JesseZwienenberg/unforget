// Validates the cover title the model wrote. Small slips (quotes, a full stop, a lowercase
// start) are tidied; anything else fails the attempt. A cover that repeats the whole note
// hides nothing, so that fails too.
import { wordCount } from '../../../shared/src/headline';
import { MAX_COVER_LENGTH } from '../../../shared/src/private';
import { parseHeadlineOutput } from '../headline/output';
import { InvalidOutput } from '../sort/output';
import { bareWords, isTimeWord } from '../sort/timewords';

/** Most words a cover may have (the prompt asks for 2 to 5). */
export const MAX_COVER_WORDS = 6;

/** The words that carry meaning: three letters or more, lowercase. */
const meaningful = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** A cover that ends in a name's initial ("Iets bestellen voor A.") keeps its full stop. */
const ENDS_IN_INITIAL = /(?:^|\s)\p{Lu}\.["'“”‘’«»\s]*$/u;

/**
 * Time words in the cover that are not in the note ("voor vrijdag" for a note without a
 * day). The model tends to add one; a made-up day looks like a real deadline.
 */
export function inventedTimeWords(cover: string, note: string): string[] {
  const noteWords = bareWords(note);
  return bareWords(cover).filter((w) => isTimeWord(w) && !noteWords.some((n) => n.includes(w)));
}

export function parseCoverOutput(input: unknown, note: string): string {
  const raw = input && typeof input === 'object' ? (input as { title?: unknown }).title : undefined;
  let cover = parseHeadlineOutput(input);
  if (typeof raw === 'string' && ENDS_IN_INITIAL.test(raw.trim()) && !cover.endsWith('.')) cover = `${cover}.`;
  if (cover.length > MAX_COVER_LENGTH || wordCount(cover) > MAX_COVER_WORDS) throw new InvalidOutput(`cover "${cover.slice(0, 80)}"`);
  const coverWords = new Set(meaningful(cover));
  const noteWords = meaningful(note);
  if (noteWords.length && noteWords.every((w) => coverWords.has(w))) throw new InvalidOutput(`cover repeats the note: "${cover}"`);
  const invented = inventedTimeWords(cover, note);
  if (invented.length) throw new InvalidOutput(`cover adds a time that is not in the note: "${cover}"`);
  return cover;
}
