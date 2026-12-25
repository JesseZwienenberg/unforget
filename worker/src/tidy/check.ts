// Is the tidied text still Jesse's message? The model writes the whole text out again, so it
// could also drop a sentence, add one, or say it in its own words. Code lays the two texts next
// to each other, word by word, and looks at every place where they differ. A word put right is
// kept when it sounds like what was heard; everything else goes back to the words as heard, with
// the model's full stops and commas around them. So a missed sentence comes back and an invented
// one goes. When too much has to go back, the model's text is not used at all.
import { capitalizeFirst } from '../../../shared/src/text';

export interface Checked {
  /** The tidied text, or null when it strays too far from what was heard. */
  text: string | null;
  /** Put right: the words as heard, and the words that took their place. */
  fixed: [heard: string, meant: string][];
  /** Not accepted: the words as heard (they stay), and what the model made of them. */
  refused: [heard: string, meant: string][];
  /** Where each sentence of `text` starts: the position in it, the number of that word as heard, and whether it opens a paragraph. */
  starts: { at: number; word: number; paragraph: boolean }[];
}

/** What the app knows about the words Jesse uses (words.ts). */
export interface Known {
  /** Names and words in their right spelling. */
  names: readonly string[];
  /** What he put right by hand before: the words as heard, and what he said. */
  corrected: readonly (readonly [heard: string, meant: string])[];
}
export const NOTHING_KNOWN: Known = { names: [], corrected: [] };

interface Word {
  text: string;
  /** Letters and digits only, lower case, without accents: what is compared. */
  core: string;
  /** The first word of a new paragraph (not of the text itself). */
  opens: boolean;
  /** "1." in front of a point: the model's way to write the "een" he counted with. */
  counts?: boolean;
}

/** The Worker may only compute for a few milliseconds, so a plain word (most are) takes the short way. */
function coreOf(token: string): string {
  const lower = token.toLowerCase();
  const plain = /^([a-z0-9]+)[.,:;!?]*$/.exec(lower);
  return plain ? plain[1]! : lower.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
}

/** The words of a text that has no paragraphs. */
export const spokenWords = (text: string): string[] => text.split(/\s+/).filter((t) => coreOf(t));

function words(paragraphs: readonly string[]): Word[] {
  const out: Word[] = [];
  for (const paragraph of paragraphs) {
    let first = true;
    for (const token of paragraph.split(/\s+/).filter(Boolean)) {
      const core = coreOf(token);
      if (core) out.push({ text: token, core, opens: first && out.length > 0 });
      // A dash between two words stays with the word before it; a bullet in front of a line goes.
      else if (!first) out[out.length - 1]!.text += ` ${token}`;
      else continue;
      first = false;
    }
  }
  return out;
}

/** What he says when he counts his points out loud. */
const COUNTED = ['een one', 'twee two', 'drie three', 'vier four', 'vijf five', 'zes six', 'zeven seven', 'acht eight', 'negen nine'].map((w) => w.split(' '));

/**
 * "1." and "2." in front of a paragraph stand for the "een" and "twee" that were heard: they are
 * compared as those words. Only when the model numbered at least two points, 1 first. A number
 * that he never said does not pass: see `accepts`.
 */
function countPoints(heard: readonly Word[], written: readonly Word[]): void {
  const points = written.filter((w, n) => (n === 0 || w.opens) && /^[1-9]\.$/.test(w.text));
  for (const w of points) w.counts = true;
  if (points.length < 2 || points.some((w, n) => w.core !== String(n + 1))) return;
  const said = new Set(heard.map((w) => w.core));
  for (const w of points) w.core = [w.core, ...COUNTED[Number(w.core) - 1]!].find((c) => said.has(c)) ?? w.core;
}

const set = (list: string) => new Set(list.split(' '));

