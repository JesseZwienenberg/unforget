// The sync endpoint: accept a device's changes (last write wins per row, decided
// in SQL so it is atomic), then return everything changed since its cursor.
import { withDefaults } from '../../shared/src/settings';
import type { Capture, Item, SettingsDoc, SyncRequest, SyncResponse } from '../../shared/src/types';

export const PAGE_SIZE = 500;

// The device's rows arrive as one JSON parameter and are unpacked with json_each:
// one statement per table however many rows, and no bound-parameter limits.
// `rev` = the freshly raised counter minus the row's position, so every row gets
// its own number.
const UPSERT_CAPTURES = `
INSERT INTO captures (id, text, captured_at, source, spoken, tidy, sort_status, updated_at, deleted_at, rev)
SELECT
  json_extract(j.value, '$.id'),
  json_extract(j.value, '$.text'),
  json_extract(j.value, '$.capturedAt'),
  json_extract(j.value, '$.source'),
  CASE WHEN json_extract(j.value, '$.spoken') = 1 THEN 1 ELSE 0 END,
  -- A recording is tidied up after sorting. The exact rule (more than 10 words) is for the code
  -- that does it; counting spaces keeps the ones of a few words out.
  CASE WHEN json_extract(j.value, '$.spoken') = 1
    AND length(json_extract(j.value, '$.text')) - length(replace(json_extract(j.value, '$.text'), ' ', '')) >= 10 THEN 1 ELSE 0 END,
  'pending',
  json_extract(j.value, '$.updatedAt'),
  json_extract(j.value, '$.deletedAt'),
  (SELECT seq FROM sync_state WHERE id = 1) - ?2 - j.key
FROM json_each(?1) AS j WHERE true
ON CONFLICT (id) DO UPDATE SET
  updated_at = excluded.updated_at,
  deleted_at = excluded.deleted_at,
  tidy = CASE WHEN excluded.deleted_at IS NULL THEN captures.tidy ELSE 0 END,
  rev = excluded.rev
WHERE excluded.updated_at > captures.updated_at`;
// Not updated on conflict: text, captured_at, source, spoken (a capture's content never
// changes) and sort_status (server-owned). An undone capture need not be tidied up any more.

/** The device sent its copy from before sorting, and the server has already sorted the item. */
const STALE = '(items.provisional = 0 AND excluded.provisional = 1)';
/** A content column: the sorter's when the device's copy is from before sorting. */
const keep = (column: string) => `CASE WHEN ${STALE} THEN items.${column} ELSE excluded.${column} END`;
const SAME_TITLE = `(excluded.title IS items.title OR ${STALE})`;

