import type { Item } from './types';

interface Versioned {
  updatedAt: string;
}

/**
 * Last write wins, by updatedAt. On a tie the server copy wins unless the local
 * copy still has unsent changes.
 */
export function incomingWins(local: Versioned | undefined, incoming: Versioned, localDirty: boolean): boolean {
  if (!local) return true;
  if (incoming.updatedAt > local.updatedAt) return true;
  if (incoming.updatedAt < local.updatedAt) return false;
  return !localDirty;
}

/**
 * Merges a server item into the local one. notifiedAt, headline, cover and message belong to the
 * server, so even when the local edit wins we keep the server's values (unless the
 * local edit changed what they depend on: the reminder time re-arms the reminder,
 * a new text needs a new headline and a new cover).
 */
export function mergeItem(local: Item | undefined, incoming: Item, localDirty: boolean): { item: Item; dirty: boolean } {
  if (!local || incomingWins(local, incoming, localDirty)) return { item: incoming, dirty: false };
  const notifiedAt = local.remindAt === incoming.remindAt ? incoming.notifiedAt : null;
  const headline = local.title === incoming.title ? (incoming.headline ?? null) : null;
  const cover = local.title === incoming.title ? (incoming.cover ?? null) : null;
  const message = local.title === incoming.title ? (incoming.message ?? null) : null;
  return { item: { ...local, notifiedAt, headline, cover, message }, dirty: localDirty };
}
