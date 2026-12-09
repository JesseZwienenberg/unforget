// A thought keeps Jesse's own words. The one thing the sorter may leave out is the time
// it turned into a reminder or deadline: "Om 5 uur Demi vragen of het gelukt is" becomes
// "Demi vragen of het gelukt is", reminder 17:00. Code checks that nothing else went: the
// model's title must be the text with some words taken out, and every word taken out must
// be a time word. Otherwise the text stays exactly as typed.

/** Words that say when, on their own: a clock, a day, a part of the day. */
const STRONG = new Set([
  // Dutch
  'uur', 'morgen', 'overmorgen', 'vandaag', 'vanavond', 'vanmiddag', 'vanochtend', 'vanmorgen', 'vannacht',
  'morgenochtend', 'morgenmiddag', 'morgenavond', 'morgenvroeg', 'ochtend', 'middag', 'avond', 'nacht',
  'ochtends', 'middags', 'avonds', 'nachts', 'straks', 'zometeen', 'middernacht', 'weekend', 'week', 'maand',
  'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag',
  'maandagochtend', 'maandagavond', 'vrijdagmiddag', 'vrijdagavond', 'zaterdagochtend', 'zondagochtend',
  'januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december',
  'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf',
  // English
  'today', 'tomorrow', 'tonight', 'morning', 'afternoon', 'evening', 'night', 'noon', 'midnight', 'month',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'june', 'july', 'august', 'october',
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  "o'clock", 'oclock', 'am', 'pm',
]);

/** Words that only belong to a time together with a word above: "om", "the", "voor". */
const WEAK = new Set([
  'om', 'rond', 'rondom', 'tegen', 'tussen', 'voor', 'na', 'over', 'in', 'op', 'van', 'tot', 'uiterlijk', 'deadline',
  'de', 'het', 'een', 'één', 'en', 'dit', 'deze', 'volgende', 'komende', 'aanstaande', 'half', 'kwart', 's', 'u',
  'at', 'on', 'by', 'before', 'after', 'until', 'around', 'about', 'between', 'the', 'a', 'an', 'and', 'this', 'next',
  'coming', 'one', 'latest', 'due',
]);

/** A word compared without capitals and without the punctuation around it. */
const bare = (token: string) => token.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** A clock time or date written in digits: "5", "17:00", "5pm", "3/12", "10u". */
const digits = (word: string) => /\p{N}/u.test(word) && word.length <= 10;

/** Units of a relative time the phone computed: "over 10 minuten", "in an hour". */
const DURATION = new Set(['min', 'mins', 'minuut', 'minuten', 'kwartier', 'uren', 'minute', 'minutes', 'hour', 'hours']);

/** A clock time or a date in digits: "9", "9:00", "17.30", "10u", "5pm", "3/12", "3-12-2026". Not a phone number. */
/** Longer spans, which only a cover title could add ("volgende week", "next year"). */
const SPANS = new Set(['jaar', 'jaren', 'weken', 'maanden', 'year', 'years', 'weeks', 'months']);

/** Whether one word, on its own, says when: a day, a part of the day, a month, a clock time, a number. */
export function isTimeWord(token: string): boolean {
  const word = bare(token);
  return Boolean(word) && (STRONG.has(word) || DURATION.has(word) || SPANS.has(word) || digits(word));
}

/** The words of a text, without capitals and punctuation. */
export const bareWords = (text: string): string[] => text.split(/\s+/).map(bare).filter(Boolean);

const CLOCK_OR_DATE = /^\d{1,2}([:.]\d{2})?(u|h|am|pm)?$|^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/;

/**
 * Whether a title still holds every word of a passage, capitals and punctuation aside.
 * Small words ("de", "om", "the") may be missing. With `timed`, so may the words that only
 * say when: they became the reminder or the deadline.
 */
export function holdsWords(title: string, passage: string, timed: boolean): boolean {
  const have = new Set(title.split(/\s+/).map(bare).filter(Boolean));
  return passage
    .split(/\s+/)
    .map(bare)
    .every((w) => !w || have.has(w) || WEAK.has(w) || (timed && (STRONG.has(w) || DURATION.has(w) || CLOCK_OR_DATE.test(w))));
}

/** Spaces and tabs, not line breaks: a thought's lines stay as they were. */
const SPACES = /^[ \t]+$/;

/**
 * The text without the time words the model left out of its title, or null when the
 * title is anything other than the text minus time words (or the same text).
 */
export function withoutTimeWords(text: string, modelTitle: string): string | null {
  const want = modelTitle.split(/\s+/).map(bare).filter(Boolean);
  // Punctuation on its own ("-", "–") is never matched and never taken out.
  const words = [...text.matchAll(/\S+/g)].filter((m) => bare(m[0]));
  const removed: RegExpMatchArray[] = [];
  let j = 0;
  for (const word of words) {
    if (j < want.length && bare(word[0]) === want[j]) j++;
    else removed.push(word);
  }
  if (j < want.length || !removed.length || removed.length === words.length) return null;
  const said = removed.map((m) => bare(m[0]));
  if (!said.every((w) => digits(w) || STRONG.has(w) || WEAK.has(w))) return null;
  if (!said.some((w) => digits(w) || STRONG.has(w))) return null;

  // Cut each word with the space after it (or, at the end of a line, the space before it).
  // Back to front, so the positions of the words still to cut stay right.
  let out = text;
  for (const m of removed.reverse()) {
    let start = m.index!;
    let end = start + m[0].length;
    const after = /^[ \t]+/.exec(out.slice(end))?.[0] ?? '';
    if (after) end += after.length;
    else {
      const before = /[ \t]+$/.exec(out.slice(0, start))?.[0] ?? '';
      if (SPACES.test(before)) start -= before.length;
    }
    out = out.slice(0, start) + out.slice(end);
  }
  // A comma or dash left at either end belonged to the time ("…, om 5 uur").
  const tidy = out.replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '');
  return tidy || null;
}
