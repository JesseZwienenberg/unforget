import { incomingWins, mergeItem } from '$shared/merge';
import type { Capture, Item, SettingsDoc, SyncResponse } from '$shared/types';
import type { Config, ExportData, Outbox, Storage } from './types';

// Plain IndexedDB, no library. Until December 2026 this database was made and
// read by Dexie; the name, version and layout below are exactly what Dexie made,
// so the data already on a phone opens unchanged, and an older app version (with
// Dexie) still opens a database made by this code.

/** The database name is namespaced: another app shares this origin. */
const NAME = 'unforget';
/** Dexie stores its schema version times ten: Dexie's `version(1)` is IndexedDB version 10. */
const VERSION = 10;

type StoreName = 'captures' | 'items' | 'kv';

// `dirty` = 1 while a row still has to reach the server. Indexed, so the outbox
// is a cheap lookup. (0 and 1 rather than booleans: IndexedDB can't index booleans.)
type Stored<T> = T & { dirty: 0 | 1 };
interface Kv {
  key: string;
  value: unknown;
}

const strip = <T>({ dirty: _dirty, ...rest }: Stored<T>): T => rest as unknown as T;

/** Resolves with a request's result. Awaiting it inside a transaction keeps the transaction open. */
function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Creates the stores Dexie declared as `captures: 'id, dirty'`, `items: 'id, dirty, status, captureId'`, `kv: 'key'`. */
function createStores(db: IDBDatabase): void {
  const has = (name: string): boolean => db.objectStoreNames.contains(name);
  if (!has('captures')) db.createObjectStore('captures', { keyPath: 'id' }).createIndex('dirty', 'dirty');
  if (!has('items')) {
    const items = db.createObjectStore('items', { keyPath: 'id' });
    for (const index of ['dirty', 'status', 'captureId']) items.createIndex(index, index);
  }
  if (!has('kv')) db.createObjectStore('kv', { keyPath: 'key' });
}

