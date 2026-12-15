// The eval set for the tidy step: long messages told with the mic, the way speech recognition
// writes them down. Run against the real model with the "Eval sorting" workflow, together with
// the other sets. Never run in CI. Every message, name and number here is made up; the mistakes
// are of the kinds speech recognition really makes (a word that sounds alike, a wrong ending, a
// word cut in two, a name that was ordinary words, a small word missing or written twice).

export interface TidyCase {
  name: string;
  heard: string;
  /** Spots to put right: the words that must be there afterwards (any of them), lower case, no punctuation. */
  fix: { was: string; now: string[] }[];
  /** Words that could look odd but are right: they must still be there, lower case, no punctuation. */
  keep: string[];
  /** At least this many sentences. */
  sentences: number;
  /** Names and words the app knows. */
  names?: string[];
}

export const TIDY_CASES: TidyCase[] = [
  {
    name: 'a message to the landlord',
    heard:
      'hoi Willem ik wilde even laten weten dat de verwarming in de slaapkamer het sinds gisteravond niet meer doet ik heb al geprobeerd om de radiator te ontluchten Maar er kwam alleen een beetje water uit en daarna werd hij weer koud de ketel zelf staat gewoon op anderhalve baar dus daar ligt het denk ik niet aan ik vind het niet heel erg voor een paar dagen maar mijn dochter slaap daar ook en die is een beetje ziek Dus als er van de week iemand langs kan komen zou dat heel fijn zijn ik ben woensdag en donderdag de hele dag thuis want Dan werk ik vanaf huis en anders kan de buurvrouw de sleutel geven laat maar even weten wat het beste uit kom',
    fix: [
      { was: 'anderhalve baar', now: ['anderhalve bar'] },
      { was: 'dochter slaap daar', now: ['dochter slaapt daar'] },
      { was: 'beste uit kom', now: ['beste uitkomt', 'beste uit komt'] },
    ],
    keep: ['hoi willem', 'woensdag en donderdag', 'te ontluchten', 'een beetje ziek', 'denk ik niet aan', 'want dan werk ik vanaf huis'],
    sentences: 6,
  },
  {
    name: 'an idea for an app',
    heard:
      'oké dus ik zat net in de trein en toen dacht ik aan dat idee voor die moestuin app wat ik eigenlijk wil is dat je een foto maakt van een plant en dat die dan zegt wat het is en wanneer je hem moet oogsten maar dan zonder account en zonder reclame want dat vind ik bij al die andere apps zo irritant en dan zou je ook een soort kalender kunnen hebben waar in staat wat je deze maand moet zaaien en dan niet voor Amerika maar gewoon voor het Nederlandse weer en misschien kun je het ook delen met de buren zodat je weet wie er te veel koor jets heeft dat is altijd zo in augustus dan heeft iedereen er te veel en niemand weet waar hij ze laten moet ik moet wel even uit zoeken of er al een gratis data base bestaat met planten anders is het veel te veel werk en Toon dacht ik ook nog als je hem kwijt bent die plant dan kun je gewoon zoeken op kleur',
    fix: [
      { was: 'koor jets', now: ['courgettes'] },
      { was: 'uit zoeken', now: ['uitzoeken'] },
      { was: 'data base', now: ['database'] },
      { was: 'en toon dacht ik', now: ['en toen dacht ik ook'] },
    ],
    keep: ['zo irritant', 'een soort kalender', 'niet voor amerika', 'augustus', 'waar hij ze laten moet', 'op kleur'],
    sentences: 6,
  },
  {
    name: 'points for the stand-up',
    heard:
      'voor morgen in de stand op wil ik drie dingen zeggen ten eerste dat de import van Vattenfall weer is vastgelopen en dat dat komt door die lege regels in het bestand ten tweede dat mijn poel rekwest al sinds maandag klaar staat en dat nog niemand er naar heeft gekeken en dat ik dus niet verder kan en ten derde dat ik vrijdag vrij ben dus dat iemand anders de demo moet doen ik denk dat Sanne dat wel wil want die heeft hem vorige keer ook gedaan en dat ging gewoon goed oh ja en de klant wil een koppel ing met Excel maar dat staat niet in de offerte dus daar moet iemand met verkoop over praten Joost zei dat hij dat wel wilde doen maar dat heb ik hem vorige maand ook horen zeggen',
    fix: [
      { was: 'stand op', now: ['standup', 'stand up'] },
      { was: 'poel rekwest', now: ['pull request'] },
      { was: 'koppel ing', now: ['koppeling'] },
    ],
    keep: ['vattenfall', 'drie dingen', 'ten eerste', 'ten tweede', 'ten derde', 'maandag', 'vrijdag vrij', 'sanne', 'joost', 'in de offerte', 'oh ja'],
    sentences: 5,
  },
  {
    name: 'thinking out loud about being tired',
    heard:
      'ik merk dat ik de laatste weken veel sneller moe ben en ik weet niet zo goed waar dat aan ligt ik slaap eigenlijk best goed Maar ik heb het idee dat ik te weinig buiten kom want als ik een dag thuis werk dan zit ik van acht tot zes achter mijn scherm en dan heb ik s avonds nergens meer zin in misschien moet ik gewoon afspreken met mijn zelf dat ik elke dag na de lunch een half uur ga wandelen ook als het regen dat deed ik in de zomer ook en toen voelde ik me echt een stuk beter en ik wil ook weer gaan hard lopen maar dan rustig op bouwen want vorig keer had ik na drie weken al last van mijn knie en toen ben ik ermee gestopt en dat wil ik niet nog een keer',
    fix: [
      { was: 'met mijn zelf', now: ['met mezelf', 'met mijzelf'] },
      { was: 'als het regen', now: ['als het regent'] },
      { was: 'hard lopen', now: ['hardlopen'] },
      { was: 'op bouwen', now: ['opbouwen'] },
      { was: 'vorig keer', now: ['vorige keer'] },
    ],
    keep: ['eigenlijk best goed', 'van acht tot zes', 'een half uur', 'echt een stuk beter', 'drie weken', 'nergens meer zin in'],
    sentences: 6,
  },
  {
    name: 'planning a birthday with the family',
    heard:
      "we moeten het even hebben over de verjaardag van opa want die wordt negentig en ik vind dat we daar wel iets mee moeten doen hij zegt zelf dat hij geen feest wil maar dat zegt hij altijd en vorige keer was hij achteraf toch heel blij dus mijn voorstel is dat we met z'n allen gaan eten bij dat restaurant aan de haven en dan vragen we oom Henk en tante Ria er ook bij Denis het nog met een groep van twaalf mensen te doen ik kan wel reserveren maar dan moet ik wel weten of iedereen op die zaterdag kan en of er nog mensen zijn die geen vis lusten en voor het cadeau dacht ik aan een boek met foto's van vroeger want Ineke familie liggen nog wel ergens van die oude dozen als we allemaal twintig euro in leggen dan komen we een heel eind",
    fix: [
      { was: 'denis het', now: ['dan is het'] },
      { was: 'ineke familie', now: ['in elke familie'] },
      { was: 'in leggen', now: ['inleggen'] },
    ],
    keep: ['oom henk', 'tante ria', 'negentig', 'twaalf mensen', 'geen feest', 'geen vis', 'twintig euro', 'zn allen', 'een heel eind'],
    sentences: 6,
  },
  {
    name: 'saying sorry to a friend',
    heard:
      'hé Bram ik zat nog na te denken over gisteren en ik wil toch even zeggen dat het me spijt hoe ik reageerde toen je vroeg of ik zaterdag kon helpen met verhuizen ik was gewoon heel moe van het werk en ik had het gevoel dat iedereen iets van me wou en toen heb ik dat op jouw afgereageerd terwijl jij er niks aan kon doen ik wil je juist heel graag helpen want jij hebt mij toen ook geholpen met de keuken dus ik ben er zaterdag gewoon om negen uur en ik neem de steek wagen mee en als je nog dozen nodig heb dan heb ik er ook nog een stuk of tien in de schuur staan laten we daarna een biertje drinken dan is het wat mij betreft klaar',
    fix: [
      { was: 'op jouw afgereageerd', now: ['op jou afgereageerd'] },
      { was: 'steek wagen', now: ['steekwagen'] },
      { was: 'nodig heb dan', now: ['nodig hebt dan'] },
    ],
    keep: ['hé bram', 'van me wou', 'niks aan kon doen', 'negen uur', 'een stuk of tien', 'wat mij betreft klaar', 'juist heel graag', 'het me spijt'],
    sentences: 5,
  },
  {
    name: 'the trip to Scotland (English)',
    heard:
      "so I've been thinking about the trip to Scotland and I really think we should go in may instead of july because the midges are terrible in summer and the hotels are almost twice as expensive Anouk said she can get a week off if she asks before the end of january so we need to decide soon I would like to fly to Edinburgh and then rent a car and drive up to the aisle of sky and stay there for a few nights and then on the way back we could do one night near Loch Ness just because it's fun we should also check if we need to book the fairy in advance because last time we nearly missed it and then we had to wait for ours and I was so cold I could cry",
    fix: [
      { was: 'aisle of sky', now: ['isle of skye'] },
      { was: 'book the fairy', now: ['book the ferry'] },
      { was: 'wait for ours', now: ['wait for hours'] },
    ],
    keep: ['in may instead of july', 'midges', 'anouk', 'a week off', 'end of january', 'one night near loch ness', 'so cold i could cry'],
    sentences: 6,
  },
  {
    name: 'what the padel coach said',
    heard:
      'even onthouden van de les van vandaag bij de bandeja moet ik mijn elleboog hoger houden en de bal meer voor me raken want nu raak ik hem steeds te laat en dan gaat hij in het net en Marco zei ook dat ik na de service sneller naar voren moet lopen want ik blijf te lang achter in staan de lob gaat eigenlijk best goed maar die moet hoger zodat ik tijd heb om samen met Demi naar het net te gaan en we moeten minder praten nee wacht we moeten juist meer praten dat is wat hij zei dus roepen wie de middelste bal pak en de volgende les is op dinsdag om half acht op baan vier en dan gaan we oefenen met uit het glas spelen',
    fix: [
      { was: 'achter in staan', now: ['achterin staan'] },
      { was: 'bal pak en', now: ['bal pakt en'] },
    ],
    keep: ['bandeja', 'elleboog', 'de lob', 'nee wacht we moeten juist meer praten', 'minder praten', 'dinsdag om half acht', 'baan vier', 'uit het glas'],
    sentences: 5,
  },
  {
    name: 'a call with the insurance company',
    heard:
      'ik heb net gebeld met de verzekering over die water schade en ik heb een vrouw gesproken die heette denk ik mevrouw Pietersen en die zei dat de expert niet voor de zevende kan komen wat ik echt belachelijk vind want het lekt al twee weken het dossier nummer is 4471920 en ze zei dat we alles moeten fotograferen voordat we iets weg gooien dus ook de vloer bedekking en die kast van jouw moeder en als we een nood reparatie laten doen dan krijgen we dat vergoed tot vijf honderd euro maar dan moeten we wel de bon bewaren ik heb gevraagd of ze dat op de mail kon zetten en dat zou ze doen maar ik heb nog niks gezien dus als er morgen niks is dan bel ik nog een keer want dit schiet niet op hart werken en dan zo behandeld worden',
    fix: [
      { was: 'water schade', now: ['waterschade'] },
      { was: 'dossier nummer', now: ['dossiernummer'] },
      { was: 'weg gooien', now: ['weggooien'] },
      { was: 'vloer bedekking', now: ['vloerbedekking'] },
      { was: 'nood reparatie', now: ['noodreparatie'] },
      { was: 'hart werken', now: ['hard werken'] },
    ],
    keep: ['4471920', 'de zevende', 'twee weken', 'pietersen', 'nog niks gezien', 'als er morgen niks is', 'jouw moeder', 'echt belachelijk'],
    sentences: 6,
  },
  {
    name: 'nothing misheard, odd words that are right',
    heard:
      'gisteren was ik met oma in de kapel om een kaarsje aan te steken en daarna wilde ze per se nog naar de markt voor een haring en een pond boerenkool ze is drieëntachtig maar ze loopt nog als een kievit ik kon haar amper bijhouden onderweg vertelde ze over vroeger dat ze met de bakfiets van opa naar zee gingen en dat hij dan zijn gebit kwijtraakte in de golven ik weet niet of dat echt gebeurd is maar ze moest er zelf zo om lachen dat we even moesten gaan zitten op de terugweg viel ze in slaap in de bus met haar hoofd tegen het raam en toen dacht ik dit moet ik vaker doen want je weet nooit hoe lang het nog kan',
    fix: [],
    keep: ['kapel', 'per se', 'haring', 'boerenkool', 'drieentachtig', 'als een kievit', 'bakfiets', 'zijn gebit', 'amper', 'je weet nooit hoe lang het nog kan'],
    sentences: 6,
  },
  {
    name: 'a message that sounds like a request',
    heard:
      'ik moet nog een mail schrijven aan de gemeente over de parkeer vergunning en daar moet in staan dat wij sinds maart op de nieuwe adres wonen en dat de oude vergunning nog op het vorige kenteken staat schrijf die mail in het Engels want de behandelaar spreekt geen Nederlands en maak er een korte samenvatting van voor de buren die hebben namelijk precies hetzelfde probleem en vergeet niet om te vragen hoe lang het duur want vorige keer moest ik acht weken wachten en toen had ik ondertussen al twee boetes en die kreeg ik ook niet terug',
    fix: [
      { was: 'parkeer vergunning', now: ['parkeervergunning'] },
      { was: 'de nieuwe adres', now: ['het nieuwe adres', 'ons nieuwe adres'] },
      { was: 'hoe lang het duur', now: ['hoe lang het duurt'] },
    ],
    keep: ['schrijf die mail in het engels', 'korte samenvatting', 'geen nederlands', 'sinds maart', 'acht weken', 'twee boetes', 'ook niet terug'],
    sentences: 4,
  },
  {
    name: 'starting over and little words',
    heard:
      'wat ik wat ik eigenlijk wilde zeggen over dat feest is dat ik het wel leuk vond maar dat ik me op een gegeven moment een beetje buiten gesloten voelde iedereen kende elkaar al van de studie en ik stond daar maar een beetje met mijn glas en en toen kwam Demi naar me toe en die vroeg hoe het met me ging en dat was echt heel lief van haar ik denk dat ik haar een keer moet uitnodigen om te komen eten of zo maar ik weet niet of ze daar zin heeft want we kennen elkaar eigenlijk nauwelijks misschien kan ik eerst een berichtje sturen om haar te bedanken en dan zie ik wel of ze terug schrijf en als ze niks zegt dan is het ook goed',
    fix: [
      { was: 'wat ik wat ik', now: ['wat ik eigenlijk wilde'] },
      { was: 'buiten gesloten', now: ['buitengesloten'] },
      { was: 'of ze daar zin heeft', now: ['of ze daar zin in heeft'] },
      { was: 'terug schrijf', now: ['terugschrijft', 'terug schrijft'] },
    ],
    keep: ['een beetje met mijn glas', 'op een gegeven moment', 'echt heel lief', 'of zo', 'eigenlijk nauwelijks', 'demi', 'dan is het ook goed'],
    sentences: 5,
  },
];

