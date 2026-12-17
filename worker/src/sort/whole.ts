// A long message (shared/src/long.ts) stays whole, word for word. The sorter only decides
// where it goes: asked to copy it, the model was cut off or shortened it, and then the words
// were gone from the app. So the model writes a label, and code keeps the text (see settle).
import { wordCount } from '../../../shared/src/headline';
import type { SortedItem } from './output';
import { bareWords, isTimeWord } from './timewords';

/** Goes into the sorter's message for a long capture only: a shorter one gets exactly the message it got before. */
export const LONG_NOTE =
  'Long capture: first decide which of the two it is. (1) A shopping list: groceries summed up one after the other, perhaps with some filler words between them or a line in front that says it is a list. Make an item for each grocery, as usual, and one item for anything else in it. (2) Anything else, also a list of tasks: a story, an idea, feedback, points to talk about, or tasks with their background. Make exactly one item for the whole, also when it touches several subjects, with the list and the topic that fit the whole. The app keeps all of its words by itself, so do not copy them: the title is only a label of 2 to 8 words that says what it is about, also for a thought. Times inside it are part of the story: fill remindAt or dueAt only when Jesse says when he wants to be reminded of this message, or when the task it is about has to be done.';

/**
 * Room for the model's answer, in tokens. A grocery takes about 70, and a capture never holds
 * more items than words; with a fixed 1,500 a list of 25 products was cut off halfway.
 */
export const answerRoom = (text: string): number => Math.min(5000, Math.max(1500, wordCount(text) * 75));

/** The share of the words that the titles of a split must hold (only groceries are split since 17 Dec). */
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
