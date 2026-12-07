import { describe, expect, it } from 'vitest';
import { addSample, dragAxis, dragOffset, neighbour, settleMs, settleStep, speed, type Sample } from '../src/lib/swipe';

const WIDTH = 412;

describe('dragAxis', () => {
  it('waits until the finger has moved a little', () => {
    expect(dragAxis(0, 0)).toBe(null);
    expect(dragAxis(-6, 5)).toBe(null);
  });
  it('a mostly sideways start is a swipe, a mostly vertical one a scroll', () => {
    expect(dragAxis(-12, 3)).toBe('x');
    expect(dragAxis(14, -10)).toBe('x');
    expect(dragAxis(3, 12)).toBe('y');
    expect(dragAxis(-10, -11)).toBe('y');
    expect(dragAxis(10, 10)).toBe('y'); // a tie is a scroll, as in Chrome
  });
});

describe('dragOffset', () => {
  it('follows the finger when there is a tab on that side', () => {
    expect(dragOffset(-150, true, true, WIDTH)).toBe(-150);
    expect(dragOffset(90, true, false, WIDTH)).toBe(90);
  });
  it('gives only a little past the first and last tab', () => {
    expect(dragOffset(100, false, true, WIDTH)).toBe(20);
    expect(dragOffset(-100, true, false, WIDTH)).toBe(-20);
  });
  it('never moves more than one screen', () => {
    expect(dragOffset(-900, true, true, WIDTH)).toBe(-WIDTH);
  });
});

describe('settleStep', () => {
  it('a slow drag goes over once the next tab fills 40% of the screen', () => {
    expect(settleStep(-170, 0, WIDTH)).toBe(1);
    expect(settleStep(170, 0.1, WIDTH)).toBe(-1);
    expect(settleStep(-150, 0, WIDTH)).toBe(0);
    expect(settleStep(120, -0.1, WIDTH)).toBe(0);
  });
  it('a flick goes over after a short move', () => {
    expect(settleStep(-40, -0.8, WIDTH)).toBe(1);
    expect(settleStep(60, 0.5, WIDTH)).toBe(-1);
  });
  it('a twitch during a tap does nothing', () => {
    expect(settleStep(-10, -1.2, WIDTH)).toBe(0);
  });
  it('flicking back undoes a long drag', () => {
    expect(settleStep(-300, 0.6, WIDTH)).toBe(0);
    expect(settleStep(250, -0.9, WIDTH)).toBe(0);
  });
});

describe('speed', () => {
  const track = (points: [number, number][]) => {
    const samples: Sample[] = [];
    for (const [t, x] of points) addSample(samples, t, x);
    return samples;
  };
  it('measures the last 100 ms of the movement', () => {
    const samples = track([
      [0, 300],
      [16, 296],
      [200, 250],
      [216, 230],
      [232, 210],
      [248, 190],
    ]);
    expect(speed(samples, 248)).toBeCloseTo(-60 / 48);
  });
  it('is zero when the finger stood still before letting go', () => {
    const samples = track([
      [0, 300],
      [16, 200],
      [32, 150],
    ]);
    expect(speed(samples, 400)).toBe(0);
  });
  it('is zero for a single sample', () => {
    expect(speed(track([[10, 100]]), 10)).toBe(0);
  });
});

describe('settleMs', () => {
  it('a longer way takes a little longer, within bounds', () => {
    expect(settleMs(0)).toBe(140);
    expect(settleMs(-200)).toBe(190);
    expect(settleMs(412)).toBe(300);
  });
});

describe('neighbour', () => {
  const tabs = ['today', 'work', 'personal', 'groceries'] as const;
  it('moves one tab and stops at the ends', () => {
    expect(neighbour(tabs, 'today', 1)).toBe('work');
    expect(neighbour(tabs, 'work', -1)).toBe('today');
    expect(neighbour(tabs, 'today', -1)).toBe('today');
    expect(neighbour(tabs, 'groceries', 1)).toBe('groceries');
    expect(neighbour(tabs, 'personal', 0)).toBe('personal');
  });
});
