import { describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Item } from '$shared/types';
import { archiveView, codesView, dayLine, groceryAfterEdit, groceryLabel, groceryView, homeView, infoValue, infoView, isBeingTidied, isOverdue, itemLabel, listItems, literalText, messageToCopy, nextUp, opensInFull, phoneIn, popupHeading, shownText, thoughtsView, todayView, twinOf, untilText, verbActions, wording } from '../src/lib/views';

const TZ = 'Europe/Amsterdam';
const NOW = new Date('2026-11-26T13:00:00.000Z'); // Thu 26 Nov 14:00 local
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function item(text: string, patch: Partial<Item> = {}, minute = 0): Item {
  const at = new Date(Date.UTC(2026, 10, 26, 12, minute));
  return { ...createCapture(text, 'typed', at, DEFAULT_SETTINGS, newId).item, ...patch };
}
const titles = (items: Item[]) => items.map((i) => i.title);

describe('next up (the card on Home)', () => {
  it('is the first reminder still to come today, from any list', () => {
    const items = [
      item('p later today', { remindAt: '2026-11-26T19:00:00.000Z' }),
      item('w soon', { remindAt: '2026-11-26T14:30:00.000Z' }),
      item('p already rang', { remindAt: '2026-11-26T08:00:00.000Z' }),
      item('p tomorrow', { remindAt: '2026-11-27T08:00:00.000Z' }),
      item('w only a deadline', { dueAt: '2026-11-26' }),
    ];
    expect(nextUp(items, NOW, TZ)?.title).toBe('Soon');
  });

  it('skips ticked-off and deleted items, and is null when nothing timed is left today', () => {
    const done = item('p done', { remindAt: '2026-11-26T15:00:00.000Z', status: 'done' });
    const gone = item('p gone', { remindAt: '2026-11-26T15:00:00.000Z', deletedAt: '2026-11-26T12:30:00.000Z' });
    const tomorrow = item('p tomorrow', { remindAt: '2026-11-27T08:00:00.000Z' });
    expect(nextUp([done, gone, tomorrow], NOW, TZ)).toBeNull();
  });

  it('today ends at local midnight, not UTC midnight', () => {
    // 23:30 UTC on the 26th is 00:30 on the 27th in Amsterdam.
    expect(nextUp([item('p after midnight', { remindAt: '2026-11-26T23:30:00.000Z' })], NOW, TZ)).toBeNull();
    expect(nextUp([item('p late evening', { remindAt: '2026-11-26T22:30:00.000Z' })], NOW, TZ)?.title).toBe('Late evening');
  });

  it('says how long until then', () => {
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    expect(untilText(at(0.2), NOW)).toBe('in 1 min');
    expect(untilText(at(25), NOW)).toBe('in 25 min');
    expect(untilText(at(60), NOW)).toBe('in 1 h');
    expect(untilText(at(130), NOW)).toBe('in 2 h 10 min');
    expect(untilText(at(200), NOW)).toBe('in 3 h');
  });

  it('puts the day in one line', () => {
    expect(dayLine(0, null)).toBe('Nothing due today');
    expect(dayLine(1, '13:43')).toBe('Quiet day: 1 thing, next at 13:43');
    expect(dayLine(4, null)).toBe('Steady day: 4 things');
    expect(dayLine(7, '09:00')).toBe('Full day: 7 things, next at 09:00');
  });
});

describe('typed twice', () => {
  const old = item('p Tandarts bellen', {}, 1);
  it('ignores capitals, accents, punctuation and spacing', () => {
    expect(wording('  Café  De Hoek: proberen!! ')).toBe('cafe de hoek proberen');
    expect(twinOf([old], item('tandarts   bellen.', {}, 5))?.id).toBe(old.id);
    expect(twinOf([old], item('w TANDARTS bellen', {}, 5))?.id).toBe(old.id);
  });

  it('other words are another item', () => {
    expect(twinOf([old], item('tandarts bellen voor Sanne', {}, 5))).toBeNull();
    expect(twinOf([old], item('tandarts mailen', {}, 5))).toBeNull();
  });

  it('a capture with a time is never swallowed', () => {
    expect(twinOf([old], item('p tandarts bellen', { remindAt: '2026-11-26T15:00:00.000Z' }, 5))).toBeNull();
    expect(twinOf([old], item('p tandarts bellen', { dueAt: '2026-11-28' }, 5))).toBeNull();
  });

  it('only open, non-private Personal and Work to-dos match', () => {
    const fresh = () => item('tandarts bellen', {}, 5);
    expect(twinOf([{ ...old, status: 'done' }], fresh())).toBeNull();
    expect(twinOf([{ ...old, status: 'archived' }], fresh())).toBeNull();
    expect(twinOf([{ ...old, deletedAt: '2026-11-26T12:30:00.000Z' }], fresh())).toBeNull();
    expect(twinOf([{ ...old, private: true }], fresh())).toBeNull();
    expect(twinOf([item('t Sanne: tandarts bellen', {}, 1)], fresh())).toBeNull();
    expect(twinOf([item('g melk', {}, 1)], item('g melk', {}, 5))).toBeNull();
    expect(twinOf([old], item('x tandarts bellen', {}, 5))).toBeNull();
  });

  it('with several twins the oldest one is kept', () => {
    const older = item('w tandarts bellen', { createdAt: '2026-11-20T10:00:00.000Z' }, 2);
    expect(twinOf([old, older], item('tandarts bellen', {}, 5))?.id).toBe(older.id);
  });
});

