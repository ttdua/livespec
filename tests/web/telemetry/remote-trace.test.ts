import { expect, setDefaultTimeout, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@livespec/contracts";
import { arrayAt, bodyOf, jsonRecord, numberAt, parseRecord } from "../support/helpers.ts";
import { type Item, itemsOf, startFakeIngest, traceOf } from "../../support/fake-ingest.ts";
import { launchServer, remoteUrl, waitFor } from "../../support/web-binary.ts";

setDefaultTimeout(60_000);

const PROJECTS = "src/lib/features/projects/remote/projects.remote.ts";
const TELEMETRY = "src/routes/telemetry.remote.ts";
const SKILLS = "src/lib/features/settings/remote/skills.remote.ts";
const ATTENTION = "src/lib/features/shell/remote/attention.remote.ts";
/** Distinctive argument values that must never reach a span or a log line. */
const PROJECT = "project-arg-7c1e";
const BAD_ARGUMENT = 987654321;

/** The stream spans of the trace of `root`: sub-spans of the root, or transactions sent later. */
function streamSpansOf(root: Item, items: Item[]) {
  const trace = traceOf(root.payload);
  return [
    ...spansOf(root.payload)
      .filter((s) => s.op === "http.server.stream")
      .map((s) => ({ ...s, trace_id: trace.trace_id })),
    ...transactions(items)
      .filter((i) => traceOf(i.payload).op === "http.server.stream")
      .map((i) => ({
        ...traceOf(i.payload),
        description: String(i.payload.transaction),
        timestamp: i.payload.timestamp,
      })),
  ].filter((s) => s.trace_id === trace.trace_id);
}

type Span = Readonly<Record<string, unknown>>;
const spansOf = (payload: Record<string, unknown>): Span[] =>
  arrayAt(payload, "spans").filter(isRecord);
const transactions = (items: Item[]) => items.filter((i) => i.type === "transaction");
/**
 * What the remote layer recorded: every transaction without its sub-spans, plus the sub-spans of
 * the request and remote layers (`http.server*`). Domain spans (`requests.*`) are left out.
 */
const remoteLayerOf = (items: Item[]): string =>
  transactions(items)
    .flatMap((i) => [
      { ...i.payload, spans: undefined },
      ...spansOf(i.payload).filter((s) => String(s.op).startsWith("http.server")),
    ])
    .map((record) => JSON.stringify(record))
    .join("\n");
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

    const projectsUrl = remoteUrl(base, PROJECTS, "getProjects");
    const projects = await fetch(projectsUrl);
    expect((await jsonRecord(projects)).type).toBe("result");

    const failing = await fetch(remoteUrl(base, TELEMETRY, "raiseTestError"), {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ payload: "" }),
    });
    expect((await jsonRecord(failing)).type).toBe("error");

    // The stream outlives its request span: the root transaction is sent before the stream ends.
    const live = remoteUrl(base, ATTENTION, "waitingForYou", [PROJECT]);
    const client = new AbortController();
    const stream = await fetch(live, {
      headers: { accept: "text/event-stream" },
      signal: client.signal,
    });
    const reader = bodyOf(stream).getReader();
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
    const projectsRoot = requestTransaction(items, `GET ${projectsUrl.pathname}`);
    expect(projectsRoot, `transactions: ${names.join(", ")}`).toBeDefined();
    const projectsSpan = spansOf(projectsRoot?.payload ?? {}).find(
      (s) => s.description === `remote:${PROJECTS}/getProjects`,
    );
    expect(projectsSpan).toMatchObject({
      op: "http.server.remote",
      status: "ok",
      parent_span_id: traceOf(projectsRoot?.payload ?? {}).span_id,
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
    const streamSpans = streamSpansOf(liveRoot, items);
    expect(streamSpans, `transactions: ${names.join(", ")}`).toHaveLength(1);
    const [streamSpan] = streamSpans;
    expect(streamSpan).toMatchObject({
      description: streamName,
      op: "http.server.stream",
      status: "ok",
      parent_span_id: rootTrace.span_id,
    });
    // Ended on close, not with the request span (both timestamps from the server's clock).
    const streamEnd = numberAt(streamSpan, "timestamp");
    expect(streamEnd - Number(liveRoot.payload.timestamp)).toBeGreaterThanOrEqual(
      (HOLD_MS * 0.8) / 1000,
    );

    // Arguments never reach the ingest as the encoded payload. The remote layer never records the
    // argument ("Remote call spans" / "Argument never recorded", observability), but a domain span
    // `requests.<name>` carries the project id by design ("Requests are stored and traced").
    const raw = envelopes.map((e) => e.raw).join("\n");
    expect(remoteLayerOf(items)).not.toContain(PROJECT);
    const logItems = items.filter((i) => i.type === "log").map((i) => JSON.stringify(i.payload));
    expect(logItems.join("\n")).not.toContain(PROJECT);
    expect(raw).not.toContain(live.searchParams.get("payload") ?? "<none>");
    expect(raw).not.toContain(String(BAD_ARGUMENT));

    // An invalid argument leaves one debug line naming the call, without the value; no error event.
    const lines = log
      .trim()
      .split("\n")
      .map((line) => parseRecord(line));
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

/** The `watchItems` argument for `[{ kind: "unknown", id: "a" }]`; the binary registers no dialog kind. */
const WATCH_ARGS = [
  { slot: 1, gen: 2, refs: 3 },
  "t/0",
  1,
  [4],
  { kind: 5, id: 6 },
  "unknown",
  "a",
];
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
    const body = await jsonRecord(got);
    if (typeof body.data !== "string") throw new Error("expected a remote result");
    expect(body.type).toBe("result");
    // Kit wraps the value; the unknown kind resolves to `null` (devalue slot 1 of the result).
    expect(arrayAt({ v: JSON.parse(body.data) }, "v")[1]).toBeNull();

    const watchUrl = remoteUrl(server.base, ITEM, "watchItems", WATCH_ARGS);
    const client = new AbortController();
    const stream = await fetch(watchUrl, {
      headers: { accept: "text/event-stream" },
      signal: client.signal,
    });
    const reader = bodyOf(stream).getReader();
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

    const streamSpans = streamSpansOf(watchRoot, items);
    expect(streamSpans, names.join(", ")).toHaveLength(1);
    expect(streamSpans[0]).toMatchObject({
      description: `remote:${ITEM}/watchItems`,
      op: "http.server.stream",
      status: "ok",
    });
    const end = numberAt(streamSpans[0], "timestamp");
    expect(end - Number(watchRoot.payload.timestamp)).toBeGreaterThanOrEqual(
      (HOLD_MS * 0.8) / 1000,
    );
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});

