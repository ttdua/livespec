import { describe, expect, test } from "bun:test";
import { describeLoggerContract } from "../../testing/logger.ts";
import { noopLogger } from "../../../src/ports/logger/noop.ts";

describeLoggerContract("noopLogger", () => ({ logger: noopLogger }));

describe("noopLogger", () => {
  test("child returns a logger", () => {
    expect(noopLogger.child({ module: "x" })).toBeDefined();
  });
});
