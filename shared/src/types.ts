// Data shapes shared by the app and the Worker. All times are UTC ISO strings
// in the exact format Date.prototype.toISOString() produces, so they sort as text.

export type ListId = 'work' | 'personal' | 'groceries' | 'thoughts' | 'info';
/** Every list an item can be on. The server accepts all of them. */
export const ALL_LISTS: readonly ListId[] = ['work', 'personal', 'groceries', 'thoughts', 'info'];
/**
 * The lists the app offers as tabs, in the edit sheet and as prefixes: all of them, now that Info has its tab.
 * This is also the order they are shown in (tab bar, swiping after Home, edit sheet, settings): Personal first.
 */
export type VisibleList = ListId;
export const LISTS: readonly VisibleList[] = ['personal', 'work', 'groceries', 'thoughts', 'info'];
/** The names on screen. The Shopping list is still `groceries` in the data and the code (Jesse, 28 Dec): renaming it there would mean rewriting data. */
export const LIST_NAMES: Record<ListId, string> = { work: 'Work', personal: 'Personal', groceries: 'Shopping', thoughts: 'Thoughts', info: 'Info' };
/** Longest topic name a thought can have ("Anouk", "Padel"). */
export const MAX_TOPIC_LENGTH = 60;

export type ItemStatus = 'open' | 'done' | 'archived';
export type CaptureSource = 'typed' | 'share';
/** Server-owned: where the capture is in LLM sorting. */
export type SortStatus = 'pending' | 'sorting' | 'sorted' | 'failed';

export interface Capture {
  id: string;
  /** Exactly what was typed or shared. Never changed, kept forever. */
  text: string;
  /** The moment of typing. Relative times are computed from this. */
  capturedAt: string;
  source: CaptureSource;
  /** Said out loud with the app's mic: the server also puts right words that were misheard. Absent: typed or shared. */
  spoken?: boolean;
  sortStatus: SortStatus;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Grocery {
  canonicalName: string;
  displayName: string;
  quantity: number | null;
  section: string;
}

export interface Item {
  id: string;
  captureId: string | null;
  list: ListId;
  title: string;
  /** Notify at this time. */
  remindAt: string | null;
  /** Deadline: an ISO date (YYYY-MM-DD, local) or a UTC datetime. Shown, never notified. */
  dueAt: string | null;
  /** Server-owned: when the reminder was sent. Guards against sending twice. */
  notifiedAt: string | null;
  status: ItemStatus;
  /** Last time I did something with it; the fading clock counts from here. */
  touchedAt: string;
  grocery: Grocery | null;
  /** The sorter was not confident; it was filed under Personal. */
  unsorted: boolean;
  /**
   * Thoughts and Info: who or what it is about ("Anouk", "Padel", "Office"); null = no topic.
   * Absent on items written by app versions from before Thoughts: the server then keeps
   * whatever topic it already has.
   */
  topic?: string | null;
  /**
   * Server-owned: the text of a long recording, tidied up by the model: misheard words put
   * right, sentences and paragraphs made. `title` then still holds the words as heard. Shown
   * instead of it (`textOf`); the server clears it when the title changes. Absent when there is none.
   */
  tidied?: string | null;
  /**
   * Server-owned: a short title the model made for a long thought. Devices only read it;
   * the server clears it when the title (the full text) changes. Absent when there is none.
   */
  headline?: string | null;
  /**
   * A short title Jesse typed himself (thoughts). It wins over `headline`, and while it is
   * set the model makes none. Absent on items from app versions before it existed: the
   * server then keeps the one it has.
   */
  shortTitle?: string | null;
  /**
   * Starred by Jesse: shown on top of its tab and on Home until it is ticked off, and it
   * never fades. Absent means not starred; an app version from before stars leaves the
   * field out, and the server then keeps the star it has.
   */
  starred?: boolean;
  /**
   * Keep reminding: once its reminder has gone off it comes back every 10 minutes until it is
   * ticked off or snoozed (shared/nag.ts). Absent means off; an app version from before it
   * leaves the field out, and the server then keeps what it has.
   */
  nag?: boolean;
  /**
   * How its reminder repeats ("daily@08:00", shared/repeat.ts); null = it does not. Ticking such an
   * item off moves it to its next time instead. Absent on items written by app versions from
   * before Repeat: the server then keeps what it has.
   */
  repeat?: string | null;
  /** When a repeating item was last ticked off. Absent like `repeat`. */
  lastDoneAt?: string | null;
  /**
   * Private: the app shows a cover title instead of the text until Jesse taps it, and so do
   * notifications and the digest. Absent means not private; an app version from before
   * private items leaves the field out, and the server then keeps what it has.
   */
  private?: boolean;
  /**
   * Server-owned: the cover title the model made for a private item ("Afspraak opvolgen").
   * Devices only read it; the server clears it when the text changes. Absent when there is none.
   */
  cover?: string | null;
  /**
   * Server-owned: the WhatsApp message the model wrote for a to-do that says "appen" without a
   * message in quotation marks ("Wil je samen naar Hyrox rijden?"). Devices only read it; the
   * server clears it when the text changes. Absent when there is none.
   */
  message?: string | null;
  /**
   * A cover title Jesse typed himself. It wins over `cover`, and while it is set the model
   * makes none. Absent on items from app versions before it existed: the server keeps its own.
   */
  ownCover?: string | null;
  /** Made on the device by the quick parser; the LLM result may still replace it. */
  provisional: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SettingsDoc {
  value: import('./settings').Settings;
  updatedAt: string;
}

export interface SyncRequest {
  /** Server cursor from the previous sync; 0 the first time. */
  since: number;
  captures: Capture[];
  items: Item[];
  settings: SettingsDoc | null;
}

/** Sorting itself is out of order, for every capture. */
export interface SortingDown {
  /** Anthropic refuses the key; no credit left; today's own limit is reached; Anthropic gives errors or no answer. */
  why: 'key' | 'credit' | 'limit' | 'error';
  since: string;
}

export interface SyncResponse {
  cursor: number;
  /** True when there is more to fetch: sync again with the new cursor. */
  more: boolean;
  captures: Capture[];
  items: Item[];
  settings: SettingsDoc | null;
  serverTime: string;
  /** Null when sorting works. An older server does not send it. */
  sortingDown?: SortingDown | null;
}

export const MAX_SYNC_ROWS = 200;
/**
 * Longest text of a capture or an item: about an hour of talking without a break. The server
 * refuses a sync that holds a longer one, so the app never sends it.
 */
export const MAX_TEXT_LENGTH = 50_000;
