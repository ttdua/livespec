import { describe, expect, test } from "bun:test";
import { defaults } from "../src/defaults.ts";
import { FIELDS, type Field } from "../src/fields.ts";
import { resolveSetting, type SettingLayers } from "../src/merge.ts";

const base = defaults("linux", "/d");
const empty: SettingLayers = { argv: {}, env: {}, file: {} };

function field(prop: string): Field {
  const found = FIELDS.find((f) => f.prop === prop);
  if (!found) throw new Error(`no field ${prop}`);
  return found;
}

describe("resolveSetting", () => {
  test("argv wins", () => {
    const layers: SettingLayers = {
      argv: { server: { port: 5003 } },
      env: { server: { port: 5002 } },
      file: { server: { port: 5001 } },
    };
    expect(resolveSetting(field("port"), layers, base)).toEqual({
      value: 5003,
      source: "argv",
    });
  });

  test("env wins over file", () => {
    const layers: SettingLayers = {
      ...empty,
      env: { log: { level: "debug" } },
      file: { log: { level: "warn" } },
    };
    expect(resolveSetting(field("level"), layers, base)).toEqual({
      value: "debug",
      source: "env",
    });
  });

  test("file wins over default", () => {
    const layers: SettingLayers = { ...empty, file: { telemetry: { tracesSampleRate: 0.5 } } };
    expect(resolveSetting(field("tracesSampleRate"), layers, base)).toEqual({
      value: 0.5,
      source: "file",
    });
  });

  test("default", () => {
    expect(resolveSetting(field("level"), empty, base)).toEqual({
      value: "info",
      source: "default",
    });
  });

  test("unset default with no value", () => {
    expect(resolveSetting(field("release"), empty, base)).toEqual({
      value: undefined,
      source: "default",
    });
  });

  test("relative path is raw", () => {
    const layers: SettingLayers = { ...empty, file: { storage: { databasePath: "db/main.db" } } };
    expect(resolveSetting(field("databasePath"), layers, base)).toEqual({
      value: "db/main.db",
      source: "file",
    });
  });
});
