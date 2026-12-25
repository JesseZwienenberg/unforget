// Tidies up recordings: finds a spoken capture that waits for it, sends what was heard to the
// model, checks the answer, and stores it next to the item's own text (items.tidied). A long one
// (over 50 words) goes to the bigger model; a short one that is longer than a line (over 10 words)
// gets its sentences from the model that does everything else, starting from the text it was
// filed with. Shorter than that it reads like something typed, and stays as it is. The
// item is on the phone long before that; this only makes it read better. Runs right after the
// sync request that brought the capture, and on the cron (a very long message, or a retry). Each
// capture is claimed first, so two runs never do it twice, and a failure waits before each retry
// and gives up after a few: the text then stays as it was heard.
import { needsHeadline, TITLED_LISTS } from '../../../shared/src/headline';
import { isLong } from '../../../shared/src/long';
import { splitPrefix } from '../../../shared/src/parse';
import { splitPrivate } from '../../../shared/src/private';
import type { Settings } from '../../../shared/src/settings';
import { capitalizeFirst } from '../../../shared/src/text';
import { MAX_TEXT_LENGTH, type ListId } from '../../../shared/src/types';
import type { Env } from '../env';
import type { Titler } from '../headline/apply';
import { parseHeadlineOutput } from '../headline/output';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTidyCost, recordTokens, reserveTidyCall } from '../usage';
import { parseTidyOutput } from './output';
import { partsOf, tidyText } from './parts';
import { buildTidyRequest, TIDY_TOOL_NAME, type TidyInput } from './prompt';
import { knownWords } from './words';

/** Sends one message, or a part of one, to the model. Throws on any failure. */
export type Tidier = (input: TidyInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createTidier(env: Env, fetchFn: typeof fetch = fetch): Tidier {
  return (input, timeoutMs) => callModel(env, buildTidyRequest(input), TIDY_TOOL_NAME, timeoutMs, fetchFn);
}

export const MAX_TIDY_TRIES = 4;
/** Minutes to wait after the 1st, 2nd, … failed attempt. */
const BACKOFF_MINUTES = [1, 10, 60];
/** While a run holds a capture, nobody else tries it: longer for a long one (an hour of talking is some 14 calls of 10 seconds). */
const leaseMs = (text: string) => 60_000 + partsOf(text) * 70_000;
/** Short: right after a sync request the whole job has 30 seconds. */
const TITLE_MS = 5000;
const REV = '(SELECT seq FROM sync_state WHERE id = 1)';

export interface TidyDeps {
  db: D1Database;
  tidier: Tidier;
  /** Makes the short title again, from the tidied text. */
  titler: Titler;
  settings: Settings;
  now: Date;
}

export type TidyOutcome = 'tidied' | 'none' | 'failed' | 'capped' | 'busy';

interface CaptureRow {
  text: string;
  tries: number;
}

interface ItemRow {
  id: string;
  list: ListId;
  topic: string | null;
  title: string;
  short_title: string | null;
}

class CapReached extends Error {}

const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms).toISOString();

/** Marks one attempt; null when another run has it, or it is waiting out a pause. */
async function claim(db: D1Database, id: string, text: string, now: Date): Promise<CaptureRow | null> {
  return db
    .prepare(
      `UPDATE captures SET tidy_tries = tidy_tries + 1, tidy_next_at = ?2
       WHERE id = ?1 AND tidy = 1 AND deleted_at IS NULL AND (tidy_next_at IS NULL OR tidy_next_at <= ?3)
       RETURNING text, tidy_tries AS tries`,
    )
    .bind(id, plusMs(now, leaseMs(text)), now.toISOString())
    .first<CaptureRow>();
}

/** Nothing (more) to do for this capture. */
const settle = (db: D1Database, id: string) => db.prepare('UPDATE captures SET tidy = 0, tidy_next_at = NULL WHERE id = ?1').bind(id);

/** The item that holds the whole message, word for word. None when it became a list of groceries or tasks, or when Jesse changed it. */
async function wholeItem(db: D1Database, captureId: string, heard: string): Promise<ItemRow | null> {
  const { results } = await db
    .prepare("SELECT id, list, topic, title, short_title FROM items WHERE capture_id = ?1 AND status = 'open' AND deleted_at IS NULL AND tidied IS NULL")
    .bind(captureId)
    .all<ItemRow>();
  const flat = (text: string) => capitalizeFirst(text.replace(/\s+/g, ' ').trim());
  return results.find((i) => TITLED_LISTS.includes(i.list) && flat(i.title) === flat(heard)) ?? null;
}

/** The item a short recording was filed as, when it is longer than a line. Its words were put right before it was filed. Not when Jesse changed it. */
async function shortItem(db: D1Database, captureId: string): Promise<ItemRow | null> {
  const { results } = await db
    .prepare("SELECT id, list, topic, title, short_title FROM items WHERE capture_id = ?1 AND status = 'open' AND deleted_at IS NULL AND tidied IS NULL AND edited_from IS NULL")
    .bind(captureId)
    .all<ItemRow>();
  return results.find((i) => TITLED_LISTS.includes(i.list) && needsHeadline(i.title)) ?? null;
}

