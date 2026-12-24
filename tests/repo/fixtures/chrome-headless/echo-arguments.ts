#!/usr/bin/env bun
/**
 * Stands in for chrome-headless-shell: answers the DevTools version request on the port it is
 * given, with an endpoint that repeats every argument it was started with as an `arg` parameter.
 */
const args = process.argv.slice(2);
const PORT = "--remote-debugging-port=";
const port = Number(args.find((arg) => arg.startsWith(PORT))?.slice(PORT.length));
const query = new URLSearchParams(args.map((arg) => ["arg", arg]));

Bun.serve({
  hostname: "127.0.0.1",
  port,
  fetch: () =>
    Response.json({ webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser?${query}` }),
});
