<script lang="ts">
  import { dueDate, formatDay, formatWhen, localDate, toWallTime } from '$shared/time';
  import { LIST_NAMES, type Item } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { popupHeading } from '../lib/views';
  import CopyMessage from './CopyMessage.svelte';

  let { item }: { item: Item } = $props();

  // The short title (typed by hand, or the model's for a long text); a short text is its own title.
  const heading = $derived(popupHeading(item));
  const today = $derived(localDate(app.now, app.timeZone));
  const written = $derived.by(() => {
    const w = toWallTime(new Date(item.createdAt), app.timeZone);
    const day = formatDay(localDate(new Date(item.createdAt), app.timeZone), today);
    return `${day} ${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`;
  });
  const due = $derived(item.dueAt ? dueDate(item.dueAt, app.timeZone) : null);
  const thought = $derived(item.list === 'thoughts');
</script>

<div class="view">
  <!-- One big tap target: tapping the item again opens the edit sheet. -->
  <button type="button" class="card" onclick={() => app.edit(item.id)}>
    <span class="kicker">{thought ? (item.topic ?? 'No topic') : LIST_NAMES[item.list]}</span>
    {#if heading}<span class="heading">{heading}</span>{/if}
    <span class="text">{item.title}</span>
    <span class="meta">
      <span>Written {written}</span>
      {#if item.remindAt}<span>⏰ {formatWhen(item.remindAt, app.timeZone, app.now)}</span>{/if}
      {#if due}<span>due {formatDay(due, today)}</span>{/if}
      {#if item.status === 'done'}<span>{thought ? 'talked about' : 'done'}</span>{/if}
    </span>
    <span class="hint" aria-hidden="true">Tap to edit ✎</span>
  </button>
  <CopyMessage text={item.title} />
</div>

<style>
  .view {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin: 0.4rem 0 0.2rem;
  }
  .card {
    width: 100%;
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
  .kicker {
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
