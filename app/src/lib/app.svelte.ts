// The app's state and every action the screens can take. Screens stay dumb.
import { createCapture } from '$shared/capture';
import { factTitle } from '$shared/codes';
import type { UsageReport } from '$shared/cost';
import { ink, PALED_INK } from '$shared/fading';
import { isLong } from '$shared/long';
import { isAnswered } from '$shared/notify';
import { splitPrefix } from '$shared/parse';
import { splitPrivate } from '$shared/private';
import { capitalizeFirst } from '$shared/text';
import { againText, doneRepeating } from '$shared/repeat';
import { DEFAULT_SETTINGS, settingsProblems, withDefaults, type Settings } from '$shared/settings';
import type { SnoozedItem } from '$shared/snooze';
import { formatDay, formatWhen, localDate } from '$shared/time';
import { knownTopics, topicKey } from '$shared/topics';
import { LIST_NAMES, LISTS, MAX_TEXT_LENGTH, type Capture, type CaptureSource, type Item, type SortingDown, type VisibleList } from '$shared/types';
import type { AskResponse } from '$shared/ask';
import { askItem, askProblem, askWords, pickForAsk, type Answer } from './ask';
import { BackStack } from './back';
import { downloadJson } from './export';
import { CUT_OFF, feel, SAVED, SAVED_WITH_TIME } from './feel';
import { cleanUrl, parseOpenItem, parseSetupLink, parseShare } from './launch';
import { parseSharedPhoto, waitingPhotos } from './share-target';
import { closeReminders, currentPushState, sendTest, subscribe, type PushState } from './push';
import { registerServiceWorker, requestPersistentStorage, type ShellStatus } from './pwa';
import type { Config, Storage } from './storage/types';
import { OfflineError, runSync, UnauthorizedError } from './sync';
import { groceryAfterEdit, opensInFull, shownText, twinOf, verbActions } from './views';

export type Tab = 'home' | VisibleList;
/** Home first, then the lists: the order of swiping, and of the tabs above the box (Home is the house at the top left). */
export const TAB_ORDER: readonly Tab[] = ['home', ...LISTS];
export type SyncState = 'unconfigured' | 'idle' | 'syncing' | 'offline' | 'unauthorized' | 'error';

export interface Toast {
  key: number;
  text: string;
  /** A second line that must not be missed, e.g. "not scheduled yet: offline". */
  warning?: string | null;
  /** Small print under the text. Defaults to "Tap to fix" when the toast opens an item. */
  hint?: string;
  /** Tapping the toast opens this item for a quick fix. */
  itemId: string | null;
  /** The capture this toast is about, so it can be refreshed when the sorter answers, and locked. */
  captureId?: string;
  undo: (() => void) | null;
}

const TOAST_MS = 6000;
/** How long a fresh capture waits for the sorter before it is shown under its provisional list. */
const SORT_WAIT_MS = 5000;
const SYNC_EVERY_MS = 60_000;
/** A long recording is tidied up on the server a few seconds after it was saved: these many seconds later the app asks for it. */
const ASK_FOR_TIDIED_S = [7, 10, 14, 19, 26, 40];
/** Search reads at most this many faded items from the database: in practice all of them. */
const SEARCH_ARCHIVE_LIMIT = 10_000;
const newId = (): string => crypto.randomUUID();
/** Where the words being spoken are kept until they are saved. The origin is shared, so the name says whose it is. */
const SPOKEN_KEY = 'unforget-spoken';

class App {
  ready = $state(false);
  items = $state.raw<Item[]>([]);
  settings = $state.raw<Settings>(DEFAULT_SETTINGS);
  tab = $state<Tab>('home');
  /** Which side a newly opened tab slides in from: 1 = the right, -1 = the left. */
  slide = $state(0);
  now = $state(new Date());

  syncState = $state<SyncState>('unconfigured');
  syncError = $state<string | null>(null);
  waiting = $state(0);
  lastSyncedAt = $state<Date | null>(null);
  online = $state(navigator.onLine);

  toast = $state<Toast | null>(null);
  editingId = $state<string | null>(null);
  /** The item that is open in the popup (a thought, a long to-do, anything with a reminder); tapping it there opens the edit sheet. */
  viewingId = $state<string | null>(null);
  moreOpen = $state(false);
  settingsOpen = $state(false);
  archiveOpen = $state(false);
  /** Faded items, shown in the archive sheet. Loaded when that sheet opens. */
  archived = $state.raw<Item[]>([]);
  cleanupNote = $state<string | null>(null);
  shell = $state<ShellStatus>('installing');
  updateReady = $state(false);
  apiHost = $state<string | null>(null);

  /**
   * Fresh captures the sorter is working on. They are kept out of the list tabs for
   * a few seconds, so an item appears once, in the right place, instead of jumping.
   */
  sorting = $state.raw<ReadonlySet<string>>(new Set());
  /** Captures saved without a time that are still with the sorter: a time it finds gets a second tick. */
  private untimed = new Set<string>();
  /** The list whose last open row was just ticked off; shows one slow glow, then clears itself. */
  cleared = $state<Item['list'] | null>(null);
  usage = $state.raw<UsageReport | null>(null);
  /** Set while the server cannot sort anything (a refused key, no credit, …): shown on every tab. */
  sortingDown = $state.raw<SortingDown | null>(null);
  usageNote = $state<string | null>(null);

  /**
   * Captures made private (true) or public (false) with the lock in the toast, while the sorter
   * may still be turning them into items. Applied again after each sync until every item of the
   * capture is sorted and has it: a lock tapped during sorting must not get lost.
   */
  private wantedPrivacy = new Map<string, boolean>();

