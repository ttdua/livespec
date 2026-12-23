import { describe, expect, test } from "bun:test";
import { describeTracerContract } from "@livespec/contracts/testing";
import { createRecordingSentry } from "./testing.ts";
import { createSentryTracer } from "../src/tracer.ts";

describeTracerContract("sentry tracer", () => ({
  tracer: createSentryTracer(createRecordingSentry()),
}));

describe("createSentryTracer", () => {
  test("nesting and attributes", () => {
    const sentry = createRecordingSentry();
    const tracer = createSentryTracer(sentry);
    tracer.span("outer", () => tracer.span("inner", (s) => s.setAttribute("a", 1)), { x: "y" });
    const [outer, inner] = sentry.spans;
    expect(inner?.parentId).toBe(outer?.spanId);
    expect(inner?.attributes.a).toBe(1);
    expect(outer?.attributes.x).toBe("y");
  });

  test("rejected fn sets error status and rejects with E", async () => {
    const sentry = createRecordingSentry();
    const e = new Error("boom");
    await expect(createSentryTracer(sentry).span("r", async () => Promise.reject(e))).rejects.toBe(
      e,
    );
    expect(sentry.spans[0]?.status?.code).toBe(2);
  });

  test("sync throw sets error status", () => {
    const sentry = createRecordingSentry();
    expect(() =>
      createSentryTracer(sentry).span("s", () => {
        throw new Error("x");
      }),
    ).toThrow("x");
    expect(sentry.spans[0]?.status?.code).toBe(2);
  });

  test("recordError captures on span", () => {
    const sentry = createRecordingSentry();
    const e = new Error("rec");
    createSentryTracer(sentry).span("s", (s) => s.recordError(e));
    expect(sentry.events).toHaveLength(1);
    expect(sentry.events[0]?.error).toBe(e);
    expect(sentry.events[0]?.spanId).toBe(sentry.spans[0]?.spanId);
  });
});
