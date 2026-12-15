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

interface Word {
  text: string;
  /** Letters and digits only, lower case, without accents: what is compared. */
  core: string;
  /** The first word of a new paragraph (not of the text itself). */
  opens: boolean;
}

const coreOf = (token: string): string =>
  token
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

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

const set = (list: string) => new Set(list.split(' '));

/** Words that turn a sentence around: never put in, taken out or swapped. */
const NOT = set('niet geen nooit niemand nergens niets niks noch zonder not no never none nobody nothing nowhere without cannot cant dont doesnt didnt isnt arent wasnt werent wont wouldnt shouldnt couldnt havent hasnt hadnt');
/** Days: a message on the wrong day is worse than a word spelled wrong. */
const DAY = set(
  'maandag dinsdag woensdag donderdag vrijdag zaterdag zondag gisteren vandaag morgen overmorgen eergisteren monday tuesday wednesday thursday friday saturday sunday yesterday today tomorrow',
);
const NUMBER = set(
  'twee drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien vijftien zestien zeventien achttien negentien twintig dertig veertig vijftig zestig zeventig tachtig negentig honderd duizend half anderhalf anderhalve two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand',
);
const isNumber = (core: string) => NUMBER.has(core) || /\p{N}/u.test(core);

/** Who it is about: "ik" for "je" tells another story. */
const PERSON = new Map<string, number>(
  ['ik mij me mijn mn mezelf mijzelf i my myself mine', 'jij je jou jouw jezelf u uw you your yours yourself', 'hij hem zijn zn zij ze haar hun hen he him his she her they them their', 'wij we ons onze us our ours'].flatMap((list, i) =>
    list.split(' ').map((w) => [w, i] as [string, number]),
  ),
);

/** Little words speech recognition swallows or adds. Only what grammar asks for: "wel", "ook" and "nog" say something. */
const SMALL = set(
  'de het een t n en of maar want dus als dan dat die dit deze er hier daar ik je jij jou jouw u hij hem ze zij haar we wij ons onze jullie hun hen me mij mijn mn zn zich is was ben bent zijn waren wordt worden word heb hebt heeft had hebben kan kun kunt kon wil wilt wou zou zal zullen moet moeten mag ga gaat gaan doe doet in op aan bij met van voor over om te tot uit naar door na tegen hoe wat wie waar wanneer omdat zodat toen nu ' +
    'the a an and or but so if then that this these those there here i you he she we they it is are was were be been am do does did have has had can could will would should may might to of at on by for with from as up out about into my your his her our their its me him us them',
);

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

/**
 * Whether `meant` may take the place of `heard`. `before` and `after` are the words around it as
 * heard; `midSentence` says the model's version does not open a sentence (its capital then marks
 * a name); `names` are names and words known to be right.
 */
