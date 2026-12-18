import { describe, expect, it } from 'vitest';
import { ADD_ACTION as SHARED_ADD, ADD_BUTTON } from '../../shared/src/digest';
import { addNote, ADD_ACTION, shareUrl } from '../src/lib/digest-add';
import { parseShare } from '../src/lib/launch';

describe('Add on the digest', () => {
  it('uses the action the digest goes out with', () => {
    // Written out in digest-add.ts so the service worker stays one self-contained file.
    expect(ADD_ACTION).toBe(SHARED_ADD);
    expect(ADD_BUTTON).toMatchObject({ action: ADD_ACTION, type: 'text' });
  });

  it('says where the capture went, and then goes', () => {
    expect(addNote({ status: 200, saved: 'Saved → Personal · Fietsband plakken' })).toEqual({ done: true, body: 'Saved → Personal · Fietsband plakken ✓' });
    expect(addNote({ status: 200, saved: null })).toEqual({ done: true, body: 'Saved ✓' });
  });

  it('hands the words to the app when the server did not take them', () => {
    expect(addNote({ failure: 'No connection.' })).toEqual({ done: false, reason: 'No connection.' });
    expect(addNote({ status: 503 })).toEqual({ done: false, reason: 'The server said 503.' });
    // The app reads them back exactly, as text shared to it.
    const url = new URL(shareUrl('https://jessezwienenberg.github.io/unforget/', 'w Anouk: 50% & "tijd" #1?'));
    expect(url.pathname).toBe('/unforget/');
    expect(parseShare(url.search)).toBe('w Anouk: 50% & "tijd" #1?');
  });
});
