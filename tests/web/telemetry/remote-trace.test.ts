import { expect, setDefaultTimeout, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Item, itemsOf, startFakeIngest, traceOf } from "../../support/fake-ingest.ts";
import { launchServer, remoteUrl, waitFor } from "../../support/web-binary.ts";

setDefaultTimeout(60_000);

const GREETING = "src/routes/greeting.remote.ts";
const TELEMETRY = "src/routes/telemetry.remote.ts";
const ATTENTION = "src/lib/features/shell/remote/attention.remote.ts";
/** Distinctive argument values that must never reach a span or a log line. */
const PROJECT = "project-arg-7c1e";
const BAD_ARGUMENT = 987654321;

type Span = { description?: string; op?: string; status?: string; parent_span_id?: string };
const spansOf = (payload: Record<string, unknown>) => (payload.spans ?? []) as Span[];
const transactions = (items: Item[]) => items.filter((i) => i.type === "transaction");
const requestTransaction = (items: Item[], name: string) =>
  transactions(items).find((i) => i.payload.transaction === name);

/**
 * Drives the compiled server with telemetry on: a query, a failing command and a live query, then
 * reads what the fake ingest received. Every remote request runs under its `http.server` request
 * span; the call gets a `remote:<file>/<name>` child, a live stream body one more span that ends
 * when the client closes the stream.
 */
test("remote calls and live streams reach the ingest under their function names", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({
    LIVESPEC_TELEMETRY_DSN: ingest.dsn,
    LIVESPEC_LOG_LEVEL: "debug",
  });
  try {
    const { base } = server;
    const origin = new URL(base).origin;

    const greetingUrl = remoteUrl(base, GREETING, "getGreeting");
    const greeting = await fetch(greetingUrl);
    expect((await greeting.json()).type).toBe("result");

    const failing = await fetch(remoteUrl(base, TELEMETRY, "raiseTestError"), {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ payload: "" }),
    });
    expect((await failing.json()).type).toBe("error");

    // The stream outlives its request span: the root transaction is sent before the stream ends.
    const live = remoteUrl(base, ATTENTION, "waitingForYou", [PROJECT]);
    const client = new AbortController();
    const stream = await fetch(live, {
      headers: { accept: "text/event-stream" },
      signal: client.signal,
    });
    const reader = (stream.body as ReadableStream<Uint8Array>).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toStartWith("data: ");
    const liveRequest = `GET ${live.pathname}`;
    const liveRoot = await waitFor(
      () => requestTransaction(itemsOf(ingest.envelopes()), liveRequest),
      "the live request transaction",
    );
    const HOLD_MS = 1_000;
    await Bun.sleep(HOLD_MS);
    client.abort();
    await reader.read().catch(() => undefined);
    await Bun.sleep(200);

    // After the live stream, so its request transaction is the only one for that path so far.
    const invalid = await fetch(remoteUrl(base, ATTENTION, "waitingForYou", [BAD_ARGUMENT]), {
      headers: { accept: "text/event-stream" },
    });
    expect(await invalid.text()).toContain('"status":400');

    await server.stop();
    // Read after exit so the log is flushed; the data dir lives until `dispose`.
    const log = await readFile(join(server.data, "logs", "livespec.log"), "utf8");
    const envelopes = ingest.envelopes();
    const items = itemsOf(envelopes);
    const names = transactions(items).map((i) => i.payload.transaction);

    // A remote call is named by its function, under the request span, with no argument.
    const greetingRoot = requestTransaction(items, `GET ${greetingUrl.pathname}`);
    expect(greetingRoot, `transactions: ${names.join(", ")}`).toBeDefined();
    const greetingSpan = spansOf(greetingRoot?.payload ?? {}).find(
      (s) => s.description === `remote:${GREETING}/getGreeting`,
    );
    expect(greetingSpan).toMatchObject({
      op: "http.server.remote",
      status: "ok",
      parent_span_id: traceOf(greetingRoot?.payload ?? {}).span_id,
    });

    // A failing call records an error status on its remote span.
    const failingRoot = transactions(items).find((i) =>
      String(i.payload.transaction).endsWith("/raiseTestError"),
    );
    const failingSpan = spansOf(failingRoot?.payload ?? {}).find(
      (s) => s.description === `remote:${TELEMETRY}/raiseTestError`,
    );
    expect(failingSpan?.status).toBe("internal_error");

    // The stream span reaches the ingest after its request span was sent, in the same trace.
    const rootTrace = traceOf(liveRoot.payload);
    const streamName = `remote:${ATTENTION}/waitingForYou`;
    const streamSpans = [
      ...spansOf(liveRoot.payload)
        .filter((s) => s.op === "http.server.stream")
        .map((s) => ({ ...s, trace_id: rootTrace.trace_id })),
      ...transactions(items)
        .filter((i) => traceOf(i.payload).op === "http.server.stream")
        .map((i) => ({
          ...traceOf(i.payload),
          description: String(i.payload.transaction),
          timestamp: i.payload.timestamp,
        })),
    ].filter((s) => s.trace_id === rootTrace.trace_id);
    expect(streamSpans, `transactions: ${names.join(", ")}`).toHaveLength(1);
    const [streamSpan] = streamSpans;
    expect(streamSpan).toMatchObject({
      description: streamName,
      op: "http.server.stream",
      status: "ok",
      parent_span_id: rootTrace.span_id,
    });
    // Ended on close, not with the request span (both timestamps from the server's clock).
    const streamEnd = Number((streamSpan as { timestamp?: unknown }).timestamp);
    expect(streamEnd - Number(liveRoot.payload.timestamp)).toBeGreaterThanOrEqual(
      (HOLD_MS * 0.8) / 1000,
    );

    // Arguments never reach the ingest, in clear or as the encoded payload.
    const raw = envelopes.map((e) => e.raw).join("\n");
    expect(raw).not.toContain(PROJECT);
    expect(raw).not.toContain(live.searchParams.get("payload") ?? "<none>");
    expect(raw).not.toContain(String(BAD_ARGUMENT));

    // An invalid argument leaves one debug line naming the call, without the value; no error event.
    const lines = log
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const validation = lines.filter((l) => l.msg === "remote validation failed");
    expect(validation).toHaveLength(1);
    expect(validation[0]).toMatchObject({ level: "debug", call: `${ATTENTION}/waitingForYou` });
    expect(log).not.toContain(String(BAD_ARGUMENT));
    const errors = items.filter((i) => i.type === "event");
    expect(errors.map((e) => traceOf(e.payload).trace_id)).toEqual([
      traceOf(failingRoot?.payload ?? {}).trace_id,
    ]);
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});

