// Pure functions that decide what each screen shows. Tested without a browser.
import { firstWords, needsHeadline } from '$shared/headline';
import type { Settings } from '$shared/settings';
import { addDays, dueDate, localDate } from '$shared/time';
import { byTimeThenNewest, todayView, type TodayView } from '$shared/today';
import { topicKey } from '$shared/topics';
import type { Item, ListId } from '$shared/types';

export { byTimeThenNewest, todayView, type TodayView } from '$shared/today';

const open = (i: Item): boolean => i.status === 'open' && i.deletedAt === null;

export function listItems(items: Item[], list: ListId): Item[] {
  return items.filter((i) => open(i) && i.list === list).sort(byTimeThenNewest);
}

/** How many local days, today included, the Home feed goes back. */
export const HOME_DAYS = 7;

export interface HomeDay {
  /** Local date, YYYY-MM-DD. */
  day: string;
  items: Item[];
}

export interface HomeView extends TodayView {
  days: HomeDay[];
}

/**
 * Home: what needs attention (overdue, due today) pinned on top, then every open item
 * captured in the last HOME_DAYS local days, newest day first. Groceries stay on their own
 * tab, and a pinned item is not listed twice. Within a day the newest capture comes first,
 * but the items one capture was split into keep their written order.
 */
export function homeView(items: Item[], now: Date, timeZone: string): HomeView {
  const pinned = todayView(items, now, timeZone);
  const skip = new Set([...pinned.overdue, ...pinned.today].map((i) => i.id));
  const today = localDate(now, timeZone);
  const first = addDays(today, -(HOME_DAYS - 1));
  const recent = items.filter((i) => open(i) && i.list !== 'groceries' && !skip.has(i.id));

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
  return { ...pinned, days };
}

export interface TopicGroup {
  /** The topic as most recently spelled; null = thoughts without a topic. */
  topic: string | null;
  items: Item[];
}

/**
 * Open thoughts grouped by topic. The topic with the newest thought comes first and
 * thoughts without a topic come last; within a topic the oldest thought is first, so
 * it reads as a list of things to bring up.
 */
export function thoughtsView(items: Item[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup & { latest: string }>();
  for (const item of items) {
    if (!open(item) || item.list !== 'thoughts') continue;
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
    .sort((a, b) => Number(a.topic === null) - Number(b.topic === null) || b.latest.localeCompare(a.latest))
    .map(({ topic, items: list }) => ({ topic, items: list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) }));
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

/** Open groceries grouped by section in the configured order, plus recently ticked ones. */
export function groceryView(items: Item[], settings: Settings): { sections: GrocerySection[]; recent: Item[] } {
  const groceries = items.filter((i) => i.list === 'groceries' && i.deletedAt === null);
  const order = settings.grocerySections;
  const fallback = order.includes('Other') ? 'Other' : (order[order.length - 1] ?? 'Other');
  const bySection = new Map<string, Item[]>();
  for (const item of groceries.filter(open)) {
    const wanted = item.grocery?.section;
    const name = wanted && order.includes(wanted) ? wanted : fallback;
    bySection.set(name, [...(bySection.get(name) ?? []), item]);
  }
  const names = [...order, ...[...bySection.keys()].filter((n) => !order.includes(n))];
  const sections = names
    .filter((name) => bySection.has(name))
    .map((name) => ({ name, items: bySection.get(name)!.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }));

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
  return { sections, recent };
}

/**
 * The grocery details that go with an edited item. Renaming a grocery also renames
 * what de-duplication matches on; moving it off the grocery list drops the details.
 */
export function groceryAfterEdit(old: Item, title: string, list: ListId): Item['grocery'] {
  if (list !== 'groceries' || !old.grocery) return null;
  if (title === old.title) return old.grocery;
  return { ...old.grocery, displayName: title, canonicalName: title.trim().toLowerCase() };
}

export function groceryKey(item: Item): string {
  return (item.grocery?.canonicalName ?? item.title).trim().toLowerCase();
}

/**
 * What a row shows. A thought with a short title typed by hand shows that; a long one
 * shows the model's short title (or its first words until the title arrives). The popup
 * shows the full text. Groceries show their quantity.
 */
export function itemLabel(item: Item): string {
  if (item.list === 'groceries') return groceryLabel(item);
  if (item.list === 'thoughts' && item.shortTitle) return item.shortTitle;
  if (item.list === 'thoughts' && needsHeadline(item.title)) return item.headline ?? firstWords(item.title);
  return item.title;
}

/** The heading of a thought's popup: the title typed by hand, else the model's for a long thought. */
export function thoughtHeading(item: Item): string | null {
  return item.shortTitle || (needsHeadline(item.title) ? (item.headline ?? null) : null);
}

/** What a grocery line shows. The title is the truth: it is what an edit changes. */
export function groceryLabel(item: Item): string {
  const name = item.title;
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
