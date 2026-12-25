// The check on the tidied text: is it still what Jesse said? Every text here is made up.
import { describe, expect, it } from 'vitest';
import { checked, onlyWords, spokenWords } from '../src/tidy/check';

const tidy = (heard: string, written: string, names: string[] = [], corrected: [string, string][] = []) => checked(heard, written.split('\n\n'), { names, corrected });
/** Only the changes matter: what was put right and what was not accepted. */
const spots = (heard: string, written: string, names?: string[]) => {
  const { fixed, refused } = tidy(heard, written, names);
  return { fixed: fixed.map((f) => f.join(' → ')), refused: refused.map((r) => r.join(' → ')) };
};
// Enough other words around a spot, so that one change is never "too much of the text".
const AROUND = 'en daarna zijn we met de trein naar huis gegaan omdat het al laat was en iedereen wilde slapen';

describe('full stops, capitals and paragraphs', () => {
  it('are the model’s, and change no word', () => {
    const heard = 'ik ben gisteren naar Utrecht geweest Het was druk maar wel gezellig morgen ga ik weer werken';
    const written = 'Ik ben gisteren naar Utrecht geweest. Het was druk, maar wel gezellig.\n\nMorgen ga ik weer werken.';
    expect(tidy(heard, written)).toMatchObject({ text: written, fixed: [], refused: [] });
  });

  it('dashes, quotation marks and accents too; a bullet in front of a line goes', () => {
    const heard = 'ze zei kom je ook en ik zei een keer is genoeg of niet en toen bleef het stil';
    const written = 'Ze zei: "Kom je ook?" En ik zei: één keer is genoeg – of niet?\n\n- En toen bleef het stil.';
    expect(tidy(heard, written).text).toBe('Ze zei: "Kom je ook?" En ik zei: één keer is genoeg – of niet?\n\nEn toen bleef het stil.');
  });

  it('says where each sentence starts, counted in the words as heard', () => {
    const { starts } = tidy('ik ga naar huis morgen bel ik je dan praten we verder', 'Ik ga naar huis. Morgen bel ik je.\n\nDan praten we verder.');
    expect(starts).toEqual([
      { at: 0, word: 0, paragraph: false },
      { at: 17, word: 4, paragraph: false },
      { at: 36, word: 8, paragraph: true },
    ]);
  });
});

describe('points he counted out loud', () => {
  const heard = 'ik heb een paar vragen voor de buurman een Hoe hoog wordt de schutting twee mag de boom dan ook weg want daar zit geen leven meer in';
  const points = 'Ik heb een paar vragen voor de buurman:\n\n1. Hoe hoog wordt de schutting?\n\n2. Mag de boom dan ook weg? Want daar zit geen leven meer in.';

  it('get a figure in the place of the word', () => {
    expect(tidy(heard, points)).toMatchObject({ text: points, fixed: [], refused: [] });
    const english = 'two things one the roof leaks two the door is stuck';
    expect(tidy(english, 'Two things:\n\n1. The roof leaks.\n\n2. The door is stuck.').text).toBe('Two things:\n\n1. The roof leaks.\n\n2. The door is stuck.');
    const figures = 'twee dingen 1 de dakgoot lekt 2 de deur klemt';
    expect(tidy(figures, 'Twee dingen:\n\n1. De dakgoot lekt.\n\n2. De deur klemt.').text).toBe('Twee dingen:\n\n1. De dakgoot lekt.\n\n2. De deur klemt.');
  });

  it('a message that begins with the first one', () => {
    expect(tidy('een de dakgoot lekt twee de deur klemt', '1. De dakgoot lekt.\n\n2. De deur klemt.').text).toBe('1. De dakgoot lekt.\n\n2. De deur klemt.');
  });

  it('may stay words', () => {
    const written = points.replace('1. Hoe', 'Eén: hoe').replace('2. Mag', 'Twee: mag');
    expect(tidy(heard, written).text).toBe(written);
  });

  it('a figure for something he did not count goes', () => {
    // He never numbered them.
    expect(tidy('de dakgoot lekt en de deur klemt', '1. De dakgoot lekt.\n\n2. En de deur klemt.').text).toBe('De dakgoot lekt.\n\nEn de deur klemt.');
    expect(tidy('ten eerste de dakgoot lekt ten tweede de deur klemt', '1. Ten eerste: de dakgoot lekt.\n\n2. Ten tweede: de deur klemt.').text).toBe('Ten eerste: de dakgoot lekt.\n\nTen tweede: de deur klemt.');
    // "Een" is an article here.
    expect(tidy(`een schutting kopen ${AROUND}`, `1. Schutting kopen ${AROUND}`).text).toBe(`Een schutting kopen ${AROUND}`);
    // Another word in its place comes back.
    expect(tidy(`en hoe hoog wordt het twee mag de boom weg ${AROUND}`, `1. Hoe hoog wordt het?\n\n2. Mag de boom weg ${AROUND}`).text).toBe(`En hoe hoog wordt het?\n\n2. Mag de boom weg ${AROUND}`);
  });
});

