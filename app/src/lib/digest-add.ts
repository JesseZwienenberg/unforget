// The service worker's half of "Add" on the morning digest: what the notification says after
// Jesse typed a capture into it. Imported only by the service worker, so it is built into sw.js.

/** The action of the "Add" text field. Also in shared/src/digest.ts as ADD_ACTION (a test checks they agree). */
export const ADD_ACTION = 'add';

/** What came back from the server, or why nothing did. */
export type AddAnswer = { status: number; saved?: string | null } | { failure: string };

/**
 * done: the capture is on the server; the notification says where it went, and then goes.
 * Otherwise the app opens with the words, which saves them on the phone (as text shared to it),
 * so nothing typed is lost.
 */
export function addNote(answer: AddAnswer): { done: true; body: string } | { done: false; reason: string } {
  if ('failure' in answer) return { done: false, reason: answer.failure };
  const { status, saved } = answer;
  if (status >= 200 && status < 300) return { done: true, body: `${saved || 'Saved'} ✓` };
  return { done: false, reason: `The server said ${status}.` };
}

/** The app, opened as if the words were shared to it: it saves them as a capture (see launch.ts). */
export function shareUrl(scope: string, words: string): string {
  return `${scope}?share_text=${encodeURIComponent(words)}`;
}
