// "Ask Unforget": a question typed in search gets a short answer from Claude, with the item it
// came from. The phone picks the items that match the question best and sends them along with it;
// the server never looks anything up itself. So what goes to Anthropic is decided on the phone
// (private items and Info stay out unless Jesse says otherwise), and the server keeps nothing.
import { clip } from './long';

/** Most items a question takes along. */
export const MAX_ASK_ITEMS = 50;
/** A long recording goes as the part around the words that match. */
export const MAX_ASK_TEXT = 800;
export const MAX_QUESTION = 300;
/** Longer than this is no short answer. */
export const MAX_ANSWER = 240;
/** Most items an answer points to. */
export const MAX_ASK_SOURCES = 5;

/** One item as the model sees it. Everything is text the phone wrote out; the server only passes it on. */
export interface AskItem {
  id: string;
  /** "Personal", "Info", … */
  list: string;
  topic?: string;
  text: string;
  /** The local day it was written, YYYY-MM-DD. */
  added?: string;
  /** Local "YYYY-MM-DD HH:MM". */
  remind?: string;
  /** Local "YYYY-MM-DD" or "YYYY-MM-DD HH:MM". */
  due?: string;
  /** Absent: open. */
  status?: 'done' | 'archived';
}

export interface AskRequest {
  question: string;
  items: AskItem[];
}

/**
 * What POST /v1/ask answers. `found` false: his items don't say it. `found` true without an
 * `answer`: these items are about it, but the answer did not hold up (a number that is in none of
 * them), so only the items are shown.
 */
export interface AskResponse {
  ok: true;
  found: boolean;
  answer: string | null;
  itemIds: string[];
}

const ID = /^[0-9a-zA-Z-]{1,64}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const DAY_OR_MOMENT = /^\d{4}-\d\d-\d\d(?: \d\d:\d\d)?$/;
const MOMENT = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const oneLine = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
};

/** Checks a request, and cuts it to size: at most 50 items, long texts clipped. */
export function parseAskRequest(body: unknown): Parsed<AskRequest> {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof b.question !== 'string') return { ok: false, error: 'invalid question' };
  const question = b.question.replace(/\s+/g, ' ').trim();
  if (!question) return { ok: false, error: 'nothing_asked' };
  if (question.length > MAX_QUESTION) return { ok: false, error: 'too_long' };
  if (!Array.isArray(b.items)) return { ok: false, error: 'invalid items' };
  const items: AskItem[] = [];
  const seen = new Set<string>();
  for (const raw of b.items.slice(0, MAX_ASK_ITEMS) as unknown[]) {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    if (typeof r.id !== 'string' || !ID.test(r.id) || seen.has(r.id)) return { ok: false, error: 'invalid item' };
    if (typeof r.text !== 'string' || !r.text.trim()) return { ok: false, error: 'invalid item' };
    seen.add(r.id);
    const item: AskItem = { id: r.id, list: oneLine(r.list, 20) ?? 'Item', text: clip(r.text.trim(), MAX_ASK_TEXT) };
    const topic = oneLine(r.topic, 60);
    if (topic) item.topic = topic;
    if (typeof r.added === 'string' && DAY.test(r.added)) item.added = r.added;
    if (typeof r.remind === 'string' && MOMENT.test(r.remind)) item.remind = r.remind;
    if (typeof r.due === 'string' && DAY_OR_MOMENT.test(r.due)) item.due = r.due;
    if (r.status === 'done' || r.status === 'archived') item.status = r.status;
    items.push(item);
  }
  return { ok: true, value: { question, items } };
}

// Numbers in an answer. A code, a phone number or a time with one digit wrong is worse than no
// answer, so every number the answer gives has to stand in an item it points to.
const GROUPS = /\d+(?:[ .\-:/]\d+)*/g;
const digitRuns = (s: string) => s.match(/\d+/g) ?? [];
/** "09" is also "9" (a time, a day); a longer number keeps its zeros (a PIN). */
const forms = (run: string) => (run.length <= 2 ? [run, String(Number(run))] : [run]);

/**
 * True when every number in `answer` is in one of `sources`: as it stands there, or written
 * with other spacing ("48 21" for "4821", "06-12345678"). One number may also be how many items
 * the answer points to ("3 dingen").
 */
export function numbersHold(answer: string, sources: readonly string[], count = sources.length): boolean {
  const have = new Set<string>();
  for (const source of sources) {
    for (const group of source.match(GROUPS) ?? []) {
      have.add(group.replace(/\D/g, ''));
      for (const run of digitRuns(group)) for (const f of forms(run)) have.add(f);
    }
  }
  let counted = false;
  for (const group of answer.match(GROUPS) ?? []) {
    if (have.has(group.replace(/\D/g, ''))) continue;
    for (const run of digitRuns(group)) {
      if (forms(run).some((f) => have.has(f))) continue;
      if (!counted && Number(run) === count) {
        counted = true;
        continue;
      }
      return false;
    }
  }
  return true;
}

/** Everything of an item a number in the answer may come from. */
export const askSource = (i: AskItem): string => [i.text, i.topic, i.added, i.remind, i.due].filter(Boolean).join('\n');
