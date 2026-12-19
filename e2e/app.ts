import type { TargetApp } from "e2e";

/**
 * App under test for the journeys.
 *
 * Port `0` makes e2e Army pick a free loopback port per run, so worktrees can run journeys at the
 * same time. `identity` pins the recorded origin (with its trailing slash) so cache keys stay
 * valid whatever port is assigned. `reuseExisting` is refused together with port `0`.
 */
export const journeyApp = {
  url: "http://127.0.0.1:0",
  identity: "http://127.0.0.1:4410/",
  environment: "test",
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
      "{port}",
      "--strictPort",
    ],
    inheritEnv: ["LIVESPEC_DATA_DIR"],
    env: { LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_NOTIFICATIONS_DESKTOP: "0" },
    log: ".e2e/logs/app.log",
  },
} satisfies TargetApp;