const UPSERT_ITEMS = `
INSERT INTO items (
  id, capture_id, list, title, remind_at, due_at, notified_at, status, touched_at,
  grocery_canonical, grocery_display, grocery_quantity, grocery_section,
  unsorted, provisional, topic, short_title, starred, nag, repeat, last_done_at, private, own_cover, created_at, updated_at, deleted_at, rev)
SELECT
  json_extract(j.value, '$.id'),
  json_extract(j.value, '$.captureId'),
  json_extract(j.value, '$.list'),
  json_extract(j.value, '$.title'),
  json_extract(j.value, '$.remindAt'),
  json_extract(j.value, '$.dueAt'),
  NULL,
  json_extract(j.value, '$.status'),
  json_extract(j.value, '$.touchedAt'),
  json_extract(j.value, '$.grocery.canonicalName'),
  json_extract(j.value, '$.grocery.displayName'),
  json_extract(j.value, '$.grocery.quantity'),
  json_extract(j.value, '$.grocery.section'),
  json_extract(j.value, '$.unsorted'),
  json_extract(j.value, '$.provisional'),
  -- An app version from before Thoughts sends no topic at all: keep the one we have.
  CASE WHEN json_type(j.value, '$.topic') IS NULL
    THEN (SELECT i.topic FROM items AS i WHERE i.id = json_extract(j.value, '$.id'))
    ELSE json_extract(j.value, '$.topic') END,
  -- The same for a short title typed by hand (app versions from before it send none).
  CASE WHEN json_type(j.value, '$.shortTitle') IS NULL
    THEN (SELECT i.short_title FROM items AS i WHERE i.id = json_extract(j.value, '$.id'))
    ELSE json_extract(j.value, '$.shortTitle') END,
  -- The same for the star; a new item sent without one is not starred.
  CASE WHEN json_type(j.value, '$.starred') IS NULL
    THEN COALESCE((SELECT i.starred FROM items AS i WHERE i.id = json_extract(j.value, '$.id')), 0)
    ELSE json_extract(j.value, '$.starred') END,
  CASE WHEN json_type(j.value, '$.nag') IS NULL
    THEN COALESCE((SELECT i.nag FROM items AS i WHERE i.id = json_extract(j.value, '$.id')), 0)
    ELSE json_extract(j.value, '$.nag') END,
  CASE WHEN json_type(j.value, '$.repeat') IS NULL
    THEN (SELECT i.repeat FROM items AS i WHERE i.id = json_extract(j.value, '$.id'))
    ELSE json_extract(j.value, '$.repeat') END,
  CASE WHEN json_type(j.value, '$.lastDoneAt') IS NULL
    THEN (SELECT i.last_done_at FROM items AS i WHERE i.id = json_extract(j.value, '$.id'))
    ELSE json_extract(j.value, '$.lastDoneAt') END,
  -- The same for private and a cover typed by hand (app versions from before them send neither).
  CASE WHEN json_type(j.value, '$.private') IS NULL
    THEN COALESCE((SELECT i.private FROM items AS i WHERE i.id = json_extract(j.value, '$.id')), 0)
    ELSE json_extract(j.value, '$.private') END,
  CASE WHEN json_type(j.value, '$.ownCover') IS NULL
    THEN (SELECT i.own_cover FROM items AS i WHERE i.id = json_extract(j.value, '$.id'))
    ELSE json_extract(j.value, '$.ownCover') END,
  json_extract(j.value, '$.createdAt'),
  json_extract(j.value, '$.updatedAt'),
  json_extract(j.value, '$.deletedAt'),
  (SELECT seq FROM sync_state WHERE id = 1) - ?2 - j.key
FROM json_each(?1) AS j WHERE true
ON CONFLICT (id) DO UPDATE SET
  -- A device's copy from before sorting (still provisional, while the server already sorted
  -- it) must not undo the sorting: a star, a lock or a tick set on it in those first seconds
  -- is taken, but the content stays the sorter's (${STALE}).
  capture_id = ${keep('capture_id')},
  list = ${keep('list')},
  -- The app's own text, from before he changed it by hand for the first time (tidy/words.ts learns from it).
  edited_from = CASE WHEN ${SAME_TITLE} THEN items.edited_from ELSE COALESCE(items.edited_from, items.tidied, items.title) END,
  -- The tidied text is the server's too. It belongs to the words as heard: a new text replaces both.
  tidied = CASE WHEN ${SAME_TITLE} THEN items.tidied ELSE NULL END,
  -- headline is the server's. A new text makes it stale: clear it, so a new one is made.
  headline = CASE WHEN ${SAME_TITLE} THEN items.headline ELSE NULL END,
  headline_tries = CASE WHEN ${SAME_TITLE} THEN items.headline_tries ELSE 0 END,
  headline_next_at = CASE WHEN ${SAME_TITLE} THEN items.headline_next_at ELSE NULL END,
  -- The same for the cover title of a private item.
  cover = CASE WHEN ${SAME_TITLE} THEN items.cover ELSE NULL END,
  cover_tries = CASE WHEN ${SAME_TITLE} THEN items.cover_tries ELSE 0 END,
  cover_next_at = CASE WHEN ${SAME_TITLE} THEN items.cover_next_at ELSE NULL END,
  -- And for the WhatsApp message written for a to-do.
  message = CASE WHEN ${SAME_TITLE} THEN items.message ELSE NULL END,
  message_tries = CASE WHEN ${SAME_TITLE} THEN items.message_tries ELSE 0 END,
  message_next_at = CASE WHEN ${SAME_TITLE} THEN items.message_next_at ELSE NULL END,
  title = ${keep('title')},
  -- notified_at is the server's. It survives edits, and is cleared only when the
  -- reminder time itself changes (snooze), which re-arms the reminder.
  notified_at = CASE WHEN excluded.remind_at IS items.remind_at OR ${STALE} THEN items.notified_at ELSE NULL END,
  remind_at = ${keep('remind_at')},
  due_at = ${keep('due_at')},
  status = excluded.status,
  touched_at = excluded.touched_at,
  grocery_canonical = ${keep('grocery_canonical')},
  grocery_display = ${keep('grocery_display')},
  grocery_quantity = ${keep('grocery_quantity')},
  grocery_section = ${keep('grocery_section')},
  unsorted = ${keep('unsorted')},
  provisional = ${keep('provisional')},
  topic = ${keep('topic')},
  short_title = excluded.short_title,
  starred = excluded.starred,
  nag = excluded.nag,
  repeat = excluded.repeat,
  last_done_at = excluded.last_done_at,
  private = excluded.private,
  own_cover = excluded.own_cover,
  updated_at = excluded.updated_at,
  deleted_at = excluded.deleted_at,
  rev = excluded.rev
WHERE excluded.updated_at > items.updated_at`;

