// "Ask Unforget": a question typed in search. The phone picks the items that match it best
// (looser than search: words in any order, small words ignored, part of a compound word counts)
// and sends those with the question; the server asks Claude and checks the answer.
// What may go along is decided here: no private items unless "show all" is on, no Info unless
// the switch in Settings says so.
import { MAX_ASK_ITEMS, MAX_ASK_TEXT, type AskItem } from '$shared/ask';
import { clip } from '$shared/long';
import { textOf } from '$shared/text';
import { localClock, localDate } from '$shared/time';
import { LIST_NAMES, type Item } from '$shared/types';
import { fold, searchText } from './search';

/** Small words that say nothing about what is asked, Dutch and English. */
const SMALL = new Set(
  `de het een en of in op om te van voor met bij aan naar uit over tot als dan dat die dit deze er nog ook al wel niet maar dus toch
   ik je jij me mij mijn m'n we wij ons onze ze zij hij hem haar hun u uw is was zijn ben bent waren heb hebt heeft had hadden word wordt werd
   wat welk welke wie waar wanneer hoe hoeveel waarom ook alweer weer ooit nou eens even moet moest moeten wil wilde wilden zou kan kon ga gaat ging
   the an and or on at to for with by from about as that this these those it its there still also not but so
   my me we our you your they them their he him his she her are were am be been do does did have has had will would should could can
   what which who where when how why again ever`.split(/\s+/),
);

/** The words of a question that say what it is about. */
export function askWords(question: string): string[] {
  const words = fold(question)
    .split(/[^\p{L}\p{N}#@&+'-]+/u)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length >= 2 && !SMALL.has(w));
  return [...new Set(words)];
}

/**
 * Enter asks when the text reads as a question: three words or more, or a question mark at
 * the end. One or two words stay a plain search, which sends nothing anywhere.
 */
export function isQuestion(query: string): boolean {
  const q = query.trim();
  return q.split(/\s+/).filter(Boolean).length >= 3 || (q.length > 2 && q.endsWith('?'));
}

/** "slotnummer" also finds "fietsslot": a stretch of four letters they share. */
const PART = 4;
const PART_WORTH = 0.4;
function parts(word: string): string[] {
  if (word.length <= PART || /^\d+$/.test(word)) return [];
  return Array.from({ length: word.length - PART + 1 }, (_, i) => word.slice(i, i + PART));
}

export interface Ranked {
  item: Item;
  score: number;
}

/**
 * Items by how well they match the question's words, best first. A word found whole counts in
 * full, a shared stretch of four letters for less, and a word that few items have counts for
 * more than one that many have. Ties: open before closed, then newest.
 */
export function rank(question: string, items: readonly Item[]): Ranked[] {
  const words = askWords(question);
  if (!words.length || !items.length) return [];
  const texts = items.map(searchText);
  const scores = new Float64Array(items.length);
  for (const word of words) {
    const grams = parts(word);
    const hit = texts.map((t) => (t.includes(word) ? 1 : grams.some((g) => t.includes(g)) ? PART_WORTH : 0));
    const having = hit.reduce<number>((n, h) => n + (h ? 1 : 0), 0);
    if (!having) continue;
    const rare = Math.log(1 + items.length / having);
    hit.forEach((h, i) => (scores[i]! += h * rare));
  }
  return items
    .map((item, i) => ({ item, score: scores[i]! }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.item.status === 'open') - Number(a.item.status === 'open') || b.item.createdAt.localeCompare(a.item.createdAt) || a.item.id.localeCompare(b.item.id));
}

export interface AskOptions {
  /** "Show all" is on: private items may go along, with their text. */
  showPrivate: boolean;
  /** The switch in Settings: Info may go along. */
  info: boolean;
}

/** What may be sent with a question at all. */
export function mayAsk(item: Item, options: AskOptions): boolean {
  if (item.deletedAt !== null) return false;
  if (item.private && !options.showPrivate) return false;
  if (item.list === 'info' && !options.info) return false;
  return true;
}

/** The items that go along with a question: the 50 best matches of what may be sent. */
export function pickForAsk(question: string, items: readonly Item[], archived: readonly Item[], options: AskOptions): Item[] {
  const inMemory = new Set(items.map((i) => i.id));
  const pool = [...items, ...archived.filter((i) => i.status === 'archived' && !inMemory.has(i.id))].filter((i) => mayAsk(i, options));
  return rank(question, pool)
    .slice(0, MAX_ASK_ITEMS)
    .map((r) => r.item);
}

/** Most rows shown as closest matches. */
export const CLOSEST_LIMIT = 20;

/**
 * For the screen, when no item has every word of the query (a question never does): the items
 * that come closest, best first. Everything on the phone counts here, since nothing is sent.
 * Groceries that were ticked off are left out: each was bought many times.
 */
export function closestMatches(query: string, items: readonly Item[], archived: readonly Item[], limit = CLOSEST_LIMIT): Item[] {
  const inMemory = new Set(items.map((i) => i.id));
  const pool = [...items, ...archived.filter((i) => i.status === 'archived' && !inMemory.has(i.id))].filter((i) => i.deletedAt === null && (i.status === 'open' || i.list !== 'groceries'));
  return rank(query, pool)
    .slice(0, limit)
    .map((r) => r.item);
}

/** Of a text too long to send whole: the part around the first word of the question in it. */
export function excerpt(text: string, words: readonly string[], max = MAX_ASK_TEXT): string {
  if (text.length <= max) return text;
  const folded = fold(text);
  // Folding can change the length by a few characters; near enough for where to cut.
  const at = words.map((w) => folded.indexOf(w)).filter((i) => i >= 0);
  const first = at.length ? Math.min(...at) : 0;
  const start = Math.max(0, Math.min(first - Math.floor(max / 4), text.length - max + 1));
  const from = start === 0 ? 0 : text.indexOf(' ', start) + 1 || start;
  return `${from > 0 ? '…' : ''}${clip(text.slice(from), max - 1)}`;
}

/** An item as the model gets it: its list, topic, text, and its days and times in local time. */
export function askItem(item: Item, words: readonly string[], timeZone: string): AskItem {
  const moment = (iso: string) => `${localDate(new Date(iso), timeZone)} ${localClock(new Date(iso), timeZone)}`;
  const out: AskItem = { id: item.id, list: LIST_NAMES[item.list], text: excerpt(textOf(item), words), added: localDate(new Date(item.createdAt), timeZone) };
  if (item.topic) out.topic = item.topic;
  if (item.remindAt) out.remind = moment(item.remindAt);
  if (item.dueAt) out.due = /^\d{4}-\d\d-\d\d$/.test(item.dueAt) ? item.dueAt : moment(item.dueAt);
  if (item.status !== 'open') out.status = item.status;
  return out;
}

/** What the screen shows for a question. */
export type Answer =
  | { query: string; state: 'asking' }
  | { query: string; state: 'answered'; answer: string | null; items: Item[] }
  | { query: string; state: 'none' }
  | { query: string; state: 'failed'; why: string };

/** Why a question could not be asked, by what the server said. */
export function askProblem(status: number): string {
  if (status === 401) return 'This device is no longer connected.';
  if (status === 429) return 'Today’s limit for Claude is reached. Search still works.';
  if (status === 503) return 'Claude can’t be asked right now. Search still works.';
  return `Could not ask (the server said ${status}).`;
}
