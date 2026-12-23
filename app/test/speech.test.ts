import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TEXT_LENGTH } from '$shared/types';
import { LONG_SILENCE_MS, SILENCE_MS, STUCK_MS, canListen, heardText, hyrox, listen, outcome, type Outcome } from '../src/lib/speech';

/** Results as Chrome hands them over: a list of parts, each with its best guess first. */
const results = (...parts: string[]) => parts.map((transcript) => [{ transcript }]);
/** Results as Chrome 157 and later hands them over: finished sentences, then the words that may still change. */
const said = (finished: string[], unfinished?: string) => [
  ...finished.map((transcript) => Object.assign([{ transcript }], { isFinal: true })),
  ...(unfinished === undefined ? [] : [Object.assign([{ transcript: unfinished }], { isFinal: false })]),
];

describe('heardText', () => {
  it('joins the parts in order', () => {
    expect(heardText(results('morgen om negen', 'tandarts bellen'))).toBe('morgen om negen tandarts bellen');
  });

  it('skips empty parts and trims', () => {
    expect(heardText(results(' melk ', '', '  '))).toBe('melk');
    expect(heardText([])).toBe('');
  });

  it('does not double the words when Android repeats them in a later part', () => {
    expect(heardText(results('buy', 'Buy milk', 'buy milk and bread'))).toBe('buy milk and bread');
  });

  it('takes a corrected repeat as the new version', () => {
    expect(heardText(results('morgen tandarts', 'morgen de tandarts bellen'))).toBe('morgen de tandarts bellen');
    expect(heardText(results('morgen', 'Morgen, ik ga'))).toBe('Morgen, ik ga');
    expect(heardText(results('bel de', 'Bel het ziekenhuis'))).toBe('Bel het ziekenhuis');
  });

  it('takes a word that is still growing as the new version', () => {
    expect(heardText(results('tand', 'tandarts bellen'))).toBe('tandarts bellen');
  });

  it('keeps every finished sentence, also one that looks like the one before it', () => {
    const list = said(['Dat is goed.', 'Dat is ook een heel goed idee.', 'Ja.'], 'ja maar dan wel morgen');
    expect(heardText(list, true)).toBe('Dat is goed. Dat is ook een heel goed idee. Ja. ja maar dan wel morgen');
    // Read like an older Chrome's, the first and third would be gone.
    expect(heardText(list)).toBe('Dat is ook een heel goed idee. ja maar dan wel morgen');
  });

  it('stays quick when an older Chrome repeats minutes of talking in every result', () => {
    const talk = Array.from({ length: 1500 }, (_, i) => `woord${i % 97}`);
    const list = results(...talk.map((_, i) => talk.slice(0, i + 1).join(' ')));
    const started = performance.now();
    expect(heardText(list)).toBe(talk.join(' '));
    expect(performance.now() - started).toBeLessThan(250);
  });

  it('joins sentences that follow each other', () => {
    expect(heardText(results('Ik wil Anouk vragen hoe het ging.', 'Daarna over het weekend praten.'))).toBe(
      'Ik wil Anouk vragen hoe het ging. Daarna over het weekend praten.',
    );
  });
});

describe('hyrox', () => {
  it('writes Hyrox for "high rocks", however it is spelled', () => {
    expect(hyrox('morgen high rocks training')).toBe('morgen Hyrox training');
    expect(hyrox('High Rocks, high-rocks en highrocks.')).toBe('Hyrox, Hyrox en Hyrox.');
    expect(hyrox('hyrox tickets')).toBe('Hyrox tickets');
  });

  it('leaves other words alone', () => {
    for (const text of ['the rocks are high', 'high rock', 'thigh rocks', 'high rocksolid', 'on the rocks']) expect(hyrox(text)).toBe(text);
  });
});

