import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Für GitHub Pages unter einem Unterpfad; bei eigener Domain auf '/' setzen.
  base: './',
  resolve: {
    alias: {
      '@oec/geo': fileURLToPath(
        new URL('../../packages/geo/src/index.ts', import.meta.url),
      ),
    },
  },
  build: {
    target: 'es2023',
    // Keine Inline-Skripte im Produktivbau — sonst erzwingt man 'unsafe-inline'
    // durch die Hintertür und die CSP wäre wertlos.
    assetsInlineLimit: 0,
  },
});
