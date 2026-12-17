import { describe, expect, it } from 'vitest';
import { createCapture } from '../src/capture';
import { isAnswered } from '../src/notify';
import { DEFAULT_SETTINGS } from '../src/settings';
import type { Item } from '../src/types';

const at = (time: string) => new Date(`2026-12-17T${time}:00.000Z`);

/** A reminder for 17:00Z that the server has sent. */
function sent(patch: Partial<Item> = {}): Item {
  const { item } = createCapture('p zorgverzekering vergelijken', 'typed', at('09:00'), DEFAULT_SETTINGS, () => 'id');
  return { ...item, remindAt: at('17:00').toISOString(), notifiedAt: at('17:00').toISOString(), ...patch };
}

describe('isAnswered: may the notification of this item go?', () => {
  it('not while the reminder still waits for an answer', () => {
    expect(isAnswered(sent(), at('17:01'))).toBe(false);
    expect(isAnswered(sent({ title: 'Zorg vergelijken', starred: true, list: 'work' }), at('23:00'))).toBe(false);
  });

  it('when the item is ticked off, faded or deleted', () => {
    expect(isAnswered(sent({ status: 'done' }), at('17:01'))).toBe(true);
    expect(isAnswered(sent({ status: 'archived' }), at('17:01'))).toBe(true);
    expect(isAnswered(sent({ deletedAt: at('17:01').toISOString() }), at('17:02'))).toBe(true);
  });

  it('when the reminder was snoozed, moved to later or taken off', () => {
    // A new time re-arms the reminder: the server clears notifiedAt.
    expect(isAnswered(sent({ remindAt: at('18:00').toISOString(), notifiedAt: null }), at('17:05'))).toBe(true);
    expect(isAnswered(sent({ remindAt: null, notifiedAt: null }), at('17:05'))).toBe(true);
  });

  it('not when this device has yet to hear that the reminder was sent', () => {
    expect(isAnswered(sent({ notifiedAt: null }), at('17:01'))).toBe(false);
  });

  it('not when the clock of this device runs behind: the reminder only seems to be ahead', () => {
    expect(isAnswered(sent(), at('16:50'))).toBe(false);
  });

  it('again once the snoozed reminder has gone off itself', () => {
    const again = sent({ remindAt: at('18:00').toISOString(), notifiedAt: at('18:00').toISOString() });
    expect(isAnswered(again, at('18:01'))).toBe(false);
  });
});