/** Words that turn a sentence around: never put in, taken out or swapped. */
const NOT = set('niet geen nooit niemand nergens niets niks zonder not no never none nobody nothing nowhere without cannot cant dont doesnt didnt isnt arent wasnt werent wont wouldnt shouldnt couldnt havent hasnt hadnt');
/** Days: a message on the wrong day is worse than a word spelled wrong. */
const DAY = set(
  'maandag dinsdag woensdag donderdag vrijdag zaterdag zondag gisteren vandaag morgen overmorgen eergisteren monday tuesday wednesday thursday friday saturday sunday yesterday today tomorrow',
);
const NUMBERS =
  'twee drie drieen vier vijf zes zeven acht negen tien elf twaalf dertien veertien twintig dertig veertig vijftig zestig zeventig tachtig negentig honderd duizend miljoen half halve anderhalf anderhalve ' +
  'two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million';
/** "zes", "zeshonderd" and "dertieneneenhalf", not "een" on its own: that is mostly an article. */
const NUMBER = new RegExp(`^(?=.*(?:${NUMBERS.replace(/ /g, '|')}))(?:${NUMBERS.replace(/ /g, '|')}|een|en)+$`);
const isNumber = (core: string) => /\p{N}/u.test(core) || NUMBER.test(core);
/** Whether this word never changes: "niet", a day, a number. */
export function isFixed(word: string): boolean {
  const core = coreOf(word);
  return NOT.has(core) || DAY.has(core) || isNumber(core);
}
/** The numbers in a stretch, as one word: "zes honderd" is "zeshonderd". */
const numbersIn = (list: readonly { core: string }[]) =>
  list
    .map((w) => w.core)
    .filter(isNumber)
    .join('');

/** Words in groups, by which group they are in. */
const groups = (...lists: string[]) => new Map(lists.flatMap((list, i) => list.split(' ').map((w) => [w, i] as [string, number])));
/** Who or what it is about: "ik" for "je" tells another story. */
const PERSON = groups(
  'ik mij me mijn mn mezelf mijzelf i my myself mine',
  'jij je jou jouw jezelf u uw you your yours yourself',
  'hij hem zijn zn zij ze haar hun hen he him his she her they them their',
  'wij we ons onze us our ours',
  'het dat dit die deze it that this those these',
);
/** What he has to, wants to or can: "moet" for "mocht" does too. */
const MODE = groups(
  'wil wilt willen wilde wilden wou wouden',
  'moet moeten moest moesten must',
  'mag mogen mocht mochten may might',
  'kan kun kunt kunnen kon konden can could',
  'zal zult zullen zou zouden shall should will would',
  'hoef hoeft hoeven hoefde hoefden need needs',
);

/** Little words that speech recognition swallows. Only what grammar asks for: "wel", "ook", "moet" and "ik" say something, and are never added. */
const FILLS = set(
  'de het een t er in op aan bij met van voor over om te tot uit naar door dat die als en of is was ben bent zijn waren wordt word heb hebt heeft had the a an to of at on for with from and that is are was were be been am have has it there',
);
const ARTICLE = set('de het');
/** Words a sentence starts with when something goes on from the one before. */
const OPENS = set('en maar dus want of dan toen and but so or then because');

/** Whether this is one of the little words every sentence is full of. */
export const isLittle = (word: string): boolean => [FILLS, OPENS, PERSON, MODE].some((list) => list.has(coreOf(word)));

/** Sounds, not words. */
const isHesitation = (core: string) => /^(?:e+h+m*|u+h+m*|u+m+|h+m+)$/.test(core);

/** How a word sounds, roughly: "mei" and "mij", "hard" and "hart", "white" and "wight" are the same or nearly. */
const sound = (core: string): string =>
  core
    .replace(/ij|y/g, 'ei')
    .replace(/ou/g, 'au')
    .replace(/igh/g, 'i')
    .replace(/wh/g, 'w')
    .replace(/ch/g, 'g')
    .replace(/c(?=[ei])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/x/g, 'ks')
    .replace(/d?t$|d$/, 't')
    .replace(/(.)\1+/g, '$1');

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Whether two words (or a few, written together) sound alike; `share` is how much of them may differ. */
function alike(a: string, b: string, share = 0.5): boolean {
  const [x, y] = [sound(a), sound(b)];
  return distance(x, y) <= Math.max(1, Math.floor(Math.max(x.length, y.length) * share));
}

