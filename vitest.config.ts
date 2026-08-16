import { defineConfig } from 'vitest/config';

/**
 * Die Arbeitsbereichspakete werden über die pnpm-Verknüpfungen in node_modules aufgelöst,
 * nicht über Aliase. Damit berührt ein neues Paket nur eigene Dateien und das Lockfile —
 * wichtig, wenn mehrere Zweige parallel Pakete hinzufügen.
 */
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'data-pipeline/test/**/*.test.ts'],
  },
});
