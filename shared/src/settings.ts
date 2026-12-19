import type { VisibleList } from './types';

export interface Settings {
  timeZone: string;
  vagueTimes: {
    morning: string;
    afternoon: string;
    evening: string;
    /** "this weekend": Saturday at this time. */
    weekend: string;
  };
  digest: { time: string; days: number[] };
  /** Days until an untouched item is archived; null = never. */
  fading: { personalDays: number | null; workDays: number | null; overdueDays: number | null; groceriesDays: number | null; thoughtsDays: number | null };
  /** Two buttons on each reminder notification: 'done', 'snooze:<preset>', 'snooze:later' or 'snooze:ask' (Later…, typed). */
  notificationButtons: [string, string];
  /** Presets offered in the snooze sheet: '<n>m', '<n>h', '<n>d', 'tonight', 'tomorrow-morning'. */
  snoozePresets: string[];
  /**
   * "+1 day" was on offer when snoozePresets was saved, so leaving it out was a choice. Settings
   * from before it existed (16 Dec 2026) lack this, and get "+1 day" added: see withDefaults.
   */
  oneDayOffered: true;
  prefixes: Record<VisibleList, string>;
  /** Makes a capture private: alone ("x …") or joined to a list prefix ("xw …", "wx …"). */
  privatePrefix: string;
  grocerySections: string[];
  /**
   * learnFromFixes: the sorter gets Jesse's recent fixes (an item moved to another list or topic) as examples.
   * askInfo: a question asked in search may take Info items along to Claude. Off unless he turns it on:
   * Info holds codes and passwords, and what was filed with its prefix has never left the phone.
   */
  llm: { enabled: boolean; dailyCap: number; learnFromFixes: boolean; askInfo: boolean };
}

export const DEFAULT_SETTINGS: Settings = {
  timeZone: 'Europe/Amsterdam',
  vagueTimes: { morning: '07:45', afternoon: '13:00', evening: '20:00', weekend: '10:00' },
  digest: { time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] },
  fading: { personalDays: 14, workDays: 30, overdueDays: 7, groceriesDays: null, thoughtsDays: 30 },
  notificationButtons: ['done', 'snooze:1h'],
  snoozePresets: ['1h', 'tonight', 'tomorrow-morning', '1d'],
  oneDayOffered: true,
  // Info is "c" (code), not "i": an English sentence starting with "I " would be filed under Info.
  prefixes: { work: 'w', personal: 'p', groceries: 'g', thoughts: 't', info: 'c' },
  // "x" is no word in Dutch or English, and "xw", "xp", "xg", "xt", "xc" aren't either.
  privatePrefix: 'x',
  // By where Jesse buys it (7 Dec): all food and drinks come from the supermarket.
  grocerySections: ['Food', 'Household', 'Drugstore', 'Other'],
  llm: { enabled: true, dailyCap: 300, learnFromFixes: true, askInfo: false },
};

/** The sections before 9 Dec. A stored list exactly like this one counts as never edited. */
export const OLD_GROCERY_SECTIONS = [
  'Fruit & vegetables',
  'Bread & bakery',
  'Dairy & eggs',
  'Cheese & deli',
  'Meat & fish',
  'Frozen',
  'Pantry',
  'Drinks',
  'Snacks',
  'Household',
  'Personal care',
  'Other',
];

/** Where an item with an old section goes in the new ones. The stored item is never rewritten. */
const OLD_TO_NEW: Record<string, string> = {
  'Fruit & vegetables': 'Food',
  'Bread & bakery': 'Food',
  'Dairy & eggs': 'Food',
  'Cheese & deli': 'Food',
  'Meat & fish': 'Food',
  Frozen: 'Food',
  Pantry: 'Food',
  Drinks: 'Food',
  Snacks: 'Food',
  'Personal care': 'Drugstore',
};

/**
 * The section a grocery is shown and stored under: its own when it is in the list, else the
 * new name of an old section, else "Other" (or the last section when there is no "Other").
 */
