// Is the on-screen keyboard up? Android has no event for it: the back gesture hides the
// keyboard but leaves the box focused, and then any tap brings the keyboard back. The page
// uses interactive-widget=resizes-content, so the view gets shorter while the keyboard is up:
// it counts as open when the view is clearly shorter than the tallest it has been at this
// width (rotating or split screen changes the width, so each width keeps its own tallest).
const KEYBOARD_MIN = 100; // px: phone keyboards are 150+ px tall, even in landscape

export class KeyboardWatch {
  private tallest = new Map<number, number>();

  /** Records the current size; call on every resize. */
  see(width: number, height: number): void {
    const key = Math.round(width);
    this.tallest.set(key, Math.max(this.tallest.get(key) ?? 0, height));
  }

  /** True while the view is clearly shorter than it has been at this width. */
  open(width: number, height: number): boolean {
    this.see(width, height);
    return height < (this.tallest.get(Math.round(width)) ?? height) - KEYBOARD_MIN;
  }
}
