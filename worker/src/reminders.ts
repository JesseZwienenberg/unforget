// The reminder half of the per-minute cron: find due reminders, claim them, push them.
import { NAG_EVERY_MIN, nagCutoff, nagQuiet } from '../../shared/src/nag';
import { isLate, reminderPayload, STALE_AFTER_MS } from '../../shared/src/notify';
import type { Settings } from '../../shared/src/settings';
import type { Item } from '../../shared/src/types';
import { listSubscriptions, sendToAll, type Sender } from './push';
import { loadSettings } from './settings';
import { itemFromRow } from './sync';

/** Stay inside the free plan's limit on outgoing requests per run. */
const MAX_PUSHES_PER_RUN = 40;

export interface DeliveryReport {
  due: number;
  sent: number;
  late: number;
  /** Too old to send (over 24 hours): marked handled; they show as overdue in the app. */
  skippedStale: number;
  /** Claimed, but no device accepted the push: released, tried again next minute. */
  released: number;
  /** Nothing can be sent because no device has notifications turned on. */
  noDevices: boolean;
}

const DUE = `
SELECT * FROM items
WHERE remind_at IS NOT NULL AND notified_at IS NULL AND status = 'open' AND deleted_at IS NULL
  AND remind_at <= ?1
ORDER BY remind_at
LIMIT ?2`;

// Claiming = setting notified_at, guarded by "still not notified, same time, still open".
// Two overlapping runs (cron + a sync that triggers delivery) can't both win the row,
// so a reminder is never sent twice. `rev` is raised so devices pick up the change.
const CLAIM = `
UPDATE items SET notified_at = ?1, rev = (SELECT seq FROM sync_state WHERE id = 1) - ?2
WHERE id = ?3 AND remind_at = ?4 AND notified_at IS NULL AND status = 'open' AND deleted_at IS NULL
RETURNING id`;

const RELEASE = `
UPDATE items SET notified_at = NULL, rev = (SELECT seq FROM sync_state WHERE id = 1) - ?1
WHERE id = ?2 AND notified_at = ?3`;

const raiseSeq = (db: D1Database, by: number) => db.prepare('UPDATE sync_state SET seq = seq + ?1 WHERE id = 1').bind(by);

async function claim(db: D1Database, items: Item[], stamp: string): Promise<Set<string>> {
  if (!items.length) return new Set();
  const results = await db.batch([
    raiseSeq(db, items.length),
    ...items.map((item, k) => db.prepare(CLAIM).bind(stamp, k, item.id, item.remindAt)),
  ]);
  const won = new Set<string>();
  results.slice(1).forEach((r, k) => {
    if ((r.results ?? []).length) won.add(items[k]!.id);
  });
  return won;
}

async function release(db: D1Database, ids: string[], stamp: string): Promise<void> {
  if (!ids.length) return;
  await db.batch([raiseSeq(db, ids.length), ...ids.map((id, k) => db.prepare(RELEASE).bind(k, id, stamp))]);
}

export async function deliverDueReminders(db: D1Database, send: Sender, now: Date, settings?: Settings): Promise<DeliveryReport> {
  const report: DeliveryReport = { due: 0, sent: 0, late: 0, skippedStale: 0, released: 0, noDevices: false };
  const subs = await listSubscriptions(db);
  const limit = Math.max(1, Math.floor(MAX_PUSHES_PER_RUN / Math.max(1, subs.length)));
  const { results } = await db.prepare(DUE).bind(now.toISOString(), limit).all();
  const due = (results as unknown as Parameters<typeof itemFromRow>[0][]).map(itemFromRow);
  report.due = due.length;
  if (!due.length) return report;

  const stale = due.filter((i) => now.getTime() - Date.parse(i.remindAt!) > STALE_AFTER_MS);
  const fresh = due.filter((i) => !stale.includes(i));
  // The claim stamp doubles as a token for releasing exactly our own claims.
  const stamp = now.toISOString();

  report.skippedStale = (await claim(db, stale, stamp)).size;

  if (!subs.length) {
    // Leave fresh reminders unclaimed: they go out (marked late) once a device subscribes.
    report.noDevices = fresh.length > 0;
    return report;
  }

  const won = await claim(db, fresh, stamp);
  const config = settings ?? (await loadSettings(db));
  const failed: string[] = [];
  for (const item of fresh) {
    if (!won.has(item.id)) continue;
    const outcomes = await sendToAll(db, send, subs, reminderPayload(item, now, config), now);
    if (outcomes.some((o) => o.ok)) {
      report.sent++;
      if (isLate(item.remindAt!, now)) report.late++;
    } else {
      failed.push(item.id);
    }
  }
  await release(db, failed, stamp);
  report.released = failed.length;
  return report;
}

/**
 * At most this many come back per minute; the rest a minute later. Each asks the database two
 * things and a run may ask 50 (see index.ts). Fifty at once would still all come back in time.
 */
const MAX_NAGS_PER_RUN = 5;

// A snooze clears notified_at, so a reminder that is put off is silent until it goes off again.
// The first conditions are those of the index items_to_nag, word for word.
const NAG_DUE = `
SELECT * FROM items
WHERE nag = 1 AND status = 'open' AND deleted_at IS NULL AND notified_at IS NOT NULL
  AND remind_at IS NOT NULL AND notified_at <= ?1 AND (nagged_at IS NULL OR nagged_at <= ?1)
ORDER BY nagged_at`;

// Claimed like a first reminder: guarded by what was read, so two runs never both send it.
const NAG_CLAIM = `
UPDATE items SET nagged_at = ?1
WHERE id = ?2 AND nagged_at IS ?3 AND notified_at = ?4 AND nag = 1 AND status = 'open' AND deleted_at IS NULL
RETURNING id`;

/**
 * Keep reminding: sends every reminder with that switch again, 10 minutes after the last time,
 * until it is ticked off or snoozed. Same tag as the first, so it replaces it and buzzes. Not at
 * night. Returns how many went out.
 */
export async function deliverNags(db: D1Database, send: Sender, now: Date, settings?: Settings): Promise<number> {
  const { results } = await db.prepare(NAG_DUE).bind(nagCutoff(now)).all();
  if (!results.length) return 0;
  const config = settings ?? (await loadSettings(db));
  const rows = (results as unknown as (Parameters<typeof itemFromRow>[0] & { nagged_at: string | null })[])
    .filter((row) => !nagQuiet(row.remind_at!, now, config.timeZone))
    .slice(0, MAX_NAGS_PER_RUN);
  if (!rows.length) return 0;
  const subs = await listSubscriptions(db);
  if (!subs.length) return 0;

  const stamp = now.toISOString();
  const claims = await db.batch(rows.map((row) => db.prepare(NAG_CLAIM).bind(stamp, row.id, row.nagged_at, row.notified_at)));
  let sent = 0;
  for (const [k, row] of rows.entries()) {
    if (!claims[k]!.results.length) continue;
    // A phone that was away gets the first reminder and the latest one, not every one in between.
    const outcomes = await sendToAll(db, send, subs, reminderPayload(itemFromRow(row), now, config, true), now, NAG_EVERY_MIN * 60);
    if (outcomes.some((o) => o.ok)) sent++;
    // Nobody got it: try again next minute.
    else await db.prepare('UPDATE items SET nagged_at = ?1 WHERE id = ?2 AND nagged_at = ?3').bind(row.nagged_at, row.id, stamp).run();
  }
  return sent;
}
