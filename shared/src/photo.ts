// "Photo to items" (idea 9): a photo or screenshot shared to Unforget becomes captures, read by
// Claude on the Worker. What the phone sends, and the limits both sides keep to.

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

/**
 * The phone makes the long side at most this many pixels before sending. Claude reads text well at
 * this size, and larger photos are scaled down by the API anyway: about 1,600 tokens a photo.
 */
export const PHOTO_MAX_SIDE = 1568;
/** The photo as base64, at most this long (about 1.1 MB of JPEG; a shrunk photo is mostly 200–400 KB). */
export const PHOTO_MAX_BASE64 = 1_500_000;
/** Words shared along with the photo (WhatsApp sends the caption, other apps a file name). */
export const MAX_CAPTION = 2000;
/** One photo becomes at most this many captures: an appointment each, or one whole shopping list. */
export const MAX_PHOTO_ENTRIES = 5;

export interface PhotoRequest {
  /** The first capture's id, made on the phone: the same photo sent twice is read once. */
  id: string;
  /** Base64, without a data: prefix. */
  image: string;
  mediaType: PhotoType;
  caption: string | null;
}

/** What /v1/photo answers. `captureIds` lets Undo take all of it back. */
export interface PhotoResponse {
  ok: true;
  saved: string;
  captureIds: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function parsePhotoRequest(body: unknown): { ok: true; value: PhotoRequest } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof b.id !== 'string' || !UUID.test(b.id)) return { ok: false, error: 'invalid id' };
  if (typeof b.mediaType !== 'string' || !(PHOTO_TYPES as readonly string[]).includes(b.mediaType)) return { ok: false, error: 'unsupported_type' };
  if (typeof b.image !== 'string' || !b.image) return { ok: false, error: 'no_image' };
  if (b.image.length > PHOTO_MAX_BASE64) return { ok: false, error: 'too_large' };
  if (!BASE64.test(b.image)) return { ok: false, error: 'invalid image' };
  const caption = typeof b.caption === 'string' && b.caption.trim() ? b.caption.trim().slice(0, MAX_CAPTION) : null;
  return { ok: true, value: { id: b.id.toLowerCase(), image: b.image, mediaType: b.mediaType as PhotoType, caption } };
}
