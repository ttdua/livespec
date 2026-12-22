import { describe, expect, test } from "bun:test";
import { readArgv } from "../../src/sources/argv.ts";

function value(argv: string[]) {
  const result = readArgv(argv);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function issues(argv: string[]) {
  const result = readArgv(argv);
  if (result.ok) throw new Error("expected issues");
  return result.error;
}

describe("readArgv", () => {
  test("no arguments sets nothing", () => {
    expect(value([])).toEqual({});
  });

  test("parses --no-open and a separate --port value", () => {
    expect(value(["--no-open", "--port", "5000"])).toEqual({ port: 5000, open: false });
  });

  test("accepts --port=<n>", () => {
    expect(value(["--port=5000"])).toEqual({ port: 5000 });
  });

  test.each(["0", "70000", "abc", "1.5", ""])("rejects port %p", (raw) => {
    expect(issues(["--port", raw])).toEqual([
      { source: "--port", path: "server.port", message: "must be an integer from 1 to 65535" },
    ]);
  });

  test("rejects an unknown option naming it", () => {
    const [issue] = issues(["--bogus"]);
    expect(issue?.source).toBe("argv");
    expect(issue?.message).toContain("--bogus");
  });

  test("rejects a missing --port value", () => {
    const [issue] = issues(["--port"]);
    expect(issue?.source).toBe("argv");
  });

  test("--port followed by another flag yields an issue and no settings", () => {
    const result = readArgv(["--port", "--no-open"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toHaveLength(1);
      expect(result.error[0]?.source).toBe("argv");
      expect(result.error[0]?.message).toContain("--port");
    }
  });

  test("rejects a positional argument", () => {
    expect(issues(["extra"])[0]?.source).toBe("argv");
  });

  test("a repeated flag takes the last value", () => {
    expect(value(["--port", "1", "--port", "2"])).toEqual({ port: 2 });
  });
});
