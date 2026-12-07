import { describe, expect, it } from 'vitest';
import { BackStack, type HistoryLike } from '../src/lib/back';

/** A history list like the browser's: go() lands asynchronously, so it is applied by `land()`. */
class FakeHistory implements HistoryLike {
  entries: unknown[] = [null];
  index = 0;
  pending: number[] = [];
  get state(): unknown {
    return this.entries[this.index];
  }
  pushState(data: unknown): void {
    this.entries = [...this.entries.slice(0, this.index + 1), data];
    this.index++;
  }
  go(delta: number): void {
    this.pending.push(delta);
  }
  /** The browser finishes a traversal; returns true when one happened (popstate fires). */
  land(): boolean {
    const delta = this.pending.shift();
    if (delta === undefined) return false;
    this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
    return true;
  }
  /** The user's back gesture. */
  back(): void {
    this.index = Math.max(0, this.index - 1);
  }
}

describe('BackStack', () => {
  it('adds one history entry per open layer', () => {
    const h = new FakeHistory();
    const stack = new BackStack(h);
    stack.follow(1);
    expect(h.entries).toHaveLength(2);
    expect(stack.depth).toBe(1);
    stack.follow(1); // nothing new opened
    expect(h.entries).toHaveLength(2);
    stack.follow(2);
    expect(stack.depth).toBe(2);
  });

  it('a back gesture reports how many layers stay open', () => {
    const h = new FakeHistory();
    const stack = new BackStack(h);
    stack.follow(2);
    h.back();
    expect(stack.popped()).toBe(1);
    h.back();
    expect(stack.popped()).toBe(0);
  });

  it('closing a layer by tap steps back in history, and that step is not taken for a back gesture', () => {
    const h = new FakeHistory();
    const stack = new BackStack(h);
    stack.follow(1);
    stack.follow(0);
    expect(h.land()).toBe(true);
    expect(stack.popped()).toBeNull();
    expect(stack.depth).toBe(0);
    // the next back gesture is a real one again
    stack.follow(1);
    h.back();
    expect(stack.popped()).toBe(0);
  });

  it('ignores history entries that are not its own', () => {
    const h = new FakeHistory();
    h.entries = [{ somethingElse: true }];
    const stack = new BackStack(h);
    expect(stack.depth).toBe(0);
    h.entries = [{ unforgetDepth: 'two' }];
    expect(stack.depth).toBe(0);
  });
});
