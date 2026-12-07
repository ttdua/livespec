import type { Entry } from "@livespec/adapter-bun";
import { parsePort } from "#lib/server/port.ts";
import { createShutdown } from "#lib/server/shutdown.ts";

/** Placeholder entry, replaced by `app-daemon`: serves the app on 127.0.0.1. */
const start: Entry = ({ handler, routes }) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: parsePort(process.env.LIVESPEC_PORT),
    routes: {
      ...routes,
      "/_livespec/health": new Response("ok", { headers: { "content-type": "text/plain" } }),
    },
    fetch: handler,
  });
  console.log(`Listening on ${server.url}`);

  const shutdown = createShutdown(server, (code) => process.exit(code));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
};

export default start;
