// What the Worker pushes and the service worker shows.
import { firstWords, shortTitleOf } from './headline';
import { clip, isLong } from './long';
import { coverOf } from './private';
import type { Settings } from './settings';
import { actionLabel, ASK, ASK_PLACEHOLDER, LATER, laterAction } from './snooze';
import { textOf } from './text';
import { formatWhen } from './time';
import { LIST_NAMES, type Item } from './types';

/** A button on a notification. (A type and not an interface: the push library only takes plain JSON.) */
export type PushAction = {
  action: string;
  title: string;
  /** 'text': a text field instead of a plain button ("Later…"). Chrome sends what was typed as the click's `reply`. */
  type?: 'text';
  placeholder?: string;
};

export interface PushPayload {
  kind: 'reminder' | 'test' | 'digest';
  title: string;
  body: string;
  /** Same tag = the newer notification replaces the older one. */
  tag: string;
  itemId: string | null;
  actions: PushAction[];
}

/** A reminder counts as late when it goes out more than this long after its time. */
export const LATE_AFTER_MS = 90_000;
/** Older than this and it is not sent at all; it shows as overdue in the app instead. */
export const STALE_AFTER_MS = 24 * 3_600_000;

/**
 * A push message holds about 4,000 bytes, and one that is too big is never delivered. So a
 * long text is cut, at more than a notification has room for on the screen.
 */
const MAX_TITLE = 200;
const MAX_TEXT = 1000;

export function isLate(remindAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(remindAt) > LATE_AFTER_MS;
}

/**
 * Whether a notification about this item has done its job: the item was ticked off, deleted or
 * faded, or its reminder was taken off or moved to a later time. The server clears `notifiedAt`
 * for a moved one. Going by the time alone, a phone whose clock runs behind could take away a
 * reminder that only just went off.
 */
export function isAnswered(item: Pick<Item, 'status' | 'deletedAt' | 'remindAt' | 'notifiedAt'>, now: Date): boolean {
  if (item.status !== 'open' || item.deletedAt || !item.remindAt) return true;
  return !item.notifiedAt && Date.parse(item.remindAt) > now.getTime();
}

/**
 * A long item with a short title shows the short title on top and its full text below,
 * so a message to send can be read in the notification itself. A long message that has no
 * short title yet is named by its first words. A private item shows only its cover title:
 * notifications are read on the lock screen.
 */
export function reminderPayload(
  item: Pick<Item, 'id' | 'title' | 'tidied' | 'list' | 'remindAt' | 'headline' | 'shortTitle' | 'private' | 'cover' | 'ownCover'>,
  now: Date,
  settings: Settings,
  /** It has been sent before and comes back (Keep reminding). */
  again = false,
): PushPayload {
  const when = item.remindAt ? formatWhen(item.remindAt, settings.timeZone, now) : '';
  const late = item.remindAt ? isLate(item.remindAt, now) : false;
  const cover = coverOf(item);
  const short = cover ? null : (shortTitleOf(item) ?? (isLong(item.title) ? firstWords(textOf(item)) : null));
  const time = again ? `Still open · since ${when} · ${LIST_NAMES[item.list]}` : late ? `Late · was due ${when} · ${LIST_NAMES[item.list]}` : `⏰ ${when} · ${LIST_NAMES[item.list]}`;
  return {
    kind: 'reminder',
    title: clip(cover ?? short ?? textOf(item), MAX_TITLE),
    body: short ? `${clip(textOf(item), MAX_TEXT)}\n${time}` : time,
    tag: `item-${item.id}`,
    itemId: item.id,
    actions: settings.notificationButtons.map((action) => {
      if (action === `snooze:${ASK}`) return { action, title: 'Later…', type: 'text', placeholder: ASK_PLACEHOLDER };
      if (action !== `snooze:${LATER}`) return { action, title: actionLabel(action) };
      // The Later button says where it will go: "Later · 20:00", "Later · tomorrow 07:45".
      const later = laterAction(now, settings, item.list);
      return { action: later.action, title: `Later · ${formatWhen(later.at.toISOString(), settings.timeZone, now)}` };
    }),
  };
}

export function testPayload(now: Date, settings: Settings): PushPayload {
  return {
    kind: 'test',
    title: 'Unforget test',
    body: `Notifications work. Sent ${formatWhen(now.toISOString(), settings.timeZone, now)}.`,
    tag: 'test',
    itemId: null,
    actions: [],
  };
}
