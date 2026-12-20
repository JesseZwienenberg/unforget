// "Photo to items" (idea 9): one model call reads a shared photo into notes, as Jesse would have
// typed them; each note is then saved and sorted like words typed into the digest (quick.ts), so
// every check the sorter has applies. The photo is never stored or logged; the notes are kept as
// the captures' text, so the items can be made again later like any capture.
import { clip } from '../../../shared/src/long';
import { MAX_PHOTO_ENTRIES, type PhotoRequest, type PhotoResponse } from '../../../shared/src/photo';
import type { Settings } from '../../../shared/src/settings';
import { MAX_TEXT_LENGTH, type Item } from '../../../shared/src/types';
import type { Env } from '../env';
import { quickCapture, savedLine, type QuickDeps } from '../quick';
import { derivedId, reserveCall } from '../sort/apply';
import { callModel, type ModelAnswer } from '../sort/llm';
import { itemFromRow } from '../sync';
import { recordTokens } from '../usage';
import { buildPhotoRequest, PHOTO_TOOL_NAME, type PhotoInput } from './prompt';

/** Reads one photo. Throws on any failure. */
export type PhotoReader = (input: PhotoInput, timeoutMs: number) => Promise<ModelAnswer>;

export function createPhotoReader(env: Env, fetchFn: typeof fetch = fetch): PhotoReader {
  return (input, timeoutMs) => callModel(env, buildPhotoRequest(input), PHOTO_TOOL_NAME, timeoutMs, fetchFn);
}

/** A photo takes the model a little longer than words. The phone waits, showing "Reading photo…". */
const TIMEOUT_MS = 20_000;

export const NOTHING_SAVED = 'Nothing to save in this photo';

/**
 * "Boodschappen:" above a shopping list, copied from the photo. A word and a colon at the start
 * would file the note under a topic of that name, so code takes the heading off (the prompt asks
 * for none, but the model copies what the paper says).
 */
const LIST_HEADING = /^(?:boodschappen(?:lijst(?:je)?)?|shopping(?:\s+list)?|groceries|grocery\s+list)\s*:\s*/i;

/** The notes the model wrote: trimmed, without a shopping-list heading, empty ones left out, at most MAX_PHOTO_ENTRIES. */
export function parsePhotoOutput(output: unknown): string[] {
  const entries = (output as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e): e is string => typeof e === 'string')
    .map((e) => clip(e.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().replace(LIST_HEADING, ''), MAX_TEXT_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_PHOTO_ENTRIES);
}

/** The ids of the captures one photo can become: the phone's id first, the rest derived from it. */
export async function photoCaptureIds(id: string): Promise<string[]> {
  const rest = await Promise.all(Array.from({ length: MAX_PHOTO_ENTRIES - 1 }, (_, i) => derivedId(id, 1000 + i + 1)));
  return [id, ...rest];
}

export type PhotoOutcome = PhotoResponse | { ok: false; status: number; error: 'model_unavailable' | 'daily_cap' | 'unreadable' };

export interface PhotoDeps {
  db: D1Database;
  /** Null when the model may not be used (no key, or sorting switched off). */
  reader: PhotoReader | null;
  settings: Settings;
  now: Date;
  /** How the notes are saved and sorted: as in quick.ts. */
  sort: QuickDeps['sort'];
  sortMs: number;
}

export async function readPhoto(deps: PhotoDeps, request: PhotoRequest): Promise<PhotoOutcome> {
  const { db, reader, settings, now } = deps;
  const ids = await photoCaptureIds(request.id);
  // Sent again (the answer never reached the phone): what it became the first time.
  const placeholders = ids.map((_, i) => `?${i + 1}`).join(', ');
  const { results: known } = await db.prepare(`SELECT id FROM captures WHERE id IN (${placeholders})`).bind(...ids).all<{ id: string }>();
  if (known?.length) {
    const captureIds = ids.filter((id) => known.some((k) => k.id === id));
    return { ok: true, saved: savedLine(await itemsOf(db, captureIds), settings, now), captureIds };
  }

  if (!reader || !settings.llm.enabled) return { ok: false, status: 503, error: 'model_unavailable' };
  if (!(await reserveCall(db, settings, now))) return { ok: false, status: 429, error: 'daily_cap' };
  let notes: string[];
  try {
    const answer = await reader({ image: request.image, mediaType: request.mediaType, caption: request.caption, now, settings }, TIMEOUT_MS);
    await recordTokens(db, settings, now, answer.tokens);
    notes = parsePhotoOutput(answer.output);
  } catch (err) {
    // Only the kind of failure; never what was in the photo.
    console.error('photo', err instanceof Error ? err.message : String(err));
    return { ok: false, status: 503, error: 'model_unavailable' };
  }
  if (!notes.length) return { ok: true, saved: NOTHING_SAVED, captureIds: [] };

  const quick: QuickDeps = { db, settings, now, sort: deps.sort, sortMs: deps.sortMs };
  const captureIds: string[] = [];
  const items: Item[] = [];
  for (const [i, note] of notes.entries()) {
    // A shared photo is a share: the app shows it as one, and an older app knows the word.
    const saved = await quickCapture(quick, note, ids[i]!, 'share');
    if (!saved.ok) continue;
    captureIds.push(ids[i]!);
    items.push(...saved.items);
  }
  if (!captureIds.length) return { ok: false, status: 422, error: 'unreadable' };
  return { ok: true, saved: savedLine(items, settings, now), captureIds };
}

async function itemsOf(db: D1Database, captureIds: string[]): Promise<Item[]> {
  const placeholders = captureIds.map((_, i) => `?${i + 1}`).join(', ');
  const { results } = await db
    .prepare(`SELECT * FROM items WHERE capture_id IN (${placeholders}) AND deleted_at IS NULL ORDER BY created_at, id`)
    .bind(...captureIds)
    .all();
  return (results as unknown as Parameters<typeof itemFromRow>[0][]).map(itemFromRow);
}
