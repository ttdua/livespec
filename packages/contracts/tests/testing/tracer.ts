import { describe, expect, test } from "bun:test";
import type { Tracer } from "../../src/ports/tracer/port.ts";

export type TracerSubject = { tracer: Tracer };

/** Behaviour every `Tracer` must satisfy; run against each adapter and fake. */
export function describeTracerContract(
  label: string,
  setup: () => TracerSubject | Promise<TracerSubject>,
) {
  describe(`Tracer contract: ${label}`, () => {
    test("span returns a sync result", async () => {
      const { tracer } = await setup();
      expect(tracer.span("a", () => 1)).toBe(1);
    });

    test("span resolves an async result", async () => {
      const { tracer } = await setup();
      await expect(tracer.span("b", async () => 2)).resolves.toBe(2);
    });

    test("span rethrows a sync error", async () => {
      const { tracer } = await setup();
      const e = new Error("sync");
      expect(() =>
        tracer.span("c", () => {
          throw e;
        }),
      ).toThrow(e);
    });

    test("span rejects with an async error", async () => {
      const { tracer } = await setup();
      const e = new Error("async");
      await expect(
        tracer.span("d", async () => {
          throw e;
        }),
      ).rejects.toBe(e);
    });

    test("span exposes setAttribute and recordError", async () => {
      const { tracer } = await setup();
      expect(() =>
        tracer.span("e", (span) => {
          span.setAttribute("k", "v");
          span.recordError(new Error("x"));
        }),
      ).not.toThrow();
    });
  });
}