function open(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(NAME) : indexedDB.open(NAME, version);
    request.onupgradeneeded = () => createStores(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class IdbStorage implements Storage {
  private connection: Promise<IDBDatabase> | null = null;

  /** Opens the database once and reuses it; opens it again if the browser closed it. */
  private db(): Promise<IDBDatabase> {
    if (this.connection) return this.connection;
    const connection = (async () => {
      let db: IDBDatabase;
      try {
        db = await open(VERSION);
      } catch (err) {
        // A later app version raised the version: open the database as it is.
        if ((err as DOMException | null)?.name !== 'VersionError') throw err;
        db = await open();
      }
      // Let a newer app version (another tab) upgrade it, and reopen on the next use.
      db.onversionchange = () => {
        db.close();
        if (this.connection === connection) this.connection = null;
      };
      db.onclose = () => {
        if (this.connection === connection) this.connection = null;
      };
      return db;
    })();
    // A failed open is not remembered, so the next call tries again.
    connection.catch(() => {
      if (this.connection === connection) this.connection = null;
    });
    this.connection = connection;
    return connection;
  }

  /** Runs `work` in one transaction and resolves once that transaction has committed. */
  private async tx<T>(stores: StoreName[], mode: IDBTransactionMode, work: (t: IDBTransaction) => Promise<T> | T): Promise<T> {
    const t = (await this.db()).transaction(stores, mode);
    const committed = new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new DOMException('Transaction aborted', 'AbortError'));
    });
    committed.catch(() => undefined); // reported through the awaits below
    try {
      const result = await work(t);
      await committed;
      return result;
    } catch (err) {
      try {
        t.abort();
      } catch {
        // already finished
      }
      throw err;
    }
  }

  private async kvGet<T>(t: IDBTransaction, key: string): Promise<T | null> {
    const row = await req<Kv | undefined>(t.objectStore('kv').get(key));
    return (row?.value as T | undefined) ?? null;
  }

  private get<T>(key: string): Promise<T | null> {
    return this.tx(['kv'], 'readonly', (t) => this.kvGet<T>(t, key));
  }

  private put(key: string, value: unknown): Promise<void> {
    return this.tx(['kv'], 'readwrite', (t) => {
      t.objectStore('kv').put({ key, value } satisfies Kv);
    });
  }

  loadConfig(): Promise<Config | null> {
    return this.get<Config>('config');
  }

  saveConfig(config: Config): Promise<void> {
    return this.put('config', config);
  }

  async loadSettings(): Promise<SettingsDoc | null> {
    const stored = await this.get<Stored<SettingsDoc>>('settings');
    return stored ? strip(stored) : null;
  }

  saveSettings(doc: SettingsDoc): Promise<void> {
    return this.put('settings', { ...doc, dirty: 1 });
  }

  loadItems(): Promise<Item[]> {
    return this.tx(['items'], 'readonly', async (t) => {
      const status = t.objectStore('items').index('status');
      const rows = (await Promise.all([req<Stored<Item>[]>(status.getAll('done')), req<Stored<Item>[]>(status.getAll('open'))])).flat();
      return rows.filter((r) => r.deletedAt === null).map(strip);
    });
  }

  async loadArchived(limit: number): Promise<Item[]> {
    const rows = await this.tx(['items'], 'readonly', (t) => req<Stored<Item>[]>(t.objectStore('items').index('status').getAll('archived')));
    return rows
      .filter((r) => r.deletedAt === null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(strip);
  }

  async getCapture(id: string): Promise<Capture | null> {
    const row = await this.tx(['captures'], 'readonly', (t) => req<Stored<Capture> | undefined>(t.objectStore('captures').get(id)));
    return row ? strip(row) : null;
  }

  async getItem(id: string): Promise<Item | null> {
    const row = await this.tx(['items'], 'readonly', (t) => req<Stored<Item> | undefined>(t.objectStore('items').get(id)));
    return row ? strip(row) : null;
  }

  saveCapture(capture: Capture, items: Item[]): Promise<void> {
    return this.tx(['captures', 'items'], 'readwrite', (t) => {
      t.objectStore('captures').put({ ...capture, dirty: 1 });
      const store = t.objectStore('items');
      for (const item of items) store.put({ ...item, dirty: 1 });
    });
  }

  saveItems(items: Item[]): Promise<void> {
    return this.tx(['items'], 'readwrite', (t) => {
      const store = t.objectStore('items');
      for (const item of items) store.put({ ...item, dirty: 1 });
    });
  }

  outbox(limit: number): Promise<Outbox> {
    return this.tx(['captures', 'items', 'kv'], 'readonly', async (t) => {
      // getAll treats a count of 0 as "no limit"; Dexie's limit(0) meant none.
      const count = Math.max(0, Math.floor(limit));
      const dirty = <T>(store: StoreName): Promise<Stored<T>[]> =>
        count === 0 ? Promise.resolve([]) : req<Stored<T>[]>(t.objectStore(store).index('dirty').getAll(1, count));
      const [captures, items, settings] = await Promise.all([
        dirty<Capture>('captures'),
        dirty<Item>('items'),
        this.kvGet<Stored<SettingsDoc>>(t, 'settings'),
      ]);
      return {
        captures: captures.map(strip),
        items: items.map(strip),
        settings: settings?.dirty === 1 ? strip(settings) : null,
      };
    });
  }

  outboxSize(): Promise<number> {
    return this.tx(['captures', 'items', 'kv'], 'readonly', async (t) => {
      const [captures, items, settings] = await Promise.all([
        req(t.objectStore('captures').index('dirty').count(1)),
        req(t.objectStore('items').index('dirty').count(1)),
        this.kvGet<Stored<SettingsDoc>>(t, 'settings'),
      ]);
      return captures + items + (settings?.dirty === 1 ? 1 : 0);
    });
  }

  async unsyncedItemIds(): Promise<string[]> {
    const keys = await this.tx(['items'], 'readonly', (t) => req(t.objectStore('items').index('dirty').getAllKeys(1)));
    return keys as string[];
  }

  async cursor(): Promise<number> {
    return (await this.get<number>('cursor')) ?? 0;
  }

  applySync(sent: Outbox, response: SyncResponse): Promise<void> {
    return this.tx(['captures', 'items', 'kv'], 'readwrite', async (t) => {
      const captures = t.objectStore('captures');
      const items = t.objectStore('items');
      const kv = t.objectStore('kv');

      // 1. What we sent has arrived, unless it was edited again while in flight.
      const delivered = (store: IDBObjectStore, s: { id: string; updatedAt: string }): Promise<unknown> =>
        req<Stored<{ updatedAt: string }> | undefined>(store.get(s.id)).then((row) => {
          if (row && row.dirty !== 0 && row.updatedAt === s.updatedAt) return req(store.put({ ...row, dirty: 0 }));
        });
      await Promise.all([...sent.captures.map((s) => delivered(captures, s)), ...sent.items.map((s) => delivered(items, s))]);

      const localSettings = await this.kvGet<Stored<SettingsDoc>>(t, 'settings');
      let settings = localSettings;
      if (settings && sent.settings && settings.updatedAt === sent.settings.updatedAt) settings = { ...settings, dirty: 0 };

      // 2. Merge what the server returned.
      const localCaptures = await Promise.all(response.captures.map((c) => req<Stored<Capture> | undefined>(captures.get(c.id))));
      response.captures.forEach((incoming, i) => {
        const local = localCaptures[i];
        if (incomingWins(local, incoming, local?.dirty === 1)) captures.put({ ...incoming, dirty: 0 });
        else if (local && local.sortStatus !== incoming.sortStatus) captures.put({ ...local, sortStatus: incoming.sortStatus });
      });

      const localItems = await Promise.all(response.items.map((i) => req<Stored<Item> | undefined>(items.get(i.id))));
      response.items.forEach((incoming, i) => {
        const local = localItems[i];
        const merged = mergeItem(local ? strip(local) : undefined, incoming, local?.dirty === 1);
        items.put({ ...merged.item, dirty: merged.dirty ? 1 : 0 });
      });

      if (response.settings && incomingWins(settings ?? undefined, response.settings, settings?.dirty === 1)) {
        settings = { ...response.settings, dirty: 0 };
      }
      if (settings && settings !== localSettings) kv.put({ key: 'settings', value: settings } satisfies Kv);

      kv.put({ key: 'cursor', value: response.cursor } satisfies Kv);
    });
  }

  async exportAll(): Promise<ExportData> {
    const [captures, items, settings] = await this.tx(['captures', 'items', 'kv'], 'readonly', (t) =>
      Promise.all([
        req<Stored<Capture>[]>(t.objectStore('captures').getAll()),
        req<Stored<Item>[]>(t.objectStore('items').getAll()),
        this.kvGet<Stored<SettingsDoc>>(t, 'settings'),
      ]),
    );
    return {
      app: 'unforget',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      settings: settings ? strip(settings) : null,
      captures: captures.map(strip).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
      items: items.map(strip).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    };
  }
}
