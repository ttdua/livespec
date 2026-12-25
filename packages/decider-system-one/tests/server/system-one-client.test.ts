import { describe, expect, test } from "bun:test";
import { idOf, type EffortDecisionRequest, type Logger } from "@livespec/contracts";
import type { DeciderEntry } from "../../src/domain/entry.ts";
import {
  createSystemOneDecider,
  type SystemOneTransport,
} from "../../src/server/system-one-client.ts";
import { object, parse, string } from "valibot";
import { defined } from "../testing/defined.ts";

const KEY = "k1-secret";
const BODY_MARK = "body-secret-marker";

const entry = (timeoutMs = 1000): DeciderEntry => ({
  id: "e1",
  url: "https://decider.example.test/v1",
  model: "typesafe-model",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs,
  enabled: true,
  position: 0,
});

const req: EffortDecisionRequest = {
  requestId: "r",
  sessionId: idOf("session", "s"),
  currentEffort: "low",
  offeredEfforts: ["low", "high"],
  context: "",
};

const good = {
  answers: {
    effort: {
      type: "score",
      score: 1,
      confidence: 0.2,
      probabilities: { "0": 0.3, "1": 0.7 },
    },
  },
};

type Call = { url: string; init: RequestInit };

function setup(
  respond: () => Promise<Response> | Response,
  timeoutMs = 1000,
  keyBox: { value?: string | undefined } = { value: KEY },
) {
  const calls: Call[] = [];
  const logs: unknown[][] = [];
  const log = (...a: unknown[]) => void logs.push(a);
  const logger: Logger = {
    debug: log,
    info: log,
    warn: log,
    error: log,
    child: () => logger,
  };
  const transport: SystemOneTransport = {
    fetch: async (url, init) => {
      calls.push({ url, init });
      return respond();
    },
  };
  const decider = createSystemOneDecider({
    entry: entry(timeoutMs),
    env: (n) => (n === "TYPESAFE_API_KEY" ? keyBox.value : undefined),
    transport,
    logger,
  });
  return { decider, calls, logs };
}

const json = (v: unknown, init?: ResponseInit) => new Response(JSON.stringify(v), init);

