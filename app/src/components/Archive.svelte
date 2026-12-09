<script lang="ts">
  import { formatWhen } from '$shared/time';
  import { LIST_NAMES } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { archiveView, itemLabel } from '../lib/views';

  // The sheet only exists while it is open, so this reads the archive fresh each time.
  void app.loadArchived();
  const entries = $derived(archiveView(app.archived, app.items));
</script>

<section>
  <p class="muted">Everything you ticked off or that faded, latest first. Nothing is ever deleted; tap one to put it back on its list.</p>
  {#if entries.length}
    <ul class="archive">
      {#each entries as { item, kind } (item.id)}
        <li>
          <button type="button" onclick={() => app.restore(item)}>
            <span>{itemLabel(item, app.showPrivate)}</span>
            <small>{LIST_NAMES[item.list]} · {kind} {formatWhen(item.updatedAt, app.timeZone, app.now)} · Restore</small>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">The archive is empty.</p>
  {/if}
</section>

<section>
  <button type="button" class="cleanup" onclick={() => app.cleanupNow()} disabled={app.syncState === 'unconfigured'}>Clean up now</button>
  <p class="muted note" role="status">{app.cleanupNote ?? 'Clean-up runs by itself every night at 03:00, with the saved settings.'}</p>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    margin-bottom: 1.4rem;
  }
  p {
    margin: 0 0 0.6rem;
  }
  .muted {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .note {
    margin-top: 0.6rem;
  }
  .cleanup {
    min-height: 3rem;
    padding: 0 1.2rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: none;
    color: inherit;
    font: inherit;
  }
  .cleanup:disabled {
    opacity: 0.5;
  }
  .archive {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--line);
  }
  .archive button {
    width: 100%;
    min-height: 3rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.1rem;
    border: 0;
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    background: none;
    color: inherit;
    font: inherit;
    padding: 0.55rem 0;
    text-align: left;
  }
  .archive span {
    overflow-wrap: anywhere;
  }
  .archive small {
    color: var(--muted);
    font-size: 0.8rem;
  }
</style>