describe('outcome', () => {
  it('saves what was heard when listening ends normally', () => {
    expect(outcome(' Melk halen ', null)).toEqual({ save: 'Melk halen' });
  });

  it('says so when nothing was heard', () => {
    expect(outcome('', null)).toEqual({ say: "Didn't catch that" });
    expect(outcome('', 'no-speech')).toEqual({ say: "Didn't catch that" });
  });

  it('still saves words heard before a no-speech error', () => {
    expect(outcome('brood', 'no-speech')).toEqual({ save: 'brood' });
  });

  it('puts the words back in the box when listening was cut off', () => {
    expect(outcome('brood', 'aborted')).toEqual({ keep: 'brood' });
    expect(outcome('', 'aborted')).toEqual({});
  });

  it('explains a blocked microphone', () => {
    const blocked = outcome('', 'not-allowed');
    expect(blocked.say).toBe('Microphone blocked');
    expect(blocked.warning).toMatch(/site settings/);
    expect(outcome('', 'service-not-allowed')).toEqual(blocked);
  });

  it('never saves after an error, but keeps the words in the box', () => {
    expect(outcome('bel Anouk', 'network')).toEqual({ keep: 'bel Anouk', say: 'Speaking needs a connection', warning: 'What was heard is in the box.' });
    expect(outcome('', 'network')).toEqual({ say: 'Speaking needs a connection', warning: 'Typing works offline.' });
  });

  it('names an unknown error', () => {
    expect(outcome('', 'bad-grammar').say).toBe('Could not listen (bad-grammar)');
  });
});

/** A stand-in for Chrome's recogniser that the test drives by hand. */
class FakeRecognition {
  static last: FakeRecognition | null = null;
  static failStart = false;
  static made = 0;
  lang = '';
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  started = false;
  stopped = false;
  aborted = false;
  onaudiostart: (() => void) | null = null;
  onresult: ((event: { results: ReturnType<typeof results> }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
    FakeRecognition.made++;
  }
  start() {
    if (FakeRecognition.failStart) throw new Error('already started');
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
  abort() {
    this.aborted = true;
  }
  hear(...parts: string[]) {
    this.onresult?.({ results: results(...parts) });
  }
  say(finished: string[], unfinished?: string) {
    this.onresult?.({ results: said(finished, unfinished) });
  }
  /** Chrome ends the session, with an error or without. */
  finish(error?: string) {
    if (error) this.onerror?.({ error });
    this.onend?.();
  }
}

describe('listen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeRecognition.last = null;
    FakeRecognition.failStart = false;
    FakeRecognition.made = 0;
  });

  const start = (lang: 'nl-NL' | 'en-US' = 'nl-NL') => {
    vi.useFakeTimers();
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    const heard: string[] = [];
    const done: Outcome[] = [];
    const { stop, goLong } = listen(lang, (t) => heard.push(t), (o) => done.push(o));
    return { stop, goLong, heard, done, r: FakeRecognition.last! };
  };
  /** A long message, with the microphone on. */
  const startLong = () => {
    const started = start();
    started.r.onaudiostart?.();
    started.goLong();
    return started;
  };

  it('is only offered where Chrome has a recogniser', () => {
    expect(canListen()).toBe(false);
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    expect(canListen()).toBe(true);
  });

  it('listens in the chosen language, shows the words as they come and saves them after a silence', () => {
    const { heard, done, r } = start('en-US');
    expect(r).toMatchObject({ lang: 'en-US', continuous: true, interimResults: true, started: true });
    r.hear('buy');
    r.hear('buy milk');
    expect(heard).toEqual(['buy', 'buy milk']);
    vi.advanceTimersByTime(SILENCE_MS - 1);
    expect(r.stopped).toBe(false);
    vi.advanceTimersByTime(1);
    expect(r.stopped).toBe(true);
    expect(done).toEqual([]);
    r.onend?.();
    r.onend?.(); // Chrome saying it twice must not save twice
    expect(done).toEqual([{ save: 'buy milk' }]);
  });

  it('a pause shorter than the silence does not end it', () => {
    const { done, r } = start();
    r.hear('ik wil Anouk vragen');
    vi.advanceTimersByTime(SILENCE_MS - 500);
    r.hear('ik wil Anouk vragen hoe het ging');
    vi.advanceTimersByTime(SILENCE_MS - 500);
    expect(r.stopped).toBe(false);
    expect(done).toEqual([]);
  });

