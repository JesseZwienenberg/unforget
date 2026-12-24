// The eval set: realistic captures with what we expect back. Run against the real
// model with the "Eval" workflow; used to tune the prompt. Never run in CI.
//
// Every case is captured at the same moment, Thursday 26 November 2026, 14:03 in
// Amsterdam, unless it says `at`. Only the fields given in `expect` are checked.
import type { Fix } from '../worker/src/sort/fixes';
import type { ListId } from '../shared/src/types';

export const CAPTURED_AT = '2026-11-26T13:03:00.000Z';

export interface ExpectedItem {
  list: ListId;
  /** Lowercase text the title must contain. */
  title?: string;
  /** Lowercase texts the title must all contain (one item that holds several tasks). */
  titleHas?: string[];
  /** Lowercase text the title must start with. */
  titleStart?: string;
  /** Text the title must contain exactly, capitals and symbols included (Info: codes are kept as typed). */
  titleExact?: string;
  /** The title must be the whole capture, word for word (a long message). */
  whole?: true;
  /** Lowercase text the title must not contain (time words that became the reminder). */
  titleLacks?: string[];
  /** Local "YYYY-MM-DD HH:MM", or null for "must have none". */
  remindAt?: string | null;
  /** "YYYY-MM-DD", or null for "must have none". */
  dueAt?: string | null;
  /** The local date that must appear as either the reminder or the deadline. */
  onDate?: string;
  /** Accepted canonical names. */
  canonical?: string[];
  section?: string[];
  quantity?: number | null;
  unsorted?: boolean;
  /** For thoughts and Info: the topic, compared without regard to case; null for "must have none". */
  topic?: string | null;
  /** For Info: a topic it must not get. */
  topicNot?: string;
}

export interface EvalCase {
  text: string;
  expect: ExpectedItem[];
  /** Topics already in use; KNOWN_TOPICS when left out. */
  topics?: string[];
  /** Info groups already in use; KNOWN_INFO_GROUPS when left out. */
  infoTopics?: string[];
  /** Jesse's earlier fixes, as the sorter gets them when learning from fixes is on; none when left out. */
  fixes?: Fix[];
  /** Said with the app's mic, as speech recognition wrote it. */
  spoken?: boolean;
  /** When it was captured; CAPTURED_AT when left out. */
  at?: string;
}

/** The same Thursday, 21:15: the usual evening time (20:00) is over. */
const LATE = '2026-11-26T20:15:00.000Z';

/** A real capture (1 Dec) that was filed as a thought instead of a to-do with a reminder. */
const ANOUK_MESSAGE =
  'Hey are you free this weekend because I was wondering if you would want to do something together. Maybe we could go for a run and go to a restaurant in the evening? Or maybe something else if you have better ideas.';

/** The topics every case starts with, like Jesse's real list. */
export const KNOWN_TOPICS = ['Anouk', 'Padel'];
/** The Info groups every case starts with: Codes, as on Jesse's phone, and the office, where Info began. */
export const KNOWN_INFO_GROUPS = ['Codes', 'Kantoor'];

const g = (title: string, canonical: string[], section: string[], quantity: number | null = null): ExpectedItem => ({
  list: 'groceries',
  title,
  canonical,
  section,
  quantity,
  remindAt: null,
  dueAt: null,
});

/** A realistic set of fixes: the sorter always gets all recent ones, not only the one that matters. */
const FIXES: Fix[] = [
  { text: 'Jeroen bellen', title: 'Jeroen bellen', sortedList: 'personal', sortedTopic: null, list: 'work', topic: null },
  { text: 'schroevendraaier', title: 'Schroevendraaier', sortedList: 'personal', sortedTopic: null, list: 'groceries', topic: null },
  { text: 'idee voor een app die planten water geeft', title: 'Idee voor een app die planten water geeft', sortedList: 'thoughts', sortedTopic: null, list: 'thoughts', topic: 'Side projects' },
  { text: 'Sanne vragen hoe de demo ging', title: 'Sanne vragen hoe de demo ging', sortedList: 'personal', sortedTopic: null, list: 'work', topic: null },
];
const WITH_FIXES = { fixes: FIXES, topics: [...KNOWN_TOPICS, 'Side projects'] };