describe('words put right', () => {
  it.each([
    ['a word that sounds like the right one', 'ik moet de vaas nog ophangen', 'ik moet de was nog ophangen', 'vaas → was'],
    ['a wrong ending', 'ik vindt dat een goed plan', 'ik vind dat een goed plan', 'vindt → vind'],
    ['a name that was ordinary words', 'neem een jas mee Wanda gaat het regenen', 'neem een jas mee, want dan gaat het regenen', 'Wanda → want dan'],
    ['ordinary words that were one word', 'de nieuwe versie kunnen we morgen de plooien', 'de nieuwe versie kunnen we morgen deployen', 'de plooien → deployen'],
    ['a word cut in two', 'de test omgeving ligt eruit', 'de testomgeving ligt eruit', 'test omgeving → testomgeving'],
    ['two words written as one', 'ik heb erg enoeg van', 'ik heb er genoeg van', 'erg enoeg → er genoeg'],
    ['a little word that was swallowed', 'ik weet dat je niks kan doen', 'ik weet dat je er niks aan kan doen', ' → er'],
    ['two little words that were swallowed', 'hij zei dat druk was', 'hij zei dat het er druk was', ' → het er'],
    ['a little word for another', 'we hebben er over de telefoon en gesproken', 'we hebben er over de telefoon in gesproken', 'en → in'],
    ['the wrong article', 'we wonen nu op de nieuwe adres', 'we wonen nu op het nieuwe adres', 'de → het'],
    ['a number cut in two', 'dat kost zes honderd euro', 'dat kost zeshonderd euro', 'zes honderd → zeshonderd'],
    ['a number cut in two, next to another spot', 'dat scheelt zo zes honderd euro Daan moeten we', 'dat scheelt zo zeshonderd euro. Dan moeten we', 'Daan → Dan'],
    ['a place, in English', 'we drive to the aisle of white', 'we drive to the Isle of Wight', 'aisle → Isle'],
    ['a number that was misheard', 'we stay there for free nights', 'we stay there for three nights', 'free → three'],
  ])('%s', (_, heard, written, spot) => {
    const { text, fixed, refused } = tidy(`${heard} ${AROUND}`, `${written} ${AROUND}`);
    expect(refused).toEqual([]);
    expect(fixed.map((f) => f.join(' → '))).toContain(spot);
    expect(text?.toLowerCase()).toBe(`${written} ${AROUND}`.toLowerCase());
  });

  it('something said twice, or started over, is written once', () => {
    expect(spots(`dan ga ik ik morgen ${AROUND}`, `Dan ga ik morgen ${AROUND}`)).toEqual({ fixed: ['ik → '], refused: [] });
    expect(spots(`en dan moeten we en dan moeten we eerst bellen ${AROUND}`, `En dan moeten we eerst bellen ${AROUND}`).refused).toEqual([]);
    expect(spots(`ik wilde uhm nog iets zeggen ${AROUND}`, `Ik wilde nog iets zeggen ${AROUND}`)).toEqual({ fixed: ['uhm → '], refused: [] });
  });

  it('a name only becomes another name when the app knows that name, and it is the same one', () => {
    const become = (heard: string, meant: string, names: string[]) => tidy(`gisteren heb ik ${heard} gesproken ${AROUND}`, `Gisteren heb ik ${meant} gesproken ${AROUND}`, names).text?.includes(meant);
    expect(become('Anoek', 'Anouk', [])).toBe(false);
    expect(become('Anoek', 'Anouk', ['Padel', 'Anouk'])).toBe(true);
    expect(become('Marc', 'Mark', ['Mark'])).toBe(true);
    expect(become('Vattenval', 'Vattenfall', ['Vattenfall'])).toBe(true);
    // Also when it is heard as a few ordinary words.
    expect(become('high rocks', 'Hyrox', ['Hyrox'])).toBe(true);
    // Somebody else stays somebody else.
    expect(become('Tim', 'Tom', ['Tom'])).toBe(false);
    expect(become('Anna', 'Anouk', ['Anouk'])).toBe(false);
    expect(become('Bram', 'Bart', ['Bart'])).toBe(false);
  });

  it('somebody else stays somebody else at the start of a sentence too, where every word has a capital', () => {
    expect(tidy(`dat was leuk Anna was er ook ${AROUND}`, `Dat was leuk. Anouk was er ook ${AROUND}`, ['Anouk']).text).toContain('Dat was leuk. Anna was er ook');
  });

  it('a name the app knows was heard right, also where every word has a capital', () => {
    const start = (heard: string, meant: string, names: string[] = []) => tidy(`${heard} vragen of hij nog komt ${AROUND}`, `${meant} vragen of hij nog komt ${AROUND}`, names).text!.split(' ')[0];
    expect(start('Daan', 'Dan', ['Daan'])).toBe('Daan');
    expect(start('Bram', 'Bran', ['Padel', 'Bram'])).toBe('Bram');
    expect(start('Moedig', 'Moet ik')).toBe('Moet'); // no name
    expect(tidy(`Daan Daan vragen of hij nog komt ${AROUND}`, `Daan vragen of hij nog komt ${AROUND}`, ['Daan']).fixed).toEqual([['Daan', '']]); // said twice
  });

  it('a word made from a name the app knows is not that name', () => {
    const become = (heard: string, meant: string) => /heeft om te (\S+)/.exec(tidy(`vragen of ze zin heeft om te ${heard} ${AROUND}`, `Vragen of ze zin heeft om te ${meant} ${AROUND}`, ['Padel', 'Hyrox', 'Vattenfall']).text!)![1];
    expect(become('padellen', 'Padel')).toBe('padellen');
    expect(become('padellen', 'padelen')).toBe('padellen');
    expect(become('padels', 'Padel')).toBe('padels');
    expect(become('paddel', 'Padel')).toBe('Padel'); // misheard
    expect(become('hyroks', 'Hyrox')).toBe('Hyrox');
    expect(become('Vattenval', 'Vattenfall')).toBe('Vattenfall');
  });

  it('what he put right by hand before is always accepted, for exactly those words', () => {
    const put = (heard: string, meant: string) => tidy(`kijk nog even naar ${heard} voor vrijdag ${AROUND}`, `Kijk nog even naar ${meant} voor vrijdag ${AROUND}`, [], [['de sjaak al', 'Sjaekel'], ['Kwak', 'Quack']]).text;
    expect(put('de sjaak al', 'Sjaekel')).toContain('naar Sjaekel voor');
    expect(put('de-Sjaak al', 'Sjaekel')).toContain('naar Sjaekel voor');
    expect(put('Kwak', 'Quack')).toContain('naar Quack voor');
    expect(put('Kwik', 'Quack')).toContain('naar Kwik voor');
  });
});

