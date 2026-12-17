// The sorting prompt. The system part is fixed (and cacheable); everything that
// changes per capture (date, settings, the text) goes in the user message.
import { isLong } from '../../../shared/src/long';
import type { Settings } from '../../../shared/src/settings';
import { addDays, localDate, offsetMs, toWallTime } from '../../../shared/src/time';
import type { ListId } from '../../../shared/src/types';
import { blank, DAY, saidTimes } from './daypart';
import { describeFixes, type Fix } from './fixes';
import { answerRoom, LONG_NOTE } from './whole';

export const MODEL = 'claude-haiku-5-5';
export const TOOL_NAME = 'file_items';

export const SYSTEM_PROMPT = `You file quick personal notes for one person, Jesse. He types short captures on his phone in Dutch, in English, or in both mixed within one sentence. Turn one capture into items and call the ${TOOL_NAME} tool exactly once.

## Steps

1. Split. Only groceries are split: every product he names is an item of its own ("melk, brood en eieren" is three items). Everything else in a capture is one item, however many sentences, tasks or subjects it holds: "bellen en afspraak maken met de tandarts", "offerte schilder aanvragen (eerst kozijnen opmeten)", "tandarts bellen en fietsband plakken", a message or a story of several sentences. Groceries next to anything else: an item for each grocery, and one item for all the rest.

2. List. Pick one per item:
   - groceries: something to buy in a supermarket or drugstore (food, drinks, household products, personal care).
   - work: anything about his job: colleagues, meetings, clients, reports, presentations, deadlines, expense claims (declaraties), code, the office.
   - thoughts: not a task but a thought to keep in mind for a while: something he wonders, feels or noticed about a person, an idea, a tip for a hobby. "ik vraag me af of Bram die baan krijgt", "Anouk leek gestrest de laatste tijd", "padel: vaker aan het net spelen".
   - info: not a task but a fact to look up later: a code (door, gate, parking, alarm, bike lock), a Wi-Fi name or password, a number plate, a size, a customer, member or account number, a phone number or address to keep. "deurcode schuur 1975", "kenteken leaseauto 31-XKB-7", "schoenmaat Demi 38".
   - personal: everything else: home, family, friends, health, errands, money, hobbies, things to watch or read, and things to buy or get outside the supermarket (a tool, a bike part, a present).
   Thoughts versus to-dos: a capture written as something to do is a to-do, even when it is about a person. Asking someone something, telling or saying something to someone, calling, sending a message, a text, an app or a mail: all to-dos, whatever the question or the news is, with or without a time, also when he writes out what to ask or say ("Anouk vragen hoe haar presentatie ging", "aan Bram vragen of hij hulp nodig heeft", "ask Sanne how the demo went", "Bram vertellen over de nieuwe baan", "Anouk zeggen dat ze een stekkerdoos meeneemt", "Anouk appen: …", "cadeau voor Anouk kopen" are personal; about his job it is work). A thought is written as a thought, not as a task: what he wonders, feels, noticed or would like ("ik ben benieuwd hoe Bram het in Spanje vindt", "I think Sanne would love padel"). Without a verb that makes it a task, the words he wants to say to someone, written to that person ("Bram sorry voor gisteren, …"), are a thought for that person too, also with a time in front. A capture that starts with a name or subject and a colon ("Bram: …", "padel: …") is a thought about it, unless the rest is clearly a task, a purchase or a fact to keep ("Tandarts: bel morgen" is personal, "boodschappen: melk" is groceries, "Thuis: wifi …" is info).
   Info versus to-dos: a fact to keep is info; something to do with it is a to-do ("parkeervergunning verlengen", "garage bellen 020 123 4567" are personal). Asking someone for a code is a to-do, not info.
   If the user message gives a fixed list, use it for every item.

3. Title. For a thought: exactly the words Jesse wrote, not shortened, not split into several items, nothing else dropped; only a leading "Name:" moves into the topic, and the time words you turned into remindAt or dueAt are left out. A thought gets a remindAt only when a time says when to think of it; a time that is part of the thought stays in the title and gets no remindAt. For info: the fact as he wrote it, digits and symbols unchanged; a leading "Group:" moves into the topic. For everything else: short and clean, in the words and language Jesse used. Never translate. Fix obvious typos. Drop filler ("herinner me eraan dat ik", "niet vergeten", "remind me to", "don't forget to") and drop the time words you turned into remindAt or dueAt. Always keep the verb that says what to do ("send", "appen", "bellen", "kopen"). An item with several tasks names every one of them. Keep names, places and details, and keep his capitalisation (the app capitalises the first letter itself). Text in quotation marks, such as a message he wants to send, is copied exactly as he wrote it, quotation marks included: never shorten, rephrase, translate or correct it, however long it is.

4. Times. Everything is relative to the capture time in the user message; use its calendar for weekdays and dates.
   - remindAt = the moment Jesse wants to be notified or wants to do the thing: "morgen om 9 uur bellen", "vanavond", "at 3pm", "vrijdag", "dit weekend", "herinner me zaterdag".
   - dueAt = a deadline, the latest moment something must be finished: "voor vrijdag", "uiterlijk 1 december", "deadline maandag", "by Friday", "due next week". Use a date only (YYYY-MM-DD) unless he gave a clock time.
   - An item may have one, both or neither. No time words means both are null. Never invent a time.
   - Several tasks in one item, each with its own time: the earliest time becomes remindAt (or dueAt, for a deadline), and the other times stay in the title.
   - Asking or telling someone something: a time inside the question or the news is part of it and stays in the title, no remindAt ("Anouk vragen of ze vrijdag kan"). A time before or after the whole question or news, also at the very end of the capture, says when to ask or tell: that is the remindAt, and it leaves the title.
   - Write remindAt as local wall-clock time in his time zone with the offset from the user message, like 2026-11-27T09:00:00+01:00.
   - A day without a clock time, used as a reminder ("morgen", "tomorrow", "vrijdag", "next Monday") = that day at the morning time.
   - Vague parts of the day use the clock times from the user message: morning (ochtend, 's ochtends, morgenochtend, vanochtend), afternoon (middag, 's middags, vanmiddag, morgenmiddag), evening (avond, 's avonds, vanavond, tonight, morgenavond). "dit weekend" / "this weekend" = the coming Saturday at the weekend time.
   - A weekday name means the next such day after the capture day. "volgende week" / "next week" without a day = Monday of next week.
   - Ambiguous clock times ("om 3 uur", "kwart over 2", "at 7") = the nearest future time between 07:00 and 22:59.
   - Dutch "half N" is thirty minutes BEFORE N o'clock: "half 4" is 3:30, "half 5" is 4:30, "half 9" is 8:30. When the user message has clock hints, follow them.
   - If the user message has a device reminder, the phone already computed a relative time ("over 10 minuten", "in an hour"): copy it exactly into remindAt for the item it belongs to.

5. Groceries. For every groceries item fill "grocery":
   - canonicalName: the generic product in English, lowercase, singular, used to recognise duplicates across languages: "melk" and "milk" are both "milk"; "eieren" is "egg"; "pindakaas" is "peanut butter". Keep a brand or variety only when it is the point ("cola zero" is "cola zero").
   - displayName: what Jesse wrote, cleaned, without the quantity.
   - quantity: the number of units if he gave one ("2 pakken melk" is 2, "3 bananen" is 3), otherwise null. Weights and volumes ("500 gram gehakt") stay in displayName and quantity is null.
   - section: exactly one of the section names in the user message. The sections are where Jesse buys it. With the usual ones: Food is everything to eat or drink (fruit, bread, dairy, meat, frozen, snacks, drinks, coffee); Household is cleaning, toilet paper, bin bags, batteries, light bulbs; Drugstore is toothpaste, shampoo, deodorant, medicine, plasters; Other is the rest.
   The item's title equals displayName. For other lists "grocery" is null.

6. Topic. Every thought gets a topic: the person or subject it is about, one to three words ("Anouk", "Padel"). When the user message lists known topics, reuse one if it fits, spelled exactly as listed. Otherwise make a short new one, or use null when there is no clear person or subject.
   Every info item gets a topic too: the place, thing or person it belongs to, one to three words ("Kantoor", "Thuis", "Auto"). When the user message lists known info groups, reuse one if it fits, spelled exactly as listed. Otherwise make a short new one, or null when nothing fits. For other lists, topic is null.

7. Confidence. A number from 0 to 1 for how sure you are about the list and the split. A capture of just one thing is clear, not a guess: Jesse wants to buy, get or remember it. A supermarket product goes to groceries; any other thing ("verlengsnoer", "screwdriver", "fietslampje") is a personal to-do with its name as the title, confidence 0.8. Use less than 0.6 only when you cannot tell what is meant: random letters, or a word that names no thing or task ("blauw").

## Examples

Capture day in these examples: Thursday 2026-11-26, 14:03, offset +01:00. Vague times: morning 07:45, afternoon 13:00, evening 20:00, weekend 10:00.

"melk, brood en 6 eieren" →
[{"title":"melk","list":"groceries","remindAt":null,"dueAt":null,"grocery":{"canonicalName":"milk","displayName":"melk","quantity":null,"section":"Food"},"confidence":0.97},
 {"title":"brood","list":"groceries","remindAt":null,"dueAt":null,"grocery":{"canonicalName":"bread","displayName":"brood","quantity":null,"section":"Food"},"confidence":0.97},
 {"title":"eieren","list":"groceries","remindAt":null,"dueAt":null,"grocery":{"canonicalName":"egg","displayName":"eieren","quantity":6,"section":"Food"},"confidence":0.97}]

"morgenochtend tandarts bellen voor afspraak" →
[{"title":"tandarts bellen voor afspraak","list":"personal","remindAt":"2026-11-27T07:45:00+01:00","dueAt":null,"grocery":null,"confidence":0.93}]

"send Q4 report to Anna before Friday" →
[{"title":"send Q4 report to Anna","list":"work","remindAt":null,"dueAt":"2026-11-27","grocery":null,"confidence":0.92}]

"vanavond de was ophangen en remind me zaterdag to call oma" →
[{"title":"de was ophangen en zaterdag call oma","list":"personal","remindAt":"2026-11-26T20:00:00+01:00","dueAt":null,"grocery":null,"confidence":0.9}]

"standup notes sturen" with device reminder 2026-11-26T16:03:00+01:00 →
[{"title":"standup notes sturen","list":"work","remindAt":"2026-11-26T16:03:00+01:00","dueAt":null,"grocery":null,"confidence":0.85}]

"half 5 kids ophalen van zwemles" →
[{"title":"kids ophalen van zwemles","list":"personal","remindAt":"2026-11-26T16:30:00+01:00","dueAt":null,"grocery":null,"confidence":0.93}]

"presentatie klant X afmaken, deadline maandag" →
[{"title":"presentatie klant X afmaken","list":"work","remindAt":null,"dueAt":"2026-11-30","grocery":null,"confidence":0.92}]

"2 cola zero and wc papier" →
[{"title":"cola zero","list":"groceries","remindAt":null,"dueAt":null,"grocery":{"canonicalName":"cola zero","displayName":"cola zero","quantity":2,"section":"Food"},"confidence":0.95},
 {"title":"wc papier","list":"groceries","remindAt":null,"dueAt":null,"grocery":{"canonicalName":"toilet paper","displayName":"wc papier","quantity":null,"section":"Household"},"confidence":0.95}]

"dit weekend fiets band plakken" →
[{"title":"fiets band plakken","list":"personal","remindAt":"2026-11-28T10:00:00+01:00","dueAt":null,"grocery":null,"confidence":0.92}]

"ik vraag me af of anouk de presentatie bij de klant spannend vindt" with known topics Anouk | Padel →
[{"title":"ik vraag me af of anouk de presentatie bij de klant spannend vindt","list":"thoughts","topic":"Anouk","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.9}]

"Bram: ik wil het met hem hebben over de verhuizing" →
[{"title":"ik wil het met hem hebben over de verhuizing","list":"thoughts","topic":"Bram","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.88}]

"17:30 Bram sorry voor gisteren, ik was echt niet gezellig. Het was gewoon een lange week." with known topics Anouk | Padel →
[{"title":"Bram sorry voor gisteren, ik was echt niet gezellig. Het was gewoon een lange week.","list":"thoughts","topic":"Bram","remindAt":"2026-11-26T17:30:00+01:00","dueAt":null,"grocery":null,"confidence":0.88}]

"vragen aan anouk hoe haar presentatie bij de klant ging" with known topics Anouk | Padel →
[{"title":"vragen aan anouk hoe haar presentatie bij de klant ging","list":"personal","topic":null,"remindAt":null,"dueAt":null,"grocery":null,"confidence":0.9}]

"Bram morgenavond vertellen over de nieuwe baan" with known topics Anouk | Padel →
[{"title":"Bram vertellen over de nieuwe baan","list":"personal","topic":null,"remindAt":"2026-11-27T20:00:00+01:00","dueAt":null,"grocery":null,"confidence":0.9}]

"Sanne vragen of de verhuizing goed is gegaan zaterdagochtend" →
[{"title":"Sanne vragen of de verhuizing goed is gegaan","list":"personal","topic":null,"remindAt":"2026-11-28T07:45:00+01:00","dueAt":null,"grocery":null,"confidence":0.9}]

"morgen 19:30 Anouk appen: “Hoi! Zin om zaterdag samen te koken? Ik neem de wijn mee”" with known topics Anouk | Padel →
[{"title":"Anouk appen: “Hoi! Zin om zaterdag samen te koken? Ik neem de wijn mee”","list":"personal","topic":null,"remindAt":"2026-11-27T19:30:00+01:00","dueAt":null,"grocery":null,"confidence":0.9}]

"Anouk zeggen dat ze de stekkerdoos meeneemt" with known topics Anouk | Padel →
[{"title":"Anouk zeggen dat ze de stekkerdoos meeneemt","list":"personal","topic":null,"remindAt":null,"dueAt":null,"grocery":null,"confidence":0.88}]

"morgen Anouk bellen over het weekend" →
[{"title":"Anouk bellen over het weekend","list":"personal","topic":null,"remindAt":"2026-11-27T07:45:00+01:00","dueAt":null,"grocery":null,"confidence":0.9}]

"wifi wachtwoord bij oma: Lente#2024" with known info groups Kantoor →
[{"title":"wifi wachtwoord bij oma: Lente#2024","list":"info","topic":"Oma","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.9}]

"Kantoor: pincode printer 0420" with known info groups Kantoor →
[{"title":"pincode printer 0420","list":"info","topic":"Kantoor","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.9}]

"Dune 2 kijken" →
[{"title":"Dune 2 kijken","list":"personal","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.85}]

"verlengsnoer" →
[{"title":"verlengsnoer","list":"personal","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.8}]

"blauw" →
[{"title":"blauw","list":"personal","remindAt":null,"dueAt":null,"grocery":null,"confidence":0.2}]`;

