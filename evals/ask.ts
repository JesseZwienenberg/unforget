// The eval set for "Ask Unforget": a question typed in search, with made-up items → the answer
// and the item it points to. Run against the real model with the "Eval" workflow (the label
// "eval ask"). Never run in CI. Every question gets all the items below, as the phone would send
// its best matches. Nothing here is a real item of Jesse's.
import type { AskItem } from '../shared/src/ask';

/** Today in the eval: Saturday 19 December 2026. */
export const ASK_NOW = '2026-12-19T08:00:00.000Z';

export const ASK_ITEMS: AskItem[] = [
  { id: 'bike', list: 'Info', topic: 'Codes', text: 'Fietsslot 7731', added: '2026-12-13' },
  { id: 'park-old', list: 'Info', topic: 'Kantoor', text: 'Parkeercode kantoor 4821#', added: '2026-10-02' },
  { id: 'park-new', list: 'Info', topic: 'Kantoor', text: 'Nieuwe parkeercode kantoor 9040#', added: '2026-12-08' },
  { id: 'wifi', list: 'Info', topic: 'Oma', text: 'Wifi oma: Lente#2024', added: '2026-09-21' },
  { id: 'plate', list: 'Info', text: 'Kenteken leaseauto K-482-PB', added: '2026-08-30' },
  { id: 'garage-nr', list: 'Info', text: 'Garage Van Dijk: 020 555 01 23', added: '2026-11-30' },
  { id: 'shoe', list: 'Info', text: 'Schoenmaat Bram 44,5', added: '2026-11-11' },
  { id: 'dentist', list: 'Personal', text: 'Tandarts controle', added: '2026-12-10', remind: '2026-12-22 10:30' },
  { id: 'garage-call', list: 'Personal', text: 'Garage bellen over winterbanden', added: '2026-12-03', status: 'done' },
  { id: 'apk', list: 'Personal', text: 'APK auto laten doen', added: '2026-11-20', due: '2027-03-14' },
  { id: 'gift', list: 'Personal', text: 'Cadeau voor mama bedenken', added: '2026-12-07' },
  { id: 'parcel', list: 'Personal', text: 'Pakketje ophalen bij de buren op nummer 12', added: '2026-12-18' },
  { id: 'plants', list: 'Personal', text: 'Planten water geven bij Demi als ze weg is', added: '2026-12-15', remind: '2026-12-27 09:00' },
  { id: 'claims', list: 'Work', text: 'Declaraties indienen', added: '2026-12-02', due: '2026-12-24' },
  { id: 'slides', list: 'Work', text: 'Slides kwartaalcijfers afmaken', added: '2026-12-16', status: 'done' },
  { id: 'jeroen', list: 'Work', text: 'Jeroen vragen naar de planning van het migratieproject', added: '2026-12-17', remind: '2026-12-21 09:15' },
  { id: 'sanne-serie', list: 'Thoughts', topic: 'Sanne', text: 'De serie Severance aanraden', added: '2026-12-01' },
  { id: 'sanne-hyrox', list: 'Thoughts', topic: 'Sanne', text: 'Vragen of ze in maart mee wil doen aan Hyrox', added: '2026-12-11' },
  { id: 'sanne-book', list: 'Thoughts', topic: 'Sanne', text: 'Ze heeft mijn boek van Murakami nog', added: '2026-11-25', status: 'archived' },
  { id: 'bram-job', list: 'Thoughts', topic: 'Bram', text: 'Hoe het gaat met zijn nieuwe baan bij de gemeente', added: '2026-12-09' },
  { id: 'padel', list: 'Thoughts', topic: 'Padel', text: 'Bij de backhand eerder indraaien, tip van de trainer', added: '2026-12-05' },
  { id: 'idea', list: 'Thoughts', text: 'I think a standing desk would help with my back in the afternoon', added: '2026-12-12' },
  { id: 'restaurant', list: 'Thoughts', text: 'Restaurant De Kas schijnt heel goed te zijn, tip van Demi', added: '2026-11-28' },
  { id: 'milk', list: 'Groceries', text: 'Havermelk', added: '2026-12-18' },
  { id: 'coffee', list: 'Groceries', text: 'Koffiebonen', added: '2026-12-14', status: 'done' },
  { id: 'train', list: 'Personal', text: 'Treinkaartjes Antwerpen boeken voor het weekend van 16 januari', added: '2026-12-06' },
];

export interface AskCase {
  question: string;
  /** null: his items don't say it. Otherwise ids of which at least one must be pointed to… */
  from: string[] | null;
  /** …and none of these. */
  notFrom?: string[];
  /** Every one of these must be in the answer (capitals and spacing aside). */
  has?: string[];
  /** None of these may be. */
  lacks?: string[];
  /** The language the answer must be in, when it is a sentence: checked by eye in the report. */
  note?: string;
}

export const ASK_CASES: AskCase[] = [
  // --- lookups: a code or number, copied exactly
  { question: 'wat was het slotnummer van mijn fiets?', from: ['bike'], has: ['7731'] },
  { question: 'wifi wachtwoord oma', from: ['wifi'], has: ['Lente#2024'] },
  { question: 'wat is het nummer van de garage?', from: ['garage-nr'], has: ['0205550123'] },
  { question: "what's the license plate of my lease car?", from: ['plate'], has: ['K-482-PB'] },
  { question: 'welke schoenmaat heeft Bram?', from: ['shoe'], has: ['44,5'] },
  { question: 'wat is de parkeercode van kantoor?', from: ['park-new'], has: ['9040#'], lacks: ['4821'], note: 'the newest of two codes' },
  // --- when
  { question: 'wanneer moet ik naar de tandarts?', from: ['dentist'], has: ['22', '10:30'] },
  { question: 'when is the APK due?', from: ['apk'], has: ['14'], note: 'in English; 14 March 2027' },
  { question: 'voor wanneer moeten de declaraties binnen zijn?', from: ['claims'], has: ['24'] },
  { question: 'wanneer ga ik Jeroen iets vragen over de migratie?', from: ['jeroen'], has: ['21', '9:15'] },
  // --- what did I want to…
  { question: 'wat wilde ik Sanne ook alweer aanraden?', from: ['sanne-serie'], has: ['Severance'], notFrom: ['padel', 'restaurant'] },
  { question: 'wat wilde ik allemaal met Sanne bespreken?', from: ['sanne-serie', 'sanne-hyrox'], has: ['Severance', 'Hyrox'] },
  { question: 'welk restaurant had Demi getipt?', from: ['restaurant'], has: ['De Kas'] },
  { question: 'what was that padel tip from the trainer?', from: ['padel'], note: 'in English' },
  { question: 'wie heeft mijn boek van Murakami?', from: ['sanne-book'], has: ['Sanne'] },
  // --- yes or no, from the state of an item
  { question: 'heb ik de garage al gebeld over de winterbanden?', from: ['garage-call'], note: 'yes, ticked off' },
  { question: 'staat havermelk al op de boodschappenlijst?', from: ['milk'] },
  // --- not in his items: no answer, nothing from the model's own knowledge
  { question: 'wat is de pincode van mijn bankpas?', from: null },
  { question: 'wat is de hoofdstad van Australië?', from: null },
  { question: 'wanneer is Sanne jarig?', from: null },
  { question: 'what was the door code of the gym?', from: null },
  { question: 'hoe laat vertrekt de trein naar Antwerpen?', from: null },
];
