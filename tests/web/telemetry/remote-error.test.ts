import { expect, setDefaultTimeout, test } from "bun:test";
import { recordAt } from "../support/helpers.ts";
import { itemsOf, startFakeIngest, traceOf } from "../../support/fake-ingest.ts";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";

setDefaultTimeout(60_000);

const TRACE_ID = "0123456789abcdef0123456789abcdef";
const PARENT_SPAN = "0123456789abcdef";

const tagsOf = (payload: Record<string, unknown>) => recordAt(payload, "tags");

/**
 * A `command` is called with `POST` and JSON `{ "payload": "" }` (empty payload = no argument), and
 * a same-origin `Origin` header (kit rejects cross-site non-GET remote calls). Kit only emits an
 * endpoint for `.remote` files in the server graph, which is why `hooks.server.ts` imports
 * `telemetry.remote.ts`.
 */
test("remote error and request span reach the ingest with the caller's trace", async () => {
  const ingest = await startFakeIngest();
  const server = await launchServer({ LIVESPEC_TELEMETRY_DSN: ingest.dsn });
  try {
    const { base } = server;
    const response = await fetch(
      remoteUrl(base, "src/routes/telemetry.remote.ts", "raiseTestError"),
      {
        method: "POST",
        headers: {
          origin: new URL(base).origin,
          "content-type": "application/json",
          "sentry-trace": `${TRACE_ID}-${PARENT_SPAN}-1`,
        },
        body: JSON.stringify({ payload: "" }),
      },
    );
    // Kit answers a failed remote call with 200 and an error body.
    expect(await response.json()).toEqual({
      type: "error",
      error: { status: 500, message: "Internal Error" },
    });

    await server.stop();

    const items = itemsOf(ingest.envelopes());
    const error = items.find((i) => i.type === "event");
    const transaction = items.find(
      (i) => i.type === "transaction" && traceOf(i.payload).op === "http.server",
    );
    expect(
      error,
      `items: ${items.map((i) => i.type).join(",")}\n${server.out.stderr}`,
    ).toBeDefined();
    expect(transaction).toBeDefined();
    expect(traceOf(error?.payload ?? {}).trace_id).toBe(TRACE_ID);
    expect(traceOf(transaction?.payload ?? {}).trace_id).toBe(TRACE_ID);
    expect(tagsOf(error?.payload ?? {}).service).toBe("daemon");
    expect(tagsOf(transaction?.payload ?? {}).service).toBe("daemon");
  } finally {
    await server.dispose();
    await ingest.stop();
  }
});