const USAGE = "src/lib/features/usage/remote/usage.remote.ts";

test("usage calls are traced under their function name", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({ LIVESPEC_TELEMETRY_DSN: ingest.dsn });
  try {
    const url = remoteUrl(server.base, USAGE, "getUsageCosts", [
      { window: 1, timeZone: 2, groupBy: 3 },
      "7d",
      "UTC",
      "day",
    ]);
    expect((await jsonRecord(await fetch(url))).type).toBe("result");
    await server.stop();

    const items = itemsOf(ingest.envelopes());
    const names = transactions(items).map((i) => i.payload.transaction);
    expect(remoteSpan(items, url, `remote:${USAGE}/getUsageCosts`), names.join(", ")).toMatchObject(
      { op: "http.server.remote", status: "ok" },
    );
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});

const APP_CONFIG = "src/lib/features/settings/remote/app-config.remote.ts";
const SUBMITTED_DSN = "https://dsn-secret-5d2f@errors.example/9";

test("saving the app config traces the call but records no DSN", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({
    LIVESPEC_TELEMETRY_DSN: ingest.dsn,
    LIVESPEC_LOG_LEVEL: "debug",
  });
  try {
    const url = remoteUrl(server.base, APP_CONFIG, "saveAppConfig");
    // A `form` is posted as form data whose field names end with `/<form id>` (`<hash>/<name>`).
    const formId = url.pathname.replace("/_app/remote/", "");
    const body = new FormData();
    body.set(`_dsn/${formId}`, SUBMITTED_DSN);
    const saved = await fetch(url, {
      method: "POST",
      headers: { origin: new URL(server.base).origin },
      body,
    });
    // The ingest DSN makes `_dsn` read-only (set by environment), so the save is refused on that
    // field: the submitted value still reaches the handler, which is what the checks below need.
    const answer = await saved.text();
    expect(answer).toContain('"type":"result"');
    expect(answer).not.toContain("dsn-secret-5d2f");
    await server.stop();

    const items = itemsOf(ingest.envelopes());
    const names = transactions(items).map((i) => i.payload.transaction);
    const root = requestTransaction(items, `POST ${url.pathname}`);
    expect(root, names.join(", ")).toBeDefined();
    const span = spansOf(root?.payload ?? {}).find(
      (s) => s.description === `remote:${APP_CONFIG}/saveAppConfig`,
    );
    expect(span).toMatchObject({ op: "http.server.remote", status: "ok" });

    // No span, event or log line may hold the submitted value.
    const raw = ingest
      .envelopes()
      .map((e) => e.raw)
      .join("\n");
    expect(raw).not.toContain(SUBMITTED_DSN);
    expect(raw).not.toContain("dsn-secret-5d2f");
    const log = await readFile(join(server.data, "logs", "livespec.log"), "utf8");
    expect(log).not.toContain("dsn-secret-5d2f");
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});

test("the skill library query is traced under its function name", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({ LIVESPEC_TELEMETRY_DSN: ingest.dsn });
  try {
    const url = remoteUrl(server.base, SKILLS, "getSkillLibrary");
    expect((await jsonRecord(await fetch(url))).type).toBe("result");
    await server.stop();

    const items = itemsOf(ingest.envelopes());
    const names = transactions(items).map((i) => i.payload.transaction);
    expect(
      remoteSpan(items, url, `remote:${SKILLS}/getSkillLibrary`),
      names.join(", "),
    ).toMatchObject({ op: "http.server.remote", status: "ok" });
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});
