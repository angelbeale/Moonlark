import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the built site works both at
  // https://angelbeale.github.io/Tiny_Planet/ and at the root of a custom domain.
  base: './',
});
