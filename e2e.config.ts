import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { journeyApp } from "./e2e/app.ts";
import { chromeHeadless } from "./e2e/chrome-headless.ts";
import { createModel, isCI } from "./e2e/model.ts";

export default {
  tests: "tests/journeys/**/*.journey.ts",
  targets: [
    {
      name: "web",
      engine: web({ browser: chromeHeadless({ args: isCI() ? ["--no-sandbox"] : [] }) }),
      app: journeyApp,
    },
  ],
  agents: { default: { model: createModel(), maxModelCalls: 15 } },
  retries: 0,
  // Journeys share one dev server and its fixture state, so they run one at a time.
  workers: 1,
  cache: isCI() ? { mode: "read-only", strict: true } : { mode: "read-write" },
} satisfies E2EConfig;
