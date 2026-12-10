import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  IDLE_TIMEOUT_SECONDS,
  serveOptions,
} from "../../../apps/web/src/lib/server/daemon/serve-options.ts";
import { withStreamHeartbeat } from "../../../apps/web/src/lib/server/daemon/stream-heartbeat.ts";

setDefaultTimeout(30_000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servers: Bun.Server<undefined>[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop(true);
});

describe("serveOptions", () => {
  test("binds loopback with a 120 second idle timeout", () => {
    const fetch = () => new Response("ok");
    expect(IDLE_TIMEOUT_SECONDS).toBe(120);
    expect(serveOptions(4317, fetch)).toEqual({
      hostname: "127.0.0.1",
      port: 4317,
      fetch,
      idleTimeout: 120,
    });
  });

  test("a 12 second non-stream response is not cut at Bun's 10 second default", async () => {
    const server = Bun.serve(
      serveOptions(0, async () => {
        await sleep(12_000);
        return new Response("slow");
      }),
    );
    servers.push(server);
    const res = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(await res.text()).toBe("slow");
  });

  test("a client abort aborts request.signal through the heartbeat wrapper", async () => {
    const real = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const live = new Set<unknown>();
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      const id = real(() => (live.delete(id), fn()), ms);
      if (ms === 60_000) live.add(id);
      return id;
    }) as unknown as typeof setTimeout;
    globalThis.clearTimeout = ((id: never) => (live.delete(id), realClear(id))) as never;
    try {
      let signal: AbortSignal | undefined;
      const aborted = Promise.withResolvers<void>();
      const handler = withStreamHeartbeat(
        (request) => {
          signal = request.signal;
          request.signal.addEventListener("abort", () => aborted.resolve());
          const body = new ReadableStream<Uint8Array>({
            start: (c) => c.enqueue(new TextEncoder().encode("data: hi\n\n")),
          });
          return new Response(body, { headers: { "content-type": "text/event-stream" } });
        },
        { intervalMs: 60_000 },
      );
      const server = Bun.serve(serveOptions(0, handler));
      servers.push(server);
      const controller = new AbortController();
      const res = await fetch(`http://127.0.0.1:${server.port}/`, { signal: controller.signal });
      const reader = res.body!.getReader();
      expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: hi\n\n");
      await sleep(50);
      expect(signal?.aborted).toBe(false);
      expect(live.size).toBe(1);
      controller.abort();
      await Promise.race([aborted.promise, sleep(5_000)]);
      expect(signal?.aborted).toBe(true);
      await sleep(50);
      expect(live.size).toBe(0);
    } finally {
      globalThis.setTimeout = real;
      globalThis.clearTimeout = realClear;
    }
  });
});