/** The same name, spelled another way: "Anoek" and "Anouk", "Marc" and "Mark". Not "Tim" and "Tom", or "Anna" and "Anouk". */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [sound(coreOf(a)), sound(coreOf(b))];
  const [d, short] = [distance(x, y), Math.min(x.length, y.length)];
  return d === 0 || (d === 1 && short >= 4) || (d === 2 && short >= 5 && x[0] === y[0]);
}

/** Whether two bits of text (a word, or a few) sound alike. */
export const soundsLike = (a: string, b: string): boolean => alike(lettersOf(a), lettersOf(b), 0.65);
/** A bit of text as one word, without spaces and marks. */
export const lettersOf = (text: string): string => text.split(/\s+/).map(coreOf).join('');

/** What Dutch and English put behind a word to make another form of it. */
const ENDINGS = new Set(['', ...'e en n t te ten d de den s es je jes tje tjes er ers st ste ed ing ly'.split(' ')]);
/** Whether two words (letters only) are forms of the same word: "gaat" and "gaan". */
export function isOtherForm(a: string, b: string): boolean {
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  return same >= 3 && ENDINGS.has(a.slice(same)) && ENDINGS.has(b.slice(same));
}

/** Whether a word is a longer one made from `name`: "padellen" from "Padel". */
const isMadeFrom = (word: string, name: string) => {
  const rest = word.startsWith(name) ? word.slice(name.length) : '';
  return rest !== '' && (ENDINGS.has(rest) || (rest[0] === name.at(-1) && ENDINGS.has(rest.slice(1))));
};

const joined = (list: readonly { core: string }[]) => list.map((w) => w.core).join('');
const only = (list: readonly { core: string }[], keep: (core: string) => boolean) =>
  list
    .map((w) => w.core)
    .filter(keep)
    .sort()
    .join(' ');
const capital = (text: string) => /^\P{L}*\p{Lu}/u.test(text);

/** The most words one misheard spot may hold, as heard and as meant. */
const MAX_SPOT = 4;

interface KnownSets {
  names: ReadonlySet<string>;
  corrected: ReadonlySet<string>;
}

/**
 * Whether `meant` may take the place of `heard`. `before` and `after` are the words around it as
 * heard; `midSentence` says the model's version does not open a sentence (its capital then marks
 * a name).
 */