const UPSERT_SETTINGS = `
INSERT INTO settings (id, json, updated_at, rev)
VALUES (1, ?1, ?2, (SELECT seq FROM sync_state WHERE id = 1) - ?3)
ON CONFLICT (id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, rev = excluded.rev
WHERE excluded.updated_at > settings.updated_at`;

interface CaptureRow {
  id: string;
  text: string;
  captured_at: string;
  source: Capture['source'];
  spoken: number;
  sort_status: Capture['sortStatus'];
  updated_at: string;
  deleted_at: string | null;
  rev: number;
}

interface ItemRow {
  id: string;
  capture_id: string | null;
  list: Item['list'];
  title: string;
  remind_at: string | null;
  due_at: string | null;
  notified_at: string | null;
  status: Item['status'];
  touched_at: string;
  grocery_canonical: string | null;
  grocery_display: string | null;
  grocery_quantity: number | null;
  grocery_section: string | null;
  unsorted: number;
  provisional: number;
  topic: string | null;
  tidied?: string | null;
  headline?: string | null;
  short_title?: string | null;
  starred?: number;
  nag?: number;
  repeat?: string | null;
  last_done_at?: string | null;
  private?: number;
  cover?: string | null;
  own_cover?: string | null;
  message?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  rev: number;
}

interface SettingsRow {
  json: string;
  updated_at: string;
  rev: number;
}

