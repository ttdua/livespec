import { describe, expect, test } from "bun:test";
import { readEnv } from "../../src/sources/env.ts";

describe("readEnv", () => {
  test("empty value counts as unset", () => {
    expect(readEnv({ LIVESPEC_LOG_LEVEL: "" })).toEqual({ ok: true, value: {} });
  });

  test("whitespace-only value is invalid", () => {
    expect(readEnv({ LIVESPEC_LOG_LEVEL: " " })).toEqual({
      ok: false,
      error: [
        {
          source: "LIVESPEC_LOG_LEVEL",
          path: "log.level",
          message: "must be one of debug, info, warn, error",
        },
      ],
    });
  });

  test("booleans and numbers are coerced, keyed by prop", () => {
    expect(
      readEnv({
        LIVESPEC_TELEMETRY_LOGS: "1",
        LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE: "0.25",
        LIVESPEC_BROWSER: "/usr/bin/firefox",
      }),
    ).toEqual({
      ok: true,
      value: {
        telemetry: { logs: true, tracesSampleRate: 0.25 },
        server: { browser: "/usr/bin/firefox" },
      },
    });
  });

  test("other and unknown variables are ignored", () => {
    expect(readEnv({ HOME: "/h", LIVESPEC_XFF_DEPTH: "1", LIVESPEC_DATA_DIR: "/d" })).toEqual({
      ok: true,
      value: {},
    });
  });

  test("collects every invalid variable", () => {
    const result = readEnv({ LIVESPEC_PORT: "0", LIVESPEC_OPEN: "yes" });
    expect(result.ok ? [] : result.error.map((i) => i.path)).toEqual([
      "server.port",
      "server.open",
    ]);
  });
});