describe('buttons that match the verb', () => {
  it('finds Dutch and international phone numbers, and nothing else', () => {
    expect(phoneIn('Garage bellen 020 555 01 23')).toEqual({ shown: '020 555 01 23', href: 'tel:0205550123' });
    expect(phoneIn('bel Sanne 06-12345678 even')).toEqual({ shown: '06-12345678', href: 'tel:0612345678' });
    expect(phoneIn('call +31 20 555 0123 today')).toEqual({ shown: '+31 20 555 0123', href: 'tel:+31205550123' });
    expect(phoneIn('Parkeercode 4821#')).toBeNull();
    expect(phoneIn('Offerte 2026 voor 12.500 euro')).toBeNull();
    expect(phoneIn('Bestelnummer 4500123456789012')).toBeNull();
    expect(phoneIn('Om 14:30 op 14-01-2027')).toBeNull();
  });

  it('Call: "bellen" with a number in the item', () => {
    expect(verbActions(item('p Garage bellen 020 555 01 23'), []).call?.href).toBe('tel:0205550123');
    // A number without a calling verb is not a call.
    expect(verbActions(item('p Klantnummer 0205550123 opzoeken'), []).call).toBeNull();
    // "bellen" inside another word does not count.
    expect(verbActions(item('p Deurbel 0205550123 repareren'), []).call).toBeNull();
  });

  it('Call: the number comes from Info when the item names who to call', () => {
    const infos = [item('c Tandarts: 020 555 01 23'), item('c Kantoor: wifi: Gast-2026'), item('c Garage Jansen 030-2345678')];
    expect(verbActions(item('p Tandarts bellen voor afspraak'), infos).call?.href).toBe('tel:0205550123');
    expect(verbActions(item('w Even de garage bellen'), infos).call?.href).toBe('tel:0302345678');
    expect(verbActions(item('p Sanne bellen'), infos).call).toBeNull();
    expect(verbActions(item('p Tandarts bellen'), [{ ...infos[0]!, status: 'archived' }]).call).toBeNull();
    expect(verbActions(item('p Tandarts bellen'), [{ ...infos[0]!, private: true }]).call).toBeNull();
  });

  it('WhatsApp: "appen" with a message in quotation marks', () => {
    const a = verbActions(item('p Sanne appen: "Ben er om 6 uur & neem wijn mee"'), []);
    expect(a.whatsapp).toBe('whatsapp://send?text=Ben%20er%20om%206%20uur%20%26%20neem%20wijn%20mee');
    expect(verbActions(item('p Sanne appen over het etentje'), []).whatsapp).toBeNull();
    expect(verbActions(item('p Sanne mailen: "Ben er om 6 uur"'), []).whatsapp).toBeNull();
  });

  it('WhatsApp: without quotation marks the message the server wrote is used, and shown', () => {
    const todo = item('p Sanne appen of ze samen naar Hyrox wil rijden');
    expect(verbActions(todo, []).whatsapp).toBeNull(); // not written yet
    const a = verbActions({ ...todo, message: 'Wil je samen naar Hyrox rijden?' }, []);
    expect(a.whatsapp).toBe('whatsapp://send?text=Wil%20je%20samen%20naar%20Hyrox%20rijden%3F');
    expect(a.draft).toBe('Wil je samen naar Hyrox rijden?');
    // Jesse's own quoted words always win over a written message.
    const own = verbActions({ ...item('p Sanne appen: "Rij je mee?"'), message: 'Wil je meerijden?' }, []);
    expect(own.whatsapp).toBe('whatsapp://send?text=Rij%20je%20mee%3F');
    expect(own.draft).toBeNull();
  });

  it('Copy message: the words in quotation marks, else the message the server wrote', () => {
    expect(messageToCopy(item('p Sanne mailen: "Ben er om 6 uur" en "Neem wijn mee"'))).toBe('Ben er om 6 uur\n\nNeem wijn mee');
    const todo = item('p Sanne appen of ze zaterdag mee wil');
    expect(messageToCopy(todo)).toBeNull(); // not written yet
    expect(messageToCopy({ ...todo, message: 'Wil je zaterdag mee?' })).toBe('Wil je zaterdag mee?');
    expect(messageToCopy({ ...item('p Sanne appen: "Ga je mee?"'), message: 'Wil je mee?' })).toBe('Ga je mee?');
    // Nothing to copy that the popup does not show.
    expect(messageToCopy({ ...todo, message: 'Wil je zaterdag mee?', private: true })).toBeNull();
    expect(messageToCopy({ ...todo, title: 'Sanne bellen of ze zaterdag mee wil', message: 'Wil je zaterdag mee?' })).toBeNull();
  });

  it('private items, groceries and Info get no buttons', () => {
    expect(verbActions(item('p Garage bellen 020 555 01 23', { private: true }), [])).toEqual({ call: null, whatsapp: null, draft: null });
    expect(verbActions(item('c Garage bellen 020 555 01 23'), [])).toEqual({ call: null, whatsapp: null, draft: null });
  });
});

describe('todayView', () => {
  const items = [
    item('p later today', { remindAt: '2026-11-26T19:00:00.000Z' }),
    item('p earlier today', { remindAt: '2026-11-26T08:00:00.000Z' }),
    item('w due today', { dueAt: '2026-11-26' }),
    item('p tomorrow', { remindAt: '2026-11-27T08:00:00.000Z' }),
    item('p yesterday', { remindAt: '2026-11-25T08:00:00.000Z' }),
    item('w was due', { dueAt: '2026-11-20' }),
    item('p undated'),
    item('p done today', { remindAt: '2026-11-26T09:00:00.000Z', status: 'done' }),
    item('p just after midnight', { remindAt: '2026-11-26T23:30:00.000Z' }), // 00:30 on the 27th locally
  ];
  const view = todayView(items, NOW, TZ);

  it('shows reminders and deadlines for today, soonest first', () => {
    expect(titles(view.today)).toEqual(['Earlier today', 'Later today', 'Due today']);
  });
  it('shows open items from earlier days as overdue, oldest first', () => {
    expect(titles(view.overdue)).toEqual(['Was due', 'Yesterday']);
  });
  it('uses the local date, not the UTC date', () => {
    expect(titles(view.today)).not.toContain('Just after midnight');
  });
});

