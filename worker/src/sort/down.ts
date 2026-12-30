// Is sorting itself out of order? Kept as one row in `meta`, sent along with every sync, so the app
// can say so: without it a capture just sat there without its list and its reminder.
import { fromWallTime, localDate, addDays } from '../../../shared/src/time';
import type { SortingDown } from '../../../shared/src/types';

const KEY = 'sorting_down';
/** One slow or failed answer is no outage: it takes this many failures in a row, over this long. */
const ERRORS = 3;
const ERROR_MINUTES = 10;
/** While it is down, the cron finds out this often whether it works again. */
export const PROBE_MINUTES = 5;

interface Stored {
  why: SortingDown['why'];
  /** The first failure since the model last answered. */
  since: string;
  failures: number;
  checkedAt: string;
  /** For the daily limit: when the next day starts. */
  until: string | null;
}

/**
 * What a failed call says about sorting as a whole. A 403 is not the key: Anthropic also refuses a
 * request now and then because of where Cloudflare happened to send it from.
 */
export function whyDown(message: string): SortingDown['why'] {
  if (/^Anthropic API 401\b/.test(message)) return 'key';
  if (/credit balance is too low/i.test(message)) return 'credit';
  return 'error';
}

/** Notes that the model could not be used. The start of the outage stays the first failure. */
export async function noteDown(db: D1Database, why: SortingDown['why'], now: Date, timeZone: string): Promise<void> {
  const [year = 0, month = 1, day = 1] = addDays(localDate(now, timeZone), 1).split('-').map(Number);
  const until = why === 'limit' ? fromWallTime({ year, month, day, hour: 0, minute: 0 }, timeZone).toISOString() : null;
  await db
    .prepare(
      `INSERT INTO meta (key, value) VALUES (?1, json_object('why', ?2, 'since', ?3, 'failures', 1, 'checkedAt', ?3, 'until', ?4))
       ON CONFLICT (key) DO UPDATE SET value = json_object(
         'why', ?2,
         -- Reaching the daily limit and an outage are two different things.
         'since', CASE WHEN (json_extract(meta.value, '$.why') = 'limit') = (?2 = 'limit') THEN json_extract(meta.value, '$.since') ELSE ?3 END,
         'failures', CASE WHEN (json_extract(meta.value, '$.why') = 'limit') = (?2 = 'limit') THEN json_extract(meta.value, '$.failures') + 1 ELSE 1 END,
         'checkedAt', ?3, 'until', ?4)`,
    )
    .bind(KEY, why, now.toISOString(), until)
    .run();
}

/**
 * The statements for "it works again": captures that were waiting out a pause go right away, and the
 * note is gone. Does nothing when nothing was wrong. In a batch with something else, so that it
 * costs no extra question (see worker/test/questions.test.ts).
 */
export const worksAgain = (db: D1Database, what: 'model' | 'limit' = 'model'): D1PreparedStatement[] => {
  const ours = `key = '${KEY}' AND json_extract(value, '$.why') ${what === 'limit' ? '=' : '!='} 'limit'`;
  return [
    db.prepare(
      `UPDATE captures SET sort_next_at = NULL
       WHERE sort_status IN ('pending', 'sorting') AND deleted_at IS NULL AND sort_next_at > '' AND sort_status = 'pending'
         AND EXISTS (SELECT 1 FROM meta WHERE ${ours})`,
    ),
    db.prepare(`DELETE FROM meta WHERE ${ours}`),
  ];
};

async function read(db: D1Database): Promise<Stored | null> {
  const row = await db.prepare('SELECT value FROM meta WHERE key = ?1').bind(KEY).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as Stored) : null;
}

const minutesSince = (iso: string, now: Date) => (now.getTime() - Date.parse(iso)) / 60_000;

/** What the app is told: null while all is well, and while it may still be a hiccup. */
export async function sortingDown(db: D1Database, now: Date): Promise<SortingDown | null> {
  const down = await read(db);
  if (!down) return null;
  if (down.why === 'limit' && down.until! <= now.toISOString()) return null;
  if (down.why === 'error' && (down.failures < ERRORS || minutesSince(down.since, now) < ERROR_MINUTES)) return null;
  return { why: down.why, since: down.since };
}

/**
 * Asks the model for next to nothing, to find out whether it answers again. Otherwise the warning
 * would stay after a new key until the next capture. A refused question is free, and the one that
 * gets through ends it.
 */
export async function probeIfDown(db: D1Database, probe: () => Promise<void>, now: Date, timeZone: string): Promise<'fine' | 'down' | 'works again'> {
  const down = await read(db);
  if (!down || down.why === 'limit') return 'fine';
  if (minutesSince(down.checkedAt, now) < PROBE_MINUTES) return 'down';
  try {
    await probe();
  } catch (err) {
    await noteDown(db, whyDown(err instanceof Error ? err.message : String(err)), now, timeZone);
    return 'down';
  }
  await db.batch(worksAgain(db));
  return 'works again';
}