  it('carries on in a new session when Chrome ends one by itself, and adds its words', () => {
    const { heard, done, r } = start();
    r.hear('Ik wil Anouk vragen hoe het ging.');
    r.onend?.(); // Android ends the session after a pause
    const next = FakeRecognition.last!;
    expect(next).not.toBe(r);
    expect(next).toMatchObject({ lang: 'nl-NL', started: true });
    next.hear('Daarna');
    next.hear('Daarna over het weekend.');
    expect(heard.at(-1)).toBe('Ik wil Anouk vragen hoe het ging. Daarna over het weekend.');
    expect(done).toEqual([]);
    vi.advanceTimersByTime(SILENCE_MS);
    expect(next.stopped).toBe(true);
    next.onend?.();
    expect(done).toEqual([{ save: 'Ik wil Anouk vragen hoe het ging. Daarna over het weekend.' }]);
  });

  it('stops by itself when nothing is said at all', () => {
    const { done, r } = start();
    vi.advanceTimersByTime(SILENCE_MS);
    expect(r.stopped).toBe(false); // the first word gets more time
    vi.advanceTimersByTime(8000 - SILENCE_MS);
    expect(r.stopped).toBe(true);
    r.onend?.();
    expect(done).toEqual([{ say: "Didn't catch that" }]);
  });

  it('a new session that Chrome refuses to start ends listening with what was heard', () => {
    const { done, r } = start();
    r.hear('melk');
    FakeRecognition.failStart = true;
    r.onend?.();
    expect(done).toEqual([{ keep: 'melk', say: 'Could not listen (already started)', warning: 'What was heard is in the box.' }]);
  });

  it('stopping by hand saves what was heard so far', () => {
    const { stop, done, r } = start();
    r.hear('melk');
    stop();
    expect(r.stopped).toBe(true);
    r.onend?.();
    expect(done).toEqual([{ save: 'melk' }]);
  });

  it('gives up waiting three seconds after a stop that Chrome never confirms', () => {
    const { stop, done, r } = start();
    r.hear('melk');
    stop();
    vi.advanceTimersByTime(2999);
    expect(done).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(r.aborted).toBe(true);
    expect(done).toEqual([{ save: 'melk' }]);
    r.onend?.(); // a late end changes nothing
    expect(done).toHaveLength(1);
  });

  it('reports an error once listening ends, without starting a new session', () => {
    const { done, r } = start();
    r.onerror?.({ error: 'not-allowed' });
    expect(done).toEqual([]);
    r.onend?.();
    expect(FakeRecognition.last).toBe(r);
    expect(done[0]?.say).toBe('Microphone blocked');
  });

  it('saves what was heard when Chrome gives up because the speaking stopped', () => {
    const { done, r } = start();
    r.hear('brood');
    r.onerror?.({ error: 'no-speech' });
    r.onend?.();
    expect(done).toEqual([{ save: 'brood' }]);
  });

  it('saves what was heard when the app is left: Chrome on Android then aborts by itself', () => {
    const { stop, done, r } = start();
    r.hear('een lang verhaal');
    stop(); // the app's own reaction to the page being hidden
    r.finish('aborted');
    expect(done).toEqual([{ save: 'een lang verhaal' }]);
  });

  it('keeps every sentence that Chrome 157 calls finished', () => {
    const { heard, done, stop, r } = start();
    r.say([], 'dat is');
    r.say([], 'dat is goed');
    r.say(['Dat is goed.']);
    r.say(['Dat is goed.'], 'dat is ook een goed');
    r.say(['Dat is goed.', 'Dat is ook een goed idee.']);
    expect(heard).toEqual(['dat is', 'dat is goed', 'Dat is goed.', 'Dat is goed. dat is ook een goed', 'Dat is goed. Dat is ook een goed idee.']);
    stop();
    r.finish();
    expect(done).toEqual([{ save: 'Dat is goed. Dat is ook een goed idee.' }]);
  });