  /** Items the server has not accepted yet: their reminders are not scheduled. */
  unsynced = $state.raw<ReadonlySet<string>>(new Set());
  pushState = $state<PushState>('unsupported');
  pushBusy = $state(false);
  pushNote = $state<string | null>(null);
  /** The item whose snooze sheet is open (after tapping a notification). */
  snoozingId = $state<string | null>(null);
  /** The "Snooze all" sheet on Home is open. */
  snoozeAllOpen = $state(false);
  /** Set by the capture box, so a tap anywhere can open the keyboard. */
  focusBox: () => void = () => {};
  /** Set by the capture box: ends listening and saves what was heard. True when it was listening. */
  endSpeech: () => boolean = () => false;
  private wantedItemId: string | null = null;

  /**
   * "Show all": private items show their text instead of their cover. Turned on and off by a
   * long-press on the house; never stored, so it is off at every start, and it is switched off
   * whenever the app goes to the background (minimised, screen locked, another app).
   */
  showPrivate = $state(false);

  constructor() {
    const hide = () => {
      this.showPrivate = false;
      // An answer may hold the words of a private item.
      if (this.answer?.state === 'answered' && this.answer.items.some((i) => i.private)) this.answer = null;
      // A private item open in the popup is closed too: its text is what the popup shows.
      if (this.viewing?.private) this.viewingId = null;
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') hide();
    });
    window.addEventListener('pagehide', hide);
  }

  /** The long-press on the house. */
  toggleShowPrivate(): void {
    this.showPrivate = !this.showPrivate;
    this.say(this.showPrivate ? 'Showing private items' : 'Private items hidden');
  }

  /** The capture box's text. While searching it is the query. */
  boxText = $state('');
  /** The box searches instead of saving: opened with the magnifier, or with "?" at the start. */
  searching = $state(false);
  /** Faded items, read from the database when search opens, so search covers the archive. */
  searchArchive = $state.raw<Item[]>([]);
  /** "Ask Unforget": the answer to the question in the box, or that it is being asked. */
  answer = $state.raw<Answer | null>(null);
  /** Half-typed text that was in the box when the magnifier opened search; it comes back after. */
  private draftBeforeSearch = '';
  private back = new BackStack(history);

  /** Set when this device cannot store data at all; shown as a banner. */
  storageError = $state<string | null>(null);
  /** Milliseconds from launch until the box could be typed in, and until local data was on screen. */
  bootMs = $state<number | null>(null);
  dataMs = $state<number | null>(null);
  /** Set by the capture box: puts text back when saving it failed. */
  restoreText: (text: string) => void = () => {};

  // The database code is loaded right after the first paint instead of before it,
  // so the box appears sooner.
  private storage!: Storage;
  private config: Config | null = null;
  private started: Promise<void> | null = null;
  private syncing = false;
  private syncAgain = false;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private toastKey = 0;

  get timeZone(): string {
    return this.settings.timeZone;
  }

  get snoozing(): Item | null {
    return this.items.find((i) => i.id === this.snoozingId && i.status !== 'archived') ?? null;
  }

  /** Why a reminder is not scheduled on the server yet, or null when it is (or there is none). */
  notScheduled(item: Item): string | null {
    if (!item.remindAt || item.status !== 'open' || item.notifiedAt) return null;
    if (this.syncState === 'unconfigured') return 'not scheduled: this device is not connected';
    if (!this.unsynced.has(item.id)) return null;
    if (this.syncState === 'offline') return 'not scheduled yet: offline';
    if (this.syncState === 'unauthorized' || this.syncState === 'error') return 'not scheduled yet: sync problem';
    return null; // a sync is on its way
  }

  get editing(): Item | null {
    return this.items.find((i) => i.id === this.editingId) ?? null;
  }

  get viewing(): Item | null {
    return this.items.find((i) => i.id === this.viewingId && !i.deletedAt) ?? null;
  }

  /** Loads local data and wires up background work. Safe to call more than once. */
  start(): Promise<void> {
    this.started ??= this.init();
    return this.started;
  }

  private async init(): Promise<void> {
    try {
      this.storage = new (await import('./storage/idb')).IdbStorage();
      await this.load();
    } catch (err) {
      console.error(err);
      this.storageError = 'This browser will not let Unforget store data, so nothing can be saved. Check that you are not in a private or incognito window and that the phone has free space.';
      throw err;
    }
  }

  private async load(): Promise<void> {
    window.addEventListener('popstate', () => this.onBack());
    // The one-time setup link: keep the token locally, then scrub it from the address bar.
    const setup = parseSetupLink(location.hash);
    const shared = parseShare(location.search);
    const photo = parseSharedPhoto(location.search);
    this.wantedItemId = parseOpenItem(location.search);
    if (setup || shared || photo || this.wantedItemId) history.replaceState(null, '', cleanUrl(location.href));

    if (setup) await this.storage.saveConfig(setup);
    const [config, settings, items] = await Promise.all([
      this.storage.loadConfig(),
      this.storage.loadSettings(),
      this.storage.loadItems(),
    ]);
    this.config = config;
    this.apiHost = config ? new URL(config.api).host : null;
    if (settings) this.settings = withDefaults(settings.value);
    this.items = items;
    await this.refreshOutbox();
    this.syncState = config ? (navigator.onLine ? 'idle' : 'offline') : 'unconfigured';
    this.ready = true;
    this.dataMs = Math.round(performance.now());
    this.openWanted();

    if (setup) this.showToast({ text: 'Connected. Syncing…', itemId: null, undo: null });
    if (shared) void this.capture(shared, 'share');
    if (photo) this.showToast({ text: 'Reading photo…', itemId: null, undo: null });
    void this.readPhotos(photo);
    this.saveCutOffSpeech();

    window.addEventListener('online', () => {
      this.online = true;
      this.requestSync();
      void this.readPhotos(null);
    });
    window.addEventListener('offline', () => {
      this.online = false;
      if (this.config) this.syncState = 'offline';
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.now = new Date();
        this.requestSync();
        void this.readPhotos(null);
      }
    });
    setInterval(() => {
      this.now = new Date();
    }, 20_000);
    setInterval(() => {
      if (document.visibilityState === 'visible') this.requestSync();
    }, SYNC_EVERY_MS);

    this.requestSync();
    void registerServiceWorker(
      (s) => (this.shell = s),
      () => (this.updateReady = true),
    ).then(() => this.startPush());
    void requestPersistentStorage();

    // The service worker speaks up when a notification was tapped or a button on it was used.
    navigator.serviceWorker?.addEventListener('message', (event) => {
      const data = event.data as { type?: string; itemId?: string | null } | null;
      if (data?.type === 'sync') this.requestSync();
      if (data?.type === 'open-item') {
        this.wantedItemId = data.itemId ?? null;
        if (!data.itemId) this.showTab('home');
        this.openWanted();
        this.requestSync();
      }
    });
  }

  // ---- notifications -----------------------------------------------------

  private async startPush(): Promise<void> {
    this.pushState = await currentPushState();
    // Permission already given: (re)register quietly, so the server always has a working subscription.
    if (this.config && Notification.permission === 'granted' && this.pushState !== 'unsupported') {
      try {
        await subscribe(this.config);
        this.pushState = 'on';
      } catch (err) {
        console.warn('push refresh failed', err);
      }
    }
  }

  /** Must be called from a tap: the browser only asks for permission then. */
  async enableNotifications(): Promise<void> {
    if (!this.config) {
      this.pushNote = 'Connect this device first (open your setup link).';
      return;
    }
    this.pushBusy = true;
    this.pushNote = null;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        this.pushState = permission === 'denied' ? 'blocked' : 'off';
        return;
      }
      await subscribe(this.config);
      this.pushState = 'on';
      this.pushNote = 'Notifications are on for this device.';
    } catch (err) {
      this.pushNote = `Could not turn notifications on: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.pushBusy = false;
    }
  }

  async testNotification(): Promise<void> {
    if (!this.config) return;
    this.pushBusy = true;
    this.pushNote = null;
    try {
      const r = await sendTest(this.config);
      this.pushNote =
        r.devices === 0
          ? 'No device has notifications turned on.'
          : r.delivered === r.devices
            ? `Sent to ${r.devices} ${r.devices === 1 ? 'device' : 'devices'}. It should appear within a few seconds.`
            : `Sent to ${r.delivered} of ${r.devices} devices. Problem: ${r.errors[0] ?? 'unknown'}`;
    } catch (err) {
      this.pushNote = `Test failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.pushBusy = false;
    }
  }

  /** Opens the snooze sheet for the item a notification was about, once that item is on this device. */
  private openWanted(): void {
    if (!this.wantedItemId) return;
    const item = this.items.find((i) => i.id === this.wantedItemId);
    if (!item) return; // not here yet: tried again after the next sync
    this.wantedItemId = null;
    if (item.status === 'open') {
      this.dismissToast();
      this.snoozingId = item.id;
    }
  }

  /**
   * A reminder that was ticked off, snoozed, moved or deleted needs no notification any more.
   * Runs after every sync: then the server knows too (until it does, the notification is what
   * still reminds), and this device knows what was dealt with on another one.
   */
  private async clearNotifications(): Promise<void> {
    try {
      await closeReminders(async (id) => {
        const item = await this.storage.getItem(id);
        return item !== null && isAnswered(item, new Date());
      });
    } catch (err) {
      console.warn('notifications not cleared', err); // they stay until they are swiped away
    }
  }

  /** Puts a reminder off, from the sheet its notification opens or from the popup; both close. */
  async snooze(id: string, until: Date): Promise<void> {
    this.snoozingId = null;
    this.viewingId = null;
    const item = await this.change(id, { remindAt: until.toISOString(), notifiedAt: null, status: 'open' });
    if (item?.remindAt) {
      this.showToast({ text: `Snoozed → ⏰ ${formatWhen(item.remindAt, this.timeZone, this.now)} · ${shownText(item, this.showPrivate)}`, warning: this.offlineWarning(), itemId: null, undo: null });
    }
  }

  /**
   * "Snooze all" on Home: puts everything in red (Overdue, and reminders under Due today that
   * have gone off) off at once. The sheet works out where
   * each item goes (snoozeAll in shared/snooze.ts) and says it in `when`. Saved and synced together.
   * No Undo, like a single snooze: putting a reminder back would arm it again, and the server
   * would send a second, late notification for it.
   */
  async snoozeOverdue(moved: readonly SnoozedItem[], when: string): Promise<void> {
    this.snoozeAllOpen = false;
    const byId = new Map(moved.map((m) => [m.id, m]));
    const ids = this.items.filter((i) => byId.has(i.id) && i.status === 'open' && !i.deletedAt).map((i) => i.id);
    if (!ids.length) return;
    await this.changeMany(ids, (item) => {
      const { remindAt, dueAt } = byId.get(item.id)!;
      return { ...(remindAt ? { remindAt, notifiedAt: null } : {}), ...(dueAt ? { dueAt } : {}) };
    });
    const alarm = moved.some((m) => m.remindAt) ? '⏰ ' : '';
    this.showToast({ text: `Snoozed ${ids.length} → ${alarm}${when}`, warning: this.offlineWarning(), itemId: null, undo: null });
  }

  private offlineWarning(): string | null {
    if (!this.config) return 'not scheduled: this device is not connected';
    return navigator.onLine ? null : 'not scheduled yet: offline';
  }

  // ---- capture -----------------------------------------------------------

  /** The single entry point for every capture input (text box, share sheet, later a widget).
   *  spoken: said with the app's mic, so the server also puts right misheard words.
   *  warning: listening ended without the stop button; the toast says why, and the phone buzzes. */
  async capture(text: string, source: CaptureSource, { spoken = false, apart = false, warning }: { spoken?: boolean; apart?: boolean; warning?: string } = {}): Promise<void> {
    const typedAt = new Date(); // before any waiting: relative times count from here
    if (!text.trim()) return;
    try {
      await this.start();
    } catch {
      this.restoreText(text);
      return;
    }
    if (text.length > MAX_TEXT_LENGTH) {
      // The server refuses it, and with it every other change that waits to be synced.
      this.restoreText(text);
      this.showToast({ text: 'Not saved', warning: 'too long for one item: at most 50,000 characters. Your text is in the box.', itemId: null, undo: null });
      return;
    }
    const { capture, item } = createCapture(text, source, typedAt, this.settings, newId, knownTopics(this.items), knownTopics(this.items, 'info'));
    if (spoken) capture.spoken = true;
    // Typed twice means it matters: the same to-do again stars the one that is there.
    const twin = apart ? null : twinOf(this.items, item);
    if (twin) return this.alreadyThere(twin, typedAt, () => void this.capture(text, source, { spoken, apart: true }));
    // Without a prefix the sorter decides the list. If it can answer right away, wait
    // for it instead of showing the item under Personal first. A thought the device
    // filed itself (prefix or known topic) is final and never waits.
    const plain = splitPrivate(text, this.settings.privatePrefix, this.settings.prefixes).text;
    const awaitSort =
      item.provisional && splitPrefix(plain, this.settings.prefixes).list === null && this.settings.llm.enabled && this.config !== null && navigator.onLine;
    if (awaitSort) {
      this.sorting = new Set([...this.sorting, item.id]);
      setTimeout(() => this.stopWaiting(item.id), SORT_WAIT_MS);
    }
    this.items = [...this.items, item];
    this.now = typedAt;
    // Feel: one tick for saved, two when the phone already understood a time. A time the
    // sorter finds a moment later gives its tick then (stopWaiting).
    feel(warning ? CUT_OFF : item.remindAt ? SAVED_WITH_TIME : SAVED);
    if (awaitSort && !item.remindAt) this.untimed.add(item.id);
    this.showToast({
      text: this.savedText(item),
      hint: awaitSort ? 'Sorting… · Tap to fix' : undefined,
      warning: warning ?? (item.remindAt ? this.offlineWarning() : null),
      itemId: item.id,
      captureId: capture.id,
      undo: () => void this.undoCapture(capture.id),
    });
    try {
      await this.store(() => this.storage.saveCapture(capture, [item]));
    } catch (err) {
      // Never pretend it was saved: take it off the screen and hand the text back.
      console.error(err);
      this.items = this.items.filter((i) => i.id !== item.id);
      this.stopWaiting(item.id);
      this.restoreText(text);
      this.showToast({ text: 'Not saved', warning: 'this device could not store it. Your text is back in the box.', itemId: null, undo: null });
      return;
    }
    this.afterWrite();
    if (spoken && isLong(text)) {
      for (const s of ASK_FOR_TIDIED_S) {
        setTimeout(() => {
          if (document.visibilityState === 'visible' && this.items.some((i) => i.id === item.id && !i.tidied)) this.requestSync();
        }, s * 1000);
      }
    }
  }

  /** Keeps the words being spoken on the device, so a crash or a reload never loses a long message. Empty once they are safe. */
  keepSpeech(text: string): void {
    try {
      if (text) localStorage.setItem(SPOKEN_KEY, text);
      else localStorage.removeItem(SPOKEN_KEY);
    } catch {
      // This browser stores nothing here: the words are still on the screen.
    }
  }

  /** At the start: words that were being spoken when the app was cut off last time are saved now. */
  private saveCutOffSpeech(): void {
    let text: string | null = null;
    try {
      text = localStorage.getItem(SPOKEN_KEY);
    } catch {
      // nothing was kept either
    }
    if (text) void this.capture(text, 'typed', { spoken: true, warning: 'Listening was cut off. This is what was heard.' }).then(() => this.keepSpeech(''));
  }

  /**
   * A capture that says the same as an open to-do: no second row. The one that is there gets
   * a star and a fresh fading clock. Undo puts it back as it was and saves the capture as its
   * own item after all (for when they really are two things).
   */
  private async alreadyThere(twin: Item, typedAt: Date, saveApart: () => void): Promise<void> {
    const before = { starred: Boolean(twin.starred), touchedAt: twin.touchedAt };
    await this.change(twin.id, { starred: true });
    this.now = typedAt;
    feel(SAVED);
    const today = localDate(typedAt, this.timeZone);
    const day = localDate(new Date(twin.createdAt), this.timeZone);
    const since = day === today ? '' : ` since ${formatDay(day, today)}`;
    this.showToast({
      text: `Already there${since} · ${before.starred ? 'still starred' : 'starred it'}`,
      hint: 'Tap to open · Undo keeps both',
      itemId: twin.id,
      undo: () => {
        void this.change(twin.id, { ...before }, false).then(saveApart);
      },
    });
  }

  /** The sorter answered, or took too long: the item may now show under its list. */
  private stopWaiting(...ids: string[]): void {
    const left = [...this.sorting].filter((id) => !ids.includes(id));
    if (left.length === this.sorting.size) return;
    this.sorting = new Set(left);
    for (const id of ids) {
      if (this.untimed.delete(id) && this.items.find((i) => i.id === id)?.remindAt) feel(SAVED);
    }
    this.refreshToast();
  }

  /** The server can't sort now: no use waiting for it. The toast says that no reminder was set. */
  private saveUnsorted(): void {
    this.stopWaiting(...this.sorting);
    const toast = this.toast;
    const item = toast?.captureId ? this.items.find((i) => i.id === toast.itemId) : undefined;
    if (toast && item?.provisional && !item.remindAt && !toast.warning) this.showToast({ ...toast, warning: 'Not sorted, no reminder set' });
  }

  /** The sorter answered while the toast is still up: show what the capture became. */
  private refreshToast(): void {
    const toast = this.toast;
    if (!toast?.captureId) return;
    const items = this.items.filter((i) => i.captureId === toast.captureId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const first = items.find((i) => i.id === toast.itemId) ?? items[0];
    const text = !first
      ? 'Saved → Shopping · already on the list, quantity raised'
      : items.length === 1
        ? this.savedText(first)
        : `Saved → ${items.length} items · ${[first, ...items.filter((i) => i !== first)].map((i) => shownText(i, this.showPrivate)).join(' · ')}`;
    if (text === toast.text) return;
    this.showToast({ ...toast, text, hint: undefined, itemId: first?.id ?? null });
  }

  private savedText(item: Item): string {
    const when = item.remindAt ? ` · ⏰ ${formatWhen(item.remindAt, this.timeZone, this.now)}${againText(item)}` : '';
    const topic = (item.list === 'thoughts' || item.list === 'info') && item.topic ? ` › ${item.topic}` : '';
    // While the sorter is deciding, no list is named yet.
    // A private item is named by its cover, here too: the toast is on screen for anyone to see.
    const text = shownText(item, this.showPrivate);
    return this.sorting.has(item.id) ? `Saved${when} · ${text}` : `Saved → ${LIST_NAMES[item.list]}${topic}${when} · ${text}`;
  }

  /** Whether everything a capture became is private (the lock in its toast is closed). */
  capturePrivate(captureId: string): boolean {
    const wanted = this.wantedPrivacy.get(captureId);
    if (wanted !== undefined) return wanted;
    const items = this.items.filter((i) => i.captureId === captureId);
    return items.length > 0 && items.every((i) => i.private);
  }

  /** The lock in the toast: makes everything a capture became private, or public again. */
  async setCapturePrivate(captureId: string, value: boolean): Promise<void> {
    this.wantedPrivacy.set(captureId, value);
    await this.applyWantedPrivacy();
    this.refreshToast();
  }

  private async applyWantedPrivacy(): Promise<void> {
    for (const [captureId, value] of [...this.wantedPrivacy]) {
      const items = this.items.filter((i) => i.captureId === captureId && !i.deletedAt);
      const off = items.filter((i) => Boolean(i.private) !== value);
      if (off.length) await this.changeMany(off.map((i) => i.id), { private: value });
      // Done once the sorter is: then no new item can appear, and no copy from before can undo it.
      if (!items.length || items.every((i) => !i.provisional)) this.wantedPrivacy.delete(captureId);
    }
  }

  private async undoCapture(captureId: string): Promise<void> {
    const stamp = new Date().toISOString();
    const gone = this.items.filter((i) => i.captureId === captureId).map((i) => ({ ...i, deletedAt: stamp, updatedAt: this.bump(i, stamp) }));
    this.items = this.items.filter((i) => i.captureId !== captureId);
    this.dismissToast();
    await this.store(async () => {
      const capture = await this.storage.getCapture(captureId);
      if (capture) await this.storage.saveCapture({ ...capture, deletedAt: stamp, updatedAt: this.bump(capture, stamp) }, gone);
    });
    this.afterWrite();
  }

  // ---- shared photos -----------------------------------------------------

  private readingPhotos = false;

  /**
   * Sends the photos shared to the app that are still waiting on the phone (photo.ts). `fresh` is
   * the one just shared: its toast says what came of it, also when it has to wait. A photo that
   * waits keeps the ones after it waiting too; they go when the app is opened or back online.
   */
  private async readPhotos(fresh: string | null): Promise<void> {
    if (this.readingPhotos) return;
    this.readingPhotos = true;
    try {
      const scope = new URL(import.meta.env.BASE_URL, location.origin).href;
      const ids = await waitingPhotos(scope);
      if (!ids.length) return;
      if (!this.config) {
        if (fresh) this.say('Photo kept on this phone', 'This device is not connected yet. It is read once it is.');
        return;
      }
      const { sendPhoto } = await import('./photo');
      for (const id of ids) {
        const result = await sendPhoto(this.config, scope, id);
        if (result.kind === 'saved') {
          this.requestSync();
          const { captureIds } = result;
          this.showToast({ text: result.saved, itemId: null, undo: captureIds.length ? () => void this.undoPhoto(captureIds) : null });
          continue;
        }
        if (id === fresh || result.kind === 'failed') this.say(result.kind === 'later' ? 'Photo kept on this phone' : 'Photo not saved', result.why);
        if (result.kind === 'later') return;
      }
    } catch (err) {
      console.error(err);
      if (fresh) this.say('Photo kept on this phone', 'Something went wrong while reading it. It is tried again later.');
    } finally {
      this.readingPhotos = false;
    }
  }

  /** Undo for a photo: everything it became. The captures were made on the server, so they may need a sync first. */
  private async undoPhoto(captureIds: string[]): Promise<void> {
    this.dismissToast();
    const missing = () => captureIds.some((id) => !this.items.some((i) => i.captureId === id));
    if (missing() && this.config && navigator.onLine) {
      while (this.syncing) await new Promise((resolve) => setTimeout(resolve, 100));
      await this.sync(this.config);
    }
    for (const id of captureIds) await this.undoCapture(id);
  }

  // ---- screen and storage ------------------------------------------------

  /** Counts the changes made on this device; `stored` resolves once all of them are in the database. */
  private edits = 0;
  private stored: Promise<unknown> = Promise.resolve();

  /** Saves a change that is on the screen already. Call it in the same breath as that change. */
  private store(write: () => Promise<void>): Promise<void> {
    this.edits++;
    const writing = write();
    this.stored = Promise.allSettled([this.stored, writing]);
    return writing;
  }

  /**
   * Puts what is in the database on the screen, after a sync. What was changed here while it was
   * being read is missing from it, and would vanish from the screen for a moment: then it reads again.
   */
  private async reload(): Promise<void> {
    for (;;) {
      const { edits } = this;
      await this.stored;
      const [items, settings] = await Promise.all([this.storage.loadItems(), this.storage.loadSettings()]);
      if (edits !== this.edits) continue;
      this.items = items;
      if (settings) this.settings = withDefaults(settings.value);
      return;
    }
  }

  // ---- items -------------------------------------------------------------

  /** A new updatedAt that is always later than the old one, even if the clock moved back. */
  private bump(old: { updatedAt: string }, stamp: string): string {
    return stamp > old.updatedAt ? stamp : new Date(Date.parse(old.updatedAt) + 1).toISOString();
  }

  private async change(id: string, patch: Partial<Item>, touch = true): Promise<Item | null> {
    const old = this.items.find((i) => i.id === id);
    if (!old) return null;
    const stamp = new Date().toISOString();
    const next: Item = { ...old, ...patch, updatedAt: this.bump(old, stamp), touchedAt: touch ? stamp : (patch.touchedAt ?? old.touchedAt) };
    this.items = next.deletedAt ? this.items.filter((i) => i.id !== id) : this.items.map((i) => (i.id === id ? next : i));
    await this.store(() => this.storage.saveItems([next]));
    this.afterWrite();
    return next;
  }

  async setDone(id: string, done: boolean): Promise<void> {
    if (this.snoozingId === id) this.snoozingId = null;
    const old = this.items.find((i) => i.id === id);
    const next = done && old ? doneRepeating(old, new Date(), this.timeZone) : null;
    if (old && next) {
      // It repeats: done for this time, and on to the next.
      const before = { remindAt: old.remindAt, notifiedAt: old.notifiedAt, lastDoneAt: old.lastDoneAt ?? null };
      const moved = await this.change(id, next);
      if (moved) this.showToast({ text: `Done · next ${formatWhen(next.remindAt!, this.timeZone, new Date())} · ${shownText(moved, this.showPrivate)}`, itemId: null, undo: () => void this.change(id, before).then(() => this.dismissToast()) });
      return;
    }
    const item = await this.change(id, { status: done ? 'done' : 'open' });
    if (item && done && !this.items.some((i) => i.list === item.list && i.status === 'open' && !i.deletedAt)) {
      this.cleared = item.list;
      setTimeout(() => (this.cleared = null), 1800);
    }
    if (item && done) this.showToast({ text: `Done · ${shownText(item, this.showPrivate)}`, itemId: null, undo: () => void this.setDone(id, false) });
    else if (item) this.dismissToast();
  }

  /** The same change (or a change per item) to several items, saved and synced together. */
  private async changeMany(ids: readonly string[], patch: Partial<Item> | ((item: Item) => Partial<Item>)): Promise<void> {
    const stamp = new Date().toISOString();
    const next = this.items
      .filter((i) => ids.includes(i.id))
      .map((i) => ({ ...i, ...(typeof patch === 'function' ? patch(i) : patch), updatedAt: this.bump(i, stamp), touchedAt: stamp }));
    const byId = new Map(next.map((i) => [i.id, i]));
    this.items = this.items.map((i) => byId.get(i.id) ?? i);
    await this.store(() => this.storage.saveItems(next));
    this.afterWrite();
  }

  /** "We talked about it": ticks off every open thought on a topic at once, with Undo. */
  async talkedAbout(topic: string | null): Promise<void> {
    const ids = this.items.filter((i) => i.list === 'thoughts' && i.status === 'open' && topicKey(i.topic) === topicKey(topic)).map((i) => i.id);
    if (!ids.length) return;
    const before = new Map(this.items.map((i) => [i.id, i]));
    await this.changeMany(ids, (i) => doneRepeating(i, new Date(), this.timeZone) ?? { status: 'done' });
    this.showToast({
      text: `Talked about ${topic ?? 'these'} · ${ids.length} ${ids.length === 1 ? 'thought' : 'thoughts'}`,
      itemId: null,
      undo: () => {
        this.dismissToast();
        void this.changeMany(ids, (i) => {
          const was = before.get(i.id);
          return was?.repeat ? { remindAt: was.remindAt, notifiedAt: was.notifiedAt, lastDoneAt: was.lastDoneAt ?? null } : { status: 'open' };
        });
      },
    });
  }

  /**
   * Stars or unstars an item. It restarts the fading clock, so an old item that is unstarred
   * does not vanish the same night. It does not count as a fix: the sorter still sorts a
   * provisional item, and the star carries over to what it becomes.
   */
  async setStarred(id: string, starred: boolean): Promise<void> {
    await this.change(id, { starred });
  }

  /** Puts a ticked grocery back on the list. */
  async readd(id: string): Promise<void> {
    await this.change(id, { status: 'open' });
  }

  /** Saves a manual fix. A hand-edited item is no longer provisional: the sorter must not overwrite it. */
  async saveEdit(
    id: string,
    edit: Pick<Item, 'title' | 'list' | 'remindAt' | 'dueAt'> & Pick<Partial<Item>, 'topic' | 'shortTitle' | 'nag' | 'repeat' | 'private' | 'ownCover'> & { section?: string },
  ): Promise<void> {
    // A grocery section picked in the sheet; absent when it was left as shown.
    const { section, ...patch } = edit;
    const old = this.items.find((i) => i.id === id);
    if (!old) return;
    // A hand edit is the latest word on private too: a lock from the toast is not applied again.
    if (old.captureId) this.wantedPrivacy.delete(old.captureId);
    const typed = patch.list === 'info' ? factTitle(patch.title) : capitalizeFirst(patch.title);
    // A tidied text that was left as it is, is no change: the words as heard stay underneath it.
    const title = typed === old.tidied ? old.title : typed;
    const same = title === old.title;
    // A new text makes the short title and the cover stale; the server makes new ones.
    const headline = same ? (old.headline ?? null) : null;
    const cover = same ? (old.cover ?? null) : null;
    const tidied = same ? (old.tidied ?? null) : null;
    await this.change(id, { ...patch, title, tidied, headline, cover, grocery: groceryAfterEdit(old, title, patch.list, section), provisional: false, unsorted: false });
    this.stopWaiting(id);
    this.editingId = null;
  }

  async remove(id: string): Promise<void> {
    const old = this.items.find((i) => i.id === id);
    this.editingId = null;
    if (!old) return;
    await this.change(id, { deletedAt: new Date().toISOString() });
  }

  edit(id: string): void {
    this.dismissToast();
    this.viewingId = null;
    this.editingId = id;
  }

  /** Tapping a row: a thought, a long to-do or a reminder first opens in full, anything else goes straight to the edit sheet. */
  open(item: Item): void {
    // Opening a row that has visibly paled counts as touching it: full ink, fresh fading clock.
    if (ink(item, this.now, this.settings) < PALED_INK) void this.change(item.id, {});
    // A to-do with a Call or WhatsApp button opens in the popup too: that is where the button is.
    const verbs = verbActions(item, this.items);
    if (!opensInFull(item) && !verbs.call && !verbs.whatsapp) return this.edit(item.id);
    this.dismissToast();
    this.viewingId = item.id;
  }

  /** What an item came from: the words exactly as they were typed, shared or heard. */
  async capturedAs(captureId: string): Promise<Capture | null> {
    await this.start();
    return this.storage.getCapture(captureId);
  }

  // ---- search and the back gesture ---------------------------------------

  /** What to search for; empty when not searching. */
  get query(): string {
    return this.searching ? this.boxText.trim() : '';
  }

  /**
   * Opens search. From the magnifier (no query) the box empties and the keyboard opens; any
   * half-typed text comes back when search closes. From "?" in the box, the rest is the query.
   */
  openSearch(query?: string): void {
    if (!this.searching) {
      // Search needs the box. Words being spoken are saved, so they don't come back to it later.
      this.draftBeforeSearch = query === undefined && !this.endSpeech() ? this.boxText : '';
      this.searching = true;
      this.dismissToast();
      void this.loadSearchArchive();
    }
    this.boxText = query ?? '';
    if (query === undefined) this.focusBox();
    this.followBack();
  }

  /** follow = false: the caller changes more and updates history itself, once. */
  closeSearch(follow = true): void {
    if (!this.searching) return;
    this.searching = false;
    this.answer = null;
    this.boxText = this.draftBeforeSearch;
    this.draftBeforeSearch = '';
    this.searchArchive = [];
    if (follow) this.followBack();
  }

  /** The answer that belongs to what is in the box now; typing on makes it go. */
  get shownAnswer(): Answer | null {
    return this.answer && this.answer.query === this.query ? this.answer : null;
  }

  /**
   * "Ask Unforget": sends the question in the search box, with the items that match it best, to
   * the server, which asks Claude. Private items stay on the phone unless "show all" is on, and
   * Info unless the switch in Settings is on. Nothing is asked when nothing matches.
   */
  async ask(): Promise<void> {
    const query = this.query;
    if (!query || (this.answer?.query === query && this.answer.state === 'asking')) return;
    const fail = (why: string) => {
      if (this.query === query) this.answer = { query, state: 'failed', why };
    };
    if (!this.config) return fail('This device is not connected, so there is nobody to ask.');
    if (!this.settings.llm.enabled) return fail('Asking is off while “Sort captures automatically” is off in Settings.');
    const picked = pickForAsk(query, this.items, this.searchArchive, { showPrivate: this.showPrivate, info: this.settings.llm.askInfo });
    if (!picked.length) {
      this.answer = { query, state: 'none' };
      return;
    }
    if (!navigator.onLine) return fail('Asking needs a connection. Search works without one.');
    this.answer = { query, state: 'asking' };
    const words = askWords(query);
    try {
      const res = await fetch(`${this.config.api}/v1/ask`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.config.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ question: query, items: picked.map((i) => askItem(i, words, this.timeZone)) }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return fail(askProblem(res.status));
      const body = (await res.json()) as AskResponse;
      if (this.query !== query) return; // he typed on: the answer is to another question
      const items = body.itemIds.map((id) => picked.find((i) => i.id === id)).filter((i): i is Item => i !== undefined);
      this.answer = body.found && items.length ? { query, state: 'answered', answer: body.answer, items } : { query, state: 'none' };
    } catch {
      fail(navigator.onLine ? 'Could not reach the server. Search still works.' : 'Asking needs a connection. Search works without one.');
    }
  }

  private async loadSearchArchive(): Promise<void> {
    try {
      await this.start();
      const archived = await this.storage.loadArchived(SEARCH_ARCHIVE_LIMIT);
      if (this.searching) this.searchArchive = archived;
    } catch {
      // A device that cannot store data already shows a banner; search then covers memory only.
    }
  }

  /**
   * Opens a tab (a tap, a swipe, the house, the back gesture). It also closes search: the tab
   * is what you asked to see. follow = false: the caller updates history itself.
   */
  showTab(tab: Tab, follow = true): void {
    const from = TAB_ORDER.indexOf(this.tab);
    const to = TAB_ORDER.indexOf(tab);
    this.closeSearch(false);
    if (from !== to) {
      this.slide = to > from ? 1 : -1;
      this.tab = tab;
    }
    if (follow) this.followBack();
  }

  /**
   * What is open on top of Home, each with a history entry so the back gesture closes it:
   * a tab other than Home (all list tabs share one entry), then search.
   */
  private get layers(): number {
    return (this.tab !== 'home' ? 1 : 0) + (this.searching ? 1 : 0);
  }

  /** Keeps one history entry per open layer. Call after a tap changed what is open. */
  followBack(): void {
    this.back.follow(this.layers);
  }

  /** The back gesture (or our own step back): closes the top layer. */
  private onBack(): void {
    const keep = this.back.popped();
    if (keep === null) return this.followBack(); // our own step back: just check history still matches
    if (this.searching && this.layers > keep) this.closeSearch(false);
    if (this.tab !== 'home' && this.layers > keep) this.showTab('home', false);
  }

  // ---- toast -------------------------------------------------------------

  private showToast(t: Omit<Toast, 'key'>): void {
    clearTimeout(this.toastTimer);
    this.toast = { ...t, key: ++this.toastKey };
    this.toastTimer = setTimeout(() => (this.toast = null), TOAST_MS);
  }

  /** A plain message in the toast, such as a problem with the microphone. */
  say(text: string, warning?: string): void {
    this.showToast({ text, warning, itemId: null, undo: null });
  }

  dismissToast(): void {
    clearTimeout(this.toastTimer);
    this.toast = null;
  }

  // ---- sync --------------------------------------------------------------

  private async refreshOutbox(): Promise<void> {
    const [size, ids] = await Promise.all([this.storage.outboxSize(), this.storage.unsyncedItemIds()]);
    this.waiting = size;
    this.unsynced = new Set(ids);
  }

  private afterWrite(): void {
    void this.refreshOutbox();
    this.requestSync();
  }

  /** Starts a sync unless one is running; in that case one more runs right after. Never blocks typing. */
  requestSync(): void {
    if (!this.config) return;
    if (!navigator.onLine) {
      this.syncState = 'offline';
      return;
    }
    if (this.syncing) {
      this.syncAgain = true;
      return;
    }
    void this.sync(this.config);
  }

  private async sync(config: Config): Promise<void> {
    this.syncing = true;
    this.syncState = 'syncing';
    try {
      do {
        this.syncAgain = false;
        const { received, sortingDown } = await runSync(this.storage, config);
        this.sortingDown = sortingDown;
        if (received) {
          await this.reload();
          // Sorted items (no longer provisional, or merged away) stop waiting.
          this.stopWaiting(...[...this.sorting].filter((id) => this.items.find((i) => i.id === id)?.provisional !== true));
          if (this.wantedPrivacy.size) await this.applyWantedPrivacy();
          this.refreshToast();
          this.openWanted();
        }
        if (sortingDown && this.sorting.size) this.saveUnsorted();
      } while (this.syncAgain);
      this.syncState = 'idle';
      this.syncError = null;
      this.lastSyncedAt = new Date();
      void this.clearNotifications();
    } catch (err) {
      if (err instanceof OfflineError) this.syncState = 'offline';
      else if (err instanceof UnauthorizedError) this.syncState = 'unauthorized';
      else {
        this.syncState = 'error';
        this.syncError = err instanceof Error ? err.message : String(err);
        console.error(err);
      }
    } finally {
      this.syncing = false;
      await this.refreshOutbox();
    }
  }

  // ---- spending ----------------------------------------------------------

  /** Fetches what sorting has cost so far. Needs a connection; the server keeps the count. */
  async loadUsage(): Promise<void> {
    if (!this.config) return;
    this.usageNote = null;
    try {
      const res = await fetch(`${this.config.api}/v1/usage`, {
        headers: { authorization: `Bearer ${this.config.token}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`the server said ${res.status}`);
      this.usage = (await res.json()) as UsageReport;
    } catch (err) {
      this.usageNote = navigator.onLine ? `Could not load spending: ${err instanceof Error ? err.message : String(err)}` : 'Spending is shown when you are online.';
    }
  }

  // ---- archive -----------------------------------------------------------

  async loadArchived(): Promise<void> {
    this.archived = await this.storage.loadArchived(100);
  }

  /** Brings a faded or ticked-off item back, with a fresh fading clock. */
  async restore(item: Item): Promise<void> {
    this.archived = this.archived.filter((i) => i.id !== item.id);
    this.searchArchive = this.searchArchive.filter((i) => i.id !== item.id);
    if (!this.items.some((i) => i.id === item.id)) this.items = [...this.items, item];
    await this.change(item.id, { status: 'open' });
    this.showToast({ text: `Restored → ${LIST_NAMES[item.list]} · ${shownText(item, this.showPrivate)}`, itemId: null, undo: null });
  }

  /** Runs the nightly clean-up now, on the server, then pulls the result. */
  async cleanupNow(): Promise<void> {
    if (!this.config) return;
    this.cleanupNote = 'Cleaning up…';
    try {
      // Make sure the server has this device's latest items and settings first.
      await runSync(this.storage, this.config);
      const res = await fetch(`${this.config.api}/v1/cleanup`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.config.token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`the server said ${res.status}`);
      const { archived } = (await res.json()) as { archived: number };
      await runSync(this.storage, this.config);
      await this.reload();
      await this.loadArchived();
      await this.refreshOutbox();
      this.cleanupNote = archived === 0 ? 'Nothing to clean up.' : `Archived ${archived} ${archived === 1 ? 'item' : 'items'}.`;
    } catch (err) {
      this.cleanupNote = navigator.onLine ? `Clean-up failed: ${err instanceof Error ? err.message : String(err)}` : 'Clean-up needs a connection.';
    }
  }

  // ---- settings ----------------------------------------------------------

  /** Saves the settings screen. Returns the problems to fix, or an empty list when saved. */
  async saveSettings(draft: Settings): Promise<string[]> {
    const problems = settingsProblems(draft);
    if (problems.length) return problems;
    await this.updateSettings(() => withDefaults(draft));
    this.settingsOpen = false;
    this.showToast({ text: 'Settings saved', itemId: null, undo: null });
    return [];
  }

  /** Changes settings on this device and queues them for sync to the server and other devices. */
  async updateSettings(change: (current: Settings) => Settings): Promise<void> {
    const value = change(this.settings);
    this.settings = value;
    await this.store(() => this.storage.saveSettings({ value, updatedAt: new Date().toISOString() }));
    this.afterWrite();
  }

  // ---- export ------------------------------------------------------------

  async exportEverything(): Promise<void> {
    downloadJson(await this.storage.exportAll());
  }
}

export const app = new App();