/** One message of about ten minutes: longer than one call takes, so it goes in parts. */
export const VERY_LONG: TidyCase = {
  name: 'ten minutes about the new kitchen',
  heard: [
    'goed ik ga even alles op een rijtje zetten over de keuken want ik raak het overzicht kwijt en als ik het niet ergens neer zet dan vergeet ik de helft we zijn dus begonnen met dat idee dat we alleen de kastjes zouden vervangen en het blad en dat we de rest zouden laten zoals het was maar toen kwam die man van de keukenzaak langs en die zei dat de leidingen zo oud zijn dat hij daar geen nieuwe keuken op aan wil sluiten en dat snap ik ook wel want die leidingen zijn van voor de oorlog volgens mij',
    'dus toen hebben we een loodgieter laten komen en die heeft gekeken en die zei nou dat valt wel mee maar er moet wel een stuk vervangen worden onder de gootsteen en dat kost dan ongeveer achthonderd euro en dat is zonder de tegels want die moeten er dan ook af en of je die tegels nog kunt krijgen dat weet niemand want dat merk bestaat niet meer dus misschien moeten we dan toch de hele wand opnieuw laten tegelen en dan zit je al snel op het dubbele',
    'wat ik zelf belangrijk vind is dat er genoeg licht komt want nu sta je altijd in je eigen schaduw te snijden en dat is gewoon niet handig en gevaarlijk ook ik heb me vorige week nog flink in mijn vinger gesneden dus ik wil van die lampjes onder de boven kastjes en dan liefst met een schakelaar bij de deur en niet met zo een app want dat is leuk voor een week en daarna doet niemand het meer',
    'Anouk wil heel graag een groot fornuis met zes pitten maar ik vraag me af of we dat echt gaan gebruiken want we koken meestal met twee pannen en als je dan ziet wat zo een ding kost dan kun je daar ook een hele week voor op vakantie maar goed zij kookt het vaakst dus ze mag daar van mij wel het laatste woord over hebben en ze heeft ook gelijk dat je het voor lange tijd koopt het vorige fornuis hebben we ook zeventien jaar gehad',
    'dan de vloer daar waren we het eigenlijk snel over eens want we willen allebei geen hout in de keuken dus het worden tegels of van dat giet beton en dat laatste vind ik mooier maar ik heb gelezen dat het kan scheuren als de onder vloer niet goed is en onze vloer is natuurlijk zo scheef als wat als je een knikker bij de deur neer legt dan rolt hij helemaal naar de koelkast dus dat moet eerst uitgezocht worden en ik wil niet nog een keer iemand laten komen die er voor honderd euro naar kijkt en dan zegt dat hij het ook niet weet',
    'over de planning de keukenzaak zegt dat de lever tijd zes tot acht weken is en dat betekent dat we het nooit voor de kerst gaan redden tenzij we deze week nog beslissen en dat gaat niet lukken want mijn ouders komen dit weekend en Anouk moet maandag een presentatie geven dus ik zou zeggen we mikken op februari en dan vragen we of we bij de buren mogen koken of we halen gewoon veel soep in huis en we zetten het gasstelletje van de camping in de schuur dat hebben we toen met de badkamer ook gedaan en dat ging prima behalve die ene keer met de vis',
    'wat er nu moet gebeuren is dat ik de loodgieter terug bel en vraag of hij een offerte op papier kan zetten want ik heb nu alleen een bedrag op de achter kant van een kaartje en dat ik een foto van de meter kast stuur naar die elektricien want voor zo een groot fornuis heb je kracht stroom nodig en ik weet niet of we dat hebben en Anouk gaat kijken of er nog tegels liggen op zolder dat zou zomaar kunnen want de vorige bewoners hebben daar van alles laten liggen ook een hele stapel behang en een opgezette vogel en ja dat moet je dan ook maar net leuk vinden',
    'en dan het geld we hadden gezegd maximaal twaalf duizend euro en als ik alles optel dan zitten we nu op dertien en een half en dan heb ik de koelkast nog niet eens meegerekend dus er moet iets af en ik denk dat we dan het beste kunnen kijken naar die kastjes want of je nou die hele dure neemt of die van een gewone winkel als de deurtjes dicht zijn zie je het verschil toch niet en dat is ook wat mijn vader zegt en die heeft zijn hele leven keukens getimmerd dus die zal het wel weten',
    'o ja en de kleur daar zijn we nog niet uit ik wil groen en zij wil wit en nu hebben we overal staaltjes op de muur geplakt en elke ochtend kijken we ernaar en dan zijn we het weer oneens dus misschien moeten we het gewoon door mijn zus laten kiezen die heeft daar verstand van en dan hebben we allebei een beetje gelijk of allebei een beetje pech het is maar hoe je het bekijk',
  ].join(' '),
  fix: [
    { was: 'neer zet dan', now: ['neerzet dan'] },
    { was: 'boven kastjes', now: ['bovenkastjes'] },
    { was: 'giet beton', now: ['gietbeton'] },
    { was: 'onder vloer', now: ['ondervloer'] },
    { was: 'lever tijd', now: ['levertijd'] },
    { was: 'achter kant', now: ['achterkant'] },
    { was: 'meter kast', now: ['meterkast'] },
    { was: 'kracht stroom', now: ['krachtstroom'] },
    { was: 'je het bekijk', now: ['je het bekijkt'] },
  ],
  keep: ['achthonderd euro', 'zes pitten', 'zeventien jaar', 'een knikker', 'honderd euro', 'zes tot acht weken', 'februari', 'die ene keer met de vis', 'opgezette vogel', 'dertien en een half', 'ik wil groen en zij wil wit'],
  sentences: 40,
};
