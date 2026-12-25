// Pure functions that decide what each screen shows. Tested without a browser.
import { isCodes, splitCode } from '$shared/codes';
import { firstWords, hasShortTitles, needsHeadline, shortTitleOf, wordCount } from '$shared/headline';
import { isLong } from '$shared/long';
import { coverOf, DOTS, infoLabel } from '$shared/private';
import { parseRepeat } from '$shared/repeat';
import { sectionFor, type Settings } from '$shared/settings';
import { addDays, dueDate, localDate } from '$shared/time';
import { byTimeThenNewest, todayView, type TodayView } from '$shared/today';
import { APP_VERB } from '$shared/message';
import { capitalizeFirst, quotedPassages, textOf } from '$shared/text';
import { topicKey } from '$shared/topics';
import type { Capture, Item, ListId } from '$shared/types';

export { byTimeThenNewest, todayView, type TodayView } from '$shared/today';

const open = (i: Item): boolean => i.status === 'open' && i.deletedAt === null;

/** Starred items before the rest; otherwise no opinion. */
export const starredFirst = (a: Item, b: Item): number => Number(Boolean(b.starred)) - Number(Boolean(a.starred));

/** A Work or Personal tab: starred first, then timed items (soonest first), then the rest, newest first. */
export function listItems(items: Item[], list: ListId): Item[] {
  return items.filter((i) => open(i) && i.list === list).sort((a, b) => starredFirst(a, b) || byTimeThenNewest(a, b));
}

/** How many local days, today included, the Home feed goes back. */
export const HOME_DAYS = 7;
/** How many local days after today "Coming up" looks ahead. */
export const UPCOMING_DAYS = 7;
/** How many local days before its day a monthly item shows on Home. */
export const MONTHLY_AHEAD_DAYS = 3;

export interface HomeDay {
  /** Local date, YYYY-MM-DD. */
  day: string;
  items: Item[];
}

export interface HomeView extends TodayView {
  /** Open starred items of every list, groceries too, that are not already overdue or due today. */
  starred: Item[];
  /** Dated within the next UPCOMING_DAYS local days, soonest first, whenever they were added. */
  upcoming: Item[];
  days: HomeDay[];
}

/** The first local day after today that an item is dated for: its reminder or its deadline. */
function comingDay(item: Item, today: string, timeZone: string): string | null {
  const days: string[] = [];
  if (item.remindAt) days.push(localDate(new Date(item.remindAt), timeZone));
  if (item.dueAt) days.push(dueDate(item.dueAt, timeZone));
  return days.filter((d) => d > today).sort()[0] ?? null;
}

/**
 * Whether a repeating item that is not due yet stays off Home: every day and every week show on
 * the day itself only, every month from MONTHLY_AHEAD_DAYS before.
 */
function waitsForItsDay(item: Item, today: string, timeZone: string): boolean {
  const repeat = item.remindAt ? parseRepeat(item.repeat) : null;
  if (!repeat) return false;
  if (repeat.every !== 'month') return true;
  const day = comingDay(item, today, timeZone);
  return day !== null && day > addDays(today, MONTHLY_AHEAD_DAYS);
}

/**
 * Home: what needs attention (overdue, due today) pinned on top, then starred items (until
 * they are ticked off, however old), then what is dated within the next UPCOMING_DAYS, soonest
 * first, then every other open item captured in the last HOME_DAYS local days, newest day first.
 * Groceries stay on their own tab unless starred or dated, a repeating item stays off Home until
 * its day (monthly: a few days before), and an item is never listed twice. Within a day the newest capture comes first, but the items one
 * capture was split into keep their written order.
 */