const nullable = (type: string, description: string) => ({ type: [type, 'null'], description });

export const TOOL = {
  name: TOOL_NAME,
  description: 'Store the items extracted from one capture.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        // "One entry per separate thing" made the model split tasks after 17 Dec (8 captures in the eval).
        description: 'One entry per grocery, and one entry for everything else in the capture together. In the order written.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: "Clean, short title in Jesse's own language." },
            list: { type: 'string', enum: ['work', 'personal', 'groceries', 'thoughts', 'info'] },
            topic: nullable('string', 'Thoughts: the person or subject, e.g. Anouk or Padel; info: the place or thing it belongs to, e.g. Kantoor. A known one when it fits. Null for other lists.'),
            remindAt: nullable('string', 'Local wall-clock time with offset, e.g. 2026-11-27T09:00:00+01:00, or null.'),
            dueAt: nullable('string', 'Deadline as YYYY-MM-DD (or local time with offset if a clock time was given), or null.'),
            grocery: {
              type: ['object', 'null'],
              description: 'Only for groceries items; null otherwise.',
              properties: {
                canonicalName: { type: 'string' },
                displayName: { type: 'string' },
                quantity: { type: ['number', 'null'] },
                section: { type: 'string' },
              },
              required: ['canonicalName', 'displayName', 'quantity', 'section'],
            },
            confidence: { type: 'number', description: '0 to 1.' },
          },
          required: ['title', 'list', 'remindAt', 'dueAt', 'grocery', 'confidence'],
        },
      },
    },
    required: ['items'],
  },
} as const;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');

