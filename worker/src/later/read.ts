// "Later…" on a reminder: turns what Jesse typed into the moment it comes back. What is clear is
// read on the spot (shared/src/typed-snooze.ts); the rest is one small model call, inside the
// daily cap that sorting uses. Code checks the answer: a real moment, in his time zone, later
// than now and within a year.
import type { Settings } from '../../../shared/src/settings';
import { fromWallTime } from '../../../shared/src/time';
import { MAX_TYPED, readTypedSnooze } from '../../../shared/src/typed-snooze';
import type { Item } from '../../../shared/src/types';
import type { Env } from '../env';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTokens } from '../usage';
import { buildLaterRequest, LATER_TOOL_NAME, type LaterInput } from './prompt';

/** Sends one typed text to the model. Throws on any failure. */
export type LaterReader = (input: LaterInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createLaterReader(env: Env, fetchFn: typeof fetch = fetch): LaterReader {
  return (input, timeoutMs) => callModel(env, buildLaterRequest(input), LATER_TOOL_NAME, timeoutMs, fetchFn);
}

/** The phone waits for the answer with the notification open, so not long. */
const TIMEOUT_MS = 8_000;
const MAX_AHEAD_MS = 400 * 24 * 3_600_000;

/** The moment in the model's answer, or null when it did not understand or the answer does not hold up. */
export function parseLaterOutput(output: unknown, now: Date, timeZone: string): Date | null {
  const o = output && typeof output === 'object' ? (output as Record<string, unknown>) : {};
  if (o.understood !== true || typeof o.date !== 'string' || typeof o.time !== 'string') return null;
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(o.date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(o.time.trim());
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  // 31 February and the like: the date has to survive the round trip.
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
  const at = fromWallTime({ year, month, day, hour, minute }, timeZone);
  const ahead = at.getTime() - now.getTime();
  return ahead >= 60_000 && ahead <= MAX_AHEAD_MS ? at : null;
}

export type LaterOutcome = { ok: true; at: Date } | { ok: false; error: 'not_understood' | 'model_unavailable' };

export interface LaterDeps {
  db: D1Database;
  /** Null when the model may not be used (no key, or "Sort captures automatically" is off). */
  reader: LaterReader | null;
  settings: Settings;
  now: Date;
}

export async function readLater(deps: LaterDeps, text: string, item: Pick<Item, 'list' | 'remindAt'>): Promise<LaterOutcome> {
  const { db, reader, settings, now } = deps;
  const words = text.trim();
  if (!words || words.length > MAX_TYPED) return { ok: false, error: 'not_understood' };
  const local = readTypedSnooze(words, now, settings, item);
  if (local) return { ok: true, at: local };
  if (!reader || !settings.llm.enabled || !(await reserveCall(db, settings, now))) return { ok: false, error: 'model_unavailable' };
  try {
    const answer = await reader({ text: words, now, remindAt: item.remindAt ?? null, settings }, TIMEOUT_MS);
    await recordTokens(db, settings, now, answer.tokens);
    const at = parseLaterOutput(answer.output, now, settings.timeZone);
    return at ? { ok: true, at } : { ok: false, error: 'not_understood' };
  } catch (err) {
    console.error('later', err instanceof Error ? err.message : String(err));
    return { ok: false, error: 'model_unavailable' };
  }
}
