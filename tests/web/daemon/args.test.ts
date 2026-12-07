import { describe, expect, test } from "bun:test";
import { parseDaemonArgs, UsageError } from "../../../apps/web/src/lib/server/daemon/args.ts";

function exitCodeOf(run: () => unknown): number | undefined {
  try {
    run();
  } catch (error) {
    return (error as UsageError).exitCode;
  }
  return undefined;
}

describe("parseDaemonArgs", () => {
  test("defaults to opening the browser on an OS-assigned port", () => {
    expect(parseDaemonArgs([])).toEqual({ open: true, port: undefined });
  });

  test("parses --no-open and a separate --port value", () => {
    expect(parseDaemonArgs(["--no-open", "--port", "5000"])).toEqual({ open: false, port: 5000 });
  });

  test("accepts --port=<n>", () => {
    expect(parseDaemonArgs(["--port=5000"])).toEqual({ open: true, port: 5000 });
  });

  test.each(["0", "70000", "abc", "1.5", ""])("rejects port %p with a usage error", (value) => {
    const run = () => parseDaemonArgs(["--port", value]);
    expect(run).toThrow(UsageError);
    expect(run).toThrow(/--port/);
    expect(exitCodeOf(run)).toBe(2);
  });

  test("rejects an unknown option naming it", () => {
    expect(() => parseDaemonArgs(["--bogus"])).toThrow(UsageError);
    expect(() => parseDaemonArgs(["--bogus"])).toThrow(/--bogus/);
  });

  test("rejects a positional argument", () => {
    expect(() => parseDaemonArgs(["extra"])).toThrow(UsageError);
  });
});
