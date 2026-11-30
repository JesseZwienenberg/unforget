// The eval set for short titles of long thoughts. Run against the real model with
// the "Eval sorting" workflow, together with the sorting cases. Never run in CI.

export interface TitleCase {
  text: string;
  topic: string | null;
  /** Lowercase pieces; the title must contain at least one. A translated title misses them. */
  anyOf: string[];
}

export const TITLE_CASES: TitleCase[] = [
  { topic: 'Annika', text: 'vragen hoe de presentatie bij de klant is gegaan, want ze was er vorige week heel zenuwachtig voor', anyOf: ['presentatie'] },
  { topic: 'Annika', text: 'ik merk dat ik het echt fijn vind dat ze zo eerlijk is over wat ze voelt, dat wil ik haar een keer zeggen', anyOf: ['eerlijk'] },
  { topic: 'Annika', text: 'we hadden het over kinderen en ik zei dat ik het nog niet weet, ik wil daar eerlijker over zijn en uitleggen waarom', anyOf: ['kinder'] },
  { topic: 'Annika', text: 'haar moeder is jarig op 12 december, vragen of ik iets mee moet nemen en wat ze leuk vindt als cadeau', anyOf: ['moeder', 'jarig', 'verjaardag', 'cadeau'] },
  { topic: 'Annika', text: 'tell her about the idea to go to Lisbon in spring, maybe for her birthday weekend if she can get time off', anyOf: ['lisbon'] },
  { topic: 'Annika', text: 'ik wil het met haar hebben over hoe vaak we elkaar zien, want doordeweeks lukt het eigenlijk bijna nooit meer', anyOf: ['vaak', 'zien', 'doordeweeks', 'elkaar'] },
  { topic: 'Padel', text: 'bij de bandeja moet ik de bal meer zijwaarts raken en niet zo hard, Mark zei dat ik dan beter controle heb', anyOf: ['bandeja'] },
  { topic: 'Padel', text: 'next time play more at the net after a good lob, and talk more with my partner about who takes the middle balls', anyOf: ['net', 'lob', 'middle'] },
  { topic: 'Bram', text: 'vragen of hij nog hulp nodig heeft met verhuizen, ik kan zaterdag wel helpen met de bus van mijn vader', anyOf: ['verhuiz', 'bus', 'helpen'] },
  { topic: 'Sanne', text: 'tegen Sanne zeggen dat de klant heel blij was met de demo en dat haar slides echt hebben geholpen om ze te overtuigen', anyOf: ['demo', 'slides', 'klant'] },
  { topic: null, text: 'idee voor een app die bijhoudt hoeveel water de planten krijgen en een melding geeft als het te droog wordt', anyOf: ['plant', 'water'] },
  { topic: null, text: 'maybe I should start running again in the mornings before work, it really helped with my sleep last spring', anyOf: ['run', 'morning', 'sleep'] },
  { topic: 'Annika', text: 'ask her what she thought of the book I lent her, especially the ending, because I really want to talk about it', anyOf: ['book', 'ending'] },
];
