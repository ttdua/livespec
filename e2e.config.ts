import { server, type E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { appIdentity, appOptions } from "./e2e/app.ts";
import { chromeHeadless } from "./e2e/chrome-headless.ts";
import { createModel, isCI } from "./e2e/model.ts";

const browser = () => chromeHeadless({ args: isCI() ? ["--no-sandbox"] : [] });

export default {
  services: {
    journeysApp: server(appOptions("journeys")),
    technicalApp: server(appOptions("technical")),
  },
  targets: [
    {
      name: "journeys",
      tests: "tests/journeys/**/*.journey.ts",
      ...appIdentity,
      engine: web({ browser: browser(), app: { service: "journeysApp" } }),
    },
    {
      name: "technical",
      tests: "tests/e2e/**/*.check.ts",
      ...appIdentity,
      engine: web({ browser: browser(), app: { service: "technicalApp" } }),
    },
  ],
  agents: { default: { model: createModel(), maxModelCalls: 15 } },
  retries: 0,
  // The tests of a target share one dev server and its fixture state, so they run one at a time.
  workers: 1,
  cache: isCI() ? { mode: "read-only", strict: true } : { mode: "read-write" },
} satisfies E2EConfig;