/** `[{ kind: "unknown", id: "a" }]` as devalue; the binary registers no dialog kind. */
const UNKNOWN_REF = { kind: 2, id: 3 };
const ITEM = "src/lib/features/dialogs/remote/item.remote.ts";

/** The `remote:<file>/<name>` span of the request transaction for `url`, wherever it was sent. */
const remoteSpan = (items: Item[], url: URL, name: string) =>
  spansOf(requestTransaction(items, `GET ${url.pathname}`)?.payload ?? {}).find(
    (s) => s.description === name,
  );

test("dialog calls getItem and watchItems are traced under their function names", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({ LIVESPEC_TELEMETRY_DSN: ingest.dsn });
  try {
    const getUrl = remoteUrl(server.base, ITEM, "getItem", [{ kind: 1, id: 2 }, "unknown", "a"]);
    const got = await fetch(getUrl);
    const body = (await got.json()) as { type: string; data: string };
    expect(body.type).toBe("result");
    // Kit wraps the value; the unknown kind resolves to `null` (devalue slot 1 of the result).
    expect((JSON.parse(body.data) as unknown[])[1]).toBeNull();

    const watchUrl = remoteUrl(server.base, ITEM, "watchItems", [[1], UNKNOWN_REF, "unknown", "a"]);
    const client = new AbortController();
    const stream = await fetch(watchUrl, {
      headers: { accept: "text/event-stream" },
      signal: client.signal,
    });
    const reader = (stream.body as ReadableStream<Uint8Array>).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toStartWith("data: ");
    const watchRoot = await waitFor(
      () => requestTransaction(itemsOf(ingest.envelopes()), `GET ${watchUrl.pathname}`),
      "the watchItems request transaction",
    );
    const HOLD_MS = 1_000;
    await Bun.sleep(HOLD_MS);
    client.abort();
    await reader.read().catch(() => undefined);
    await Bun.sleep(200);
    await server.stop();

    const items = itemsOf(ingest.envelopes());
    const names = transactions(items).map((i) => i.payload.transaction);
    expect(remoteSpan(items, getUrl, `remote:${ITEM}/getItem`), names.join(", ")).toMatchObject({
      op: "http.server.remote",
      status: "ok",
    });

    const rootTrace = traceOf(watchRoot.payload);
    const streamSpans = [
      ...spansOf(watchRoot.payload)
        .filter((s) => s.op === "http.server.stream")
        .map((s) => ({ ...s, trace_id: rootTrace.trace_id })),
      ...transactions(items)
        .filter((i) => traceOf(i.payload).op === "http.server.stream")
        .map((i) => ({
          ...traceOf(i.payload),
          description: String(i.payload.transaction),
          timestamp: i.payload.timestamp,
        })),
    ].filter((s) => s.trace_id === rootTrace.trace_id);
    expect(streamSpans, names.join(", ")).toHaveLength(1);
    expect(streamSpans[0]).toMatchObject({
      description: `remote:${ITEM}/watchItems`,
      op: "http.server.stream",
      status: "ok",
    });
    const end = Number((streamSpans[0] as { timestamp?: unknown }).timestamp);
    expect(end - Number(watchRoot.payload.timestamp)).toBeGreaterThanOrEqual(
      (HOLD_MS * 0.8) / 1000,
    );
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});
