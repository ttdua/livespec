import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import { FIELDS, SETTING_FIELDS, fieldPath, type Field, type SettingField } from "../src/fields.ts";

function field(path: string): Field {
  const found = FIELDS.find((f) => fieldPath(f) === path);
  if (!found) throw new Error(`no field ${path}`);
  return found;
}

function accepts(path: string, raw: string): boolean {
  return field(path).fromString(raw).ok;
}

describe("env names", () => {
  test("full list", () => {
    expect(FIELDS.map((f) => f.env)).toEqual([
      "LIVESPEC_PORT",
      "LIVESPEC_OPEN",
      "LIVESPEC_BROWSER",
      "LIVESPEC_STORAGE_DATABASE_PATH",
      "LIVESPEC_STORAGE_BUSY_TIMEOUT_MS",
      "LIVESPEC_TELEMETRY_DSN",
      "LIVESPEC_TELEMETRY_ENVIRONMENT",
      "LIVESPEC_TELEMETRY_RELEASE",
      "LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE",
      "LIVESPEC_TELEMETRY_LOGS",
      "LIVESPEC_LOG_LEVEL",
      "LIVESPEC_FORGE_TEA_CONFIG",
      "LIVESPEC_NOTIFICATIONS_DESKTOP",
    ]);
  });

  test("server.browser is env only", () => {
    expect(field("server.browser").fileKey).toBeUndefined();
  });
});

describe("settings field names", () => {
  test("full list", () => {
    expect(FIELDS.filter((f) => f.name).map((f) => [fieldPath(f), f.name])).toEqual([
      ["server.port", "port"],
      ["server.open", "open"],
      ["storage.database_path", "databasePath"],
      ["storage.busy_timeout_ms", "busyTimeoutMs"],
      ["telemetry.dsn", "_dsn"],
      ["telemetry.environment", "environment"],
      ["telemetry.release", "release"],
      ["telemetry.traces_sample_rate", "tracesSampleRate"],
      ["telemetry.logs", "logs"],
      ["log.level", "level"],
      ["forge.tea_config", "teaConfig"],
      ["notifications.desktop", "desktop"],
    ]);
  });

  test("only the DSN is secret", () => {
    expect(FIELDS.filter((f) => f.secret).map(fieldPath)).toEqual(["telemetry.dsn"]);
  });

  test("browser has no name", () => {
    expect(field("server.browser").name).toBeUndefined();
  });

  test("SETTING_FIELDS matches the table and is unique", () => {
    const names: SettingField[] = [
      "port",
      "open",
      "databasePath",
      "busyTimeoutMs",
      "_dsn",
      "environment",
      "release",
      "tracesSampleRate",
      "logs",
      "level",
      "teaConfig",
      "desktop",
    ];
    expect(SETTING_FIELDS).toEqual(names);
    expect(new Set(SETTING_FIELDS).size).toBe(12);
    expect(SETTING_FIELDS).toEqual(FIELDS.flatMap((f) => (f.name ? [f.name] : [])));
  });
});

describe("fromString", () => {
  test.each(["5000"])("server.port accepts %p", (raw) =>
    expect(accepts("server.port", raw)).toBe(true),
  );
  test.each(["0", "70000", "abc", "1.5", "", " "])("server.port rejects %p", (raw) =>
    expect(accepts("server.port", raw)).toBe(false),
  );

  test("busy timeout minimum", () => {
    expect(accepts("storage.busy_timeout_ms", "4999")).toBe(false);
    expect(accepts("storage.busy_timeout_ms", "5000")).toBe(true);
  });

  test("dsn must be http(s)", () => {
    expect(accepts("telemetry.dsn", "https://k@e.example/1")).toBe(true);
    expect(accepts("telemetry.dsn", "http://k@e.example/1")).toBe(true);
    expect(accepts("telemetry.dsn", "ftp://errors.example/1")).toBe(false);
    expect(accepts("telemetry.dsn", "not a url")).toBe(false);
  });

  test("traces sample rate", () => {
    for (const raw of ["0", "0.25", "1", "0.5", ".5"])
      expect(accepts("telemetry.traces_sample_rate", raw)).toBe(true);
    expect(field("telemetry.traces_sample_rate").fromString(".5")).toEqual({
      ok: true,
      value: 0.5,
    });
    for (const raw of ["2", "-0.1", " ", "0x10", "1e3", "5e-1", "1.", "."])
      expect(accepts("telemetry.traces_sample_rate", raw)).toBe(false);
  });

  test("forge.tea_config is a non-empty string", () => {
    expect(accepts("forge.tea_config", "")).toBe(false);
    expect(accepts("forge.tea_config", "/etc/tea.yml")).toBe(true);
  });

  test("notifications.desktop is a boolean", () => {
    for (const raw of ["true", "false", "1", "0"])
      expect(accepts("notifications.desktop", raw)).toBe(true);
    expect(accepts("notifications.desktop", "off")).toBe(false);
  });

  test("log level", () => {
    for (const raw of ["debug", "info", "warn", "error"])
      expect(accepts("log.level", raw)).toBe(true);
    expect(accepts("log.level", "verbose")).toBe(false);
  });

  test("booleans", () => {
    for (const path of ["server.open", "telemetry.logs"]) {
      for (const raw of ["true", "false", "1", "0"]) expect(accepts(path, raw)).toBe(true);
      expect(accepts(path, "yes")).toBe(false);
      expect(v.safeParse(field(path).schema, "yes").success).toBe(false);
    }
  });

  test("non-empty strings reject the empty string", () => {
    for (const path of [
      "server.browser",
      "storage.database_path",
      "telemetry.environment",
      "telemetry.release",
    ]) {
      expect(accepts(path, "")).toBe(false);
      expect(accepts(path, "x")).toBe(true);
    }
  });

  test("numeric fields use strict patterns", () => {
    for (const path of ["server.port", "storage.busy_timeout_ms", "telemetry.traces_sample_rate"]) {
      for (const raw of [" ", "0x10", "1e3"]) expect(accepts(path, raw)).toBe(false);
    }
  });

  test("error messages are fixed and never echo the value", () => {
    const result = field("telemetry.dsn").fromString("ftp://errors.example/1");
    expect(result.ok ? "" : result.error).not.toContain("ftp://");
  });
});
