import { describe, expect, test } from "bun:test";
import { testAppConfig } from "@livespec/config/testing";
import { piAcpEnv, telemetrySettings, type TelemetrySettings } from "../src/settings.ts";

describe("telemetrySettings", () => {
  test("is undefined without a DSN", () => {
    expect(telemetrySettings(testAppConfig())).toBeUndefined();
  });

  test("maps the telemetry section when a DSN is set", () => {
    const config = testAppConfig({
      telemetry: {
        dsn: "http://k@127.0.0.1:18080/1",
        environment: "dev",
        release: "0.3.0",
        tracesSampleRate: 0.5,
        logs: false,
      },
    });
    expect(telemetrySettings(config)).toEqual({
      dsn: "http://k@127.0.0.1:18080/1",
      environment: "dev",
      release: "0.3.0",
      tracesSampleRate: 0.5,
      logs: false,
    });
  });
});

describe("piAcpEnv", () => {
  const base: TelemetrySettings = {
    dsn: "http://k@127.0.0.1:18080/1",
    environment: "dev",
    release: undefined,
    tracesSampleRate: 0.5,
    logs: true,
  };

  test("returns {} for undefined", () => {
    expect(piAcpEnv(undefined)).toEqual({});
  });

  test("emits four keys without a release", () => {
    expect(piAcpEnv(base)).toEqual({
      PI_ACP_SENTRY_DSN: "http://k@127.0.0.1:18080/1",
      PI_ACP_SENTRY_ENVIRONMENT: "dev",
      PI_ACP_SENTRY_TRACES_SAMPLE_RATE: "0.5",
      PI_ACP_SENTRY_LOGS: "true",
    });
  });

  test("includes the release and logs=false", () => {
    const env = piAcpEnv({ ...base, release: "0.3.0", logs: false });
    expect(env.PI_ACP_SENTRY_RELEASE).toBe("0.3.0");
    expect(env.PI_ACP_SENTRY_LOGS).toBe("false");
  });
});
