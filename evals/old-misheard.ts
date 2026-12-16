// Spoken captures: speech recognition sometimes writes a word that sounds like the
// right one but makes no sense in the sentence ("de vaas ophangen" for "de was
// ophangen"). For a spoken capture the sorter's answer starts with `misheard`: each word
// that makes the sentence odd, with the word that sounds alike and fits. Asked to write
// the whole sentence again instead, the model mostly copied it unchanged (eval, 4 Dec).
// Code applies the swaps to the capture only when they are few, alike and not names;
// that text is what the capture is filed from, so a thought keeps the words put right.

/** Goes into the sorter's message for a spoken capture only. */
export const SPOKEN_NOTE =
  'Spoken: Jesse said this capture out loud, and speech recognition sometimes writes a word that sounds like the one he said but makes the sentence odd: "de vaas ophangen" (a vase is not hung out; "de was ophangen" is), "call the plumper about the leak" (meant: plumber), "een afspraak bij de kapsel maken" (meant: kapper). Check every word: could it really be meant here? List each word that makes the sentence odd in `misheard`, with the word that sounds alike and makes it ordinary, and use that word in the titles, also a thought\'s. Names, places and words that fit, even unusual ones, are not misheard.';

/** The extra field in the spoken request; it comes first, so the model checks the words before filing. */
export const MISHEARD_FIELD = {
  type: 'array',
  description: 'Each word speech recognition misheard: heard = the word as written, meant = the word that sounds alike and fits. Empty when every word fits.',
  items: {
    type: 'object',
    properties: { heard: { type: 'string' }, meant: { type: 'string' } },
    required: ['heard', 'meant'],
  },
} as const;

/** A word without the punctuation around it, in lower case. */
const core = (token: string): string => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** A misheard word sounds like the right one, so the two are spelled alike too. */
const alike = (heard: string, meant: string): boolean => distance(heard, meant) <= Math.max(2, Math.floor(Math.max(heard.length, meant.length) / 2));

/**
 * `text` with the words the model swapped put right, keeping everything else of `text`
 * (spacing, punctuation, capitals) as it was. Null when the model did more than swap a
 * few single words for similar ones, or swapped nothing.
 */
export function withMisheardFixed(text: string, modelTitle: string): string | null {
  const heard = [...text.matchAll(/\S+/g)].filter((m) => core(m[0]));
  const meant = modelTitle.split(/\s+/).filter((t) => core(t));
  if (!heard.length || heard.length !== meant.length) return null;

  const swaps: { at: number; length: number; word: string; name: boolean }[] = [];
  heard.forEach((m, i) => {
    const was = core(m[0]);
    const now = core(meant[i]!);
    if (was === now) return;
    const start = m.index! + m[0].search(/[\p{L}\p{N}]/u);
    // A capital may mark a name (speech recognition writes them that way), also at the start
    // of a sentence: never swapped. Missing a fix is better than changing a name.
    const name = /^\p{Lu}/u.test(text.slice(start));
    swaps.push({ at: start, length: was.length, word: now, name });
  });
  // At most one word in five, and never more than three: a fix, not a rewrite.
  const allowed = Math.min(3, Math.max(1, Math.floor(heard.length / 5)));
  if (!swaps.length || swaps.length > allowed || swaps.some((s) => s.name)) return null;
  if (!swaps.every((s) => /^[\p{L}\p{N}'-]+$/u.test(s.word) && alike(text.slice(s.at, s.at + s.length).toLowerCase(), s.word))) return null;

  // Back to front, so the positions of the words still to swap stay right.
  let out = text;
  for (const s of swaps.reverse()) {
    const old = out.slice(s.at, s.at + s.length);
    const word = old[0] === old[0]!.toUpperCase() && old[0] !== old[0]!.toLowerCase() ? s.word[0]!.toUpperCase() + s.word.slice(1) : s.word;
    out = out.slice(0, s.at) + word + out.slice(s.at + s.length);
  }
  return out;
}

/** The capture text to file a spoken capture from: the misheard words put right when code accepts the swaps, else the words as heard. */
export function heardAsMeant(text: string, output: unknown): string {
  const list = output && typeof output === 'object' ? (output as { misheard?: unknown }).misheard : undefined;
  if (!Array.isArray(list) || !list.length) return text;
  const pairs = list.filter((p): p is { heard: string; meant: string } => !!p && typeof p === 'object' && typeof p.heard === 'string' && typeof p.meant === 'string');
  if (pairs.length !== list.length) return text;
  // Each heard word is swapped where it stands as a whole word; then the same checks as for any
  // fix. A word that stands there twice (likely in a long message) is left alone: which of the
  // two was misheard would be a guess.
  let said = text;
  for (const { heard, meant } of pairs) {
    const [at, again] = [...said.matchAll(/\S+/g)].filter((m) => core(m[0]) === core(heard) && core(heard));
    if (!at || again || !core(meant) || /\s/.test(meant.trim())) return text;
    const start = at.index! + at[0].search(/[\p{L}\p{N}]/u);
    said = said.slice(0, start) + core(meant) + said.slice(start + core(heard).length);
  }
  return withMisheardFixed(text, said) ?? text;
}
