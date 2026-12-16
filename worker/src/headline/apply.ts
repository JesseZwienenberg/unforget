// Gives long thoughts and long Personal and Work items a short title. Runs inside the
// sync request (a few, quickly, so a new item gets its title in the same answer) and on
// the cron (the rest). Each item is claimed first, so two runs never title it twice, and
// a failure waits longer before each retry and gives up after a few.
import { HEADLINE_AFTER_WORDS, needsHeadline, TITLED_LISTS } from '../../../shared/src/headline';
import type { Settings } from '../../../shared/src/settings';
import { textOf } from '../../../shared/src/text';
import type { ListId } from '../../../shared/src/types';
import type { Env } from '../env';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTokens } from '../usage';
import { parseHeadlineOutput } from './output';
import { buildHeadlineRequest, HEADLINE_TOOL_NAME, type HeadlineInput } from './prompt';

/** Sends one long text to the model. Throws on any failure. */
export type Titler = (input: HeadlineInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createTitler(env: Env, fetchFn: typeof fetch = fetch): Titler {
  return (input, timeoutMs) => callModel(env, buildHeadlineRequest(input), HEADLINE_TOOL_NAME, timeoutMs, fetchFn);
}

export const MAX_HEADLINE_TRIES = 5;
/** Minutes to wait after the 1st, 2nd, … failed attempt. */
const BACKOFF_MINUTES = [1, 5, 30, 180, 720];
/** While a run holds an item, nobody else tries it for this long. */
const LEASE_MS = 2 * 60_000;
const REV = '(SELECT seq FROM sync_state WHERE id = 1)';

export interface HeadlineDeps {
  db: D1Database;
  titler: Titler;
  settings: Settings;
  now: Date;
}

export type HeadlineOutcome = 'titled' | 'failed' | 'capped' | 'busy';

interface Candidate {
  id: string;
  list: ListId;
  title: string;
  /** The tidied text of a long recording, if it has one: what the title is made from. */
  tidied: string | null;
  topic: string | null;
}

const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms).toISOString();

/** Long items without a headline (or one typed by hand) that may be tried now, newest first. */
async function candidates(db: D1Database, now: Date, limit: number): Promise<Candidate[]> {
  // Counting spaces and line breaks in SQL keeps short texts out cheaply; the
  // exact word count is checked in code. This runs every minute: the index items_to_title
  // (migration 0016) holds only what can match, and fits only as long as these conditions,
  // with their numbers written out, stay the same.
  const { results } = await db
    .prepare(
      `SELECT id, list, title, tidied, topic FROM items
       WHERE list IN (${TITLED_LISTS.map((l) => `'${l}'`).join(', ')}) AND deleted_at IS NULL AND headline IS NULL AND short_title IS NULL AND headline_tries < ${MAX_HEADLINE_TRIES}
         AND (headline_next_at IS NULL OR headline_next_at <= ?1)
         AND (length(title) - length(replace(title, ' ', ''))) + (length(title) - length(replace(title, char(10), ''))) >= ${HEADLINE_AFTER_WORDS}
       ORDER BY created_at DESC LIMIT ?2`,
    )
    .bind(now.toISOString(), limit * 4)
    .all<Candidate>();
  return results.filter((c) => needsHeadline(c.title)).slice(0, limit);
}

/** Marks one attempt; null when another run has it, it changed, or it is waiting out a pause. */
async function claim(db: D1Database, c: Candidate, now: Date): Promise<number | null> {
  const row = await db
    .prepare(
      `UPDATE items SET headline_tries = headline_tries + 1, headline_next_at = ?3
       WHERE id = ?1 AND title = ?2 AND headline IS NULL AND headline_tries < ?5
         AND (headline_next_at IS NULL OR headline_next_at <= ?4)
       RETURNING headline_tries AS tries`,
    )
    .bind(c.id, c.title, plusMs(now, LEASE_MS), now.toISOString(), MAX_HEADLINE_TRIES)
    .first<{ tries: number }>();
  return row?.tries ?? null;
}

async function titleOne(deps: HeadlineDeps, c: Candidate, timeoutMs: number): Promise<HeadlineOutcome> {
  const { db, settings, now } = deps;
  const tries = await claim(db, c, now);
  if (tries === null) return 'busy';
  if (!(await reserveCall(db, settings, now))) {
    // The daily cap is shared with sorting. Wait an hour, without using up an attempt.
    await db.prepare('UPDATE items SET headline_tries = headline_tries - 1, headline_next_at = ?2 WHERE id = ?1').bind(c.id, plusMs(now, 3_600_000)).run();
    return 'capped';
  }
  try {
    const answer = await deps.titler({ text: textOf(c), topic: c.list === 'thoughts' ? c.topic : null, list: c.list }, timeoutMs);
    // Count the tokens before validating: a useless answer still cost money.
    await recordTokens(db, settings, now, answer.tokens);
    const headline = parseHeadlineOutput(answer.output);
    // Only if the text is still the one we titled. updatedAt stays as it is: the
    // headline is the server's, and a device's own edit must keep winning.
    await db.batch([
      db.prepare('UPDATE sync_state SET seq = seq + 1 WHERE id = 1'),
      db
        .prepare(`UPDATE items SET headline = ?2, headline_next_at = NULL, rev = ${REV} WHERE id = ?1 AND title = ?3 AND headline IS NULL`)
        .bind(c.id, headline, c.title),
    ]);
    return 'titled';
  } catch (err) {
    console.error('headline', c.id, err instanceof Error ? err.message : String(err));
    const wait = BACKOFF_MINUTES[Math.min(tries, BACKOFF_MINUTES.length) - 1] ?? 720;
    await db.prepare('UPDATE items SET headline_next_at = ?2 WHERE id = ?1 AND title = ?3').bind(c.id, plusMs(now, wait * 60_000), c.title).run();
    return 'failed';
  }
}

/** Titles up to `limit` long items, at the same time. */
export async function titlePending(deps: HeadlineDeps, limit: number, timeoutMs: number): Promise<Record<HeadlineOutcome, number>> {
  const tally: Record<HeadlineOutcome, number> = { titled: 0, failed: 0, capped: 0, busy: 0 };
  const outcomes = await Promise.all((await candidates(deps.db, deps.now, limit)).map((c) => titleOne(deps, c, timeoutMs)));
  for (const outcome of outcomes) tally[outcome]++;
  return tally;
}