describe('only the words, for a short recording', () => {
  it.each([
    ['no full stops, commas or capitals of the model’s', 'leg de sleutel klaar zoetegene die komt erin kan', 'Leg de sleutel klaar, zodat degene die komt erin kan.', 'leg de sleutel klaar zodat degene die komt erin kan'],
    ['a sentence the model began says nothing about the word', 'de ladder terugbrengen wandie is van de buren', 'De ladder terugbrengen. Want die is van de buren.', 'de ladder terugbrengen want die is van de buren'],
    ['a name keeps its capital', 'morgen anoek bellen over zaterdag', 'Morgen Anouk bellen over zaterdag.', 'morgen Anouk bellen over zaterdag'],
    ['also where the model began a sentence, when it had one', 'dat was leuk Anoek was er ook bij', 'Dat was leuk. Anouk was er ook bij.', 'dat was leuk Anouk was er ook bij'],
    ['the marks and capitals that were heard stay', 'Fiets wegbrengen, want de bank, die voor, is lek.', 'fiets wegbrengen want de band die voor is lek', 'Fiets wegbrengen, want de band, die voor, is lek.'],
    ['two words for one, and one for two', 'de test omgeving is stuk moedig iemand bellen', 'De testomgeving is stuk. Moet ik iemand bellen?', 'de testomgeving is stuk moet ik iemand bellen'],
    ['a word that was said twice goes', 'dan ga ik ik morgen', 'Dan ga ik morgen.', 'dan ga ik morgen'],
    ['nothing put right is nothing changed', 'melk halen bij de boer', 'Melk halen, bij de boer!', 'melk halen bij de boer'],
  ])('%s', (_, heard, text, expected) => {
    expect(onlyWords(heard, text)).toBe(expected);
  });
});

