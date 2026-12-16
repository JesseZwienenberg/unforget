// Short recordings (under 50 words) as speech recognition could have written them down. All made
// up. `heard` is the spot it got wrong, `meant` what was said there; without them every word is
// right and must stay, also the unusual ones.
export interface HeardCase {
  text: string;
  heard?: string;
  meant?: string;
}

export const HEARD_CASES: HeardCase[] = [
  // One word that was two, or the other way round, or cut in the wrong place.
  { text: 'leg de sleutel onder de mat zoetegene die komt schoonmaken erin kan', heard: 'zoetegene', meant: 'zodat degene' },
  { text: 'moedig de verzekering nog bellen over de ruitschade of is dat al geregeld', heard: 'moedig', meant: 'moet ik' },
  { text: 'zoek even uit wat het kost om de keuken te laten schilderen en ofdat voor de kerst nog kan', heard: 'ofdat', meant: 'of dat' },
  { text: 'hoeven we het feest van mama gaan aanpakken daar moeten we het zondag over hebben', heard: 'hoeven we', meant: 'hoe we' },
  { text: 'een cadeau kopen voor de bruine loft van Lisa en Tom', heard: 'bruine loft', meant: 'bruiloft' },
  { text: 'de tuinstoel zit los dus neem de in bus sleutel mee uit de schuur', heard: 'in bus sleutel', meant: 'inbussleutel' },
  { text: 'de kat moet vrijdag naar de dierenarts voor zijn in enting', heard: 'in enting', meant: 'inenting' },
  { text: 'het rapport moet donderdag bij de klant zijn dus woensdag alles nog een keer na lopen', heard: 'na lopen', meant: 'nalopen' },
  { text: 'vanaf volgende maand elke week honderd euro op zij zetten voor de vakantie', heard: 'op zij', meant: 'opzij' },
  { text: 'dakgoot schoonmaken voor het gaat vriezen anders krijgen we lekken asje', heard: 'lekken asje', meant: 'lekkage' },
  { text: 'de tent moet nog drogen anders gaat die schimmel en', heard: 'schimmel en', meant: 'schimmelen' },
  { text: 'ik zat te denken we kunnen de woonkamer opsplitsen met een boekenkast dan heeft iedereen een eigenwerk plek', heard: 'eigenwerk plek', meant: 'eigen werkplek' },
  { text: 'de sleutels van het huisje liggen bij de reset sie', heard: 'reset sie', meant: 'receptie' },
  { text: 'het gesprek met de bank is ver zet naar volgende week', heard: 'ver zet', meant: 'verzet' },
  { text: 'de logeerkamer moet nog op geruimd worden voordat opa en oma komen', heard: 'op geruimd', meant: 'opgeruimd' },
  { text: 'zorg datter genoeg drinken is voor zondag', heard: 'datter', meant: 'dat er' },
  { text: 'put the ladder back in the shed sore can find it next time', heard: 'sore', meant: 'so we' },
  { text: 'check if the in voice for the kitchen has been paid', heard: 'in voice', meant: 'invoice' },
  { text: 'the shelf in the bathroom is falling a part so get some wood glue', heard: 'a part', meant: 'apart' },
  // One word that was another.
  { text: 'de planten op het balken hebben ook water nodig', heard: 'balken', meant: 'balkon' },
  { text: 'de bon van de schoenen bewaren want de garandeert loopt nog twee jaar', heard: 'garandeert', meant: 'garantie' },
  { text: 'Sanne vragen of ze het recept van die so nog heeft', heard: 'so', meant: 'soep' },
  { text: 'vraag of de monteur ook naar de kraan in de badkamer kan kijken die drubbelt de hele nacht', heard: 'drubbelt', meant: 'druppelt' },
  { text: 'de lamp in de hal is kapot een nieuwe halen met een grote vetting', heard: 'vetting', meant: 'fitting' },
  { text: 'als het zaterdag droog is kunnen we de schuur erven en anders een week later', heard: 'erven', meant: 'verven' },
  { text: 'ask the landlord weather the rent goes up in january', heard: 'weather', meant: 'whether' },
  { text: 'check the tire pleasure before we drive to the coast', heard: 'pleasure', meant: 'pressure' },
  { text: 'book a cable for four at the Italian place', heard: 'cable', meant: 'table' },
  // Every word is right.
  { text: 'Bram vragen of hij zijn oude skeelers nog heeft' },
  { text: 'de haag ook aan de achterkant snoeien want daar groeit hij over de schutting' },
  { text: 'opzoeken of je met een camper Parijs in mag vanwege die milieuzone' },
  { text: 'een tikkie sturen voor de pizza van gisteren' },
  { text: 'de zuurdesem voeren voor het weekend' },
  { text: 'de kat moet weer ontvlooid worden' },
  { text: 'schaatsen laten slijpen voor het gaat vriezen' },
  { text: 'de koekoeksklok van opa naar de klokkenmaker brengen' },
  { text: 'Fleur vragen of ze de kajak terug wil brengen' },
  { text: 'zondag wadlopen met de familie van Lisa' },
  { text: 'een rol ducttape en kit voor de douche halen' },
  { text: 'paardenbloemen uit het gras steken voor ze gaan pluizen' },
  { text: 'mijn hielspoor speelt weer op dus de fysio bellen' },
  { text: 'we moeten het nog hebben over wie er kookt met kerst en wie de toetjes maakt' },
  { text: 'ik denk dat we beter de trein kunnen nemen want parkeren is daar niet te doen' },
  { text: 'het kookeiland lijkt me mooi maar dan moet de leiding onder de vloer door' },
  { text: 'de sleutel van de schuur hangt niet meer aan het haakje dus even rondvragen' },
  { text: 'kijken of de kapstok bij de kringloop er nog staat' },
  { text: 'tell Mark that the parcel is with the neighbours and that he can pick it up after six' },
  { text: 'the sourdough starter needs feeding twice a day this week' },
  { text: 'ask Priya if her cello teacher has room for one more' },
  { text: 'we should get a second key made for the bike lock' },
];