export function homeView(items: Item[], now: Date, timeZone: string): HomeView {
  const pinned = todayView(items, now, timeZone);
  const timed = new Set([...pinned.overdue, ...pinned.today].map((i) => i.id));
  const today = localDate(now, timeZone);
  const rest = items.filter((i) => open(i) && !timed.has(i.id) && !waitsForItsDay(i, today, timeZone));
  const starred = rest.filter((i) => i.starred).sort(byTimeThenNewest);
  const until = addDays(today, UPCOMING_DAYS);
  const coming = new Map<string, string>();
  for (const i of rest) {
    const day = i.starred ? null : comingDay(i, today, timeZone);
    if (day && day <= until) coming.set(i.id, day);
  }
  const upcoming = rest.filter((i) => coming.has(i.id)).sort((a, b) => coming.get(a.id)!.localeCompare(coming.get(b.id)!) || byTimeThenNewest(a, b));
  const first = addDays(today, -(HOME_DAYS - 1));
  const recent = rest.filter((i) => i.list !== 'groceries' && !i.starred && !coming.has(i.id));

  // A capture's items sort by when the capture started, then in the order they were written.
  const captureStart = new Map<string, string>();
  for (const i of recent) {
    const key = i.captureId ?? i.id;
    const seen = captureStart.get(key);
    if (!seen || i.createdAt < seen) captureStart.set(key, i.createdAt);
  }
  const start = (i: Item) => captureStart.get(i.captureId ?? i.id)!;

  const byDay = new Map<string, Item[]>();
  for (const item of recent) {
    const local = localDate(new Date(start(item)), timeZone);
    const day = local > today ? today : local; // a phone clock that ran ahead still counts as today
    if (day < first) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const days = [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({ day, items: list.sort((a, b) => start(b).localeCompare(start(a)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) }));
  return { ...pinned, starred, upcoming, days };
}

/** Wording without capitals, accents, punctuation and extra spaces: "Tandarts bellen!" = "tandarts  bellen". */
export function wording(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('nl')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Typed twice: the open Personal or Work to-do that says the same as a fresh capture, if any
 * (the oldest one). Only for a capture without a time: a new time is new information. Private
 * items, groceries (they merge by themselves), thoughts and Info never match.
 */
export function twinOf(items: Item[], fresh: Item): Item | null {
  const todo = (i: Item) => (i.list === 'personal' || i.list === 'work') && !i.private;
  if (!todo(fresh) || fresh.remindAt || fresh.dueAt) return null;
  const words = wording(fresh.title);
  if (!words) return null;
  const twins = items.filter((i) => open(i) && todo(i) && i.id !== fresh.id && wording(i.title) === words);
  return twins.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;
}

/**
 * Next up: the open item whose reminder is the first one still to come today (local time).
 * Null when nothing timed is left today: Home then shows no card.
 */
export function nextUp(items: Item[], now: Date, timeZone: string): Item | null {
  const today = localDate(now, timeZone);
  const ahead = items.filter((i) => open(i) && i.remindAt !== null && Date.parse(i.remindAt) > now.getTime() && localDate(new Date(i.remindAt), timeZone) === today);
  return ahead.sort((a, b) => a.remindAt!.localeCompare(b.remindAt!) || a.createdAt.localeCompare(b.createdAt))[0] ?? null;
}

/** "in 25 min", "in 2 h 10 min", "in 5 h": how long until a moment that is still ahead. */
export function untilText(at: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours < 3 && rest ? `in ${hours} h ${rest} min` : `in ${hours} h`;
}

/**
 * The day in one line, for the top of Home: "Quiet day: 2 things, next at 13:43".
 * `count` is what is overdue or due today; `nextAt` the time on the Next up card, if any.
 */
export function dayLine(count: number, nextAt: string | null): string {
  if (!count) return 'Nothing due today';
  const mood = count <= 2 ? 'Quiet day' : count <= 5 ? 'Steady day' : 'Full day';
  return `${mood}: ${count} ${count === 1 ? 'thing' : 'things'}${nextAt ? `, next at ${nextAt}` : ''}`;
}

export interface TopicGroup {
  /** The topic as most recently spelled; null = thoughts without a topic. */
  topic: string | null;
  items: Item[];
}

/**
 * Open thoughts grouped by topic. Topics holding a starred thought come first; then the
 * topic with the newest thought, and thoughts without a topic last. Within a topic the
 * starred thoughts come first, then the oldest, so it reads as a list of things to bring up.
 * Starred thoughts stay inside their topic, so "Talked about" only ticks off what it shows.
 */
export function thoughtsView(items: Item[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup & { latest: string; starred: boolean }>();
  for (const item of items) {
    if (!open(item) || item.list !== 'thoughts') continue;
    const key = topicKey(item.topic);
    const group = groups.get(key) ?? { topic: null, items: [], latest: '', starred: false };
    group.items.push(item);
    if (item.starred) group.starred = true;
    if (item.createdAt >= group.latest) {
      group.latest = item.createdAt;
      group.topic = item.topic?.trim() || null;
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => Number(b.starred) - Number(a.starred) || Number(a.topic === null) - Number(b.topic === null) || b.latest.localeCompare(a.latest))
    .map(({ topic, items: list }) => ({
      topic,
      items: list.sort((a, b) => starredFirst(a, b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    }));
}

const az = (a: string, b: string) => a.localeCompare(b, 'nl', { sensitivity: 'base', numeric: true });

export interface CodeTile {
  item: Item;
  /** What the code is for; empty when the text is nothing but a code. */
  name: string;
  code: string;
  /** A long code or name gets a whole row instead of half of one. */
  wide: boolean;
}

/** What fits half the width of a phone: a code on one line, a name on two. */
const TILE_CODE = 8;
const TILE_NAME = 30;

/**
 * The Codes group of Info: a tile for every item that is clearly a name and a code, and a normal
 * row for what a tile can't show (two codes in one item, a note, a reminder set by hand).
 * Starred first; then the small tiles before the wide ones; then by name. A small one left over
 * above a wide one fills its row, so there is no hole in the middle. A private one shows its
 * cover and dots, unless `revealed`.
 */
export function codesView(items: Item[], revealed = false): { tiles: CodeTile[]; rows: Item[] } {
  const tiles: CodeTile[] = [];
  const rows: Item[] = [];
  for (const item of items) {
    if (!open(item) || item.list !== 'info' || !isCodes(item.topic)) continue;
    const found = splitCode(item.title);
    if (!found || item.remindAt || item.dueAt) {
      rows.push(item);
      continue;
    }
    const { name, code } = item.private && !revealed ? { name: item.ownCover || infoLabel(item.title, item.topic), code: DOTS } : found;
    tiles.push({ item, name, code, wide: code.length > TILE_CODE || name.length > TILE_NAME });
  }
  tiles.sort((a, b) => starredFirst(a.item, b.item) || Number(a.wide) - Number(b.wide) || az(a.name, b.name) || az(a.item.title, b.item.title) || a.item.id.localeCompare(b.item.id));
  const small = tiles.filter((t) => !t.wide);
  if (small.length % 2 && tiles.at(-1)!.wide) small.at(-1)!.wide = true;
  rows.sort((a, b) => starredFirst(a, b) || az(a.title, b.title) || a.id.localeCompare(b.id));
  return { tiles, rows };
}

/**
 * The rest of Info grouped by topic, for looking things up: topics in alphabetical order (no
 * topic last), and within a topic the starred ones first, then alphabetical. Info is never ticked
 * off, but an item moved away or put aside ("not needed anymore") is not shown.
 */
export function infoView(items: Item[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup & { latest: string }>();
  for (const item of items) {
    if (!open(item) || item.list !== 'info' || isCodes(item.topic)) continue;
    const key = topicKey(item.topic);
    const group = groups.get(key) ?? { topic: null, items: [], latest: '' };
    group.items.push(item);
    if (item.createdAt >= group.latest) {
      group.latest = item.createdAt;
      group.topic = item.topic?.trim() || null;
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => Number(a.topic === null) - Number(b.topic === null) || az(a.topic ?? '', b.topic ?? ''))
    .map(({ topic, items: list }) => ({ topic, items: list.sort((a, b) => starredFirst(a, b) || az(a.title, b.title) || a.id.localeCompare(b.id)) }));
}

/**
 * What the Copy button of an Info item copies: the part after "label: ", when the text has
 * that shape ("Wifi kantoor: Gast-2026" → "Gast-2026"), otherwise the whole text.
 */
export function infoValue(text: string): string {
  const m = /^([^:\n]{1,40}):\s+(\S[\s\S]*)$/.exec(text.trim());
  if (m && m[1]!.trim().split(/\s+/).length <= 4) return m[2]!.trim();
  return text.trim();
}

export function isOverdue(item: Item, now: Date, timeZone: string): boolean {
  if (item.status !== 'open') return false;
  if (item.remindAt && item.remindAt < now.toISOString()) return true;
  return Boolean(item.dueAt && dueDate(item.dueAt, timeZone) < localDate(now, timeZone));
}

export interface GrocerySection {
  name: string;
  items: Item[];
}

export const RECENT_GROCERIES = 20;

const byCreated = (a: Item, b: Item) => a.createdAt.localeCompare(b.createdAt);

/**
 * Open groceries: starred ones on top, the rest grouped by section in the configured order
 * (a starred line is not repeated in its section), plus recently ticked ones.
 */
export function groceryView(items: Item[], settings: Settings): { starred: Item[]; sections: GrocerySection[]; recent: Item[] } {
  const groceries = items.filter((i) => i.list === 'groceries' && i.deletedAt === null);
  const order = settings.grocerySections;
  const starred = groceries.filter((i) => open(i) && i.starred).sort(byCreated);
  const bySection = new Map<string, Item[]>();
  for (const item of groceries.filter((i) => open(i) && !i.starred)) {
    // An item sorted before 9 Dec ("Dairy & eggs") shows under its new section ("Food").
    const name = sectionFor(item.grocery?.section, order);
    bySection.set(name, [...(bySection.get(name) ?? []), item]);
  }
  const names = [...order, ...[...bySection.keys()].filter((n) => !order.includes(n))];
  const sections = names
    .filter((name) => bySection.has(name))
    .map((name) => ({ name, items: bySection.get(name)!.sort(byCreated) }));

  // Ticked items, most recent first, without ones that are already back on the list.
  const openNames = new Set(groceries.filter(open).map(groceryKey));
  const seen = new Set<string>();
  const recent: Item[] = [];
  for (const item of groceries.filter((i) => i.status === 'done').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const key = groceryKey(item);
    if (openNames.has(key) || seen.has(key)) continue;
    seen.add(key);
    recent.push(item);
    if (recent.length === RECENT_GROCERIES) break;
  }
  return { starred, sections, recent };
}

/**
 * The grocery details that go with an edited item. Renaming a grocery also renames
 * what de-duplication matches on; moving it off the grocery list drops the details.
 * `section` is given only when it was picked in the edit sheet: an item moved to Groceries
 * by hand then gets details of its own; otherwise the stored section stays as it was.
 */
export function groceryAfterEdit(old: Item, title: string, list: ListId, section?: string): Item['grocery'] {
  if (list !== 'groceries') return null;
  const base = old.grocery ?? (section ? { canonicalName: title.trim().toLowerCase(), displayName: title, quantity: null, section } : null);
  if (!base) return null;
  const named = title === old.title ? base : { ...base, displayName: title, canonicalName: title.trim().toLowerCase() };
  return section && section !== named.section ? { ...named, section } : named;
}

export function groceryKey(item: Item): string {
  return (item.grocery?.canonicalName ?? item.title).trim().toLowerCase();
}

/**
 * What a row shows. A private item shows its cover title (unless `revealed`). A thought,
 * Personal or Work item with a short title shows that: one typed by hand, else the model's
 * for a long text (its first words until that arrives). The popup shows the full text.
 * Groceries show their quantity.
 */
export function itemLabel(item: Item, revealed = false): string {
  if (item.list === 'groceries') return groceryLabel(item, revealed);
  const cover = revealed ? null : coverOf(item);
  if (cover) return cover;
  if (item.list === 'info') return item.title; // a code is never cut short
  const short = shortTitleOf(item);
  if (short) return short;
  return needsHeadline(item.title) ? firstWords(textOf(item)) : item.title;
}

/**
 * The text of an item where a sentence names it (a toast, a closed search result): its cover
 * when private. A long message would fill the screen there, so it is named like on its row.
 */
export const shownText = (item: Item, revealed = false): string =>
  (revealed ? null : coverOf(item)) ?? (isLong(item.title) ? popupHeading(item)! : item.title);

/**
 * The heading of an item's popup: its short title, or null when the text is its own title. A
 * long message that has no short title yet is headed by its first words.
 */
export const popupHeading = (item: Item): string | null => shortTitleOf(item) ?? (isLong(item.title) ? firstWords(textOf(item)) : null);

/**
 * What speech recognition wrote down, word for word, for an item that was told with the mic.
 * Null for anything typed or shared, and while the item still says exactly that.
 */
export function literalText(item: Pick<Item, 'title' | 'tidied'>, capture: Pick<Capture, 'text' | 'spoken'> | null): string | null {
  if (!capture?.spoken) return null;
  const flat = (text: string) => capitalizeFirst(text.replace(/\s+/g, ' ').trim());
  return flat(capture.text) === flat(textOf(item)) ? null : capture.text.trim();
}

/**
 * Whether the server is still tidying up this recording, as far as this device can tell:
 * it was just told, and the item still says literally what was heard. A longer one takes longer.
 */
export function isBeingTidied(item: Item, capture: Pick<Capture, 'text' | 'spoken' | 'capturedAt'> | null, now: Date, settings: Settings): boolean {
  if (!capture?.spoken || item.tidied || !needsHeadline(item.title) || !hasShortTitles(item.list) || !settings.llm.enabled) return false;
  const minutes = (now.getTime() - Date.parse(capture.capturedAt)) / 60_000;
  return minutes < 3 + wordCount(item.title) / 1000 && literalText(item, capture) === null;
}

// ---- buttons that match the verb -----------------------------------------

const CALL_VERB = /(?<![\p{L}\p{N}])(bel|bellen|belt|opbellen|terugbellen|telefoneren|call|phone|ring)(?![\p{L}\p{N}])/iu;
/** Words that say nothing about who to call. */
const FILLER = new Set(['bel', 'bellen', 'belt', 'opbellen', 'terugbellen', 'telefoneren', 'call', 'phone', 'ring', 'even', 'nog', 'voor', 'met', 'over', 'naar', 'van', 'the', 'and', 'een', 'het', 'about', 'with', 'morgen', 'vandaag', 'straks', 'today', 'tomorrow']);

/**
 * The first phone number in a text, as written and as a dialler link; null when there is none.
 * A number starts with 0 or + and has 9 to 13 digits ("020 555 01 23", "06-12345678",
 * "+31 20 555 0123"), so codes, amounts and years never count.
 */
export function phoneIn(text: string): { shown: string; href: string } | null {
  for (const m of text.matchAll(/(?<![\d+])(\+|0)[\d\s().-]{7,20}\d/g)) {
    const shown = m[0].trim();
    const digits = shown.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 13) return { shown, href: `tel:${shown.startsWith('+') ? '+' : ''}${digits}` };
  }
  return null;
}

export interface VerbActions {
  /** "bellen" plus a number: in the item itself, or in Info under a name the item mentions. */
  call: { shown: string; href: string } | null;
  /** "appen": opens WhatsApp with the message ready (the words in quotation marks, else the message the server wrote). */
  whatsapp: string | null;
  /** The message the server wrote, when that is the one WhatsApp opens with: shown, so Jesse sees what he is about to send. */
  draft: string | null;
}

/** The words in quotation marks are a message to send; several quoted parts go together, a blank line apart. */
const quotedMessage = (item: Item): string => quotedPassages(item.title).join('\n\n');

/** What the Copy message button copies: the words in quotation marks, else the message the popup shows. Null: no button. */
export const messageToCopy = (item: Item): string | null => quotedMessage(item) || verbActions(item, []).draft;

/** Buttons that match what a to-do says: Call for "bellen", WhatsApp for "appen". Private items get none. */
export function verbActions(item: Item, items: Item[]): VerbActions {
  const none: VerbActions = { call: null, whatsapp: null, draft: null };
  if (item.private || item.list === 'info' || item.list === 'groceries') return none;
  let call: VerbActions['call'] = null;
  if (CALL_VERB.test(item.title)) {
    call = phoneIn(item.title);
    // A long message shares a word with many Info items; a number from there would be a guess.
    if (!call && !isLong(item.title)) {
      const names = wording(item.title).split(' ').filter((w) => w.length >= 3 && !FILLER.has(w));
      let best = 0;
      for (const info of items) {
        if (!open(info) || info.list !== 'info' || info.private) continue;
        const number = phoneIn(info.title);
        if (!number) continue;
        const words = new Set(wording(`${info.topic ?? ''} ${info.title}`).split(' '));
        const hits = names.filter((n) => words.has(n)).length;
        if (hits > best) [best, call] = [hits, number];
      }
    }
  }
  const quoted = quotedMessage(item);
  const draft = !quoted && item.message ? item.message : null;
  const message = quoted || draft;
  const whatsapp = message && APP_VERB.test(item.title) ? `whatsapp://send?text=${encodeURIComponent(message)}` : null;
  return { call, whatsapp, draft: whatsapp ? draft : null };
}

/**
 * Whether tapping the row first opens the popup with the full text. Every thought does,
 * so thoughts always behave the same, and every Info item (shown large, with Copy); a to-do
 * only when its row does not show all of it, or when it has a reminder.
 */
export function opensInFull(item: Item): boolean {
  // A private item: the tap is how its text is read. A reminder: the popup is where it is snoozed.
  if (item.list === 'thoughts' || item.list === 'info' || item.private || item.remindAt) return true;
  return hasShortTitles(item.list) && (needsHeadline(item.title) || Boolean(item.shortTitle));
}

/** What a grocery line shows. The title is the truth: it is what an edit changes. A private one shows its cover. */
export function groceryLabel(item: Item, revealed = false): string {
  const name = shownText(item, revealed);
  const q = item.grocery?.quantity;
  return q && q !== 1 ? `${name} × ${q}` : name;
}

export const ARCHIVE_LIMIT = 100;

export interface ArchiveEntry {
  item: Item;
  /** Ticked off by hand, or faded by the nightly clean-up. */
  kind: 'done' | 'faded';
}

/**
 * The archive: faded items plus ticked-off ones, latest first. Ticked groceries are
 * left out: they already have their own Recent row, and every shop would flood it.
 * `items` is what the app holds in memory (open and done); it wins over `archived`,
 * so an item that was just restored never shows twice.
 */
export function archiveView(archived: Item[], items: Item[], limit = ARCHIVE_LIMIT): ArchiveEntry[] {
  const inMemory = new Set(items.map((i) => i.id));
  const done: ArchiveEntry[] = items
    .filter((i) => i.status === 'done' && i.deletedAt === null && i.list !== 'groceries')
    .map((item) => ({ item, kind: 'done' }));
  const faded: ArchiveEntry[] = archived
    .filter((i) => i.status === 'archived' && i.deletedAt === null && !inMemory.has(i.id))
    .map((item) => ({ item, kind: 'faded' }));
  return [...done, ...faded].sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt)).slice(0, limit);
}
