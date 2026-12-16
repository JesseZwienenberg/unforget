<script lang="ts">
  import { itemTap } from '../lib/tap';
  import type { CodeTile } from '../lib/views';

  // One code on the Info tab: what it is for, small, and the code itself, large. A tap opens it
  // very large, two quick taps star it, like any row.
  let { tile }: { tile: CodeTile } = $props();
  const tap = itemTap(() => tile.item);
</script>

<li class:wide={tile.wide} class:starred={tile.item.starred}>
  <button type="button" onclick={tap}>
    <span class="name">{#if tile.item.private}<span class="lock" role="img" aria-label="Private"></span>{/if}{tile.name}</span>
    <span class="code" style:--n={tile.code.length}>{tile.code}</span>
  </button>
</li>

<style>
  li {
    /* the code's size follows the width of its tile */
    container-type: inline-size;
    border: 1px solid var(--panel-line);
    border-radius: 1.3rem;
    background: var(--panel);
  }
  .wide {
    grid-column: 1 / -1;
  }
  .starred {
    background: linear-gradient(var(--star-bg), var(--star-bg)), var(--panel);
  }
  button {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 0.35rem;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    min-height: 5.2rem;
    padding: 0.77rem 0.85rem 0.7rem 1rem;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  .name {
    font-size: 0.86rem;
    line-height: 1.3;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .code {
    /* as large as fits on one line, but never too small to read: then it takes a second line */
    font-size: clamp(1.1rem, (100cqi - 1.95rem) / (var(--n) * 0.7), 1.7rem);
    line-height: 1.1;
    font-weight: 650;
    letter-spacing: 0.05em;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .lock {
    display: inline-block;
    width: 0.85em;
    height: 0.85em;
    margin-right: 0.35em;
    vertical-align: -0.06em;
    background: currentColor;
    opacity: 0.7;
    mask: var(--lock) center / contain no-repeat;
  }
</style>
