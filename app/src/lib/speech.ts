// Speaking a capture with Chrome's built-in speech recognition (the Web Speech API). On
// Android Chrome hands the audio to Google's recogniser. It hears one language per
// recording, so the mic button listens in Dutch on a tap and in English on a long-press.

export type SpeechLang = 'nl-NL' | 'en-US';

/** Holding the mic at least this long (ms) listens in English instead of Dutch. */
export const HOLD_MS = 450;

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

/**
 * Everything heard so far, final parts and the part still being recognised, in order.
 * Chrome on Android sometimes repeats the earlier words at the start of a later part;
 * such a part replaces what came before instead of being added to it.
 */
export function heardText(results: Results): string {
  let text = '';
  for (let i = 0; i < results.length; i++) {
    const part = (results[i]?.[0]?.transcript ?? '').trim();
    if (!part) continue;
    text = text && !part.toLowerCase().startsWith(text.toLowerCase()) ? `${text} ${part}` : part;
  }
  return text;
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
 * outcome once, when Chrome stops (after a pause, or when the returned stop is called).
 */
export function listen(lang: SpeechLang, heard: (text: string) => void, done: (result: Outcome) => void): () => void {
  const Recognition = recognition();
  let text = '';
  let error: string | null = null;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    done(outcome(text, error));
  };
  if (!Recognition) {
    error = 'not supported';
    end();
    return () => {};
  }
  const r = new Recognition();
  r.lang = lang;
  r.continuous = false; // Chrome stops by itself after a pause
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.onresult = (event) => {
    text = heardText(event.results);
    heard(text);
  };
  r.onerror = (event) => {
    error = event.error;
  };
  r.onend = end;
  try {
    r.start();
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    end();
  }
  return () => {
    if (ended) return;
    r.stop(); // ends with the words heard so far
    // If Chrome never says it has stopped, don't leave the button listening.
    setTimeout(() => {
      if (ended) return;
      r.abort();
      end();
    }, 3000);
  };
}
