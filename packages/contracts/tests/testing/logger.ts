import { describe, expect, test } from "bun:test";
import type { Logger } from "../../src/ports/logger/port.ts";

export type LoggerSubject = { logger: Logger };

/** Behaviour every `Logger` must satisfy; run against each adapter and fake. */
export function describeLoggerContract(
  label: string,
  setup: () => LoggerSubject | Promise<LoggerSubject>,
) {
  describe(`Logger contract: ${label}`, () => {
    test("logging never throws", async () => {
      const { logger } = await setup();
      const self: { self?: unknown } = {};
      self.self = self;
      const fields = { err: new Error("x"), u: undefined, self };
      expect(() => logger.debug("d", fields)).not.toThrow();
      expect(() => logger.info("i", fields)).not.toThrow();
      expect(() => logger.warn("w", fields)).not.toThrow();
      expect(() => logger.error("e", fields)).not.toThrow();
    });

    test("child logger never throws", async () => {
      const { logger } = await setup();
      const child = logger.child({ module: "x" });
      const self: { self?: unknown } = {};
      self.self = self;
      expect(() => child.info("i", { err: new Error("x"), self })).not.toThrow();
    });
  });
}
