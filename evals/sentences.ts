// Short recordings (11 to 50 words) that get their sentences from the smaller model, as speech
// recognition writes them down. All made up. The words were put right in an earlier step
// (heard.ts), so nothing here is misheard: every word must stay.
export interface SentencesCase {
  name: string;
  heard: string;
  /** How it must read, with these marks (small differences in commas aside): each is a part of the text. */
  has: string[];
  /** At least this many sentences; a point's "1." is none. */
  sentences: number;
  /** Paragraphs that begin with a figure ("1.", "2."). */
  points?: number;
}

export const SENTENCES_CASES: SentencesCase[] = [
  {
    name: 'questions counted out loud',
    heard: 'Vragen die ik heb voor de makelaar een Hoe kan het dat het huis vorige week nog te koop stond en eigenlijk een dag later al van de site af was twee is er een kelder dan heb ik daar geen foto van gezien',
    has: ['1. Hoe kan het', 'af was?', '2. Is er een kelder'],
    sentences: 3,
    points: 2,
  },
  {
    name: 'points that begin right away',
    heard: 'een de kraan in de keuken drupt nog steeds twee het licht in de gang doet het niet drie wanneer komt de schilder eigenlijk',
    has: ['1. De kraan', '2. Het licht', '3. Wanneer komt de schilder eigenlijk?'],
    sentences: 3,
    points: 3,
  },
  {
    name: 'points in English',
    heard: 'two things for the call with the landlord one the heating makes a strange noise at night two can we paint the bedroom ourselves',
    has: ['1. The heating', '2. Can we paint the bedroom ourselves?'],
    sentences: 3,
    points: 2,
  },
  {
    name: 'ten eerste stays words',
    heard: 'ik wil de reis naar Noorwegen toch liever verzetten ten eerste omdat het dan warmer is en ten tweede omdat Bram dan ook mee kan',
    has: ['en eerste omdat', 'en tweede omdat'],
    sentences: 1,
  },
  {
    name: 'een as an article, and a number that counts things',
    heard: 'Bram heeft een idee voor de schuur hij wil er twee ramen in zetten en een werkbank bouwen dat lijkt mij echt een goed plan',
    has: ['een idee voor de schuur', 'twee ramen', 'een goed plan'],
    sentences: 2,
  },
  {
    name: 'a feeling and a question',
    heard: 'ik vond het gisteren eigenlijk best lastig dat niemand iets zei over de verhuizing moet ik daar zelf over beginnen of wacht ik tot ze er zelf mee komen',
    has: ['over de verhuizing.', 'zelf mee komen?'],
    sentences: 2,
  },
  {
    name: 'a message to someone',
    heard: 'hoi Sanne sorry dat ik zo laat reageer het was een drukke week ik kom zaterdag graag eten zal ik een toetje meenemen',
    has: ['Hoi Sanne', 'een drukke week.', 'toetje meenemen?'],
    sentences: 3,
  },
  {
    name: 'an idea in English',
    heard: 'maybe we should turn the attic into a small office the light is really good up there but it gets hot in summer so we would need a fan',
    has: ['a small office.', 'need a fan.'],
    sentences: 2,
  },
  {
    name: 'one task is one sentence',
    heard: 'Jeroen vragen of hij zaterdag de aanhanger kan lenen van zijn broer voor de oude kast',
    has: ['Jeroen vragen of hij zaterdag de aanhanger kan lenen van zijn broer voor de oude kast'],
    sentences: 1,
  },
  {
    name: 'a question is written out, not answered',
    heard: 'uitzoeken hoeveel water een vijgenboom nodig heeft en schrijf ook even op wanneer je hem moet snoeien want dat vergeet ik elk jaar weer',
    has: ['Uitzoeken hoeveel water een vijgenboom nodig heeft', 'elk jaar weer.'],
    sentences: 1,
  },
];
