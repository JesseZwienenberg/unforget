// Speaking a capture with Chrome's built-in speech recognition (the Web Speech API). On
// Android Chrome hands the audio to Google's recogniser. It hears one language per
// recording, so the mic button listens in Dutch on a tap and in English on a long-press.
// It keeps listening through pauses, so a thought of a few sentences fits in one go, and
// stops after SILENCE_MS without new words (or when the stop button is tapped).

export type SpeechLang = 'nl-NL' | 'en-US';

/** Holding the mic at least this long (ms) listens in English instead of Dutch. */
export const HOLD_MS = 450;
/** This long (ms) without new words ends listening; before the first word it waits longer. */
export const SILENCE_MS = 4000;
const FIRST_WORD_MS = 8000;

type Results = ArrayLike<ArrayLike<{ transcript: string }>>;

/** The part of SpeechRecognition the app uses. Chrome still calls it webkitSpeechRecognition. */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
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
  const left = words(next);
  const a = words(part);
  const shared = a.filter((w) => {
    const i = left.indexOf(w);
    return i >= 0 && left.splice(i, 1);
  });
  return shared.length * 2 >= a.length;
}

/**
 * Everything heard in one listening session, in order. Chrome on Android repeats the whole
 * utterance so far in every result ("bel", "bel de", "bel de tandarts"), sometimes with
 * earlier words corrected; a result holding at least half of the previous one's words replaces it.
 * Other results are parts that follow each other, and are joined.
 */
export function heardText(results: Results): string {
  let done = '';
  let current = '';
  for (let i = 0; i < results.length; i++) {
    const part = (results[i]?.[0]?.transcript ?? '').trim();
    if (!part) continue;
    if (current && !revises(current, part)) done = join(done, current);
    current = part;
  }
  return join(done, current);
}

export interface Outcome {
  /** Save this as a capture right away. */
  save?: string;
  /** Put this back in the box: something was heard, but listening went wrong. */
  keep?: string;
  /** Tell the user (a toast), with a second line if there is one. */
  say?: string;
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

/**
 * Starts listening. `heard` gets the words so far while you speak; `done` gets the
 * outcome once, after SILENCE_MS without new words or when the returned stop is called.
 * When Chrome ends a session by itself (Android does after a pause), a new one starts and
 * its words are added: only silence or the stop button end listening.
 */
export function listen(lang: SpeechLang, heard: (text: string) => void, done: (result: Outcome) => void): () => void {
  const Recognition = recognition();
  let earlier = ''; // words of sessions that already ended
  let text = '';
  let error: string | null = null;
  let stopping = false;
  let ended = false;
  let r: Recognition | undefined;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    if (ended) return;
    ended = true;
    clearTimeout(quiet);
    done(outcome(text, error));
  };
  const stop = () => {
    if (ended || stopping) return;
    stopping = true;
    clearTimeout(quiet);
    r?.stop(); // ends with the words heard so far
    // If Chrome never says it has stopped, don't leave the button listening.
    setTimeout(() => {
      if (ended) return;
      r?.abort();
      end();
    }, 3000);
  };
  const wait = (ms: number) => {
    clearTimeout(quiet);
    quiet = setTimeout(stop, ms);
  };
  const session = () => {
    try {
      if (!Recognition) throw new Error('not supported');
      r = new Recognition();
      r.lang = lang;
      r.continuous = true; // also asks Android for dictation, which allows longer pauses
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onresult = (event) => {
        text = join(earlier, heardText(event.results));
        heard(text);
        wait(SILENCE_MS);
      };
      r.onerror = (event) => {
        error = event.error;
      };
      r.onend = () => {
        if (stopping || error) return end();
        earlier = text;
        session();
      };
      r.start();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      end();
    }
  };
  wait(FIRST_WORD_MS);
  session();
  return stop;
}