export function captureFromRow(r: CaptureRow): Capture {
  return {
    id: r.id,
    text: r.text,
    capturedAt: r.captured_at,
    source: r.source,
    ...(r.spoken === 1 ? { spoken: true } : {}),
    sortStatus: r.sort_status,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

export function itemFromRow(r: ItemRow): Item {
  return {
    id: r.id,
    captureId: r.capture_id,
    list: r.list,
    title: r.title,
    remindAt: r.remind_at,
    dueAt: r.due_at,
    notifiedAt: r.notified_at,
    status: r.status,
    touchedAt: r.touched_at,
    grocery:
      r.grocery_canonical === null
        ? null
        : {
            canonicalName: r.grocery_canonical,
            displayName: r.grocery_display ?? r.grocery_canonical,
            quantity: r.grocery_quantity,
            section: r.grocery_section ?? 'Other',
          },
    unsorted: r.unsorted === 1,
    provisional: r.provisional === 1,
    // Only thoughts have one; other items keep the shape older app versions know.
    ...(r.topic === null || r.topic === undefined ? {} : { topic: r.topic }),
    ...(r.tidied === null || r.tidied === undefined ? {} : { tidied: r.tidied }),
    ...(r.headline === null || r.headline === undefined ? {} : { headline: r.headline }),
    ...(r.short_title === null || r.short_title === undefined ? {} : { shortTitle: r.short_title }),
    // Sent only when starred, so unstarred items keep the shape older app versions know.
    ...(r.starred === 1 ? { starred: true } : {}),
    ...(r.nag === 1 ? { nag: true } : {}),
    ...(r.repeat === null || r.repeat === undefined ? {} : { repeat: r.repeat }),
    ...(r.last_done_at === null || r.last_done_at === undefined ? {} : { lastDoneAt: r.last_done_at }),
    // The same for private and its cover titles.
    ...(r.private === 1 ? { private: true } : {}),
    ...(r.cover === null || r.cover === undefined ? {} : { cover: r.cover }),
    ...(r.own_cover === null || r.own_cover === undefined ? {} : { ownCover: r.own_cover }),
    // Sent only when there is one, so other items keep the shape older app versions know.
    ...(r.message === null || r.message === undefined ? {} : { message: r.message }),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function settingsFromRow(r: SettingsRow): SettingsDoc {
  return { value: withDefaults(JSON.parse(r.json)), updatedAt: r.updated_at };
}

/** Undone captures (sent deleted, newer than ours) whose groceries were merged into lines already on the list. */
const MERGED_UNDONE = `
SELECT c.id, c.merged FROM captures c JOIN json_each(?1) AS j ON c.id = json_extract(j.value, '$.id')
WHERE c.merged IS NOT NULL AND c.deleted_at IS NULL
  AND json_extract(j.value, '$.deletedAt') IS NOT NULL AND json_extract(j.value, '$.updatedAt') > c.updated_at`;

/**
 * Undo of a capture whose grocery was merged ("melk" while Melk was on the list) lowers that line's
 * quantity again; at 1 or less it shows no number, as before the merge. Runs before the sync's own
 * batch, so the phone gets the line back in this same response. Each line changes only while the
 * capture still holds its merge, and the merge is cleared in the same transaction: twice is once.
 */
async function undoMerges(db: D1Database, captures: SyncRequest['captures'], now: Date): Promise<void> {
  const undone = captures.filter((c) => c.deletedAt);
  if (!undone.length) return;
  const { results } = await db.prepare(MERGED_UNDONE).bind(JSON.stringify(undone.map((c) => ({ id: c.id, deletedAt: c.deletedAt, updatedAt: c.updatedAt })))).all<{ id: string; merged: string }>();
  const lines: { capture: string; id: string; amount: number }[] = [];
  for (const row of results ?? []) {
    try {
      for (const m of JSON.parse(row.merged) as { id: string; amount: number }[]) {
        if (typeof m.id === 'string' && Number.isFinite(m.amount) && m.amount > 0) lines.push({ capture: row.id, id: m.id, amount: m.amount });
      }
    } catch {
      // Not ours to guess: the line stays as it is.
    }
  }
  if (!results?.length) return;
  const stamp = now.toISOString();
  const statements = [db.prepare('UPDATE sync_state SET seq = seq + ?1 WHERE id = 1').bind(Math.max(lines.length, 1))];
  lines.forEach((line, k) => {
    statements.push(
      db
        .prepare(
          `UPDATE items SET
             grocery_quantity = CASE WHEN coalesce(grocery_quantity, 1) - ?2 > 1 THEN coalesce(grocery_quantity, 1) - ?2 ELSE NULL END,
             updated_at = CASE WHEN updated_at < ?3 THEN ?3 ELSE strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds') END,
             rev = (SELECT seq FROM sync_state WHERE id = 1) - ?4
           WHERE id = ?1 AND list = 'groceries' AND status = 'open' AND deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM captures WHERE id = ?5 AND merged IS NOT NULL)`,
        )
        .bind(line.id, line.amount, stamp, k, line.capture),
    );
  });
  for (const row of results) statements.push(db.prepare('UPDATE captures SET merged = NULL WHERE id = ?1').bind(row.id));
  await db.batch(statements);
}

export async function sync(db: D1Database, req: SyncRequest, now: Date, pageSize = PAGE_SIZE): Promise<SyncResponse> {
  await undoMerges(db, req.captures, now);
  const nCaptures = req.captures.length;
  const nItems = req.items.length;
  const nSettings = req.settings ? 1 : 0;
  const writes = nCaptures + nItems + nSettings;

  // One batch = one transaction: the writes, and the read that follows them, see a
  // consistent counter even if the phone, the laptop and the cron overlap.
  const statements: D1PreparedStatement[] = [];
  if (writes > 0) {
    statements.push(db.prepare('UPDATE sync_state SET seq = seq + ?1 WHERE id = 1').bind(writes));
    if (nCaptures) statements.push(db.prepare(UPSERT_CAPTURES).bind(JSON.stringify(req.captures), 0));
    if (nItems) statements.push(db.prepare(UPSERT_ITEMS).bind(JSON.stringify(req.items), nCaptures));
    if (req.settings) {
      statements.push(
        db.prepare(UPSERT_SETTINGS).bind(JSON.stringify(req.settings.value), req.settings.updatedAt, nCaptures + nItems),
      );
    }
  }
  const firstRead = statements.length;
  statements.push(
    db.prepare('SELECT * FROM captures WHERE rev > ?1 ORDER BY rev LIMIT ?2').bind(req.since, pageSize + 1),
    db.prepare('SELECT * FROM items WHERE rev > ?1 ORDER BY rev LIMIT ?2').bind(req.since, pageSize + 1),
    db.prepare('SELECT json, updated_at, rev FROM settings WHERE id = 1 AND rev > ?1').bind(req.since),
    db.prepare('SELECT seq FROM sync_state WHERE id = 1'),
  );

  const results = await db.batch(statements);
  let captureRows = (results[firstRead]?.results ?? []) as unknown as CaptureRow[];
  let itemRows = (results[firstRead + 1]?.results ?? []) as unknown as ItemRow[];
  let settingsRow = ((results[firstRead + 2]?.results ?? []) as unknown as SettingsRow[])[0] ?? null;
  const seq = ((results[firstRead + 3]?.results ?? []) as unknown as { seq: number }[])[0]?.seq ?? 0;

  // Too much for one response: cut at a rev both lists are complete up to.
  let cursor = seq;
  let more = false;
  const cuts: number[] = [];
  if (captureRows.length > pageSize) cuts.push(captureRows[pageSize - 1]!.rev);
  if (itemRows.length > pageSize) cuts.push(itemRows[pageSize - 1]!.rev);
  if (cuts.length) {
    cursor = Math.min(...cuts);
    more = true;
    captureRows = captureRows.filter((r) => r.rev <= cursor);
    itemRows = itemRows.filter((r) => r.rev <= cursor);
    if (settingsRow && settingsRow.rev > cursor) settingsRow = null;
  }

  return {
    cursor,
    more,
    captures: captureRows.map(captureFromRow),
    items: itemRows.map(itemFromRow),
    settings: settingsRow ? settingsFromRow(settingsRow) : null,
    serverTime: now.toISOString(),
  };
}
