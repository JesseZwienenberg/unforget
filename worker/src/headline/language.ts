// Which language a note is in, Dutch or English, from its most common small words.
// The model kept giving English notes a Dutch title (most of Jesse's notes are
// Dutch), so the language is decided here and told to it outright.

const DUTCH = new Set(
  'de het een en van ik je jij dat die niet op te met voor zijn er maar om ook als naar wat haar hij ze wil moet nog bij heb heeft was waren mijn hem hoe dan wel geen echt even nu over meer kan zou dit deze wij we'.split(' '),
);
const ENGLISH = new Set(
  'the a an and of to i you that not on with for my it her she he his about what more after next time should really maybe would could this these we our was were have has how then will can just there their'.split(' '),
);

export type NoteLanguage = 'Dutch' | 'English';

/** The language most of the note's small words belong to, or null when it can't tell. */
export function noteLanguage(text: string): NoteLanguage | null {
  let dutch = 0;
  let english = 0;
  for (const word of text.toLowerCase().match(/[\p{L}']+/gu) ?? []) {
    if (DUTCH.has(word)) dutch++;
    if (ENGLISH.has(word)) english++;
  }
  if (dutch === english) return null;
  return dutch > english ? 'Dutch' : 'English';
}
