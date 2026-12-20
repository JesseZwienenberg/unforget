/// <reference lib="webworker" />
// Service worker: precaches the whole app shell so the app opens with no network.
// Scope is /unforget/ only; another app lives on the same origin, so every cache
// name carries the "unforget-" prefix and we never touch anything else.
import type { PushAction } from '$shared/notify'; // a type only: this stays one self-contained file
import { ADD_ACTION, addNote, shareUrl } from './lib/digest-add';
import { CAPTION_HEADER, PHOTO_CACHE, PHOTO_FIELD, photoKey, SHARE_PATH, SHARED_PHOTO_PARAM, shareText } from './lib/share-target';
import { LATER_ACTION, laterNote, SHOWN_MS, type LaterAnswer } from './lib/later-note';

declare const self: ServiceWorkerGlobalScope;
// Filled in after the build by app/build/precache.ts.
declare const __UF_PRECACHE__: string[];
declare const __UF_VERSION__: string;

const CACHE_PREFIX = 'unforget-shell-';
const CACHE = CACHE_PREFIX + __UF_VERSION__;
const scope = (): string => self.registration.scope;
const shellUrl = (): string => new URL('./', scope()).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // cache: 'reload' skips the HTTP cache, so a new version never precaches stale files.
      await cache.addAll(__UF_PRECACHE__.map((url) => new Request(new URL(url, scope()).href, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'POST' && url.href === new URL(SHARE_PATH, scope()).href) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  if (url.origin !== self.location.origin || !url.href.startsWith(scope())) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Any navigation inside the scope gets the app shell: cache first, no network needed.
      // ignoreVary: some hosts send "Vary: Origin", which would otherwise make the
      // cached copy miss for <script crossorigin> requests and break offline start.
      const options = { ignoreSearch: true, ignoreVary: true };
      const cached =
        request.mode === 'navigate' ? await cache.match(shellUrl(), options) : await cache.match(request, options);
      return cached ?? fetch(request);
    })(),
  );
});

/**
 * Something shared from another app (the manifest's share target posts it here). A photo is kept
 * in its own cache and the app opens to send it (photo.ts); text opens the app as it always did.
 * Only the first photo: several at once is left out for now.
 */
async function receiveShare(request: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.redirect(scope(), 303);
  }
  const text = shareText(form);
  const file = form.get(PHOTO_FIELD);
  if (file instanceof File && file.size > 0 && file.type.startsWith('image/')) {
    const id = crypto.randomUUID();
    const cache = await caches.open(PHOTO_CACHE);
    await cache.put(photoKey(scope(), id), new Response(file, { headers: { 'content-type': file.type, [CAPTION_HEADER]: encodeURIComponent(text ?? '') } }));
    return Response.redirect(`${scope()}?${SHARED_PHOTO_PARAM}=${id}`, 303);
  }
  return Response.redirect(text ? shareUrl(scope(), text) : scope(), 303);
}

self.addEventListener('message', (event) => {
  if (event.data === 'version') event.source?.postMessage({ version: __UF_VERSION__ });
});

// ---- notifications ---------------------------------------------------------

interface PushData {
  kind: string;
  title: string;
  body: string;
  tag: string;
  itemId: string | null;
  actions: PushAction[];
}

interface NoteData {
  kind: string;
  itemId: string | null;
  actions: PushAction[];
  /** The text it came with, kept when a reason is put on top (Later… not understood). */
  body?: string;
}

function show(title: string, body: string, tag: string, data: NoteData, asked: object = {}): Promise<void> {
  // `actions` and `renotify` are not in TypeScript's NotificationOptions yet.
  const options = {
    body,
    tag,
    renotify: true,
    data,
    actions: data.actions,
    icon: new URL('icons/icon-192.png', scope()).href,
    badge: new URL('icons/badge.png', scope()).href,
    ...asked,
  } as NotificationOptions;
  return self.registration.showNotification(title, options);
}


self.addEventListener('push', (event) => {
  let push: PushData | null;
  try {
    push = (event.data?.json() as PushData | undefined) ?? null;
  } catch {
    push = null;
  }
  // Chrome requires that every push shows something, so there is always a fallback.
  const p = push ?? { kind: 'reminder', title: 'Unforget', body: 'You have a reminder.', tag: 'unknown', itemId: null, actions: [] };
  event.waitUntil(show(p.title, p.body, p.tag, { kind: p.kind, itemId: p.itemId, actions: p.actions ?? [] }));
});

