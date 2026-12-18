// The service worker's half of "Later…": what the notification says after Jesse typed into it.
// Imported only by the service worker, so it is built into sw.js and not into a shared chunk.

/** The action of the "Later…" text field. Also in shared/src/snooze.ts as `snooze:${ASK}` (a test checks they agree). */
export const LATER_ACTION = 'snooze:ask';
/** How long the notification says where the reminder went before it goes. */
export const SHOWN_MS = 4_000;

/** What came back from the server, or why nothing did. */
export type LaterAnswer = { status: number; when?: string | null } | { failure: string };

/**
 * done: the reminder moved; the notification says where to, and then goes.
 * Otherwise it stays, with the reason on top and the text field, so he can type again.
 */
export function laterNote(answer: LaterAnswer, typed: string): { done: boolean; body: string } {
  if ('failure' in answer) return { done: false, body: `Not snoozed: ${answer.failure}` };
  const { status, when } = answer;
  if (status >= 200 && status < 300) return { done: true, body: when ? `Snoozed to ${when} ✓` : 'Snoozed ✓' };
  const words = typed.length > 40 ? `${typed.slice(0, 40)}…` : typed;
  if (status === 422) return { done: false, body: `Didn't get “${words}”. Try “2 uur”, “morgen” or “14:30”.` };
  if (status === 503) return { done: false, body: `Can't read “${words}” right now. “2 uur” or “14:30” always works.` };
  if (status === 404) return { done: false, body: 'Not snoozed: that item no longer exists.' };
  return { done: false, body: `Not snoozed: the server said ${status}.` };
}
