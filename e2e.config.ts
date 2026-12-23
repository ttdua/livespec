import { server, type E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { appIdentity, appOptions } from "./e2e/app.ts";
import { chromeHeadless } from "./e2e/chrome-headless.ts";
import { createModel, isCI } from "./e2e/model.ts";

const browser = () => chromeHeadless({ args: isCI() ? ["--no-sandbox"] : [] });

export default {
  tests: "tests/journeys/**/*.journey.ts",
  services: { journeysApp: server(appOptions("journeys")) },
  targets: [
    {
      name: "journeys",
      ...appIdentity,
      engine: web({ browser: browser(), app: { service: "journeysApp" } }),
    },
  ],
  agents: { default: { model: createModel(), maxModelCalls: 15 } },
  retries: 0,
  // Journeys share one dev server and its fixture state, so they run one at a time.
  workers: 1,
  cache: isCI() ? { mode: "read-only", strict: true } : { mode: "read-write" },
} satisfies E2EConfig;
