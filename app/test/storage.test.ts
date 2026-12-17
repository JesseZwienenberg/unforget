// The app's own IndexedDB code (idb.ts) replaced Dexie in December 2026. These tests
// prove it opens the database the Dexie version left on the phone, that the Dexie
// version still opens a database made by the new code (so a revert is safe), and
// that both behave the same, step by step. fake-indexeddb is a complete IndexedDB
// in plain JavaScript; the end-to-end tests cover real Chrome.
import { IDBFactory as FakeIDBFactory, IDBKeyRange as FakeIDBKeyRange } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '$shared/capture';
import { DEFAULT_SETTINGS } from '$shared/settings';
import type { Capture, Item, SettingsDoc, SyncResponse } from '$shared/types';
import { IdbStorage } from '../src/lib/storage/idb';
import type { Storage } from '../src/lib/storage/types';
import { DexieStorage } from './old-dexie-storage';

let n = 0;
const newId = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const at = (minute: number): string => new Date(Date.UTC(2026, 11, 2, 9, minute)).toISOString();

function capture(text: string, minute: number): { capture: Capture; item: Item } {
  return createCapture(text, 'typed', new Date(at(minute)), DEFAULT_SETTINGS, newId);
}

function settingsDoc(minute: number, digestTime = '08:00'): SettingsDoc {
  return { value: { ...DEFAULT_SETTINGS, digest: { ...DEFAULT_SETTINGS.digest, time: digestTime } }, updatedAt: at(minute) };
}

/** A fresh, empty IndexedDB for every test, as the global the new code uses. */
function freshIndexedDb(): IDBFactory {
  const factory = new FakeIDBFactory();
  globalThis.indexedDB = factory;
  return factory;
}

const dexie = (factory: IDBFactory): DexieStorage => new DexieStorage({ indexedDB: factory, IDBKeyRange: FakeIDBKeyRange });

/** Everything the app can read back, apart from the export's own timestamp. */
async function snapshot(s: Storage, captureIds: string[]) {
  const { exportedAt: _exportedAt, ...exported } = await s.exportAll();
  return {
    config: await s.loadConfig(),
    settings: await s.loadSettings(),
    items: await s.loadItems(),
    archived: await s.loadArchived(100),
    captures: await Promise.all(captureIds.map((id) => s.getCapture(id))),
    // One by one, also the archived and deleted ones; and one that never existed.
    oneByOne: await Promise.all([...exported.items.map((i) => i.id), 'unknown'].map((id) => s.getItem(id))),
    outbox: await s.outbox(200),
    outboxSize: await s.outboxSize(),
    unsynced: await s.unsyncedItemIds(),
    cursor: await s.cursor(),
    exported,
  };
}

type Schema = Record<string, { keyPath: unknown; autoIncrement: boolean; indexes: Record<string, unknown> }>;

/** The database's version and layout, as IndexedDB itself reports them. */
async function schemaOf(factory: IDBFactory): Promise<{ version: number; stores: Schema }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = factory.open('unforget');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const names = [...db.objectStoreNames];
  const t = db.transaction(names, 'readonly');
  const stores: Schema = {};
  for (const name of names) {
    const store = t.objectStore(name);
    const indexes: Record<string, unknown> = {};
    for (const i of [...store.indexNames]) {
      const index = store.index(i);
      indexes[i] = { keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry };
    }
    stores[name] = { keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes };
  }
  db.close();
  return { version: db.version, stores };
}

/** The same series of steps for either implementation: a few captures, edits and a sync round. */
async function scenario(s: Storage): Promise<string[]> {
  n = 0; // the same ids for both runs
  const a = capture('p call the plumber', 1);
  const b = capture('w budget review in 10 min', 2);
  const c = capture('g milk', 3);
  await s.saveConfig({ token: 'secret', api: 'https://api.example' });
  await s.saveSettings(settingsDoc(1));
  await s.saveCapture(a.capture, [a.item]);
  await s.saveCapture(b.capture, [b.item, { ...b.item, id: newId(), title: 'Second item', createdAt: at(2) }]);
  await s.saveCapture(c.capture, [c.item]);
  await s.saveItems([{ ...a.item, status: 'done', updatedAt: at(4) }]);

  // Send, and edit one item while the request is on its way.
  const sent = await s.outbox(200);
  await s.saveItems([{ ...c.item, title: 'Oat milk', updatedAt: at(5) }]);

  const fromOtherDevice = capture('p book the dentist', 6);
  const archivedElsewhere = capture('p old thing', 7);
  const response: SyncResponse = {
    cursor: 42,
    more: false,
    captures: [
      { ...a.capture, sortStatus: 'sorted', updatedAt: at(8) },
      { ...b.capture, sortStatus: 'sorted' }, // same time: only the sort status is taken
      fromOtherDevice.capture,
      archivedElsewhere.capture,
    ],
    items: [
      { ...b.item, notifiedAt: at(9) }, // the server sent the reminder
      { ...c.item, title: 'Milk', updatedAt: at(4) }, // older than the edit in flight: the edit wins
      { ...fromOtherDevice.item, starred: true },
      { ...archivedElsewhere.item, status: 'archived', updatedAt: at(9) },
    ],
    settings: settingsDoc(9, '07:30'),
    serverTime: at(10),
  };
  await s.applySync(sent, response);
  return [a, b, c, fromOtherDevice, archivedElsewhere].map((x) => x.capture.id);
}

