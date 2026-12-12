import { defined, stubServer, trackTimers } from "../support/helpers.ts";
import type { Timers } from "../../../apps/web/src/lib/server/daemon/timers.ts";
import { describe, expect, test } from "bun:test";
import {
  HEARTBEAT_INTERVAL_MS,
  withStreamHeartbeat,
} from "../../../apps/web/src/lib/server/daemon/stream-heartbeat.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SSE = { "content-type": "text/event-stream" };
const HB = ": heartbeat\n\n";

interface Source {
  stream: ReadableStream<Uint8Array>;
  push: (text: string) => void;
  close: () => void;
  fail: (error: Error) => void;
  cancelled: () => unknown[];
}

function source(): Source {
  const reasons: unknown[] = [];
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start: (c) => void (controller = c),
    cancel: (reason) => void reasons.push(reason),
  });
  return {
    stream,
    push: (text) => controller.enqueue(enc.encode(text)),
    close: () => controller.close(),
    fail: (error) => controller.error(error),
    cancelled: () => reasons,
  };
}

const wrap = (response: Response, intervalMs = 40, timers?: Timers) =>
  withStreamHeartbeat(() => response, { intervalMs, ...(timers === undefined ? {} : { timers }) })(
    new Request("http://x/"),
    stubServer(),
  );

const wrapBody = async (response: Response, intervalMs?: number, timers?: Timers) =>
  defined((await wrap(response, intervalMs, timers)).body, "response body");

/** Reads chunks in the background so each test can observe them over time. */
function collect(body: ReadableStream<Uint8Array>) {
  const chunks: string[] = [];
  const done = (async () => {
    const reader = body.getReader();
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) return "closed";
        chunks.push(dec.decode(r.value));
      }
    } catch {
      return "errored";
    }
  })();
  return { chunks, done };
}

describe("withStreamHeartbeat", () => {
  test("default interval is 15 seconds", () => {
    expect(HEARTBEAT_INTERVAL_MS).toBe(15_000);
  });

  test("writes a heartbeat after the idle interval", async () => {
    const s = source();
    const out = collect(await wrapBody(new Response(s.stream, { headers: SSE })));
    await sleep(100);
    expect(out.chunks.length).toBeGreaterThanOrEqual(1);
    expect(out.chunks.every((c) => c === HB)).toBe(true);
    s.close();
    expect(await out.done).toBe("closed");
  });

  test("a chunk restarts the timer", async () => {
    const s = source();
    const out = collect(await wrapBody(new Response(s.stream, { headers: SSE }), 400));
    await sleep(200);
    s.push("data: 1\n\n");
    await sleep(200);
    expect(out.chunks).toEqual(["data: 1\n\n"]);
    await sleep(400);
    expect(out.chunks).toEqual(["data: 1\n\n", HB]);
    s.close();
    await out.done;
  });

  test("chunk bytes and order are unchanged", async () => {
    const bytes = [new Uint8Array([0, 255, 10]), new Uint8Array([1, 2]), new Uint8Array([])];
    const chunks = new ReadableStream<Uint8Array>({
      start(c) {
        for (const b of bytes) c.enqueue(b);
        c.close();
      },
    });
    const body = await wrapBody(new Response(chunks, { headers: SSE }), 10_000);
    const seen: Uint8Array[] = [];
    for await (const chunk of body) seen.push(chunk);
    expect(seen).toEqual(bytes);
    expect(seen[0]).toBe(defined(bytes[0]));
  });

  test("keeps status and headers", async () => {
    const res = await wrap(
      new Response("", { status: 201, statusText: "Made", headers: { ...SSE, "x-a": "b" } }),
    );
    expect([res.status, res.statusText, res.headers.get("x-a")]).toEqual([201, "Made", "b"]);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
  });

  test("non-stream response is returned as is", async () => {
    const original = new Response("plain", { headers: { "content-type": "text/plain" } });
    const res = await wrap(original, 10);
    expect(res).toBe(original);
    await sleep(40);
    expect(await res.text()).toBe("plain");
  });

  test("response without a body is returned as is", async () => {
    const original = new Response(null, { status: 204, headers: SSE });
    expect(await wrap(original)).toBe(original);
  });

  test("no heartbeat after the source closes", async () => {
    const s = source();
    const out = collect(await wrapBody(new Response(s.stream, { headers: SSE }), 30));
    s.close();
    expect(await out.done).toBe("closed");
    const count = out.chunks.length;
    await sleep(100);
    expect(out.chunks.length).toBe(count);
  });

  test("source error surfaces and stops heartbeats", async () => {
    const s = source();
    const out = collect(await wrapBody(new Response(s.stream, { headers: SSE }), 30));
    s.fail(new Error("boom"));
    expect(await out.done).toBe("errored");
    const count = out.chunks.length;
    await sleep(100);
    expect(out.chunks.length).toBe(count);
  });

  test("cancel reaches the source and stops heartbeats", async () => {
    const s = source();
    const body = await wrapBody(new Response(s.stream, { headers: SSE }), 30);
    const reader = body.getReader();
    expect((await reader.read()).value).toEqual(enc.encode(HB));
    const pendingRead = reader.read();
    await reader.cancel("gone");
    expect((await pendingRead).done).toBe(true);
    expect(s.cancelled()).toEqual(["gone"]);
  });

  test("cancel during an idle wait leaves no pending timer", async () => {
    const timers = trackTimers();
    const s = source();
    const body = await wrapBody(new Response(s.stream, { headers: SSE }), 10_000, timers);
    const reader = body.getReader();
    const pendingRead = reader.read();
    await sleep(20);
    expect(timers.live.size).toBe(1);
    await reader.cancel();
    await pendingRead;
    expect(timers.live.size).toBe(0);
  });
});