describe('isOverdue', () => {
  it('is true for a passed reminder or a deadline before today', () => {
    expect(isOverdue(item('p a', { remindAt: '2026-11-26T12:00:00.000Z' }), NOW, TZ)).toBe(true);
    expect(isOverdue(item('p b', { remindAt: '2026-11-26T14:00:00.000Z' }), NOW, TZ)).toBe(false);
    expect(isOverdue(item('p c', { dueAt: '2026-11-25' }), NOW, TZ)).toBe(true);
    expect(isOverdue(item('p d', { dueAt: '2026-11-26' }), NOW, TZ)).toBe(false);
    expect(isOverdue(item('p e', { dueAt: '2026-11-25', status: 'done' }), NOW, TZ)).toBe(false);
  });
});

describe('listItems', () => {
  it('shows only open items of the list: timed first, then newest first', () => {
    const items = [
      item('w old', {}, 1),
      item('w new', {}, 5),
      item('w deadline', { dueAt: '2026-12-01' }, 2),
      item('w reminder', { remindAt: '2026-11-27T08:00:00.000Z' }, 3),
      item('w finished', { status: 'done' }),
      item('p elsewhere'),
      item('w deleted', { deletedAt: NOW.toISOString() }),
    ];
    expect(titles(listItems(items, 'work'))).toEqual(['Reminder', 'Deadline', 'New', 'Old']);
  });
  it('puts starred items on top, in the same order among themselves', () => {
    const items = [
      item('w old', {}, 1),
      item('w new', {}, 5),
      item('w old star', { starred: true }, 2),
      item('w new star', { starred: true }, 4),
      item('w reminder', { remindAt: '2026-11-27T08:00:00.000Z' }, 3),
      item('w unstarred', { starred: false }, 6),
      item('w ticked star', { starred: true, status: 'done' }, 7),
    ];
    expect(titles(listItems(items, 'work'))).toEqual(['New star', 'Old star', 'Reminder', 'Unstarred', 'New', 'Old']);
  });
});

describe('groceryView', () => {
  const g = (name: string, section: string | null, patch: Partial<Item> = {}, minute = 0) =>
    item(`g ${name}`, { grocery: section ? { canonicalName: name, displayName: name, quantity: null, section } : null, ...patch }, minute);

  it('groups by section in the configured order, unknown sections under Other', () => {
    const view = groceryView([g('soap', 'Household'), g('milk', 'Food'), g('shampoo', 'Drugstore'), g('thing', null), g('odd', 'Nonexistent')], DEFAULT_SETTINGS);
    expect(view.sections.map((s) => s.name)).toEqual(['Food', 'Household', 'Drugstore', 'Other']);
    expect(titles(view.sections[3]!.items)).toEqual(['Thing', 'Odd']);
  });

  it('shows items sorted under the old sections in the new ones', () => {
    const view = groceryView(
      [g('milk', 'Dairy & eggs', {}, 0), g('apples', 'Fruit & vegetables', {}, 1), g('chips', 'Snacks', {}, 2), g('cola', 'Drinks', {}, 3), g('soap', 'Household'), g('toothpaste', 'Personal care')],
      DEFAULT_SETTINGS,
    );
    expect(view.sections.map((s) => [s.name, titles(s.items)])).toEqual([
      ['Food', ['Milk', 'Apples', 'Chips', 'Cola']],
      ['Household', ['Soap']],
      ['Drugstore', ['Toothpaste']],
    ]);
  });

  it('keeps old sections when Jesse still lists them himself', () => {
    const view = groceryView([g('milk', 'Dairy & eggs'), g('chips', 'Snacks')], { ...DEFAULT_SETTINGS, grocerySections: ['Dairy & eggs', 'Food', 'Other'] });
    expect(view.sections.map((s) => [s.name, titles(s.items)])).toEqual([
      ['Dairy & eggs', ['Milk']],
      ['Food', ['Chips']],
    ]);
  });

  it('puts starred lines on top, not again in their section', () => {
    const view = groceryView([g('melk', 'Dairy & eggs', {}, 1), g('kaas', 'Dairy & eggs', { starred: true }, 2), g('cadeau', null, { starred: true }, 0), g('brood', 'Bread & bakery', { starred: true, status: 'done' })], DEFAULT_SETTINGS);
    expect(titles(view.starred)).toEqual(['Cadeau', 'Kaas']);
    expect(view.sections.map((s) => [s.name, titles(s.items)])).toEqual([['Food', ['Melk']]]);
  });
  it('lists ticked items under Recent, latest first, once each, unless back on the list', () => {
    const view = groceryView(
      [
        g('milk', null, { status: 'done', updatedAt: '2026-11-26T10:00:00.000Z' }),
        g('Milk', null, { status: 'done', updatedAt: '2026-11-20T10:00:00.000Z' }),
        g('bread', null, { status: 'done', updatedAt: '2026-11-26T11:00:00.000Z' }),
        g('eggs', null, { status: 'done', updatedAt: '2026-11-26T09:00:00.000Z' }),
        g('eggs', null),
      ],
      DEFAULT_SETTINGS,
    );
    expect(titles(view.recent)).toEqual(['Bread', 'Milk']);
  });

  it('shows the title, so an edited name is what you see', () => {
    const edited = item('g melk', { title: 'Havermelk', grocery: { canonicalName: 'milk', displayName: 'Melk', quantity: 2, section: 'Dairy & eggs' } });
    expect(groceryLabel(edited)).toBe('Havermelk × 2');
  });

  it('renaming a grocery renames what duplicates are matched on, and keeps section and quantity', () => {
    const old = item('g melk', { grocery: { canonicalName: 'milk', displayName: 'Melk', quantity: 2, section: 'Dairy & eggs' } });
    expect(groceryAfterEdit(old, 'Havermelk', 'groceries')).toEqual({ canonicalName: 'havermelk', displayName: 'Havermelk', quantity: 2, section: 'Dairy & eggs' });
    expect(groceryAfterEdit(old, old.title, 'groceries')).toBe(old.grocery);
    expect(groceryAfterEdit(old, old.title, 'personal')).toBeNull();
    expect(groceryAfterEdit(item('p iets'), 'Iets anders', 'groceries')).toBeNull();
  });

  it('a section picked in the edit sheet is stored, also with a new name, and left alone when not picked', () => {
    const old = item('g schwarzwalder schinken', { grocery: { canonicalName: 'black forest ham', displayName: 'Schwarzwalder schinken', quantity: 2, section: 'Other' } });
    expect(groceryAfterEdit(old, old.title, 'groceries', 'Food')).toEqual({ ...old.grocery, section: 'Food' });
    expect(groceryAfterEdit(old, 'Schwarzwälder Schinken', 'groceries', 'Food')).toEqual({ canonicalName: 'schwarzwälder schinken', displayName: 'Schwarzwälder Schinken', quantity: 2, section: 'Food' });
    // An old section name is kept as stored unless another section was picked.
    const dairy = item('g melk', { grocery: { canonicalName: 'milk', displayName: 'Melk', quantity: null, section: 'Dairy & eggs' } });
    expect(groceryAfterEdit(dairy, dairy.title, 'groceries')).toBe(dairy.grocery);
    // Moving off the list still drops the details, whatever was picked.
    expect(groceryAfterEdit(old, old.title, 'personal', 'Food')).toBeNull();
  });

  it('an item moved to Groceries by hand gets details of its own once a section is picked', () => {
    const moved = item('p schwarzwalder schinken');
    expect(groceryAfterEdit(moved, moved.title, 'groceries', 'Food')).toEqual({ canonicalName: 'schwarzwalder schinken', displayName: 'Schwarzwalder schinken', quantity: null, section: 'Food' });
    expect(groceryAfterEdit(moved, moved.title, 'groceries')).toBeNull();
    // It then shows under Food instead of Other.
    const shown = { ...moved, list: 'groceries' as const, grocery: groceryAfterEdit(moved, moved.title, 'groceries', 'Food') };
    expect(groceryView([shown], DEFAULT_SETTINGS).sections.map((s) => s.name)).toEqual(['Food']);
    expect(groceryView([{ ...moved, list: 'groceries' }], DEFAULT_SETTINGS).sections.map((s) => s.name)).toEqual(['Other']);
  });

  it('labels quantities', () => {
    expect(groceryLabel(g('melk', 'Dairy & eggs'))).toBe('Melk');
    expect(groceryLabel(item('g melk', { grocery: { canonicalName: 'milk', displayName: 'melk', quantity: 2, section: 'Dairy & eggs' } }))).toBe('Melk × 2');
  });
});

