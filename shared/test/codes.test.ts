import { describe, expect, it } from 'vitest';
import { factTitle, isCodeFact, isCodes, namesCode, safeCodeName, saysCode, splitCode } from '../src/codes';

const both = (text: string) => {
  const found = splitCode(text);
  return found ? `${found.name} | ${found.code}` : null;
};

describe('the name and the code in a text', () => {
  it.each([
    'Fietsslot 4821',
    'fietsslot: 4821',
    'Fietsslot:4821',
    'Fietsslot is 4821',
    'Fietsslot is nu 4821',
    'Fietsslot = 4821',
    'Fietsslot - 4821',
    'Fietsslot 4821.',
    'Fietsslot (4821)',
    'Fietsslot "4821"',
    '4821 fietsslot',
    '  Fietsslot   4821 ',
  ])('%s', (text) => {
    expect(both(text)).toBe('Fietsslot | 4821');
  });

  it.each([
    ['Parkeercode kantoor 4821#', 'Parkeercode kantoor | 4821#'],
    ['Alarm thuis 2580*', 'Alarm thuis | 2580*'],
    ['Kluisje sportschool 314', 'Kluisje sportschool | 314'],
    ['Pincode printer 0420', 'Pincode printer | 0420'],
    ['Wifi oma: Lente#2024', 'Wifi oma | Lente#2024'],
    ['Wifi wachtwoord bij oma Lente#2024', 'Wifi wachtwoord bij oma | Lente#2024'],
    ['Code van de poort is 9931B', 'Code van de poort | 9931B'],
    ['Poort 12-34-56', 'Poort | 12-34-56'],
    ['Deurcode schuur 1975 (bovenste slot)', 'Deurcode schuur (bovenste slot) | 1975'],
    ['Deurcode schuur: 1975 (bovenste slot)', 'Deurcode schuur (bovenste slot) | 1975'],
    ['Door code office 4821# from January', 'Door code office from January | 4821#'],
    ['wifi gasten GuestNet / Welkom!2026', 'Wifi gasten GuestNet | Welkom!2026'],
  ])('%s', (text, expected) => {
    expect(both(text)).toBe(expected);
  });

  it('a number in equal groups is one code; a short number in the name stays in the name', () => {
    expect(both('Garage 48 21')).toBe('Garage | 48 21');
    expect(both('Fietsslot 4 8 2 1')).toBe('Fietsslot | 4 8 2 1');
    expect(both('Bibliotheekpas 2291 0045 7718')).toBe('Bibliotheekpas | 2291 0045 7718');
    expect(both('Garage 48 21#.')).toBe('Garage | 48 21#');
    expect(both('Locker 12 4471')).toBe('Locker 12 | 4471');
    expect(both('Appartement 3B 2580')).toBe('Appartement 3B | 2580');
    expect(both('Berging 12 code 34')).toBe('Berging 12 code | 34');
    expect(both('Berging 12')).toBeNull();
    // Two numbers with a comma between them are not one.
    expect(both('Poort 12, 21')).toBeNull();
    expect(both('Poort 4821 (1975)')).toBeNull();
  });

  it('with several numbers it takes the last one only when a word says so', () => {
    expect(both('Appartement 301 code 2580')).toBe('Appartement 301 code | 2580');
    expect(both('Appartement 301: 2580')).toBe('Appartement 301 | 2580');
    expect(both('Alarm om 22:00 1234')).toBe('Alarm om 22:00 | 1234');
    expect(both('Alarm aan 1234 uit 5678')).toBeNull();
    expect(both('Kluis 12-03-2026 is nu de code 4821')).toBe('Kluis 12-03-2026 is nu de code | 4821');
    expect(both('Deurcode 301 2580')).toBeNull();
    expect(both('Tandarts 020 555 01 23')).toBeNull();
  });

  it('after a colon the rest is the code, also without a digit or with words in it', () => {
    expect(both('Wifi oma: zomervakantie')).toBe('Wifi oma | zomervakantie');
    expect(both('Kluis: links 23, rechts 14, links 8')).toBe('Kluis | links 23, rechts 14, links 8');
    expect(both('Alarm: aan 1234, uit 5678')).toBe('Alarm | aan 1234, uit 5678');
    expect(both('Wifi kantoor: netwerk Gast, wachtwoord Gast-2026')).toBe('Wifi kantoor netwerk Gast, wachtwoord | Gast-2026');
    expect(both('Wifi oma wachtwoord Lentebloesem')).toBe('Wifi oma wachtwoord | Lentebloesem');
  });

  it('never guesses: no clear code, a note or a link stay as they were typed', () => {
    for (const text of [
      'Huissleutel ligt onder de mat',
      'Kluis: de sleutel ligt bij oma',
      'Schoenmaat 43',
      'Wifi kantoor: https://portal.example.com/4821',
      'Poort 1975\nDeur 2580',
      '',
      `Kluis ${'heel '.repeat(14)}lang 1234`,
      `Wifi: ${'a1'.repeat(30)}`,
    ])
      expect(splitCode(text)).toBeNull();
  });

  it('a code without a name', () => {
    expect(splitCode('4821#')).toEqual({ name: '', code: '4821#' });
  });

  it('keeps the code character for character', () => {
    expect(splitCode('Wifi oma welkom2026.')?.code).toBe('welkom2026.'); // the full stop may be part of it
    expect(splitCode('Wifi oma welkom2026, netwerk Oma')?.code).toBe('welkom2026');
    expect(splitCode('lente#2024 wifi oma')).toEqual({ name: 'Wifi oma', code: 'lente#2024' });
    expect(splitCode("Wifi: O'Brien99!")?.code).toBe("O'Brien99!");
    expect(splitCode('Poort *12*34#')?.code).toBe('*12*34#');
    expect(splitCode('wifi oma Zomer:2026')?.code).toBe('Zomer:2026');
  });
});