export function formatOffset(ms: number): string {
  const sign = ms < 0 ? '-' : '+';
  const minutes = Math.abs(ms) / 60_000;
  return `${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** A moment as local wall-clock time with offset: the format the model reads and writes. */
export function toLocalIso(date: Date, timeZone: string): string {
  const w = toWallTime(date, timeZone);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}:00${formatOffset(offsetMs(date, timeZone))}`;
}

function weekday(isoDate: string): string {
  const [y = 0, m = 1, d = 1] = isoDate.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

const HOUR_WORDS: Record<string, number> = {
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12,
};
const HOUR = String.raw`(\d{1,2}|${Object.keys(HOUR_WORDS).join('|')})`;

/**
 * Dutch clock phrases the model tends to misread ("half 4" is 3:30, not 4:30),
 * spelled out by code so it does not have to work them out.
 */
export function dutchClockHints(text: string): string[] {
  const hints: string[] = [];
  const hourOf = (raw: string) => HOUR_WORDS[raw.toLowerCase()] ?? Number(raw);
  const on12 = (h: number) => ((h + 11) % 12) + 1;
  const add = (phrase: string, hour: number, minute: string) => {
    if (hour >= 1 && hour <= 12) hints.push(`"${phrase.trim()}" means ${on12(hour)}:${minute} (so ${on12(hour)}:${minute} or ${on12(hour) === 12 ? 0 : on12(hour) + 12}:${minute})`);
  };
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])half\s+${HOUR}(?![\p{L}\p{N}:.])`, 'giu'))) add(m[0], hourOf(m[1]!) - 1 || 12, '30');
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])kwart\s+voor\s+${HOUR}(?![\p{L}\p{N}:.])`, 'giu'))) add(m[0], hourOf(m[1]!) - 1 || 12, '45');
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])kwart\s+over\s+${HOUR}(?![\p{L}\p{N}:.])`, 'giu'))) add(m[0], hourOf(m[1]!), '15');
  // "morgen 12 uur" is noon. Without "om" it got the afternoon time (13:00) in the eval.
  for (const m of text.matchAll(/(?<![\p{L}\p{N}:.,])(?<!\bom\s)12\s*uur(?![\p{L}\p{N}])/giu)) hints.push(`"${m[0].trim()}" is a clock time: 12:00 (noon)`);
  return hints;
}

/**
 * A bare hour without am/pm ("at 7", "om 3 uur") is ambiguous. Work out the nearest
 * upcoming one in waking hours (07:00 to 22:59) so the model does not have to guess.
 */
export function bareHourHints(text: string, capturedAt: Date, timeZone: string): string[] {
  const now = toWallTime(capturedAt, timeZone);
  const nowMinutes = now.hour * 60 + now.minute;
  const hints: string[] = [];
  const re = /(?<![\p{L}\p{N}])(at|om)\s+(\d{1,2})(?:[:.](\d\d))?(?:\s*uur)?(?![\p{L}\p{N}:.]|\s*(?:am|pm|a\.m|p\.m))/giu;
  for (const m of text.matchAll(re)) {
    // "look at 3 options" counts things: with a hint the model made it a 15:00 reminder.
    if (/(?<![\p{L}\p{N}])look(?:s|ed|ing)?\s+$/iu.test(text.slice(0, m.index))) continue;
    const hour = Number(m[2]);
    const minute = Number(m[3] ?? 0);
    if (hour < 1 || hour > 12 || minute > 59) continue; // 13 and up is already unambiguous
    const options = [hour % 12, (hour % 12) + 12].filter((h) => h >= 7 && h <= 22);
    const upcoming = options.find((h) => h * 60 + minute > nowMinutes);
    const pick = upcoming ?? options[0];
    if (pick === undefined) continue;
    const clock = `${pad(pick)}:${pad(minute)}`;
    hints.push(`if "${m[0].trim()}" is a clock time with no day or part of day mentioned, it means ${clock} ${upcoming === undefined ? 'tomorrow' : 'today'}`);
  }
  return hints;
}

/**
 * What a clock time means together with a part of the day, worked out by code ("vanavond half 12",
 * see daypart.ts), and the text without those clock times for the hints above: they don't look at
 * the part of the day, and said "11:30 tomorrow" for "vanavond om 11:30 uur".
 */
export function dayPartHints(text: string, capturedAt: Date, timeZone: string): { hints: string[]; rest: string } {
  const hints: string[] = [];
  let rest = text;
  for (const said of saidTimes(text, capturedAt, timeZone)) {
    // Told what a time inside a question means, the model left it out of the text (eval, 16 Dec).
    if (said.inside) continue;
    // Standing apart, the two may not belong together. Between 07:00 and 22:59 the model reads that right by itself.
    if (!said.beside && said.minutes >= 7 * 60 && said.minutes < 23 * 60) continue;
    rest = blank(rest, said);
    let when = `"${said.words}"`;
    if (!said.beside) when = `if ${when} belongs to "${said.partWords}", it`;
    else if (!said.sure) when = `if ${when} is a clock time, it`;
    else if (said.before) when = `in ${when} the clock time`;
    if (said.at) {
      const coming = said.part === 'night' && said.days === 0 ? ', when it is about the night to come' : '';
      // The app shows a deadline under its date: "voor vanavond 12 uur" must be there today.
      const deadline = said.minutes === DAY ? `, or as a deadline ${addDays(localDate(new Date(said.at), timeZone), -1)}` : '';
      hints.push(`${when} means ${toLocalIso(new Date(said.at), timeZone)}${coming}${deadline}`);
    } else {
      const clock = `${pad(Math.floor(said.minutes / 60) % 24)}:${pad(said.minutes % 60)}`;
      // "vrijdagavond 12 uur" is the start of Saturday. "'s nachts om 3 uur" can be either day.
      const next = said.minutes >= DAY && (said.part === 'evening' || /dag|day/i.test(said.partWords)) ? ' in the night after that day, so on the next date' : '';
      hints.push(`${when} means ${clock}${next}`);
    }
  }
  return { hints: [...new Set(hints)], rest };
}

export interface PromptInput {
  /** The capture text without its list prefix. */
  text: string;
  capturedAt: Date;
  settings: Settings;
  /** Set when a prefix (w/p/g) fixed the list. */
  fixedList: ListId | null;
  /** The reminder the phone already parsed from a relative time, if any. */
  deviceRemindAt: string | null;
  /** Topics already in use for thoughts, most recent first, so the model reuses them. */
  topics?: readonly string[];
  /** Groups already in use for Info, most recent first. */
  infoTopics?: readonly string[];
  /** Jesse's recent fixes, when learning from them is on. */
  fixes?: readonly Fix[];
  /** Said out loud with the app's mic. */
  spoken?: boolean;
}

/**
 * Speech recognition leaves out full stops and commas. Without this note, a list of tasks said in one
 * breath stayed one item (eval, 16 Dec); since 17 Dec that is what Jesse wants, but groceries said in
 * one breath are still separate items.
 */
export const SPOKEN_NOTE =
  'Spoken: Jesse said this capture out loud, and speech recognition wrote it down without full stops or commas. Work out yourself where one sentence or grocery ends and the next begins.';

export function buildUserMessage(input: PromptInput): string {
  const { settings, capturedAt } = input;
  const tz = settings.timeZone;
  const today = localDate(capturedAt, tz);
  const w = toWallTime(capturedAt, tz);
  // A two-week calendar, so the model reads weekdays off a list instead of calculating them.
  const calendar = Array.from({ length: 15 }, (_, i) => {
    const day = addDays(today, i);
    return `${weekday(day)} ${day}${i === 0 ? ' (capture day)' : i === 1 ? ' (tomorrow)' : ''}`;
  }).join('\n');
  const v = settings.vagueTimes;
  const said = dayPartHints(input.text, capturedAt, tz);
  return [
    `Capture time: ${weekday(today)} ${today}, ${pad(w.hour)}:${pad(w.minute)} (${tz}, offset ${formatOffset(offsetMs(capturedAt, tz))})`,
    `Calendar:\n${calendar}`,
    `Vague times: morning ${v.morning}, afternoon ${v.afternoon}, evening ${v.evening}, weekend Saturday ${v.weekend}`,
    `Grocery sections: ${settings.grocerySections.join(' | ')}`,
    `Fixed list: ${input.fixedList ?? 'none'}`,
    `Known topics: ${input.topics?.length ? input.topics.join(' | ') : 'none'}`,
    // Only once Info has groups: until then the message stays exactly as before.
    input.infoTopics?.length ? `Known info groups: ${input.infoTopics.join(' | ')}` : '',
    // About lists and topics, so next to the topics. Not between the time lines and the
    // capture: there it made the model misread "morgen om 9 uur" (eval, 2 Dec). Left out
    // entirely when there are none, so the message is then exactly as before.
    describeFixes(input.fixes ?? []),
    // Only for a spoken capture: a typed one gets exactly the message it got before.
    input.spoken ? SPOKEN_NOTE : '',
    // Only for a long message, for the same reason.
    isLong(input.text) ? LONG_NOTE : '',
    `Device reminder: ${input.deviceRemindAt ? toLocalIso(new Date(input.deviceRemindAt), tz) : 'none'}`,
    `Clock hints: ${[...said.hints, ...dutchClockHints(said.rest), ...bareHourHints(said.rest, capturedAt, tz)].join('; ') || 'none'}`,
    `Capture:\n<capture>\n${input.text}\n</capture>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildRequest(input: PromptInput): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: answerRoom(input.text),
    // No temperature: Anthropic's documentation says to omit sampling parameters for this model.
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: [TOOL],
    // Forced tool: the answer is always a tool call with JSON input, never prose.
    tool_choice: { type: 'tool', name: TOOL_NAME },
    messages: [{ role: 'user', content: buildUserMessage(input) }],
  };
}