let factory: IDBFactory;
beforeEach(() => {
  factory = freshIndexedDb();
});

describe('IdbStorage and the database Dexie made', () => {
  it('creates the database exactly as Dexie did: same version, stores and indexes', async () => {
    await new IdbStorage().loadConfig();
    const ours = await schemaOf(factory);

    const other = new FakeIDBFactory();
    await dexie(other).loadConfig();
    const dexies = await schemaOf(other);

    expect(ours).toEqual(dexies);
    expect(ours.version).toBe(10);
    expect(Object.keys(ours.stores).sort()).toEqual(['captures', 'items', 'kv']);
  });

  it('opens a database the old app (Dexie) filled, with everything in it', async () => {
    const old = dexie(factory);
    const ids = await scenario(old);
    const before = await snapshot(old, ids);
    old.db.close();

    const after = await snapshot(new IdbStorage(), ids);
    expect(after).toEqual(before);
    expect(after.items.length).toBeGreaterThan(0);
    expect((await schemaOf(factory)).version).toBe(10); // nothing was upgraded
  });

  it('leaves a database the old app (Dexie) can open after a revert', async () => {
    const ours = new IdbStorage();
    const ids = await scenario(ours);
    const before = await snapshot(ours, ids);

    const old = dexie(factory);
    expect(await snapshot(old, ids)).toEqual(before);
    expect(old.db.verno).toBe(1);

    // And what the old app writes, the new code reads.
    n = 100;
    const later = capture('p after the revert', 20);
    await old.saveCapture(later.capture, [later.item]);
    expect((await ours.loadItems()).map((i) => i.id)).toContain(later.item.id);
  });
});

describe('IdbStorage behaves like the Dexie version', () => {
  it('gives the same results after the same steps', async () => {
    const oldFactory = new FakeIDBFactory();
    const old = dexie(oldFactory);
    const ids = await scenario(old);
    const expected = await snapshot(old, ids);

    const ours = new IdbStorage();
    expect(await scenario(ours)).toEqual(ids);
    expect(await snapshot(ours, ids)).toEqual(expected);

    // Spot checks, so a shared mistake can't hide behind the comparison.
    expect(expected.cursor).toBe(42);
    expect(expected.settings?.value.digest.time).toBe('07:30');
    expect(expected.items.find((i) => i.title === 'Oat milk')).toBeTruthy(); // the edit in flight survived
    expect(expected.outbox.items.map((i) => i.title)).toEqual(['Oat milk']); // and is still waiting to be sent
    expect(expected.archived.map((i) => i.title)).toEqual(['Old thing']);
    expect(expected.items.find((i) => i.title === 'Book the dentist')?.starred).toBe(true);
  });

  it('respects the outbox limit', async () => {
    for (const s of [dexie(new FakeIDBFactory()), new IdbStorage()]) {
      n = 0;
      for (let i = 0; i < 3; i++) {
        const x = capture(`p thing ${i}`, i);
        await s.saveCapture(x.capture, [x.item]);
      }
      const box = await s.outbox(2);
      expect([box.captures.length, box.items.length]).toEqual([2, 2]);
      expect(await s.outboxSize()).toBe(6);
    }
  });

  it('saves a capture and its items together or not at all', async () => {
    const s = new IdbStorage();
    const x = capture('p first', 1);
    await s.saveCapture(x.capture, [x.item]);

    const y = capture('p second', 2);
    const broken = { ...y.item, id: undefined } as unknown as Item; // no key: IndexedDB refuses it
    await expect(s.saveCapture(y.capture, [broken])).rejects.toThrow();
    expect(await s.getCapture(y.capture.id)).toBeNull();
    expect((await s.loadItems()).map((i) => i.id)).toEqual([x.item.id]);
  });
});

describe('IdbStorage and later versions', () => {
  it('opens a database a later app version upgraded, without downgrading it', async () => {
    const s = new IdbStorage();
    const x = capture('p kept', 1);
    await s.saveCapture(x.capture, [x.item]);

    // A later version (another tab) raises the version: the open connection steps aside.
    await new Promise<void>((resolve, reject) => {
      const open = factory.open('unforget', 20);
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('blocked: the old connection did not close'));
    });

    expect((await s.loadItems()).map((i) => i.id)).toEqual([x.item.id]);
    expect(await new IdbStorage().getCapture(x.capture.id)).toEqual(x.capture);
    expect((await schemaOf(factory)).version).toBe(20);
  });
});