/** Reads the API address and token the app saved. Plain IndexedDB: no library in the worker. */
async function readConfig(): Promise<{ api: string; token: string } | null> {
  const existing = await indexedDB.databases();
  if (!existing.some((d) => d.name === 'unforget')) return null;
  return new Promise((resolve) => {
    const open = indexedDB.open('unforget');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const get = db.transaction('kv', 'readonly').objectStore('kv').get('config');
        get.onsuccess = () => {
          db.close();
          resolve((get.result?.value as { api: string; token: string } | undefined) ?? null);
        };
        get.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}

async function appWindows(): Promise<WindowClient[]> {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return all.filter((c) => c.url.startsWith(scope()));
}

/** Opens the app (or brings it forward) and, for a reminder, asks it to show the snooze sheet. */
async function openApp(itemId: string | null): Promise<void> {
  const [client] = await appWindows();
  if (client) {
    await client.focus().catch(() => undefined);
    client.postMessage({ type: 'open-item', itemId });
    return;
  }
  await self.clients.openWindow(itemId ? `${scope()}?item=${encodeURIComponent(itemId)}` : scope());
}

/** Sends something to the server: a status and the answer, or why it could not be sent. */
async function send(path: string, body: object): Promise<{ status: number; answer: Record<string, unknown> } | { failure: string }> {
  const config = await readConfig();
  if (!config) return { failure: 'This device is not connected.' };
  try {
    const res = await fetch(`${config.api}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // Someone is waiting with the notification open.
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, answer: res.ok ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : {} };
  } catch {
    return { failure: 'No connection.' };
  }
}

/** Sends a button press on a reminder to the server. */
async function post(itemId: string | null, body: object): Promise<LaterAnswer> {
  if (!itemId) return { failure: 'This device is not connected.' };
  const sent = await send(`/v1/items/${itemId}/action`, body);
  return 'failure' in sent ? sent : { status: sent.status, when: typeof sent.answer.when === 'string' ? sent.answer.when : null };
}

/** A button on the notification: tell the server, without opening the app. Never fails silently. */
async function act(note: Notification, action: string): Promise<void> {
  const data = note.data as NoteData;
  const answer = await post(data.itemId, { action });
  let failure = '';
  if ('failure' in answer) failure = answer.failure;
  else if (answer.status < 200 || answer.status >= 300) failure = answer.status === 404 ? 'That item no longer exists.' : `The server said ${answer.status}.`;
  if (failure) {
    // Put the reminder back with the reason, so it is not lost.
    await show(note.title, `Not saved: ${failure} Tap to open Unforget.`, note.tag, data);
    return;
  }
  for (const client of await appWindows()) client.postMessage({ type: 'sync' });
}

/**
 * "Later…": the words typed into the notification go to the server. The same notification then
 * says where the reminder went, quietly, and goes after a few seconds. When the words are no
 * moment it stays, with the reason on top and the text field, so he can type again; the reminder
 * keeps its time.
 */
/** The kind of a notification that only confirms (Snoozed to…, Saved →…) and goes by itself. */
const SNOOZED = 'snoozed';

async function later(note: Notification, typed: string): Promise<void> {
  const data = note.data as NoteData;
  const result = laterNote(await post(data.itemId, { action: LATER_ACTION, text: typed }), typed);
  const { timestamp } = note as Notification & { timestamp?: number };
  const quiet = { timestamp, renotify: false, silent: true };
  const body = data.body ?? note.body;
  if (!result.done) {
    await show(note.title, `${result.body}\n${body}`, note.tag, { ...data, body }, quiet);
    return;
  }
  // Its own kind: the app takes away notifications of reminders it sees dealt with (closeReminders),
  // and this one should first say where the reminder went.
  await show(note.title, result.body, note.tag, { ...data, kind: SNOOZED, actions: [] }, { ...quiet, actions: [] });
  for (const client of await appWindows()) client.postMessage({ type: 'sync' });
  await new Promise((resolve) => setTimeout(resolve, SHOWN_MS));
  for (const shown of await self.registration.getNotifications({ tag: note.tag })) {
    // Only the confirmation: a new reminder for this item may have come in meanwhile.
    if ((shown.data as NoteData | null)?.kind === SNOOZED) shown.close();
  }
}

/**
 * "Add" on the digest: the words typed there become a capture on the server, sorted at once.
 * The digest then says where it went, quietly, and goes after a few seconds, like Later…. When the
 * server can't be reached, the app opens with the words and saves them itself, as text shared to
 * it: a capture is never lost.
 */
async function add(note: Notification, typed: string): Promise<void> {
  const data = note.data as NoteData;
  const sent = await send('/v1/capture', { id: crypto.randomUUID(), text: typed });
  const result = addNote('failure' in sent ? sent : { status: sent.status, saved: typeof sent.answer.saved === 'string' ? sent.answer.saved : null });
  const { timestamp } = note as Notification & { timestamp?: number };
  const quiet = { timestamp, renotify: false, silent: true };
  if (!result.done) {
    const body = data.body ?? note.body;
    const url = shareUrl(scope(), typed);
    try {
      const [client] = await appWindows();
      if (client) {
        const opened = await client.navigate(url);
        if (!opened) throw new Error('not navigated');
        // Bringing it to the front may be refused; the words are saved either way.
        await opened.focus().catch(() => undefined);
      } else if (!(await self.clients.openWindow(url))) {
        throw new Error('not opened');
      }
      // The digest stays as it was; the app shows where the words went.
      await show(note.title, body, note.tag, { ...data, body }, quiet);
    } catch {
      // Chrome did not let the app open: the words stay in sight, so they can be typed again.
      await show(note.title, `Not saved: ${result.reason} “${typed}”\n${body}`, note.tag, { ...data, body }, quiet);
    }
    return;
  }
  await show(note.title, result.body, note.tag, { ...data, kind: SNOOZED, actions: [] }, { ...quiet, actions: [] });
  for (const client of await appWindows()) client.postMessage({ type: 'sync' });
  await new Promise((resolve) => setTimeout(resolve, SHOWN_MS));
  for (const shown of await self.registration.getNotifications({ tag: note.tag })) {
    // Only the confirmation: tomorrow's digest has the same tag.
    if ((shown.data as NoteData | null)?.kind === SNOOZED) shown.close();
  }
}

self.addEventListener('notificationclick', (event) => {
  const note = event.notification;
  const data = (note.data ?? { kind: 'reminder', itemId: null, actions: [] }) as NoteData;
  if (data.kind === 'digest' && event.action === ADD_ACTION) {
    const typed = ((event as NotificationEvent & { reply?: string | null }).reply ?? '').trim();
    if (typed) {
      event.waitUntil(add(note, typed));
      return;
    }
    // A Chrome with a plain button: the app, where the box is.
    note.close();
    event.waitUntil(openApp(null));
    return;
  }
  if (event.action === LATER_ACTION) {
    // `reply` (the words typed into the notification) is not in TypeScript's NotificationEvent yet.
    const typed = ((event as NotificationEvent & { reply?: string | null }).reply ?? '').trim();
    // Not closed first: the notification itself answers. A Chrome that shows a plain button
    // instead of a text field (or an older Snooze… notification) sends no words: open the sheet.
    if (typed) {
      event.waitUntil(later(note, typed));
      return;
    }
    note.close();
    event.waitUntil(openApp(data.itemId));
    return;
  }
  note.close();
  event.waitUntil(event.action ? act(note, event.action) : openApp(data.kind === 'reminder' ? data.itemId : null));
});

// The browser replaced our subscription (rare): subscribe again and tell the server.
self.addEventListener('pushsubscriptionchange', (event) => {
  const change = event as ExtendableEvent & { oldSubscription?: PushSubscription | null };
  change.waitUntil(
    (async () => {
      const config = await readConfig();
      const options = change.oldSubscription?.options;
      if (!config || !options?.applicationServerKey) return;
      const fresh = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey });
      await fetch(`${config.api}/v1/push/subscribe`, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(fresh.toJSON()),
      });
    })().catch(() => undefined),
  );
});
