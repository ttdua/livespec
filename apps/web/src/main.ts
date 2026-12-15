import type { Entry } from "@livespec/adapter-bun";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import { composeApp } from "#lib/server/composition/compose.ts";
import { McpOriginToken } from "#lib/server/composition/tokens.ts";
import { spawnDetached } from "#lib/server/daemon/browser.ts";
import { runDaemon } from "#lib/server/daemon/daemon.ts";
import { processOutput } from "#lib/server/daemon/output.ts";
import { isAlive, probe } from "#lib/server/daemon/process.ts";
import { serveOptions } from "#lib/server/daemon/serve-options.ts";

/** Entry of the `livespec` binary: runs the daemon with real effects; static `routes` are unused. */
const start: Entry = ({ handler, setOrigin }) => {
  const input = readProcessInput();
  return runDaemon({
    compose: (config) => composeApp(config, { home: input.home, env: input.env, input }),
    loadConfig: () => loadAppConfig(input),
    pid: process.pid,
    handler,
    setOrigin,
    onListening: (app, origin) => app.resolve(McpOriginToken).set(origin),
    serve: (port, fetch) => Bun.serve(serveOptions(port, fetch)),
    spawn: spawnDetached,
    isAlive,
    probe,
    exit: (code) => process.exit(code),
    out: processOutput.out,
    err: processOutput.err,
    onSignal: (signal, cb) => {
      process.on(signal, cb);
    },
  });
};

export default start;
