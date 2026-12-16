// Tapping an item in a list: one tap opens it, two quick taps star it (or take the star off).
// The first tap waits a moment to see whether a second one follows.
import type { Item } from '$shared/types';
import { app } from './app.svelte';
import { DONE, feel } from './feel';

const DOUBLE_TAP_MS = 250;

/** The tap handler of one row or tile. `item` is read when it is needed, so it is never stale. */
export function itemTap(item: () => Item): () => void {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (waiting) {
      clearTimeout(waiting);
      waiting = undefined;
      feel(DONE);
      void app.setStarred(item().id, !item().starred);
      return;
    }
    waiting = setTimeout(() => {
      waiting = undefined;
      app.open(item());
    }, DOUBLE_TAP_MS);
  };
}
