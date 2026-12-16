// Codes: the group at the top of Info for what you key in to get in (a bike lock, a gate, a Wi-Fi
// password). It shows the name and the code of an item apart, the same way however it was typed.
// Only for showing and copying: the text of an item is never changed. When it isn't clear which
// part is the code, nothing is guessed and the text is shown as it was typed.
import { capitalizeFirst } from './text';

export const CODES = 'Codes';

/** Whether an Info topic is the Codes group ("Codes", and "code" typed by hand). */
export const isCodes = (topic: string | null | undefined): boolean => /^codes?$/i.test((topic ?? '').trim());

export interface NamedCode {
  /** What it is for ("Fietsslot"); empty when the text is nothing but a code. */
  name: string;
  /** Exactly as typed ("4821#", "Lente#2024"). */
  code: string;
}

/** Longer than this is a note, not a name and a code. */
const MAX_NAME = 60;
const MAX_CODE = 40;
const MAX_FACT = 120;

const LINK = /:\/\/|(?:^|\s)www\./i;
const CLOCK = /^\d{1,2}:\d\d$/;
/** Small words between the name and the code ("Fietsslot is 4821", "Fietsslot = 4821"). */
const JOINER = /^(?:is|nu|now|=|->|[-–—/|→:]+)$/i;
/** A word that says the code comes next ("Appartement 301 code 2580", "Berging code 42"). */
const CODE_COMES = /(?:code|pin|wachtwoord|password|^ww)$/i;
const PASSWORD_COMES = /(?:wachtwoord|password|^ww)$/i;

const bare = (word: string | undefined): string => (word ?? '').replace(/[:;,.]+$/, '');