describe('archiveView', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 26, 12, minute)).toISOString();
  const doneWork = item('w report sent', { status: 'done', updatedAt: at(30) });
  const donePersonal = item('p called mum', { status: 'done', updatedAt: at(10) });
  const doneGrocery = item('g milk', { status: 'done', updatedAt: at(40) });
  const open = item('p still to do', { updatedAt: at(50) });
  const deletedDone = item('p removed', { status: 'done', deletedAt: at(45), updatedAt: at(45) });
  const faded = item('p old idea', { status: 'archived', updatedAt: at(20) });
  const restored = item('p back again', { status: 'archived', updatedAt: at(35) });
  const memory = [doneWork, donePersonal, doneGrocery, open, deletedDone, { ...restored, status: 'open' as const }];
  const view = archiveView([faded, restored], memory);

  it('lists ticked-off and faded items together, latest first', () => {
    expect(view.map((e) => [e.item.title, e.kind])).toEqual([
      ['Report sent', 'done'],
      ['Old idea', 'faded'],
      ['Called mum', 'done'],
    ]);
  });
  it('leaves out ticked groceries, open items, deleted items and anything just restored', () => {
    const shown = view.map((e) => e.item.title);
    for (const title of ['Milk', 'Still to do', 'Removed', 'Back again']) expect(shown).not.toContain(title);
  });
  it('keeps only the latest ones', () => {
    expect(archiveView([faded], memory, 2).map((e) => e.item.title)).toEqual(['Report sent', 'Old idea']);
  });
});

