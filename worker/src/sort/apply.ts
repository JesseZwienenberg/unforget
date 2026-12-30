// Sorting one capture end to end: claim it, ask the model, validate, and replace
// the phone's provisional item with the result in one transaction.
import { CODES, factTitle, isCodeFact, isCodes, namesCode, saysCode } from '../../../shared/src/codes';
import { isLong } from '../../../shared/src/long';
import { parseCapture, splitPrefix } from '../../../shared/src/parse';
import { splitPrivate } from '../../../shared/src/private';
import { addUsage, NO_USAGE } from '../../../shared/src/cost';
import { groceryFallbackSection, type Settings } from '../../../shared/src/settings';
import { localDate, toWallTime } from '../../../shared/src/time';
import type { ListId } from '../../../shared/src/types';
import { bracketedPassages, capitalizeFirst, quotedPassages } from '../../../shared/src/text';
import { matchTopic, splitTopic } from '../../../shared/src/topics';
import { knownWords } from '../tidy/words';
import { recordTokens } from '../usage';
import { clockTimes, heldToWords } from './daypart';
import { noteDown, whyDown } from './down';
import { readEvery, withEvery, type Said } from './every';
import { fixesIn, fixesQuery } from './fixes';
import type { ModelAnswer, Sorter } from './llm';
import { asMeant, canBeChecked, type Listener } from './misheard';
import { oneBesideGroceries } from './one';
import { InvalidOutput, parseSortOutput, type SortedItem } from './output';
import { timedIsNoGrocery } from './timed';
import { bareWords, holdsWords, withoutTimeWords } from './timewords';
import { holdsMost } from './whole';

export type SortOutcome =
  | 'sorted'
  /** Nothing to do: the capture was undone, or its item was already fixed by hand. */
  | 'skipped'
  /** The model call or its output failed; the cron retries with backoff. */
  | 'failed'
  /** The daily call cap is reached. */
  | 'capped'
  /** Anthropic refuses the API key or the account is out of credit: tried again until that is put right. */
  | 'refused'
  /** Not ours to sort right now: another run has it, or it is waiting out a backoff. */
  | 'busy';

/** Below this the sorter is guessing: the item goes to Personal, marked unsorted. */
export const MIN_CONFIDENCE = 0.6;
export const MAX_ATTEMPTS = 6;
/** Minutes to wait after the 1st, 2nd, … failed attempt. */
const BACKOFF_MINUTES = [1, 2, 5, 15, 60, 360];
/** Minutes until a capture is tried again when the account was refused. */
const REFUSED_MINUTES = 10;
/** The fault is the account's, not the capture's: a wrong or withdrawn key, or no credit left. */
const REFUSED = /^Anthropic API (?:401|403)\b|credit balance is too low/i;
/** While a run holds a capture, nobody else touches it for this long. */
const LEASE_MS = 2 * 60_000;
const SNAP_MS = 2 * 60_000;
/** How much longer than the sorter the check of a recording's words may take: it thinks first. */
const LISTEN_MORE_MS = 1500;

export interface SortDeps {
  db: D1Database;
  sorter: Sorter;
  /** Puts the misheard words of a short recording right. Without it they stay as they were heard. */
  listener?: Listener;
  settings: Settings;
  now: Date;
}

interface CaptureRow {
  id: string;
  text: string;
  captured_at: string;
  sort_attempts: number;
  spoken: number;
}

interface ItemRow {
  id: string;
  status: string;
  provisional: number;
  remind_at: string | null;
  touched_at: string;
  created_at: string;
  updated_at: string;
  starred: number;
  private: number;
}

interface OpenGrocery {
  id: string;
  grocery_canonical: string;
  grocery_quantity: number | null;
  updated_at: string;
}

const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms).toISOString();
/** A stamp later than both the clock and the row's previous one, so every device accepts the change. */
const after = (previous: string, now: Date) => {
  const stamp = now.toISOString();
  return stamp > previous ? stamp : new Date(Date.parse(previous) + 1).toISOString();
};

