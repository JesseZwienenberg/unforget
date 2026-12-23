// A button pressed on a notification: "Done" or a snooze. Runs without the app open,
// so the server makes the change and devices pick it up on their next sync.
import { doneRepeating } from '../../shared/src/repeat';
import type { Settings } from '../../shared/src/settings';
import { ASK, resolveSnooze, snoozePreset } from '../../shared/src/snooze';
import type { Item } from '../../shared/src/types';
import { readLater, type LaterReader } from './later/read';
import { itemFromRow } from './sync';

export type ActionResult = { ok: true; item: Item } | { ok: false; status: number; error: string };

/** What was typed into "Later…" on the notification, and the model for what code can't read. */
export interface Typed {
  text: string;
  reader: LaterReader | null;
}

/** "Later…": the second button that asks how long. The stored setting keeps its old name. */
export const TYPED_ACTION = `snooze:${ASK}`;

const BUMP = 'UPDATE sync_state SET seq = seq + 1 WHERE id = 1';
const SELECT = 'SELECT * FROM items WHERE id = ?1';

export async function applyAction(db: D1Database, id: string, action: string, now: Date, settings: Settings, typed?: Typed): Promise<ActionResult> {
  const stamp = now.toISOString();
  let update: D1PreparedStatement;
  const repeating = action === 'done' ? await db.prepare('SELECT * FROM items WHERE id = ?1 AND repeat IS NOT NULL AND deleted_at IS NULL').bind(id).first<Parameters<typeof itemFromRow>[0]>() : null;
  const next = repeating ? doneRepeating(itemFromRow(repeating), now, settings.timeZone) : null;
  if (next) {
    // A repeating reminder goes to its next time. Pressed twice, the second changes nothing.
    update = db
      .prepare(
        `UPDATE items SET remind_at = ?3, last_done_at = ?4, notified_at = ?5, status = 'open', touched_at = ?2, updated_at = max(?2, updated_at),
           rev = (SELECT seq FROM sync_state WHERE id = 1)
         WHERE id = ?1 AND deleted_at IS NULL`,
      )
      .bind(id, stamp, next.remindAt, next.lastDoneAt, next.notifiedAt);
  } else if (action === 'done') {
    update = db
      .prepare(
        `UPDATE items SET status = 'done', touched_at = ?2, updated_at = max(?2, updated_at), rev = (SELECT seq FROM sync_state WHERE id = 1)
         WHERE id = ?1 AND deleted_at IS NULL`,
      )
      .bind(id, stamp);
  } else {
    const preset = snoozePreset(action);
    // "Later" picks its moment by list (a Work reminder never comes back at the weekend); "1 day" keeps the reminder's own time.
    const item = preset
      ? await db.prepare('SELECT list, remind_at AS remindAt FROM items WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<Pick<Item, 'list' | 'remindAt'>>()
      : null;
    let until: Date | null;
    if (action === TYPED_ACTION) {
      // Typed into the notification. No words (a device that shows no text field) is no moment.
      if (!typed?.text.trim()) return { ok: false, status: 400, error: 'nothing_typed' };
      if (!item) return { ok: false, status: 404, error: 'not_found' };
      const read = await readLater({ db, reader: typed.reader, settings, now }, typed.text, item);
      if (!read.ok) return { ok: false, status: read.error === 'not_understood' ? 422 : 503, error: read.error };
      until = read.at;
    } else {
      until = preset ? resolveSnooze(preset, now, settings, item ?? {}) : null;
    }
    if (!until) return { ok: false, status: 400, error: 'unknown action' };
    // A new time re-arms the reminder: notified_at is cleared.
    update = db
      .prepare(
        `UPDATE items SET remind_at = ?3, notified_at = NULL, status = 'open', touched_at = ?2, updated_at = max(?2, updated_at),
           rev = (SELECT seq FROM sync_state WHERE id = 1)
         WHERE id = ?1 AND deleted_at IS NULL`,
      )
      .bind(id, stamp, until.toISOString());
  }
  const results = await db.batch([db.prepare(BUMP), update, db.prepare(SELECT).bind(id)]);
  const row = (results[2]?.results ?? [])[0] as Parameters<typeof itemFromRow>[0] | undefined;
  if (!row || row.deleted_at) return { ok: false, status: 404, error: 'not_found' };
  return { ok: true, item: itemFromRow(row) };
}