describe('homeView', () => {
  // NOW is Thu 26 Nov 14:00 in Amsterdam.
  const at = (iso: string, text: string, patch: Partial<Item> = {}) => item(text, { createdAt: iso, updatedAt: iso, touchedAt: iso, ...patch });
  const items = [
    at('2026-11-26T09:00:00.000Z', 'p this morning'),
    at('2026-11-26T12:30:00.000Z', 'w just now'),
    at('2026-11-25T22:30:00.000Z', 'p late last night'), // 23:30 on the 25th locally
    at('2026-11-25T23:30:00.000Z', 'p after midnight'), // 00:30 on the 26th locally
    at('2026-11-20T10:00:00.000Z', 'p six days ago'),
    at('2026-11-19T10:00:00.000Z', 'p seven days ago'),
    at('2026-11-26T10:00:00.000Z', 'g milk'),
    at('2026-11-26T10:00:00.000Z', 'p ticked', { status: 'done' }),
    at('2026-11-26T10:00:00.000Z', 'p reminder today', { remindAt: '2026-11-26T17:00:00.000Z' }),
    at('2026-11-10T10:00:00.000Z', 'w old but overdue', { dueAt: '2026-11-20' }),
    at('2026-11-26T11:00:00.000Z', 'p reminder next week', { remindAt: '2026-12-03T08:00:00.000Z' }),
  ];
  const view = homeView(items, NOW, TZ);
  const days = view.days.map((d) => [d.day, titles(d.items)]);

  it('pins overdue and due-today items on top, and does not list them again', () => {
    expect(titles(view.overdue)).toEqual(['Old but overdue']);
    expect(titles(view.today)).toEqual(['Reminder today']);
    expect(days.flatMap(([, t]) => t)).not.toContain('Reminder today');
  });
  it('lists open items of the last 7 local days, newest day and newest capture first, without groceries', () => {
    expect(days).toEqual([
      ['2026-11-26', ['Just now', 'This morning', 'After midnight']],
      ['2026-11-25', ['Late last night']],
      ['2026-11-20', ['Six days ago']],
    ]);
  });
  it('keeps the items of one capture together, in the order they were written', () => {
    const captureId = '00000000-0000-4000-8000-00000000c0de';
    const split = [
      at('2026-11-26T12:00:00.000Z', 'p first', { captureId }),
      at('2026-11-26T12:00:00.001Z', 'p second', { captureId }),
      at('2026-11-26T12:00:00.002Z', 'p third', { captureId }),
      at('2026-11-26T11:00:00.000Z', 'p earlier'),
      at('2026-11-26T12:10:00.000Z', 'p later'),
    ];
    expect(titles(homeView(split, NOW, TZ).days[0]!.items)).toEqual(['Later', 'First', 'Second', 'Third', 'Earlier']);
  });
  it('counts an item stamped in the future (a phone clock running ahead) as today', () => {
    const ahead = at('2026-11-27T10:00:00.000Z', 'p from the future');
    expect(homeView([ahead], NOW, TZ).days).toEqual([{ day: '2026-11-26', items: [ahead] }]);
  });
  it('uses local days on both daylight-saving switches, also for where the 7 days start', () => {
    const spring = [
      at('2026-03-28T23:30:00.000Z', 'p sunday 00:30 winter time'),
      at('2026-03-29T21:30:00.000Z', 'p sunday 23:30 summer time'),
      at('2026-03-29T22:30:00.000Z', 'p monday 00:30 summer time'),
    ];
    expect(homeView(spring, new Date('2026-03-30T10:00:00.000Z'), TZ).days.map((d) => [d.day, titles(d.items)])).toEqual([
      ['2026-03-30', ['Monday 00:30 summer time']],
      ['2026-03-29', ['Sunday 23:30 summer time', 'Sunday 00:30 winter time']],
    ]);
    const autumn = [
      at('2026-10-23T21:30:00.000Z', 'p friday 23:30, eight days back'),
      at('2026-10-23T22:30:00.000Z', 'p saturday 00:30, seven days back'),
      at('2026-10-24T22:30:00.000Z', 'p sunday 00:30 summer time'),
      at('2026-10-25T22:30:00.000Z', 'p sunday 23:30 winter time'),
    ];
    expect(homeView(autumn, new Date('2026-10-30T11:00:00.000Z'), TZ).days.map((d) => [d.day, titles(d.items)])).toEqual([
      ['2026-10-25', ['Sunday 23:30 winter time', 'Sunday 00:30 summer time']],
      ['2026-10-24', ['Saturday 00:30, seven days back']],
    ]);
  });
  it('is empty when nothing is due or new', () => {
    expect(homeView([items[5]!], NOW, TZ)).toEqual({ overdue: [], today: [], starred: [], upcoming: [], days: [] });
  });
  it('lists starred items of every list, however old, below what is due; each item only once', () => {
    const withStars = [
      ...items,
      at('2026-10-01T10:00:00.000Z', 'p old star', { starred: true }),
      at('2026-11-26T08:00:00.000Z', 'p new star', { starred: true }),
      at('2026-11-26T10:00:00.000Z', 'g starred milk', { starred: true }),
      at('2026-11-26T10:00:00.000Z', 'p starred and due today', { starred: true, dueAt: '2026-11-26' }),
      at('2026-11-26T10:00:00.000Z', 'p starred later', { starred: true, remindAt: '2026-11-28T08:00:00.000Z' }),
      at('2026-11-26T10:00:00.000Z', 'p starred and ticked', { starred: true, status: 'done' }),
    ];
    const v = homeView(withStars, NOW, TZ);
    expect(titles(v.today)).toEqual(['Reminder today', 'Starred and due today']);
    expect(titles(v.starred)).toEqual(['Starred later', 'Starred milk', 'New star', 'Old star']);
    const listed = [...v.overdue, ...v.today, ...v.starred, ...v.upcoming, ...v.days.flatMap((d) => d.items)].map((i) => i.id);
    expect(new Set(listed).size).toBe(listed.length);
    expect(v.days[0]!.items.map((i) => i.title)).not.toContain('New star');
  });
  it('Coming up: dated in the next 7 days, soonest first, however long ago it was added', () => {
    const v = homeView(
      [
        at('2026-11-26T12:00:00.000Z', 'p added now, due in 5 days', { dueAt: '2026-12-01' }),
        at('2026-11-05T10:00:00.000Z', 'p added weeks ago, tomorrow', { remindAt: '2026-11-27T08:00:00.000Z' }),
        at('2026-11-05T10:00:00.000Z', 'w deadline tomorrow', { dueAt: '2026-11-27' }),
        at('2026-11-05T10:00:00.000Z', 'w deadline before its reminder', { dueAt: '2026-11-28', remindAt: '2026-12-02T08:00:00.000Z' }),
        at('2026-11-05T10:00:00.000Z', 'p day 7, late evening', { remindAt: '2026-12-03T22:30:00.000Z' }), // 23:30 local
        at('2026-11-05T10:00:00.000Z', 'p day 8, after midnight', { remindAt: '2026-12-03T23:30:00.000Z' }), // 00:30 local
        at('2026-11-26T12:00:00.000Z', 'p far away', { dueAt: '2026-12-20' }),
        at('2026-11-26T12:00:00.000Z', 'p ticked', { dueAt: '2026-11-27', status: 'done' }),
      ],
      NOW,
      TZ,
    );
    expect(titles(v.upcoming)).toEqual(['Added weeks ago, tomorrow', 'Deadline tomorrow', 'Deadline before its reminder', 'Added now, due in 5 days', 'Day 7, late evening']);
    // Further away: still under the day it was added, so a fresh capture never disappears.
    expect(v.days.map((d) => titles(d.items))).toEqual([['Far away']]);
  });
  it('a daily or weekly item shows on its day only, a monthly one from 3 days before', () => {
    const rep = (name: string, repeat: string, remindAt: string, patch: Partial<Item> = {}) => at('2026-11-26T10:00:00.000Z', `p ${name}`, { repeat, remindAt, ...patch });
    const v = homeView(
      [
        rep('pills today', 'daily@20:00', '2026-11-26T19:00:00.000Z'),
        rep('pills missed', 'daily@08:00', '2026-11-25T07:00:00.000Z'),
        rep('pills tomorrow', 'daily@08:00', '2026-11-27T07:00:00.000Z'),
        rep('starred pills tomorrow', 'daily@08:00', '2026-11-27T07:00:00.000Z', { starred: true }),
        rep('bins tomorrow', 'weekly:5@08:00', '2026-11-27T07:00:00.000Z'),
        rep('rent in 3 days', 'monthly:29@23:30', '2026-11-29T22:30:00.000Z'),
        rep('rent in 4 days', 'monthly:30@00:30', '2026-11-29T23:30:00.000Z'),
        rep('starred rent in 2 days', 'monthly:28@08:00', '2026-11-28T07:00:00.000Z', { starred: true }),
        rep('starred rent next month', 'monthly:20@08:00', '2026-12-20T07:00:00.000Z', { starred: true }),
      ],
      NOW,
      TZ,
    );
    expect(titles(v.overdue)).toEqual(['Pills missed']);
    expect(titles(v.today)).toEqual(['Pills today']);
    expect(titles(v.starred)).toEqual(['Starred rent in 2 days']);
    expect(titles(v.upcoming)).toEqual(['Rent in 3 days']);
    expect(v.days).toEqual([]);
  });
});

