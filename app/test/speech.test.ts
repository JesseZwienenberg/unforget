import { afterEach, describe, expect, it, vi } from 'vitest';
import { SILENCE_MS, canListen, heardText, listen, outcome, type Outcome } from '../src/lib/speech';

/** Results as Chrome hands them over: a list of parts, each with its best guess first. */
const results = (...parts: string[]) => parts.map((transcript) => [{ transcript }]);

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

  it('joins sentences that follow each other', () => {
    expect(heardText(results('Ik wil Annika vragen hoe het ging.', 'Daarna over het weekend praten.'))).toBe(
      'Ik wil Annika vragen hoe het ging. Daarna over het weekend praten.',
    );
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
    expect(outcome('bel Annika', 'network')).toEqual({ keep: 'bel Annika', say: 'Speaking needs a connection', warning: 'What was heard is in the box.' });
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
  lang = '';
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  started = false;
  stopped = false;
  aborted = false;
  onresult: ((event: { results: ReturnType<typeof results> }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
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
}

describe('listen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeRecognition.last = null;
    FakeRecognition.failStart = false;
  });

  const start = (lang: 'nl-NL' | 'en-US' = 'nl-NL') => {
    vi.useFakeTimers();
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    const heard: string[] = [];
    const done: Outcome[] = [];
    const stop = listen(lang, (t) => heard.push(t), (o) => done.push(o));
    return { stop, heard, done, r: FakeRecognition.last! };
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
    r.hear('ik wil Annika vragen');
    vi.advanceTimersByTime(SILENCE_MS - 500);
    r.hear('ik wil Annika vragen hoe het ging');
    vi.advanceTimersByTime(SILENCE_MS - 500);
    expect(r.stopped).toBe(false);
    expect(done).toEqual([]);
  });

  it('carries on in a new session when Chrome ends one by itself, and adds its words', () => {
    const { heard, done, r } = start();
    r.hear('Ik wil Annika vragen hoe het ging.');
    r.onend?.(); // Android ends the session after a pause
    const next = FakeRecognition.last!;
    expect(next).not.toBe(r);
    expect(next).toMatchObject({ lang: 'nl-NL', started: true });
    next.hear('Daarna');
    next.hear('Daarna over het weekend.');
    expect(heard.at(-1)).toBe('Ik wil Annika vragen hoe het ging. Daarna over het weekend.');
    expect(done).toEqual([]);
    vi.advanceTimersByTime(SILENCE_MS);
    expect(next.stopped).toBe(true);
    next.onend?.();
    expect(done).toEqual([{ save: 'Ik wil Annika vragen hoe het ging. Daarna over het weekend.' }]);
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
