import { describe, expect, test } from "bun:test";
import { defaults } from "../../src/defaults.ts";
import { SETTING_FIELDS } from "../../src/fields.ts";
import type { SettingLayers } from "../../src/merge.ts";
import { buildSettingsView } from "../../src/settings/view.ts";

const base = defaults("linux", "/d");
const none: SettingLayers = { argv: {}, env: {}, file: {} };

describe("buildSettingsView", () => {
  test("defaults are editable", () => {
    const view = buildSettingsView(none, base);
    expect(view.level).toEqual({
      field: "level",
      path: "log.level",
      source: "default",
      editable: true,
      secret: false,
      value: "info",
    });
    expect(view.release).toMatchObject({ value: null });
    expect(view.release.source).toBe("default");
    expect(view.release.editable).toBe(true);
  });

  test("an unset DSN is not set and editable", () => {
    const view = buildSettingsView(none, base);
    expect(view._dsn).toEqual({
      field: "_dsn",
      path: "telemetry.dsn",
      source: "default",
      editable: true,
      secret: true,
      set: false,
    });
  });

  test("the view has one entry per settings field", () => {
    expect(Object.keys(buildSettingsView(none, base))).toEqual([...SETTING_FIELDS]);
  });

  test("an env value is read-only", () => {
    const layers: SettingLayers = {
      ...none,
      file: { log: { level: "warn" } },
      env: { log: { level: "debug" } },
    };
    const level = buildSettingsView(layers, base).level;
    expect(level.source).toBe("env");
    expect(level.editable).toBe(false);
    expect(level.secret).toBe(false);
    expect("value" in level && level.value).toBe("debug");
  });

  test("an argv value is read-only", () => {
    const layers: SettingLayers = {
      ...none,
      file: { server: { port: 5001 } },
      argv: { server: { port: 5003 } },
    };
    const port = buildSettingsView(layers, base).port;
    expect(port.source).toBe("argv");
    expect(port.editable).toBe(false);
    expect("value" in port && port.value).toBe(5003);
  });

  test("--no-open is read-only false from argv", () => {
    const layers: SettingLayers = { ...none, argv: { server: { open: false } } };
    const open = buildSettingsView(layers, base).open;
    expect(open).toMatchObject({ source: "argv", editable: false, value: false });
  });

  test("a file value is editable", () => {
    const layers: SettingLayers = { ...none, file: { telemetry: { tracesSampleRate: 0.5 } } };
    const rate = buildSettingsView(layers, base).tracesSampleRate;
    expect(rate).toMatchObject({ source: "file", editable: true, value: 0.5 });
  });

  test("a relative path is reported as written", () => {
    const layers: SettingLayers = { ...none, file: { storage: { databasePath: "db/main.db" } } };
    expect(buildSettingsView(layers, base).databasePath).toMatchObject({
      source: "file",
      value: "db/main.db",
    });
  });

  test("the DSN from file is set and never exposed", () => {
    const layers: SettingLayers = {
      ...none,
      file: { telemetry: { dsn: "https://key@errors.example/1" } },
    };
    const dsn = buildSettingsView(layers, base)._dsn;
    expect(dsn).toMatchObject({ source: "file", editable: true, set: true, secret: true });
    expect("value" in dsn).toBe(false);
    expect(JSON.stringify(buildSettingsView(layers, base))).not.toContain("key@errors.example");
  });

  test("the DSN from env is set, read-only and never exposed", () => {
    const layers: SettingLayers = {
      ...none,
      file: { telemetry: { dsn: "https://key@errors.example/1" } },
      env: { telemetry: { dsn: "https://key@errors.example/2" } },
    };
    const dsn = buildSettingsView(layers, base)._dsn;
    expect(dsn).toMatchObject({ source: "env", editable: false, set: true });
    expect("value" in dsn).toBe(false);
    expect(JSON.stringify(buildSettingsView(layers, base))).not.toContain("key@errors.example");
  });

  test("the result is frozen", () => {
    expect(Object.isFrozen(buildSettingsView(none, base))).toBe(true);
  });
});
