<script lang="ts">
  import type { Snippet } from 'svelte';

  /** submit: a button in the header that submits the form with this id, so it is never scrolled away or hidden by the keyboard. */
  let { open, title, onclose, children, submit }: { open: boolean; title: string; onclose: () => void; children: Snippet; submit?: { form: string; label: string } } = $props();
  let dialog: HTMLDialogElement;

  // A native <dialog>: the Android back gesture and Esc close it.
  let ringBefore = false;
  $effect(() => {
    if (open && !dialog.open) {
      ringBefore = document.activeElement?.matches(':focus-visible') ?? false;
      dialog.showModal();
    } else if (!open && dialog.open) dialog.close();
  });

  // Closing puts focus back on what opened the sheet, such as a row. After typing in the
  // sheet Chrome then draws a focus ring there (two coloured lines beside a row's text).
  // The ring only comes back when it was there before: someone using Tab on a laptop.
  function closed() {
    const el = document.activeElement;
    if (!ringBefore && el instanceof HTMLButtonElement && el.matches(':focus-visible')) el.blur();
    onclose();
  }
</script>

<dialog
  bind:this={dialog}
  aria-label={title}
  onclose={closed}
  onclick={(e) => {
    if (e.target === dialog) dialog.close();
  }}
>
  <div class="sheet">
    <header>
      <h2>{title}</h2>
      {#if submit}
        <!-- pointerdown is cancelled so the tap doesn't move focus: the keyboard stays up, and
             can't move the button away while the tap is still under way. -->
        <button type="submit" form={submit.form} class="submit" onpointerdown={(e) => e.preventDefault()}>{submit.label}</button>
      {/if}
      <button type="button" class="close" aria-label="Close" onclick={() => dialog.close()}>✕</button>
    </header>
    {#if open}{@render children()}{/if}
  </div>
</dialog>

<style>
  dialog {
    border: 0;
    padding: 0;
    margin: auto auto 0;
    width: 100%;
    max-width: 34rem;
    max-height: 92dvh;
    background: transparent;
    color: inherit;
    overflow: visible;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .sheet {
    background: var(--surface);
    border-radius: 1.1rem 1.1rem 0 0;
    padding: 0 1.1rem calc(1.1rem + env(safe-area-inset-bottom));
    max-height: 92dvh;
    overflow-y: auto;
    box-shadow: 0 -8px 30px rgb(0 0 0 / 0.25);
  }
  /* The header stays at the top while the sheet scrolls, so Close (and Save) are always in reach. */
  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0 -1.1rem;
    padding: 0.5rem 1.1rem 0.25rem;
    background: var(--surface);
  }
  h2 {
    flex: 1;
    font-size: 1.05rem;
    margin: 0;
  }
  .submit {
    height: 2.75rem;
    padding: 0 1.2rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font: inherit;
    font-weight: 600;
  }
  .close {
    width: 3rem;
    height: 3rem;
    margin-right: -0.8rem;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 1.1rem;
  }
  @media (min-width: 40rem) {
    dialog {
      margin: auto;
    }
    .sheet {
      border-radius: 1.1rem;
    }
  }
</style>
