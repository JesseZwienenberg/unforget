// Repeating reminders on the server's side of the clock. The phone (or the Done button) moves an
// item to its next time when it is ticked off; this does it when nobody did.
import { doneRepeating, missedTo, parseRepeat } from '../../shared/src/repeat';
import type { Settings } from '../../shared/src/settings';
import { itemFromRow } from './sync';

type Row = Parameters<typeof itemFromRow>[0];

/** Written in one batch, which D1 counts as one question. */
const MAX_PER_RUN = 100;

// Word for word the conditions of the index items_repeating.
const REPEATING = `
SELECT * FROM items WHERE repeat IS NOT NULL AND deleted_at IS NULL AND status != 'archived'
ORDER BY remind_at`;

/**
 * Runs every minute, before the reminders go out:
 *  - a reminder still open when its next time comes moves to that time, and is sent then;
 *  - one that an app version from before Repeat simply marked done goes to its next time.
 * Returns how many moved.
 */
export async function moveRepeats(db: D1Database, settings: Settings, now: Date): Promise<number> {
  const { results } = await db.prepare(REPEATING).all();
  const moves: { row: Row; remindAt: string; lastDoneAt: string | null }[] = [];
  for (const row of results as unknown as Row[]) {
    const item = itemFromRow(row);
    const repeat = parseRepeat(item.repeat);
    if (!repeat) continue;
    if (item.status === 'done') {
      const next = doneRepeating(item, new Date(Math.min(Date.parse(item.touchedAt), now.getTime())), settings.timeZone)!;
      moves.push({ row, remindAt: next.remindAt!, lastDoneAt: next.lastDoneAt });
    } else if (item.remindAt && item.notifiedAt) {
      const at = missedTo(repeat, item.remindAt, now, settings.timeZone);
      if (at) moves.push({ row, remindAt: at.toISOString(), lastDoneAt: item.lastDoneAt ?? null });
    }
  }
  if (!moves.length) return 0;
  const some = moves.slice(0, MAX_PER_RUN);
  const stamp = now.toISOString();
  await db.batch([
    db.prepare('UPDATE sync_state SET seq = seq + ?1 WHERE id = 1').bind(some.length),
    ...some.map(({ row, remindAt, lastDoneAt }, k) =>
      db
        .prepare(
          `UPDATE items SET remind_at = ?2, last_done_at = ?3, notified_at = NULL, status = 'open', updated_at = ?4,
             rev = (SELECT seq FROM sync_state WHERE id = 1) - ?5
           WHERE id = ?1 AND updated_at = ?6`,
        )
        .bind(row.id, remindAt, lastDoneAt, stamp > row.updated_at ? stamp : new Date(Date.parse(row.updated_at) + 1).toISOString(), k, row.updated_at),
    ),
  ]);
  return some.length;
}