function accepts(heard: readonly Word[], meant: readonly Word[], before: readonly Word[], after: readonly Word[], midSentence: boolean, names: ReadonlySet<string>): boolean {
  const [was, now] = [joined(heard), joined(meant)];
  // Only spaces or hyphens: "test omgeving" and "testomgeving".
  if (was === now) return true;
  if (!meant.length) {
    if (heard.every((w) => isHesitation(w.core))) return true;
    // Said twice, or started over: the same words stand right next to it.
    const n = heard.length;
    const exact = heard.some((w) => NOT.has(w.core) || DAY.has(w.core) || isNumber(w.core)); // "geen een" is not "een een"
    const twin = [before.slice(-n), after.slice(0, n)].some((next) => next.length === n && (exact ? was === joined(next) : alike(was, joined(next), 0.2)));
    return (twin && n <= 6) || (n === 1 && SMALL.has(was));
  }
  if (only(heard, (c) => NOT.has(c)) !== only(meant, (c) => NOT.has(c)) || only(heard, (c) => DAY.has(c)) !== only(meant, (c) => DAY.has(c))) return false;
  if (!heard.length) return meant.length <= 2 && meant.every((w) => SMALL.has(w.core));
  if (heard.length > MAX_SPOT || meant.length > MAX_SPOT) return false;
  // A number he said stays; one that was misheard ("free nights") may come back when it sounds alike.
  const numbers = only(heard, isNumber);
  if (numbers && numbers !== only(meant, isNumber)) return false;
  // One name for another is a guess, unless the new one is a name the app knows.
  const named = meant.filter((w, i) => capital(w.text) && (i > 0 || midSentence));
  if (heard.some((w) => capital(w.text)) && named.some((w) => !names.has(w.core) && !heard.some((h) => h.core === w.core))) return false;
  const who = (list: readonly Word[]) => new Set(list.map((w) => PERSON.get(w.core)).filter((p) => p !== undefined));
  const [was1, now1] = [who(heard), who(meant)];
  if (was1.size && now1.size && [...now1].some((p) => !was1.has(p))) return false;
  if (heard.length === 1 && meant.length === 1 && SMALL.has(was) && SMALL.has(now)) return true;
  if (meant.every((w) => names.has(w.core)) && alike(was, now, 0.65)) return true;
  return alike(was, now);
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
const ends = (token: string) => ENDS.test(token) && !ABBREVIATION.test(token);
/** The marks in front of and behind a word: an opening quote, a comma, a full stop. */
const lead = (token: string) => /^[^\p{L}\p{N}]*/u.exec(token)![0];
const tail = (token: string) => /[^\p{L}\p{N}]*$/u.exec(token)![0];

/** Of the words as heard, this share may go back at most; above it the model wrote another text. */
const MAX_REFUSED = 0.15;
/** And this share may be put right at most. */
const MAX_FIXED = 0.35;

/** Checks the model's text against the words as heard, and puts back what it should not have changed. */
export function checked(heard: string, paragraphs: readonly string[], names: readonly string[] = []): Checked {
  const a = words([heard]);
  const b = words(paragraphs);
  const known = new Set(names.flatMap((n) => n.split(/\s+/)).map(coreOf));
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
  const keep = (j: number, word: number, heardCapital: boolean) => {
    const w = b[j]!;
    const start = ended() || w.opens || opensNext;
    const text = !seam ? w.text : start ? capitalizeFirst(w.text) : opensSentence(j) && !heardCapital ? w.text.replace(/\p{Lu}/u, (c) => c.toLowerCase()) : w.text;
    put(text, w.opens, word);
    seam = false;
  };

  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...pairs, [a.length, b.length] as const]) {
    if (nextI > i || nextJ > j) {
      const was = a.slice(i, nextI);
      const now = b.slice(j, nextJ);
      const spot: [string, string] = [was.map((w) => w.text).join(' '), now.map((w) => w.text).join(' ')];
      const size = Math.max(was.length, now.length);
      if (accepts(was, now, a.slice(Math.max(0, i - 6), i), a.slice(nextI, nextI + 6), j < b.length && !opensSentence(j), known)) {
        fixed.push(spot);
        fixedWords += size;
        now.forEach((_, n) => keep(j + n, Math.min(i + n, a.length - 1), false));
        // Words left out take their capital along: the next one may open the sentence now.
        if (!now.length) seam = true;
      } else {
        refused.push(spot);
        refusedWords += size;
        const opens = now[0]?.opens ?? false;
        const last = now[now.length - 1]?.text ?? '';
        if (!was.length) {
          // Words he never said. When they closed a sentence, the word before them closes it now.
          if (ends(last) && !ended()) out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/[,;:\s–—-]+$/, '') + tail(last);
          opensNext ||= opens;
        } else {
          // Words that were left out of a sentence go back into it; a whole sentence gets its full stop.
          const alone = !now.length && out.length > 0 && ended() && (j >= b.length || opensSentence(j));
          was.forEach((w, n) => {
            let text = w.text;
            if (now.length && n === 0) text = lead(now[0]!.text) + text.slice(lead(text).length);
            if (n === was.length - 1 && (now.length || alone)) text = text.slice(0, text.length - tail(text).length) + (now.length ? tail(last) : '.');
            put(n === 0 && (ended() || opens || opensNext) ? capitalizeFirst(text) : text, n === 0 && opens, i + n);
          });
        }
        seam = true;
      }
    }
    if (nextI >= a.length || nextJ >= b.length) break;
    keep(nextJ, nextI, capital(a[nextI]!.text)); // the same word in both, as the model writes it
    [i, j] = [nextI + 1, nextJ + 1];
  }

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