function accepts(heard: readonly Word[], meant: readonly Word[], before: readonly Word[], after: readonly Word[], midSentence: boolean, known: KnownSets): boolean {
  const [was, now] = [joined(heard), joined(meant)];
  // A point gets a number only where he said that number.
  if (meant.some((w) => w.counts)) return false;
  // Only spaces or hyphens: "test omgeving" and "testomgeving". Or exactly what he put right before.
  if (was === now || known.corrected.has(`${was} ${now}`)) return true;
  if (!meant.length) {
    if (heard.every((w) => isHesitation(w.core))) return true;
    // Said twice, or started over: the same words stand right next to it.
    const n = heard.length;
    const exact = n === 1 || heard.some((w) => NOT.has(w.core) || DAY.has(w.core) || isNumber(w.core)); // "geen een" is not "een een"
    const twin = [before.slice(-n), after.slice(0, n)].some((next) => next.length === n && (exact ? was === joined(next) : alike(was, joined(next), 0.2)));
    return twin && n <= 6;
  }
  if (only(heard, (c) => NOT.has(c)) !== only(meant, (c) => NOT.has(c)) || only(heard, (c) => DAY.has(c)) !== only(meant, (c) => DAY.has(c))) return false;
  if (!heard.length) return meant.length <= 2 && meant.every((w) => FILLS.has(w.core));
  if (heard.length > MAX_SPOT || meant.length > MAX_SPOT) return false;
  // A number he said stays. One that was misheard ("free nights") may come back when it sounds
  // alike, but a little word is never a number ("een" is not "tien").
  const numbers = numbersIn(heard);
  if (numbers ? numbers !== numbersIn(meant) : numbersIn(meant) && heard.some((w) => FILLS.has(w.core))) return false;
  // One name for another is a guess, unless it is a name the app knows, spelled another way.
  const names = heard.filter((w) => capital(w.text));
  const isNew = (w: Word) => !heard.some((h) => h.core === w.core);
  const isGone = (w: Word) => !meant.some((m) => m.core === w.core);
  const knows = (w: Word) => known.names.has(w.core);
  // A name the app knows was heard right: it stays, also at the start, where any word has a
  // capital. So does a word made from one: "zondag padellen" is not "zondag Padel".
  if (names.some((w) => knows(w) && isGone(w)) || heard.some((w) => isGone(w) && [...known.names].some((name) => isMadeFrom(w.core, name)))) return false;
  if (names.length && meant.some((w, i) => isNew(w) && (knows(w) ? !names.some((n) => sameName(n.core, w.core)) : capital(w.text) && (i > 0 || midSentence)))) return false;
  if ([PERSON, MODE].some((group) => {
    const [was1, now1] = [heard, meant].map((list) => new Set(list.map((w) => group.get(w.core)).filter((g) => g !== undefined))) as [Set<number>, Set<number>];
    return was1.size && [...now1].some((g) => !was1.has(g));
  })) return false;
  if (ARTICLE.has(was) && ARTICLE.has(now)) return true;
  // A name the app knows may differ a little more: "high rocks" is "Hyrox".
  if (meant.every(knows) && alike(was, now, 0.65)) return true;
  return alike(was, now);
}

/**
 * Whether two stretches hold the same letters, in words cut at other places ("daar moet in staan"
 * and "daarin moet staan") or, around the start of a sentence (`opens`), in another order
 * ("onderweg vertelde ze" and "onderweg. Ze vertelde"). Not when a word like "niet" is among
 * them: in another place it can say something else.
 */
function shuffled(heard: readonly Word[], meant: readonly Word[], opens: boolean): boolean {
  if (heard.length > 6 || meant.length > 6 || meant.some((w) => w.counts) || heard.some((w) => NOT.has(w.core) || isNumber(w.core))) return false;
  const letters = (list: readonly Word[]) => [...joined(list)].sort().join('');
  const sorted = (list: readonly Word[]) => only(list, () => true);
  return letters(heard) === letters(meant) && (opens || sorted(heard) !== sorted(meant));
}

/** The words two texts have in common, in order, as pairs of positions (Myers' diff). Null when more than `max` words differ. */
function common(a: readonly Word[], b: readonly Word[], max: number): [number, number][] | null {
  const mid = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v);
    v = v.slice();
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[mid + k - 1]! < v[mid + k + 1]!) ? v[mid + k + 1]! : v[mid + k - 1]! + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x]!.core === b[y]!.core) {
        x++;
        y++;
      }
      v[mid + k] = x;
      if (x >= a.length && y >= b.length) return walk(trace, mid, x, y);
    }
  }
  return null;
}

/** Walks back over the steps of `common` and collects the words that matched. */
function walk(trace: readonly Int32Array[], mid: number, x: number, y: number): [number, number][] {
  const pairs: [number, number][] = [];
  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d]!;
    const k = x - y;
    const from = d === 0 ? 0 : k === -d || (k !== d && v[mid + k - 1]! < v[mid + k + 1]!) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : v[mid + from]!;
    const py = px - from;
    while (x > px && y > py && x > 0 && y > 0) {
      x--;
      y--;
      pairs.push([x, y]);
    }
    x = px;
    y = py;
  }
  return pairs.reverse();
}

