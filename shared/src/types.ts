// Data shapes shared by the app and the Worker. All times are UTC ISO strings
// in the exact format Date.prototype.toISOString() produces, so they sort as text.

export type ListId = 'work' | 'personal' | 'groceries' | 'thoughts' | 'info';
/** Every list an item can be on. The server accepts all of them. */
export const ALL_LISTS: readonly ListId[] = ['work', 'personal', 'groceries', 'thoughts', 'info'];
/**
 * The lists the app offers as tabs, in the edit sheet and as prefixes. Info (codes, Wi-Fi
 * passwords, numbers to look up later) is accepted by the server one step before the app shows it.
 */
export type VisibleList = Exclude<ListId, 'info'>;
export const LISTS: readonly VisibleList[] = ['work', 'personal', 'groceries', 'thoughts'];
export const LIST_NAMES: Record<ListId, string> = { work: 'Work', personal: 'Personal', groceries: 'Groceries', thoughts: 'Thoughts', info: 'Info' };
/** Longest topic name a thought can have ("Annika", "Padel"). */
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
  /** Said out loud with the app's mic: the sorter also puts right words that were misheard. Absent: typed or shared. */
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
   * Thoughts and Info: who or what it is about ("Annika", "Padel", "Office"); null = no topic.
   * Absent on items written by app versions from before Thoughts: the server then keeps
   * whatever topic it already has.
   */
  topic?: string | null;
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

export interface SyncResponse {
  cursor: number;
  /** True when there is more to fetch: sync again with the new cursor. */
  more: boolean;
  captures: Capture[];
  items: Item[];
  settings: SettingsDoc | null;
  serverTime: string;
}

export const MAX_SYNC_ROWS = 200;
export const MAX_TEXT_LENGTH = 10_000;