/** A stable id for the n-th extra item of a capture, so a retry writes the same rows. */
export async function derivedId(captureId: string, index: number): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${captureId}:${index}`)));
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function claim(db: D1Database, id: string, now: Date): Promise<CaptureRow | null> {
  const stamp = now.toISOString();
  return db
    .prepare(
      `UPDATE captures SET sort_status = 'sorting', sort_attempts = sort_attempts + 1, sort_next_at = ?2
       WHERE id = ?1 AND sort_status IN ('pending', 'sorting') AND deleted_at IS NULL
         AND (sort_next_at IS NULL OR sort_next_at <= ?3)
       RETURNING id, text, captured_at, sort_attempts, spoken`,
    )
    .bind(id, plusMs(now, LEASE_MS), stamp)
    .first<CaptureRow>();
}

/** Counts one model call against today's cap. False when the cap is reached. */
export async function reserveCall(db: D1Database, settings: Settings, now: Date): Promise<boolean> {
  const cap = settings.llm.dailyCap;
  if (cap <= 0) return false;
  const row = await db
    .prepare(
      `INSERT INTO llm_usage (day, calls) VALUES (?1, 1)
       ON CONFLICT (day) DO UPDATE SET calls = calls + 1 WHERE calls < ?2
       RETURNING calls`,
    )
    .bind(localDate(now, settings.timeZone), cap)
    .first<{ calls: number }>();
  return row !== null;
}

const bumpSeq = (db: D1Database, by: number) => db.prepare('UPDATE sync_state SET seq = seq + ?1 WHERE id = 1').bind(by);
const REV = '(SELECT seq FROM sync_state WHERE id = 1)';

async function finish(db: D1Database, id: string, status: 'sorted' | 'failed' | 'pending', nextAt: string | null, error: string | null, undoAttempt = false) {
  await db.batch([
    bumpSeq(db, 1),
    db
      .prepare(
        `UPDATE captures SET sort_status = ?2, sort_next_at = ?3, sort_error = ?4, sort_attempts = sort_attempts - ?5, rev = ${REV} WHERE id = ?1`,
      )
      .bind(id, status, nextAt, error, undoAttempt ? 1 : 0),
  ]);
}

/** The number one, written so that it can only be a number ("een" and "a" are mostly articles). */
const SAYS_ONE = /(?<![\p{L}\p{N}])(?:1(?!\p{N}|[.,:]\p{N})|(?:één|eentje|one)(?![\p{L}\p{N}]))/iu;

export interface SettleContext {
  /** The capture text without its prefix: a capture that is one thought keeps it word for word. */
  text?: string;
  /** Topics already in use: a topic the model names is stored in the spelling it already has. */
  topics?: readonly string[];
  /** The same for Info's groups. */
  infoTopics?: readonly string[];
  /** When it was captured: a reminder the model misread ("vanavond half 12") is put right from there. */
  capturedAt?: Date;
  /** "Elke zaterdag" was read by code and taken out of the text: it has a time. */
  every?: boolean;
}

/** Applies the user's intent on top of the model's answer. */
export function settle(
  items: SortedItem[],
  fixedList: ListId | null,
  deviceRemindAt: string | null,
  settings: Settings,
  context: SettleContext = {},
): (SortedItem & { unsorted: boolean })[] {
  const fallbackSection = groceryFallbackSection(settings.grocerySections);
  // Only groceries are split: everything else the model made of the capture becomes one item (one.ts).
  const grocery = (item: SortedItem) => (fixedList ? fixedList === 'groceries' : item.list === 'groceries' && item.confidence >= MIN_CONFIDENCE);
  // And what has a time is a to-do, never a grocery (timed.ts), unless a prefix says it is one.
  const { text, capturedAt, every = false } = context;
  const sorted = fixedList ? items : timedIsNoGrocery(items, grocery, { text, capturedAt, deviceRemindAt, every, timeZone: settings.timeZone });
  const settled = oneBesideGroceries(sorted, grocery, text, settings.timeZone).map((raw) => {
    // Every item starts with a capital, whatever the model wrote.
    const item = {
      ...raw,
      title: raw.list === 'info' ? factTitle(raw.title) : capitalizeFirst(raw.title),
      grocery: raw.grocery ? { ...raw.grocery, displayName: capitalizeFirst(raw.grocery.displayName) } : null,
    };
    // A prefix always wins over the model.
    if (fixedList) {
      const grocery =
        fixedList === 'groceries'
          ? (item.grocery ?? { canonicalName: item.title.toLowerCase(), displayName: item.title, quantity: null, section: fallbackSection })
          : null;
      return withTopic({ ...item, list: fixedList, grocery, unsorted: false }, context);
    }
    if (item.confidence < MIN_CONFIDENCE) return withTopic({ ...item, list: 'personal' as const, grocery: null, unsorted: true }, context);
    return withTopic({ ...item, unsorted: false }, context);
  });
  // "een zak chips" is a bag of crisps, not one bag: a quantity of 1 is kept only when the
  // capture says the number. (A missing quantity counts as 1 when lines are merged anyway.)
  if (context.text !== undefined && !SAYS_ONE.test(context.text)) {
    for (const item of settled) if (item.grocery?.quantity === 1) item.grocery = { ...item.grocery, quantity: null };
  }
  // Info is a fact, never a reminder or a deadline: a day in it is part of the fact.
  for (const item of settled) {
    if (item.list !== 'info') continue;
    item.remindAt = null;
    item.dueAt = null;
  }
  // A capture that is a single thought keeps Jesse's own words, whatever the model made of
  // them; a leading "Topic:" is dropped, the topic says it already, and so are the time
  // words the model turned into its reminder or deadline (checked by code: nothing else).
  const only = settled.length === 1 ? settled[0] : undefined;
  if (only?.list === 'thoughts' && context.text?.trim()) {
    const named = splitTopic(context.text);
    const words = named && only.topic && named.topic.toLowerCase() === only.topic.toLowerCase() ? named.rest : context.text.trim();
    const timed = only.remindAt || only.dueAt ? withoutTimeWords(words, only.title) : null;
    only.title = capitalizeFirst(timed ?? words);
  }
  // Info must reach the item exactly as typed: a code with one digit changed is worse than none.
  // One Info item is the capture itself (a leading "Group:" moves into its topic). Among several
  // items, an Info title that is not literally in the capture is replaced by the capture text:
  // nothing of a code can get lost or "corrected", at worst the item holds more than it should.
  //
  // Code also decides what goes under Codes, not the model: a code whose words say it is one
  // ("parkeercode kantoor 4821#"), unless Jesse named a group in front ("Kantoor: …"). In
  // "Fietsslot: 4821" those words are the code's own name, unless Info has a group by that name.
  if (context.text?.trim()) {
    const typed = context.text.trim();
    const front = splitTopic(typed);
    const ownName = front !== null && !matchTopic(front.topic, context.infoTopics ?? []) && namesCode(front.topic, front.rest);
    for (const item of settled) {
      if (item.list !== 'info') continue;
      const group = front && !ownName && (isCodes(front.topic) ? CODES : item.topic && front.topic.toLowerCase() === item.topic.toLowerCase() ? item.topic : null);
      if (only) item.title = factTitle(front && group ? front.rest : typed);
      else if (!literallyIn(typed, item.title)) item.title = factTitle(typed);
      if (group) item.topic = group;
      else if (saysCode(item.title) || (only && ownName) || (isCodes(item.topic) && isCodeFact(item.title))) item.topic = CODES;
      else if (isCodes(item.topic)) item.topic = null;
    }
  }
  // A long message stays whole on every list (a thought and Info already do): shortened to a
  // to-do's title, most of its words would be gone from the app. Its row shows a short title.
  const whole = context.text && isLong(context.text) ? capitalizeFirst(context.text.trim()) : null;
  if (whole && (only?.list === 'personal' || only?.list === 'work')) only.title = whole;
  // Words in quotation marks (a message to send) must reach the item exactly as typed.
  // If the model changed or dropped them, the capture text is used as it is: nothing is lost.
  if ((only?.list === 'personal' || only?.list === 'work') && context.text?.trim()) {
    const title = squash(only.title);
    if (quotedPassages(context.text).some((quote) => !title.includes(squash(quote)))) only.title = capitalizeFirst(context.text.trim());
  }
  // "vanavond half 12" says exactly when: no reminder for 11:30 or for tomorrow, whatever the model made of it.
  if (context.text && context.capturedAt) {
    const held = heldToWords(context.text, context.capturedAt, settings);
    for (const item of settled) {
      if (item.remindAt) item.remindAt = held(item.remindAt, 'reminder');
      // A deadline that is only a day says nothing about the clock.
      if (item.dueAt && item.dueAt.length > 10) item.dueAt = held(item.dueAt, 'deadline');
    }
  }
  // The phone computed relative times exactly, from the moment of typing. Keep its value.
  // Not forced onto a thought: a time in a thought is usually part of what Jesse wants to say.
  if (deviceRemindAt) {
    const device = Date.parse(deviceRemindAt);
    if (only && only.list !== 'thoughts' && only.list !== 'info') only.remindAt = deviceRemindAt;
    else for (const item of settled) if (item.remindAt && Math.abs(Date.parse(item.remindAt) - device) <= SNAP_MS) item.remindAt = deviceRemindAt;
  }
  // What Jesse put in brackets is a detail of the same task ("koppelmaatjes uitzoeken (Mevrouw
  // Jansen bellen)") and must not get lost when the model tidies the title. A passage whose
  // words are not all in the title is added back as typed, in brackets; only small words and
  // the time words that became the reminder or deadline may be gone. At worst the title says
  // something twice.
  if ((only?.list === 'personal' || only?.list === 'work') && context.text?.trim()) {
    const timed = Boolean(only.remindAt || only.dueAt);
    for (const passage of bracketedPassages(context.text)) {
      if (!holdsWords(only.title, passage, timed)) only.title = `${only.title} (${squash(passage)})`;
    }
  }
  // A clock time that did not become the reminder or deadline is part of what Jesse wants to
  // do or say: "vanavond tegen Demi zeggen dat we om 10 uur bij het station afspreken" keeps
  // "om 10 uur" (the reminder is this evening). The model dropped it in about half of the eval
  // runs, so code puts it back as typed, after the last word that came before it.
  if ((only?.list === 'personal' || only?.list === 'work' || only?.list === 'thoughts') && context.text?.trim()) {
    for (const clock of clockTimes(context.text)) {
      if (holdsWords(only.title, clock.words, false)) continue;
      if (isTimeOf(only, clock, settings.timeZone)) continue;
      only.title = insertWords(only.title, context.text, clock);
    }
  }
  // Split into groceries, a long message may hold words that are in none of their titles. Then the
  // message itself is kept whole: in its one item that is not a grocery, or as a thought next to
  // them (only groceries are split). No word and no reminder is lost.
  if (whole && settled.length && fixedList !== 'groceries' && !holdsMost(settled, whole)) {
    const other = settled.find((i) => i.list !== 'groceries');
    if (other) other.title = other.list === 'info' ? factTitle(context.text!.trim()) : whole;
    else {
      const item = { title: whole, list: fixedList ?? ('thoughts' as const), topic: null, remindAt: null, dueAt: null, grocery: null, confidence: 1, unsorted: false };
      settled.push(withTopic(item, context));
    }
  }
  return settled;
}

/**
 * settle for a capture whose "elke ochtend" and "blijf herinneren" were read by code first
 * (`said`). When what came out is not a to-do they can belong to, the capture is filed as typed.
 */
export function settleSaid(
  items: SortedItem[],
  said: Said,
  fixedList: ListId | null,
  deviceRemindAt: string | null,
  settings: Settings,
  context: SettleContext & { text: string; capturedAt: Date },
): (SortedItem & { unsorted: boolean })[] {
  if (said.every || said.nag) {
    const done = withEvery(settle(items, fixedList, deviceRemindAt, settings, { ...context, text: said.text, every: said.every !== null }), said, context.capturedAt, settings);
    if (done) return done;
    // The time was that of the stand-in ("morgenochtend"), which he never said.
    if (said.every) items = items.map((i) => ({ ...i, remindAt: null, dueAt: null }));
  }
  return settle(items, fixedList, deviceRemindAt, settings, context);
}

/** The phrases are only read where the item can be a to-do: not after the Groceries, Thoughts or Info prefix. */
export const saidIn = (text: string, fixedList: ListId | null): Said =>
  !fixedList || fixedList === 'personal' || fixedList === 'work' ? readEvery(text) : { text, standIn: null, every: null, nag: false };

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Whether the item's reminder or deadline is at that clock time (as "10 uur" may be 22:00). */
function isTimeOf(item: SortedItem, clock: { minutes: number; exact: boolean }, timeZone: string): boolean {
  const times = [item.remindAt, item.dueAt && item.dueAt.length > 10 ? item.dueAt : null];
  return times.some((time) => {
    if (!time) return false;
    const { hour, minute } = toWallTime(new Date(time), timeZone);
    const minutes = hour * 60 + minute;
    return clock.exact ? minutes === clock.minutes % (24 * 60) : minutes % (12 * 60) === clock.minutes % (12 * 60);
  });
}

/** The title with a passage of the text put back: after the last title word that came before it in the text, else at the end. */
function insertWords(title: string, text: string, passage: { start: number; words: string }): string {
  const tokens = title.split(/\s+/).filter(Boolean);
  const have = tokens.map((t) => bareWords(t)[0] ?? '');
  let next = 0;
  let after = -1;
  for (const m of text.slice(0, passage.start).matchAll(/\S+/g)) {
    const word = bareWords(m[0])[0];
    if (!word) continue;
    const at = have.indexOf(word, next);
    if (at < 0) continue;
    after = at;
    next = at + 1;
  }
  const words = squash(passage.words);
  if (after < 0 || after === tokens.length - 1) return `${title.replace(/[.!]$/, '')} ${words}`;
  return [...tokens.slice(0, after + 1), words, ...tokens.slice(after + 1)].join(' ');
}

/** Whether a title is literally part of the text (spacing aside; the first letter may have been capitalised). */
function literallyIn(text: string, title: string): boolean {
  const body = squash(text);
  const t = squash(title);
  return body.includes(t) || body.includes(t.charAt(0).toLowerCase() + t.slice(1));
}

/** Only thoughts and Info carry a topic, in the spelling already in use for that list when there is one. */
function withTopic<T extends SortedItem>(item: T, context: SettleContext): T {
  const { topic, ...rest } = item;
  if (item.list !== 'thoughts' && item.list !== 'info') return rest as T;
  const known = (item.list === 'info' ? context.infoTopics : context.topics) ?? [];
  return { ...rest, topic: topic ? (matchTopic(topic, known) ?? topic) : null } as T;
}

const UPSERT_ITEM = `
INSERT INTO items (
  id, capture_id, list, title, remind_at, due_at, notified_at, status, touched_at,
  grocery_canonical, grocery_display, grocery_quantity, grocery_section,
  unsorted, provisional, created_at, updated_at, deleted_at, rev, topic, starred, sorted_list, sorted_topic, private, repeat, nag)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 'open', ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14, NULL, ${REV} - ?15, ?16, ?17, ?3, ?16, ?18, ?19, ?20)
