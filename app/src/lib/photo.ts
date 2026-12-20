// "Photo to items" on the phone: a shared photo waits in its cache (share-target.ts) until the
// server has read it. Here it is made smaller (the long side at most PHOTO_MAX_SIDE, as JPEG) and
// sent to /v1/photo. Loaded only when a photo is waiting, so start-up stays as small as it was.
import { PHOTO_MAX_SIDE, type PhotoResponse } from '$shared/photo';
import type { Config } from './storage/types';
import { CAPTION_HEADER, PHOTO_CACHE, photoKey } from './share-target';

export type PhotoResult =
  /** Read and saved: the line for the toast, and the captures Undo takes back. */
  | { kind: 'saved'; saved: string; captureIds: string[] }
  /** Kept on the phone, and sent again later. */
  | { kind: 'later'; why: string }
  /** Gone: it can never be read. */
  | { kind: 'failed'; why: string };

/** The size to draw a photo at: the long side at most `max`, never larger than it was. */
export function fitWithin(width: number, height: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** What a refusal from the server means for the photo. */
export function photoOutcome(status: number): Exclude<PhotoResult, { kind: 'saved' }> {
  if (status === 401) return { kind: 'later', why: 'The server did not accept this device. Check the connection under More.' };
  if (status === 429) return { kind: 'later', why: 'Today’s limit for Claude is reached. It is read tomorrow.' };
  if (status === 400 || status === 413 || status === 422) return { kind: 'failed', why: 'This photo could not be read.' };
  return { kind: 'later', why: 'Claude could not read it right now. It is tried again later.' };
}

export async function dropPhoto(scope: string, id: string): Promise<void> {
  await (await caches.open(PHOTO_CACHE)).delete(photoKey(scope, id));
}

/** The photo, smaller, as base64 JPEG. Throws when the browser can't open it (a HEIC photo, say). */
async function shrink(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Sends one waiting photo. It stays in its cache unless it was saved or can never be read. */
export async function sendPhoto(config: Config, scope: string, id: string): Promise<PhotoResult> {
  const cache = await caches.open(PHOTO_CACHE);
  const kept = await cache.match(photoKey(scope, id));
  if (!kept) return { kind: 'failed', why: 'The photo is no longer on this phone.' };
  const caption = decodeURIComponent(kept.headers.get(CAPTION_HEADER) ?? '') || null;
  let image: string;
  try {
    image = await shrink(await kept.blob());
  } catch {
    await dropPhoto(scope, id);
    return { kind: 'failed', why: 'This kind of photo can’t be opened. A screenshot or a JPEG works.' };
  }
  if (!navigator.onLine) return { kind: 'later', why: 'It is read once you are online.' };
  try {
    const res = await fetch(`${config.api}/v1/photo`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id, image, mediaType: 'image/jpeg', caption }),
      // Reading, then sorting each note: it can take a while.
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const outcome = photoOutcome(res.status);
      if (outcome.kind === 'failed') await dropPhoto(scope, id);
      return outcome;
    }
    const body = (await res.json()) as PhotoResponse;
    await dropPhoto(scope, id);
    return { kind: 'saved', saved: body.saved, captureIds: body.captureIds };
  } catch {
    return { kind: 'later', why: navigator.onLine ? 'The server could not be reached. It is tried again later.' : 'It is read once you are online.' };
  }
}
