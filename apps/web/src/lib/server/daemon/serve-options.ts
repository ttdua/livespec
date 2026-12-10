import type { FetchHandler } from "./guard";

/** Seconds a connection may stay silent; Bun's default of 10 would cut slow responses. */
export const IDLE_TIMEOUT_SECONDS = 120;

export function serveOptions(port: number, fetch: FetchHandler) {
  return { hostname: "127.0.0.1", port, fetch, idleTimeout: IDLE_TIMEOUT_SECONDS } as const;
}