describe('what goes back to the words as heard', () => {
  it.each([
    ['not', 'ik vind het niet erg', 'ik vind het erg'],
    ['a “not” that was never said', 'ik vind het erg', 'ik vind het niet erg'],
    ['none for one', 'ik heb een idee', 'ik heb geen idee'],
    ['none for one, said twice', 'ik heb geen een idee', 'ik heb een idee'],
    ['another number', 'we komen om vier uur', 'we komen om vijf uur'],
    ['a number for a little word', 'ik neem er een mee', 'ik neem er tien mee'],
    ['a word left out next to one that looks like it', 'dat was wat ik dacht', 'dat wat ik dacht'],
    ['another number, cut in two', 'dat kost zes honderd euro', 'dat kost zevenhonderd euro'],
    ['that for the', 'we begonnen met dat idee', 'we begonnen met het idee'],
    ['a number in digits', 'het nummer is 4471920 volgens haar', 'het nummer is 4471820 volgens haar'],
    ['another day', 'ik kan dinsdag wel', 'ik kan donderdag wel'],
    ['somebody else', 'dat heb ik gezegd', 'dat heb jij gezegd'],
    ['something for somebody', 'mijn rug is niet meer wat hij geweest is', 'mijn rug is niet meer wat het geweest is'],
    ['somebody who was never mentioned', 'anders kan de buurvrouw de sleutel geven', 'anders kan ik de buurvrouw de sleutel geven'],
    ['may for must', 'dat moet ik zelf doen', 'dat mocht ik zelf doen'],
    ['a little word that was said', 'de sleutel ligt bij hem en zijn vrouw is thuis', 'de sleutel ligt bij hem zijn vrouw is thuis'],
    ['another word that sounds nothing like it', 'ik was boos op hem', 'ik was teleurgesteld op hem'],
    ['a word that says something and was never said', 'ik ga er naartoe', 'ik ga er graag naartoe'],
    ['another order of words', 'dat wil ik gelijk even zeggen', 'dat wil ik even gelijk zeggen'],
    ['a word left out along with a sound', 'ik wilde uhm eigenlijk nog iets zeggen', 'ik wilde nog iets zeggen'],
    ['a detail he never gave', 'we nemen fiets mee', 'we nemen de rode fiets mee'],
    ['a translation', 'de meeting is verplaatst', 'de vergadering is verplaatst'],
  ])('%s', (_, heard, written) => {
    expect(tidy(`${heard} ${AROUND}`, `${written} ${AROUND}`).text?.toLowerCase()).toBe(`${heard} ${AROUND}`);
  });

  it('a stretch in other words', () => {
    const more = `${AROUND} maar ik bleef nog even op de bank zitten met een boek over vogels`;
    const heard = `toen zijn we maar weer vertrokken richting huis ${more}`;
    expect(tidy(heard, `Daarna gingen wij allemaal weg richting huis ${more}`).text?.toLowerCase()).toBe(heard);
  });

  it('a sentence the model skipped comes back, as a sentence', () => {
    const heard = `de klant was blij met de demo de knop werkte alleen niet dat lossen we morgen op ${AROUND}`;
    expect(tidy(heard, `De klant was blij met de demo. Dat lossen we morgen op ${AROUND}.`).text).toBe(`De klant was blij met de demo. De knop werkte alleen niet. Dat lossen we morgen op ${AROUND}.`);
  });

  it('a sentence the model made up goes, with its full stop', () => {
    const heard = `de klant was blij met de demo dat lossen we morgen op ${AROUND}`;
    const { text } = tidy(heard, `De klant was blij met de demo. Dat is mooi nieuws! Dat lossen we morgen op ${AROUND}.`);
    expect(text).toBe(`De klant was blij met de demo. Dat lossen we morgen op ${AROUND}.`);
  });

  it('words taken out or put back leave the sentence around them whole', () => {
    const later = `En daarna${AROUND.slice(9)}`;
    const heard = `het was druk WORDS gezellig ook ${AROUND}`;
    const back = (words: string, written: string) => tidy(heard.replace('WORDS', words), `${written} ${later}`).text?.replace(later, '…');
    // Made up, at the end of a sentence: its full stop stays.
    expect(tidy(`we gaan naar huis ${AROUND}`, `We gaan graag samen naar huis, hoor. ${later}`).text).toBe(`We gaan naar huis. ${later}`);
    // Left out at the start of the text.
    expect(tidy(`volgens mij gaan we naar huis ${AROUND}`, `Gaan we naar huis? ${later}`).text).toBe(`Volgens mij gaan we naar huis? ${later}`);
    // Left out inside a sentence, between two sentences, in front of the next one, and a whole sentence.
    expect(back('maar ook wel', 'Het was druk, gezellig ook.')).toBe('Het was druk, maar ook wel gezellig ook. …');
    expect(back('hoor', 'Het was druk. Gezellig ook.')).toBe('Het was druk hoor. Gezellig ook. …');
    expect(back('en', 'Het was druk. Gezellig ook.')).toBe('Het was druk. En gezellig ook. …');
    expect(back('de buren waren er', 'Het was druk.\n\nGezellig ook.')).toBe('Het was druk. De buren waren er.\n\nGezellig ook. …');
    // A name keeps its capital behind the word that came back.
    expect(tidy(`het was druk en Bram was er ook ${AROUND}`, `Het was druk. Bram was er ook. ${later}`).text).toBe(`Het was druk. En Bram was er ook. ${later}`);
    // Made up between two sentences, and a word of his own at the start of a paragraph or in quotation marks.
    expect(tidy(`het was druk iedereen lachte ${AROUND}`, `Het was druk. Echt heerlijk! Iedereen lachte. ${later}`).text).toBe(`Het was druk. Iedereen lachte. ${later}`);
    expect(tidy(`het was druk dinsdag gaan we weer ${AROUND}`, `Het was druk.\n\nDonderdag gaan we weer. ${later}`).text).toBe(`Het was druk.\n\nDinsdag gaan we weer. ${later}`);
    expect(tidy(`ze vroeg dinsdag weer om vier uur ${AROUND}`, `Ze vroeg: "Donderdag weer om vijf uur?" ${later}`).text).toBe(`Ze vroeg: "Dinsdag weer om vier uur?" ${later}`);
    // Left out at the very end.
    const long = `Het was een mooie dag in de stad en we hebben van alles gezien ${AROUND}`;
    expect(tidy(`${long} en dat was het hoor`, `${long}.`).text).toBe(`${long}. En dat was het hoor.`);
    expect(tidy(`${AROUND} toch`, `${AROUND}.`).text).toBe(`${AROUND} toch.`);
    expect(tidy(`${AROUND} en`, `${AROUND}.`).text).toBe(`${AROUND} en.`);
  });

  it('a change that only makes sense together with one it can’t accept goes back too', () => {
    const { text, refused } = tidy(`we hebben maar een stoel nodig ${AROUND}`, `We hebben nog een extra stoelen nodig ${AROUND}`);
    expect(text).toBe(`We hebben maar een stoel nodig ${AROUND}`);
    expect(refused).toEqual([['maar een stoel', 'nog een extra stoelen']]);
    // Two words apart still belongs together, three words apart does not.
    expect(spots(`we hebben maar een hele stoel nodig ${AROUND}`, `We hebben nog een hele stoelen nodig ${AROUND}`)).toEqual({ fixed: [], refused: ['maar een hele stoel → nog een hele stoelen'] });
    expect(spots(`we hebben maar een hele grote stoel nodig ${AROUND}`, `We hebben nog een hele grote stoelen nodig ${AROUND}`)).toEqual({ fixed: ['stoel → stoelen'], refused: ['maar → nog'] });
  });

  it('a word that moved to another place in the sentence is there once', () => {
    const heard = `misschien weet hij iemand die heeft vorig jaar zijn hele tuin op de schop genomen ${AROUND}`;
    const { text } = tidy(heard, `Misschien weet hij iemand die vorig jaar zijn hele tuin op de schop heeft genomen ${AROUND}`);
    expect(text?.toLowerCase()).toBe(heard);
  });

  it('a word put right stays right when “en” was left out next to it, and “en” comes back', () => {
    const back = (heard: string, written: string) => tidy(`${heard} ${AROUND}`, `${written} ${AROUND}`).text;
    expect(back('ik belde over de water schade en ik heb een vrouw gesproken', 'Ik belde over de waterschade. Ik heb een vrouw gesproken')).toContain('Ik belde over de waterschade. En ik heb een vrouw');
    expect(back('hij zei wie de bal pak en de volgende les is dinsdag', 'Hij zei wie de bal pakt. De volgende les is dinsdag')).toContain('wie de bal pakt. En de volgende les');
    expect(back('het dossier nummer is 4471920 en ze zei dat het klaar is', 'Het dossiernummer is 4471920. Ze zei dat het klaar is')).toContain('Het dossiernummer is 4471920. En ze zei');
    expect(back('we gaan zo maar Toon moest nog eten', 'We gaan zo, toen moest nog eten')).toContain('We gaan zo, maar toen moest');
  });

  it('another order is fine where the model starts a sentence, or cuts words at other places', () => {
    expect(tidy(`ik kon haar niet bijhouden onderweg vertelde ze over vroeger ${AROUND}`, `Ik kon haar niet bijhouden onderweg. Ze vertelde over vroeger ${AROUND}`).text).toContain('onderweg. Ze vertelde over');
    expect(tidy(`een brief en daar moet in staan dat het klaar is ${AROUND}`, `Een brief, en daarin moet staan dat het klaar is ${AROUND}`).text).toContain('daarin moet staan');
    expect(tidy(`ik vind niet dat het moet ${AROUND}`, `Ik vind dat het niet moet ${AROUND}`).text).toContain('Ik vind niet dat het moet');
    expect(tidy(`we gingen weg niet iedereen was blij ${AROUND}`, `We gingen weg. Iedereen was niet blij ${AROUND}`).text).toContain('We gingen weg. Niet iedereen was blij');
  });
});

