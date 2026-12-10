import type { Entry } from "@livespec/adapter-bun";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import { composeApp } from "#lib/server/composition/compose.ts";
import { spawnDetached } from "#lib/server/daemon/browser.ts";
import { runDaemon } from "#lib/server/daemon/daemon.ts";
import { isAlive, probe } from "#lib/server/daemon/process.ts";
import { serveOptions } from "#lib/server/daemon/serve-options.ts";

/** Entry of the `livespec` binary: runs the daemon with real effects; static `routes` are unused. */
const start: Entry = ({ handler, setOrigin }) => {
  const input = readProcessInput();
  return runDaemon({
    compose: (config) => composeApp(config, { home: input.home, env: input.env }),
    loadConfig: () => loadAppConfig(input),
    pid: process.pid,
    handler,
    setOrigin,
    serve: (port, fetch) => Bun.serve(serveOptions(port, fetch)),
    spawn: spawnDetached,
    isAlive,
    probe,
    exit: (code) => process.exit(code),
    out: console.log,
    err: console.error,
    onSignal: (signal, cb) => process.on(signal, cb),
  });
};

export default start;