const ENDS = /[.!?…]["'”’)\]]*$/;
const ABBREVIATION = /^["'“‘(]*(?:bijv|bv|nr|ca|dhr|mevr|mr|mrs|ms|dr|vs|o\.a|d\.w\.z|m\.a\.w|t\.o\.v|m\.b\.t|e\.g|i\.e)\.$/i;
const ends = (token: string) => !/[a-z,]$/.test(token) && ENDS.test(token) && !ABBREVIATION.test(token);
/** The marks in front of and behind a word: an opening quote, a comma, a full stop. */
const lead = (token: string) => /^[^\p{L}\p{N}]*/u.exec(token)![0];
const tail = (token: string) => /[^\p{L}\p{N}]*$/u.exec(token)![0];

/** Of the words as heard, this share may go back at most; above it the model wrote another text. */
const MAX_REFUSED = 0.15;
/** And this share may be put right at most. */
const MAX_FIXED = 0.35;

/** A place where the two texts differ: the words `i` up to `toI` as heard, against `j` up to `toJ` of the model's. */
interface Spot {
  i: number;
  toI: number;
  j: number;
  toJ: number;
  /** The change may stay. */
  ok: boolean;
  /** Only spaces or hyphens differ. */
  sure: boolean;
}

/** Checks the model's text against the words as heard, and puts back what it should not have changed. */
export function checked(heard: string, paragraphs: readonly string[], { names, corrected }: Known = NOTHING_KNOWN): Checked {
  const a = words([heard]);
  const b = words(paragraphs);
  countPoints(a, b);
  const known: KnownSets = { names: new Set(names.flatMap((n) => n.split(/\s+/)).map(coreOf)), corrected: new Set(corrected.map(([was, now]) => `${lettersOf(was)} ${lettersOf(now)}`)) };
  const nothing: Checked = { text: null, fixed: [], refused: [], starts: [] };
  if (!a.length || !b.length) return nothing;
  const pairs = common(a, b, Math.min(400, Math.ceil(a.length * 0.8) + 10));
  if (!pairs) return nothing;

  const out: { text: string; opens: boolean; word: number }[] = [];
  const fixed: [string, string][] = [];
  const refused: [string, string][] = [];
  let [fixedWords, refusedWords] = [0, 0];
  let seam = false; // the word before this one is not the word the model had there
  let opensNext = false; // a paragraph that began with words that were taken out
  const ended = () => !out.length || ends(out[out.length - 1]!.text);
  /** Whether the model opens a sentence with this word. */
  const opensSentence = (j: number) => j === 0 || b[j]!.opens || ends(b[j - 1]!.text);
  const put = (text: string, opens: boolean, word: number) => {
    out.push({ text, opens: (opens || opensNext) && out.length > 0, word });
    opensNext = false;
  };
  /** A word of the model's. Next to a seam its capital may have to come or go. */
  const keep = (j: number, word: number, heard?: Word) => {
    const w = b[j]!;
    let { text } = w;
    if (seam) {
      if (ended() || w.opens || opensNext) text = capitalizeFirst(text);
      else if (opensSentence(j) && !(heard && capital(heard.text))) text = text.replace(/\p{Lu}/u, (c) => c.toLowerCase());
      seam = false;
    }
    put(text, w.opens, word);
  };

  /** Puts words as heard in the place of the model's words `from` up to `to`, with its marks around them. */
  const putBack = (was: readonly Word[], first: number, from: number, to: number) => {
    const now = b.slice(from, to);
    // The full stop of "1." closes no sentence.
    const last = now[now.length - 1]?.counts ? '' : (now[now.length - 1]?.text ?? '');
    if (!was.length) {
      // Words he never said. When they closed a sentence, the word before them closes it now.
      if (ends(last) && !ended()) out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/[,;:\s–—-]+$/, '') + tail(last);
      opensNext ||= now[0]!.opens;
      return;
    }
    // Words the model left out between two sentences: many are a sentence of their own, a few
    // go with the next one ("en dan") or belong to the one before.
    const between = !now.length && out.length > 0 && ended() && (from >= b.length || opensSentence(from));
    const alone = between && was.length > 3;
    let close = now.length ? tail(last) : alone ? '.' : '';
    if (between && !alone && (from >= b.length || !OPENS.has(was[0]!.core))) {
      const before = out[out.length - 1]!;
      close = tail(before.text);
      before.text = before.text.slice(0, before.text.length - close.length);
    }
    was.forEach((w, n) => {
      let text = w.text;
      if (now.length && n === 0) text = lead(now[0]!.text) + text.slice(lead(text).length);
      if (n === was.length - 1 && close) text = text.slice(0, text.length - tail(text).length) + close;
      const opens = n === 0 && (now[0]?.opens ?? false);
      // The capital of a name the model had here does not belong to the word that was heard.
      const big = n === 0 && (ended() || opens || opensNext || (now.length > 0 && capital(now[0]!.text) && !known.names.has(now[0]!.core)));
      put(big ? text.replace(/\p{L}/u, (c) => c.toUpperCase()) : text, opens, first + n);
    });
  };

  // The places where the two differ.
  const spots: Spot[] = [];
  const judge = (i: number, j: number, toI: number, toJ: number): Spot => {
    const [was, now] = [a.slice(i, toI), b.slice(j, toJ)];
    const ok = accepts(was, now, a.slice(Math.max(0, i - 6), i), a.slice(toI, toI + 6), j < b.length && !opensSentence(j), known);
    return { i, j, toI, toJ, ok, sure: joined(was) === joined(now) };
  };
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...pairs, [a.length, b.length] as const]) {
    if (nextI > i || nextJ > j) {
      const spot = judge(i, j, nextI, nextJ);
      // "water schade en" for "waterschade.": the word is put right, but "en" was left out with it.
      const [first, last] = [a[i], a[nextI - 1]];
      const more = !spot.sure && nextJ > j && nextI - i > 1;
      if (more && OPENS.has(last!.core) && judge(i, j, nextI - 1, nextJ).ok) spots.push(judge(i, j, nextI - 1, nextJ), judge(nextI - 1, nextJ, nextI, nextJ));
      else if (more && OPENS.has(first!.core) && judge(i + 1, j, nextI, nextJ).ok) spots.push(judge(i, j, i + 1, j), judge(i + 1, j, nextI, nextJ));
      else spots.push(spot);
    }
    [i, j] = [nextI + 1, nextJ + 1];
  }
  // A word added in one place and left out in another has moved. Back in its own place, it must not stay in the new one too.
  const gone = new Set(spots.filter((s) => !s.ok && s.toJ === s.j).map((s) => joined(a.slice(s.i, s.toI))));
  for (const s of spots) if (s.ok && s.toI === s.i && gone.has(joined(b.slice(s.j, s.toJ)))) s.ok = false;
  const say = (list: readonly Word[]) => list.map((w) => w.text).join(' ');
  [i, j] = [0, 0];
  for (let n = 0; n < spots.length; ) {
    // Places close together belong together: "daar moet in staan" and "daarin moet staan" differ
    // twice, and half of that change makes no sense. A word that was only cut in two stands on its
    // own, and so does "en" at the end of a sentence.
    const alone = (s: Spot) => s.sure || (s.toJ === s.j && s.toI - s.i === 1 && OPENS.has(a[s.i]!.core));
    let m = n + 1;
    while (m < spots.length && !alone(spots[m - 1]!) && !alone(spots[m]!) && spots[m]!.i - spots[m - 1]!.toI <= 2) m++;
    const group = spots.slice(n, m);
    const [first, last] = [group[0]!, group[group.length - 1]!];
    for (; i < first.i; i++, j++) keep(j, i, a[i]); // the same in both
    const was = a.slice(first.i, last.toI);
    const now = b.slice(first.j, last.toJ);
    const size = (s: Spot) => Math.max(s.toI - s.i, s.toJ - s.j);
    if (group.every((s) => s.ok) || shuffled(was, now, now.some((_, k) => opensSentence(first.j + k)))) {
      for (const s of group) if (s.ok) fixed.push([say(a.slice(s.i, s.toI)), say(b.slice(s.j, s.toJ))]);
      if (!group.every((s) => s.ok)) fixed.push([say(was), say(now)]);
      fixedWords += group.reduce((sum, s) => sum + size(s), 0);
      now.forEach((_, k) => keep(first.j + k, Math.min(first.i + k, a.length - 1)));
    } else {
      refused.push([say(was), say(now)]);
      refusedWords += group.reduce((sum, s) => sum + size(s), 0);
      putBack(was, first.i, first.j, last.toJ);
      seam = true;
    }
    [i, j, n] = [last.toI, last.toJ, m];
  }
  for (; i < a.length; i++, j++) keep(j, i, a[i]);

  if (refusedWords > Math.max(3, a.length * MAX_REFUSED) || fixedWords > Math.max(4, a.length * MAX_FIXED)) return { ...nothing, fixed, refused };
  const starts: Checked['starts'] = [];
  let text = '';
  out.forEach((w, n) => {
    text += n === 0 ? '' : w.opens ? '\n\n' : ' ';
    if (n === 0 || w.opens || ends(out[n - 1]!.text)) starts.push({ at: text.length, word: w.word, paragraph: w.opens });
    text += w.text;
  });
  return { text, fixed, refused, starts };
}

