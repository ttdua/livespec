import path from "node:path";

/** Group of browser tests: it has its own app service, run directory and report. */
export type Group = "journeys" | "technical";

/** Identity that both targets pin, so cache keys do not depend on the assigned port. */
export const appIdentity = { identity: "http://127.0.0.1:4410/", environment: "test" } as const;

const ROOT = path.resolve(import.meta.dirname, "..");

/**
 * Options of the app service of `group`: the dev server with the dev fixture, on the port the run
 * picks, with its data and log inside the group's run directory. It starts only for a target that
 * names it. It bypasses Vite's lock, which is per project and would refuse the other group's
 * server: each run has its own port and data directory.
 */
export function appOptions(group: Group): {
  executable: string;
  args: (info: { port: number }) => string[];
  env: Record<string, string>;
  log: string;
  autoStart: false;
} {
  const runDir = path.join(".e2e/run", group);
  return {
    executable: "bun",
    args: ({ port }) => [
      "run",
      "--cwd",
      "apps/web",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
      "--bypass-lock",
    ],
    env: {
      LIVESPEC_DATA_DIR: path.join(ROOT, runDir, "data"),
      LIVESPEC_DEV_FIXTURE: "1",
      LIVESPEC_NOTIFICATIONS_DESKTOP: "0",
    },
    log: path.join(runDir, "app.log"),
    autoStart: false,
  };
}