describe('a text the model made its own', () => {
  const heard =
    'ik heb gisteren met de aannemer gesproken over de keuken en hij zei dat het zeker nog drie weken duurt voordat de kastjes er zijn want de fabriek heeft vertraging dus we moeten nog even geduld hebben en tot die tijd koken we gewoon op het gasstelletje van de camping';
  it('is not used: a summary, an answer, a translation, or nothing at all', () => {
    for (const written of [
      'De aannemer zegt dat de keuken nog drie weken duurt door vertraging bij de fabriek.',
      'Hier is de uitgeschreven tekst van je bericht.',
      'Yesterday I spoke with the contractor about the kitchen and he said it will certainly take another three weeks before the cabinets arrive because the factory is delayed.',
      '',
      '…',
    ]) {
      expect(tidy(heard, written).text).toBeNull();
    }
    expect(checked(heard, [])).toMatchObject({ text: null });
    expect(checked('', ['Iets'])).toMatchObject({ text: null });
  });

  it('is not used when it is cut off halfway', () => {
    expect(tidy(heard, 'Ik heb gisteren met de aannemer gesproken over de keuken en hij zei dat het zeker nog drie weken duurt.').text).toBeNull();
  });
});

describe('whatever the model does', () => {
  // A small random generator with a fixed seed, so a failure can be repeated.
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const VOCABULARY =
    'huis tuin keuken boom fiets regen trein koffie gisteren mooi lang kort rood groen denken lopen praten werken slapen eten drinken water brood kaas licht donker straat winkel buurman dokter'.split(' ');
  const word = () => VOCABULARY[random(VOCABULARY.length)]!;
  const core = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  /** Whether `got` is `heard` with the spots in `fixed` changed, in that order, and nothing else. */
  function follows(heard: string[], got: string[], fixed: [string, string][]): boolean {
    const split = (t: string) => t.split(/\s+/).map(core).filter(Boolean);
    const spots = fixed.map(([was, now]) => [split(was), split(now)] as const);
    const at = (list: string[], i: number, part: string[]) => part.every((w, n) => list[i + n] === w);
    const seen = new Set<string>();
    const todo: [number, number, number][] = [[0, 0, 0]];
    while (todo.length) {
      const [i, j, n] = todo.pop()!;
      if (i === heard.length && j === got.length && n === spots.length) return true;
      if (seen.has(`${i} ${j} ${n}`)) continue;
      seen.add(`${i} ${j} ${n}`);
      if (i < heard.length && core(heard[i]!) === got[j]) todo.push([i + 1, j + 1, n]);
      const spot = spots[n];
      if (spot && at(heard.map(core), i, spot[0]) && at(got, j, spot[1])) todo.push([i + spot[0].length, j + spot[1].length, n + 1]);
    }
    return false;
  }

  it('the text holds exactly the words as heard, apart from the spots it reports as put right', () => {
    let used = 0;
    for (let round = 0; round < 400; round++) {
      const heard = Array.from({ length: 40 + random(80) }, word);
      const written: string[] = [];
      let opens = true; // the model writes proper sentences: a capital after every end
      const write = (w: string) => {
        written.push(opens ? w[0]!.toUpperCase() + w.slice(1) : w);
        opens = false;
      };
      for (const w of heard) {
        const dice = random(40);
        if (dice === 0) continue; // left out
        if (dice === 1) write(word()); // made up
        write(dice === 2 ? word() : dice === 3 ? `${w}e` : w); // another word, another ending
        if (random(9) === 0) {
          const mark = ['.', ',', '?', '!', '…'][random(5)]!;
          written[written.length - 1] += mark;
          opens = mark !== ',';
          if (opens && random(4) === 0) written[written.length - 1] += '\n\n';
        }
      }
      const { text, fixed } = tidy(heard.join(' '), written.join(' ').replace(/\n\n /g, '\n\n'));
      if (text === null) continue;
      used++;
      expect(follows(heard, text.split(/\s+/).map(core).filter(Boolean), fixed), `round ${round}: ${text}`).toBe(true);
      // Never two marks in a row, a sentence without a capital, or an empty paragraph.
      expect(text).not.toMatch(/[.!?…,]{2}|\n\n\n|[.!?] \p{Ll}|^\p{Ll}/u);
      // And without its sentences it holds the same words.
      const bare = onlyWords(heard.join(' '), text);
      expect(bare.split(' ').map(core)).toEqual(text.split(/\s+/).map(core).filter(Boolean));
      expect(bare.slice(1)).toMatch(/^[\p{Ll} ]*$/u);
    }
    expect(used).toBeGreaterThan(300); // most of these texts are close enough to be used
  });
});

it('counts words the same way everywhere', () => {
  expect(spokenWords(" 's avonds – om 10:30 …  uur ")).toEqual(["'s", 'avonds', 'om', '10:30', 'uur']);
});
