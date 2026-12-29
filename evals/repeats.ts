// Captures that repeat or keep reminding, with what they should become. Captured on Thursday
// 26 November 2026, 14:03 in Amsterdam, like the sorting set.
export interface RepeatCase {
  text: string;
  list: 'personal' | 'work' | 'thoughts' | 'groceries';
  /** Lowercase; the title must contain it. */
  title: string;
  /** Local time of the first reminder, or null for none. */
  remindAt: string | null;
  repeat?: string;
  nag?: true;
  spoken?: true;
}

export const REPEAT_CASES: RepeatCase[] = [
  { text: 'elke ochtend 8 uur medicijnen innemen, blijf herinneren', list: 'personal', title: 'medicijnen innemen', remindAt: '2026-11-27 08:00', repeat: 'daily@08:00', nag: true },
  { text: 'every morning at 8 take my pills and keep bugging me until it\'s done', list: 'personal', title: 'take my pills', remindAt: '2026-11-27 08:00', repeat: 'daily@08:00', nag: true },
  { text: 'elke dinsdagavond 20:00 vuilnisbak buiten zetten', list: 'personal', title: 'vuilnisbak buiten zetten', remindAt: '2026-12-01 20:00', repeat: 'weekly:2@20:00' },
  { text: 'elke avond om half 11 lenzen uitdoen', list: 'personal', title: 'lenzen uitdoen', remindAt: '2026-11-26 22:30', repeat: 'daily@22:30' },
  { text: 'Elke avond 11 uur medicijnen nemen', list: 'personal', title: 'medicijnen nemen', remindAt: '2026-11-26 23:00', repeat: 'daily@23:00' },
  { text: 'uren schrijven elke vrijdag om 16:30', list: 'work', title: 'uren schrijven', remindAt: '2026-11-27 16:30', repeat: 'weekly:5@16:30' },
  { text: 'elke maandag en donderdag 7 uur sporttas inpakken', list: 'personal', title: 'sporttas inpakken', remindAt: '2026-11-30 07:00', repeat: 'weekly:1,4@07:00' },
  { text: 'elke 25e van de maand om 9 uur huur overmaken', list: 'personal', title: 'huur overmaken', remindAt: '2026-12-25 09:00', repeat: 'monthly:25@09:00' },
  { text: 'elke ochtend vitamine d', list: 'personal', title: 'vitamine d', remindAt: '2026-11-27 07:45', repeat: 'daily@07:45' },
  { text: 'every weekday 5pm update the client report', list: 'work', title: 'client report', remindAt: '2026-11-26 17:00', repeat: 'weekly:1,2,3,4,5@17:00' },
  { text: 'blijf me herinneren aan de tandarts bellen om 4 uur', list: 'personal', title: 'tandarts bellen', remindAt: '2026-11-26 16:00', nag: true },
  { text: 'over 45 minuten de was uit de machine halen blijf zeuren', list: 'personal', title: 'was uit de machine', remindAt: '2026-11-26 14:48', nag: true },
  { text: 'herinner me eraan dat ik elke zondag om 18 uur de planten water geef', list: 'personal', title: 'planten', remindAt: '2026-11-29 18:00', repeat: 'weekly:7@18:00' },
  { text: 'elke dag om 8 uur pillen innemen en blijf me eraan herinneren', list: 'personal', title: 'pillen innemen', remindAt: '2026-11-27 08:00', repeat: 'daily@08:00', nag: true, spoken: true },
  // A bare hour typed in the afternoon is not this evening: every day at 8 is the morning.
  { text: 'elke dag om 8 uur pillen innemen', list: 'personal', title: 'pillen innemen', remindAt: '2026-11-27 08:00', repeat: 'daily@08:00' },
  { text: 'every day at 7 feed the cat', list: 'personal', title: 'feed the cat', remindAt: '2026-11-27 07:00', repeat: 'daily@07:00' },
  { text: 'elke avond om 8 uur pillen innemen', list: 'personal', title: 'pillen innemen', remindAt: '2026-11-26 20:00', repeat: 'daily@20:00' },
  // Not repeating.
  { text: 'Anouk vragen of ze elke dinsdag wil trainen', list: 'personal', title: 'elke dinsdag', remindAt: null },
  { text: 'ik vraag me af hoe Bram het volhoudt om elke dag te hardlopen', list: 'thoughts', title: 'elke dag', remindAt: null },
];
