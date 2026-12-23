// "Add" on the morning digest (idea 7, step 3): words typed into the notification become a
// capture, as if typed into the box, without the app being open. The service worker sends them
// here; the phone gets the items with its next sync. The capture is made with the same code the
// app uses (prefixes, private, "in 10 min", "Anouk: …" into a known topic), then sorted at once,
// so the answer can say where it went.
import { createCapture } from '../../shared/src/capture';
import { shortTitleOf } from '../../shared/src/headline';
import { clip } from '../../shared/src/long';
import { coverOf } from '../../shared/src/private';
import { againText } from '../../shared/src/repeat';
import type { Settings } from '../../shared/src/settings';
import { textOf } from '../../shared/src/text';
import { formatWhen } from '../../shared/src/time';
import { LIST_NAMES, MAX_TEXT_LENGTH, type CaptureSource, type Item } from '../../shared/src/types';
import { knownTopics, sortCapture, type SortDeps } from './sort/apply';
import { itemFromRow, sync } from './sync';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Topics the app would know: "Anouk: …" files straight into one of them, without the sorter. */
const TOPICS = 200;
const MAX_NAME = 80;

export type QuickResult = { ok: true; saved: string; items: Item[] } | { ok: false; status: number; error: string };

export interface QuickDeps {
  db: D1Database;
  settings: Settings;
  now: Date;
  /** The sorter, when the model may be used; null leaves the item as typed, for the cron or never. */
  sort: Omit<SortDeps, 'db' | 'settings' | 'now'> | null;
  sortMs: number;
}

/** What the notification says: like the app's toast, "Saved → Personal · ⏰ 18:00 · Bel de garage". */
export function savedLine(items: Item[], settings: Settings, now: Date): string {
  const name = (i: Item) => clip(coverOf(i) ?? shortTitleOf(i) ?? textOf(i), MAX_NAME);
  const [first] = items;
  // The same grocery again: no new line, the quantity of the one there went up.
  if (!first) return 'Saved → Groceries · already on the list, quantity raised';
  if (items.length > 1) return `Saved → ${items.length} items · ${items.map(name).join(' · ')}`;
  const when = first.remindAt ? ` · ⏰ ${formatWhen(first.remindAt, settings.timeZone, now)}${againText(first)}` : '';
  const topic = (first.list === 'thoughts' || first.list === 'info') && first.topic ? ` › ${first.topic}` : '';
  // Still waiting for the sorter: no list is named yet, as in the app.
  return first.provisional ? `Saved${when} · ${name(first)}` : `Saved → ${LIST_NAMES[first.list]}${topic}${when} · ${name(first)}`;
}

/**
 * Saves `text` as a capture. `id` comes from the phone, so the same words sent twice (a retry)
 * are saved once.
 */
export async function quickCapture(deps: QuickDeps, text: string, id: string, source: CaptureSource = 'typed'): Promise<QuickResult> {
  const { db, settings, now } = deps;
  const words = text.trim();
  if (!words) return { ok: false, status: 400, error: 'nothing_typed' };
  if (words.length > MAX_TEXT_LENGTH) return { ok: false, status: 400, error: 'too_long' };
  if (!UUID.test(id)) return { ok: false, status: 400, error: 'invalid id' };
  const captureId = id.toLowerCase();

  const known = await db.prepare('SELECT 1 FROM captures WHERE id = ?1').bind(captureId).first();
  if (!known) {
    const [topics, infoTopics] = await Promise.all([knownTopics(db, TOPICS, 'thoughts'), knownTopics(db, TOPICS, 'info')]);
    const ids = [captureId];
    const { capture, item } = createCapture(words, source, now, settings, () => ids.shift() ?? crypto.randomUUID(), topics, infoTopics);
    // Stored the way a sync stores it; nothing is read back (no rev is that high).
    await sync(db, { since: Number.MAX_SAFE_INTEGER, captures: [capture], items: [item], settings: null }, now);
    if (deps.sort && item.provisional) {
      await sortCapture({ db, settings, now, ...deps.sort }, captureId, deps.sortMs).catch((err) => {
        console.error('quick sort', err instanceof Error ? err.message : String(err));
      });
    }
  }
  const { results } = await db.prepare('SELECT * FROM items WHERE capture_id = ?1 AND deleted_at IS NULL ORDER BY created_at, id').bind(captureId).all();
  const items = (results as unknown as Parameters<typeof itemFromRow>[0][]).map(itemFromRow);
  return { ok: true, saved: savedLine(items, settings, now), items };
}