/** A short title for the tidied text: the one made from what was heard may hold a misheard word. Null when that fails; the old one then stays. */
async function newTitle(deps: TidyDeps, item: ItemRow, text: string): Promise<string | null> {
  const { db, settings, now } = deps;
  if (item.short_title || !(await reserveCall(db, settings, now))) return null;
  try {
    const answer = await deps.titler({ text, topic: item.list === 'thoughts' ? item.topic : null, list: item.list }, TITLE_MS);
    await recordTokens(db, settings, now, answer.tokens);
    return parseHeadlineOutput(answer.output);
  } catch (err) {
    console.error('tidy: title', item.id, err instanceof Error ? err.name : 'failed');
    return null;
  }
}

async function tidyOne(deps: TidyDeps, id: string, text: string, timeoutMs: number): Promise<TidyOutcome> {
  const { db, settings, now } = deps;
  const capture = await claim(db, id, text, now);
  if (!capture) return 'busy';
  const heard = splitPrefix(splitPrivate(capture.text, settings.privatePrefix, settings.prefixes).text, settings.prefixes).rest;
  const long = isLong(heard);
  const item = long ? await wholeItem(db, id, heard) : await shortItem(db, id);
  if (!item) {
    await settle(db, id).run();
    return 'none';
  }
  try {
    const done = await tidyText(long ? heard : item.title, async (input) => {
      if (!(await (long ? reserveTidyCall : reserveCall)(db, settings, now))) throw new CapReached();
      const answer = await deps.tidier(long ? input : { ...input, short: true }, timeoutMs);
      // Count the cost before validating: a useless answer still cost money.
      await (long ? recordTidyCost : recordTokens)(db, settings, now, answer.tokens);
      return parseTidyOutput(answer.output);
    }, await knownWords(db, settings, id));
    if (done.text === null) throw new Error('strayed too far from what was heard');
    if (done.text.length > MAX_TEXT_LENGTH) throw new Error('too long'); // a change to it could never be synced
    const headline = long ? await newTitle(deps, item, done.text) : null; // a short one's was made from the right words
    // Only if the item still says what was heard. updatedAt stays as it is: the tidied text is
    // the server's, and a device's own edit must keep winning.
    await db.batch([
      db.prepare('UPDATE sync_state SET seq = seq + 1 WHERE id = 1'),
      db
        .prepare(`UPDATE items SET tidied = ?2, headline = COALESCE(?3, headline), rev = ${REV} WHERE id = ?1 AND title = ?4 AND deleted_at IS NULL`)
        .bind(item.id, done.text, headline, item.title),
      settle(db, id),
    ]);
    // Counts only: what he said never goes into a log.
    console.log('tidy', JSON.stringify({ calls: done.calls, fixed: done.fixed.length, putBack: done.refused.length, asHeard: done.asHeard }));
    return 'tidied';
  } catch (err) {
    if (err instanceof CapReached) {
      // Wait an hour, without using up an attempt.
      await db.prepare('UPDATE captures SET tidy_tries = tidy_tries - 1, tidy_next_at = ?2 WHERE id = ?1').bind(id, plusMs(now, 3_600_000)).run();
      return 'capped';
    }
    console.error('tidy', id, err instanceof Error ? err.message : 'failed');
    if (capture.tries >= MAX_TIDY_TRIES) await settle(db, id).run();
    else await db.prepare('UPDATE captures SET tidy_next_at = ?2 WHERE id = ?1').bind(id, plusMs(now, BACKOFF_MINUTES[capture.tries - 1]! * 60_000)).run();
    return 'failed';
  }
}

/**
 * Tidies up to `limit` recordings that are sorted, newest first, one after the other.
 * `oneCall`: only those that fit in one call (there is little time after a sync request).
 */
export async function tidyPending(deps: TidyDeps, limit: number, timeoutMs: number, oneCall = false): Promise<Record<TidyOutcome, number>> {
  const tally: Record<TidyOutcome, number> = { tidied: 0, none: 0, failed: 0, capped: 0, busy: 0 };
  // The sorter first: it decides whether the message stays whole.
  const { results } = await deps.db
    .prepare(
      `SELECT id, text FROM captures
       WHERE tidy = 1 AND sort_status IN ('sorted', 'failed') AND deleted_at IS NULL AND (tidy_next_at IS NULL OR tidy_next_at <= ?1)
       ORDER BY captured_at DESC LIMIT ?2`,
    )
    .bind(deps.now.toISOString(), limit)
    .all<{ id: string; text: string }>();
  for (const { id, text } of results) {
    if (oneCall && partsOf(text) > 1) continue;
    const outcome = await tidyOne(deps, id, text, timeoutMs);
    tally[outcome]++;
    if (outcome === 'capped') break;
  }
  return tally;
}
