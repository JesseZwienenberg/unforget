// Speaking a capture with Chrome's built-in speech recognition (the Web Speech API). On
// Android Chrome hands the audio to Google's recogniser. It hears one language per
// recording, so the mic button listens in Dutch on a tap and in English on a long-press.
// It keeps listening through pauses, so a thought of a few sentences fits in one go, and
// stops after SILENCE_MS without new words (or when the stop button is tapped).
// A long message (the Long button) has other rules: only the stop button ends it, however
// long the pauses are, and it carries on when Chrome ends a session, hangs or has no connection
// for a moment.
import { MAX_TEXT_LENGTH } from '$shared/types';

export type SpeechLang = 'nl-NL' | 'en-US';

/** Holding the mic at least this long (ms) listens in English instead of Dutch. */
export const HOLD_MS = 450;
/** This long (ms) without new words ends listening; before the first word it waits longer. */
export const SILENCE_MS = 4000;
const FIRST_WORD_MS = 8000;
/** A long message ends by itself only after this long (ms) without a word: a forgotten recording. */
export const LONG_SILENCE_MS = 5 * 60_000;
/** Long: nothing from Chrome for this long (ms) starts a fresh session. Its recogniser can be gone without a word. */
export const STUCK_MS = 30_000;
/** Long: sessions in a row that may break off, with growing pauses between them: about half a minute. */
const MAX_FAILURES = 10;

type Timer = ReturnType<typeof setTimeout> | undefined;
/** `isFinal` false: these words may still change. */
type Results = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;

