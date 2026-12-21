import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In the built game, start fetching the placements (public/placements.bin, written by
// scripts/bake.mjs; see src/baked.js) with the page itself, not once the game's code has loaded.
// (A script, not a preload link: Safari fetched a preloaded file a second time.)
const preloadPlacements = {
  name: 'preload-placements',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'script', children: "if (!/[?&]fresh\\b/.test(location.search)) window.placementsFetch = fetch('./placements.bin');", injectTo: 'head-prepend' }],
};

export default defineConfig({
  plugins: [react(), preloadPlacements],
  // Relative asset paths, so the built site works both at
  // a GitHub Pages project path and at the root of a custom domain.
  base: './',
  // (src/baked.js waits for the placements at the top level of its module.)
  build: { target: 'es2022' },
});
