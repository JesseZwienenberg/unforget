// The eval set for WhatsApp messages written from a to-do ("Sanne appen of ze mee wil rijden"
// → "Wil je mee rijden?"). Run against the real model with the "Eval sorting" workflow,
// together with the sorting, title and cover cases. Never run in CI.
export interface MessageCase {
  text: string;
  /** True when there is nothing to write: the message must be empty. */
  empty?: boolean;
  /** Lowercase pieces the message must all contain. */
  all?: string[];
  /** Lowercase pieces; the message must contain at least one. */
  anyOf?: string[];
  /** Lowercase pieces that must not be in the message (the person's name, "ze", an invented day). */
  mustNot?: string[];
  /** The message must be a question. */
  question?: boolean;
}

export const MESSAGE_CASES: MessageCase[] = [
  // --- a question to ask
  { text: 'Sanne appen of ze samen naar hyrox wil rijden', all: ['hyrox', 'rijden'], anyOf: ['je', 'jij'], mustNot: ['sanne', ' ze '], question: true },
  { text: 'Tom appen of hij zaterdag de boormachine mee kan nemen', all: ['zaterdag', 'boormachine'], mustNot: ['tom', ' hij '], question: true },
  { text: 'Pa appen hoe het met zijn knie gaat', all: ['knie'], anyOf: ['je', 'jouw'], mustNot: ['zijn knie'], question: true },
  { text: 'Lisa vragen via whatsapp wanneer ze terug is van vakantie', all: ['vakantie'], mustNot: ['lisa', ' ze '], question: true },
  { text: 'Even Mark appen of de afspraak van donderdag nog doorgaat', all: ['donderdag'], mustNot: ['mark'], question: true },
  { text: 'In de groepsapp vragen wie er zaterdag kan helpen verhuizen', all: ['zaterdag', 'verhuizen'], anyOf: ['wie', 'jullie'], question: true },
  // --- something to tell
  { text: 'Mark appen dat ik 10 minuten later ben', all: ['10 minuten'], anyOf: ['ik ben', 'ik kom'], mustNot: ['mark'] },
  { text: 'De buurvrouw appen dat haar pakketje bij ons ligt', all: ['pakketje'], mustNot: ['buurvrouw', 'haar pakketje'] },
  { text: 'Sanne een appje sturen om te bedanken voor het etentje', all: ['etentje'], anyOf: ['dank', 'bedankt'], mustNot: ['sanne'] },
  { text: 'Lisa appen dat ik vrijdag niet kan', all: ['vrijdag'], anyOf: ['ik kan', 'kan ik', 'lukt'], mustNot: ['lisa'] },
  // --- Work
  { text: 'Collega Joost appen of hij de presentatie kan doorsturen', all: ['presentatie'], mustNot: ['joost', ' hij '], question: true },
  // --- no day in the to-do: none in the message
  { text: 'Tom appen of hij mee wil padellen', all: ['padel'], mustNot: ['tom', 'morgen', 'vandaag', 'zaterdag', 'zondag', 'weekend', 'vanavond'], question: true },
  // --- English stays English
  { text: 'Whatsapp Tom to ask if he can bring the drill on Saturday', all: ['drill', 'saturday'], anyOf: ['you'], mustNot: ['tom', ' he '], question: true },
  { text: 'App Lisa that dinner is at our place', all: ['dinner'], mustNot: ['lisa', 'eten'] },
  // --- nothing to write
  { text: 'Sanne appen', empty: true },
  { text: 'Mark terugappen', empty: true },
  { text: 'Nieuwe app van de bank installeren', empty: true },
  { text: 'App store abonnement opzeggen', empty: true },
];
