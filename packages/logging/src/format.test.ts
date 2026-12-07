import { describe, expect, test } from "bun:test";
import { formatLogLine } from "./format.ts";

const time = new Date("2026-01-01T00:00:00Z");

describe("formatLogLine", () => {
  test("JSON line with fields", () => {
    const line = formatLogLine({
      time,
      level: "info",
      msg: "opened",
      fields: { module: "store", path: "/x" },
    });
    expect(line.endsWith("\n")).toBe(true);
    expect(JSON.parse(line)).toEqual({
      time: "2026-01-01T00:00:00.000Z",
      level: "info",
      msg: "opened",
      module: "store",
      path: "/x",
    });
  });

  test("error values keep name, message and stack", () => {
    const error = new Error("boom");
    const parsed = JSON.parse(
      formatLogLine({ time, level: "error", msg: "failed", fields: { err: error } }),
    );
    expect(parsed.err).toEqual({ name: "Error", message: "boom", stack: error.stack });
  });

  test("core keys win over field keys of the same name", () => {
    const parsed = JSON.parse(
      formatLogLine({ time, level: "info", msg: "real", fields: { msg: "fake", level: "x" } }),
    );
    expect(parsed.msg).toBe("real");
    expect(parsed.level).toBe("info");
  });

  test("circular field written as [unserializable]", () => {
    const self: { self?: unknown } = {};
    self.self = self;
    const parsed = JSON.parse(
      formatLogLine({ time, level: "warn", msg: "loop", fields: { self } }),
    );
    expect(parsed.self).toBe("[unserializable]");
  });
});