describe('thoughtsView', () => {
  const t = (topic: string | null, minute: number, title: string, patch: Partial<Item> = {}) =>
    item(`t ${title}`, { topic, createdAt: new Date(Date.UTC(2026, 10, 26, 12, minute)).toISOString(), ...patch });
  const items = [
    t('Anouk', 1, 'eerste voor anouk'),
    t('Padel', 2, 'grip kopen'),
    t('anouk', 5, 'tweede voor anouk'), // newest Anouk thought, written in lower case
    t(null, 9, 'zonder onderwerp'),
    t('Padel', 3, 'al besproken', { status: 'done' }),
    item('p geen gedachte'),
  ];

  it('groups open thoughts by topic, ignoring case: the topic with the newest thought first, no topic last', () => {
    expect(thoughtsView(items).map((g) => [g.topic, titles(g.items)])).toEqual([
      ['anouk', ['Eerste voor anouk', 'Tweede voor anouk']],
      ['Padel', ['Grip kopen']],
      [null, ['Zonder onderwerp']],
    ]);
  });
  it('puts topics with a starred thought on top (no topic still last among them), and starred thoughts first inside', () => {
    const starred = [...items, t('Padel', 4, 'nieuwe racket', { starred: true }), t(null, 10, 'los idee', { starred: true })];
    expect(thoughtsView(starred).map((g) => [g.topic, titles(g.items)])).toEqual([
      ['Padel', ['Nieuwe racket', 'Grip kopen']],
      [null, ['Los idee', 'Zonder onderwerp']],
      ['anouk', ['Eerste voor anouk', 'Tweede voor anouk']],
    ]);
  });
  it('is empty without open thoughts', () => {
    expect(thoughtsView([item('p iets'), t('Padel', 1, 'klaar', { status: 'done' })])).toEqual([]);
  });
});

describe('itemLabel', () => {
  const LONG = 'vragen hoe de presentatie bij de klant is gegaan, ze was er vorige week heel zenuwachtig voor';

  it('a long thought shows its short title, or its first words until the title arrives', () => {
    expect(itemLabel(item(`t Anouk: ${LONG}`, { headline: 'Presentatie bij de klant' }))).toBe('Presentatie bij de klant');
    expect(itemLabel(item(`t Anouk: ${LONG}`))).toBe('Vragen hoe de presentatie bij de klant is…');
  });

  it('a long Personal or Work item does the same', () => {
    expect(itemLabel(item(`p ${LONG}`, { headline: 'Presentatie bij de klant' }))).toBe('Presentatie bij de klant');
    expect(itemLabel(item(`w ${LONG}`))).toBe('Vragen hoe de presentatie bij de klant is…');
  });

  it('a short item shows its text, and a grocery its name and quantity', () => {
    expect(itemLabel(item('t Anouk: samen naar de film?', { headline: 'Film' }))).toBe('Samen naar de film?');
    expect(itemLabel(item('p garage bellen', { headline: 'Garage' }))).toBe('Garage bellen');
    expect(itemLabel(item('g melk', { grocery: { canonicalName: 'milk', displayName: 'Melk', quantity: 2, section: 'Dairy & eggs' } }))).toBe('Melk × 2');
  });
});

