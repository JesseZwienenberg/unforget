// Keep reminding: a reminder with this switch on comes back until it is ticked off.
import { localClock } from './time';
import type { Item } from './types';

/** It promised to go on until it is ticked off. So "Snooze all" leaves it alone; only a snooze of its own pauses it. */
export const keepsReminding = (item: Pick<Item, 'nag' | 'remindAt'>): boolean => Boolean(item.nag && item.remindAt);

/** How long after the last time it comes back. */
export const NAG_EVERY_MIN = 10;
/** The cron runs on the minute, a reminder can go out a few seconds past it: don't slip a minute for that. */
const SLACK_MS = 30_000;
/** Quiet at night, from and until these local times. */
const QUIET_FROM = '23:00';
const QUIET_UNTIL = '07:00';
/** A reminder set at night by hand may keep coming back that same night, not the nights after. */
const SAME_NIGHT_MS = 8 * 3_600_000;

const atNight = (clock: string): boolean => clock >= QUIET_FROM || clock < QUIET_UNTIL;

/** Last sent before this moment: time to come back. */
export const nagCutoff = (now: Date): string => new Date(now.getTime() - NAG_EVERY_MIN * 60_000 + SLACK_MS).toISOString();

/** Whether a reminder set for `remindAt` stays silent now, because it is night. */
export function nagQuiet(remindAt: string, now: Date, timeZone: string): boolean {
  if (!atNight(localClock(now, timeZone))) return false;
  const at = new Date(remindAt);
  return !(atNight(localClock(at, timeZone)) && now.getTime() - at.getTime() < SAME_NIGHT_MS);
}
