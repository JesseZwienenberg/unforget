// The Android back gesture. Each layer the app has open (search) gets one history entry,
// so back closes the top layer instead of leaving the app. Sheets are native dialogs and
// close on back by themselves; the keyboard closes before any of this sees a back.

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  go(delta: number): void;
}

const depthOf = (state: unknown): number => {
  const d = (state as { unforgetDepth?: unknown } | null)?.unforgetDepth;
  return typeof d === 'number' && Number.isInteger(d) && d > 0 ? d : 0;
};

export class BackStack {
  /** Traversals we started ourselves; their popstate is not a back gesture. */
  private own = 0;

  constructor(private readonly history: HistoryLike) {}

  /** How many layers the current history entry stands for. */
  get depth(): number {
    return depthOf(this.history.state);
  }

  /**
   * After a tap opened or closed layers: adds or removes history entries until there is one
   * per open layer. Adding needs the tap (a user activation), or Chrome may skip the entry.
   */
  follow(layers: number): void {
    const have = this.depth;
    for (let d = have + 1; d <= layers; d++) this.history.pushState({ unforgetDepth: d }, '');
    if (layers < have) {
      this.own++;
      this.history.go(layers - have);
    }
  }

  /**
   * Call on popstate. Returns how many layers should stay open after a back gesture, or null
   * when the traversal was our own (from `follow`) and the app should only re-check.
   */
  popped(): number | null {
    if (this.own > 0) {
      this.own--;
      return null;
    }
    return this.depth;
  }
}