describe('infoView', () => {
  const info = (title: string, topic: string | null, patch: Partial<Item> = {}) => item(`c ${title}`, { list: 'info', title, topic, provisional: false, ...patch });

  it('groups Info by topic, alphabetically (no topic last), items alphabetically with starred first', () => {
    const view = infoView([
      info('Wifi: Gast-2026', 'Kantoor'),
      info('Alarm 1234', 'thuis'),
      info('Parkeercode 4821#', 'Kantoor'),
      info('Kenteken 12-ABC-3', null),
      info('Deur 77', 'Kantoor', { starred: true }),
      info('Oud', 'Kantoor', { status: 'done' }),
      item('p iets anders'),
    ]);
    expect(view.map((g) => g.topic)).toEqual(['Kantoor', 'thuis', null]);
    expect(titles(view[0]!.items)).toEqual(['Deur 77', 'Parkeercode 4821#', 'Wifi: Gast-2026']);
  });

  it('sorts numbers naturally and ignores capitals', () => {
    const view = infoView([info('Code 10', 'a'), info('code 9', 'a'), info('x', 'B')]);
    expect(view.map((g) => g.topic)).toEqual(['a', 'B']);
    expect(titles(view[0]!.items)).toEqual(['code 9', 'Code 10']);
  });

  it('leaves Codes out: they have their own place above the groups', () => {
    const view = infoView([info('Fietsslot 4821', 'Codes'), info('Kluis 314', 'code'), info('Maat 43', null)]);
    expect(view.map((g) => g.topic)).toEqual([null]);
  });
});

describe('codesView', () => {
  const info = (title: string, patch: Partial<Item> = {}) => item(`c ${title}`, { list: 'info', title, topic: 'Codes', provisional: false, ...patch });
  const shown = (items: Item[], revealed = false) => codesView(items, revealed).tiles.map((t) => `${t.name} | ${t.code}${t.wide ? ' | wide' : ''}`);

  it('shows a name and a code for every item, however it was typed, by name', () => {
    expect(shown([info('Parkeergarage: 7730#'), info('4821 fietsslot'), info('Deurcode schuur is 1975')])).toEqual(['Deurcode schuur | 1975', 'Fietsslot | 4821', 'Parkeergarage | 7730#']);
  });

  it('only open Info items under Codes ("code", typed by hand, is the same group)', () => {
    const items = [info('Fietsslot 4821'), info('Kluis 314', { topic: 'code' }), info('Oud 1111', { status: 'done' }), info('Weg 2222', { deletedAt: NOW.toISOString() }), info('Printer 0420', { topic: 'Kantoor' }), item('p kluis 999')];
    expect(shown(items)).toEqual(['Fietsslot | 4821', 'Kluis | 314']);
  });

  it('a long code or name gets a whole row, below the small ones', () => {
    const items = [info('Achterdeur bovenste slot bij Bram en Sanne 1975'), info('Berging 12345678'), info('Wifi oma: Lente#2024'), info('Zolder 4471')];
    expect(shown(items)).toEqual(['Berging | 12345678', 'Zolder | 4471', 'Achterdeur bovenste slot bij Bram en Sanne | 1975 | wide', 'Wifi oma | Lente#2024 | wide']);
  });

  it('a small one left over above a long one fills its row; at the very end it stays small', () => {
    const small = [info('Alarm 2580'), info('Berging 4471'), info('Zolder 1975')];
    expect(shown(small)).toEqual(['Alarm | 2580', 'Berging | 4471', 'Zolder | 1975']);
    expect(shown([...small, info('Wifi oma: Lente#2024')])).toEqual(['Alarm | 2580', 'Berging | 4471', 'Zolder | 1975 | wide', 'Wifi oma | Lente#2024 | wide']);
  });

  it('starred ones come first, also a long one', () => {
    const items = [info('Alarm 2580'), info('Wifi oma: Lente#2024', { starred: true }), info('Zolder 4471', { starred: true })];
    expect(shown(items)).toEqual(['Zolder | 4471', 'Wifi oma | Lente#2024 | wide', 'Alarm | 2580']);
  });

  it('what a tile cannot show is a normal row: several codes, a note, a reminder', () => {
    const items = [info('Poort 4821 en deur 1975'), info('Huissleutel ligt bij de buren'), info('Kluisje 314', { remindAt: '2026-12-31T09:00:00.000Z' }), info('Fietsslot 4821')];
    const view = codesView(items);
    expect(view.tiles.map((t) => t.name)).toEqual(['Fietsslot']);
    expect(titles(view.rows)).toEqual(['Huissleutel ligt bij de buren', 'Kluisje 314', 'Poort 4821 en deur 1975']);
  });

  it('a private one shows what it is for and dots, until everything is shown', () => {
    const items = [info('Fietsslot 4821', { private: true }), info('Wifi oma: Lente#2024', { private: true }), info('Kluis 1234', { private: true, ownCover: 'Bank' })];
    expect(shown(items)).toEqual(['Bank | ••••', 'Fietsslot | ••••', 'Wifi oma | ••••']);
    expect(shown(items, true)).toEqual(['Fietsslot | 4821', 'Kluis | 1234', 'Wifi oma | Lente#2024 | wide']);
    expect(JSON.stringify(codesView(items).tiles.map(({ name, code }) => [name, code]))).not.toMatch(/4821|Lente|1234/);
  });
});

describe('Info rows', () => {
  it('copies the value of "label: value", otherwise the whole text', () => {
    expect(infoValue('Wifi kantoor: Gast-2026')).toBe('Gast-2026');
    expect(infoValue('Parkeercode kantoor 4821#')).toBe('Parkeercode kantoor 4821#');
    expect(infoValue('https://example.com/x')).toBe('https://example.com/x');
    expect(infoValue('dit is een veel te lange zin om een label te zijn: 42')).toBe('dit is een veel te lange zin om een label te zijn: 42');
  });

  it('shows the whole text on its row, never cut short, and opens in full', () => {
    const long = item('c x', { list: 'info', title: 'Garage code eerst de 4 dan de 8 dan de 2 en tot slot de 1 en hekje' });
    expect(itemLabel(long)).toBe(long.title);
    expect(opensInFull(long)).toBe(true);
  });
});

