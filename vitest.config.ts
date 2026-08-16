import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@oec/units': fileURLToPath(
        new URL('./packages/units/src/index.ts', import.meta.url),
      ),
      '@oec/geo': fileURLToPath(new URL('./packages/geo/src/index.ts', import.meta.url)),
      '@oec/pv': fileURLToPath(new URL('./packages/pv/src/index.ts', import.meta.url)),
      '@oec/load': fileURLToPath(
        new URL('./packages/load/src/index.ts', import.meta.url),
      ),
      '@oec/battery': fileURLToPath(
        new URL('./packages/battery/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'data-pipeline/test/**/*.test.ts'],
  },
});
