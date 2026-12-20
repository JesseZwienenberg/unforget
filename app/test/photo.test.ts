import { describe, expect, it } from 'vitest';
import { cleanUrl } from '../src/lib/launch';
import { fitWithin, photoOutcome } from '../src/lib/photo';
import { parseSharedPhoto, photoKey, shareText } from '../src/lib/share-target';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const form = (fields: Record<string, unknown>) => ({ get: (name: string) => fields[name] ?? null });

describe('something shared as a form', () => {
  it('joins its text fields the way a shared link always was', () => {
    expect(shareText(form({ share_text: 'melk kopen' }))).toBe('melk kopen');
    expect(shareText(form({ share_title: 'Recept', share_text: 'Recept https://example.com/pasta' }))).toBe('Recept https://example.com/pasta');
    expect(shareText(form({ share_image: { name: 'IMG_2041.jpg' } }))).toBeNull();
    expect(shareText(form({}))).toBeNull();
  });

  it('keeps a photo under its id, inside the app', () => {
    expect(photoKey('https://x.github.io/unforget/', ID)).toBe(`https://x.github.io/unforget/shared-photo/${ID}`);
  });
});

describe('the app opened with a shared photo', () => {
  it('reads the photo’s id, and nothing else', () => {
    expect(parseSharedPhoto(`?shared_photo=${ID.toUpperCase()}`)).toBe(ID);
    expect(parseSharedPhoto('?shared_photo=../../x')).toBeNull();
    expect(parseSharedPhoto('?share_text=hi')).toBeNull();
  });

  it('takes the id out of the address', () => {
    expect(cleanUrl(`https://x.github.io/unforget/?shared_photo=${ID}`)).toBe('/unforget/');
  });
});

describe('making a photo smaller', () => {
  it('fits the long side within 1568 pixels, keeping its shape', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1568, height: 1176 });
    expect(fitWithin(1080, 2340)).toEqual({ width: 724, height: 1568 });
  });

  it('never makes a small photo larger', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('when the server says no', () => {
  it('keeps the photo for later, unless it can never be read', () => {
    expect(photoOutcome(503).kind).toBe('later');
    expect(photoOutcome(429)).toEqual({ kind: 'later', why: 'Today’s limit for Claude is reached. It is read tomorrow.' });
    expect(photoOutcome(401).kind).toBe('later');
    expect(photoOutcome(400).kind).toBe('failed');
    expect(photoOutcome(413).kind).toBe('failed');
    expect(photoOutcome(422).kind).toBe('failed');
  });
});
