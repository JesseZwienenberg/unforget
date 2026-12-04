// Spoken captures: speech recognition sometimes writes a word that sounds like the
// right one but makes no sense in the sentence ("de vaas ophangen" for "de was
// ophangen"). The sorter is told the capture was spoken and writes the word Jesse
// meant. A thought otherwise keeps Jesse's words exactly (checked by code), so for a
// spoken thought the code accepts the model's version only when it swapped a few
// single words for similar ones and changed nothing else.

/** Goes into the sorter's message for a spoken capture only. */
export const SPOKEN_NOTE =
  'Spoken: Jesse said this capture out loud, and speech recognition sometimes writes a word that sounds like the one he said but makes the sentence odd ("de vaas ophangen" for "de was ophangen", "call the plumper" for "call the plumber"). Read the sentence as a whole: when one word makes it odd and a word that sounds alike makes it ordinary, write that word instead, in every title, also a thought\'s. Keep names, places and words that fit, even unusual ones, and change nothing else.';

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
    // A capital inside a sentence marks a name (speech recognition writes them that way): never swapped.
    const first = i === 0 || /[.!?]$/.test(heard[i - 1]![0]);
    const name = !first && /^\p{Lu}/u.test(text.slice(start));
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
