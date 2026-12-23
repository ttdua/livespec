import { describe, expect, test } from "bun:test";
import { describeTracerContract } from "../../testing/tracer.ts";
import { noopTracer } from "../../../src/ports/tracer/noop.ts";

describeTracerContract("noopTracer", () => ({ tracer: noopTracer }));

describe("noopTracer", () => {
  test("passes the body result through unchanged", () => {
    const result = { v: 1 };
    expect(noopTracer.span("x", () => result)).toBe(result);
  });
});
