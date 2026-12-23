import { describe, expect, test } from "bun:test";
import { domainError } from "../../src/kernel/errors.ts";
import { err, ok } from "../../src/kernel/result.ts";
import type { Span, SpanAttributes, Tracer } from "../../src/ports/tracer/port.ts";
import { traced } from "../../src/app/traced.ts";

type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };

function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (key, value) => {
          rec.attributes[key] = value;
        },
        recordError: () => {},
      });
    },
  };
}

describe("traced", () => {
  test("a refusal is recorded as error.code", async () => {
    const tracer = recordingTracer();
    const refused = err(domainError("not-found", "x"));
    const result = await traced(tracer, "op", { kind: "test" }, async () => refused);
    expect(result).toEqual(refused);
    expect(tracer.spans).toHaveLength(1);
    expect(tracer.spans[0]?.name).toBe("op");
    expect(tracer.spans[0]?.attributes).toEqual({ kind: "test", "error.code": "not-found" });
  });

  test("a success sets no error code", async () => {
    const tracer = recordingTracer();
    const result = await traced(tracer, "op", {}, async () => ok(1));
    expect(result).toEqual(ok(1));
    expect(tracer.spans[0]?.attributes).not.toHaveProperty("error.code");
  });

  test("a thrown error passes through", async () => {
    const tracer = recordingTracer();
    const boom = new Error("boom");
    await expect(traced(tracer, "op", {}, () => Promise.reject(boom))).rejects.toBe(boom);
    expect(tracer.spans[0]?.attributes).not.toHaveProperty("error.code");
  });
});