describe("System One client", () => {
  test("request carries bearer token and model in one POST", async () => {
    const { decider, calls } = setup(() => json(good));
    const r = await decider.decideEffort(req);
    expect(r.ok && r.value.effort).toBe("high");
    expect(calls).toHaveLength(1);
    const init = defined(calls[0]).init;
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    const body = parse(object({ model: string() }), JSON.parse(parse(string(), init.body)));
    expect(body.model).toBe("typesafe-model");
  });

  test.each([[undefined], [""], [" k"], ["k\n"]])(
    "key %p is unavailable without a request",
    async (key) => {
      const { decider, calls } = setup(() => json(good), 1000, { value: key });
      const r = await decider.decideEffort(req);
      expect(!r.ok && r.error.code).toBe("unavailable");
      expect(calls).toHaveLength(0);
    },
  );

  test.each([[302], [500], [404]])("status %p is unavailable after one call", async (status) => {
    const { decider, calls } = setup(() => new Response("x", { status }));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(calls).toHaveLength(1);
  });

  test("failed connection is unavailable", async () => {
    const { decider, calls } = setup(() => Promise.reject(new Error(`boom ${KEY}`)));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(calls).toHaveLength(1);
  });

  test("stalled body times out", async () => {
    const stalled = new ReadableStream<Uint8Array>({ start() {} });
    const { decider } = setup(() => new Response(stalled), 30);
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("timeout");
  });

  test("stalled connection times out", async () => {
    const { decider } = setup(() => new Promise<Response>(() => {}), 30);
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("timeout");
  });

  test("oversized by Content-Length is unavailable", async () => {
    const { decider } = setup(
      () => new Response("{}", { headers: { "content-length": "262145" } }),
    );
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("oversized while streaming is unavailable", async () => {
    const chunk = new Uint8Array(100000);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 4) c.enqueue(chunk);
        else c.close();
      },
    });
    const { decider } = setup(() => new Response(stream));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("body at the cap is read", async () => {
    const pad = "x".repeat(262144 - JSON.stringify({ ...good, p: "" }).length);
    const { decider } = setup(() => new Response(JSON.stringify({ ...good, p: pad })));
    const r = await decider.decideEffort(req);
    expect(r.ok).toBe(true);
  });

  function trackedStream(chunks: number, size: number, cancelled: { n: number }) {
    let sent = 0;
    return new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < chunks) c.enqueue(new Uint8Array(size));
        else c.close();
      },
      cancel() {
        cancelled.n++;
      },
    });
  }

  test("body is cancelled when over the declared Content-Length", async () => {
    const cancelled = { n: 0 };
    const { decider } = setup(
      () =>
        new Response(trackedStream(1, 10, cancelled), { headers: { "content-length": "262145" } }),
    );
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(cancelled.n).toBe(1);
  });

  test("body is cancelled when the streamed total passes the cap", async () => {
    const cancelled = { n: 0 };
    const { decider } = setup(() => new Response(trackedStream(4, 100000, cancelled)));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(cancelled.n).toBe(1);
  });

  /** A cancel counter plus a promise that settles when the stream is cancelled. */
  function cancelWatch() {
    let resolve!: () => void;
    const whenCancelled = new Promise<void>((r) => {
      resolve = r;
    });
    return { n: 0, whenCancelled, resolve };
  }

  test("body is cancelled on a non-2xx status", async () => {
    const watch = cancelWatch();
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(5));
      },
      cancel() {
        watch.n++;
        watch.resolve();
      },
    });
    const { decider } = setup(() => new Response(body, { status: 500 }));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    await watch.whenCancelled;
    expect(watch.n).toBe(1);
  });

  test.each([
    [
      "throws",
      (): Promise<void> => {
        throw new Error("cancel");
      },
    ],
    ["rejects", (): Promise<void> => Promise.reject(new Error("cancel"))],
  ])("a cancel that %s does not change the outcome", async (_, fail) => {
    let cancels = 0;
    const response = new Response("x", { status: 500 });
    Object.defineProperty(response, "body", {
      value: {
        cancel: () => {
          cancels++;
          return fail();
        },
      },
    });
    const { decider } = setup(() => response);
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(cancels).toBe(1);
  });

  test("body is cancelled on a timeout", async () => {
    const watch = cancelWatch();
    const stalled = new ReadableStream<Uint8Array>({
      start() {},
      cancel() {
        watch.n++;
        watch.resolve();
      },
    });
    // the fake transport ignores the abort signal entirely
    const { decider } = setup(() => new Response(stalled), 30);
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("timeout");
    await watch.whenCancelled;
    expect(watch.n).toBe(1);
  });

  test("body arriving after the timeout is cancelled by a transport that ignores the signal", async () => {
    const watch = cancelWatch();
    const lateBody = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(5));
      },
      cancel() {
        watch.n++;
        watch.resolve();
      },
    });
    const late = () =>
      new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(lateBody)), 60));
    const { decider } = setup(late, 20);
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("timeout");
    await watch.whenCancelled;
    expect(watch.n).toBe(1);
  });

  test("non-JSON body is invalid-answer", async () => {
    const { decider } = setup(() => new Response("<html>"));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test.each([[{ model: "m" }], [{ answers: null }], [[1]]])("no answers %p", async (body) => {
    const { decider } = setup(() => json(body));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test("answer outside the options is invalid-answer", async () => {
    const bad = { answers: { effort: { type: "choice", choice: "max", probabilities: {} } } };
    const { decider } = setup(() => json(bad));
    const r = await decider.decideEffort(req);
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test("secrets never leak into errors or logs", async () => {
    const cases = [
      () => Promise.reject(new Error(`boom ${KEY}`)),
      () => new Response(BODY_MARK, { status: 500 }),
      () => new Response(BODY_MARK),
      () => json({ answers: { effort: { type: "choice", choice: BODY_MARK } } }),
    ];
    for (const respond of cases) {
      const { decider, logs } = setup(respond);
      const r = await decider.decideEffort(req);
      expect(r.ok).toBe(false);
      const seen = JSON.stringify([r, logs]);
      for (const secret of [KEY, BODY_MARK, "Bearer", "authorization"]) {
        expect(seen).not.toContain(secret);
      }
      expect(logs.length).toBeGreaterThan(0);
      expect(JSON.stringify(logs)).toContain("e1");
    }
  });
});
