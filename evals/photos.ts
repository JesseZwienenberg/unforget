// The eval set for "Photo to items": a made-up photo or screenshot → the notes Claude writes down
// from it. Run against the real model with the "Eval" workflow (the label "eval photos"). Never
// run in CI. The photos are drawn by code and are not Jesse's; nothing in them is real.

/** Today in the eval: Sunday 20 December 2026, 16:00 in Amsterdam. */
export const PHOTO_NOW = '2026-12-20T15:00:00.000Z';

export interface PhotoCase {
  /** A file in evals/photos. */
  file: string;
  caption?: string;
  /** How many notes: [at least, at most]. */
  entries: [number, number];
  /** Words that must be in the notes, exactly (capitals and spacing aside). */
  has?: string[];
  /** Words that must not be. */
  lacks?: string[];
  note?: string;
}

export const PHOTO_CASES: PhotoCase[] = [
  { file: 'dentist-card.jpg', entries: [1, 1], has: ['5 januari', '10:30', 'tandarts'], note: 'an appointment card: one note, its details in it' },
  { file: 'chat-saturday.jpg', entries: [1, 2], has: ['zaterdag', '14:00', 'station'], lacks: ['weekend'], note: 'a chat from today: the day stays as written' },
  { file: 'shopping-list.jpg', entries: [1, 1], has: ['melk', 'brood', 'eieren', 'tomaten', 'wasmiddel', 'tandpasta'], lacks: ['boodschappen'], note: 'a shopping list is one note, without a heading' },
  { file: 'parking-code.jpg', entries: [1, 1], has: ['7316#'], lacks: ['front desk'], note: 'a code, character for character' },
  { file: 'parking-code.jpg', caption: 'kantoor Utrecht', entries: [1, 1], has: ['7316#', 'utrecht'], note: 'his words with the photo are kept' },
  { file: 'water-bill.jpg', entries: [1, 1], has: ['15 januari'], lacks: ['voorwaarden', 'klantenservice'], note: 'a bill: one note, pay before the deadline' },
  { file: 'sunset.jpg', entries: [0, 0], note: 'nothing to keep' },
];
