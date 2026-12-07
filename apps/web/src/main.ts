import type { Entry } from "@livespec/adapter-bun";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import { composeApp } from "#lib/server/composition/compose.ts";
import { spawnDetached } from "#lib/server/daemon/browser.ts";
import { runDaemon } from "#lib/server/daemon/daemon.ts";
import { isAlive, probe } from "#lib/server/daemon/process.ts";

/** Entry of the `livespec` binary: runs the daemon with real effects; static `routes` are unused. */
const start: Entry = ({ handler }) =>
  runDaemon({
    loadConfig: () => loadAppConfig(readProcessInput()),
    pid: process.pid,
    handler,
    serve: (port, fetch) => Bun.serve({ hostname: "127.0.0.1", port, fetch }),
    spawn: spawnDetached,
    isAlive,
    probe,
    exit: (code) => process.exit(code),
    out: console.log,
    err: console.error,
    onSignal: (signal, cb) => process.on(signal, cb),
  });

// Spike (Task 5): proves the composition root bundles; replaced in Task 6.
void composeApp;

export default start;
