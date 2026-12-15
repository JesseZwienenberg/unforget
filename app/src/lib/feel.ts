// Small vibrations that say what happened without looking at the screen.
// Android decides whether the phone really moves (silent mode, "vibration off"); where
// vibration is not available nothing happens.

/** One soft tick: saved. */
export const SAVED = 12;
/** Two ticks: saved, and a time was understood (a reminder is set). */
export const SAVED_WITH_TIME = [12, 70, 12];
/** A short tick for ticking a row off. */
export const DONE = 10;
/** Long buzzes nobody misses: a long message stopped listening by itself, while you may still be talking. */
export const CUT_OFF = [250, 120, 250, 120, 250];

export function feel(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // never let a vibration break a capture
  }
}

/** True when Android is set to remove animations: the app then skips its own. */
export const stillMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
