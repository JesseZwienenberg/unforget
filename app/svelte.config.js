import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// discloseVersion: false drops Svelte's "which version runs here" marker from the bundle,
// a few bytes of the 80 KB budget that nothing in the app uses.
export default { preprocess: vitePreprocess(), compilerOptions: { discloseVersion: false } };
