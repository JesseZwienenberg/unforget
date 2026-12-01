import { describe, expect, it } from 'vitest';
import { KeyboardWatch } from '../src/lib/keyboard';

describe('KeyboardWatch', () => {
  it('sees the keyboard while the view is clearly shorter than its tallest', () => {
    const k = new KeyboardWatch();
    k.see(384, 780);
    expect(k.open(384, 780)).toBe(false);
    expect(k.open(384, 470)).toBe(true); // keyboard up
    expect(k.open(384, 780)).toBe(false); // closed with the back gesture
  });

  it('ignores small changes, such as the gesture bar', () => {
    const k = new KeyboardWatch();
    k.see(384, 780);
    expect(k.open(384, 740)).toBe(false);
  });

  it('keeps a tallest per width, so rotating does not look like a keyboard', () => {
    const k = new KeyboardWatch();
    k.see(384, 780);
    expect(k.open(832, 360)).toBe(false); // landscape, keyboard closed
    expect(k.open(832, 190)).toBe(true); // landscape, keyboard up
    expect(k.open(384, 470)).toBe(true); // back to portrait, keyboard up
  });

  it('counts a size it has never seen as closed', () => {
    expect(new KeyboardWatch().open(384, 470)).toBe(false);
  });
});
