// Sideways swipe between tabs. The page follows the finger, with the next tab coming
// into view beside it; on release it settles on one of the two.

/** How far the finger moves before the gesture is either a swipe or a scroll (px). */
const SLOP = 10;
/** Release speed that counts as a flick (px per ms): goes over even after a short move. */
const FLICK_SPEED = 0.3;
/** A flick must still travel this far (px), so a twitch during a tap does nothing. */
const FLICK_DISTANCE = 24;
/** Without a flick, the next tab wins once it fills this share of the screen. */
const HALFWAY = 0.4;
/** Pulling past the first or last tab moves the page this much of the finger's distance. */
const EDGE_PULL = 0.2;
/** Velocity is measured over the last part of the movement (ms). */
const VELOCITY_WINDOW = 100;

/**
 * Decides once, as the finger leaves the slop circle: 'x' = a swipe (it is ours),
 * 'y' = a scroll (the browser's). Null while still inside the circle. Same rule as
 * Chrome's for `touch-action: pan-y`, so the two agree on who handles the gesture.
 */
export function dragAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

/** Where the page is drawn for a finger `dx` px sideways from where the swipe was picked up. */
export function dragOffset(dx: number, hasLeft: boolean, hasRight: boolean, width: number): number {
  const edge = (dx > 0 && !hasLeft) || (dx < 0 && !hasRight);
  const offset = edge ? dx * EDGE_PULL : dx;
  return Math.max(-width, Math.min(width, offset));
}

/**
 * Which way the page settles on release: 1 = the tab on the right, -1 = the tab on the
 * left, 0 = back. `dx` is the page's offset, `speed` the finger's speed in px/ms.
 */
export function settleStep(dx: number, speed: number, width: number): -1 | 0 | 1 {
  const toward = dx < 0 ? 1 : -1;
  if (Math.abs(speed) >= FLICK_SPEED) {
    // A flick decides by its direction: flicking back undoes a long drag.
    return Math.sign(speed) === Math.sign(dx) && Math.abs(dx) >= FLICK_DISTANCE ? toward : 0;
  }
  return Math.abs(dx) >= width * HALFWAY ? toward : 0;
}

export type Sample = { t: number; x: number };

/** Keeps the samples needed for `speed`; call on every move. */
export function addSample(samples: Sample[], t: number, x: number): void {
  samples.push({ t, x });
  while (samples.length > 2 && samples[0]!.t < t - VELOCITY_WINDOW) samples.shift();
}

/** The finger's sideways speed at `now` in px/ms (0 if it stood still at the end). */
export function speed(samples: readonly Sample[], now: number): number {
  const recent = samples.filter((s) => s.t >= now - VELOCITY_WINDOW);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  return last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
}

/** How long the page takes to settle over the distance still to go (ms). */
export function settleMs(distance: number): number {
  return Math.round(Math.min(300, Math.max(140, 80 + Math.abs(distance) * 0.55)));
}

/** The tab reached by a step; stops at both ends rather than wrapping around. */
export function neighbour<T>(tabs: readonly T[], current: T, step: -1 | 0 | 1): T {
  const index = tabs.indexOf(current) + step;
  return tabs[Math.min(tabs.length - 1, Math.max(0, index))] ?? current;
}