/** A word without what belongs to the sentence: marks around it, and a comma or full stop after it. */
function core(word: string, isLast: boolean): string {
  const pair = /^(?:"(.+)"|'(.+)'|“(.+)”|„(.+)[“”]|\((.+)\))[.,;]?$/.exec(word);
  const inner = pair ? pair.slice(1).find(Boolean)! : word;
  // At the very end a full stop may belong to a password ("Welkom2026."), never to a number.
  return isLast && !/^\d[\d-]*[#*]?[.,;]$/.test(inner) ? inner : inner.replace(/[.,;]$/, '');
}

/** One word that can be a code: a digit in it, and at least three letters or digits. Not a time or an amount. */
const canBeCode = (word: string): boolean => /\d/.test(word) && !CLOCK.test(word) && !/^[€$£]/.test(word) && word.replace(/[^\p{L}\p{N}]/gu, '').length >= 3;

/** "48 21", "4 8 2 1", "2291 0045 7718": equal groups of digits are one code (a third or later group may be shorter). */
function oneNumber(groups: string[]): boolean {
  const sizes = groups.map((g) => g.replace(/\D/g, '').length);
  const last = sizes.pop()!;
  return sizes.every((s) => s === sizes[0]) && (last === sizes[0] || (sizes.length > 1 && last < sizes[0]!)) && groups.join('').replace(/\D/g, '').length >= 3;
}

/** The one code among these words, with the other words as its name. Null when there is none, or no telling which. */
function single(text: string): NamedCode | null {
  const words = text.split(' ');
  const cores = words.map((w, i) => core(w, i === words.length - 1));
  const found: { from: number; to: number; code: string }[] = [];
  for (let i = 0; i < words.length; i++) {
    let to = i;
    // Only digits with nothing but a space between them: "12, 21" are two numbers.
    while (to + 1 < words.length && /^\d+$/.test(words[to]!) && /^\d+[#*]?[.,;]?$/.test(words[to + 1]!)) to++;
    if (to > i && oneNumber(cores.slice(i, to + 1))) {
      found.push({ from: i, to, code: cores.slice(i, to + 1).join(' ') });
      i = to;
    } else if (canBeCode(cores[i]!)) found.push({ from: i, to: i, code: cores[i]! });
  }
  const last = found.at(-1);
  let hit = found.length === 1 ? last : undefined;
  // Several numbers: the last one, when the word before it says that the code comes now.
  if (last && found.length > 1 && (CODE_COMES.test(bare(words[last.from - 1])) || /^(?:is|=)$/i.test(words[last.from - 1] ?? ''))) hit = last;
  // None: a short number after "code", or a password made of letters ("Wifi oma wachtwoord Lentebloesem").
  const end = words.length - 1;
  const lead = bare(words[end - 1]);
  if (!found.length && (PASSWORD_COMES.test(lead) || (CODE_COMES.test(lead) && /\d/.test(cores[end]!)))) hit = { from: end, to: end, code: cores[end]! };
  if (!hit) return null;

  const before = words.slice(0, hit.from);
  const after = words.slice(hit.to + 1);
  while (before.length && JOINER.test(before.at(-1)!)) before.pop();
  while (after.length && JOINER.test(after[0]!)) after.shift();
  return { name: [...before, ...after].join(' '), code: hit.code };
}

/**
 * The name and the code in a text: "Fietsslot 4821", "fietsslot: 4821" and "4821 fietsslot" are
 * all Fietsslot and 4821. After a colon anything can be the code ("Wifi oma: zomer", "Kluis:
 * links 23, rechts 14"). Null when no part is clearly the code, or when the text is a note.
 */
export function splitCode(text: string): NamedCode | null {
  // "Fietsslot:4821", without the space, reads the same. Only for the first word: further on the
  // colon may be part of a password ("wifi oma Zomer:2026").
  const flat = text.trim().replace(/[^\S\n]+/g, ' ').replace(/^(\p{L}{3,}):(?=[^\s/]*\d)/u, '$1: ');
  if (!flat || flat.includes('\n') || LINK.test(flat)) return null;
  const label = /^([^:]{1,60}?) ?: (\S.*)$/.exec(flat);
  let found = single(label ? label[2]! : flat);
  if (label) {
    const value = label[2]!;
    if (found) found = { name: `${label[1]} ${found.name}`, code: found.code };
    else if (!value.includes(' ') || /\d/.test(value)) found = { name: label[1]!, code: value };
  }
  if (!found) return null;
  const name = capitalizeFirst(found.name.trim().replace(/[\s,;:=–-]+$/, ''));
  return name.length <= MAX_NAME && found.code.length <= MAX_CODE ? { name, code: found.code } : null;
}

/** Words that say the number is a code. Not "postcode": that is an address. */
const SAYS_CODE =
  /(?<!\p{L})(?:(?!post|zip)\p{L}*codes?|pin|puk|wachtwoord(?:en)?|passwords?|ww|wi-?fi|\p{L}*slot(?:je)?|(?:pad)?lock|\p{L}*kluis(?:je)?|locker|safe|alarm|poort|\p{L}*hek|slagboom|toegang)(?!\p{L})/iu;
/** Words that say the number is something else: a number plate, a customer number, a size, an address, a birthday. */
const SAYS_OTHER =
  /(?<!\p{L})(?:kenteken|nummerbord|plate|\p{L}*(?:nummer|number)|nr|iban|bsn|rekening|tel|telefoon|mobiel|phone|mobile|adres|address|postcode|\p{L}*(?:straat|laan|weg|plein|gracht|street|road)|\p{L}*maat|size|verjaardag|birthday)(?!\p{L})/iu;
const PHONE = /^(?:\+|0)\d{8,12}$/;
const DATE = /^(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|1[0-2])(?:[-/.]\d{2,4})?$/;

/**
 * Filed with the Info prefix and no group: a code, unless its words (or a phone number, a date)
 * say it is another kind of fact. Also when there are several ("alarm aan 1234 uit 5678").
 */
export function isCodeFact(text: string): boolean {
  const found = splitCode(text);
  if (found && (PHONE.test(found.code) || DATE.test(found.code))) return false;
  if (SAYS_CODE.test(text)) return found !== null || (/\d{3}/.test(text) && text.length <= MAX_FACT);
  return found !== null && !SAYS_OTHER.test(text);
}

/**
 * Filed by the sorter, without the prefix: a code only when its words say so ("deurcode schuur
 * 1975"), because here nobody said it is one.
 */
export const saysCode = (text: string): boolean => SAYS_CODE.test(text) && isCodeFact(text);

/**
 * "Fietsslot: 4821": whether the words before the colon name the code itself, not a group on
 * Info. So when nothing but a code follows, or when they say it is a code and one follows in
 * some form ("Wifi oma: zomer", "Kluis: links 23, rechts 14"). "Kantoor: pincode printer 0420"
 * does name a group, and so does "Alarm: installateur 020 …".
 */
export function namesCode(label: string, value: string): boolean {
  if (isCodes(label)) return false;
  const found = splitCode(value);
  if (found && !found.name) return isCodeFact(`${label}: ${value}`);
  return SAYS_CODE.test(label) && (found ? isCodeFact(value) : /^\S+$/.test(value.trim()) || /\d/.test(value)) && !PHONE.test(value.replace(/[^\d+]/g, ''));
}

/**
 * The name of a code that is private, for next to the dots. Only when the code is a plain
 * number: otherwise another word might be the secret, and the name would give it away.
 */
export function safeCodeName(text: string): string {
  const found = splitCode(text);
  return found && /^[\d\s#*-]+$/.test(found.code) ? found.name : '';
}

/**
 * The title of an Info item: a capital first letter, as everywhere, except when the text starts
 * with the code itself ("lente#2024 wifi oma"): there a capital would change the code.
 */
export function factTitle(text: string): string {
  const first = text.trim().split(/\s/)[0] ?? '';
  return canBeCode(first) || splitCode(text)?.code === text.trim() ? text.trim() : capitalizeFirst(text);
}
