// Gives private items a cover title. Runs inside the sync request (a few, quickly, so a new
// private item gets its cover in the same answer) and on the cron (the rest). Works like the
// short titles: each item is claimed first, so two runs never cover it twice, and a failure
// waits longer before each retry and gives up after a few. Info is never sent to the model.
import { COVERED_LISTS } from '../../../shared/src/private';
import type { Settings } from '../../../shared/src/settings';
import type { ListId } from '../../../shared/src/types';
import type { Env } from '../env';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTokens } from '../usage';
import { parseCoverOutput } from './output';
import { buildCoverRequest, COVER_TOOL_NAME, type CoverInput } from './prompt';

/** Sends one private note to the model. Throws on any failure. */
export type Coverer = (input: CoverInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createCoverer(env: Env, fetchFn: typeof fetch = fetch): Coverer {
  return (input, timeoutMs) => callModel(env, buildCoverRequest(input), COVER_TOOL_NAME, timeoutMs, fetchFn);
}

export const MAX_COVER_TRIES = 5;
/** Minutes to wait after the 1st, 2nd, … failed attempt. */
const BACKOFF_MINUTES = [1, 5, 30, 180, 720];
/** While a run holds an item, nobody else tries it for this long. */
const LEASE_MS = 2 * 60_000;
/**
 * An item the sorter has not finished yet waits: the sorter may still change its text.
 * After this long it gets its cover anyway (sorting is off, or failed for good).
 */
const UNSORTED_WAIT_MS = 10 * 60_000;
const REV = '(SELECT seq FROM sync_state WHERE id = 1)';

export interface CoverDeps {
  db: D1Database;
  coverer: Coverer;
  settings: Settings;
  now: Date;
}

export type CoverOutcome = 'covered' | 'failed' | 'capped' | 'busy';

interface Candidate {
  id: string;
  list: ListId;
  title: string;
  topic: string | null;
}

const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms).toISOString();

/**
 * Private items without a cover (or one typed by hand) that may be tried now, newest first. Runs
 * every minute: the index items_to_cover (migration 0016) holds only what can match, and fits only
 * as long as these conditions, with the number written out, stay the same.
 */
async function candidates(db: D1Database, now: Date, limit: number): Promise<Candidate[]> {
  const { results } = await db
    .prepare(
      `SELECT id, list, title, topic FROM items
       WHERE private = 1 AND list IN (${COVERED_LISTS.map((l) => `'${l}'`).join(', ')}) AND deleted_at IS NULL
         AND cover IS NULL AND own_cover IS NULL AND cover_tries < ${MAX_COVER_TRIES}
         AND (cover_next_at IS NULL OR cover_next_at <= ?1)
         AND (provisional = 0 OR created_at <= ?2)
       ORDER BY created_at DESC LIMIT ?3`,
    )
    .bind(now.toISOString(), plusMs(now, -UNSORTED_WAIT_MS), limit)
    .all<Candidate>();
  return results;
}

/** Marks one attempt; null when another run has it, it changed, or it is waiting out a pause. */
async function claim(db: D1Database, c: Candidate, now: Date): Promise<number | null> {
  const row = await db
    .prepare(
      `UPDATE items SET cover_tries = cover_tries + 1, cover_next_at = ?3
       WHERE id = ?1 AND title = ?2 AND private = 1 AND cover IS NULL AND own_cover IS NULL AND cover_tries < ?5
         AND (cover_next_at IS NULL OR cover_next_at <= ?4)
       RETURNING cover_tries AS tries`,
    )
    .bind(c.id, c.title, plusMs(now, LEASE_MS), now.toISOString(), MAX_COVER_TRIES)
    .first<{ tries: number }>();
  return row?.tries ?? null;
}

async function coverOne(deps: CoverDeps, c: Candidate, timeoutMs: number): Promise<CoverOutcome> {
  const { db, settings, now } = deps;
  const tries = await claim(db, c, now);
  if (tries === null) return 'busy';
  if (!(await reserveCall(db, settings, now))) {
    // The daily cap is shared with sorting. Wait an hour, without using up an attempt.
    await db.prepare('UPDATE items SET cover_tries = cover_tries - 1, cover_next_at = ?2 WHERE id = ?1').bind(c.id, plusMs(now, 3_600_000)).run();
    return 'capped';
  }
  try {
    const answer = await deps.coverer({ text: c.title, list: c.list, topic: c.list === 'thoughts' ? c.topic : null }, timeoutMs);
    // Count the tokens before validating: a useless answer still cost money.
    await recordTokens(db, settings, now, answer.tokens);
    const cover = parseCoverOutput(answer.output, c.title);
    // Only if the text is still the one we covered. updatedAt stays as it is: the cover is
    // the server's, and a device's own edit must keep winning.
    await db.batch([
      db.prepare('UPDATE sync_state SET seq = seq + 1 WHERE id = 1'),
      db
        .prepare(`UPDATE items SET cover = ?2, cover_next_at = NULL, rev = ${REV} WHERE id = ?1 AND title = ?3 AND cover IS NULL`)
        .bind(c.id, cover, c.title),
    ]);
    return 'covered';
  } catch (err) {
    console.error('cover', c.id, err instanceof Error ? err.message : String(err));
    const wait = BACKOFF_MINUTES[Math.min(tries, BACKOFF_MINUTES.length) - 1] ?? 720;
    await db.prepare('UPDATE items SET cover_next_at = ?2 WHERE id = ?1 AND title = ?3').bind(c.id, plusMs(now, wait * 60_000), c.title).run();
    return 'failed';
  }
}

/** Covers up to `limit` private items, at the same time. */
export async function coverPending(deps: CoverDeps, limit: number, timeoutMs: number): Promise<Record<CoverOutcome, number>> {
  const tally: Record<CoverOutcome, number> = { covered: 0, failed: 0, capped: 0, busy: 0 };
  const outcomes = await Promise.all((await candidates(deps.db, deps.now, limit)).map((c) => coverOne(deps, c, timeoutMs)));
  for (const outcome of outcomes) tally[outcome]++;
  return tally;
}
