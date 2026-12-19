import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { defineConfig } from "@playwright/test";
import { e2ePort } from "./tests/e2e/support/port.ts";

// Playwright re-evaluates this file per worker; the env var keeps a single data dir.
process.env.LIVESPEC_E2E_DATA ??= mkdtempSync(join(tmpdir(), "livespec-e2e-"));

// One browser for both runners: the Chrome headless shell also used by `e2e.config.ts`.
const executablePath = process.env.CHROME_HEADLESS_SHELL_PATH?.trim();
if (executablePath === undefined || executablePath === "") {
  throw new Error(
    "CHROME_HEADLESS_SHELL_PATH is not set; point it at the chrome-headless-shell binary (Chrome for Testing)",
  );
}
const launchOptions = { executablePath };

const port = e2ePort();
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.e2e.ts",
  workers: 1,
  webServer: {
    command: `bun run --cwd apps/web dev --host 127.0.0.1 --port ${port} --strictPort`,
    url: `${baseURL}/`,
    env: {
      LIVESPEC_DATA_DIR: process.env.LIVESPEC_E2E_DATA,
      LIVESPEC_DEV_FIXTURE: "1",
      LIVESPEC_NOTIFICATIONS_DESKTOP: "0",
    },
  },
  projects: [
    {
      name: "dev",
      testIgnore: "binary.e2e.ts",
      use: { baseURL, launchOptions },
    },
    { name: "binary", testMatch: "binary.e2e.ts", use: { launchOptions } },
  ],
});
