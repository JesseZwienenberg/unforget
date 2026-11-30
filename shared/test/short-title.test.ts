import { describe, expect, it } from 'vitest';
import { createCapture } from '../src/capture';
import { DEFAULT_SETTINGS } from '../src/settings';
import { parseSyncRequest } from '../src/validate';

const T1 = '2026-11-30T15:00:00.000Z';
const now = new Date('2026-11-30T15:05:00.000Z');
let n = 0;
const thought = () => ({
  ...createCapture('t Annika: iets', 'typed', new Date(T1), DEFAULT_SETTINGS, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, []).item,
});
const parsed = (patch: Record<string, unknown>) => parseSyncRequest({ items: [{ ...thought(), ...patch }] }, now);

describe('a short title typed by hand, as the server receives it', () => {
  it('is tidied, and an empty one is none', () => {
    const r = parseSyncRequest({ items: [{ ...thought(), shortTitle: '  Lissabon \n plan ' }, { ...thought(), shortTitle: '   ' }, { ...thought(), shortTitle: null }] }, now);
    expect(r.ok && r.value.items.map((i) => i.shortTitle)).toEqual(['Lissabon plan', null, null]);
  });

  it('stays absent when an older app sends none, so the server keeps what it has', () => {
    const r = parsed({});
    expect(r.ok && 'shortTitle' in r.value.items[0]!).toBe(false);
  });

  it('is cut at 60 characters, and refused when it is not text or absurdly long', () => {
    const r = parsed({ shortTitle: 'x'.repeat(80) });
    expect(r.ok && r.value.items[0]!.shortTitle).toBe('x'.repeat(60));
    expect(parsed({ shortTitle: 42 }).ok).toBe(false);
    expect(parsed({ shortTitle: 'x'.repeat(121) }).ok).toBe(false);
  });
});
