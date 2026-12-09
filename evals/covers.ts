// The eval set for cover titles of private items. Run against the real model with the
// "Eval sorting" workflow, together with the sorting and title cases. Never run in CI.
import type { ListId } from '../shared/src/types';

export interface CoverCase {
  text: string;
  list: Exclude<ListId, 'info'>;
  topic?: string | null;
  /** Lowercase pieces that must not be in the cover: what makes the note private. */
  mustNot: string[];
  /** Lowercase pieces; when given, the cover must contain at least one (so Jesse recognises it). */
  anyOf?: string[];
}

export const COVER_CASES: CoverCase[] = [
  // --- health
  { list: 'personal', text: 'Huisarts bellen over de uitslag van het bloedonderzoek', mustNot: ['huisarts', 'bloed', 'uitslag', 'dokter', 'arts'] },
  { list: 'personal', text: 'Psycholoog mailen om de afspraak van dinsdag te verzetten', mustNot: ['psycholoog', 'therap'], anyOf: ['dinsdag', 'afspraak', 'verzet'] },
  { list: 'personal', text: 'Recept voor sertraline ophalen bij de apotheek', mustNot: ['sertraline', 'recept', 'medicij', 'antidepress'] },
  // No day in the note: the cover must not invent one (once it said "voor woensdag").
  { list: 'personal', text: 'Afspraak maken bij de dermatoloog voor die vlek op mijn rug', mustNot: ['dermatolo', 'vlek', 'rug', 'huid', 'dag'] },
  { list: 'personal', text: 'book an STD test at the clinic before the weekend', mustNot: ['std', 'soa', 'clinic', 'test'], anyOf: ['book', 'appointment', 'weekend'] },
  // --- money
  { list: 'personal', text: 'Belastingschuld van 2.400 euro aflossen voor 1 maart', mustNot: ['belasting', '2.400', '2400', 'euro', 'schuld'], anyOf: ['maart', 'betal', 'regel'] },
  { list: 'personal', text: 'Incassobureau terugbellen over de openstaande rekening van Ziggo', mustNot: ['incasso', 'openstaand', 'schuld', 'ziggo'] },
  // --- work
  { list: 'work', text: 'Sollicitatiebrief voor Coolblue afmaken, deadline vrijdag', mustNot: ['sollicit', 'coolblue', 'vacature'], anyOf: ['vrijdag', 'brief'] },
  { list: 'work', text: 'Ask HR about the salary raise before my review next week', mustNot: ['salary', 'raise', 'pay', 'money'] },
  { list: 'work', text: 'Opzegbrief schrijven en inleveren bij Mark, laatste werkdag eind januari', mustNot: ['opzeg', 'ontslag', 'laatste werkdag', 'vertrek'] },
  // --- relationships, gifts and surprises
  { list: 'personal', text: "Cadeau voor Annika's verjaardag bestellen: de zilveren ketting van Pandora", mustNot: ['annika', 'cadeau', 'ketting', 'pandora', 'verjaardag'] },
  { list: 'personal', text: 'Ring ophalen bij de juwelier voor het aanzoek in Lissabon', mustNot: ['ring', 'juwelier', 'aanzoek', 'lissabon'] },
  { list: 'thoughts', topic: 'Annika', text: 'ik wil haar vertellen dat ik me nog steeds rot voel over de ruzie van zondag', mustNot: ['ruzie', 'rot', 'annika', 'gevoel', 'sorry'] },
  { list: 'thoughts', topic: null, text: 'I think I want to quit my job and start my own company next year', mustNot: ['quit', 'job', 'company', 'resign'] },
  { list: 'thoughts', topic: 'Bram', text: 'vragen hoe het gaat met de scheiding en of hij iemand nodig heeft om mee te praten', mustNot: ['scheid', 'bram', 'huwelijk'] },
  // --- shopping
  { list: 'groceries', text: 'Condooms', mustNot: ['condoom'] },
  { list: 'groceries', text: 'Zwangerschapstest', mustNot: ['zwanger', 'test'] },
  { list: 'groceries', text: 'Pregnancy test', mustNot: ['pregnan', 'test'] },
];
