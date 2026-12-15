// A long message (shared/src/long.ts) stays whole, word for word. The sorter only decides
// where it goes: asked to copy it, the model was cut off or shortened it, and then the words
// were gone from the app. So the model writes a label, and code keeps the text (see settle).
import { wordCount } from '../../../shared/src/headline';
import type { SortedItem } from './output';
import { bareWords, isTimeWord } from './timewords';

/** Goes into the sorter's message for a long capture only: a shorter one gets exactly the message it got before. */
export const LONG_NOTE =
  'Long capture: Jesse told or wrote a longer message here. The app keeps all of its words by itself, so do not copy them: the title is only a label of 2 to 8 words that says what the message is about, for every list, also for a thought. Make one item for the message as a whole, also when it touches several subjects, and pick the list and the topic that fit the message as a whole. Split only when it is nothing but a list of separate groceries or separate tasks, one after the other, without a story around them; then file each of those as usual. Times inside the story are part of it: fill remindAt or dueAt only when Jesse says when he wants to be reminded of this message, or when the task the message is about has to be done.';

/**
 * Room for the model's answer, in tokens. A grocery takes about 70, and a capture never holds
 * more items than words; with a fixed 1,500 a list of 25 products was cut off halfway.
 */
export const answerRoom = (text: string): number => Math.min(5000, Math.max(1500, wordCount(text) * 75));

/** The share of the words that the titles of a split must hold. */
const ENOUGH = 0.6;
/** A spoken shopping list is full of "even kijken" and "wat hebben we nog nodig". */
const ENOUGH_GROCERIES = 0.3;

/**
 * Whether the titles of a split long message together hold most of what it says. Small words
 * (three letters or less) and time words don't count: they are dropped from titles on purpose.
 */
export function holdsMost(items: readonly SortedItem[], text: string): boolean {
  const have = new Set(items.flatMap((i) => bareWords(i.title)));
  const words = bareWords(text).filter((w) => w.length > 3 && !isTimeWord(w));
  const kept = words.filter((w) => have.has(w)).length;
  return kept >= words.length * (items.every((i) => i.list === 'groceries') ? ENOUGH_GROCERIES : ENOUGH);
}
