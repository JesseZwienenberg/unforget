// "Ask Unforget": one small model call per question, inside the daily cap that sorting uses.
// Code checks the answer: it may only point to items that were sent, and every number in it has
// to stand in one of those. The question and the items are never stored or logged.
import { askSource, MAX_ANSWER, MAX_ASK_SOURCES, numbersHold, type AskItem, type AskRequest, type AskResponse } from '../../../shared/src/ask';
import type { Settings } from '../../../shared/src/settings';
import type { Env } from '../env';
import { reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { recordTokens } from '../usage';
import { ASK_TOOL_NAME, buildAskRequest, type AskInput } from './prompt';

/** Sends one question to the model. Throws on any failure. */
export type Asker = (input: AskInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createAsker(env: Env, fetchFn: typeof fetch = fetch): Asker {
  return (input, timeoutMs) => callModel(env, buildAskRequest(input), ASK_TOOL_NAME, timeoutMs, fetchFn);
}

/** He is looking at the search results meanwhile. */
const TIMEOUT_MS = 12_000;

const NOT_FOUND = { found: false, answer: null, itemIds: [] as string[] };

/** What the model's answer comes to, once checked against the items that were sent. */
export function parseAskOutput(output: unknown, items: readonly AskItem[]): Omit<AskResponse, 'ok'> {
  const o = output && typeof output === 'object' ? (output as Record<string, unknown>) : {};
  if (o.found !== true || !Array.isArray(o.sources)) return NOT_FOUND;
  const cited: AskItem[] = [];
  for (const n of o.sources as unknown[]) {
    const item = typeof n === 'number' && Number.isInteger(n) ? items[n - 1] : undefined;
    if (item && !cited.includes(item) && cited.length < MAX_ASK_SOURCES) cited.push(item);
  }
  // An answer that comes from nowhere is the model's own knowledge, or a guess.
  if (!cited.length) return NOT_FOUND;
  const itemIds = cited.map((i) => i.id);
  const answer = typeof o.answer === 'string' ? o.answer.replace(/\s+/g, ' ').trim() : '';
  if (!answer || answer.length > MAX_ANSWER || !numbersHold(answer, cited.map(askSource))) return { found: true, answer: null, itemIds };
  return { found: true, answer, itemIds };
}

export type AskOutcome = AskResponse | { ok: false; status: number; error: 'model_unavailable' | 'daily_cap' };

export interface AskDeps {
  db: D1Database;
  /** Null when the model may not be used (no key). */
  asker: Asker | null;
  settings: Settings;
  now: Date;
}

export async function ask(deps: AskDeps, request: AskRequest): Promise<AskOutcome> {
  const { db, asker, settings, now } = deps;
  // Nothing matched on the phone: no need to pay to hear that.
  if (!request.items.length) return { ok: true, ...NOT_FOUND };
  if (!asker || !settings.llm.enabled) return { ok: false, status: 503, error: 'model_unavailable' };
  if (!(await reserveCall(db, settings, now))) return { ok: false, status: 429, error: 'daily_cap' };
  try {
    const answer = await asker({ question: request.question, items: request.items, now, settings }, TIMEOUT_MS);
    await recordTokens(db, settings, now, answer.tokens);
    return { ok: true, ...parseAskOutput(answer.output, request.items) };
  } catch (err) {
    // Only the kind of failure; never his question.
    console.error('ask', err instanceof Error ? err.message : String(err));
    return { ok: false, status: 503, error: 'model_unavailable' };
  }
}
