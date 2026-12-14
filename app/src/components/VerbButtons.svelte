<script lang="ts">
  import type { Item } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { verbActions } from '../lib/views';

  let { item }: { item: Item } = $props();

  // Buttons that match the verb: "bellen" with a number starts the dialler, "appen" with a
  // quoted message opens WhatsApp with the message ready (you pick the chat there).
  const actions = $derived(verbActions(item, app.items));
</script>

{#if actions.call}<a class="go" href={actions.call.href}>Call {actions.call.shown}</a>{/if}
{#if actions.whatsapp}
  {#if actions.draft}<p class="draft">“{actions.draft}”</p>{/if}
  <a class="go" href={actions.whatsapp}>Open WhatsApp with {actions.draft ? 'this' : 'the'} message</a>
{/if}

<style>
  .draft {
    margin: 0;
    padding: 0.7rem 0.9rem;
    border-radius: 0.9rem 0.9rem 0.9rem 0.2rem;
    background: var(--panel);
    border: 1px solid var(--panel-line);
    color: var(--fg);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .go {
    box-sizing: border-box;
    display: grid;
    place-items: center;
    width: 100%;
    min-height: 3.25rem;
    padding: 0 1rem;
    border-radius: 0.7rem;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    text-decoration: none;
    text-align: center;
  }
</style>
