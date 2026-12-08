import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// Playwright re-evaluates this file per worker; the env var keeps a single data dir.
process.env.LIVESPEC_E2E_DATA ??= mkdtempSync(join(tmpdir(), "livespec-e2e-"));

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.e2e.ts",
  workers: 1,
  webServer: {
    command: "bun run --cwd apps/web dev --host 127.0.0.1 --port 4399 --strictPort",
    url: "http://127.0.0.1:4399/",
    env: { LIVESPEC_DATA_DIR: process.env.LIVESPEC_E2E_DATA },
  },
  projects: [
    {
      name: "dev",
      testIgnore: "binary.e2e.ts",
      use: { baseURL: "http://127.0.0.1:4399" },
    },
    { name: "binary", testMatch: "binary.e2e.ts" },
  ],
});