ON CONFLICT (id) DO UPDATE SET
  -- What the sorter decided, kept apart: a later edit changes list and topic, not these.
  sorted_list = excluded.sorted_list, sorted_topic = excluded.sorted_topic,
  tidied = CASE WHEN excluded.title IS items.title THEN items.tidied ELSE NULL END,
  headline = CASE WHEN excluded.title IS items.title THEN items.headline ELSE NULL END,
  headline_tries = CASE WHEN excluded.title IS items.title THEN items.headline_tries ELSE 0 END,
  headline_next_at = CASE WHEN excluded.title IS items.title THEN items.headline_next_at ELSE NULL END,
  cover = CASE WHEN excluded.title IS items.title THEN items.cover ELSE NULL END,
  cover_tries = CASE WHEN excluded.title IS items.title THEN items.cover_tries ELSE 0 END,
  cover_next_at = CASE WHEN excluded.title IS items.title THEN items.cover_next_at ELSE NULL END,
  -- Made private on the phone while the model was answering: it stays private.
  private = max(items.private, excluded.private),
  list = excluded.list, title = excluded.title, topic = excluded.topic,
  notified_at = CASE WHEN excluded.remind_at IS items.remind_at THEN items.notified_at ELSE NULL END,
  remind_at = excluded.remind_at, due_at = excluded.due_at, repeat = excluded.repeat, nag = excluded.nag,
  grocery_canonical = excluded.grocery_canonical, grocery_display = excluded.grocery_display,
  grocery_quantity = excluded.grocery_quantity, grocery_section = excluded.grocery_section,
  unsorted = excluded.unsorted, provisional = 0, updated_at = excluded.updated_at, rev = excluded.rev`;

/** Writes the items. False, and nothing written, when Jesse dealt with the provisional one in the meantime. */
async function apply(
  deps: SortDeps,
  capture: CaptureRow,
  provisional: ItemRow,
  items: (SortedItem & { unsorted: boolean })[],
  isPrivate: boolean,
): Promise<boolean> {
  const { db, now } = deps;
  const [still, groceries] = await db.batch([
    db.prepare("SELECT id FROM items WHERE id = ?1 AND provisional = 1 AND status = 'open' AND deleted_at IS NULL").bind(provisional.id),
    db
      .prepare(
        `SELECT id, grocery_canonical, grocery_quantity, updated_at FROM items
         WHERE list = 'groceries' AND status = 'open' AND deleted_at IS NULL AND grocery_canonical IS NOT NULL AND private = 0
           AND (capture_id IS NULL OR capture_id != ?1)`,
      )
      .bind(capture.id),
  ]);
  if (!still!.results.length) return false;
  // A private grocery is never merged into one already on the list, nor the other way
  // round: a merge would show it under the other's name, or hide the other under a cover.
  const open = isPrivate ? [] : (groceries!.results as unknown as OpenGrocery[]);
  const onList = new Map(open.map((g) => [g.grocery_canonical, g]));

  interface NewRow {
    id: string;
    item: SortedItem & { unsorted: boolean };
  }
  const rows: NewRow[] = [];
  const bumps = new Map<string, { quantity: number; updatedAt: string; added: number }>();
  const created = new Map<string, NewRow>(); // groceries made in this same capture
  let usedProvisional = false;
  let extra = 0;

  for (const item of items) {
    const key = item.grocery?.canonicalName;
    const add = item.grocery?.quantity ?? 1;
    // Already on the list: bump its quantity instead of adding a duplicate.
    const existing = key ? onList.get(key) : undefined;
    if (existing) {
      const before = bumps.get(existing.id);
      const current = before?.quantity ?? existing.grocery_quantity ?? 1;
      bumps.set(existing.id, { quantity: current + add, updatedAt: after(existing.updated_at, now), added: (before?.added ?? 0) + add });
      continue;
    }
    const twin = key ? created.get(key) : undefined;
    if (twin?.item.grocery) {
      twin.item = { ...twin.item, grocery: { ...twin.item.grocery, quantity: (twin.item.grocery.quantity ?? 1) + add } };
      continue;
    }
    // The first new item takes over the provisional item's id; the rest get stable derived ids.
    const row: NewRow = { id: usedProvisional ? await derivedId(capture.id, ++extra) : provisional.id, item };
    usedProvisional = true;
    rows.push(row);
    if (key) created.set(key, row);
  }

  const statements: D1PreparedStatement[] = [];
  let k = 0;
  for (const row of rows) {
    const { item } = row;
    const g = item.grocery;
    const isProvisional = row.id === provisional.id;
    statements.push(
      db
        .prepare(UPSERT_ITEM)
        .bind(
          row.id,
          capture.id,
          item.list,
          item.title,
          item.remindAt,
          item.dueAt,
          provisional.touched_at,
          g?.canonicalName ?? null,
          g?.displayName ?? null,
          g?.quantity ?? null,
          g?.section ?? null,
          item.unsorted ? 1 : 0,
          // One millisecond apart, so the items keep the order they were written in.
          new Date(Date.parse(provisional.created_at) + k).toISOString(),
          isProvisional ? after(provisional.updated_at, now) : now.toISOString(),
          k++,
          item.list === 'thoughts' || item.list === 'info' ? (item.topic ?? null) : null,
          // A star set on the provisional item carries over to everything it became.
          provisional.starred,
          // So does private, and the private prefix makes everything of the capture private.
          isPrivate ? 1 : 0,
          item.repeat ?? null,
          item.nag ? 1 : 0,
        ),
    );
  }
  for (const [id, bump] of bumps) {
    statements.push(
      db
        .prepare(`UPDATE items SET grocery_quantity = ?2, touched_at = ?3, updated_at = ?4, rev = ${REV} - ?5, starred = max(starred, ?6) WHERE id = ?1`)
        .bind(id, bump.quantity, now.toISOString(), bump.updatedAt, k++, provisional.starred),
    );
  }
  if (bumps.size) {
    // What this capture added to lines already on the list: Undo takes it off again (sync.ts).
    const merged = [...bumps].map(([id, bump]) => ({ id, amount: bump.added }));
    statements.push(db.prepare('UPDATE captures SET merged = ?2 WHERE id = ?1').bind(capture.id, JSON.stringify(merged)));
  }
  if (!usedProvisional) {
    // Everything merged into existing groceries: the provisional item has no reason to exist.
    const stamp = after(provisional.updated_at, now);
    statements.push(
      db.prepare(`UPDATE items SET deleted_at = ?2, updated_at = ?2, provisional = 0, rev = ${REV} - ?3 WHERE id = ?1`).bind(provisional.id, stamp, k++),
    );
  }
  statements.push(
    db
      .prepare(`UPDATE captures SET sort_status = 'sorted', sort_next_at = NULL, sort_error = NULL, rev = ${REV} - ?2 WHERE id = ?1`)
      .bind(capture.id, k++),
  );
  await db.batch([bumpSeq(db, k), ...statements]);
  return true;
}

export async function sortCapture(deps: SortDeps, captureId: string, timeoutMs: number): Promise<SortOutcome> {
  const { db, settings, now } = deps;
  const capture = await claim(db, captureId, now);
  if (!capture) return 'busy';

  const { results: items } = await db
    .prepare('SELECT id, status, provisional, remind_at, touched_at, created_at, updated_at, starred, private FROM items WHERE capture_id = ?1 AND deleted_at IS NULL')
    .bind(captureId)
    .all<ItemRow>();
  const provisional = items.find((i) => i.provisional === 1 && i.status === 'open');
  if (!provisional) {
    // Already fixed by hand, ticked off or removed: the sorter must not overwrite that.
    await finish(db, captureId, 'sorted', null, null);
    return 'skipped';
  }

  if (!(await reserveCall(db, settings, now))) {
    await noteDown(db, 'limit', now, settings.timeZone);
    await finish(db, captureId, 'pending', plusMs(now, 3_600_000), 'daily cap reached', true);
    return 'capped';
  }

  const capturedAt = new Date(capture.captured_at);
  // The private prefix goes first ("xw …" → private, "w …"); the model never sees it.
  const plain = splitPrivate(capture.text, settings.privatePrefix, settings.prefixes);
  const isPrivate = plain.isPrivate || provisional.private === 1;
  const { list: fixedList, rest } = splitPrefix(plain.text, settings.prefixes);
  // In one go: a request may ask the database 50 things, and a batch counts as one (see index.ts).
  const learn = settings.llm.learnFromFixes;
  const [ofThoughts, ofInfo, fixed] = await db.batch([topicsQuery(db), topicsQuery(db, 30, 'info'), ...(learn ? [fixesQuery(db)] : [])]);
  const topics = topicsIn(ofThoughts!);
  const infoTopics = topicsIn(ofInfo!);
  const fixes = fixed ? fixesIn(fixed, settings.prefixes, undefined, settings.privatePrefix) : [];

  let sorted: SortedItem[];
  let text = rest;
  let deviceRemindAt = parseCapture(plain.text, capturedAt, settings.prefixes).remindAt;
  // Every answer is counted, also a useless one: it still cost money. Stored once, for all calls together.
  let used = NO_USAGE;
  const counted = (answer: ModelAnswer) => {
    used = addUsage(used, { calls: 0, ...answer.tokens });
    return answer.output;
  };
  // The sorter reads a capture that repeats as if it were for one time.
  const ask = () => deps.sorter({ text: saidIn(text, fixedList).text, capturedAt, settings, fixedList, deviceRemindAt, topics, infoTopics, fixes, spoken: capture.spoken === 1 }, timeoutMs).then(counted);
  try {
    let asked = ask();
    if (capture.spoken === 1 && canBeChecked(rest)) {
      // The words of a short recording are checked at the same time. Most are right, and then
      // the answer is here already; else the sorter is asked again, with what was said.
      const [said] = await Promise.all([listen(deps, captureId, rest, timeoutMs + LISTEN_MORE_MS, counted), asked.catch(() => null)]);
      if (said !== rest && (await reserveCall(db, settings, now))) {
        text = said;
        deviceRemindAt = parseCapture(text, capturedAt, {}).remindAt;
        asked = ask();
      }
    }
    sorted = parseSortOutput(await asked, settings, text);
    if (!sorted.length) throw new Error('model returned no items');
  } catch (err) {
    await recordTokens(db, settings, now, used);
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    // No answer at all says something about sorting; an answer that makes no sense only about this capture.
    if (used.inputTokens === 0 && !(err instanceof InvalidOutput)) await noteDown(db, whyDown(message), now, settings.timeZone);
    if (REFUSED.test(message)) {
      // Every capture would run out of attempts within hours, and stay unsorted after the key is
      // replaced. So this counts as no attempt, and as no call either: it cost nothing.
      await db.prepare('UPDATE llm_usage SET calls = max(0, calls - 1) WHERE day = ?1').bind(localDate(now, settings.timeZone)).run();
      await finish(db, captureId, 'pending', plusMs(now, REFUSED_MINUTES * 60_000), message, true);
      return 'refused';
    }
    const exhausted = capture.sort_attempts >= MAX_ATTEMPTS;
    const wait = BACKOFF_MINUTES[Math.min(capture.sort_attempts, BACKOFF_MINUTES.length) - 1] ?? 360;
    await finish(db, captureId, exhausted ? 'failed' : 'pending', exhausted ? null : plusMs(now, wait * 60_000), message);
    return 'failed';
  }

  await recordTokens(db, settings, now, used);

  if (await apply(deps, capture, provisional, settleSaid(sorted, saidIn(text, fixedList), fixedList, deviceRemindAt, settings, { text, topics, infoTopics, capturedAt }), isPrivate)) return 'sorted';
  // Fixed by hand, ticked off or removed while the model was answering: that stands too.
  await finish(db, captureId, 'sorted', null, null);
  return 'skipped';
}

/**
 * The words of a short recording with the misheard ones put right. When that fails they stay as
 * they were heard: an item in its list now is worth more than a perfect one later.
 */
async function listen(deps: SortDeps, captureId: string, heard: string, timeoutMs: number, counted: (answer: ModelAnswer) => unknown): Promise<string> {
  const { db, listener, settings, now } = deps;
  if (!listener || !(await reserveCall(db, settings, now))) return heard;
  try {
    const known = await knownWords(db, settings, captureId);
    return await asMeant(heard, (input) => listener(input, timeoutMs).then(counted), known);
  } catch (err) {
    console.error('listen', captureId, err instanceof Error ? err.message : 'failed');
    return heard;
  }
}

// SQLite returns the other columns of the row that holds MAX(): the latest spelling.
const topicsQuery = (db: D1Database, limit = 30, list: 'thoughts' | 'info' = 'thoughts') =>
  db
    .prepare(
      `SELECT topic, MAX(updated_at) AS used FROM items
       WHERE list = ?2 AND topic IS NOT NULL AND deleted_at IS NULL
       GROUP BY lower(topic) ORDER BY used DESC LIMIT ?1`,
    )
    .bind(limit, list);
const topicsIn = (answer: D1Result) => (answer.results as unknown as { topic: string }[]).map((r) => r.topic);

/** Topics on thoughts (or Info's groups), most recently used first, in their latest spelling. */
export async function knownTopics(db: D1Database, limit = 30, list: 'thoughts' | 'info' = 'thoughts'): Promise<string[]> {
  return topicsIn(await topicsQuery(db, limit, list).all());
}

/** The cron's share: captures the sync request could not sort in time, oldest first. */
export async function sortPending(deps: SortDeps, limit: number, timeoutMs: number): Promise<Record<SortOutcome, number>> {
  const tally: Record<SortOutcome, number> = { sorted: 0, skipped: 0, failed: 0, capped: 0, refused: 0, busy: 0 };
  const { results } = await deps.db
    .prepare(
      `SELECT id FROM captures
       WHERE sort_status IN ('pending', 'sorting') AND deleted_at IS NULL AND (sort_next_at IS NULL OR sort_next_at <= ?1)
       ORDER BY captured_at LIMIT ?2`,
    )
    .bind(deps.now.toISOString(), limit)
    .all<{ id: string }>();
  for (const { id } of results) {
    const outcome = await sortCapture(deps, id, timeoutMs);
    tally[outcome]++;
    // The next one would get the same answer.
    if (outcome === 'capped' || outcome === 'refused') break;
  }
  return tally;
}
