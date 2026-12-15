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
  /** Words he put right by hand before: as heard, and what he said. */
  corrected?: [string, string][];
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
      { was: 'ineke familie', now: ['in elke familie', 'in de familie'] },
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
    sentences: 4,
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
  // --- many words wrong, also ones that are real words: only the story tells what he said
  {
    name: 'talking it out with a colleague',
    heard:
      'ik heb vanochtend eindelijk met Joost gepraat en ik zag daar al weken tegen op want ik had de hele tijd een soort knop in mijn maag als ik hem zag lopen ik heb gezegd dat ik het niet fijn vind hoe hij in vergadering mij steeds onder breekt en dat ik dan het gevoel heb dat mijn mening er niet toe doe en hij schrok daar echt van hij zei dat hij dat helemaal niet door had en dat hij gewoon enthousiast word als het over techniek ga toen heb ik ook gezegd dat ik zelf eerder aan de bel had moet trekken want nu was het voor mij de druppel die de hemel deed overlopen terwijl hij van niks wist we hebben afgesproken dat hij me laat uit praten en dat ik het meteen zeg als het weer gebeurt ik ben blij dat we het niet onder stoelen of banden hebben gestoken want nu kunnen we met een schone lij verder',
    fix: [
      { was: 'een soort knop in', now: ['een soort knoop in'] },
      { was: 'in vergadering mij', now: ['in vergaderingen mij', 'in de vergadering mij', 'in een vergadering mij'] },
      { was: 'onder breekt', now: ['onderbreekt'] },
      { was: 'niet toe doe', now: ['niet toe doet'] },
      { was: 'enthousiast word', now: ['enthousiast wordt'] },
      { was: 'over techniek ga', now: ['over techniek gaat'] },
      { was: 'had moet trekken', now: ['had moeten trekken'] },
      { was: 'die de hemel deed', now: ['die de emmer deed'] },
      { was: 'uit praten', now: ['uitpraten'] },
      { was: 'stoelen of banden', now: ['stoelen of banken'] },
      { was: 'schone lij', now: ['schone lei'] },
    ],
    keep: ['al weken tegen op', 'daar echt van', 'niet door had', 'van niks wist', 'ik ben blij dat', 'joost'],
    sentences: 7,
  },
  {
    name: 'the new restaurant',
    heard:
      "dus we waren gisteren bij dat nieuwe restaurant aan de gracht en ik moet zeggen het viel me een beetje tegen de ober was heel vriendelijk daar niet van maar we hebben echt drie kwartier op het voor gerecht zitten wachten en toen het kwam was de soep lauw Sanne had de vis en die was wel heel lekker zij ze maar mijn vlees was zo taal als een schoenzool en toen ik er wat van zei kreeg ik een gratis koffie nou daar koop ik dus niks voor het rekening viel ook niet mee we waren met z'n tweeën ruim honderd euro kwijt en dan had ik nog honger ook ik denk niet dat ik er nog een keer heen ga tenzij iemand anders betaal dan zeg ik geen nee het uit zicht was trouwens wel prachtig je keek zo over het water en al die lichtjes dus voor een drankje zou ik het wel aan raden",
    fix: [
      { was: 'voor gerecht', now: ['voorgerecht'] },
      { was: 'lekker zij ze', now: ['lekker zei ze'] },
      { was: 'zo taal als', now: ['zo taai als'] },
      { was: 'het rekening', now: ['de rekening'] },
      { was: 'anders betaal', now: ['anders betaalt'] },
      { was: 'uit zicht', now: ['uitzicht'] },
      { was: 'aan raden', now: ['aanraden'] },
    ],
    keep: ['daar niet van', 'drie kwartier', 'de soep lauw', 'daar koop ik dus niks voor', 'ruim honderd euro', 'geen nee', 'al die lichtjes'],
    sentences: 7,
  },
  {
    name: 'the fence between the gardens',
    heard:
      'even over de schutting want daar moeten we het nog over hebben de buurman stond er gisteren weer over te zeuren en hij heeft ergens ook wel gelijk hij hangt scheef en bij de volgende storm ligt hij er gewoon uit maar ik vind het niet reden lijk dat wij alles moeten betalen want hij staat precies op de graan ik heb op gezocht hoe dat zit en als hij op de erf grens staat dan moet je de kosten dele dus ik stel voor dat we samen naar de bouw markt gaan en dat we het zelf doen dat scheelt zo zes honderd euro Daan moeten we alleen wel iemand hebben die een grond boor heeft want met de hand ben je een week bezig en mijn rug is ook niet meer wat hij geweest is misschien weet Bram iemand die heeft vorig jaar zijn hele tuin op de schop genomen',
    fix: [
      { was: 'reden lijk', now: ['redelijk'] },
      { was: 'op de graan', now: ['op de grens'] },
      { was: 'op gezocht', now: ['opgezocht'] },
      { was: 'erf grens', now: ['erfgrens'] },
      { was: 'kosten dele', now: ['kosten delen'] },
      { was: 'bouw markt', now: ['bouwmarkt'] },
      { was: 'zes honderd', now: ['zeshonderd'] },
      { was: 'daan moeten we', now: ['dan moeten we'] },
      { was: 'grond boor', now: ['grondboor'] },
    ],
    keep: ['te zeuren', 'ergens ook wel gelijk', 'hangt scheef', 'een week bezig', 'op de schop genomen', 'bram', 'niet meer wat hij geweest is'],
    sentences: 7,
  },
  {
    name: 'a message about grandma’s house',
    heard:
      'zondag moeten we het huis van oma leeg maken en ik wil daar eigenlijk nog even iets over zeggen Want ik merk dat ik het veel moet lijker vind dan ik had gedacht ik denkt dat jij dat ook heb maar dat je het niet zo snel zeg we hebben daar als kind zo vel tijd door gebracht en als ik nu door de kamers loop dan voel ik een heel raar soort leeg te alsof er iets uit mij wordt gehaald en ik word ook wel moe van al die mensen die door het huis loop en zeggen wat ze er allemaal uit gaan breek Ik snap het wel hoor want zij weten natuurlijk ook niet wat daar allemaal is gebeurt ik wil alleen niet dat we het in een middag je even snel doen kunnen we niet gewoon eerst samen koffie drinken aan die oude tafel en dan pas gaan beginnen met in pakken en als er iets is dat jij graag wil hebben zeg het dan gewoon dan hoeven we daar later geen gedoe over te krijgen ik wil zelf alleen de klok uit de gang maar als jij die ook wil dan vind ik het ook goed',
    fix: [
      { was: 'leeg maken', now: ['leegmaken'] },
      { was: 'moet lijker', now: ['moeilijker'] },
      { was: 'ik denkt dat', now: ['ik denk dat'] },
      { was: 'jij dat ook heb', now: ['jij dat ook hebt'] },
      { was: 'zo snel zeg', now: ['zo snel zegt'] },
      { was: 'zo vel tijd', now: ['zoveel tijd', 'zo veel tijd'] },
      { was: 'door gebracht', now: ['doorgebracht'] },
      { was: 'leeg te', now: ['leegte'] },
      { was: 'het huis loop', now: ['het huis lopen'] },
      { was: 'uit gaan breek', now: ['uit gaan breken'] },
      { was: 'middag je', now: ['middagje'] },
      { was: 'in pakken', now: ['inpakken'] },
    ],
    keep: ['nog even iets over zeggen', 'uit mij wordt gehaald', 'wel moe van', 'ik snap het wel hoor', 'die oude tafel', 'geen gedoe', 'de klok uit de gang', 'dan vind ik het ook goed', 'niet gewoon eerst samen'],
    sentences: 8,
  },
  {
    name: 'the meeting with the client (English)',
    heard:
      'okay so the meeting with the client went better than I expected I was really dreading it because the last time they were so angry about the delay but this time they were actually very understand and they even said that the new version is a big improve meant they do want to change the launch date though because there head of marketing is on leaf until the middle of march so we are now looking at the first week of april which is good for us because the testing is taking much longer then planned I still need to tell Sanne because she already booked her holiday around the old date and she is going to be so a noid about it maybe I can offer to cover for her that week and we should write down what we agreed on because last time everyone remembered something different and that cost us a hole month',
    fix: [
      { was: 'very understand', now: ['very understanding'] },
      { was: 'improve meant', now: ['improvement'] },
      { was: 'there head of', now: ['their head of'] },
      { was: 'on leaf', now: ['on leave'] },
      { was: 'longer then planned', now: ['longer than planned'] },
      { was: 'so a noid', now: ['so annoyed'] },
      { was: 'a hole month', now: ['a whole month'] },
    ],
    keep: ['really dreading it', 'the first week of april', 'middle of march', 'sanne', 'that week', 'everyone remembered something different'],
    sentences: 6,
  },
  // --- names and words the app knows: his topics, what he typed, what he put right by hand
  {
    name: 'names the app knows',
    names: ['Anouk', 'Hyrox', 'Vattenfall', 'Hanneke', 'Bram', 'Padel'],
    heard:
      'oké over dat weekend ik heb Anoek gesproken en zij wil eigenlijk wel mee naar die high rocks in Utrecht maar dan moet ze eerst haar dienst bij Vattenval ruilen met Haneke en dat is nog niet zeker ik heb ook Anna gevraagd maar die heeft al iets met haar ouders en Tim is nog geblesseerd aan zijn enkel dus dan worden het waarschijnlijk alleen Bram en ik en eventueel dus Anoek als het lukt we moeten ons wel voor vrijdag inschrijven anders betaal je het volle bedrag en dat is honderdtien euro per persoon dat vind ik eerlijk gezegd best veel voor een middag zweten',
    fix: [
      { was: 'heb anoek gesproken', now: ['heb anouk gesproken'] },
      { was: 'high rocks', now: ['hyrox'] },
      { was: 'bij vattenval', now: ['bij vattenfall'] },
      { was: 'met haneke', now: ['met hanneke'] },
      { was: 'dus anoek als', now: ['dus anouk als'] },
    ],
    keep: ['anna gevraagd', 'tim is nog geblesseerd', 'alleen bram en ik', 'voor vrijdag', 'honderdtien euro', 'een middag zweten'],
    sentences: 4,
  },
  {
    name: 'words he put right before',
    names: ['Sjaekel', 'Joost'],
    corrected: [
      ['poel rekwest', 'pull request'],
      ['de sjaak al', 'Sjaekel'],
      ['kik ten', 'GitHub'],
    ],
    heard:
      'nog even voor mezelf over morgen ik heb om tien uur een gesprek met meneer de sjaak al over de offerte en die wil vooral weten wanneer het klaar is ik denk dat we eerlijk moeten zijn en moeten zeggen dat het februari wordt en niet januari daarna moet ik de poel rekwest van Joost nog na kijken die staat al sinds vorige week op kik ten en hij vraagt er elke dag naar dus dat moet echt gebeuren en dan wil ik in de middag eindelijk eens dat verslag af maken want daar kom ik steeds maar niet aan toe er komt altijd wel iets tussen',
    fix: [
      { was: 'meneer de sjaak al', now: ['meneer sjaekel'] },
      { was: 'poel rekwest', now: ['pull request'] },
      { was: 'op kik ten', now: ['op github'] },
      { was: 'na kijken', now: ['nakijken'] },
      { was: 'af maken', now: ['afmaken'] },
    ],
    keep: ['om tien uur', 'februari wordt en niet januari', 'joost', 'vorige week', 'elke dag', 'steeds maar niet aan toe', 'er komt altijd wel iets tussen'],
    sentences: 4,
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
