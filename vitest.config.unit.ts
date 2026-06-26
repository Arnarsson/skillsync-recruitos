/// <reference types="vitest" />
import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Minimal vitest config for pure, node-environment unit tests (no React /
 * jsdom / testing-library). Used by `pnpm test:import`. The main
 * vitest.config.ts targets the jsdom component/api tests.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/services/leadImport.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
