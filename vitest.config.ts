import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    // Les tests n'écrivent jamais dans le data/ du dépôt.
    setupFiles: ["./scripts/vitest-setup.ts"],
  },
});