export function groceryFallbackSection(sections: string[]): string {
  return sections.includes('Other') ? 'Other' : (sections[sections.length - 1] ?? 'Other');
}
export function sectionFor(wanted: string | null | undefined, sections: string[]): string {
  if (wanted && sections.includes(wanted)) return wanted;
  const renamed = wanted ? OLD_TO_NEW[wanted] : undefined;
  if (renamed && sections.includes(renamed)) return renamed;
  return groceryFallbackSection(sections);
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const SNOOZE_PRESET = /^(?:[1-9]\d{0,2}[mhd]|tonight|tomorrow-morning)$/;
export const KNOWN_PRESETS = ['15m', '30m', '1h', '3h', 'tonight', 'tomorrow-morning', '1d'] as const;

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isAction(value: unknown): value is string {
  return value === 'done' || value === 'snooze:later' || value === 'snooze:ask' || (typeof value === 'string' && value.startsWith('snooze:') && SNOOZE_PRESET.test(value.slice(7)));
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const clock = (v: unknown, fallback: string): string => (typeof v === 'string' && CLOCK.test(v) ? v : fallback);
const days = (v: unknown, fallback: number | null): number | null =>
  v === null ? null : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 3650 ? v : fallback;
const word = (v: unknown, fallback: string): string => (typeof v === 'string' && /^\S{1,12}$/.test(v.trim()) ? v.trim() : fallback);

/**
 * Stored settings → valid settings. Anything missing or malformed falls back to
 * its default, so old data, a newer app version or a bad sync can never break a device.
 */
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function withDefaults(stored: unknown): Settings {
  const s = rec(stored);
  const d = DEFAULT_SETTINGS;
  const vague = rec(s.vagueTimes);
  const digest = rec(s.digest);
  const fading = rec(s.fading);
  const prefixes = rec(s.prefixes);
  const llm = rec(s.llm);
  const buttons = Array.isArray(s.notificationButtons) && s.notificationButtons.length === 2 && s.notificationButtons.every(isAction) ? s.notificationButtons : d.notificationButtons;
  const presets = Array.isArray(s.snoozePresets) ? s.snoozePresets.filter((p): p is string => typeof p === 'string' && SNOOZE_PRESET.test(p)) : [];
  if (presets.length && s.oneDayOffered !== true) presets.push('1d');
  const sections = Array.isArray(s.grocerySections)
    ? [...new Set(s.grocerySections.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x && x.length <= 40))].slice(0, 40)
    : [];
  const digestDays = Array.isArray(digest.days) ? [...new Set(digest.days.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : d.digest.days;
  const p = {
    work: word(prefixes.work, d.prefixes.work),
    personal: word(prefixes.personal, d.prefixes.personal),
    groceries: word(prefixes.groceries, d.prefixes.groceries),
    thoughts: word(prefixes.thoughts, d.prefixes.thoughts),
    info: word(prefixes.info, d.prefixes.info),
  };
  const distinct = new Set(Object.values(p).map((x) => x.toLowerCase())).size === Object.keys(p).length;
  const listPrefixes = distinct ? p : d.prefixes;
  const privatePrefix = word(s.privatePrefix, d.privatePrefix);
  const privateFree = !Object.values(listPrefixes).some((x) => x.toLowerCase() === privatePrefix.toLowerCase());
  return {
    timeZone: isTimeZone(s.timeZone) ? s.timeZone : d.timeZone,
    vagueTimes: {
      morning: clock(vague.morning, d.vagueTimes.morning),
      afternoon: clock(vague.afternoon, d.vagueTimes.afternoon),
      evening: clock(vague.evening, d.vagueTimes.evening),
      weekend: clock(vague.weekend, d.vagueTimes.weekend),
    },
    digest: { time: clock(digest.time, d.digest.time), days: digestDays },
    fading: {
      personalDays: days(fading.personalDays, d.fading.personalDays),
      workDays: days(fading.workDays, d.fading.workDays),
      overdueDays: days(fading.overdueDays, d.fading.overdueDays),
      groceriesDays: days(fading.groceriesDays, d.fading.groceriesDays),
      thoughtsDays: days(fading.thoughtsDays, d.fading.thoughtsDays),
    },
    notificationButtons: [buttons[0] as string, buttons[1] as string],
    snoozePresets: presets.length ? [...new Set(presets)].slice(0, 8) : d.snoozePresets,
    oneDayOffered: true,
    prefixes: listPrefixes,
    privatePrefix: privateFree ? privatePrefix : d.privatePrefix,
    // The old default list, never edited, becomes the new default.
    grocerySections: sections.length && !sameList(sections, OLD_GROCERY_SECTIONS) ? sections : d.grocerySections,
    llm: {
      enabled: typeof llm.enabled === 'boolean' ? llm.enabled : d.llm.enabled,
      dailyCap: typeof llm.dailyCap === 'number' && Number.isInteger(llm.dailyCap) && llm.dailyCap >= 0 && llm.dailyCap <= 5000 ? llm.dailyCap : d.llm.dailyCap,
      learnFromFixes: typeof llm.learnFromFixes === 'boolean' ? llm.learnFromFixes : d.llm.learnFromFixes,
      askInfo: typeof llm.askInfo === 'boolean' ? llm.askInfo : d.llm.askInfo,
    },
  };
}

/** Problems a person should fix before saving (the settings screen shows these). Empty = fine. */
export function settingsProblems(s: Settings): string[] {
  const problems: string[] = [];
  if (!isTimeZone(s.timeZone)) problems.push('Time zone is not a known zone (example: Europe/Amsterdam).');
  for (const [name, value] of Object.entries({ ...s.vagueTimes, digest: s.digest.time })) {
    if (!CLOCK.test(value)) problems.push(`The ${name} time must look like 07:45.`);
  }
  const p = Object.values(s.prefixes).map((x) => x.trim().toLowerCase());
  if (p.some((x) => !/^\S{1,12}$/.test(x))) problems.push('Each prefix must be 1 to 12 characters without spaces.');
  else if (new Set(p).size !== p.length) problems.push('The prefixes must all be different.');
  const x = s.privatePrefix.trim().toLowerCase();
  if (!/^\S{1,12}$/.test(x)) problems.push('The private prefix must be 1 to 12 characters without spaces.');
  else if (p.includes(x)) problems.push('The private prefix must differ from the list prefixes.');
  if (!s.grocerySections.some((x) => x.trim())) problems.push('Keep at least one grocery section.');
  for (const [name, value] of Object.entries(s.fading)) {
    if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 3650)) problems.push(`Fading "${name}" must be a number of days, or empty for never.`);
  }
  if (!(Number.isInteger(s.llm.dailyCap) && s.llm.dailyCap >= 0 && s.llm.dailyCap <= 5000)) problems.push('The daily sorting limit must be a whole number from 0 to 5000.');
  if (!s.snoozePresets.length) problems.push('Keep at least one snooze option.');
  return problems;
}
