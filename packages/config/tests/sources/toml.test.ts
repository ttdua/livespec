import { describe, expect, test } from "bun:test";
import { parseConfigToml } from "../../src/sources/toml.ts";

function values(text: string) {
  const result = parseConfigToml(text);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value.values;
}

function issues(text: string) {
  const result = parseConfigToml(text);
  if (result.ok) throw new Error("expected issues");
  return result.error;
}

describe("parseConfigToml", () => {
  test("valid sections give typed values keyed by file key", () => {
    expect(
      values(
        '[server]\nport = 5000\nopen = false\n[storage]\ndatabase_path = "db/x"\nbusy_timeout_ms = 6000\n[telemetry]\ntraces_sample_rate = 0.5\nlogs = true\n[log]\nlevel = "warn"\n',
      ),
    ).toEqual({
      server: { port: 5000, open: false },
      storage: { database_path: "db/x", busy_timeout_ms: 6000 },
      telemetry: { traces_sample_rate: 0.5, logs: true },
      log: { level: "warn" },
    });
  });

  test("unknown sections and keys are ignored but kept in raw", () => {
    const result = parseConfigToml('[future]\nx = 1\n[log]\ncolour = "auto"\n');
    expect(result.ok && result.value.values).toEqual({});
    expect(result.ok && Object.keys(result.value.raw)).toEqual(["future", "log"]);
  });

  test("a scalar section is an issue", () => {
    expect(issues('log = "debug"')).toEqual([
      { source: "config.toml", path: "log", message: "must be a table" },
    ]);
  });

  test("a wrongly typed key is an issue", () => {
    expect(issues('[server]\nport = "5000"')).toEqual([
      { source: "config.toml", path: "server.port", message: "must be an integer from 1 to 65535" },
    ]);
  });

  test("server.browser has no file key and is ignored", () => {
    expect(values('[server]\nbrowser = "x"')).toEqual({});
  });

  test("invalid TOML is one issue with an empty path", () => {
    const found = issues("a = ");
    expect(found).toHaveLength(1);
    expect(found[0]?.source).toBe("config.toml");
    expect(found[0]?.path).toBe("");
  });

  test("a syntax error reports the position but never the source text", () => {
    const found = issues("[telemetry]\ndsn = https://k@e/1");
    expect(found).toEqual([
      { source: "config.toml", path: "", message: "line 2, column 7: invalid TOML" },
    ]);
  });
});
