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
{#if actions.whatsapp}<a class="go" href={actions.whatsapp}>Open WhatsApp with the message</a>{/if}

<style>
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