  it('is not fooled by an older Chrome that marks words as unfinished only after the stop', () => {
    const { stop, done, r } = start();
    r.say(['bel']);
    r.say(['bel', 'bel de']);
    stop();
    r.say(['bel', 'bel de'], 'bel de tandarts');
    r.say(['bel', 'bel de', 'Bel de tandarts']);
    r.finish();
    expect(done).toEqual([{ save: 'Bel de tandarts' }]);
  });

  describe('a long message', () => {
    it('is not ended by a pause, only by the stop button', () => {
      const { stop, done, r } = startLong();
      r.say(['Ik zat te denken.']);
      vi.advanceTimersByTime(STUCK_MS - 1000);
      expect(r.stopped).toBe(false);
      r.say(['Ik zat te denken.'], 'over de app');
      vi.advanceTimersByTime(SILENCE_MS * 3);
      expect([r.stopped, done.length, FakeRecognition.made]).toEqual([false, 0, 1]);
      stop();
      expect(r.stopped).toBe(true);
      r.say(['Ik zat te denken.', 'Over de app.']);
      r.finish();
      expect(done).toEqual([{ save: 'Ik zat te denken. Over de app.' }]);
    });

    it('can be switched on at any moment while listening, before the first word or halfway', () => {
      const before = start();
      before.goLong();
      vi.advanceTimersByTime(20_000);
      expect(before.r.stopped).toBe(false);
      const halfway = start();
      halfway.r.say(['Nou.']);
      vi.advanceTimersByTime(SILENCE_MS - 1);
      halfway.goLong();
      vi.advanceTimersByTime(20_000);
      expect(halfway.r.stopped).toBe(false);
      expect(halfway.done).toEqual([]);
    });

    it('carries on when Chrome ends the session, also when it heard nothing', () => {
      const { stop, done, heard, r } = startLong();
      r.say(['Deel een.']);
      vi.advanceTimersByTime(5000);
      r.finish();
      const second = FakeRecognition.last!;
      expect(second).not.toBe(r);
      // Two sessions of silence in a row: he is thinking.
      vi.advanceTimersByTime(5000);
      second.finish('no-speech');
      vi.advanceTimersByTime(5000);
      FakeRecognition.last!.finish('no-speech');
      const fourth = FakeRecognition.last!;
      expect([FakeRecognition.made, fourth.started, done.length]).toEqual([4, true, 0]);
      fourth.say(['Deel twee.']);
      expect(heard.at(-1)).toBe('Deel een. Deel twee.');
      stop();
      fourth.finish();
      expect(done).toEqual([{ save: 'Deel een. Deel twee.' }]);
    });

    it('tries again when the connection drops or Chrome is busy, a little later each time', () => {
      const { done, heard, r } = startLong();
      r.say(['Voor de tunnel.'], 'en dan');
      vi.advanceTimersByTime(2000);
      r.finish('network');
      expect(FakeRecognition.made).toBe(1);
      vi.advanceTimersByTime(250);
      expect(FakeRecognition.made).toBe(2);
      FakeRecognition.last!.finish('not-allowed'); // what Chrome says when Android's recogniser is still busy
      vi.advanceTimersByTime(499);
      expect(FakeRecognition.made).toBe(2);
      vi.advanceTimersByTime(1);
      expect(FakeRecognition.made).toBe(3);
      FakeRecognition.last!.say(['Na de tunnel.']);
      expect(heard.at(-1)).toBe('Voor de tunnel. en dan Na de tunnel.');
      expect(done).toEqual([]);
    });

    it('gives up after half a minute without a connection, saves what was heard and says why', () => {
      const { done, r } = startLong();
      r.say(['Dit mag niet weg.']);
      let seconds = 0;
      for (; seconds < 120 && !done.length; seconds++) {
        if (FakeRecognition.last!.started && FakeRecognition.last!.onend) FakeRecognition.last!.finish('network');
        FakeRecognition.last!.onend = null;
        vi.advanceTimersByTime(1000);
      }
      expect(done).toEqual([{ save: 'Dit mag niet weg.', warning: 'Listening stopped: no connection.' }]);
      expect(seconds).toBeGreaterThan(20);
      expect(seconds).toBeLessThan(45);
    });

    it('says at once that the microphone is blocked, or that there is no connection to begin with', () => {
      for (const [error, say] of [['not-allowed', 'Microphone blocked'], ['network', 'Speaking needs a connection']] as const) {
        const { goLong, done, r } = start();
        goLong();
        r.finish(error);
        expect(done[0]?.say).toBe(say);
      }
    });

    it('starts a fresh session when Chrome falls silent, and ignores the old one', () => {
      const { done, heard, r } = startLong();
      r.say(['Deel een.'], 'half');
      vi.advanceTimersByTime(STUCK_MS);
      expect(r.aborted).toBe(true);
      vi.advanceTimersByTime(250);
      const fresh = FakeRecognition.last!;
      expect(fresh).not.toBe(r);
      r.say(['te laat']);
      r.finish('aborted');
      fresh.say(['Deel twee.']);
      expect(heard.at(-1)).toBe('Deel een. half Deel twee.');
      expect(FakeRecognition.made).toBe(2);
      expect(done).toEqual([]);
    });

    it('never has two sessions at once, also when one breaks off just before it would be replaced', () => {
      const { heard, r } = startLong();
      r.say(['Deel een.']);
      vi.advanceTimersByTime(STUCK_MS - 100);
      r.finish('network');
      vi.advanceTimersByTime(10_000);
      expect(FakeRecognition.made).toBe(2);
      expect(FakeRecognition.last!.aborted).toBe(false);
      FakeRecognition.last!.say(['Deel twee.']);
      expect(heard.at(-1)).toBe('Deel een. Deel twee.');
    });

    it('a forgotten one ends after five minutes without a word, and says so', () => {
      const { done, r } = startLong();
      r.say(['Nog iets.']);
      vi.advanceTimersByTime(LONG_SILENCE_MS - 1);
      expect(FakeRecognition.last!.stopped).toBe(false);
      vi.advanceTimersByTime(1);
      expect(FakeRecognition.last!.stopped).toBe(true);
      FakeRecognition.last!.finish();
      expect(done).toEqual([{ save: 'Nog iets.', warning: 'Stopped after 5 minutes without a word.' }]);
    });

    it('ends before it is too long for one item', () => {
      const { done, r } = startLong();
      r.say([`${'woord '.repeat(MAX_TEXT_LENGTH / 6 - 400)}`]);
      expect(r.stopped).toBe(false);
      const talk = 'woord '.repeat(MAX_TEXT_LENGTH / 6 - 300);
      r.say([talk]);
      expect(r.stopped).toBe(true);
      r.finish();
      expect(done[0]).toMatchObject({ save: talk.trim(), warning: 'This is as long as one message can be.' });
      expect(done[0]!.save!.length).toBeLessThan(MAX_TEXT_LENGTH);
    });

    it('stopping between two sessions saves at once', () => {
      const { stop, done, r } = startLong();
      r.say(['Klaar.']);
      vi.advanceTimersByTime(2000);
      r.finish('network');
      stop();
      expect(done).toEqual([{ save: 'Klaar.' }]);
      vi.advanceTimersByTime(60_000);
      expect([FakeRecognition.made, done.length]).toEqual([1, 1]);
    });

    it('is saved when the app is left, and says so when nothing was said', () => {
      const left = startLong();
      left.r.say(['Tot hier.']);
      left.stop();
      left.r.finish('aborted');
      expect(left.done).toEqual([{ save: 'Tot hier.' }]);
      const empty = startLong();
      empty.stop();
      empty.r.finish();
      expect(empty.done).toEqual([{ say: "Didn't catch that" }]);
    });
  });

  it('ends at once when Chrome refuses to start', () => {
    FakeRecognition.failStart = true;
    const { done } = start();
    expect(done).toEqual([{ say: 'Could not listen (already started)' }]);
  });

  it('ends at once without a recogniser', () => {
    const done: Outcome[] = [];
    listen('nl-NL', () => {}, (o) => done.push(o));
    expect(done).toEqual([{ say: 'Could not listen (not supported)' }]);
  });
});
