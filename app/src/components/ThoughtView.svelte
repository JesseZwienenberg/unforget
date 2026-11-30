<script lang="ts">
  import { needsHeadline } from '$shared/headline';
  import { formatDay, formatWhen, localDate, toWallTime } from '$shared/time';
  import type { Item } from '$shared/types';
  import { app } from '../lib/app.svelte';

  let { item }: { item: Item } = $props();

  // The short title only for a long thought; a short one is its own title.
  const heading = $derived(needsHeadline(item.title) ? (item.headline ?? null) : null);
  const written = $derived.by(() => {
    const w = toWallTime(new Date(item.createdAt), app.timeZone);
    const day = formatDay(localDate(new Date(item.createdAt), app.timeZone), localDate(app.now, app.timeZone));
    return `${day} ${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`;
  });
</script>

<!-- One big tap target: tapping the thought again opens the edit sheet. -->
<button type="button" class="card" onclick={() => app.edit(item.id)}>
  <span class="topic">{item.topic ?? 'No topic'}</span>
  {#if heading}<span class="heading">{heading}</span>{/if}
  <span class="text">{item.title}</span>
  <span class="meta">
    <span>Written {written}</span>
    {#if item.remindAt}<span>⏰ {formatWhen(item.remindAt, app.timeZone, app.now)}</span>{/if}
    {#if item.status === 'done'}<span>talked about</span>{/if}
  </span>
  <span class="hint" aria-hidden="true">Tap to edit ✎</span>
</button>

<style>
  .card {
    width: 100%;
    margin: 0.4rem 0 0.2rem;
    padding: 1rem 1.1rem 0.85rem;
    border: 1px solid var(--line);
    border-radius: 0.9rem;
    background: var(--bg);
    color: inherit;
    font: inherit;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .card:active {
    border-color: var(--accent);
  }
  .topic {
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .heading {
    font-size: 1.2rem;
    font-weight: 700;
    line-height: 1.3;
  }
  .text {
    font-size: 1.05rem;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.75rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .hint {
    align-self: flex-end;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