/**
 * The words as heard with only the misheard ones put right, for a short recording. `text` is what
 * `checked` made of it; its commas, full stops and the capitals of its sentences stay away.
 */
export function onlyWords(heard: string, text: string): string {
  const [a, b] = [words([heard]), words(text.split(/\n+/))];
  const out: string[] = [];
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...(common(a, b, a.length + b.length) ?? []), [a.length, b.length] as const]) {
    const was = a.slice(i, nextI);
    const now = b.slice(j, nextJ).map((w, n) => {
      const word = w.text.slice(lead(w.text).length, w.text.length - tail(w.text).length);
      // A capital in the middle is a name, unless the model began a sentence there.
      const opens = j + n > 0 && (w.opens || ends(b[j + n - 1]!.text));
      return opens && !(was[n] && capital(was[n].text)) ? word.replace(/\p{Lu}/u, (c) => c.toLowerCase()) : word;
    });
    if (was.length && now.length) {
      // The marks that were there when it was heard stay.
      now[0] = lead(was[0]!.text) + now[0]!;
      now[now.length - 1] += tail(was[was.length - 1]!.text);
    }
    out.push(...now);
    if (nextI < a.length) out.push(a[nextI]!.text);
    [i, j] = [nextI + 1, nextJ + 1];
  }
  return out.join(' ');
}

/** The places where two texts differ, each as the words in the one and in the other. Empty when they have too little in common. */
export function differences(one: string, other: string): [string, string][] {
  const [a, b] = [words([one]), words([other])];
  const pairs = common(a, b, Math.min(400, Math.ceil(Math.max(a.length, b.length) * 0.5) + 6));
  if (!pairs) return [];
  const say = (list: readonly Word[]) => list.map((w) => w.text).join(' ');
  const out: [string, string][] = [];
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...pairs, [a.length, b.length] as const]) {
    if (nextI > i || nextJ > j) out.push([say(a.slice(i, nextI)), say(b.slice(j, nextJ))]);
    [i, j] = [nextI + 1, nextJ + 1];
  }
  return out;
}
