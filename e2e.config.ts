import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { chromeHeadless } from "./e2e/chrome-headless.ts";
import { createModel, isCI } from "./e2e/model.ts";

export default {
  tests: "tests/journeys/**/*.journey.ts",
  targets: [
    {
      name: "web",
      engine: web({ browser: chromeHeadless({ args: isCI() ? ["--no-sandbox"] : [] }) }),
      app: {
        url: "http://127.0.0.1:4410",
        command: {
          executable: "bun",
          args: [
            "run",
            "--cwd",
            "apps/web",
            "dev",
            "--host",
            "127.0.0.1",
            "--port",
            "4410",
            "--strictPort",
          ],
          inheritEnv: ["LIVESPEC_DATA_DIR"],
          env: { LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_NOTIFICATIONS_DESKTOP: "0" },
          log: ".e2e/logs/app.log",
          reuseExisting: true,
        },
      },
    },
  ],
  agents: { default: { model: createModel(), maxModelCalls: 15 } },
  retries: 0,
  // Journeys share one dev server and its fixture state, so they run one at a time.
  workers: 1,
  cache: isCI() ? { mode: "read-only", strict: true } : { mode: "read-write" },
} satisfies E2EConfig;