export const CASES: EvalCase[] = [
  // --- groceries: single, lists, quantities, mixed languages
  { text: 'ketchup', expect: [g('ketchup', ['ketchup'], ['Food'])] },
  { text: 'bananen', expect: [g('banan', ['banana'], ['Food'])] },
  {
    text: 'kaas, yoghurt en 2 komkommers',
    expect: [g('kaas', ['cheese'], ['Food']), g('yoghurt', ['yogurt', 'yoghurt'], ['Food']), g('komkommer', ['cucumber'], ['Food'], 2)],
  },
  { text: 'wc eend en afwasmiddel', expect: [g('wc eend', ['toilet cleaner', 'wc eend', 'toilet duck'], ['Household']), g('afwasmiddel', ['dish soap', 'dishwashing liquid', 'washing-up liquid'], ['Household'])] },
  {
    text: 'tandpasta shampoo deodorant',
    expect: [g('tandpasta', ['toothpaste'], ['Drugstore']), g('shampoo', ['shampoo'], ['Drugstore']), g('deodorant', ['deodorant'], ['Drugstore'])],
  },
  { text: 'g 3 blikken tomaten', expect: [{ list: 'groceries', title: 'tomaten', quantity: 3, section: ['Food'] }] },
  {
    text: "pak havermelk, coffee beans en 2 avocado's",
    expect: [
      { list: 'groceries', title: 'havermelk', canonical: ['oat milk'] },
      { list: 'groceries', title: 'coffee', canonical: ['coffee bean', 'coffee beans', 'coffee'] },
      g('avocado', ['avocado'], ['Food'], 2),
    ],
  },
  {
    text: 'kip, rijst en doe ook maar chips',
    expect: [g('kip', ['chicken'], ['Food']), g('rijst', ['rice'], ['Food']), g('chips', ['chips', 'potato chips', 'crisps', 'chip', 'potato chip', 'crisp'], ['Food'])],
  },
  { text: 'diepvriespizza, cola en een zak chips', expect: [g('pizza', ['frozen pizza', 'pizza'], ['Food']), g('cola', ['cola', 'coke'], ['Food']), g('chips', ['chips', 'potato chips', 'crisps', 'chip', 'potato chip', 'crisp'], ['Food'])] },
  { text: 'een komkommer en een paprika', expect: [g('komkommer', ['cucumber'], ['Food']), g('paprika', ['bell pepper', 'pepper', 'paprika', 'sweet pepper', 'capsicum'], ['Food'])] },
  { text: 'vuilniszakken en zonnebrand', expect: [g('vuilniszak', ['bin bag', 'trash bag', 'garbage bag', 'bin bags', 'trash bags', 'garbage bags'], ['Household']), g('zonnebrand', ['sunscreen', 'sun cream', 'sunblock'], ['Drugstore'])] },
  // Something with a time is a to-do, never a grocery (Jesse, 24 Dec).
  { text: '20:30 bakpapier kopen', expect: [{ list: 'personal', titleHas: ['bakpapier', 'kopen'], titleLacks: ['20:30'], remindAt: '2026-11-26 20:30' }] },
  { text: 'morgen melk en eieren halen', expect: [{ list: 'personal', titleHas: ['melk', 'eieren', 'halen'], titleLacks: ['morgen'], remindAt: '2026-11-27 07:45' }] },
  { text: 'buy batteries at 5pm', expect: [{ list: 'personal', title: 'batteries', remindAt: '2026-11-26 17:00' }] },
  { text: 'over een uur brood', expect: [{ list: 'personal', title: 'brood', remindAt: '2026-11-26 15:03' }] },
  { text: 'paracetamol en pleisters', expect: [g('paracetamol', ['paracetamol', 'acetaminophen'], ['Drugstore']), g('pleister', ['bandage', 'plaster', 'band-aid', 'adhesive bandage'], ['Drugstore'])] },

  // --- reminders: explicit and vague times
  { text: 'morgen om 9 uur garage bellen', expect: [{ list: 'personal', title: 'garage bellen', remindAt: '2026-11-27 09:00', dueAt: null }] },
  { text: 'vanavond vuilnis buiten zetten', expect: [{ list: 'personal', title: 'vuilnis buiten zetten', remindAt: '2026-11-26 20:00', dueAt: null }] },
  { text: 'remind me tomorrow morning to email Sarah about the contract', expect: [{ list: 'work', title: 'email sarah', remindAt: '2026-11-27 07:45', dueAt: null }] },
  { text: 'dit weekend schuur opruimen', expect: [{ list: 'personal', title: 'schuur opruimen', remindAt: '2026-11-28 10:00' }] },
  { text: 'dinsdag 14:00 call met leverancier', expect: [{ list: 'work', title: 'call met leverancier', remindAt: '2026-12-01 14:00' }] },
  { text: 'half 4 Lisa ophalen van school', expect: [{ list: 'personal', title: 'lisa ophalen', remindAt: '2026-11-26 15:30' }] },
  { text: 'morgen half negen tandarts', expect: [{ list: 'personal', title: 'tandarts', remindAt: '2026-11-27 08:30' }] },
  { text: 'kwart voor 6 trein halen', expect: [{ list: 'personal', title: 'trein halen', remindAt: '2026-11-26 17:45' }] },
  { text: 'vrijdag kwart over 8 standup with the new team', expect: [{ list: 'work', title: 'standup', remindAt: '2026-11-27 08:15' }] },
  { text: 'at 7 pick up the pizza', expect: [{ list: 'personal', title: 'pizza', remindAt: '2026-11-26 19:00' }] },
  { text: 'om 3 uur de loodgieter bellen', expect: [{ list: 'personal', title: 'loodgieter bellen', remindAt: '2026-11-26 15:00' }] },
  { text: 'look at 3 options for a new laptop', expect: [{ list: 'personal', title: 'options', remindAt: null, dueAt: null }] },
  // A number that counts things, and noon without "om" (eval misses, 14 Dec)
  { text: 'look at 2 quotes for the new roof', expect: [{ list: 'personal', title: 'quotes', remindAt: null, dueAt: null }] },
  { text: 'zaterdag 12 uur Bram ophalen van het station', expect: [{ list: 'personal', title: 'bram ophalen', remindAt: '2026-11-28 12:00' }] },
  { text: 'zaterdag om 11 uur kapper', expect: [{ list: 'personal', title: 'kapper', remindAt: '2026-11-28 11:00' }] },
  { text: 'call the plumber tomorrow afternoon about de lekkage', expect: [{ list: 'personal', title: 'plumber', remindAt: '2026-11-27 13:00' }] },
  { text: 'vanmiddag om 4 uur tandarts', expect: [{ list: 'personal', title: 'tandarts', remindAt: '2026-11-26 16:00' }] },
  { text: 'volgende week dinsdag APK auto', expect: [{ list: 'personal', title: 'apk', remindAt: '2026-12-01 07:45' }] },
  { text: 'morgen oma bellen', expect: [{ list: 'personal', title: 'oma bellen', remindAt: '2026-11-27 07:45', dueAt: null }] },

  // --- late in the evening, at night and early in the morning: a clock time with a part of the day
  // (Jesse, 16 Dec: "vanavond half 12" became 11:30 in the morning once, and 20:00 the next day once).
  { text: 'vanavond half 12 de oven uitzetten', expect: [{ list: 'personal', title: 'oven', titleLacks: ['half', '12'], remindAt: '2026-11-26 23:30' }] },
  { text: 'herinner me vanavond half twaalf aan mijn medicijnen', expect: [{ list: 'personal', title: 'medicijnen', remindAt: '2026-11-26 23:30' }], at: LATE, spoken: true },
  // As speech recognition may write it: this became 11:30 the next morning,
  { text: 'de was uit de machine halen vanavond om 11:30 uur', expect: [{ list: 'personal', title: 'was', remindAt: '2026-11-26 23:30' }], at: LATE, spoken: true },
  // this 22:59,
  { text: 'vanavond 11 uur de vaatwasser aanzetten', expect: [{ list: 'personal', title: 'vaatwasser', remindAt: '2026-11-26 23:00' }], at: LATE },
  // this 20:00,
  { text: 'om 11 uur vanavond Bram bellen', expect: [{ list: 'personal', title: 'bram bellen', remindAt: '2026-11-26 23:00' }] },
  // and this 12:00 in the afternoon.
  { text: 'vanavond 12 uur de taart uit de vriezer halen', expect: [{ list: 'personal', title: 'taart', remindAt: '2026-11-27 00:00' }] },
  { text: 'vanavond de vaatwasser aanzetten om kwart voor 12', expect: [{ list: 'personal', title: 'vaatwasser', remindAt: '2026-11-26 23:45' }], at: LATE },
  { text: 'take out the bins tonight at 11:30', expect: [{ list: 'personal', title: 'bins', remindAt: '2026-11-26 23:30' }] },
  { text: 'vannacht om 3 uur naar de maansverduistering kijken', expect: [{ list: 'personal', title: 'maansverduistering', remindAt: '2026-11-27 03:00' }] },
  { text: 'morgenochtend half 7 de vuilnis buiten zetten', expect: [{ list: 'personal', title: 'vuilnis', remindAt: '2026-11-27 06:30' }] },
  { text: 'zaterdagavond 11 uur Demi ophalen van het station', expect: [{ list: 'personal', title: 'demi ophalen', remindAt: '2026-11-28 23:00' }] },
  { text: 'vanavond voor 11 uur de planten water geven', expect: [{ list: 'personal', title: 'planten', onDate: '2026-11-26' }] },
  { text: 'uiterlijk vanavond 12 uur de belastingaangifte indienen', expect: [{ list: 'personal', title: 'belastingaangifte', dueAt: '2026-11-26' }] },
  // ...while a clock time that is about something else stays in the text.
  { text: 'vanavond Bram bellen over de afspraak om 11 uur', expect: [{ list: 'personal', title: '11 uur', remindAt: '2026-11-26 20:00' }] },
  { text: 'Anouk vragen of ze vanavond om 11 uur nog wakker is', expect: [{ list: 'personal', title: '11 uur' }] },

  // --- relative times and prefixes (handled on the phone, must survive sorting)
  { text: 'over 20 minuten was uit de machine halen', expect: [{ list: 'personal', title: 'was uit de machine halen', remindAt: '2026-11-26 14:23' }] },
  { text: 'w over een uur Jan terugbellen', expect: [{ list: 'work', title: 'jan terugbellen', remindAt: '2026-11-26 15:03' }] },
  { text: 'p sportschool opzeggen', expect: [{ list: 'personal', title: 'sportschool opzeggen', remindAt: null, dueAt: null }] },

  // --- deadlines
  { text: 'voor vrijdag declaraties indienen', expect: [{ list: 'work', title: 'declaraties indienen', remindAt: null, dueAt: '2026-11-27' }] },
  { text: 'reiskosten van oktober declareren', expect: [{ list: 'work', title: 'reiskosten', remindAt: null, dueAt: null }] },
  { text: 'book flights to Lisbon by next Friday', expect: [{ list: 'personal', title: 'book flights to lisbon', remindAt: null, dueAt: '2026-12-04' }] },
  { text: 'huur overmaken uiterlijk de 30e', expect: [{ list: 'personal', title: 'huur overmaken', dueAt: '2026-11-30' }] },
  {
    text: 'kwartaalrapport afmaken deadline 1 december, herinner me maandagochtend',
    expect: [{ list: 'work', title: 'kwartaalrapport afmaken', remindAt: '2026-11-30 07:45', dueAt: '2026-12-01' }],
  },
  { text: 'review PR van Daan before lunch tomorrow', expect: [{ list: 'work', title: 'review pr van daan', onDate: '2026-11-27' }] },

  // --- several tasks, undated, unclear. Since 17 Dec only groceries are split (Jesse): everything
  // else in a capture is one item, and its earliest time is the reminder.
  {
    text: 'sprint review slides maken en morgen 10:00 standup niet vergeten',
    expect: [{ list: 'work', titleHas: ['slides', 'standup'], remindAt: '2026-11-27 10:00' }],
  },
  { text: 'nieuwe serie kijken: Severance', expect: [{ list: 'personal', title: 'severance', remindAt: null, dueAt: null }] },
  { text: 'bellen en afspraak maken met de fysio', expect: [{ list: 'personal', title: 'fysio', remindAt: null, dueAt: null }] },
  // Split only when it is really obvious (Jesse, 7 Dec: this real capture became two items).
  // Details in brackets, after a colon or a dash, and steps toward one goal stay one item.
  { text: 'W koppelmaatjes uitzoeken (Mevrouw Jansen bellen)', expect: [{ list: 'work', title: 'koppelmaatjes', titleExact: 'Jansen' }] },
  { text: 'tandarts bellen (vragen naar de rekening), maandag 9:00', expect: [{ list: 'personal', title: 'rekening', remindAt: '2026-11-30 09:00' }] },
  { text: 'call the bank about my card (ask for Pieter)', expect: [{ list: 'personal', title: 'pieter' }] },
  { text: 'verjaardagsfeest Demi regelen: taart bestellen, slingers kopen', expect: [{ list: 'personal', title: 'slingers' }] },
  { text: 'nieuwe laptop uitzoeken - reviews lezen en prijzen vergelijken', expect: [{ list: 'personal', title: 'prijzen' }] },
  { text: 'offerte van de nieuwe klant doorlezen en daarna terugmailen', expect: [{ list: 'work', title: 'terugmailen' }] },
  // Unrelated chores stay one item too, also each with its own time (until 17 Dec they were split).
  { text: 'tandarts bellen, fietsband plakken en Dune 2 kijken', expect: [{ list: 'personal', titleHas: ['tandarts', 'fiets', 'dune'] }] },
  { text: 'w morgen 9:00 Jeroen bellen en maandag declaraties indienen', expect: [{ list: 'work', titleHas: ['jeroen', 'declaraties'], remindAt: '2026-11-27 09:00' }] },
  { text: 'Fietsband plakken. Het ventiel lekt ook, dus een nieuw ventiel kopen.', expect: [{ list: 'personal', titleHas: ['fietsband', 'ventiel'] }] },
  // ...while groceries next to them are still split off.
  {
    text: 'melk en brood, en morgen de fietsband plakken en Bram bellen',
    expect: [g('melk', ['milk'], ['Food']), g('brood', ['bread'], ['Food']), { list: 'personal', titleHas: ['fiets', 'bram'], remindAt: '2026-11-27 07:45' }],
  },
  { text: 'fgdh', expect: [{ list: 'personal', unsorted: true }] },
  // A single thing that is not from the supermarket: a Personal to-do, not "unsorted" (Jesse, 2 Dec).
  { text: 'schroevendraaier', expect: [{ list: 'personal', title: 'schroevendraaier', unsorted: false, remindAt: null, dueAt: null }] },
  { text: 'screwdriver', expect: [{ list: 'personal', title: 'screwdriver', unsorted: false }] },
  { text: 'lampje fiets', expect: [{ list: 'personal', title: 'lamp', unsorted: false }] },
  { text: 'boormachine lenen van Bram', expect: [{ list: 'personal', title: 'boormachine', unsorted: false }] },
  // ...while one supermarket product is still a grocery.
  { text: 'batterijen', expect: [g('batterij', ['battery', 'batteries'], ['Household', 'Other'])] },

  // --- thoughts: written as a thought (wondering, feeling, noticing, an idea), under a topic
  { text: 'ik vraag me af hoe het met Anouk gaat', expect: [{ list: 'thoughts', topic: 'Anouk', remindAt: null }] },
  { text: 'ik vind het echt leuk hoe spontaan anouk is, wil ik haar een keer zeggen', expect: [{ list: 'thoughts', topic: 'Anouk', title: 'spontaan' }] },
  { text: 'Bram leek vandaag echt gestrest', expect: [{ list: 'thoughts', topic: 'Bram', title: 'gestrest', remindAt: null }] },
  { text: 'I wonder if Anouk liked the concert', expect: [{ list: 'thoughts', topic: 'Anouk', title: 'concert', remindAt: null }] },
  { text: 'Anouk: vrijdag samen naar de film?', expect: [{ list: 'thoughts', topic: 'Anouk', title: 'samen naar de film', remindAt: null }] },
  { text: 'padel tip: bij de bandeja de bal meer zijwaarts raken', expect: [{ list: 'thoughts', topic: 'Padel', title: 'bandeja' }] },
  { text: 'padel: vaker aan het net na een goede lob', topics: [], expect: [{ list: 'thoughts', topic: 'Padel', title: 'aan het net' }] },
  { text: 'Bram leek gestrest vandaag. En Sanne was juist heel vrolijk, benieuwd of ze die baan heeft.', expect: [{ list: 'thoughts', titleHas: ['gestrest', 'vrolijk'], remindAt: null }] },
  // What he wants to say to someone, written to that person without a verb that makes it a task,
  // is one thought for that person; a time in front is the reminder (Jesse, 17 Dec: a message like
  // this became two items, and must be a thought. These are made up; his own stays out of the repo).
  {
    text: '9:00 Sanne nog bedankt voor de lift gisteren. Zonder jou had ik die trein nooit gehaald, echt top.',
    expect: [{ list: 'thoughts', topic: 'Sanne', titleStart: 'sanne nog bedankt', title: 'echt top', titleLacks: ['9:00'], remindAt: '2026-11-27 09:00' }],
    at: LATE,
  },
  { text: 'Demi sorry dat ik je verjaardag vergeten ben. Ik maak het goed met een etentje, beloofd.', expect: [{ list: 'thoughts', topic: 'Demi', titleHas: ['verjaardag', 'beloofd'], remindAt: null }] },
  { text: 'Anouk thanks for listening yesterday, I really needed that. Sorry for going on about work for so long.', expect: [{ list: 'thoughts', topic: 'Anouk', titleHas: ['listening', 'so long'], remindAt: null }] },

  // --- asking or telling someone something is a to-do, never a thought (Jesse, 11 Dec)
  { text: 'vragen aan Anouk hoe haar presentatie ging', expect: [{ list: 'personal', topic: null, title: 'presentatie', remindAt: null }] },
  { text: 'aan Bram vragen of hij nog hulp nodig heeft met verhuizen', expect: [{ list: 'personal', topic: null, title: 'verhuizen' }] },
  { text: 'tell Anouk about the concert tickets idea', expect: [{ list: 'personal', topic: null, title: 'concert' }] },
  // A time before or after the question says when to ask: the reminder, out of the title (Jesse's capture, 11 Dec)...
  {
    text: 'Anouk vragen of haar plantenproject goed gaat morgen 12 uur',
    expect: [{ list: 'personal', topic: null, titleStart: 'anouk vragen of haar plantenproject goed gaat', titleLacks: ['morgen', '12'], remindAt: '2026-11-27 12:00' }],
  },
  { text: 'Om 5 uur Demi vragen of het allemaal gelukt is', expect: [{ list: 'personal', topic: null, titleStart: 'demi vragen of het allemaal gelukt is', titleLacks: ['5 uur'], remindAt: '2026-11-26 17:00' }] },
  { text: 'Anouk vanavond vertellen over het nieuwe project', expect: [{ list: 'personal', topic: null, title: 'anouk vertellen over het nieuwe project', remindAt: '2026-11-26 20:00' }] },
  { text: 'tomorrow morning ask Bram how the move went', expect: [{ list: 'personal', topic: null, titleStart: 'ask bram how the move went', remindAt: '2026-11-27 07:45' }] },
  { text: 'Pieter vragen hoe het met zijn vader is vanavond', expect: [{ list: 'personal', topic: null, titleStart: 'pieter vragen hoe het met zijn vader is', titleLacks: ['vanavond'], remindAt: '2026-11-26 20:00' }] },
  // ...and a time inside the question is part of it.
  { text: 'vragen aan Anouk of ze vrijdag kan', expect: [{ list: 'personal', topic: null, title: 'vrijdag', remindAt: null }] },
  {
    text: 'melk halen en Anouk vragen hoe haar presentatie ging',
    expect: [g('melk', ['milk'], ['Food']), { list: 'personal', topic: null, title: 'presentatie' }],
  },

  // --- to-dos about a person stay to-dos
  { text: 'zaterdag cadeau voor Anouk regelen', expect: [{ list: 'personal', title: 'cadeau', onDate: '2026-11-28', topic: null }] },
  { text: 'Anouk bellen over kerst', expect: [{ list: 'personal', title: 'anouk bellen', topic: null }] },
  { text: 'Tandarts: morgen om 9 uur bellen', expect: [{ list: 'personal', title: 'tandarts', remindAt: '2026-11-27 09:00', topic: null }] },
  { text: 'boodschappen: melk en eieren', expect: [g('melk', ['milk'], ['Food']), g('eier', ['egg'], ['Food'])] },

  // --- a message to send is a to-do; the words in quotation marks stay exactly as typed
  {
    text: `Tomorrow 18:00 send Anouk message: "${ANOUK_MESSAGE}"`,
    expect: [{ list: 'personal', titleStart: 'send anouk', title: ANOUK_MESSAGE.toLowerCase(), remindAt: '2026-11-27 18:00', topic: null }],
  },
  {
    text: 'vanavond om 9 uur Anouk appen: "Hoe ging je presentatie? Ik ben benieuwd!"',
    expect: [{ list: 'personal', titleStart: 'anouk appen', title: 'hoe ging je presentatie? ik ben benieuwd!', remindAt: '2026-11-26 21:00', topic: null }],
  },
  {
    text: 'mail Pieter van finance: "Kunnen we de budgetmeeting naar donderdag verzetten?"',
    expect: [{ list: 'work', titleStart: 'mail pieter', title: 'kunnen we de budgetmeeting naar donderdag verzetten?', remindAt: null, dueAt: null }],
  },
  { text: 'Anouk een berichtje sturen dat ik later ben', expect: [{ list: 'personal', title: 'later', topic: null }] },

  // --- letting someone know something practical to arrange is a to-do, even with "zeggen" (Jesse, 10 Dec)
  { text: 'Anouk zeggen dat ze een stekkerdoos meeneemt', expect: [{ list: 'personal', title: 'stekkerdoos', topic: null, remindAt: null }] },
  { text: 'ik moet tegen Anouk zeggen dat ik volgend weekend niet kan', expect: [{ list: 'personal', title: 'volgend weekend', topic: null, remindAt: null }] },
  { text: 'Bram laten weten dat hij de sleutels bij de buren kan ophalen', expect: [{ list: 'personal', title: 'sleutels', topic: null }] },
  { text: 'tell Anouk to bring the charger', expect: [{ list: 'personal', title: 'charger', topic: null }] },
  { text: 'vanavond tegen Demi zeggen dat we om 10 uur bij het station afspreken', expect: [{ list: 'personal', title: 'station', topic: null, remindAt: '2026-11-26 20:00' }] },
  { text: 'tegen mijn collega Sanne zeggen dat ze de beamer voor de klantmeeting meeneemt', expect: [{ list: 'work', title: 'beamer', topic: null }] },
  { text: 'Anouk vertellen dat ik later ben vanavond', expect: [{ list: 'personal', title: 'later', topic: null }] },
  // ...and so is telling news or a compliment (Jesse, 11 Dec: a clear task is not a thought).
  { text: 'Anouk vertellen dat ik de baan heb gekregen', expect: [{ list: 'personal', topic: null, title: 'baan' }] },
  { text: 'tegen Bram zeggen dat ik zijn speech echt mooi vond', expect: [{ list: 'personal', topic: null, title: 'speech' }] },
  { text: 'tell Anouk about the funny thing at the gym', expect: [{ list: 'personal', topic: null, title: 'gym' }] },
  // Learning from fixes (2 Dec): the same or a similar capture is filed the way Jesse fixed it...
  { text: 'Jeroen appen', expect: [{ list: 'work', title: 'jeroen' }], ...WITH_FIXES },
  { text: 'schroevendraaier', expect: [{ list: 'groceries', canonical: ['screwdriver'] }], ...WITH_FIXES },
  { text: 'idee: een website die recepten bewaart', expect: [{ list: 'thoughts', topic: 'Side projects' }], ...WITH_FIXES },
  // ...and everything unlike them as usual.
  { text: 'Anouk bellen', expect: [{ list: 'personal', title: 'anouk' }], ...WITH_FIXES },
  { text: 'melk', expect: [{ list: 'groceries', canonical: ['milk'] }], ...WITH_FIXES },
  { text: 'morgen om 9 uur garage bellen', expect: [{ list: 'personal', remindAt: '2026-11-27 09:00' }], ...WITH_FIXES },
  { text: 'vragen hoe het met de knie van Anouk gaat', expect: [{ list: 'personal', topic: null }], ...WITH_FIXES },
  // Spoken (4 Dec): a word speech recognition misheard is put right...
  { text: 'morgen de vuilnisbak aan de straat zitten', expect: [{ list: 'personal', title: 'zetten' }], spoken: true },
  { text: 'huur overmaken voor de eerste van de mand', expect: [{ list: 'personal', title: 'maand' }], spoken: true },
  { text: 'fiets naar de fietsenmaker brengen want de bank is lek', expect: [{ list: 'personal', title: 'band' }], spoken: true },
  { text: 'email the landlord about the broken heather', expect: [{ list: 'personal', title: 'heater' }], spoken: true },
  { text: 'Anouk vragen hoe haar examen ging en of ze het erg moeilijk font', expect: [{ list: 'personal', title: 'moeilijk vond' }], spoken: true },
  { text: 'leg de sleutel onder de mat zoetegene die komt schoonmaken erin kan', expect: [{ list: 'personal', title: 'zodat degene die komt schoonmaken' }], spoken: true },
  // ...and words that make sense stay, also unusual ones and names.
  { text: 'kaarsje aansteken in de kapel voor oma', expect: [{ list: 'personal', title: 'kapel' }], spoken: true },
  { text: 'het Kafka boek terugbrengen naar Bram', expect: [{ list: 'personal', title: 'kafka' }], spoken: true },
  { text: 'zaterdag de dakgoot schoonmaken', expect: [{ list: 'personal', title: 'dakgoot' }], spoken: true },
  { text: 'Anouk vragen of ze zin heeft om zondag te padellen', expect: [{ list: 'personal', title: 'padellen', remindAt: null }], spoken: true },
  // Several things said in one breath, without commas (16 Dec): groceries are split, everything
  // else stays one item (17 Dec).
  { text: 'de tandarts bellen de planten water geven en de auto wassen', expect: [{ list: 'personal', titleHas: ['tandarts', 'planten', 'auto'] }], spoken: true },
  {
    text: 'morgen om 10 uur de loodgieter bellen en de buren vragen of ze de plantjes water willen geven',
    expect: [{ list: 'personal', titleHas: ['loodgieter', 'buren'], remindAt: '2026-11-27 10:00' }],
    spoken: true,
  },
  {
    text: 'melk eieren en brood en ik moet de was nog ophangen',
    expect: [...['melk', 'eieren', 'brood'].map((title): ExpectedItem => ({ list: 'groceries', title })), { list: 'personal', title: 'was' }],
    spoken: true,
  },
  {
    text: 'call the landlord about the heating buy a birthday card for Priya and book the train to Utrecht',
    expect: [{ list: 'personal', titleHas: ['landlord', 'card', 'train'] }],
    spoken: true,
  },
  // ...and one thing with a reason or a detail stays one.
  { text: 'de schuur opruimen want ik kan de fiets er niet meer in kwijt', expect: [{ list: 'personal', title: 'schuur' }], spoken: true },

  // --- info (7 Dec): a fact to look up later, kept character for character, never a reminder
  { text: 'deurcode schuur 1975', expect: [{ list: 'info', topic: 'Codes', titleExact: 'Deurcode schuur 1975', remindAt: null, dueAt: null }] },
  { text: 'kenteken van de leaseauto: 31-XKB-7', expect: [{ list: 'info', topicNot: 'Codes', titleExact: '31-XKB-7' }] },
  { text: 'mijn schoenmaat is 44', expect: [{ list: 'info', topicNot: 'Codes', title: '44' }] },
  { text: 'klantnummer Vattenfall 300412778', expect: [{ list: 'info', topicNot: 'Codes', titleExact: 'Vattenfall 300412778' }] },
  { text: 'garage door code 8841#', expect: [{ list: 'info', topic: 'Codes', titleExact: 'arage door code 8841#' }] },
  { text: 'parkeercode kantoor 4821#', expect: [{ list: 'info', topic: 'Codes', titleExact: 'arkeercode kantoor 4821#' }] },
  { text: 'kantoor: wifi gasten GuestNet / Welkom!2026', expect: [{ list: 'info', topic: 'Kantoor', titleExact: 'GuestNet / Welkom!2026' }] },
  { text: 'code hek bij de volkstuin vanaf maandag 2580', expect: [{ list: 'info', topic: 'Codes', titleExact: 'vanaf maandag 2580', remindAt: null, dueAt: null }] },
  { text: 'melk en de deurcode van mama is 1960', expect: [g('melk', ['milk'], ['Food']), { list: 'info', topic: 'Codes', title: '1960' }] },
  // Codes (16 Dec): short ones, as he types them, in both languages.
  { text: 'fietsslot 4821', expect: [{ list: 'info', topic: 'Codes', titleExact: 'ietsslot 4821', remindAt: null }] },
  { text: 'bike lock 0915', expect: [{ list: 'info', topic: 'Codes', titleExact: 'ike lock 0915', remindAt: null }] },
  { text: 'kluisje sportschool 314', expect: [{ list: 'info', topic: 'Codes', titleExact: 'luisje sportschool 314', remindAt: null }] },
  { text: 'wifi oma: Lente#2024', expect: [{ list: 'info', topic: 'Codes', titleExact: 'ifi oma: Lente#2024' }] },
  { text: 'alarm thuis aan 2580 en uit 2581', expect: [{ list: 'info', topic: 'Codes', titleExact: 'aan 2580 en uit 2581', remindAt: null }] },
  { text: 'nieuw fietsslot kopen', expect: [{ list: 'personal', title: 'fietsslot' }] },
  // ...while something to do with a number, or asking for one, is not Info.
  { text: 'parkeervergunning verlengen voor vrijdag', expect: [{ list: 'personal', title: 'parkeervergunning', dueAt: '2026-11-27' }] },
  { text: 'garage bellen 020 123 4567', expect: [{ list: 'personal', titleStart: 'garage bellen' }] },
  { text: 'nieuwe pincode aanvragen bij de bank', expect: [{ list: 'personal', title: 'pincode' }] },
  { text: 'Anouk vragen wat het wifi wachtwoord van de padelclub is', expect: [{ list: 'personal', topic: null }] },

  // --- long messages (15 Dec), as speech recognition writes them: one item with every word, and
  // no reminder or grocery from halfway the story...
  {
    text: 'ik zat in de trein te denken over die website voor recepten die ik ooit nog eens wil maken en eigenlijk moet het veel simpeler dan ik eerst dacht je plakt een link en dan haalt hij de ingrediënten eruit en verder niks geen accounts geen sterren geen gedoe en dan in het weekend kies je drie dingen en krijg je één boodschappenlijst dat is eigenlijk alles wat ik zelf zou gebruiken',
    expect: [{ list: 'thoughts', whole: true, remindAt: null, dueAt: null }],
    spoken: true,
  },
  {
    text: 'ik merk dat ik de laatste tijd heel slecht slaap en volgens mij komt het doordat ik tot laat op mijn telefoon zit gisteren lag ik om één uur nog wakker en toen ben ik er maar uit gegaan vorige maand had ik dat helemaal niet toen las ik gewoon een boek misschien is het ook de koffie want op kantoor drink ik er makkelijk zes op een dag en over een uur of wat merk ik dat dan pas',
    expect: [{ list: 'thoughts', whole: true, remindAt: null, dueAt: null }],
    spoken: true,
  },
  {
    text: 'voor het gesprek met mijn manager wil ik het hebben over drie dingen ten eerste dat het project bij Vattenfall te veel uren kost omdat de import steeds vastloopt en dat ik daar eigenlijk iemand bij wil hebben ten tweede dat ik vorig jaar heb gezegd dat ik meer met data wil doen en dat dat er nog niet van is gekomen en ten derde het thuiswerken want op dinsdag is het kantoor zo vol dat ik geen plek kan vinden',
    expect: [{ list: 'work', whole: true, remindAt: null, dueAt: null }],
    spoken: true,
  },
  {
    text: 'I keep thinking about the trip to Lisbon and whether we should go in spring or wait until autumn because in spring the flights are cheaper but Anouk has her exams then and in autumn the weather is still fine and we could stay a bit longer and maybe also see Porto for a few days and I would really like to take the train between the two',
    expect: [{ list: 'thoughts', whole: true, remindAt: null, dueAt: null }],
    spoken: true,
  },
  // ...unless he says when he wants to be reminded of it...
  {
    text: "de verzekering bellen over de schade aan de auto want iemand is er in de parkeergarage tegenaan gereden en er zit nu een deuk in de deur aan de kant van de bijrijder ik heb foto's gemaakt en het briefje met zijn naam ligt in het dashboardkastje en ze willen vast weten wanneer het gebeurd is dat was zondag rond een uur of drie herinner me hier morgen om 9 uur aan",
    expect: [{ list: 'personal', whole: true, remindAt: '2026-11-27 09:00', dueAt: null }],
    spoken: true,
  },
  {
    text: 'morgen 18:00 Anouk appen: "Hoi! Ik zat te denken, zullen we volgend weekend samen iets leuks doen? Ik had zin om zaterdag te gaan wandelen bij de duinen en daarna ergens te eten, maar als je liever thuis blijft kunnen we ook bij mij koken. Zondag moet ik om een uur of vier bij mijn ouders zijn, dus dan kan ik alleen in de ochtend. Laat maar weten wat je fijn vindt!"',
    expect: [{ list: 'personal', whole: true, remindAt: '2026-11-27 18:00', dueAt: null }],
  },
  // ...and a shopping list is still split, however long, while a list of tasks is one item (17 Dec).
  {
    text: 'oké even kijken wat hebben we allemaal nodig melk eieren kaas yoghurt brood pindakaas hagelslag bananen appels komkommer tomaten paprika uien knoflook kipfilet spaghetti tomatensaus rijst sperziebonen en dan nog koffie thee afwasmiddel toiletpapier vuilniszakken en oh ja ook nog tandpasta shampoo olijfolie en boter',
    expect: 'melk|eieren|kaas|yoghurt|brood|pindakaas|hagelslag|bananen|appels|komkommer|tomaten|paprika|uien|knoflook|kipfilet|spaghetti|tomatensaus|rijst|sperziebonen|koffie|thee|afwasmiddel|toiletpapier|vuilniszakken|tandpasta|shampoo|olijfolie|boter'
      .split('|')
      .map((title): ExpectedItem => ({ list: 'groceries', title })),
    spoken: true,
  },
  {
    text: 'wat moet er deze week allemaal nog gebeuren de tandarts bellen voor een nieuwe afspraak de belastingaangifte afmaken de fiets naar de fietsenmaker brengen een verjaardagscadeau voor oma kopen de planten op het balkon water geven de schuur opruimen de oude verf wegbrengen naar de milieustraat en het logeerbed opmaken voor Bram',
    expect: [{ list: 'personal', whole: true }],
    spoken: true,
  },
];