/** The part of SpeechRecognition the app uses. Chrome still calls it webkitSpeechRecognition. */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onaudiostart: (() => void) | null;
  onresult: ((event: { results: Results }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognition(): (new () => Recognition) | undefined {
  const w = globalThis as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const canListen = (): boolean => !!recognition();

const join = (a: string, b: string) => (a && b ? `${a} ${b}` : a || b);
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/);

/** Is `next` a new version of `part`? It is when it holds at least half of part's words. */
function revises(part: string, next: string): boolean {
  if (next.startsWith(part)) return true; // nearly always, and it saves splitting a long text over and over
  const left = words(next);
  const a = words(part);
  const shared = a.filter((w) => {
    const i = left.indexOf(w);
    return i >= 0 && left.splice(i, 1);
  });
  return shared.length * 2 >= a.length;
}

/**
 * Everything heard in one listening session, in order.
 *
 * Chrome on Android up to 156 repeats the whole utterance so far in every result ("bel", "bel
 * de", "bel de tandarts"), sometimes with earlier words corrected; a result holding at least
 * half of the previous one's words replaces it. Other results follow each other, and are joined.
 *
 * Chrome 157 and later (and Chrome on a laptop) sends finished sentences, plus the one being
 * said. With `sentences` each of them is kept, also one that looks like the one before it.
 */
export function heardText(results: Results, sentences = false): string {
  let done = '';
  let current = '';
  for (let i = 0; i < results.length; i++) {
    const part = (results[i]?.[0]?.transcript ?? '').trim();
    if (!part) continue;
    if (current && (sentences || !revises(current, part))) done = join(done, current);
    current = part;
  }
  return join(done, current);
}

/** "High rocks" is how the recogniser writes Hyrox, in Dutch and in English. Jesse always means Hyrox. */
export const hyrox = (text: string): string => text.replace(/(?<![\p{L}\p{N}])(?:high|hy)[\s-]*(?:rocks|rox)(?![\p{L}\p{N}])/giu, 'Hyrox');

export interface Outcome {
  /** Save this as a capture right away. */
  save?: string;
  /** Put this back in the box: something was heard, but listening went wrong. */
  keep?: string;
  /** Tell the user (a toast), with a second line if there is one. */
  say?: string;
  /** With `save`: why a long message ended without the stop button. */
  warning?: string;
}

// Chrome's error codes worth explaining; anything else is shown as it is.
const PROBLEMS: Record<string, [string, string?]> = {
  'not-allowed': ['Microphone blocked', "Allow it in Chrome's site settings for this app."],
  'audio-capture': ['No microphone available'],
  network: ['Speaking needs a connection', 'Typing works offline.'],
};

/** What to do once listening has ended, given what was heard and Chrome's error, if any. */
export function outcome(heard: string, error: string | null): Outcome {
  const text = heard.trim();
  // No error, or only "no more speech": what was heard is the capture.
  if (!error || error === 'no-speech') return text ? { save: text } : { say: "Didn't catch that" };
  if (error === 'aborted') return text ? { keep: text } : {};
  const [say, fix] = PROBLEMS[error === 'service-not-allowed' ? 'not-allowed' : error] ?? [`Could not listen (${error})`];
  return text ? { keep: text, say, warning: 'What was heard is in the box.' } : { say, warning: fix };
}

export interface Listening {
  /** Ends listening; what was heard is saved. */
  stop: () => void;
  /** Makes it a long message: from now on only stop ends it. */
  goLong: () => void;
}

/**
 * Starts listening. `heard` gets the words so far while you speak; `done` gets the
 * outcome once, after SILENCE_MS without new words or when stop is called.
 * When Chrome ends a session by itself (Android does after a pause), a new one starts and
 * its words are added: only silence or the stop button end listening, and for a long message
 * only the stop button.
 */
export function listen(lang: SpeechLang, heard: (text: string) => void, done: (result: Outcome) => void): Listening {
  const Recognition = recognition();
  let earlier = ''; // words of sessions that already ended
  let text = '';
  let error: string | null = null;
  let sentences = false; // this Chrome tells finished sentences from words that may still change
  let long = false;
  let cut: string | undefined; // why a long message ended by itself
  let worked = false; // the microphone has been on: a later error is a hiccup, not a blocked microphone
  let failures = 0; // sessions in a row that broke off
  let startedAt = 0;
  let running = false;
  let stopping = false;
  let ended = false;
  let r: Recognition | undefined;
  let quiet: Timer;
  let stuck: Timer;
  let retry: Timer;

  const clear = () => {
    for (const timer of [quiet, stuck, retry]) clearTimeout(timer);
  };
  const end = () => {
    if (ended) return;
    ended = true;
    clear();
    const said = text.trim();
    // A long message is saved whatever went wrong: it is too much to leave in the box.
    done(long && said ? { save: said, warning: cut } : outcome(text, error));
  };
  const stop = () => {
    if (ended || stopping) return;
    stopping = true;
    clear();
    if (!running) return end(); // between two sessions: no more words to wait for
    r?.stop(); // ends with the words heard so far
    // If Chrome never says it has stopped, don't leave the button listening.
    setTimeout(() => {
      if (ended) return;
      r?.abort();
      end();
    }, 3000);
  };
  const stopBecause = (why: string) => {
    cut = why;
    stop();
  };
  /** Ends listening unless a word comes first: after `ms`, or for a long message after minutes. */
  const wait = (ms: number) => {
    clearTimeout(quiet);
    quiet = long ? setTimeout(() => stopBecause('Stopped after 5 minutes without a word.'), LONG_SILENCE_MS) : setTimeout(stop, ms);
  };
  /** Long: Chrome gave a sign of life. Without one for a while, a fresh session takes over. */
  const alive = () => {
    clearTimeout(stuck);
    if (!long) return;
    stuck = setTimeout(() => {
      const old = r!;
      old.onaudiostart = old.onresult = old.onerror = old.onend = null;
      old.abort();
      running = false;
      earlier = text;
      retry = setTimeout(session, 250);
    }, STUCK_MS);
  };
  /** Long: the session is over. Starts the next one, more slowly when they keep breaking off. */
  const again = () => {
    clearTimeout(stuck); // it watched the session that just ended
    const broke = error !== null && error !== 'no-speech';
    if (broke && !worked) return end(); // a blocked microphone, or no connection to begin with
    failures = broke || Date.now() - startedAt < 1000 ? failures + 1 : 0;
    if (failures > MAX_FAILURES) {
      cut = error === 'network' ? 'Listening stopped: no connection.' : `Listening stopped: Chrome gave up${error ? ` (${error})` : ''}.`;
      return end();
    }
    error = null;
    earlier = text;
    if (failures) retry = setTimeout(session, Math.min(250 * 2 ** (failures - 1), 4000));
    else session();
  };
  const session = () => {
    startedAt = Date.now();
    try {
      if (!Recognition) throw new Error('not supported');
      r = new Recognition();
      r.lang = lang;
      r.continuous = true; // also asks Android for dictation, which allows longer pauses
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onaudiostart = () => {
        worked = true;
        alive();
      };
      r.onresult = ({ results }) => {
        worked = true;
        failures = 0;
        // After a stop an older Chrome marks words as unfinished too, so that says nothing.
        if (!stopping && results[results.length - 1]?.isFinal === false) sentences = true;
        text = hyrox(join(earlier, heardText(results, sentences)));
        heard(text);
        if (stopping) return;
        wait(SILENCE_MS);
        alive();
        // Leaves room for the words that still come in after the stop.
        if (text.length > MAX_TEXT_LENGTH - 2000) stopBecause('This is as long as one message can be.');
      };
      r.onerror = (event) => {
        // Chrome on Android aborts when the app is left or the screen goes off. The app stops
        // listening then as well, and what was heard is saved like after any other stop.
        if (!stopping || event.error !== 'aborted') error = event.error;
      };
      r.onend = () => {
        running = false;
        if (stopping) return end();
        if (long) return again();
        if (error) return end();
        earlier = text;
        session();
      };
      running = true;
      r.start();
      alive();
    } catch (err) {
      running = false;
      error = err instanceof Error ? err.message : String(err);
      if (long) again();
      else end();
    }
  };
  wait(FIRST_WORD_MS);
  session();
  return {
    stop,
    goLong: () => {
      if (long || stopping || ended) return;
      long = true;
      wait(SILENCE_MS);
      alive();
    },
  };
}
