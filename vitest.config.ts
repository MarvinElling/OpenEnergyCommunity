import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@oec/geo': fileURLToPath(new URL('./packages/geo/src/index.ts', import.meta.url)),
      '@oec/pv': fileURLToPath(new URL('./packages/pv/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'data-pipeline/test/**/*.test.ts'],
  },
});
