import { describe, expect, it } from 'vitest';
import { ASK } from '../../shared/src/snooze';
import { LATER_ACTION, laterNote } from '../src/lib/later-note';

describe('what the notification says after typing into Later…', () => {
  it('uses the action the server knows', () => {
    // Written out in later-note.ts so the service worker stays one self-contained file.
    expect(LATER_ACTION).toBe(`snooze:${ASK}`);
  });

  it('says where the reminder went, and then it goes', () => {
    expect(laterNote({ status: 200, when: '19:30' }, '2 uur')).toEqual({ done: true, body: 'Snoozed to 19:30 ✓' });
    expect(laterNote({ status: 200, when: 'tomorrow 07:45' }, 'morgenochtend')).toEqual({ done: true, body: 'Snoozed to tomorrow 07:45 ✓' });
    expect(laterNote({ status: 200, when: null }, 'morgen')).toEqual({ done: true, body: 'Snoozed ✓' });
  });

  it('stays, with the reason, when nothing changed', () => {
    expect(laterNote({ status: 422 }, 'ok')).toEqual({ done: false, body: 'Didn\'t get “ok”. Try “2 uur”, “morgen” or “14:30”.' });
    expect(laterNote({ status: 503 }, 'morgen')).toEqual({ done: false, body: 'Can\'t read “morgen” right now. “2 uur” or “14:30” always works.' });
    expect(laterNote({ status: 404 }, '2 uur').body).toBe('Not snoozed: that item no longer exists.');
    expect(laterNote({ status: 400 }, '2 uur').body).toBe('Not snoozed: the server said 400.');
    expect(laterNote({ failure: 'No connection.' }, '2 uur')).toEqual({ done: false, body: 'Not snoozed: No connection.' });
  });

  it('cuts long words short', () => {
    expect(laterNote({ status: 422 }, 'x'.repeat(60)).body).toContain(`“${'x'.repeat(40)}…”`);
  });
});