describe('a long message', () => {
  const STORY = `ik wil Sanne nog bellen over de vakantie ${'en over nog veel meer dingen '.repeat(9)}`.trim();

  it('is named by its short title in a toast, by its first words until that is there, and opens in full', () => {
    const long = item(`p ${STORY}`);
    expect(shownText(long)).toBe('Ik wil Sanne nog bellen over de vakantie…');
    expect(popupHeading(long)).toBe('Ik wil Sanne nog bellen over de vakantie…');
    const titled = { ...long, headline: 'Vakantie met Sanne' };
    expect(shownText(titled)).toBe('Vakantie met Sanne');
    expect(popupHeading(titled)).toBe('Vakantie met Sanne');
    expect(opensInFull(long)).toBe(true);
    expect(long.title).toBe(`I${STORY.slice(1)}`);
  });

  it('is named after its tidied text once it has one', () => {
    const tidied = { ...item(`p ${STORY}`), tidied: 'Ik wil Anouk nog bellen. Over de vakantie en over nog veel meer.' };
    expect(itemLabel(tidied)).toBe('Ik wil Anouk nog bellen. Over de vakantie…');
    expect(shownText(tidied)).toBe('Ik wil Anouk nog bellen. Over de vakantie…');
    expect(popupHeading(tidied)).toBe('Ik wil Anouk nog bellen. Over de vakantie…');
    expect(popupHeading({ ...tidied, headline: 'Anouk bellen' })).toBe('Anouk bellen');
    // Quotation marks the model put around what someone said make no "Copy message" or WhatsApp button.
    expect(verbActions({ ...item(`p Sanne appen ${STORY}`), tidied: 'Sanne appen: "Kom je ook?"' }, []).whatsapp).toBeNull();
  });

  it('a shorter text is still named in full', () => {
    const text = 'Uitzoeken waarom de export naar Excel bij klant Jansen steeds vastloopt bij veel regels';
    expect(shownText({ ...item(`w ${text}`), headline: 'Excel-export Jansen' })).toBe(text);
  });

  it('a private one shows only its cover', () => {
    expect(shownText({ ...item(`p ${STORY}`), private: true, cover: 'Iets bespreken' })).toBe('Iets bespreken');
  });

  it('gets no Call button from a name in Info, only from a number of its own', () => {
    const info = item('c Sanne: 06 12345678');
    expect(verbActions(item('p Sanne bellen'), [info]).call?.shown).toBe('06 12345678');
    expect(verbActions(item(`p ${STORY}`), [info]).call).toBeNull();
    expect(verbActions(item(`p ${STORY} op 020 555 01 23`), [info]).call?.shown).toBe('020 555 01 23');
  });
});

describe('what was literally heard', () => {
  const said = 'ik denk dat Anoek gelijk had over de vaas';
  it('is there once the text says something else', () => {
    expect(literalText({ title: 'Ik denk dat Anouk gelijk had over de was.' }, { text: said, spoken: true })).toBe(said);
    // Only full stops and capitals differ: that is not literally what was heard either.
    expect(literalText({ title: 'Ik denk dat Anoek gelijk had over de vaas.' }, { text: said, spoken: true })).toBe(said);
  });

  it('is not there while the text is what was heard', () => {
    expect(literalText({ title: 'Ik denk dat Anoek gelijk had over de vaas' }, { text: ` ${said}\n`, spoken: true })).toBeNull();
  });

  it('is there next to the tidied text of a long recording, whose title still says what was heard', () => {
    const title = 'Ik denk dat Anoek gelijk had over de vaas';
    expect(literalText({ title, tidied: 'Ik denk dat Anouk gelijk had over de was.' }, { text: said, spoken: true })).toBe(said);
    expect(literalText({ title, tidied: null }, { text: said, spoken: true })).toBeNull();
  });

  it('is not there for something typed or shared, or when the words are not on this device', () => {
    expect(literalText({ title: 'Anders' }, { text: said })).toBeNull();
    expect(literalText({ title: 'Anders' }, null)).toBeNull();
  });
});

describe('a recording that is being tidied up', () => {
  const text = 'ik wil nog iets zeggen over de vakantie en over nog veel meer '.repeat(6).trim();
  const fresh = item(text);
  const capture = { text, spoken: true, capturedAt: fresh.createdAt };
  const after = (minutes: number) => new Date(Date.parse(fresh.createdAt) + minutes * 60_000);
  const busy = (patch: Partial<Item> = {}, minutes = 0.2, from: Parameters<typeof isBeingTidied>[1] = capture, settings = DEFAULT_SETTINGS) => isBeingTidied({ ...fresh, ...patch }, from, after(minutes), settings);

  it('says so from the start, until the tidied text is there', () => {
    expect(busy()).toBe(true);
    expect(busy({ list: 'thoughts', provisional: false })).toBe(true);
    expect(busy({ tidied: 'Ik wil nog iets zeggen.' })).toBe(false);
  });

  it('a short one too, when it is longer than a line', () => {
    const said = 'twee dingen voor de buurman een wanneer komt de schutting twee mag de boom weg';
    expect(busy({ title: item(said).title }, 0.2, { ...capture, text: said })).toBe(true);
  });

  it('stops saying so after a few minutes, later for a very long one', () => {
    expect(busy({}, 2.9)).toBe(true);
    expect(busy({}, 4)).toBe(false);
    const long = `${text} `.repeat(60).trim(); // over half an hour of talking
    expect(busy({ title: item(long).title }, 4, { ...capture, text: long })).toBe(true);
  });

  it('not for anything the server leaves alone', () => {
    expect(busy({}, 0.2, { ...capture, spoken: undefined })).toBe(false); // typed
    expect(busy({}, 0.2, null)).toBe(false);
    expect(busy({ title: 'Melk halen' }, 0.2, { ...capture, text: 'melk halen' })).toBe(false); // short
    expect(busy({ list: 'info' })).toBe(false);
    expect(busy({ title: 'Iets wat hij zelf typte '.repeat(20).trim() })).toBe(false);
    expect(busy({}, 0.2, capture, { ...DEFAULT_SETTINGS, llm: { ...DEFAULT_SETTINGS.llm, enabled: false } })).toBe(false);
  });
});
