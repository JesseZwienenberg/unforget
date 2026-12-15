<script lang="ts">
  import { tick } from 'svelte';
  import { textOf } from '$shared/text';
  import { dueDate, formatDay, formatWhen, localDate, toWallTime } from '$shared/time';
  import { LIST_NAMES, type Capture, type Item } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { infoValue, isBeingTidied, literalText, popupHeading } from '../lib/views';
  import CopyMessage from './CopyMessage.svelte';
  import VerbButtons from './VerbButtons.svelte';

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
  const info = $derived(item.list === 'info');
  // Info: the Copy button copies the value of "label: value", or the whole text.
  const value = $derived(infoValue(textOf(item)));
  let copied = $state<'idle' | 'copied' | 'failed'>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(value);
      copied = 'copied';
    } catch {
      copied = 'failed';
    }
    timer = setTimeout(() => (copied = 'idle'), 2500);
  }

  // Something that was spoken: once its text says something else (tidied up, or changed by hand),
  // the words as they were heard are one tap away.
  let capture = $state.raw<Capture | null>(null);
  const captureId = $derived(item.captureId);
  $effect(() => {
    if (captureId) void app.capturedAs(captureId).then((c) => (capture = c), () => {}); // not on this device: no button
  });
  const heard = $derived(literalText(item, capture));
  const tidying = $derived(isBeingTidied(item, capture, app.now, app.settings));
  let showHeard = $state(false);
  let literal = $state<HTMLElement>();
  async function toggleHeard() {
    showHeard = !showHeard;
    await tick();
    literal?.scrollIntoView({ block: 'nearest' }); // it opens below the text, often off the screen
  }

  /** Info is not ticked off; when it is no longer needed it goes to the archive (with Undo there). */
  function putAside() {
    const id = item.id; // read first: closing the popup takes `item` away
    app.viewingId = null;
    void app.setDone(id, true);
  }
</script>

<div class="view">
  <!-- One big tap target: tapping the item again opens the edit sheet. -->
  <button type="button" class="card" onclick={() => app.edit(item.id)}>
    <span class="kicker">{thought || info ? (item.topic ?? (info ? 'Info' : 'No topic')) : LIST_NAMES[item.list]}{item.private ? ' · Private' : ''}</span>
    {#if heading}<span class="heading">{heading}</span>{/if}
    <span class="text" class:big={info}>{textOf(item)}</span>
    {#if tidying}<span class="tidying" role="status">Tidying up the text…</span>{/if}
    <span class="meta">
      <span>Written {written}</span>
      {#if item.remindAt}<span>⏰ {formatWhen(item.remindAt, app.timeZone, app.now)}</span>{/if}
      {#if due}<span>due {formatDay(due, today)}</span>{/if}
      {#if item.status === 'done'}<span>{thought ? 'talked about' : 'done'}</span>{/if}
    </span>
    <span class="hint" aria-hidden="true">Tap to edit ✎</span>
  </button>
  {#if info}
    <button type="button" class="copy" class:copied={copied === 'copied'} aria-live="polite" onclick={copy}>
      {copied === 'copied' ? 'Copied ✓' : copied === 'failed' ? 'Could not copy' : value.length <= 28 ? `Copy “${value}”` : 'Copy'}
    </button>
    {#if item.status === 'open'}<button type="button" class="aside" onclick={putAside}>Not needed anymore</button>{/if}
  {:else}
    <VerbButtons {item} />
    <CopyMessage text={item.title} />
  {/if}
  {#if heard}
    <button type="button" class="aside" aria-expanded={showHeard} onclick={toggleHeard}>{showHeard ? 'Hide what was heard' : 'Show what was heard'}</button>
    <!-- Not inside the card: a long-press selects and copies a part of it. -->
    {#if showHeard}<p class="heard" bind:this={literal}>{heard}</p>{/if}
  {/if}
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
  .text.big {
    font-size: 1.45rem;
    font-weight: 600;
    line-height: 1.35;
    letter-spacing: 0.01em;
  }
  .tidying {
    font-size: 0.9rem;
    color: var(--accent);
  }
  .copy {
    width: 100%;
    min-height: 3.25rem;
    padding: 0 1rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font: inherit;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .copy.copied {
    background: none;
    color: var(--accent);
  }
  .aside {
    width: 100%;
    min-height: 3rem;
    padding: 0 1rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: none;
    color: var(--muted);
    font: inherit;
  }
  .heard {
    margin: 0;
    padding: 0.2rem 1.1rem 0.6rem;
    color: var(--muted);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    /* scrolled to with room for the sheet's header and the button that hides it again */
    scroll-margin: 7rem 0 1rem;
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
