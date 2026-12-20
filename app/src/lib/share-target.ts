// The share target (manifest): Android posts what was shared to `<scope>share` as a form, so that
// photos can come along. The service worker turns the post into a launch of the app: text the way
// it always came (`?share_text=…`, see launch.ts), a photo kept in a cache of its own until the
// server has read it (`?shared_photo=<id>`, see photo.ts). Used by both the service worker and the
// app, so it stays small.
import { parseShare, SHARE_PARAMS } from './launch';

export const SHARE_PATH = 'share';
/** The form field the manifest names for the photo. */
export const PHOTO_FIELD = 'share_image';
export const SHARED_PHOTO_PARAM = 'shared_photo';
/** Not under `unforget-shell-`: the service worker clears old shells, never waiting photos. */
export const PHOTO_CACHE = 'unforget-shared-photos';
/** Words shared along with the photo, kept next to it. */
export const CAPTION_HEADER = 'x-unforget-caption';

const PHOTO_DIR = 'shared-photo/';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a waiting photo is kept in its cache. */
export const photoKey = (scope: string, id: string): string => new URL(PHOTO_DIR + id, scope).href;

/** The text fields of a shared form, joined the way a shared link always was. */
export function shareText(form: { get(name: string): unknown }): string | null {
  const params = new URLSearchParams();
  for (const name of Object.values(SHARE_PARAMS)) {
    const value = form.get(name);
    if (typeof value === 'string' && value) params.set(name, value);
  }
  return parseShare(`?${params.toString()}`);
}

/** The photos still waiting on this phone, oldest first. */
export async function waitingPhotos(scope: string): Promise<string[]> {
  if (typeof caches === 'undefined') return [];
  const cache = await caches.open(PHOTO_CACHE);
  const prefix = new URL(PHOTO_DIR, scope).href;
  return (await cache.keys()).map((r) => r.url).filter((url) => url.startsWith(prefix)).map((url) => url.slice(prefix.length)).filter((id) => ID.test(id));
}

/** `?shared_photo=<id>`: the app was opened with a photo shared to it. */
export function parseSharedPhoto(search: string): string | null {
  const id = new URLSearchParams(search).get(SHARED_PHOTO_PARAM);
  return id && ID.test(id) ? id.toLowerCase() : null;
}
