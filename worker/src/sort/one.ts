// Only groceries are split (Jesse, 17 Dec): every product he names is a line on the shopping list,
// and everything else in a capture is one item, however many sentences, tasks or subjects it holds.
// The prompt says so, and code makes sure: a message of two sentences that became two items cut
// his words in two. Before, the model also split "tasks that have nothing to do with each other",
// and whether two parts belonged together was left to it (7 Dec).
import { dueDate } from '../../../shared/src/time';
import type { SortedItem } from './output';

/**
 * The model's items with everything that is not a grocery made into one item. That is the first of
 * them, with its list and topic, holding the whole capture as typed (next to groceries: their titles
 * one after the other), with the earliest reminder and the earliest deadline among them. So nothing
 * gets lost; at worst the title keeps a time word. Groceries stay as they are, in their place.
 * `isGrocery` says what will be a grocery once a prefix and the confidence have had their say.
 */
export function oneBesideGroceries<T extends SortedItem>(items: readonly T[], isGrocery: (item: T) => boolean, text: string | undefined, timeZone: string): T[] {
  const rest = items.filter((i) => !isGrocery(i));
  const [first] = rest;
  if (!first || rest.length < 2) return [...items];
  const typed = text?.trim();
  const reminders = rest.flatMap((i) => (i.remindAt ? [i.remindAt] : [])).sort();
  const deadlines = rest.flatMap((i) => (i.dueAt ? [i.dueAt] : []));
  const one: T = {
    ...first,
    title: typed && rest.length === items.length ? typed : rest.map((i) => i.title).join(', '),
    remindAt: reminders[0] ?? null,
    // The first of the earliest day: a date and a time on that day are both "that day".
    dueAt: deadlines.reduce<string | null>((soonest, d) => (soonest === null || dueDate(d, timeZone) < dueDate(soonest, timeZone) ? d : soonest), null),
  };
  if (first.list === 'thoughts' || first.list === 'info') one.topic = first.topic ?? rest.find((i) => i.list === first.list && i.topic)?.topic ?? null;
  return items.flatMap((i) => (i === first ? [one] : isGrocery(i) ? [i] : []));
}