describe('whatever is typed', () => {
  it('a code is always literally in the text, and its name only holds words of it', () => {
    const parts = ['Fietsslot', 'wifi', 'is', '=', '-', ':', 'code', '4821', '48', '21', '4821#', 'Lente#2024', '(1975)', '“a1b2”', '"x9y8"', '12,', '314.', 'welkom2026.', '22:00', '3B', '/', 'Alarm:', '0205550123', '*12*', 'ü7é8', '👍', '1'];
    let seed = 7;
    const random = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
    let found = 0;
    for (let i = 0; i < 20_000; i++) {
      const text = Array.from({ length: 1 + random(7) }, () => parts[random(parts.length)]).join(' ');
      const split = splitCode(text);
      if (!split) continue;
      found++;
      expect(text, text).toContain(split.code);
      for (const word of split.name.toLowerCase().split(' ')) expect(text.toLowerCase(), text).toContain(word);
    }
    expect(found).toBeGreaterThan(5000);
  });
});

describe('what belongs in Codes', () => {
  it('with the Info prefix: anything with one code in it', () => {
    for (const text of ['fietsslot 4821', 'bike lock 4821', 'schuur 1975', 'wifi oma: Lente#2024', 'Locker 12 code 4471', 'kluisnummer 12 code 4471', 'kortingscode ZOMER20', '4821'])
      expect(isCodeFact(text), text).toBe(true);
    // Two codes, or one that can't be told apart: still Codes, shown as typed.
    for (const text of ['alarm aan 1234 uit 5678', 'poort 4821 en deur 1975']) expect(isCodeFact(text), text).toBe(true);
  });

  it('but not another kind of number, nor a fact without a code', () => {
    for (const text of [
      'kenteken leaseauto 31-XKB-7',
      'klantnummer Vattenfall 300412778',
      'schoenmaat 43',
      'ringmaat 17,5',
      'tandarts 0205550123',
      'tandarts +31205550123',
      'tandarts 020 555 01 23',
      'verjaardag Sanne 12-03-1991',
      'trouwdag 12-03-2015',
      'postcode oma 3512AB',
      'Dorpsstraat 123 Utrecht',
      '€4,50 statiegeld',
      'alarm gaat om 06:45',
      'wifi werkt niet op zolder',
      'wifi-monteur komt 16-12-2026',
      'alarm installateur 0205550123',
      `de code van de buren is weer eens veranderd, ze hadden eerst 1234 en nu hebben ze iets anders dat ik steeds vergeet want niemand schrijft het ooit op`,
      'huissleutel ligt bij de buren',
    ])
      expect(isCodeFact(text), text).toBe(false);
  });

  it('without the prefix, only when its words say it is a code', () => {
    for (const text of ['fietsslot 4821', 'bike lock 4821', 'deurcode schuur 1975', 'wifi oma: Lente#2024', 'poort 4821 en deur 1975', 'kluisje sportschool 314']) expect(saysCode(text), text).toBe(true);
    for (const text of ['schuurtje 1975', 'kenteken 31-XKB-7', 'vlucht AMS-LIS gate D57', 'wifi van oma werkt weer', 'postcode oma 3512AB', 'alarm installateur 0205550123']) expect(saysCode(text), text).toBe(false);
  });

  it('"Name: code" names the code; "Group: something with a code in it" names a group', () => {
    expect(namesCode('Fietsslot', '4821')).toBe(true);
    expect(namesCode('Wifi oma', 'Lente#2024')).toBe(true);
    expect(namesCode('Wifi oma', 'zomer')).toBe(true);
    expect(namesCode('Kluis', 'links 23, rechts 14, links 8')).toBe(true);
    expect(namesCode('Wifi kantoor', 'netwerk Gast, wachtwoord Gast-2026')).toBe(true);
    expect(namesCode('Alarm', 'installateur 0205550123')).toBe(false);
    expect(namesCode('Alarm', '020 555 01 23')).toBe(false);
    expect(namesCode('Kluis', 'sleutel ligt bij oma')).toBe(false);
    expect(namesCode('Kantoor', 'pincode printer 0420')).toBe(false);
    expect(namesCode('Kantoor', 'wifi: Gast-2026')).toBe(false);
    expect(namesCode('Garage', 'zomer')).toBe(false);
    expect(namesCode('Klantnummer', '300412778')).toBe(false);
    expect(namesCode('Codes', '4821')).toBe(false);
  });

  it('the group is Codes, however it was typed', () => {
    expect(['Codes', 'codes', ' Code ', 'CODE'].every(isCodes)).toBe(true);
    expect([null, undefined, '', 'Kantoor', 'Codes thuis'].some(isCodes)).toBe(false);
  });
});

describe('private codes', () => {
  it('gives the name only next to a plain number', () => {
    expect(safeCodeName('Fietsslot 4821')).toBe('Fietsslot');
    expect(safeCodeName('Parkeergarage 7730#')).toBe('Parkeergarage');
    // Here "Lentebloesem" may well be the password: no name.
    expect(safeCodeName('Wifi zolder Lentebloesem 5GHz')).toBe('');
    expect(safeCodeName('Wifi oma Lente#2024')).toBe('');
    expect(safeCodeName('Alarm aan 1234 uit 5678')).toBe('');
  });
});

describe('the title of an Info item', () => {
  it('gets a capital, but never in the code itself', () => {
    expect(factTitle('fietsslot 4821')).toBe('Fietsslot 4821');
    expect(factTitle('wifi oma: lente#2024')).toBe('Wifi oma: lente#2024');
    expect(factTitle('lente#2024')).toBe('lente#2024');
    expect(factTitle('lente#2024 wifi oma')).toBe('lente#2024 wifi oma');
    expect(factTitle('huissleutel ligt bij oma')).toBe('Huissleutel ligt bij oma');
  });
});
