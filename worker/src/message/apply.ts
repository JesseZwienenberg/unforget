// Writes the WhatsApp message for to-dos like "Sanne appen of ze mee wil rijden". Runs inside
// the sync request (a few, quickly, so a new to-do gets its message in the same answer) and on
// the cron (the rest). Works like the cover titles: each item is claimed first, so two runs
// never write it twice, and a failure waits longer before each retry and gives up after a few.
// Private items and other lists are never sent for this.
import { wantsMessage } from '../../../shared/src/message';
import type { Settings } from '../../../shared/src/settings';
import type { ListId } from '../../../shared/src/types';
import type { Env } from '../env';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTokens } from '../usage';
import { parseMessageOutput } from './output';
import { buildMessageRequest, MESSAGE_TOOL_NAME, type MessageInput } from './prompt';

/** Sends one to-do to the model. Throws on any failure. */
export type Messenger = (input: MessageInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createMessenger(env: Env, fetchFn: typeof fetch = fetch): Messenger {
  return (input, timeoutMs) => callModel(env, buildMessageRequest(input), MESSAGE_TOOL_NAME, timeoutMs, fetchFn);
}

export const MAX_MESSAGE_TRIES = 5;
/** Minutes to wait after the 1st, 2nd, … failed attempt. */
const BACKOFF_MINUTES = [1, 5, 30, 180, 720];
/** While a run holds an item, nobody else tries it for this long. */
const LEASE_MS = 2 * 60_000;
/**
 * An item the sorter has not finished yet waits: the sorter may still change its text.
 * After this long it gets its message anyway (sorting is off, or failed for good).
 */
const UNSORTED_WAIT_MS = 10 * 60_000;
const REV = '(SELECT seq FROM sync_state WHERE id = 1)';

export interface MessageDeps {
  db: D1Database;
  messenger: Messenger;
  settings: Settings;
  now: Date;
}

export type MessageOutcome = 'written' | 'none' | 'failed' | 'capped' | 'busy';

interface Candidate {
  id: string;
  list: ListId;
  title: string;
}

const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms).toISOString();

/**
 * Open Personal and Work to-dos with "app" somewhere in them and no message yet, newest first.
 * The database can only look for the letters; `wantsMessage` decides (whole word, no quoted
 * message of its own). Runs every minute: the index items_to_message (migration 0016) holds only
 * what can match, and fits only as long as these conditions, with the number written out, stay
 * the same.
 */
async function candidates(db: D1Database, now: Date, limit: number): Promise<Candidate[]> {
  const { results } = await db
    .prepare(
      `SELECT id, list, title FROM items
       WHERE private = 0 AND list IN ('personal', 'work') AND status = 'open' AND deleted_at IS NULL
         AND message IS NULL AND message_tries < ${MAX_MESSAGE_TRIES} AND lower(title) LIKE '%app%'
         AND (message_next_at IS NULL OR message_next_at <= ?1)
         AND (provisional = 0 OR created_at <= ?2)
       ORDER BY created_at DESC LIMIT ?3`,
    )
    .bind(now.toISOString(), plusMs(now, -UNSORTED_WAIT_MS), limit)
    .all<Candidate>();
  return results;
}

/** No message for this text, ever: it is not looked at again until its text changes. */
async function settle(db: D1Database, c: Candidate): Promise<void> {
  await db.prepare('UPDATE items SET message_tries = ?3, message_next_at = NULL WHERE id = ?1 AND title = ?2 AND message IS NULL').bind(c.id, c.title, MAX_MESSAGE_TRIES).run();
}

/** Marks one attempt; null when another run has it, it changed, or it is waiting out a pause. */
async function claim(db: D1Database, c: Candidate, now: Date): Promise<number | null> {
  const row = await db
    .prepare(
      `UPDATE items SET message_tries = message_tries + 1, message_next_at = ?3
       WHERE id = ?1 AND title = ?2 AND private = 0 AND message IS NULL AND message_tries < ?5
         AND (message_next_at IS NULL OR message_next_at <= ?4)
       RETURNING message_tries AS tries`,
    )
    .bind(c.id, c.title, plusMs(now, LEASE_MS), now.toISOString(), MAX_MESSAGE_TRIES)
    .first<{ tries: number }>();
  return row?.tries ?? null;
}

async function writeOne(deps: MessageDeps, c: Candidate, timeoutMs: number): Promise<MessageOutcome> {
  const { db, settings, now } = deps;
  if (!wantsMessage(c)) {
    // "Appeltaart bakken", or a to-do with its message in quotation marks: nothing to write.
    await settle(db, c);
    return 'none';
  }
  const tries = await claim(db, c, now);
  if (tries === null) return 'busy';
  if (!(await reserveCall(db, settings, now))) {
    // The daily cap is shared with sorting. Wait an hour, without using up an attempt.
    await db.prepare('UPDATE items SET message_tries = message_tries - 1, message_next_at = ?2 WHERE id = ?1').bind(c.id, plusMs(now, 3_600_000)).run();
    return 'capped';
  }
  try {
    const answer = await deps.messenger({ text: c.title }, timeoutMs);
    // Count the tokens before validating: a useless answer still cost money.
    await recordTokens(db, settings, now, answer.tokens);
    const message = parseMessageOutput(answer.output, c.title);
    if (message === null) {
      // The to-do does not say what the message is about ("Sanne appen").
      await settle(db, c);
      return 'none';
    }
    // Only if the text is still the one the message was written for. updatedAt stays as it
    // is: the message is the server's, and a device's own edit must keep winning.
    await db.batch([
      db.prepare('UPDATE sync_state SET seq = seq + 1 WHERE id = 1'),
      db
        .prepare(`UPDATE items SET message = ?2, message_next_at = NULL, rev = ${REV} WHERE id = ?1 AND title = ?3 AND message IS NULL`)
        .bind(c.id, message, c.title),
    ]);
    return 'written';
  } catch (err) {
    console.error('message', c.id, err instanceof Error ? err.message : String(err));
    const wait = BACKOFF_MINUTES[Math.min(tries, BACKOFF_MINUTES.length) - 1] ?? 720;
    await db.prepare('UPDATE items SET message_next_at = ?2 WHERE id = ?1 AND title = ?3').bind(c.id, plusMs(now, wait * 60_000), c.title).run();
    return 'failed';
  }
}

/** Writes messages for up to `limit` to-dos, at the same time. */
export async function messagePending(deps: MessageDeps, limit: number, timeoutMs: number): Promise<Record<MessageOutcome, number>> {
  const tally: Record<MessageOutcome, number> = { written: 0, none: 0, failed: 0, capped: 0, busy: 0 };
  const outcomes = await Promise.all((await candidates(deps.db, deps.now, limit)).map((c) => writeOne(deps, c, timeoutMs)));
  for (const outcome of outcomes) tally[outcome]++;
  return tally;
}
